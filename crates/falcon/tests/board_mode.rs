//! A virtual motor that is treated as a real board: a slow line, the fixed limits, and a stop that
//! nobody asked for when something goes wrong. No serial port is opened, and nothing here is evidence
//! about a physical motor.

mod common;

use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering::SeqCst;
use std::thread;
use std::time::{Duration, Instant};

use common::{Bench, calibrated_flash, folder, until};
use falcon::messages::Mode;
use falcon::session::{Refusal, Source, Stage, Start, To, Trial};
use serde_json::{Value, json};

fn source(bench: &Bench, locked: bool, kept: &Path, more: &[&str]) -> Source {
    let Source { about, to } = bench.source(more);
    let To::Virtual { simulator, arguments } = to else { unreachable!() };
    Source { about, to: To::Practice { simulator, arguments, locked, kept: kept.into() } }
}

/// Connected as one whose firmware is not locked, after it was seen locked.
fn unlocked(more: &[&str]) -> (Bench, PathBuf) {
    unlocked_with(calibrated_flash(), more)
}

fn unlocked_with(flash: PathBuf, more: &[&str]) -> (Bench, PathBuf) {
    let bench = Bench::new(flash);
    let kept = folder().join("board.json");
    bench.session.connect(source(&bench, true, &kept, &[])).unwrap();
    bench.session.disconnect().unwrap();
    bench.session.connect(source(&bench, false, &kept, more)).unwrap();
    until("ready to run", 10, || bench.view()["ready"]["velocity"] == json!([]));
    (bench, kept)
}

fn slowly(speed: f64, seconds: f64) -> Start {
    Start { mode: Mode::Velocity, values: vec![speed], seconds: Some(seconds), owner: Some("a".into()) }
}

fn over(bench: &Bench, ending: &str, within: Duration) -> Duration {
    let since = Instant::now();
    until(&format!("the end: {ending}"), within.as_secs() + 1, || bench.view()["run"].is_null());
    let took = since.elapsed();
    assert_eq!(bench.record()["ending"], ending);
    assert!(took <= within, "{ending} took {took:?}");
    bench.assert_off(ending);
    assert_eq!(bench.view()["unstopped"], false);
    took
}

fn sent(bench: &Bench) -> Vec<String> {
    bench.told.lock().unwrap().sent.clone()
}

#[test]
#[ignore = "needs the simulator"]
fn a_locked_board_is_rehearsed_and_nothing_stays_with_it() {
    let bench = Bench::new(calibrated_flash());
    let kept = folder().join("board.json");
    let before = std::fs::read(&bench.flash).unwrap();
    bench.session.connect(source(&bench, true, &kept, &[])).unwrap();
    let first = bench.view();
    assert_eq!((&first["board"]["locked"], &first["device"]["locked"], &first["source"]["kind"]), (&json!(true), &json!(true), &json!("virtual")));
    assert!(kept.exists());

    let why = bench.session.start(bench.permit(), slowly(3.0, 3.0)).unwrap_err();
    assert_eq!((why.reason.as_str(), &why.more["result"]), ("device", &json!("OUTPUT_LOCKED")));
    bench.assert_off("after a refused start");
    let asked = sent(&bench);
    assert_eq!(asked.iter().filter(|n| *n == "ARM").count(), 1, "asked once");
    assert!(!asked.contains(&"START".to_string()));
    let now = bench.view();
    for (name, limit) in [("iq-limit", 0.6), ("current-limit", 1.0), ("trip-overcurrent", 1.5), ("velocity-limit", 10.0), ("trip-overspeed", 20.0), ("command-lease-us", 100_000.0)] {
        assert!((now["values"][name].as_f64().unwrap() - limit).abs() < 1e-6, "{name}");
    }
    assert_eq!(now["status"]["dirty"], false, "nobody is asked to save the limits");

    bench.told.lock().unwrap().sent.clear();
    bench.session.rehearse(bench.permit(), Some("a".into())).unwrap();
    assert_eq!(bench.session.retarget(vec![1.0]).unwrap_err().reason, "not-running");
    thread::sleep(Duration::from_secs(3));
    let view = bench.view();
    assert_eq!((view["run"]["kind"].as_str(), view["status"]["state"].as_str()), (Some("rehearsal"), Some("disabled")));
    println!("rehearsed: {}", view["link"]);
    assert!(view["link"]["commands"].as_u64().unwrap() > 100 && view["link"]["longestMs"].as_f64().unwrap() <= 70.0);
    bench.session.stop("stopped").unwrap();
    bench.assert_off("after the rehearsal");
    assert!(sent(&bench).iter().all(|n| n != "ARM" && n != "START"));

    // Switched off and on: everything is as before.
    bench.session.disconnect().unwrap();
    assert_eq!(std::fs::read(&bench.flash).unwrap(), before, "something was stored");
    bench.session.connect(source(&bench, true, &kept, &[])).unwrap();
    assert_eq!(bench.view()["values"]["iq-limit"], first["values"]["iq-limit"]);
}

