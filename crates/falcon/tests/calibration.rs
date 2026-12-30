//! Calibration and trials on the firmware's own simulator. All six steps from nothing take about
//! three minutes, for the virtual motor turns in real time.

mod common;

use std::sync::atomic::Ordering::SeqCst;
use std::thread;
use std::time::{Duration, Instant};

use common::{Bench, calibrated_flash, folder, until};
use falcon::messages::Mode;
use falcon::parameters::TABLES;
use falcon::session::{Stage, Trial};
use serde_json::{Map, Value, json};

fn write(bench: &Bench, name: &str, value: f64) {
    bench.session.write(&Map::from_iter([(name.to_string(), json!(value))])).unwrap();
}

fn stage(name: &str) -> Stage {
    Stage { name: name.into(), owner: Some("a".into()) }
}

fn root_mean_square(values: impl Iterator<Item = f64>) -> f64 {
    let (n, sum) = values.fold((0.0, 0.0), |(n, sum), v| (n + 1.0, sum + v * v));
    (sum / n).sqrt()
}

/// What the firmware may leave out as noise, in amperes: it does so below 0.5 mA, and what it then finds differs a little each time.
const FAINT: f64 = 0.0007;

/// The part of a table that repeats this many times a turn: its size, and itself.
fn wave(table: &[f64], order: usize) -> (f64, Vec<f64>) {
    let n = table.len() as f64;
    let angle = |i: usize| std::f64::consts::TAU * order as f64 * i as f64 / n;
    let sum = |wave: fn(f64) -> f64| table.iter().enumerate().map(|(i, v)| v * wave(angle(i))).sum::<f64>() * 2.0 / n;
    let (c, s) = (sum(f64::cos), sum(f64::sin));
    (c.hypot(s), (0..table.len()).map(|i| c * angle(i).cos() + s * angle(i).sin()).collect())
}

/// Takes out what only one of the two tables has, if it is so faint that the firmware may have left it out of the other.
fn leave_out_the_doubtful(a: &mut [f64], b: &mut [f64]) {
    for order in 1..=128 {
        let ((in_a, _), (in_b, _)) = (wave(a, order), wave(b, order));
        let (one, size, other) = if in_a > in_b { (&mut *a, in_a, in_b) } else { (&mut *b, in_b, in_a) };
        if other > 0.0001 || !(0.0004..FAINT).contains(&size) { continue; }
        println!("table cogging: {:.2} mA, {order} times a turn, is in one table only", size * 1e3);
        let (_, part) = wave(one, order);
        for (v, w) in one.iter_mut().zip(part) { *v -= w; }
    }
}

#[test]
fn only_what_the_firmware_may_have_left_out_is_left_out() {
    let made = |waves: &[(f64, f64)]| -> Vec<f64> { (0..1024).map(|i| waves.iter().map(|(size, order)| size * (std::f64::consts::TAU * order * f64::from(i) / 1024.0 + 0.3).cos()).sum()).collect() };
    let apart = |a: &[f64], b: &[f64]| a.iter().zip(b).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max);
    let main = (0.0098, 7.0);
    let (mut a, mut b) = (made(&[main, (0.00058, 35.0)]), made(&[main, (0.00055, 14.0)]));
    leave_out_the_doubtful(&mut a, &mut b);
    assert!(apart(&a, &b) < 1e-9);
    let (mut a, mut b) = (made(&[main, (0.0009, 14.0)]), made(&[main]));
    leave_out_the_doubtful(&mut a, &mut b);
    assert!(apart(&a, &b) > 0.0008, "too large to be left out by chance");
}

