//! One virtual motor from connecting to the ways a session can end, on the firmware's own simulator.

mod common;

use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::Ordering::SeqCst;
use std::sync::mpsc::{Receiver, channel};
use std::thread;
use std::time::{Duration, Instant};

use common::{Bench, M2804, Place, calibrated_flash, folder, simulator, until};
use falcon::messages::Mode;
use falcon::session::{Permit, Stage, Start};
use serde_json::{Value, json};

fn velocity(speed: f64) -> Start {
    Start { mode: Mode::Velocity, values: vec![speed], seconds: None, owner: Some("a".into()) }
}

#[test]
#[ignore = "needs the simulator"]
fn the_motor_runs_in_three_ways_follows_new_targets_and_stops() {
    let bench = Bench::connected(calibrated_flash(), &[]);
    let near = |what: &str, value: fn(&falcon::session::Row) -> Option<f64>, aim: f64, by: f64| {
        until(what, 5, || value(&bench.last()).is_some_and(|v| (v - aim).abs() < by));
    };
    assert_eq!(bench.view()["source"]["kind"], "virtual", "whoever connects cannot call it anything else");

    bench.start(Mode::Velocity, &[20.0]);
    near("20 rad/s", |r| r.velocity, 20.0, 2.0);
    bench.session.retarget(vec![-30.0]).unwrap();
    near("-30 rad/s", |r| r.velocity, -30.0, 2.0);
    assert_eq!(bench.session.retarget(vec![1000.0]).unwrap_err().reason, "over-speed-limit");
    assert_eq!(bench.session.start(bench.permit(), velocity(5.0)).unwrap_err().reason, "moving");
    assert_eq!(bench.view()["owner"], "a", "who set it moving stays its owner when another asks in vain");
    bench.session.stop("stopped").unwrap();
    bench.assert_off("after velocity");
    assert_eq!(bench.session.retarget(vec![1.0]).unwrap_err().reason, "not-running");
    let record = bench.record();
    assert_eq!((record["kind"].as_str(), record["mode"].as_str(), record["ending"].as_str()), (Some("run"), Some("velocity"), Some("stopped")));
    let rows = record["rows"].as_array().unwrap();
    let every = (rows.last().unwrap()[0].as_f64().unwrap() - rows[0][0].as_f64().unwrap()) / (rows.len() - 1) as f64;
    assert!(every < 0.01, "one reading every {every} s");
    assert_eq!(record["targets"].as_array().unwrap().iter().map(|t| t[1].as_f64().unwrap()).collect::<Vec<_>>(), [20.0, -30.0]);
    assert_eq!(record["parameters"]["command-lease-us"], 100_000.0);

    let from = bench.last().position.unwrap();
    bench.start(Mode::Position, &[from + 2.0]);
    until("two rad further", 5, || bench.last().position.is_some_and(|p| (p - from - 2.0).abs() < 0.1));
    bench.session.stop("stopped").unwrap();
    bench.assert_off("after position");

    bench.start(Mode::Current, &[0.2, 0.0]);
    near("0.2 A on the d axis", |r| r.id, 0.2, 0.05);
    bench.session.stop("stopped").unwrap();
    bench.assert_off("after current");
    assert_eq!(bench.told.lock().unwrap().records.len(), 3);
}