#[test]
#[ignore = "needs the simulator"]
fn a_board_turns_slowly_for_the_time_it_was_given_and_stops_when_told() {
    let (bench, _) = unlocked(&[]);
    for speed in [3.0, -5.0] {
        let since = Instant::now();
        bench.session.start(bench.permit(), slowly(speed, 3.0)).unwrap();
        over(&bench, "time-up", Duration::from_secs(4));
        assert!(since.elapsed() > Duration::from_secs(3));
        let record = bench.record();
        let rows: Vec<Vec<f64>> = record["rows"].as_array().unwrap().iter().filter(|r| r[7].is_number()).map(|r| (0..3).map(|i| r[i].as_f64().unwrap()).collect()).collect();
        let (from, to) = (&rows[rows.len() / 2], &rows[rows.len() - 1]);
        let mean = (to[2] - from[2]) / (to[0] - from[0]);
        println!("{speed} rad/s: mean {mean:.3} over {:.1} s, {} readings", to[0] - from[0], rows.len());
        assert!((mean - speed).abs() <= 0.2, "{mean}");
        assert!((record["parameters"]["iq-limit"].as_f64().unwrap() - 0.6).abs() < 1e-6);
    }

    bench.session.start(bench.permit(), slowly(5.0, 10.0)).unwrap();
    assert_eq!(bench.session.retarget(vec![5.1]).unwrap_err().reason, "over-board-speed");
    bench.session.retarget(vec![-2.0]).unwrap();
    thread::sleep(Duration::from_millis(700));
    let asked = Instant::now();
    bench.session.stop("stopped").unwrap();
    println!("confirmed off after {:?}", asked.elapsed());
    assert!(asked.elapsed() < Duration::from_millis(300));

    bench.session.start(bench.permit(), slowly(5.0, 10.0)).unwrap();
    bench.attended.store(false, SeqCst);
    until("the stop", 2, || bench.view()["run"]["phase"] == "stopping");
    let entry = bench.told.lock().unwrap().journal.iter().find(|e| e["text"] == "stop" && e["why"] == "page-gone").cloned().unwrap();
    assert_eq!(entry["result"], Value::Null, "the device has not answered yet");
    over(&bench, "page-gone", Duration::from_millis(1500));
}

#[test]
#[ignore = "needs the simulator"]
fn everything_else_is_refused_before_it_leaves_this_computer() {
    let bench = Bench::new(calibrated_flash());
    let kept = folder().join("board.json");
    assert_eq!(bench.session.connect(source(&bench, false, &kept, &[])).unwrap_err().reason, "board-unknown");
    assert_eq!(bench.view()["phase"], "closed");
    bench.session.connect(source(&bench, true, &kept, &[])).unwrap();
    bench.session.disconnect().unwrap();
    // Another motor, or another calibration, as the values show.
    let text = std::fs::read_to_string(&kept).unwrap();
    let mut other: Value = serde_json::from_str(&text).unwrap();
    other["values"]["electrical-offset"] = json!(other["values"]["electrical-offset"].as_f64().unwrap() + 0.01);
    std::fs::write(&kept, other.to_string()).unwrap();
    let why = bench.session.connect(source(&bench, false, &kept, &[])).unwrap_err();
    assert_eq!((why.reason.as_str(), &why.more["differs"][0]["name"]), ("board-differs", &json!("electrical-offset")));
    std::fs::write(&kept, text).unwrap();
    bench.session.connect(source(&bench, false, &kept, &[])).unwrap();
    until("ready to run", 10, || bench.view()["ready"]["velocity"] == json!([]));

    bench.told.lock().unwrap().sent.clear();
    let s = &bench.session;
    let refused = |answer: Result<serde_json::Map<String, Value>, Refusal>, reason: &str| assert_eq!(answer.unwrap_err().reason, reason);
    refused(s.save(), "not-on-a-board");
    refused(s.restart(), "not-on-a-board");
    refused(s.write(json!({ "iq-limit": 0.6 }).as_object().unwrap()), "not-on-a-board");
    for name in ["rotor", "electrical", "inertia", "encoder", "cogging", "encoder-fine"] {
        refused(s.calibrate(bench.permit(), Stage { name: name.into(), owner: None }), "not-on-a-board");
    }
    refused(s.trial(bench.permit(), Trial { mode: Mode::Velocity, value: 2.0, from: 0.0, length: None, owner: None }), "not-on-a-board");
    for (mode, values) in [(Mode::Current, vec![0.0, 0.1]), (Mode::Position, vec![0.0]), (Mode::Impedance, vec![0.0; 5])] {
        refused(s.start(bench.permit(), Start { mode, values, seconds: None, owner: None }), "not-on-a-board");
    }
    refused(s.start(bench.permit(), slowly(5.01, 1.0)), "over-board-speed");
    refused(s.start(bench.permit(), slowly(-50.0, 1.0)), "over-board-speed");
    for seconds in [10.1, 0.0, -1.0, f64::NAN] { refused(s.start(bench.permit(), slowly(1.0, seconds)), "bad-value"); }
    refused(s.rehearse(bench.permit(), None), "not-locked");
    let changes: Vec<_> = sent(&bench).into_iter().filter(|n| !n.ends_with("_READ") && n != "PARAM_READ_BATCH").collect();
    assert_eq!(changes, Vec::<String>::new());
    assert_eq!(bench.view()["phase"], "open", "none of them broke the connection");
}