/// Against the storage the Node host left after the same six steps on the same virtual motor.
#[test]
#[ignore = "needs the simulator, about three minutes"]
fn six_steps_from_nothing_find_what_the_program_before_found() {
    let bench = Bench::connected(folder().join("new.flash"), &[]);
    assert_eq!(bench.session.calibrate(bench.permit(), stage("cogging")).unwrap_err().reason, "no-commutation");
    for name in ["rotor", "electrical", "inertia", "encoder", "cogging", "encoder-fine"] {
        until("the current zero", 20, || bench.value("commutation-valid") == 0.0 || bench.value("adc-zero-state") == 1.0);
        if name == "inertia" {
            write(&bench, "velocity-limit", 50.0);
            write(&bench, "inertia-travel", 520.0);
        }
        let began = Instant::now();
        let mut view;
        let mut tries = 0;
        loop {
            bench.session.calibrate(bench.permit(), stage(name)).unwrap();
            until(name, 120, || bench.view()["calibration"]["running"] == false);
            view = bench.view();
            tries += 1;
            // Before the encoder is corrected the device refuses about one inertia in five as too scattered,
            // whichever program asks. A person tries again. Nothing else may fail.
            if name != "inertia" || tries == 5 || view["calibration"]["failure"] != "INERTIA" { break; }
            println!("{name}: refused by the device, once more");
            until("the current zero", 20, || bench.value("adc-zero-state") == 1.0);
        }
        assert_eq!((&view["results"][name]["ok"], view["moving"].as_bool()), (&json!(true), Some(false)), "{name}: {}", view["calibration"]);
        println!("{name}: {:.0} s", began.elapsed().as_secs_f64());
        until("its record", 2, || bench.told.lock().unwrap().records.last().is_some_and(|r| r["kind"] == "calibration" && r["loop"] == name));
    }
    let unfinished = bench.told.lock().unwrap().unfinished.clone();
    assert!(unfinished.is_empty(), "{unfinished:?}");
    assert_eq!(bench.view()["status"]["dirty"], true, "what was found is not stored yet");
    write(&bench, "velocity-limit", 200.0);
    bench.session.save().unwrap();
    let found = bench.view();
    drop(bench);

    let old = Bench::connected(calibrated_flash(), &[]);
    let before = old.view();
    let mut worst = (0.0, "");
    for p in TABLES[0].parameters.iter().filter(|p| p.saved) {
        let (Some(new), Some(old)) = (found["values"][p.name].as_f64(), before["values"][p.name].as_f64()) else {
            assert_eq!(found["values"][p.name], before["values"][p.name], "{}", p.name);
            continue;
        };
        let apart = if new == old { 0.0 } else { (new - old).abs() / old.abs().max(new.abs()) };
        if apart > 0.0 { println!("{:28} {old:>12.6} before, {new:>12.6} now, {:.2} %", p.name, apart * 100.0); }
        if apart > worst.0 { worst = (apart, p.name); }
    }
    for name in ["cogging", "encoder", "encoderFine"] {
        let numbers = |view: &Value| -> Vec<f64> { view["tables"][name].as_array().unwrap().iter().map(|v| v.as_f64().unwrap()).collect() };
        let (mut new, mut old) = (numbers(&found), numbers(&before));
        assert_eq!(new.len(), old.len(), "{name}");
        // Which of the faintest waves are in the table differs from one time to the next, whichever program asks.
        if name == "cogging" { leave_out_the_doubtful(&mut new, &mut old); }
        let apart = root_mean_square(new.iter().zip(&old).map(|(a, b)| a - b)) / root_mean_square(old.iter().copied());
        println!("table {name}: {:.2} % apart", apart * 100.0);
        if apart > worst.0 { worst = (apart, name); }
    }
    assert!(worst.0 <= 0.05, "{} is {:.1} % away", worst.1, worst.0 * 100.0);
}

#[test]
#[ignore = "needs the simulator"]
fn a_calibration_is_ended_by_a_stop_and_by_a_watcher_that_falls_silent() {
    let bench = Bench::connected(calibrated_flash(), &[]);
    // While it still waits for the rotor to rest, the device has not been asked at all.
    let (session, permit) = (bench.session.clone(), bench.permit());
    until("a reading", 2, || !bench.told.lock().unwrap().rows.is_empty());
    let settled = bench.last().t > 0.5;
    let asked = thread::spawn(move || session.calibrate(permit, stage("rotor")));
    bench.session.stop("stopped").unwrap();
    let answer = asked.join().unwrap();
    assert!(answer.is_ok() || answer.unwrap_err().reason == "stopped");
    bench.assert_off(if settled { "stopped at once" } else { "stopped while waiting" });

    let measuring = || bench.view()["calibration"]["state"].as_str().is_some_and(|s| ["ALIGN", "SWEEP"].contains(&s));
    bench.session.calibrate(bench.permit(), stage("rotor")).unwrap();
    until("it measures", 20, measuring);
    assert_eq!(bench.view()["owner"], "a");
    bench.session.stop("stopped").unwrap();
    assert_eq!((&bench.view()["calibration"]["state"], &bench.view()["calibration"]["failure"]), (&json!("FAILED"), &json!("ABORTED")));
    until("its record", 2, || bench.view()["results"]["rotor"]["ok"] == false);
    bench.assert_off("stopped while measuring");

    bench.session.calibrate(bench.permit(), stage("rotor")).unwrap();
    until("it measures again", 20, measuring);
    bench.attended.store(false, SeqCst);
    let silent = Instant::now();
    until("it has ended", 3, || bench.view()["calibration"]["running"] == false);
    println!("ended {} ms after the last sign of life was due", silent.elapsed().as_millis());
    assert!(silent.elapsed() < Duration::from_millis(1300));
    bench.attended.store(true, SeqCst);
    bench.assert_off("nobody watched");
    assert_eq!(bench.value("commutation-valid"), 1.0, "what was stored is still in force");
    let unfinished = bench.told.lock().unwrap().unfinished.clone();
    assert!(unfinished.is_empty(), "whoever hears that it is over hears the result too: {unfinished:?}");
}

