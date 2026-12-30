//! The command line. See USAGE.

use std::io::{self, Write};
use std::path::PathBuf;
use std::process::ExitCode;
use std::time::{Duration, Instant};

use falcon::device::Device;
use falcon::link::{Counts, Port};
use falcon::messages::{FaultSnapshot, Telemetry};
use falcon::parameters::{Parameter, Value};
use falcon::serial;
use falcon::virtual_motor::VirtualMotor;

const USAGE: &str = "\
Reads a FalconFOC motor controller. None of the reading commands moves the motor or writes.
Connecting makes the device drop the motion command of any other program.

  falcon info        what is connected and how it is
  falcon parameters  every parameter and its value
  falcon watch       readings, one a line, until stopped
  falcon ports       this computer's serial ports; opens none
  falcon host        for the workbench: drives a motor by lines of JSON (src/host.rs). A board
                     only with --port, and only as src/board.rs permits

  --port <name>      the device on this serial port, such as COM3
  --virtual <path>   the simulator to start (or set FALCON_SIMULATOR)
  --json             one JSON object a line
  --hz <n>           watch: readings a second, 1 to 200 (default 10)
  --seconds <n>      watch: stop after this long
  -- <arguments>     passed on to the simulator";

enum Source {
    Port(String),
    Simulator(PathBuf, Vec<String>),
}

struct Options {
    command: String,
    /// Only `ports` can do without.
    source: Option<Source>,
    json: bool,
    hz: f64,
    seconds: f64,
}

fn options(mut words: impl Iterator<Item = String>, simulator: Option<PathBuf>) -> Result<Options, String> {
    let command = words.next().ok_or("say what to read: info, parameters, watch or ports")?;
    if !["info", "parameters", "watch", "ports", "host"].contains(&command.as_str()) {
        return Err(format!("unknown command: {command}"));
    }
    let (mut port, mut chosen, mut arguments) = (None, None, Vec::new());
    let mut o = Options { command, source: None, json: false, hz: 10.0, seconds: f64::INFINITY };
    while let Some(word) = words.next() {
        let mut value = || words.next().ok_or(format!("{word} needs a value"));
        let number = |text: String, low: f64, high: f64| {
            text.parse().ok().filter(|n| (low..=high).contains(n)).ok_or(format!("{word} takes a number from {low} to {high}"))
        };
        match word.as_str() {
            "--json" => o.json = true,
            "--port" => port = Some(value()?),
            "--virtual" => chosen = Some(PathBuf::from(value()?)),
            "--hz" => o.hz = number(value()?, 1.0, 200.0)?,
            "--seconds" => o.seconds = number(value()?, 0.1, 1e6)?,
            "--" => arguments = words.by_ref().collect(),
            _ => return Err(format!("unknown option: {word}")),
        }
    }
    o.source = match (port, chosen) {
        (Some(_), Some(_)) => return Err("--port and --virtual exclude each other".into()),
        (Some(_), None) if !arguments.is_empty() => return Err("arguments after -- are for the simulator, not for a device".into()),
        (Some(port), None) => Some(Source::Port(port)),
        (None, chosen) => chosen.or(simulator).map(|path| Source::Simulator(path, arguments)),
    };
    if o.source.is_none() && !["ports", "host"].contains(&o.command.as_str()) {
        return Err("say what to read from: --port <name> or --virtual <path>".into());
    }
    Ok(o)
}

/// JSON has no word for NaN or infinity; they become null, as does what the device does not give.
fn json_number(value: Option<f32>) -> String {
    value.filter(|v| v.is_finite()).map_or("null".into(), |v| v.to_string())
}

/// For the device's own words and this program's; none holds a control character.
fn json_text(text: &str) -> String {
    format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\""))
}

fn json_list(words: &[String]) -> String {
    format!("[{}]", words.iter().map(|w| json_text(w)).collect::<Vec<_>>().join(","))
}

fn json_reading(at: f64, r: &Telemetry) -> String {
    format!(
        "\"t\":{at:.4},\"device_us\":{},\"state\":{},\"mode\":{},\"faults\":{},\"output_off\":{},\"position\":{},\"velocity\":{},\"id\":{},\"iq\":{}",
        r.uptime_us, json_text(&r.state), json_text(&r.mode), json_list(&r.faults), r.output_off,
        json_number(r.position), json_number(r.velocity), json_number(r.id), json_number(r.iq)
    )
}

fn shown(value: Option<f32>, unit: &str) -> String {
    value.map_or("no reading".into(), |v| format!("{v:.4} {unit}"))
}

