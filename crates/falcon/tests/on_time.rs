//! With every processor busy, does the motor still get its command in time? A virtual motor turns for
//! a minute and must never stop. It needs the simulator, and the whole computer for that minute.

mod common;

use std::hint::black_box;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::thread;
use std::time::{Duration, Instant};

use common::{calibrated_flash, motor, readings, turn};
use falcon::drive::Drive;

const BUSY_FOR: Duration = Duration::from_secs(60);
const LONGEST: Duration = Duration::from_millis(50);

#[test]
#[ignore = "needs the simulator and keeps every processor busy for a minute"]
fn a_busy_computer_does_not_make_the_command_late() {
    let (drive, news) = Drive::new(motor(&calibrated_flash(), &[]), Duration::from_secs(1));
    turn(&drive, 20.0);
    thread::sleep(Duration::from_millis(500));
    readings(&news);
    let before = drive.pace();

    let over = Arc::new(AtomicBool::new(false));
    let threads = 2 * thread::available_parallelism().unwrap().get();
    let load: Vec<_> = (0..threads)
        .map(|n| {
            let over = over.clone();
            thread::spawn(move || {
                let mut x = n as u64;
                while !over.load(SeqCst) {
                    for _ in 0..10_000 {
                        x = black_box(x.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1));
                    }
                }
            })
        })
        .collect();
    // How late a thread of ordinary priority is at the same time. If it is not late, nothing was busy.
    let ordinary = {
        let over = over.clone();
        thread::spawn(move || {
            let (mut last, mut longest) = (Instant::now(), Duration::ZERO);
            while !over.load(SeqCst) {
                thread::sleep(Duration::from_millis(4));
                longest = longest.max(last.elapsed());
                last = Instant::now();
            }
            longest
        })
    };

    let end = Instant::now() + BUSY_FOR;
    let (mut seen, mut slowest) = (0, f32::INFINITY);
    let mut stopped = None;
    while Instant::now() < end && stopped.is_none() {
        drive.watched();
        for r in readings(&news) {
            seen += 1;
            slowest = slowest.min(r.velocity.unwrap_or(0.0));
            if r.state != "running" {
                stopped.get_or_insert(r);
            }
        }
        thread::sleep(Duration::from_millis(100));
    }
    let after = drive.pace();
    over.store(true, SeqCst);
    for thread in load {
        thread.join().unwrap();
    }
    let ordinary = ordinary.join().unwrap();
    println!(
        "{threads} busy threads for {} s: {} commands, longest interval {:.1} ms; an ordinary thread waited up to {:.1} ms; \
         {seen} readings, slowest {slowest:.1} rad/s; {} damaged, {} unanswered",
        BUSY_FOR.as_secs(), after.commands - before.commands, after.longest.as_secs_f64() * 1e3, ordinary.as_secs_f64() * 1e3,
        drive.losses().0, drive.losses().1,
    );
    assert_eq!(stopped, None, "the motor stopped");
    assert!(ordinary > Duration::from_millis(20), "the computer was not busy, so this shows nothing");
    assert!(after.longest <= LONGEST, "two commands were {:?} apart", after.longest);
    assert!(seen > 1000, "only {seen} readings");
    assert_eq!(drive.stop().unwrap()[0], 1);
}
