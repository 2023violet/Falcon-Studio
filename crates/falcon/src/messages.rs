//! What can be asked, and the meaning of the answers. The layouts follow the firmware's
//! protocol/README.md. A longer answer is read as far as it is known, a shorter one is refused.

use crate::generated as number;

/// Everything this library can ask of a device. None of it moves the motor or writes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Question {
    /// Opens a new session; the device drops the motion command of the one before.
    Hello,
    Telemetry,
    FaultSnapshot,
    Parameter(u16),
    /// At most 32.
    Parameters(Vec<u16>),
}

impl Question {
    pub(crate) fn message(&self) -> u8 {
        match self {
            Question::Hello => number::HELLO,
            Question::Telemetry => number::TELEMETRY_READ,
            Question::FaultSnapshot => number::FAULT_SNAPSHOT_READ,
            Question::Parameter(_) => number::PARAM_READ,
            Question::Parameters(_) => number::PARAM_READ_BATCH,
        }
    }

    pub(crate) fn payload(&self) -> Vec<u8> {
        match self {
            Question::Hello | Question::Telemetry | Question::FaultSnapshot => Vec::new(),
            Question::Parameter(id) => id.to_le_bytes().to_vec(),
            Question::Parameters(ids) => {
                assert!((1..=32).contains(&ids.len()), "one to 32 parameters at a time");
                std::iter::once(ids.len() as u8).chain(ids.iter().flat_map(|id| id.to_le_bytes())).collect()
            }
        }
    }
}

const RESULTS: [&str; 16] = [
    "OK", "ACCEPTED", "APPLIED", "BAD_FRAME", "BAD_CRC", "UNSUPPORTED_VERSION", "UNKNOWN_COMMAND", "INVALID_ARGUMENT",
    "BAD_SESSION", "REPLAY", "BUSY", "BAD_STATE", "OUTPUT_LOCKED", "NOT_SUPPORTED", "INTERNAL_ERROR", "NOT_CALIBRATED",
];
pub(crate) const OK: u8 = 0;
pub(crate) const BUSY: u8 = 10;

const STATES: [&str; 5] = ["boot", "disabled", "ready", "running", "fault"];
const MODES: [&str; 4] = ["current", "velocity", "position", "impedance"];
const FAULTS: [&str; 20] = [
    "COMMAND_TIMEOUT", "SAMPLE_TIMEOUT", "SAMPLE_INVALID", "FAST_HEARTBEAT", "FOREGROUND_HEARTBEAT", "INVALID_STATE", "WDT",
    "FLASH", "FATAL_RESET_REQUIRED", "OVER_CURRENT", "OVER_VOLTAGE", "UNDER_VOLTAGE", "OVER_SPEED", "SUSTAINED_CURRENT",
    "STALL", "TRACKING_DIVERGENCE", "DRIVER_FAULT", "OVER_TEMPERATURE_FET", "OVER_TEMPERATURE_MOTOR", "OVERLOAD",
];

/// A number this library has no word for is kept as a number.
fn word(list: &[&str], index: usize) -> String {
    list.get(index).map_or_else(|| format!("UNKNOWN_{index}"), |w| (*w).to_string())
}

pub(crate) fn result_name(code: u8) -> String {
    word(&RESULTS, code.into())
}

fn faults(mask: u32) -> Vec<String> {
    (0..32).filter(|bit| mask >> bit & 1 == 1).map(|bit| word(&FAULTS, bit)).collect()
}

/// An answer shorter than its layout.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Short;

/// Reads fields by their place in the answer.
struct Body<'a>(&'a [u8]);