fn info(out: &mut impl Write, device: &mut Device<impl Port>, port: Option<&str>, json: bool) -> io::Result<()> {
    let about = device.about().clone();
    let table = device.table();
    let now = device.telemetry().map_err(io::Error::other)?;
    let snapshot = if now.faults.is_empty() { None } else { device.fault_snapshot().map_err(io::Error::other)? };
    if json {
        let kept = snapshot.map_or("null".into(), |s: FaultSnapshot| format!(
            "{{\"faults\":{},\"at_us\":{},\"velocity\":{},\"iq\":{},\"phase_peak\":{},\"bus_voltage\":{}}}",
            json_list(&s.faults), s.at_us, json_number(Some(s.velocity)), json_number(Some(s.iq)), json_number(Some(s.phase_peak)), json_number(Some(s.bus_voltage))
        ));
        return writeln!(
            out,
            "{{\"source\":{},\"firmware\":{},\"protocol\":{},\"parameter_table\":\"0x{:08X}\",\"known_from\":{},\"locked\":{},{},\"fault_snapshot\":{kept}}}",
            json_text(port.unwrap_or("virtual")), json_text(&about.firmware), about.protocol, table.fingerprint, json_text(table.commit), about.locked, json_reading(0.0, &now)
        );
    }
    match port {
        Some(port) => writeln!(out, "device     on {port}")?,
        None => writeln!(out, "Virtual motor. Nothing here is evidence about hardware.")?,
    }
    writeln!(out, "firmware   {}, protocol {}", about.firmware, about.protocol)?;
    writeln!(out, "parameters table 0x{:08X}, as in firmware {}", table.fingerprint, table.commit)?;
    writeln!(out, "power      {}", if about.locked { "this firmware image cannot drive a real power stage" } else { "this firmware image can drive the power stage" })?;
    writeln!(out, "state      {}, output {}", now.state, if now.output_off { "reported off" } else { "not reported off" })?;
    writeln!(out, "position   {}", shown(now.position, "rad"))?;
    writeln!(out, "velocity   {}", shown(now.velocity, "rad/s"))?;
    writeln!(out, "faults     {}", if now.faults.is_empty() { "none".into() } else { now.faults.join(", ") })?;
    if let Some(s) = snapshot {
        writeln!(out, "at the trip: {:.2} rad/s, iq {:.3} A, phase peak {:.3} A, supply {:.2} V", s.velocity, s.iq, s.phase_peak, s.bus_voltage)?;
    }
    Ok(())
}

fn parameters(out: &mut impl Write, all: &[(&Parameter, Option<Value>)], json: bool) -> io::Result<()> {
    for (p, value) in all {
        if json {
            let value = match value {
                Some(Value::U32(v)) => v.to_string(),
                Some(Value::F32(v)) => json_number(Some(*v)),
                None => "null".into(),
            };
            writeln!(out, "{{\"id\":{},\"name\":{},\"value\":{value},\"unit\":{}}}", p.id, json_text(p.name), json_text(p.unit))?;
        } else {
            let value = match value {
                Some(Value::U32(v)) => v.to_string(),
                Some(Value::F32(v)) => v.to_string(),
                None => "refused".into(),
            };
            writeln!(out, "{:>3}  {:<28} {value} {}", p.id, p.name, p.unit)?;
        }
    }
    Ok(())
}

fn watch(out: &mut impl Write, device: &mut Device<impl Port>, o: &Options) -> io::Result<()> {
    let began = Instant::now();
    let mut due = began;
    let mut last = None;
    let mut longest = Duration::ZERO;
    let mut count = 0u64;
    let before = device.counts();
    while began.elapsed().as_secs_f64() < o.seconds {
        let r = device.telemetry().map_err(io::Error::other)?;
        let now = Instant::now();
        longest = longest.max(last.map_or(Duration::ZERO, |l| now - l));
        last = Some(now);
        count += 1;
        let at = (now - began).as_secs_f64();
        if o.json {
            writeln!(out, "{{{}}}", json_reading(at, &r))?;
        } else {
            let faults = if r.faults.is_empty() { String::new() } else { format!("  {}", r.faults.join(", ")) };
            writeln!(out, "{at:8.3} s  {:<8} {:>16} {:>16} {:>14}{faults}", r.state, shown(r.position, "rad"), shown(r.velocity, "rad/s"), shown(r.iq, "A"))?;
        }
        out.flush()?;
        // Readings missed while this program was held up are not caught up on.
        due = (due + Duration::from_secs_f64(1.0 / o.hz)).max(now);
        std::thread::sleep(due - now);
    }
    let Counts { unanswered, stray, damaged, .. } = device.counts();
    eprintln!(
        "{count} readings, {:.1} a second, longest gap {:.1} ms; {} unanswered, {} stray, {} damaged",
        count as f64 / began.elapsed().as_secs_f64(), longest.as_secs_f64() * 1e3,
        unanswered - before.unanswered, stray - before.stray, damaged - before.damaged
    );
    Ok(())
}

