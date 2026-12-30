//! What can be asked, and the meaning of the answers. The layouts follow the firmware's
//! protocol/README.md. A longer answer is read as far as it is known, a shorter one is refused.

use crate::generated as number;
use crate::parameters::Value;

/// What can be asked of any device. None of it moves the motor or writes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Question {
    /// Opens a new session; the device drops the motion command of the one before.
    Hello,
    Telemetry,
    FaultSnapshot,
    Parameter(u16),
    /// At most 32.
    Parameters(Vec<u16>),
    /// How the last ARM, START or SET_MODE ended.
    Lifecycle,
    Calibration,
    /// The stored corrections, from this entry on.
    CoggingTable(u16),
    EncoderTable(u16),
    /// The encoder correction that acts at low speed only.
    EncoderFineTable(u16),
    FastRecord(u16),
}

impl Question {
    pub(crate) fn message(&self) -> u8 {
        match self {
            Question::Hello => number::HELLO,
            Question::Telemetry => number::TELEMETRY_READ,
            Question::FaultSnapshot => number::FAULT_SNAPSHOT_READ,
            Question::Parameter(_) => number::PARAM_READ,
            Question::Parameters(_) => number::PARAM_READ_BATCH,
            Question::Lifecycle => number::LIFECYCLE_READ,
            Question::Calibration => number::CALIBRATE_READ,
            Question::CoggingTable(_) => number::COGGING_READ,
            Question::EncoderTable(_) | Question::EncoderFineTable(_) => number::ENCODER_LUT_READ,
            Question::FastRecord(_) => number::FAST_RECORD_READ,
        }
    }

    pub(crate) fn payload(&self) -> Vec<u8> {
        match self {
            Question::Hello | Question::Telemetry | Question::FaultSnapshot | Question::Lifecycle | Question::Calibration => Vec::new(),
            Question::Parameter(id) => id.to_le_bytes().to_vec(),
            Question::CoggingTable(from) | Question::EncoderTable(from) | Question::FastRecord(from) => from.to_le_bytes().to_vec(),
            Question::EncoderFineTable(from) => (from | 0x8000).to_le_bytes().to_vec(),
            Question::Parameters(ids) => {
                assert!((1..=32).contains(&ids.len()), "one to 32 parameters at a time");
                std::iter::once(ids.len() as u8).chain(ids.iter().flat_map(|id| id.to_le_bytes())).collect()
            }
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Current,
    Velocity,
    Position,
    Impedance,
}

impl Mode {
    pub fn named(name: &str) -> Option<Self> {
        [Mode::Current, Mode::Velocity, Mode::Position, Mode::Impedance].into_iter().find(|m| m.name() == name)
    }

    pub fn name(self) -> &'static str {
        MODES[self as usize]
    }
}

/// What moves the motor or changes the device. Only [`crate::drive::Drive`] sends these.
#[derive(Clone, Debug, PartialEq)]
pub enum Order {
    Stop,
    SetMode(Mode),
    /// In A, rad/s or rad, as the mode has it.
    Setpoint(Mode, Vec<f64>),
    Arm,
    Start,
    Calibrate(u8),
    /// Every how-many-th step to keep.
    Record(u8),
    Write(u16, Value),
    Save,
    ClearFault,
    Reboot,
}

impl Order {
    pub(crate) fn message(&self) -> u8 {
        match self {
            Order::Stop => number::STOP,
            Order::SetMode(_) => number::SET_MODE,
            Order::Setpoint(..) => number::SETPOINT,
            Order::Arm => number::ARM,
            Order::Start => number::START,
            Order::Calibrate(_) => number::CALIBRATE_START,
            Order::Record(_) => number::FAST_RECORD,
            Order::Write(..) => number::PARAM_WRITE,
            Order::Save => number::PARAM_SAVE,
            Order::ClearFault => number::FAULT_CLEAR,
            Order::Reboot => number::REBOOT,
        }
    }

