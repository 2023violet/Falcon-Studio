//! Every processor busy, and proof of it.

use std::hint::black_box;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

/// For a motor that is watched from an ordinary thread while every processor is busy: with a little else
/// going on as well, such a thread came up to 3 s late. After the usual second its motor is stopped, as it
/// should be (that has tests of its own), and nothing would be learnt about the command.
pub const PATIENCE: Duration = Duration::from_secs(10);

pub struct Load {
    over: Arc<AtomicBool>,
    busy: Vec<JoinHandle<()>>,
    ordinary: JoinHandle<Duration>,
}

impl Load {
    /// Two threads for each processor.
    pub fn start() -> Self {
        let over = Arc::new(AtomicBool::new(false));
        let busy = (0..2 * thread::available_parallelism().unwrap().get())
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
        let there = over.clone();
        let ordinary = thread::spawn(move || {
            let (mut last, mut longest) = (Instant::now(), Duration::ZERO);
            while !there.load(SeqCst) {
                thread::sleep(Duration::from_millis(4));
                longest = longest.max(last.elapsed());
                last = Instant::now();
            }
            longest
        });
        Load { over, busy, ordinary }
    }

    /// How late a thread of ordinary priority was meanwhile. If it was not late, nothing was busy.
    pub fn end(self) -> Duration {
        self.over.store(true, SeqCst);
        for thread in self.busy { thread.join().unwrap(); }
        self.ordinary.join().unwrap()
    }
}