#[test]
#[ignore = "needs the simulator"]
fn a_stop_at_any_moment_of_starting_leaves_the_output_off_with_nothing_armed_after_it() {
    let bench = Bench::connected(calibrated_flash(), &[]);
    let mut ran = 0;
    for half in 0..30 {
        let after = Duration::from_micros(500 * half);
        bench.told.lock().unwrap().sent.clear();
        let permit = bench.permit();
        let session = bench.session.clone();
        let start = thread::spawn(move || session.start(permit, velocity(5.0)));
        thread::sleep(after);
        bench.session.stop("stopped").unwrap_or_else(|e| panic!("{after:?}: {e:?}"));
        let started = start.join().unwrap();
        ran += u32::from(started.is_ok());
        if let Err(why) = started { assert_eq!(why.reason, "stopped", "{after:?}"); }
        bench.assert_off(&format!("{after:?}"));
        let sent = bench.told.lock().unwrap().sent.clone();
        let last = sent.iter().rposition(|name| name == "STOP").unwrap();
        let late: Vec<_> = sent[last..].iter().filter(|name| ["ARM", "START", "SETPOINT", "SET_MODE"].contains(&name.as_str())).collect();
        assert!(late.is_empty(), "{after:?}: {late:?}");
    }
    println!("{ran} of 30 had started before the stop");
    assert!((5..26).contains(&ran), "the stops did not fall around the start");

    // A permit from before a stop is worth nothing after it, even when nothing was moving.
    let old: Permit = bench.permit();
    bench.session.stop("stopped").unwrap();
    assert_eq!(bench.session.start(old, velocity(5.0)).unwrap_err().reason, "stopped");
    assert_eq!(bench.session.calibrate(old, Stage { name: "rotor".into(), owner: None }).unwrap_err().reason, "stopped");
    bench.assert_off("old permits");
}

#[test]
#[ignore = "needs the simulator"]
fn a_fault_ends_the_run_is_kept_with_what_led_to_it_and_clearing_it_starts_nothing() {
    let bench = Bench::connected(calibrated_flash(), &["--driver-fault-us", "6000000,6100000"]);
    bench.start(Mode::Velocity, &[20.0]);
    until("the fault", 10, || bench.state() == "fault");
    assert_eq!(bench.view()["status"]["faults"], json!(["DRIVER_FAULT"]));
    // Cleared while its record is still being completed.
    thread::sleep(Duration::from_millis(150));
    bench.session.clear_fault().unwrap();
    until("the record", 2, || !bench.told.lock().unwrap().records.is_empty());
    let record = bench.record();
    assert_eq!((record["ending"].as_str(), &record["fault"]["faults"], &record["fault"]["target"]["values"]), (Some("fault"), &json!(["DRIVER_FAULT"]), &json!([20.0])));
    assert_eq!(record["fault"]["snapshot"], Value::Null, "the firmware takes none for its driver chip");
    assert!(!record["fault"]["frames"].as_array().unwrap().is_empty() && record["rows"].as_array().unwrap().len() > 50);
    bench.assert_off("after clearing");
    let sent = bench.told.lock().unwrap().sent.clone();
    let cleared = sent.iter().rposition(|name| name == "FAULT_CLEAR").unwrap();
    assert!(!sent[cleared..].contains(&"SETPOINT".to_string()), "the old command came back");
    bench.start(Mode::Velocity, &[10.0]);
}

#[test]
#[ignore = "needs the simulator"]
fn a_fault_while_nothing_runs_is_kept_and_no_run_is_said_to_have_ended() {
    let bench = Bench::connected(calibrated_flash(), &["--driver-fault-us", "6000000,6100000"]);
    until("the fault", 10, || bench.state() == "fault");
    until("the record", 2, || !bench.told.lock().unwrap().records.is_empty());
    assert_eq!(bench.record()["kind"], "fault");
    let told = bench.told.lock().unwrap();
    let said: Vec<&str> = told.journal.iter().filter(|e| e["kind"] == "event").filter_map(|e| e["text"].as_str()).collect();
    assert!(said.contains(&"kept") && !said.contains(&"ended"), "{said:?}");
}

#[test]
#[ignore = "needs the simulator"]
fn a_protection_that_trips_is_kept_with_the_devices_own_snapshot() {
    let bench = Bench::connected(calibrated_flash(), &["--load-torque-nm", "0.06,5000000"]);
    bench.start(Mode::Velocity, &[20.0]);
    until("the fault", 15, || bench.state() == "fault");
    until("the record", 2, || !bench.told.lock().unwrap().records.is_empty());
    let fault = &bench.record()["fault"];
    assert_eq!((fault["snapshot"]["mode"].as_str(), &fault["snapshot"]["faults"]), (Some("velocity"), &fault["faults"]), "{fault}");
    assert_eq!(bench.view()["fault"]["record"], bench.record()["id"]);
}

