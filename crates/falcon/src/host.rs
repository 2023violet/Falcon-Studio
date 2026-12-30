//! The session as a process of its own: one JSON object a line, requests in, answers and news out.
//! Whoever started it says `{"do":"watch"}` several times a second; a motor whose watcher falls silent
//! is stopped. The end of the input ends the process, and with it a virtual motor's power; a board is
//! told to stop, and switches off by itself when no command comes.
//!
//! A request is `{"id":1,"do":"start","args":{…}}`, its answer `{"answer":1,"ok":true,…}` or
//! `{"answer":1,"ok":false,"reason":"…",…}`. News is `{"state":…}`, `{"sample":[…],"generation":…}`,
//! `{"journal":…}`, `{"frame":…}` or `{"record":…}`.

use std::io::{BufRead, Write};
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
use std::sync::mpsc::{Sender, channel};
use std::thread;
use std::time::Duration;

use serde_json::{Map, Value, json};

use crate::messages::Mode;
use crate::priority;
use crate::session::{Install, News, Permit, Refusal, Reply, Session, Source, Stage, Start, To, Trial};

/// How long the motor may move while nobody says that it is watched.
const PATIENCE: Duration = Duration::from_secs(1);
/// So many readings and frames nobody has read yet, and further ones are left out until there is room again.
const BACKLOG: usize = 20_000;

/// `port` is the only serial port that can be connected; whoever asks cannot name another.
pub fn serve(input: impl BufRead, mut output: impl Write + Send + 'static, port: Option<String>) {
    // A process with a part of it missing must not keep a motor turning. Its end switches a virtual one off.
    let report = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        report(info);
        std::process::abort();
    }));
    priority::raise();
    let (out, lines) = channel::<Value>();
    let backlog = Arc::new(AtomicUsize::new(0));
    let left = backlog.clone();
    let writer = thread::spawn(move || {
        for line in lines {
            if line.get("sample").or_else(|| line.get("frame")).is_some() { left.fetch_sub(1, SeqCst); }
            if writeln!(output, "{line}").and_then(|()| output.flush()).is_err() { return; }
        }
    });
    let news = out.clone();
    let session = Session::new(PATIENCE, move |n| {
        if matches!(n, News::Sample { .. } | News::Frame(_)) {
            if backlog.load(SeqCst) >= BACKLOG { return; }
            backlog.fetch_add(1, SeqCst);
        }
        let _ = news.send(match n {
            News::State(state) => json!({ "state": state }),
            News::Sample { generation, row } => json!({ "sample": row.json(), "generation": generation }),
            News::Journal(entry) => json!({ "journal": entry }),
            News::Frame(frame) => json!({ "frame": frame }),
            News::Record(record) => json!({ "record": record }),
        });
    });
    let _ = out.send(json!({ "state": session.view() }));
    for line in input.lines() {
        let Ok(line) = line else { break };
        if writer.is_finished() { break; }
        let Ok(Value::Object(mut request)) = serde_json::from_str(&line) else { continue };
        let args = match request.remove("args") { Some(Value::Object(args)) => args, _ => Map::new() };
        take(&session, &out, port.clone(), request.get("id").cloned(), request.get("do").and_then(Value::as_str).unwrap_or_default(), args);
    }
    // A firmware that is being put in is not left half done.
    while matches!(session.disconnect(), Err(why) if why.reason == "updating") { thread::sleep(Duration::from_millis(50)); }
}

fn take(session: &Session, out: &Sender<Value>, port: Option<String>, id: Option<Value>, what: &str, args: Map<String, Value>) {
    let answer = |out: &Sender<Value>, id: Option<Value>, reply: Reply| {
        let Some(id) = id else { return };
        let (ok, mut line) = match reply {
            Ok(more) => (true, more),
            Err(why) => { let mut more = why.more; more.insert("reason".into(), why.reason.into()); (false, more) }
        };
        line.insert("answer".into(), id);
        line.insert("ok".into(), ok.into());
        let _ = out.send(line.into());
    };
    // What must happen in the order it was asked happens here; the waiting for its outcome does not.
    match what {
        "watch" => return session.watched(),
        "note" => return session.note(args.get("text").and_then(Value::as_str).unwrap_or_default(), args.get("more").and_then(Value::as_object).cloned().unwrap_or_default()),
        "target" => return answer(out, id, numbers(&args, "values").map_or(Err("bad-value".into()), |v| session.retarget(v))),
        _ => {}
    }
    let stopping = (what == "stop").then(|| session.halt(args.get("why").and_then(Value::as_str).unwrap_or("stopped")));
    let permit = session.permit();
    let (session, out, what) = (session.clone(), out.clone(), what.to_string());
    thread::spawn(move || {
        let reply = match stopping { Some(halt) => halt.confirm(), None => carry_out(&session, permit, port, &what, &args) };
        answer(&out, id, reply);
    });
}

