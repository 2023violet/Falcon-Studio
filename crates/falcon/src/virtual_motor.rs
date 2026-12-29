//! The firmware's own board simulator, run as a child process. It executes the board's control code
//! against a motor model and speaks the same serial bytes as the board. Nothing it reports is
//! evidence about a physical motor.

use std::ffi::OsStr;
use std::io::{self, Read, Write};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering::SeqCst};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel, sync_channel};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use crate::generated::{ARM, CALIBRATE_START, HELLO, PARAM_WRITE, START};
use crate::link::Port;
use crate::messages::{ACCEPTED, BAD_SESSION, OUTPUT_LOCKED};
use crate::priority;
use crate::wire::{Frame, Framer, Role, encode};

#[cfg(windows)]
const ABOVE_NORMAL: u32 = 0x8000;
#[cfg(windows)]
const NO_WINDOW: u32 = 0x0800_0000;

/// The line to a virtual motor, which can be made a bad one.
#[derive(Clone, Default)]
pub struct Noise(Arc<Bad>);

#[derive(Default)]
struct Bad {
    lost: [AtomicU32; 2],
    slow: AtomicBool,
    /// Until then nothing gets through; it comes late, not lost.
    still: Mutex<Option<Instant>>,
    locked: AtomicBool,
    unwritable: AtomicBool,
    restarted: AtomicBool,
}

/// One byte at 115200 baud: ten bits. Reading as fast as possible then takes as long as it did on
/// Board1; tests/slow_line.rs compares the two.
const BYTE: Duration = Duration::from_nanos(86_806);

impl Noise {
    /// From now on so many of a thousand frames are lost, in either direction.
    pub fn lose(&self, of_a_thousand: u32) {
        self.0.lost[THERE].store(of_a_thousand, SeqCst);
        self.lose_answers(of_a_thousand);
    }

    /// The same for what the motor says only: it still does what it is told.
    pub fn lose_answers(&self, of_a_thousand: u32) {
        self.0.lost[BACK].store(of_a_thousand, SeqCst);
    }

    /// From now on it takes as long as a serial port at 115200 baud.
    pub fn slow(&self) {
        self.0.slow.store(true, SeqCst);
    }

    /// Holds everything up for this long from now, in both directions.
    pub fn pause(&self, time: Duration) {
        *self.still() = Some(Instant::now() + time);
    }

    /// From now on ARM, START and CALIBRATE_START are answered as a board with locked firmware does,
    /// and do not reach the motor. The simulator itself takes them, although it calls itself locked.
    pub fn lock(&self) {
        self.0.locked.store(true, SeqCst);
    }

    /// From now on a new value for a parameter is acknowledged and forgotten.
    pub fn ignore_writes(&self) {
        self.0.unwritable.store(true, SeqCst);
    }

    /// From now on everything but HELLO is answered as by a device that has been restarted.
    pub fn forget_session(&self) {
        self.0.restarted.store(true, SeqCst);
    }

    fn still(&self) -> std::sync::MutexGuard<'_, Option<Instant>> {
        self.0.still.lock().expect("nothing can go wrong while it is held")
    }
}

const THERE: usize = 0;
const BACK: usize = 1;

/// One direction of the line. A frame ends with a zero byte and is lost as a whole.
struct Way {
    noise: Noise,
    direction: usize,
    /// Whether the frame under way is lost; decided at its first byte.
    lost: Option<bool>,
    chance: u32,
    /// When the line has carried everything given to it so far.
    free: Instant,
}

impl Way {
    fn new(noise: &Noise, direction: usize, seed: u32) -> Self {
        Way { noise: noise.clone(), direction, lost: None, chance: seed, free: Instant::now() }
    }

    /// Waits as long as these bytes, given to the line at `at`, are under way.
    fn carry(&mut self, at: Instant, bytes: usize) {
        if self.noise.0.slow.load(SeqCst) {
            self.free = self.free.max(at) + BYTE * bytes as u32;
            sleep_until(self.free);
        }
        while let Some(until) = self.noise.still().filter(|until| *until > Instant::now()) {
            sleep_until(until);
        }
    }

    fn pass(&mut self, bytes: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(bytes.len());
        for &byte in bytes {
            let lost = *self.lost.get_or_insert_with(|| {
                self.chance = self.chance.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (self.chance >> 16) % 1000 < self.noise.0.lost[self.direction].load(SeqCst)
            });
            if !lost { out.push(byte); }
            if byte == 0 { self.lost = None; }
        }
        out
    }
}