#[test]
#[ignore = "needs the simulator"]
fn a_calibration_waits_for_the_rotor_to_rest_and_a_stop_then_keeps_it_from_starting() {
    let bench = Bench::connected(calibrated_flash(), &["--load-torque-nm", "0.0025,4000000"]);
    // At 3 rad/s it would have been moving for 6 ms and turned by less than counts as moving.
    until("the rotor is dragged round", 10, || bench.last().velocity.is_some_and(|v| v.abs() > 20.0));
    bench.told.lock().unwrap().sent.clear();
    let (session, permit) = (bench.session.clone(), bench.permit());
    let asked = thread::spawn(move || session.calibrate(permit, stage("rotor")));
    until("it waits", 2, || asked.is_finished() || bench.view()["calibration"]["state"] == "WAITING");
    if asked.is_finished() { panic!("it did not wait: {:?}", asked.join().unwrap()); }
    assert_eq!((bench.view()["moving"].as_bool(), bench.view()["owner"].as_str()), (Some(true), Some("a")));
    thread::sleep(Duration::from_millis(700));
    assert_eq!(bench.view()["calibration"]["state"], "WAITING");
    bench.session.stop("stopped").unwrap();
    assert_eq!(asked.join().unwrap().unwrap_err().reason, "stopped");
    assert!(!bench.told.lock().unwrap().sent.contains(&"CALIBRATE_START".to_string()));
}

#[test]
#[ignore = "needs the simulator"]
fn trials_record_a_step_of_each_loop_and_a_stop_ends_one() {
    let bench = Bench::connected(calibrated_flash(), &[]);
    let trial = |mode, value, from, length| bench.session.trial(bench.permit(), Trial { mode, value, from, length, owner: None });
    assert_eq!(trial(Mode::Velocity, 0.2, 0.0, None).unwrap_err().reason, "small-step");
    assert_eq!(trial(Mode::Velocity, 5000.0, 0.0, None).unwrap_err().reason, "bad-value");
    assert_eq!(trial(Mode::Velocity, 20.0, 0.0, Some(3.0)).unwrap_err().reason, "bad-value");

    for (mode, value, part) in [(Mode::Current, 0.2, "fast"), (Mode::Velocity, 40.0, "edge"), (Mode::Position, 1.0, "edge")] {
        let id = trial(mode, value, 0.0, None).unwrap()["id"].clone();
        let record = bench.record();
        assert_eq!((&record["id"], record["kind"].as_str(), record["loop"].as_str(), record["ending"].as_str()), (&id, Some("trial"), Some(mode.name()), Some("finished")));
        let edge = &record[part];
        let number = |name: &str| edge[name].as_f64().unwrap();
        assert_eq!(["id", "iq", "codes"].map(|n| edge[n].as_array().unwrap().len()), [1024; 3]);
        // The step lies between the bounds given for it: the current it asks for shows only after the first.
        let (from, to) = (number("earliest"), number("at"));
        println!("{}: the step between {:.1} and {:.1} ms", mode.name(), from * 1e3, to * 1e3);
        assert!(from > 0.0 && from < to && to - from < 0.03, "{from} to {to}");
        if mode == Mode::Current {
            let current: Vec<f64> = edge["id"].as_array().unwrap().iter().map(|v| v.as_f64().unwrap()).collect();
            let risen = current.iter().position(|a| *a > 0.1).unwrap() as f64 * number("periodS");
            assert!(risen >= from && risen <= to + 0.005, "risen at {risen}, expected from {from} to {to}");
        }
        assert_eq!(record["fast"].is_object(), mode != Mode::Position);
        bench.assert_off(mode.name());
    }

    let (session, permit) = (bench.session.clone(), bench.permit());
    let asked = thread::spawn(move || session.trial(permit, Trial { mode: Mode::Velocity, value: 20.0, from: 5.0, length: None, owner: None }));
    until("it turns", 3, || bench.last().velocity.is_some_and(|v| v > 3.0));
    bench.session.stop("stopped").unwrap();
    assert_eq!(asked.join().unwrap().unwrap_err().reason, "trial-stopped");
    bench.assert_off("a trial stopped half-way");
}