    pub(crate) fn payload(&self) -> Vec<u8> {
        match self {
            Order::Stop | Order::Arm | Order::Start | Order::Save | Order::ClearFault | Order::Reboot => Vec::new(),
            Order::SetMode(mode) => vec![*mode as u8],
            Order::Setpoint(mode, values) => {
                std::iter::once(*mode as u8).chain(values.iter().flat_map(|v| (*v as f32).to_le_bytes())).collect()
            }
            Order::Calibrate(byte) | Order::Record(byte) => vec![*byte],
            Order::Write(id, value) => {
                let (kind, raw) = match value {
                    Value::U32(v) => (1, v.to_le_bytes()),
                    Value::F32(v) => (2, v.to_le_bytes()),
                };
                id.to_le_bytes().into_iter().chain([kind]).chain(raw).collect()
            }
        }
    }
}

pub(crate) fn message_name(message: u8) -> &'static str {
    match message {
        number::HELLO => "HELLO",
        number::PARAM_READ => "PARAM_READ",
        number::PARAM_READ_BATCH => "PARAM_READ_BATCH",
        number::TELEMETRY_READ => "TELEMETRY_READ",
        number::FAULT_SNAPSHOT_READ => "FAULT_SNAPSHOT_READ",
        number::LIFECYCLE_READ => "LIFECYCLE_READ",
        number::CALIBRATE_READ => "CALIBRATE_READ",
        number::COGGING_READ => "COGGING_READ",
        number::ENCODER_LUT_READ => "ENCODER_LUT_READ",
        number::FAST_RECORD_READ => "FAST_RECORD_READ",
        number::STOP => "STOP",
        number::SETPOINT => "SETPOINT",
        number::SET_MODE => "SET_MODE",
        number::ARM => "ARM",
        number::START => "START",
        number::FAULT_CLEAR => "FAULT_CLEAR",
        number::PARAM_WRITE => "PARAM_WRITE",
        number::PARAM_SAVE => "PARAM_SAVE",
        number::CALIBRATE_START => "CALIBRATE_START",
        number::FAST_RECORD => "FAST_RECORD",
        number::REBOOT => "REBOOT",
        _ => "UNKNOWN",
    }
}

const RESULTS: [&str; 16] = [
    "OK", "ACCEPTED", "APPLIED", "BAD_FRAME", "BAD_CRC", "UNSUPPORTED_VERSION", "UNKNOWN_COMMAND", "INVALID_ARGUMENT",
    "BAD_SESSION", "REPLAY", "BUSY", "BAD_STATE", "OUTPUT_LOCKED", "NOT_SUPPORTED", "INTERNAL_ERROR", "NOT_CALIBRATED",
];
pub(crate) const OK: u8 = 0;
pub(crate) const ACCEPTED: u8 = 1;
pub(crate) const APPLIED: u8 = 2;
pub(crate) const UNKNOWN_COMMAND: u8 = 6;
pub(crate) const INVALID_ARGUMENT: u8 = 7;
pub(crate) const BAD_SESSION: u8 = 8;
pub(crate) const BUSY: u8 = 10;
pub(crate) const BAD_STATE: u8 = 11;
pub(crate) const OUTPUT_LOCKED: u8 = 12;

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

