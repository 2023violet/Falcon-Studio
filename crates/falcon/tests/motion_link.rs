//! What moves the motor: the bytes, what is sent again and what never, and STOP before everything
//! else. On the firmware's own simulator, whose line loses frames when told to.

mod common;

use std::collections::{BTreeMap, BTreeSet};
use std::sync::mpsc::Receiver;
use std::thread;
use std::time::{Duration, Instant};

use common::{calibrated_flash, motor, place, read, readings, ready, turn, until};
use falcon::drive::{Drive, DriveError, Event, Way};
use falcon::messages::{Mode, Order, Question, Telemetry};
use falcon::parameters::Value;
use falcon::virtual_motor::{Noise, VirtualMotor};

const PATIENCE: Duration = Duration::from_secs(5);

fn drive() -> (Drive, Receiver<Event>, Noise) {
    let motor = motor(&calibrated_flash(), &[]);
    let noise = motor.noise();
    let (drive, news) = Drive::new(motor, PATIENCE);
    (drive, news, noise)
}

/// Waits until three readings in a row, all asked for from now on, say that the output is off.
fn off(news: &Receiver<Event>) -> bool {
    let from = Instant::now();
    let mut agreed = 0;
    while let Ok(event) = news.recv_timeout(Duration::from_secs(1)) {
        if let Event::Reading { telemetry, asked, .. } = event
            && asked >= from
        {
            agreed = if telemetry.output_off && telemetry.state != "running" { agreed + 1 } else { 0 };
            if agreed == 3 { return true; }
        }
        if from.elapsed() > Duration::from_secs(2) { break; }
    }
    false
}

/// What really left for each order. That a frame is built around it as the official ones are is
/// tested in src/wire.rs.
#[test]
#[ignore = "needs the simulator"]
fn every_order_leaves_as_the_official_frame_has_it() {
    let _place = place();
    let (drive, news, _) = drive();
    ready(&drive);
    let targets = [(Mode::Current, vec![0.5, -1.0]), (Mode::Velocity, vec![1.0]), (Mode::Position, vec![-2.0])];
    let _ = drive.stop();
    for (mode, values) in targets {
        drive.hold(drive.ticket(), &Order::Setpoint(mode, values));
        thread::sleep(Duration::from_millis(50));
    }
    let _ = drive.stop();
    for order in [Order::SetMode(Mode::Velocity), Order::Record(4), Order::Arm, Order::Start, Order::Calibrate(0x0b)] {
        let _ = drive.order(drive.ticket(), &order);
    }
    let _ = drive.stop();
    for order in [Order::ClearFault, Order::Write(2, Value::F32(1.0)), Order::Save, Order::Reboot] {
        let _ = drive.change(&order);
    }
    let left: BTreeSet<(u8, String)> = news
        .try_iter()
        .filter_map(|e| if let Event::Seen { way: Way::Out, message, payload, .. } = e { Some((message, payload.iter().map(|b| format!("{b:02x}")).collect())) } else { None })
        .collect();
    let mut missing = Vec::new();
    for row in include_str!("official_frames.tsv").lines().map(|l| l.split('\t').collect::<Vec<_>>()) {
        // STOP to REBOOT, without what this library never sends.
        let message = u8::from_str_radix(row[0], 16).unwrap();
        if row[1] == "01" && [0x10, 0x11, 0x12, 0x13, 0x14, 0x21, 0x31, 0x32, 0x50, 0x57, 0x58].contains(&message) && !left.contains(&(message, row[4].to_string())) {
            missing.push((row[0], row[4]));
        }
    }
    assert!(missing.is_empty(), "never left: {missing:?}; left: {left:?}");
}

/// Together with the example in src/drive.rs that must not compile.
#[test]
fn only_a_virtual_motor_can_be_driven() {
    let _: fn(VirtualMotor, Duration) -> (Drive, Receiver<Event>) = Drive::new;
}

#[test]
#[ignore = "needs the simulator"]
fn stop_arrives_and_is_confirmed_on_a_line_that_loses_every_fifth_frame() {
    let _place = place();
    let (drive, news, noise) = drive();
    let mut slowest = Duration::ZERO;
    for round in 0..20 {
        turn(&drive, 30.0);
        until("turning", 2, || readings(&news).iter().any(|r| r.state == "running" && r.velocity.unwrap_or(0.0) > 5.0));
        noise.lose(200);
        let began = Instant::now();
        let answer = drive.stop().unwrap_or_else(|e| panic!("round {round}: {e:?}"));
        slowest = slowest.max(began.elapsed());
        assert_eq!(answer[0], 1, "round {round}");
        assert!(off(&news), "round {round}: not confirmed");
        noise.lose(0);
        let state = drive.ask(&Question::Telemetry).unwrap();
        // Its command may have been lost for too long just before: then the device has stopped by itself.
        if state[1] == 4 {
            drive.change(&Order::ClearFault).unwrap();
            until("the fault cleared", 2, || drive.ask(&Question::Telemetry).unwrap()[1] == 1);
        }
    }
    println!("20 stops, the slowest answered after {} ms; {} requests went unanswered", slowest.as_millis(), drive.losses().1);
    assert!(drive.losses().1 > 20, "the line lost nothing, so this shows nothing");
}