/// The answer to a request that does not reach the motor; `None` for any other.
fn instead(request: &[u8], bad: &Bad) -> Option<Vec<u8>> {
    let on = |what: &AtomicBool| what.load(SeqCst);
    if !on(&bad.locked) && !on(&bad.unwritable) && !on(&bad.restarted) { return None; }
    let asked = Framer::default().feed(request).pop()?;
    let payload = match asked.message {
        ARM | START | CALIBRATE_START if on(&bad.locked) => vec![OUTPUT_LOCKED],
        PARAM_WRITE if on(&bad.unwritable) => vec![ACCEPTED, 0, 0, 0, 0],
        message if on(&bad.restarted) && message != HELLO => vec![BAD_SESSION],
        _ => return None,
    };
    Some(encode(&Frame { role: Role::Response, payload, ..asked }))
}

fn sleep_until(due: Instant) {
    let left = due.saturating_duration_since(Instant::now());
    if !left.is_zero() { thread::sleep(left); }
}

pub struct VirtualMotor {
    child: Child,
    noise: Noise,
    /// What is on its way to the motor, and since when.
    input: Option<Sender<(Instant, Vec<u8>)>>,
    output: Option<Receiver<Vec<u8>>>,
}

impl VirtualMotor {
    /// Switches it on, in real time. `arguments` are the simulator's own.
    pub fn start<A: AsRef<OsStr>>(simulator: &Path, arguments: impl IntoIterator<Item = A>) -> io::Result<Self> {
        let mut command = Command::new(simulator);
        // A real board does not wait for this computer's other programs either.
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, ABOVE_NORMAL | NO_WINDOW);
        let mut child = command
            .args(["--speed", "1"])
            .args(arguments)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let mut into = child.stdin.take().expect("the input is piped");
        let mut from = child.stdout.take().expect("the output is piped");
        // Bounded: when nobody reads, the simulator waits.
        let (to, output) = sync_channel(64);
        let answers = to.clone();
        let noise = Noise::default();
        let (mut there, mut back) = (Way::new(&noise, THERE, 2), Way::new(&noise, BACK, 1));
        let (input, waiting) = channel::<(Instant, Vec<u8>)>();
        thread::spawn(move || {
            priority::raise();
            for (at, bytes) in waiting {
                there.carry(at, bytes.len());
                if let Some(answer) = instead(&bytes, &there.noise.0) {
                    let _ = answers.send(answer);
                    continue;
                }
                if into.write_all(&there.pass(&bytes)).and_then(|()| into.flush()).is_err() {
                    break;
                }
            }
        });
        thread::spawn(move || {
            priority::raise();
            let mut chunk = [0; 1024];
            while let Ok(n @ 1..) = from.read(&mut chunk) {
                back.carry(Instant::now(), n);
                if to.send(back.pass(&chunk[..n])).is_err() {
                    break;
                }
            }
        });
        Ok(VirtualMotor { child, noise, input: Some(input), output: Some(output) })
    }

    pub fn noise(&self) -> Noise {
        self.noise.clone()
    }

    /// Its two directions apart, for [`crate::drive::Drive`]. Nothing else can be driven.
    pub(crate) fn take_output(&mut self) -> Option<Receiver<Vec<u8>>> {
        self.output.take()
    }
}

impl Port for VirtualMotor {
    fn write(&mut self, bytes: &[u8]) -> io::Result<()> {
        let gone = |_| io::Error::new(io::ErrorKind::BrokenPipe, "the virtual motor has ended");
        self.input.as_ref().ok_or(io::ErrorKind::BrokenPipe)?.send((Instant::now(), bytes.to_vec())).map_err(gone)
    }

    fn read(&mut self, wait: Duration) -> io::Result<Vec<u8>> {
        let output = self.output.as_ref().ok_or(io::ErrorKind::BrokenPipe)?;
        match output.recv_timeout(wait) {
            Ok(bytes) => Ok(bytes),
            Err(RecvTimeoutError::Timeout) => Ok(Vec::new()),
            Err(RecvTimeoutError::Disconnected) => Err(io::Error::new(io::ErrorKind::BrokenPipe, "the virtual motor has ended")),
        }
    }
}

impl Drop for VirtualMotor {
    /// The end of its input is the simulator's power switch; it is ended by force only if it does not follow.
    fn drop(&mut self) {
        self.input = None;
        let until = Instant::now() + Duration::from_millis(1500);
        while Instant::now() < until {
            if !matches!(self.child.try_wait(), Ok(None)) {
                return;
            }
            // It may be waiting for room to write.
            match &self.output {
                Some(output) => drop(output.recv_timeout(Duration::from_millis(5))),
                None => thread::sleep(Duration::from_millis(5)),
            }
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