#[test]
#[ignore = "needs the simulator"]
fn nothing_runs_after_a_new_connection_or_a_restart() {
    let bench = Bench::connected(calibrated_flash(), &[]);
    let permit = bench.permit();
    bench.start(Mode::Velocity, &[20.0]);
    assert_eq!(bench.session.restart().unwrap_err().reason, "moving");
    bench.session.disconnect().unwrap();
    assert_eq!(bench.record()["ending"], "disconnect");
    bench.session.connect(bench.source(&[])).unwrap();
    bench.assert_off("connected again");
    until("ready", 10, || bench.view()["ready"]["velocity"] == json!([]));
    assert_eq!(bench.session.start(permit, velocity(20.0)).unwrap_err().reason, "stopped", "a permit of the connection before");
    let before = bench.view()["generation"].as_u64().unwrap();
    bench.session.restart().unwrap();
    assert!(bench.view()["generation"].as_u64().unwrap() > before);
    bench.assert_off("restarted");
}

#[test]
#[ignore = "needs the simulator"]
fn a_motor_whose_watcher_falls_silent_is_off_within_a_second_and_a_little() {
    let bench = Bench::connected(calibrated_flash(), &[]);
    bench.start(Mode::Velocity, &[20.0]);
    thread::sleep(Duration::from_millis(300));
    bench.attended.store(false, SeqCst);
    let silent = Instant::now();
    until("off", 3, || bench.state() == "disabled");
    let took = silent.elapsed();
    println!("off {} ms after the last sign of life was due", took.as_millis());
    assert!(took < Duration::from_millis(1200), "{took:?}");
    until("the record", 1, || !bench.told.lock().unwrap().records.is_empty());
    assert_eq!(bench.record()["ending"], "page-gone");
    bench.attended.store(true, SeqCst);
    thread::sleep(Duration::from_millis(300));
    bench.assert_off("watched again");
}

#[test]
#[ignore = "needs the simulator"]
fn parameters_are_written_read_back_and_stored_without_this_hosts_own_time_limit() {
    let bench = Bench::new(calibrated_flash());
    bench.session.connect(bench.source(&[])).unwrap();
    // At once: the device is still measuring its current zero and answers BUSY.
    let write = |changes: Value| bench.session.write(changes.as_object().unwrap());
    let first = write(json!({ "velocity-bandwidth": 15.0, "velocity-limit": 150.0 })).unwrap();
    assert!(first["outcome"].as_array().unwrap().iter().all(|l| l["ok"] == true), "{first:?}");
    assert_eq!((bench.value("velocity-limit"), bench.view()["status"]["dirty"].as_bool()), (150.0, Some(true)));
    for bad in [json!({}), json!({ "nothing": 1 }), json!({ "commutation-valid": 1 }), json!({ "velocity-limit": "5" })] { assert_eq!(write(bad).unwrap_err().reason, "bad-value"); }
    let refused = write(json!({ "velocity-limit": 1e9 })).unwrap_err();
    assert_eq!((refused.reason.as_str(), refused.more["outcome"][0]["now"].as_f64()), ("partly", Some(150.0)));

    until("ready", 10, || bench.view()["ready"]["velocity"] == json!([]));
    let own = bench.value("command-lease-us");
    bench.start(Mode::Velocity, &[10.0]);
    assert_eq!(bench.value("command-lease-us"), 100_000.0);
    assert_eq!(write(json!({ "velocity-limit": 100.0 })).unwrap_err().reason, "moving");
    bench.session.stop("stopped").unwrap();
    until("the run's end", 1, || bench.view()["run"].is_null());
    bench.session.save().unwrap();
    assert_eq!(bench.view()["status"]["dirty"], false);
    bench.session.restart().unwrap();
    assert_eq!((bench.value("velocity-limit"), bench.value("command-lease-us")), (150.0, own));
}