impl<'a> Body<'a> {
    fn of(bytes: &'a [u8], least: usize) -> Result<Self, Short> {
        if bytes.len() < least { Err(Short) } else { Ok(Body(bytes)) }
    }
    fn four(&self, at: usize) -> [u8; 4] {
        [self.0[at], self.0[at + 1], self.0[at + 2], self.0[at + 3]]
    }
    fn u32(&self, at: usize) -> u32 {
        u32::from_le_bytes(self.four(at))
    }
    fn f32(&self, at: usize) -> f32 {
        f32::from_le_bytes(self.four(at))
    }
    fn flag(&self, at: usize, bit: u8) -> bool {
        self.0[at] >> bit & 1 == 1
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct About {
    pub protocol: u8,
    pub firmware: String,
    /// This firmware image cannot drive a real power stage.
    pub locked: bool,
    pub parameter_table: u32,
}

impl About {
    pub(crate) fn read(bytes: &[u8]) -> Result<Self, Short> {
        let b = Body::of(bytes, 13)?;
        Ok(About { protocol: b.0[1], firmware: format!("{}.{}.{}", b.0[2], b.0[3], b.0[4]), locked: b.flag(7, 0), parameter_table: b.u32(9) })
    }
}

/// One reading. A quantity the device marks as not valid is `None`, never its last value. With the
/// output off the device does not notice a frozen encoder: its position then looks valid and stands still.
#[derive(Clone, Debug, PartialEq)]
pub struct Telemetry {
    pub state: String,
    pub mode: String,
    pub faults: Vec<String>,
    /// The device's software reports its output off. That does not prove the power stage is.
    pub output_off: bool,
    /// Device time. Wraps after 71 minutes.
    pub uptime_us: u32,
    pub position: Option<f32>,
    pub velocity: Option<f32>,
    pub id: Option<f32>,
    pub iq: Option<f32>,
    /// What the device itself has seen go wrong on the line since power-up.
    pub crc_errors: u32,
    pub dropped_frames: u32,
    pub receive_losses: u32,
}

impl Telemetry {
    pub(crate) fn read(bytes: &[u8]) -> Result<Self, Short> {
        let b = Body::of(bytes, 83)?;
        let sensed = b.flag(3, 2);
        let current = b.flag(62, 1);
        Ok(Telemetry {
            state: word(&STATES, b.0[1].into()),
            mode: word(&MODES, b.0[2].into()),
            faults: faults(b.u32(5)),
            output_off: b.flag(3, 1) && !b.flag(3, 4),
            uptime_us: b.u32(9),
            position: sensed.then(|| b.f32(38)),
            velocity: sensed.then(|| b.f32(42)),
            id: current.then(|| b.f32(30)),
            iq: current.then(|| b.f32(34)),
            crc_errors: b.u32(50),
            dropped_frames: b.u32(54),
            receive_losses: b.u32(58),
        })
    }
}

/// What the device kept from the moment a protection tripped.
#[derive(Clone, Debug, PartialEq)]
pub struct FaultSnapshot {
    pub faults: Vec<String>,
    pub at_us: u32,
    pub velocity: f32,
    pub iq: f32,
    pub phase_peak: f32,
    pub bus_voltage: f32,
}

impl FaultSnapshot {
    pub(crate) fn read(bytes: &[u8]) -> Result<Option<Self>, Short> {
        let b = Body::of(bytes, 39)?;
        Ok((b.0[1] != 0).then(|| FaultSnapshot {
            faults: faults(b.u32(3)),
            at_us: b.u32(7),
            velocity: b.f32(11),
            iq: b.f32(23),
            phase_peak: b.f32(31),
            bus_voltage: b.f32(35),
        }))
    }
}

pub(crate) fn one_value(bytes: &[u8]) -> Result<[u8; 4], Short> {
    Ok(Body::of(bytes, 18)?.four(14))
}

pub(crate) fn many_values(bytes: &[u8], asked: usize) -> Result<Vec<[u8; 4]>, Short> {
    let b = Body::of(bytes, 2 + 4 * asked)?;
    if usize::from(b.0[1]) != asked { return Err(Short); }
    Ok((0..asked).map(|i| b.four(2 + 4 * i)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Answers captured from the simulator before, while and after its motor turned, and what the
    /// firmware's own Python tool (719cbb8) reads in them.
    #[test]
    fn readings_of_a_turning_motor_agree_with_the_firmwares_own_tool() {
        let mut turning = 0;
        for line in include_str!("../tests/running_motor.tsv").lines() {
            let cell: Vec<&str> = line.split('\t').collect();
            let bytes: Vec<u8> = (0..cell[0].len()).step_by(2).map(|i| u8::from_str_radix(&cell[0][i..i + 2], 16).unwrap()).collect();
            let whole = |i: usize| cell[i].parse::<u32>().unwrap();
            let number = |i: usize| (cell[i] != "-").then(|| cell[i].parse::<f64>().unwrap() as f32);
            let read = Telemetry::read(&bytes).unwrap();
            assert_eq!(
                read,
                Telemetry {
                    state: STATES[whole(1) as usize].into(),
                    mode: MODES[whole(2) as usize].into(),
                    faults: cell[3].split('+').filter(|f| *f != "-").map(String::from).collect(),
                    output_off: whole(4) == 1,
                    uptime_us: whole(5),
                    position: number(6),
                    velocity: number(7),
                    id: number(8),
                    iq: number(9),
                    crc_errors: whole(10),
                    dropped_frames: whole(11),
                    receive_losses: whole(12),
                }
            );
            turning += u32::from(read.state == "running" && read.velocity.unwrap() > 1.0 && read.iq.is_some());
            for short in 0..83 {
                assert_eq!(Telemetry::read(&bytes[..short]), Err(Short));
            }
        }
        assert!(turning > 10);
    }

    #[test]
    fn words_this_library_does_not_know_are_kept_as_numbers() {
        assert_eq!(faults(1 << 31 | 1), ["COMMAND_TIMEOUT", "UNKNOWN_31"]);
        assert_eq!(result_name(200), "UNKNOWN_200");
    }
}