/// Asks for 3 rad/s from a motor whose stored zero is wrong. How it ended, and the fastest reading.
fn with_zero_off_by(degrees: f64) -> (String, f64) {
    // The simulated motor's zero is at 1.1 rad, and so is the stored one.
    let zero = (1.1 + degrees.to_radians()).rem_euclid(std::f64::consts::TAU).to_string();
    let (bench, _) = unlocked(&["--motor-offset-rad", &zero]);
    let since = Instant::now();
    bench.session.start(bench.permit(), slowly(3.0, 10.0)).unwrap();
    until("the end", 11, || bench.view()["run"].is_null());
    let took = since.elapsed();
    bench.assert_off_or_fault();
    let record = bench.record();
    let fastest = record["rows"].as_array().unwrap().iter().filter_map(|r| r[1].as_f64()).fold(0.0, |a: f64, v| a.max(v.abs()));
    println!("{degrees} degrees: {} after {took:.1?}, at most {fastest:.1} rad/s, {}", record["ending"], bench.view()["status"]["faults"]);
    (record["ending"].as_str().unwrap().into(), fastest)
}

#[test]
#[ignore = "needs the simulator"]
fn a_motor_whose_stored_zero_is_wrong_is_stopped() {
    thread::scope(|s| {
        let all = [-80.0, 80.0, 95.0].map(|d| s.spawn(move || with_zero_off_by(d)));
        for run in all {
            let (ending, fastest) = run.join().unwrap();
            assert_eq!(ending, "over-speed");
            assert!(fastest < 20.0, "the firmware's own limit is 20");
        }
    });
}

/// What happens to a motor told to turn at 3 rad/s: how it ended, and the faults the device reports.
fn mishap(more: &[&str]) -> (String, Value) {
    let (bench, _) = unlocked(more);
    bench.session.start(bench.permit(), slowly(3.0, 10.0)).unwrap();
    until("the end", 11, || bench.view()["run"].is_null());
    bench.assert_off_or_fault();
    let view = bench.view();
    println!("{more:?}: {}, {}", bench.record()["ending"], view["status"]["faults"]);
    assert_eq!(view["unstopped"], false);
    (bench.record()["ending"].as_str().unwrap().into(), view["status"]["faults"].clone())
}

/// The simulated motor is switched on for less than a second before it is started, so all of it happens in the run.
#[test]
#[ignore = "needs the simulator"]
fn a_mishap_on_a_board_ends_the_run_whoever_notices_first() {
    thread::scope(|s| {
        let all = [
            (["--friction-nm", "0.05"], "stuck", "STALL"),
            (["--load-torque-nm", "0.06,4000000"], "over-speed", "OVER_SPEED"),
            (["--load-torque-nm", "-0.06,4000000"], "over-speed", "OVER_SPEED"),
            (["--driver-fault-us", "4000000"], "fault", "DRIVER_FAULT"),
            (["--encoder-stuck-us", "4000000"], "no-readings", "SAMPLE_INVALID"),
        ].map(|(more, here, there)| (s.spawn(move || mishap(&more)), here, there));
        for (run, here, there) in all {
            let (ending, faults) = run.join().unwrap();
            assert!(ending == here || (ending == "fault" && faults[0] == there), "{here}: {ending}, {faults}");
        }
    });
}

/// The firmware has its own rule for this, about as quick. Here it is given a longer one.
#[test]
#[ignore = "needs the simulator"]
fn a_motor_that_is_held_is_stopped_without_the_firmware() {
    let flash = calibrated_flash();
    {
        let bench = Bench::connected(flash.clone(), &[]);
        bench.session.write(json!({ "trip-stall-ms": 5000 }).as_object().unwrap()).unwrap();
        bench.session.save().unwrap();
    }
    let (bench, _) = unlocked_with(flash, &["--friction-nm", "0.05"]);
    bench.session.start(bench.permit(), slowly(3.0, 10.0)).unwrap();
    over(&bench, "stuck", Duration::from_secs(5));
}

