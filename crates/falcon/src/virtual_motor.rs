//! The firmware's own board simulator, run as a child process. It executes the board's control code
//! against a motor model and speaks the same serial bytes as the board. Nothing it reports is
//! evidence about a physical motor.

use std::ffi::OsStr;
use std::io::{self, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering::SeqCst};
use std::sync::mpsc::{Receiver, RecvTimeoutError, sync_channel};
use std::thread;
use std::time::{Duration, Instant};

use crate::link::Port;
use crate::priority;

#[cfg(windows)]
const ABOVE_NORMAL: u32 = 0x8000;
#[cfg(windows)]
const NO_WINDOW: u32 = 0x0800_0000;

/// The line to a virtual motor, which can be made a bad one.
#[derive(Clone, Default)]
pub struct Noise(Arc<[AtomicU32; 2]>);

impl Noise {
    /// From now on so many of a thousand frames are lost, in either direction.
    pub fn lose(&self, of_a_thousand: u32) {
        self.0[THERE].store(of_a_thousand, SeqCst);
        self.lose_answers(of_a_thousand);
    }

    /// The same for what the motor says only: it still does what it is told.
    pub fn lose_answers(&self, of_a_thousand: u32) {
        self.0[BACK].store(of_a_thousand, SeqCst);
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
}

impl Way {
    fn new(noise: &Noise, direction: usize, seed: u32) -> Self {
        Way { noise: noise.clone(), direction, lost: None, chance: seed }
    }

    fn pass(&mut self, bytes: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(bytes.len());
        for &byte in bytes {
            let lost = *self.lost.get_or_insert_with(|| {
                self.chance = self.chance.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (self.chance >> 16) % 1000 < self.noise.0[self.direction].load(SeqCst)
            });
            if !lost { out.push(byte); }
            if byte == 0 { self.lost = None; }
        }
        out
    }
}

pub struct VirtualMotor {
    child: Child,
    there: Way,
    noise: Noise,
    input: Option<ChildStdin>,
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
        let input = child.stdin.take();
        let mut from = child.stdout.take().expect("the output is piped");
        // Bounded: when nobody reads, the simulator waits.
        let (to, output) = sync_channel(64);
        let noise = Noise::default();
        let mut back = Way::new(&noise, BACK, 1);
        thread::spawn(move || {
            priority::raise();
            let mut chunk = [0; 1024];
            while let Ok(n @ 1..) = from.read(&mut chunk) {
                if to.send(back.pass(&chunk[..n])).is_err() {
                    break;
                }
            }
        });
        Ok(VirtualMotor { child, there: Way::new(&noise, THERE, 2), noise, input, output: Some(output) })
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
        let input = self.input.as_mut().ok_or(io::ErrorKind::BrokenPipe)?;
        input.write_all(&self.there.pass(bytes))?;
        input.flush()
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