#[test]
#[ignore = "needs the simulator"]
fn what_moves_the_motor_or_changes_it_is_never_sent_twice() {
    let _place = place();
    let (drive, news, noise) = drive();
    ready(&drive);
    let id = falcon::parameters::TABLES[0].parameter("velocity-limit").unwrap().id;
    news.try_iter().for_each(drop);
    noise.lose(200);
    let (mut asked, mut unknown) = (BTreeMap::<&str, u32>::new(), 0);
    for round in 0..25 {
        drive.watched();
        let ticket = drive.ticket();
        for (name, order) in [
            ("SET_MODE", Order::SetMode(Mode::Velocity)), ("ARM", Order::Arm), ("START", Order::Start), ("FAST_RECORD", Order::Record(1)),
            ("CALIBRATE_START", Order::Calibrate(0)), ("PARAM_WRITE", Order::Write(id, Value::F32(150.0 + round as f32))), ("FAULT_CLEAR", Order::ClearFault),
        ] {
            let moves = !matches!(order, Order::Write(..) | Order::ClearFault);
            let answer = if moves { drive.order(ticket, &order) } else { drive.change(&order) };
            *asked.entry(name).or_default() += 1;
            match answer {
                Ok(_) => {}
                Err(DriveError::NoReply) => unknown += 1,
                Err(e) => panic!("{name}: {e:?}"),
            }
        }
    }
    noise.lose(0);
    let (mut sent, mut busy, mut numbers) = (BTreeMap::<&str, u32>::new(), BTreeMap::<&str, u32>::new(), Vec::new());
    for event in news.try_iter() {
        let Event::Seen { way, name, sequence, payload, .. } = event else { continue };
        if !asked.contains_key(name) { continue }
        match way {
            Way::Out => { *sent.entry(name).or_default() += 1; numbers.push(sequence); }
            // The device has not carried it out, and says so.
            Way::In if payload[0] == 10 => *busy.entry(name).or_default() += 1,
            _ => {}
        }
    }
    println!("asked {asked:?}, sent {sent:?}, answered busy {busy:?}, {unknown} without an answer");
    assert!(unknown > 10, "the line lost nothing, so this shows nothing");
    for (name, asked) in asked {
        let again = busy.get(name).copied().unwrap_or(0);
        assert!((asked..=asked + again).contains(&sent[name]), "{name} was asked {asked} times and sent {} times", sent[name]);
    }
    let count = numbers.len();
    numbers.sort_unstable();
    numbers.dedup();
    assert_eq!(numbers.len(), count, "a number was used twice");
}

#[test]
#[ignore = "needs the simulator"]
fn stop_does_not_wait_for_an_unanswered_question_and_ends_every_ticket() {
    let _place = place();
    let (drive, news, noise) = drive();
    let ticket = turn(&drive, 30.0);
    noise.lose(1000);
    thread::scope(|scope| {
        scope.spawn(|| drive.ask(&Question::Parameter(1)));
        thread::sleep(Duration::from_millis(15));
        noise.lose(0);
        let began = Instant::now();
        assert_eq!(drive.stop().unwrap()[0], 1);
        assert!(began.elapsed() < Duration::from_millis(30), "STOP took {:?}", began.elapsed());
    });
    assert!(off(&news));
    news.try_iter().for_each(drop);

    for order in [Order::Arm, Order::Start, Order::Calibrate(1), Order::SetMode(Mode::Current)] {
        assert_eq!(drive.order(ticket, &order), Err(DriveError::Stopped), "{order:?}");
    }
    let arrival = drive.hold(ticket, &Order::Setpoint(Mode::Velocity, vec![30.0]));
    assert!(arrival.recv_timeout(Duration::from_millis(200)).is_err());
    let late: Vec<_> = news.try_iter().filter(|e| matches!(e, Event::Seen { way: Way::Out, name, .. } if *name != "TELEMETRY_READ")).collect();
    assert!(late.is_empty(), "{late:?}");
    assert!(matches!(read(&drive, "velocity-limit"), Value::F32(v) if v > 0.0), "questions are still answered");
}

#[test]
#[ignore = "needs the simulator"]
fn a_motor_nobody_watches_is_stopped_and_does_not_start_again() {
    let _place = place();
    let motor = motor(&calibrated_flash(), &[]);
    let (drive, news) = Drive::new(motor, Duration::from_millis(800));
    let ticket = turn(&drive, 30.0);
    drive.watched();
    let alone = Instant::now();
    let (mut told, mut state) = (None, String::new());
    while alone.elapsed() < Duration::from_millis(1300) {
        match news.recv_timeout(Duration::from_millis(100)) {
            Ok(Event::Unattended) => told = Some(alone.elapsed()),
            Ok(Event::Reading { telemetry: Telemetry { state: now, .. }, .. }) => state = now,
            _ => {}
        }
    }
    assert!(told.is_some_and(|t| t > Duration::from_millis(700) && t < Duration::from_millis(900)), "{told:?}");
    assert_eq!(state, "disabled");
    // Neither the old permission nor a new one counts while nobody is there.
    assert_eq!(drive.order(ticket, &Order::Arm), Err(DriveError::Stopped));
    assert_eq!(drive.order(drive.ticket(), &Order::Arm), Err(DriveError::Stopped));
    drive.watched();
    thread::sleep(Duration::from_millis(200));
    readings(&news);
    thread::sleep(Duration::from_millis(100));
    assert!(readings(&news).iter().all(|r| r.state == "disabled"));
}