#[test]
#[ignore = "needs the simulator"]
fn a_motor_that_cannot_be_seen_is_stopped() {
    let (bench, _) = unlocked(&[]);
    bench.session.start(bench.permit(), slowly(5.0, 10.0)).unwrap();
    thread::sleep(Duration::from_millis(500));
    // It still hears every command, so its own time limit does not end this.
    let line = bench.session.noise();
    line.lose_answers(1000);
    until("the stop", 1, || sent(&bench).contains(&"STOP".to_string()));
    line.lose_answers(0);
    over(&bench, "no-readings", Duration::from_secs(1));
}

#[test]
#[ignore = "needs the simulator"]
fn a_refused_start_does_not_change_the_time_of_the_one_under_way() {
    let (bench, _) = unlocked(&[]);
    let (session, permit) = (bench.session.clone(), bench.permit());
    let first = thread::spawn(move || session.start(permit, slowly(3.0, 1.0)));
    until("the first is starting", 2, || bench.view()["run"].is_object());
    assert_eq!(bench.view()["run"]["phase"], "starting");
    let late = bench.session.start(bench.permit(), slowly(3.0, 10.0));
    assert_eq!(late.unwrap_err().reason, "moving");
    first.join().unwrap().unwrap();
    over(&bench, "time-up", Duration::from_millis(1600));
}

#[test]
#[ignore = "needs the simulator"]
fn nothing_starts_when_a_limit_is_not_taken() {
    let (bench, _) = unlocked(&[]);
    bench.session.noise().ignore_writes();
    bench.told.lock().unwrap().sent.clear();
    let why = bench.session.start(bench.permit(), slowly(3.0, 1.0)).unwrap_err();
    println!("{}: {:?}", why.reason, why.more);
    assert!(why.more.contains_key("name"), "it says which one");
    assert!(sent(&bench).iter().all(|n| n != "ARM" && n != "START"));
    bench.assert_off("after a refused start");
}

/// The device has switched on, but the answer that said so was lost.
#[test]
#[ignore = "needs the simulator"]
fn a_start_that_was_never_answered_is_stopped_and_not_called_stopped() {
    let (bench, _) = unlocked(&[]);
    bench.told.lock().unwrap().sent.clear();
    let (session, permit) = (bench.session.clone(), bench.permit());
    let start = thread::spawn(move || session.start(permit, slowly(3.0, 10.0)));
    until("START is sent", 3, || sent(&bench).contains(&"START".to_string()));
    bench.session.noise().lose_answers(1000);
    let why = start.join().unwrap().unwrap_err();
    println!("{}: {}", why.reason, bench.view()["status"]);
    let sent = sent(&bench);
    assert_eq!(sent.iter().filter(|n| *n == "START").count(), 1);
    assert!(sent.iter().rposition(|n| n == "STOP") > sent.iter().rposition(|n| n == "START"));
    // Until that is settled the page must not take it for standing.
    until("nobody saw it stop", 3, || { let view = bench.view(); assert!(view["unstopped"] == true || view["moving"] == true, "{view}"); view["unstopped"] == true });
}

/// Whoever leaves without knowing that the motor stands must be told so for as long as nobody knows.
#[test]
#[ignore = "needs the simulator"]
fn a_board_that_was_not_seen_to_stop_is_not_called_stopped() {
    let (bench, kept) = unlocked(&[]);
    bench.session.start(bench.permit(), slowly(3.0, 10.0)).unwrap();
    thread::sleep(Duration::from_millis(300));
    bench.session.noise().lose_answers(1000);
    assert_eq!(bench.session.disconnect().unwrap_err().reason, "stop-unconfirmed");
    let view = bench.view();
    assert_eq!((&view["phase"], &view["unstopped"]), (&json!("closed"), &json!(true)));

    let Source { about, to } = source(&bench, false, &kept, &[]);
    let To::Practice { arguments, locked, kept, .. } = to else { unreachable!() };
    let nowhere = Source { about, to: To::Practice { simulator: "no-such-program".into(), arguments, locked, kept: kept.clone() } };
    assert_eq!(bench.session.connect(nowhere).unwrap_err().reason, "no-device");
    assert_eq!(bench.view()["unstopped"], true, "it still has not been seen");
    bench.session.connect(source(&bench, false, &kept, &[])).unwrap();
    until("it is seen off", 2, || bench.view()["unstopped"] == false);
}

#[test]
#[ignore = "needs the simulator"]
fn a_board_that_was_restarted_is_a_lost_one() {
    let (bench, _) = unlocked(&[]);
    bench.session.noise().forget_session();
    until("the end of the connection", 1, || bench.view()["phase"] == "lost");
    assert_eq!(bench.view()["unstopped"], false, "nothing had been moving");
}
