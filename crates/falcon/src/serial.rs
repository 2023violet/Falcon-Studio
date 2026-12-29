//! A device on a serial port.

use std::io;
use std::time::Duration;

use serial2::SerialPort as Serial;

use crate::device::{Device, OpenError};
use crate::link::{AskError, Port};

/// The bit rates the firmware can be set to. It starts out at the first.
pub const BAUDS: [u32; 2] = [115_200, 230_400];
/// One read waits this long. Changing it for every read would mean setting up the port again.
const SLICE: Duration = Duration::from_millis(10);

pub struct SerialPort(Serial);

impl SerialPort {
    pub fn open(name: &str, baud: u32) -> io::Result<Self> {
        let mut port = Serial::open(name, baud).map_err(|e| {
            let why = match e.kind() {
                io::ErrorKind::NotFound => "there is no such port".into(),
                io::ErrorKind::PermissionDenied => "another program is using it".into(),
                _ => e.to_string(),
            };
            io::Error::new(e.kind(), format!("cannot open {name}: {why}"))
        })?;
        port.set_read_timeout(SLICE)?;
        port.set_write_timeout(Duration::from_secs(1))?;
        // As the firmware's own tool leaves them; the board is known to answer that way.
        port.set_dtr(true)?;
        port.set_rts(true)?;
        port.discard_input_buffer()?;
        Ok(SerialPort(port))
    }

    pub(crate) fn send(&self, bytes: &[u8]) -> io::Result<()> {
        self.0.write_all(bytes)
    }

    /// Waits for at most one [`SLICE`]; empty when nothing came.
    pub(crate) fn receive(&self) -> io::Result<Vec<u8>> {
        let mut chunk = [0; 1024];
        match self.0.read(&mut chunk) {
            Ok(0) => Err(io::Error::new(io::ErrorKind::BrokenPipe, "the serial port has closed")),
            Ok(n) => Ok(chunk[..n].to_vec()),
            Err(e) if matches!(e.kind(), io::ErrorKind::TimedOut | io::ErrorKind::Interrupted) => Ok(Vec::new()),
            Err(e) => Err(e),
        }
    }
}

impl Port for SerialPort {
    fn write(&mut self, bytes: &[u8]) -> io::Result<()> {
        self.send(bytes)
    }

    fn read(&mut self, _wait: Duration) -> io::Result<Vec<u8>> {
        self.receive()
    }
}

/// The names of this computer's serial ports. No port is opened.
pub fn ports() -> io::Result<Vec<String>> {
    let mut names: Vec<String> = Serial::available_ports()?.iter().map(|p| p.display().to_string()).collect();
    names.sort_by_key(|name| (name.len(), name.clone()));
    Ok(names)
}

/// Finds the bit rate and says HELLO, with what [`Device::open`] says about that.
pub fn connect(name: &str) -> io::Result<Device<SerialPort>> {
    for baud in BAUDS {
        match Device::open(SerialPort::open(name, baud)?) {
            Err(OpenError::Ask(AskError::Silent)) => {}
            other => return other.map_err(io::Error::other),
        }
    }
    Err(io::Error::other(format!("nothing on {name} answers at {} baud", BAUDS.map(|b| b.to_string()).join(" or "))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_port_that_is_not_there_is_named() {
        let error = connect("COM_NOT_THERE").err().unwrap();
        assert_eq!(error.to_string(), "cannot open COM_NOT_THERE: there is no such port");
    }
}
