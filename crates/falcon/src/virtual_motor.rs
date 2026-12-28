//! The firmware's own board simulator, run as a child process. It executes the board's control code
//! against a motor model and speaks the same serial bytes as the board. Nothing it reports is
//! evidence about a physical motor.

use std::ffi::OsStr;
use std::io::{self, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{Receiver, RecvTimeoutError, sync_channel};
use std::thread;
use std::time::{Duration, Instant};

use crate::link::Port;

pub struct VirtualMotor {
    child: Child,
    input: Option<ChildStdin>,
    output: Receiver<Vec<u8>>,
}

impl VirtualMotor {
    /// Switches it on, in real time. `arguments` are the simulator's own.
    pub fn start<A: AsRef<OsStr>>(simulator: &Path, arguments: impl IntoIterator<Item = A>) -> io::Result<Self> {
        let mut child = Command::new(simulator)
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
        thread::spawn(move || {
            let mut chunk = [0; 1024];
            while let Ok(n @ 1..) = from.read(&mut chunk) {
                if to.send(chunk[..n].to_vec()).is_err() {
                    break;
                }
            }
        });
        Ok(VirtualMotor { child, input, output })
    }
}

impl Port for VirtualMotor {
    fn write(&mut self, bytes: &[u8]) -> io::Result<()> {
        let input = self.input.as_mut().ok_or(io::ErrorKind::BrokenPipe)?;
        input.write_all(bytes)?;
        input.flush()
    }

    fn read(&mut self, wait: Duration) -> io::Result<Vec<u8>> {
        match self.output.recv_timeout(wait) {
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
            let _ = self.output.recv_timeout(Duration::from_millis(5));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
