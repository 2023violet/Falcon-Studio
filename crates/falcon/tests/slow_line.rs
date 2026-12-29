//! The motor's command over a line as slow as a serial port at 115200 baud. Everything here is a
//! virtual motor. The one figure from hardware is how long reading Board1 took, which the slow line
//! is compared with (docs/evidence/2026-12-22-board1-read-only.md).

mod common;

use std::thread;
use std::time::{Duration, Instant};

use common::load::{Load, PATIENCE};
use common::{Bench, calibrated_flash, folder, motor, place, readings, turn, until};
use falcon::device::Device;
use falcon::drive::{Drive, result_of};
use falcon::messages::Mode;
use falcon::session::{Source, Start, To};
use serde_json::json;

/// The device lets go of the motor after 100 ms without a command.
const LONGEST: Duration = Duration::from_millis(70);

#[test]
#[ignore = "needs the simulator"]
fn reading_takes_as_long_as_it_did_on_board1() {
    let _place = place();
    let motor = motor(&calibrated_flash(), &[]);
    motor.noise().slow();
    let mut device = Device::open(motor).unwrap();
    let mut took: Vec<f64> = (0..300).map(|_| { let at = Instant::now(); device.telemetry().unwrap(); at.elapsed().as_secs_f64() * 1e3 }).collect();
    took.sort_by(f64::total_cmp);
    println!("one reading: median {:.1} ms, 99 % within {:.1} ms, longest {:.1} ms; Board1: 11.9, 19.0, 20.2", took[150], took[297], took[299]);
    assert!((took[150] - 11.9).abs() < 1.5, "{} ms", took[150]);
}

#[test]
#[ignore = "needs the simulator and keeps every processor busy for a minute"]
fn a_busy_computer_does_not_make_the_command_late_on_a_slow_line() {
    // The same as the workbench does it, with its checks and its records: one locked, one turning.
    let practice = |locked: bool| {
        let bench = Bench::patient(calibrated_flash(), PATIENCE);
        let kept = folder().join("board.json");
        let connect = |locked| {
            let Source { about, to: To::Virtual { simulator, arguments } } = bench.source(&[]) else { unreachable!() };
            bench.session.connect(Source { about, to: To::Practice { simulator, arguments, locked, kept: kept.clone() } }).unwrap();
        };
        connect(true);
        if !locked {
            bench.session.disconnect().unwrap();
            connect(false);
            until("ready to run", 10, || bench.view()["ready"]["velocity"] == json!([]));
        }
        bench
    };
    let (rehearsing, turning) = (practice(true), practice(false));
    let _place = place();
    let motor = motor(&calibrated_flash(), &[]);
    let line = motor.noise();
    line.slow();
    let (drive, news) = Drive::new(motor, PATIENCE);
    turn(&drive, 5.0);
    thread::sleep(Duration::from_millis(500));
    readings(&news);
    drive.watched();
    let before = drive.pace();
    let load = Load::start();
    let (session, permit) = (rehearsing.session.clone(), rehearsing.permit());
    let rehearsal = thread::spawn(move || session.rehearse(permit, None).map(|_| ()));
    let turns = thread::spawn(move || {
        let start = |speed| Start { mode: Mode::Velocity, values: vec![speed], seconds: Some(10.0), owner: None };
        for speed in [5.0, -5.0, 3.0, 5.0, -3.0] {
            turning.session.start(turning.permit(), start(speed)).unwrap();
            until("the end of a run", 12, || turning.view()["run"].is_null());
            assert_eq!(turning.record()["ending"], "time-up");
            turning.assert_off("between two runs");
        }
        turning.view()["link"].clone()
    });
    let end = Instant::now() + Duration::from_secs(60);
    let (mut seen, mut stopped) = (0, None);
    while Instant::now() < end && stopped.is_none() {
        drive.watched();
        let new = readings(&news);
        seen += new.len();
        stopped = new.into_iter().find(|r| r.state != "running");
        thread::sleep(Duration::from_millis(100));
    }
    let after = drive.pace();
    assert_eq!(stopped, None, "the motor stopped");
    rehearsal.join().unwrap().unwrap();
    let turned = turns.join().unwrap();
    let ordinary = load.end();
    // An ordinary thread ends it. With every processor busy, that has come 13 s late.
    until("the end of the rehearsal", 10, || rehearsing.view()["run"].is_null());
    let rehearsed = rehearsing.view()["link"].clone();
    println!("rehearsed for a minute: {rehearsed}; five runs of ten seconds: {turned}");
    assert_eq!(rehearsing.record()["ending"], "finished");
    for link in [&rehearsed, &turned] { assert!(link["longestMs"].as_f64().unwrap() <= LONGEST.as_secs_f64() * 1e3, "{link}"); }
    println!(
        "{} commands, longest interval {:.1} ms; an ordinary thread waited up to {:.1} ms; {seen} readings; {:?} damaged, unanswered",
        after.commands - before.commands, after.longest.as_secs_f64() * 1e3, ordinary.as_secs_f64() * 1e3, drive.losses(),
    );
    assert!(ordinary > Duration::from_millis(20), "the computer was not busy, so this shows nothing");
    assert!(after.longest <= LONGEST, "two commands were {:?} apart", after.longest);
    assert_eq!(drive.stop().unwrap()[0], 1);
}

#[test]
#[ignore = "needs the simulator"]
fn a_lost_answer_or_a_pause_does_not_stop_the_motor_and_a_stop_gets_through() {
    let _place = place();
    let motor = motor(&calibrated_flash(), &[]);
    let line = motor.noise();
    line.slow();
    let (drive, news) = Drive::new(motor, Duration::from_secs(1));
    turn(&drive, 5.0);
    thread::sleep(Duration::from_millis(500));
    readings(&news);
    let runs = |what: &str, time: Duration, each: &dyn Fn()| {
        let end = Instant::now() + time;
        while Instant::now() < end {
            drive.watched();
            each();
            for r in readings(&news) { assert_eq!(r.state, "running", "{what}: {:?}", r.faults); }
            thread::sleep(Duration::from_millis(100));
        }
    };
    // Every pause is as long as the worst one seen on Board1 beyond the usual time, and longer.
    runs("pauses", Duration::from_secs(5), &|| line.pause(Duration::from_millis(25)));
    // One frame in a hundred, more than any seen: none was lost on Board1.
    line.lose(10);
    runs("losses", Duration::from_secs(10), &|| {});
    let lost = drive.losses().1;
    line.lose(0);
    println!("{lost} without an answer; longest interval {:.1} ms", drive.pace().longest.as_secs_f64() * 1e3);
    assert!(lost > 3, "nothing was lost, so this shows nothing");

    line.pause(Duration::from_millis(25));
    let asked = Instant::now();
    assert_eq!(result_of(&drive.stop().unwrap()), "ACCEPTED");
    let end = asked + Duration::from_millis(300);
    let mut off = None;
    while Instant::now() < end && off.is_none() {
        if readings(&news).iter().any(|r| r.state == "disabled" && r.output_off) { off = Some(asked.elapsed()); }
        thread::sleep(Duration::from_millis(1));
    }
    println!("off {off:?} after it was asked for");
    assert!(off.is_some(), "not reported off within 300 ms");
}