fn modes(mask: u8) -> Vec<String> {
    (0..MODES.len()).filter(|bit| mask >> bit & 1 == 1).map(|bit| MODES[bit].to_string()).collect()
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
    fn u16(&self, at: usize) -> u16 {
        u16::from_le_bytes([self.0[at], self.0[at + 1]])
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
    /// Whether it can store parameters, and calibrate.
    pub storage: bool,
    pub calibration: bool,
    pub modes: Vec<String>,
    /// The modes that may drive a real power stage.
    pub physical_modes: Vec<String>,
    pub parameter_table: u32,
    /// Tells two builds of one version apart. Only firmware with a boot loader has it.
    pub build: Option<u32>,
}

impl About {
    pub(crate) fn read(bytes: &[u8]) -> Result<Self, Short> {
        let b = Body::of(bytes, 13)?;
        Ok(About { protocol: b.0[1], firmware: format!("{}.{}.{}", b.0[2], b.0[3], b.0[4]), locked: b.flag(7, 0), storage: b.flag(7, 6), calibration: b.flag(7, 7),
            modes: modes(b.0[5]), physical_modes: modes(b.0[6]), parameter_table: b.u32(9), build: (bytes.len() >= 17).then(|| b.u32(13)) })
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
    /// What the current control aims for.
    pub id_target: Option<f32>,
    pub iq_target: Option<f32>,
    /// The rotor's own angle, before any gear.
    pub rotor: Option<f32>,
    /// Device time of the control step the quantities are from. Wraps like `uptime_us`.
    pub sample_us: Option<u32>,
    /// The device holds something that a restart would lose.
    pub unsaved: bool,
    /// The command has reached a real power stage.
    pub physical: bool,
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
            id_target: current.then(|| b.f32(63)),
            iq_target: current.then(|| b.f32(67)),
            rotor: sensed.then(|| b.f32(75)),
            sample_us: b.flag(3, 7).then(|| b.u32(18)),
            unsaved: b.flag(3, 5),
            physical: b.flag(62, 0),
            crc_errors: b.u32(50),
            dropped_frames: b.u32(54),
            receive_losses: b.u32(58),
        })
    }
}

/// What the device kept from the moment a protection tripped.
#[derive(Clone, Debug, PartialEq)]
pub struct FaultSnapshot {
    pub mode: String,
    pub faults: Vec<String>,
    pub at_us: u32,
    pub velocity: f32,
    pub velocity_target: f32,
    pub id: f32,
    pub iq: f32,
    pub iq_target: f32,
    pub phase_peak: f32,
    pub bus_voltage: f32,
}

impl FaultSnapshot {
    pub(crate) fn read(bytes: &[u8]) -> Result<Option<Self>, Short> {
        let b = Body::of(bytes, 39)?;
        Ok((b.0[1] != 0).then(|| FaultSnapshot {
            mode: word(&MODES, b.0[2].into()),
            faults: faults(b.u32(3)),
            at_us: b.u32(7),
            velocity: b.f32(11),
            velocity_target: b.f32(15),
            id: b.f32(19),
            iq: b.f32(23),
            iq_target: b.f32(27),
            phase_peak: b.f32(31),
            bus_voltage: b.f32(35),
        }))
    }
}

/// How the last ARM, START or SET_MODE went.
pub(crate) struct Lifecycle {
    pub receipt: u8,
    pub order: u32,
    pub state: String,
}

impl Lifecycle {
    pub const APPLIED: u8 = 2;
    pub const REJECTED: u8 = 3;

    pub fn read(bytes: &[u8]) -> Result<Self, Short> {
        let b = Body::of(bytes, 25)?;
        Ok(Lifecycle { receipt: b.0[1], order: b.u32(4), state: word(&STATES, b.0[8].into()) })
    }
}

const CALIBRATION_STATES: [&str; 30] = [
    "IDLE", "ADC_ZERO", "DRIVE_MODE", "DRIVE_ARM", "DRIVE_START", "ALIGN", "SWEEP", "DRIVE_STOP", "APPLY", "DONE", "FAILED", "RL_D",
    "RL_Q", "FLUX", "TUNE", "RESTORE", "INERTIA", "COAST", "COGGING_MODE", "COGGING_ARM", "COGGING_START", "COGGING", "COGGING_STOP",
    "ENCODER_MODE", "ENCODER_ARM", "ENCODER_START", "ENCODER_ALIGN", "ENCODER", "ENCODER_STOP", "ZERO_SWITCHING",
];
const CALIBRATION_FAILURES: [&str; 20] = [
    "NONE", "STATE", "ADC", "LIFECYCLE", "DRIVE", "CURRENT", "SENSOR", "ROTOR", "OFFSET", "ADMISSION", "APPLY", "ABORTED", "TIMEOUT",
    "RL", "FLUX", "TUNE", "CAPTURE", "INERTIA", "COGGING", "ENCODER",
];
const CALIBRATION_SOURCES: [&str; 5] = ["boot", "run", "storage", "host", "supply"];