#[test]
#[ignore = "needs the simulator"]
fn a_calibration_nobody_knows_the_outcome_of_is_stopped() {
    let bench = Bench::connected(calibrated_flash(), &[]);
    until("the rotor has been seen to rest", 3, || bench.last().t > 1.0);
    bench.told.lock().unwrap().sent.clear();
    let sent = |name: &str| bench.told.lock().unwrap().sent.contains(&name.to_string());
    // The device hears and begins; what it says about that is lost.
    bench.session.noise().lose_answers(1000);
    let (session, permit) = (bench.session.clone(), bench.permit());
    let asked = thread::spawn(move || session.calibrate(permit, stage("rotor")));
    let end = Instant::now() + Duration::from_millis(1200);
    while Instant::now() < end && !sent("STOP") { thread::sleep(Duration::from_millis(1)); }
    let stopped = sent("STOP");
    bench.session.noise().lose_answers(0);
    assert_eq!(asked.join().unwrap().unwrap_err().reason, "no-reply");
    assert!(sent("CALIBRATE_START") && stopped, "nothing stopped it");
    bench.assert_off("its outcome was unknown");
}

#[test]
#[ignore = "needs the simulator"]
fn a_stop_during_anything_arrives_on_a_line_that_loses_every_fifth_frame() {
    let bench = Bench::connected(calibrated_flash(), &[]);
    until("the rotor has been seen to rest", 3, || bench.last().t > 1.0);
    let mut slowest = Duration::ZERO;
    let mut came = [0; 3];
    for round in 0..24 {
        let after = Duration::from_millis([3, 12, 30, 70, 150, 300, 500, 800][round / 3]);
        bench.told.lock().unwrap().sent.clear();
        bench.session.noise().lose(200);
        let (session, permit) = (bench.session.clone(), bench.permit());
        let asked = thread::spawn(move || match round % 3 {
            0 => session.start(permit, falcon::session::Start { mode: Mode::Velocity, values: vec![20.0], seconds: None, owner: None }),
            1 => session.trial(permit, Trial { mode: Mode::Velocity, value: 10.0, from: 0.0, length: None, owner: None }),
            _ => session.calibrate(permit, stage("rotor")),
        });
        thread::sleep(after);
        came[round % 3] += u32::from(bench.view()["moving"] == true);
        let from = Instant::now();
        let stopped = bench.session.stop("stopped");
        slowest = slowest.max(from.elapsed());
        assert!(stopped.is_ok(), "{round}: {stopped:?}");
        let _ = asked.join().unwrap();
        bench.session.noise().lose(0);
        // Several commands lost in a row, and the device has switched off by itself before the stop came.
        if bench.state() == "fault" {
            assert_eq!(bench.view()["status"]["faults"], json!(["COMMAND_TIMEOUT"]), "{round}");
            until("the fault is recorded", 2, || bench.view()["run"].is_null());
            bench.session.clear_fault().unwrap();
        }
        bench.assert_off(&format!("round {round}"));
        let sent = bench.told.lock().unwrap().sent.clone();
        let last = sent.iter().rposition(|name| name == "STOP").unwrap();
        let late: Vec<_> = sent[last..].iter().filter(|n| ["ARM", "START", "SETPOINT", "SET_MODE", "CALIBRATE_START", "FAST_RECORD"].contains(&n.as_str())).collect();
        assert!(late.is_empty(), "{round}: {late:?}");
    }
    println!("slowest stop {} ms; moving when stopped: {came:?} of 8 starts, trials, calibrations", slowest.as_millis());
    assert!(came.iter().all(|n| *n >= 4), "{came:?}: the stops missed what they were to stop");
}