fn read(device: &mut Device<impl Port>, port: Option<&str>, o: &Options) -> io::Result<()> {
    let mut out = io::BufWriter::new(io::stdout().lock());
    match o.command.as_str() {
        "info" => info(&mut out, device, port, o.json)?,
        "parameters" => parameters(&mut out, &device.parameters().map_err(io::Error::other)?, o.json)?,
        _ => watch(&mut out, device, o)?,
    }
    out.flush()
}

fn list_ports(json: bool) -> io::Result<()> {
    let names = serial::ports()?;
    let mut out = io::stdout().lock();
    if names.is_empty() && !json {
        return writeln!(out, "no serial ports");
    }
    for name in names {
        if json { writeln!(out, "{{\"port\":{}}}", json_text(&name))? } else { writeln!(out, "{name}")? }
    }
    Ok(())
}

fn run(o: &Options) -> io::Result<()> {
    if o.command == "host" {
        let port = if let Some(Source::Port(name)) = &o.source { Some(name.clone()) } else { None };
        falcon::host::serve(io::stdin().lock(), io::stdout(), port);
        return Ok(());
    }
    if o.command == "ports" {
        return list_ports(o.json);
    }
    match o.source.as_ref().expect("checked with the options") {
        Source::Port(name) => read(&mut serial::connect(name)?, Some(name), o),
        Source::Simulator(path, arguments) => {
            let motor = VirtualMotor::start(path, arguments).map_err(|e| io::Error::other(format!("cannot start {}: {e}", path.display())))?;
            read(&mut Device::open(motor).map_err(io::Error::other)?, None, o)
        }
    }
}

fn main() -> ExitCode {
    let words: Vec<String> = std::env::args().skip(1).collect();
    if words.is_empty() || words.iter().take_while(|w| *w != "--").any(|w| w == "--help" || w == "-h") {
        println!("{USAGE}");
        return ExitCode::SUCCESS;
    }
    let o = match options(words.into_iter(), std::env::var_os("FALCON_SIMULATOR").map(Into::into)) {
        Ok(o) => o,
        Err(why) => {
            eprintln!("{why}\n\n{USAGE}");
            return ExitCode::from(2);
        }
    };
    match run(&o) {
        // Whoever read the output has seen enough.
        Err(e) if e.kind() == io::ErrorKind::BrokenPipe => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
        Ok(()) => ExitCode::SUCCESS,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parsed(line: &str) -> Result<Options, String> {
        options(line.split_whitespace().map(String::from), None)
    }

    #[test]
    fn options_are_read_and_wrong_ones_are_named() {
        let o = parsed("watch --virtual sim.exe --hz 50 --json -- --flash a --json").unwrap();
        assert_eq!((o.hz, o.json), (50.0, true));
        assert!(matches!(o.source, Some(Source::Simulator(path, rest)) if path.as_os_str() == "sim.exe" && rest == ["--flash", "a", "--json"]));
        // A named port is never replaced by the simulator that the environment happens to name.
        let o = options(["info", "--port", "COM3"].map(String::from).into_iter(), Some("sim.exe".into())).unwrap();
        assert!(matches!(o.source, Some(Source::Port(name)) if name == "COM3"));
        assert!(parsed("ports").is_ok() && parsed("host").is_ok());
        assert!(matches!(parsed("host --port COM3").unwrap().source, Some(Source::Port(name)) if name == "COM3"));
        for (line, why) in [("", "say what"), ("run", "unknown command"), ("info", "--port <name> or"), ("info --port COM3 --virtual a", "exclude"), ("info --port COM3 -- --flash a", "for the simulator"), ("watch --hz", "needs a value"), ("watch --hz 0", "from 1 to 200"), ("watch --hz NaN", "from 1 to 200"), ("info --now", "unknown option")] {
            assert!(parsed(line).err().unwrap().contains(why), "{line}");
        }
    }

    #[test]
    fn json_never_holds_what_json_cannot_say() {
        assert_eq!([json_number(Some(f32::NAN)), json_number(Some(f32::INFINITY)), json_number(None), json_number(Some(1.5e-6))], ["null", "null", "null", "0.0000015"]);
        assert_eq!(json_text("a\"b\\"), r#""a\"b\\""#);
    }
}