#[test]
#[ignore = "needs the simulator"]
fn routine_reading_leaves_the_journal_alone() {
    let bench = Bench::connected(calibrated_flash(), &[]);
    bench.start(Mode::Velocity, &[20.0]);
    // What the device answered to the start is noted a moment after the start itself is over.
    until("the last answer is noted", 2, || bench.told.lock().unwrap().journal.iter().any(|e| e["kind"] == "in" && e["text"] == "START"));
    let count = || bench.told.lock().unwrap().journal.len();
    let before = count();
    thread::sleep(Duration::from_millis(2500));
    assert_eq!(count(), before, "{}", bench.told.lock().map_or(json!(null), |t| t.journal.last().cloned().unwrap()));
}

#[test]
#[ignore = "needs the simulator"]
fn this_hosts_time_limit_is_never_stored_whatever_went_wrong_before() {
    let bench = Bench::connected(calibrated_flash(), &[]);
    let lease = || bench.value("command-lease-us");
    let own = lease();
    bench.start(Mode::Velocity, &[10.0]);
    bench.session.stop("stopped").unwrap();
    until("the run's end", 1, || bench.view()["run"].is_null());
    // Refused by the device, so its memory still holds the wide one.
    let refused = bench.session.write(json!({ "command-lease-us": 1000 }).as_object().unwrap()).unwrap_err();
    assert_eq!((refused.reason.as_str(), lease()), ("partly", 100_000.0));
    bench.session.save().unwrap();
    bench.session.restart().unwrap();
    assert_eq!(lease(), own, "after a refused change");

    // Widened, but the answer that says so is lost.
    until("ready", 10, || bench.view()["ready"]["velocity"] == json!([]));
    bench.told.lock().unwrap().sent.clear();
    bench.session.noise().lose_answers(1000);
    let (session, permit) = (bench.session.clone(), bench.permit());
    let started = thread::spawn(move || session.start(permit, velocity(10.0)));
    until("it is sent", 1, || bench.told.lock().unwrap().sent.contains(&"PARAM_WRITE".to_string()));
    thread::sleep(Duration::from_millis(400));
    bench.session.noise().lose_answers(0);
    started.join().unwrap().unwrap_err();
    bench.assert_off("the start failed");
    bench.session.save().unwrap();
    bench.session.restart().unwrap();
    assert_eq!(lease(), own, "after a lost answer");
}

// ── The process ──────────────────────────────────────────────────────────────

struct Host {
    child: Child,
    input: Option<ChildStdin>,
    lines: Receiver<Value>,
    /// The simulator under a name of its own, to see whether it still runs.
    simulator: String,
    _place: Place,
}

impl Host {
    fn say(&mut self, line: Value) {
        writeln!(self.input.as_mut().unwrap(), "{line}").unwrap();
    }

    fn hear(&self, what: &str, mut good: impl FnMut(&Value) -> bool) -> Value {
        let end = Instant::now() + Duration::from_secs(10);
        while Instant::now() < end {
            if let Ok(line) = self.lines.recv_timeout(Duration::from_millis(100)) && good(&line) { return line; }
        }
        panic!("never heard: {what}");
    }

    /// Says that it watches, until `good` is heard.
    fn watching(&mut self, what: &str, mut good: impl FnMut(&Value) -> bool) -> Value {
        let end = Instant::now() + Duration::from_secs(10);
        while Instant::now() < end {
            self.say(json!({ "do": "watch" }));
            let next = Instant::now() + Duration::from_millis(100);
            while let Ok(line) = self.lines.recv_timeout(next.saturating_duration_since(Instant::now())) { if good(&line) { return line; } }
        }
        panic!("never heard: {what}");
    }