fn carry_out(session: &Session, permit: Permit, port: Option<String>, what: &str, args: &Map<String, Value>) -> Reply {
    let text = |name: &str| args.get(name).and_then(Value::as_str).map(String::from);
    let number = |name: &str| args.get(name).and_then(Value::as_f64);
    let owner = text("owner");
    match what {
        "connect" => session.connect(source(port, args)?),
        "inspect" => session.inspect(text("image").and_then(|t| bytes(&t)).ok_or("bad-value")?),
        "update" => {
            let image = text("image").and_then(|t| bytes(&t)).ok_or("bad-value")?;
            let named = args.contains_key("simulator") || args.contains_key("board");
            let source = if named { Some(source(port, args)?) } else { None };
            session.update(Install { image, older: args.get("older") == Some(&Value::Bool(true)), kept: text("kept").ok_or("bad-value")?.into(), source })
        }
        "disconnect" => session.disconnect(),
        "restart" => session.restart(),
        "start" => {
            let (Some(mode), Some(values)) = (text("mode").and_then(|m| Mode::named(&m)), numbers(args, "values")) else { return Err("bad-value".into()) };
            if args.get("seconds").is_some_and(|v| !v.is_null()) && number("seconds").is_none() { return Err("bad-value".into()); }
            session.start(permit, Start { mode, values, seconds: number("seconds"), owner })
        }
        "rehearse" => session.rehearse(permit, owner),
        "trial" => {
            let (Some(mode), Some(value)) = (text("loop").and_then(|m| Mode::named(&m)), number("value")) else { return Err("bad-value".into()) };
            let given = |name: &str| args.get(name).is_some_and(|v| !v.is_null());
            if ["from", "length"].iter().any(|name| given(name) && number(name).is_none()) { return Err("bad-value".into()); }
            session.trial(permit, Trial { mode, value, from: number("from").unwrap_or(0.0), length: number("length"), owner })
        }
        "calibrate" => session.calibrate(permit, Stage { name: text("stage").unwrap_or_default(), owner }),
        "write" => session.write(args.get("changes").and_then(Value::as_object).ok_or("bad-value")?),
        "save" => session.save(),
        "clear" => session.clear_fault(),
        _ => Err("unknown".into()),
    }
}

/// Which motor is meant.
fn source(port: Option<String>, args: &Map<String, Value>) -> Result<Source, Refusal> {
    let path = |name: &str| args.get(name).and_then(Value::as_str).map(PathBuf::from);
    let to = match (path("simulator"), path("board")) {
        (None, Some(kept)) => To::Board { port: port.ok_or("no-board")?, kept },
        (None, None) => return Err("bad-value".into()),
        (Some(simulator), kept) => {
            let words = args.get("arguments").and_then(Value::as_array).and_then(|a| a.iter().map(|w| w.as_str().map(String::from)).collect::<Option<Vec<_>>>());
            let arguments = words.ok_or("bad-value")?;
            match kept {
                None => To::Virtual { simulator, arguments },
                // Locked unless it is said that it is not.
                Some(kept) => To::Practice { simulator, arguments, locked: args.get("locked") != Some(&Value::Bool(false)), kept },
            }
        }
    };
    Ok(Source { about: args.get("about").and_then(Value::as_object).cloned().unwrap_or_default(), to })
}

/// A file, written as two hexadecimal digits a byte.
fn bytes(text: &str) -> Option<Vec<u8>> {
    if !text.len().is_multiple_of(2) || !text.bytes().all(|b| b.is_ascii_hexdigit()) { return None; }
    (0..text.len()).step_by(2).map(|i| u8::from_str_radix(&text[i..i + 2], 16).ok()).collect()
}

fn numbers(args: &Map<String, Value>, name: &str) -> Option<Vec<f64>> {
    args.get(name)?.as_array()?.iter().map(Value::as_f64).collect()
}