/// How far a calibration is, and what it has found.
#[derive(Clone, Debug)]
pub(crate) struct Calibration {
    pub state: String,
    pub failure: String,
    pub failed_at: String,
    pub admission: u8,
    pub samples: u16,
    pub pole_pairs: u16,
    pub direction: i8,
    pub offset: f32,
    pub residual: f32,
    pub adc_zero: [f32; 3],
    pub adc_noise: f32,
    /// rs, ld, lq, flux, kt, kp-d, kp-q, ki.
    pub model: [f32; 8],
    pub committed: u8,
    pub results: u8,
    pub source: String,
}

impl Calibration {
    pub fn read(bytes: &[u8]) -> Result<Self, Short> {
        let b = Body::of(bytes, 93)?;
        Ok(Calibration {
            state: word(&CALIBRATION_STATES, b.0[1].into()),
            failure: word(&CALIBRATION_FAILURES, b.0[2].into()),
            failed_at: word(&CALIBRATION_STATES, b.0[3].into()),
            admission: b.0[4],
            samples: b.u16(5),
            pole_pairs: b.u16(7),
            direction: b.0[9] as i8,
            offset: b.f32(11),
            residual: b.f32(15),
            adc_zero: std::array::from_fn(|i| b.f32(19 + 4 * i)),
            adc_noise: b.f32(31),
            model: std::array::from_fn(|i| b.f32(39 + 4 * i)),
            committed: b.0[71],
            results: b.0[72],
            source: word(&CALIBRATION_SOURCES, b.0[73].into()),
        })
    }

    pub fn over(&self) -> bool {
        self.state == "DONE" || self.state == "FAILED"
    }
}

/// A part of a stored correction: how long the whole is, what one unit is worth, and the entries.
pub(crate) struct Part {
    pub total: usize,
    pub unit: f64,
    pub values: Vec<f64>,
}

impl Part {
    /// Against cogging, in A.
    pub fn cogging(bytes: &[u8]) -> Result<Self, Short> {
        let b = Body::of(bytes, 10)?;
        let n = usize::from(b.0[9]);
        let b = Body::of(bytes, 10 + n)?;
        Ok(Part { total: b.u16(1).into(), unit: b.f32(3).into(), values: (0..n).map(|i| f64::from(b.0[10 + i] as i8)).collect() })
    }

    /// Of the encoder, in rad.
    pub fn encoder(bytes: &[u8]) -> Result<Self, Short> {
        let b = Body::of(bytes, 11)?;
        let (n, counts) = (usize::from(b.0[10]), f64::from(b.u32(3)));
        let b = Body::of(bytes, 11 + 2 * n)?;
        let unit = if counts > 0.0 { std::f64::consts::TAU / counts } else { 0.0 };
        Ok(Part { total: b.u16(1).into(), unit, values: (0..n).map(|i| f64::from(b.u16(11 + 2 * i) as i16)).collect() })
    }
}

/// A part of what the device recorded at the rate of its current loop: d and q current in A, raw encoder.
pub(crate) struct Recorded {
    pub complete: bool,
    pub kept: usize,
    pub rows: Vec<(f64, f64, u16)>,
}

impl Recorded {
    pub fn read(bytes: &[u8]) -> Result<Self, Short> {
        let b = Body::of(bytes, 8)?;
        let n = usize::from(b.0[7]);
        let b = Body::of(bytes, 8 + 6 * n)?;
        let ampere = |at| f64::from(b.u16(at) as i16) / 2048.0;
        Ok(Recorded {
            complete: b.0[1] == 2,
            kept: b.u16(3).into(),
            rows: (0..n).map(|i| (ampere(8 + 6 * i), ampere(10 + 6 * i), b.u16(12 + 6 * i))).collect(),
        })
    }
}

/// The number the device gave an order, to find its outcome by.
pub(crate) fn order_number(bytes: &[u8]) -> Result<u32, Short> {
    Ok(Body::of(bytes, 5)?.u32(1))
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
                    ..read.clone()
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