    fn turning() -> Self {
        let _place = common::place();
        let folder = folder();
        let name = format!("falcon-{}.exe", folder.file_name().unwrap().to_str().unwrap());
        let path = folder.join(&name);
        std::fs::copy(simulator(), &path).unwrap();
        let mut child = Command::new(env!("CARGO_BIN_EXE_falcon")).arg("host").stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
        let output = BufReader::new(child.stdout.take().unwrap());
        let (to, lines) = channel();
        thread::spawn(move || output.lines().map_while(Result::ok).for_each(|l| drop(to.send(serde_json::from_str(&l).unwrap()))));
        let input = child.stdin.take();
        let mut host = Host { child, input, lines, simulator: name, _place };
        let flash = calibrated_flash();
        let arguments: Vec<&str> = ["--flash", flash.to_str().unwrap()].iter().chain(M2804).copied().collect();
        host.say(json!({ "id": 1, "do": "connect", "args": { "about": { "id": "x" }, "simulator": path, "arguments": arguments } }));
        host.watching("connected", |l| l["answer"] == 1 && l["ok"] == true);
        host.watching("ready", |l| l["state"]["ready"]["velocity"] == json!([]));
        host.say(json!({ "id": 2, "do": "start", "args": { "mode": "velocity", "values": [20], "owner": "page" } }));
        host.watching("started", |l| l["answer"] == 2 && l["ok"] == true);
        host.watching("turning", |l| l["sample"][1].as_f64().is_some_and(|v| v > 15.0));
        assert!(host.motor_exists());
        host
    }

    fn motor_exists(&self) -> bool {
        let list = Command::new("tasklist").args(["/NH", "/FI", &format!("IMAGENAME eq {}", self.simulator)]).output().unwrap();
        String::from_utf8_lossy(&list.stdout).contains("falcon-")
    }
}

impl Drop for Host {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[test]
#[ignore = "needs the simulator"]
fn the_process_stops_a_motor_whose_page_hangs_and_does_not_start_it_again() {
    let mut host = Host::turning();
    // Nothing is said any more, though the pipe is still there.
    let silent = Instant::now();
    host.hear("off", |l| l["state"]["status"]["state"] == "disabled");
    assert!(silent.elapsed() < Duration::from_millis(1300), "{:?}", silent.elapsed());
    host.watching("a still motor", |l| l["sample"][1].as_f64().is_some_and(|v| v.abs() < 1.0));
    let mut on = false;
    for _ in 0..5 { host.watching("a reading", |l| { on |= l["state"]["status"]["state"] == "running"; l.get("sample").is_some() }); }
    assert!(!on);
    // Stop and start asked for in one breath are carried out in that order, and a stop after a start wins.
    host.say(json!({ "id": 3, "do": "start", "args": { "mode": "velocity", "values": [20] } }));
    host.say(json!({ "id": 4, "do": "stop" }));
    let mut answers = Vec::new();
    host.watching("both answers", |l| { if l["answer"].is_u64() { answers.push((l["answer"].as_u64().unwrap(), l["ok"].as_bool().unwrap())); } answers.len() == 2 });
    answers.sort_unstable();
    assert_eq!(answers, [(3, false), (4, true)]);
}

#[test]
#[ignore = "needs the simulator"]
fn the_motor_is_off_when_whoever_started_the_process_is_gone() {
    let mut host = Host::turning();
    host.input = None;
    until("the process has ended", 3, || host.child.try_wait().unwrap().is_some());
    until("the motor is off", 2, || !host.motor_exists());
}

#[test]
#[ignore = "needs the simulator"]
fn the_motor_is_off_when_the_process_is_killed() {
    let mut host = Host::turning();
    host.child.kill().unwrap();
    host.child.wait().unwrap();
    until("the motor is off", 3, || !host.motor_exists());
}
