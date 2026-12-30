//! One motor, one owner. The session turns intentions (run, stop, write, calibrate) into requests and
//! reports what the device confirmed. It decides nothing about safety: the firmware does. It never
//! moves the motor by itself, and a new connection starts with nothing running.
//!
//! A virtual motor can do everything; a real board only what [`crate::board`] fixes. What it tells and answers is JSON:
//! this is the contract with whatever shows it, whose words and layout do not belong here.

mod board;
mod calibrate;
mod connect;
mod motion;
mod record;
mod trial;
mod update;

use std::collections::{BTreeMap, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{Map, Value, json};

use crate::drive::{Drive, DriveError, Ticket};
use crate::virtual_motor::Noise;
use crate::messages::{Mode, Telemetry};
use crate::rules::{Values, at};

pub use calibrate::Stage;
pub use motion::{Halt, Start};
pub use record::{COLUMNS, Row};
pub use trial::Trial;
pub use update::Install;

/// A motor to connect to.
#[derive(Clone)]
pub struct Source {
    /// What the records say about it.
    pub about: Map<String, Value>,
    pub to: To,
}

#[derive(Clone)]
pub enum To {
    Virtual { simulator: PathBuf, arguments: Vec<String> },
    /// A virtual motor on a slow line, treated in every way as a board, to practise and to test that.
    /// `kept` is the file that says what the board was when it was first seen.
    Practice { simulator: PathBuf, arguments: Vec<String>, locked: bool, kept: PathBuf },
    /// A real board on this serial port.
    Board { port: String, kept: PathBuf },
}

/// What the session tells without being asked, in the order it happens.
pub enum News {
    /// Everything worth showing, whenever any of it changes.
    State(Value),
    Sample { generation: u64, row: Row },
    Journal(Value),
    /// One frame of the message log.
    Frame(Value),
    /// A finished run or calibration, to be kept.
    Record(Value),
}

/// Why something was not done, and whatever else there is to say about it.
#[derive(Clone, Debug, PartialEq)]
pub struct Refusal {
    pub reason: String,
    pub more: Map<String, Value>,
}

impl Refusal {
    fn with(mut self, name: &str, value: impl Into<Value>) -> Self {
        self.more.insert(name.into(), value.into());
        self
    }
}

impl From<&str> for Refusal {
    fn from(reason: &str) -> Self {
        Refusal { reason: reason.into(), more: Map::new() }
    }
}

impl From<DriveError> for Refusal {
    fn from(error: DriveError) -> Self {
        match error { DriveError::Stopped => "stopped", DriveError::NoReply => "no-reply", DriveError::Closed => "closed", DriveError::Forbidden => "not-on-a-board" }.into()
    }
}

impl From<crate::messages::Short> for Refusal {
    fn from(_: crate::messages::Short) -> Self {
        "device".into()
    }
}

pub type Reply = Result<Map<String, Value>, Refusal>;

fn done() -> Reply {
    Ok(Map::new())
}

/// Permission to set the motor moving, as it was when it was given out. A stop after that ends it, so
/// whoever takes requests in order gives one out for each before the next is looked at.
#[derive(Clone, Copy)]
pub struct Permit {
    generation: u64,
    ticket: Option<Ticket>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Phase {
    Closed,
    Opening,
    Open,
    /// The motor is given another firmware.
    Updating,
    Lost,
}

struct Run {
    id: String,
    /// "run" or "trial".
    kind: &'static str,
    looped: Option<Mode>,
    mode: Mode,
    size: Option<f64>,
    from: Option<f64>,
    owner: Option<String>,
    ticket: Ticket,
    target: Vec<f64>,
    phase: RunPhase,
    rows: Vec<Row>,
    /// When which target was given, in device time.
    targets: Vec<Vec<f64>>,
    at: u64,
    ending: String,
    fast: Option<Value>,
    edge: Option<Value>,
    parameters: Option<Value>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum RunPhase {
    Starting,
    Running,
    Stopping,
}

struct Calibrating {
    stage: String,
    owner: Option<String>,
    running: bool,
    /// The device has finished; what it changed is still being read back.
    over: bool,
    /// WAITING until the rotor rests and the device has been asked, then the device's own.
    state: String,
    failure: String,
    failed_at: Option<String>,
    started_at: u64,
    /// When this was, in device time.
    t: f64,
    passed: Vec<String>,
}

/// One moment on both clocks: a virtual motor on a busy computer stalls and then catches up.
#[derive(Clone, Copy)]
struct Pair {
    device: f64,
    host: Instant,
}

struct State {
    generation: u64,
    journal: VecDeque<Value>,
    entry: u64,
    phase: Phase,
    source: Option<Source>,
    device: Option<Value>,
    drive: Option<Arc<Drive>>,
    status: Option<Telemetry>,
    /// When the last readings that say "off" were asked for; empty once one says otherwise.
    off: Vec<Instant>,
    values: Values,
    stored: Option<Values>,
    /// What the device had before this host widened its time limit for commands.
    own_lease: Option<f64>,
    /// A calibration has found something that is not stored yet.
    learned: bool,
    run: Option<Run>,
    calibration: Option<Calibrating>,
    results: Map<String, Value>,
    fault: Option<Map<String, Value>>,
    samples: VecDeque<Row>,
    frames: VecDeque<Value>,
    last_us: Option<u32>,
    turns: u32,
    pair: Option<Pair>,
    tables: Map<String, Value>,
    writing: bool,
    board: Option<board::Connected>,
    /// The device was told to stop and has not reported its output off.
    unstopped: bool,
    /// The firmware that is being put in, or was put in before this connection.
    update: Option<Value>,
}

struct Inner {
    state: Mutex<State>,
    /// The present connection once more, held for moments only: a stop and a sign of life do not wait
    /// for a thread that is busy with the state.
    line: Mutex<(Option<Arc<Drive>>, Noise)>,
    /// Something in the state has changed.
    moved: Condvar,
    tell: Box<dyn Fn(News) + Send + Sync>,
    patience: Duration,
}

/// Clones share the one session.
#[derive(Clone)]
pub struct Session(Arc<Inner>);

impl Session {
    /// `tell` must not wait. Unless [`Session::watched`] is called at least every `patience`, a motor
    /// that moves is stopped.
    pub fn new(patience: Duration, tell: impl Fn(News) + Send + Sync + 'static) -> Self {
        let state = State {
            generation: 0, journal: VecDeque::new(), entry: 0, phase: Phase::Closed, source: None, device: None, drive: None, status: None, off: Vec::new(),
            values: Values::new(), stored: None, own_lease: None, learned: false, run: None, calibration: None, results: Map::new(), fault: None,
            samples: VecDeque::new(), frames: VecDeque::new(), last_us: None, turns: 0, pair: None, tables: Map::new(), writing: false, board: None, unstopped: false, update: None,
        };
        Session(Arc::new(Inner { state: Mutex::new(state), line: Mutex::default(), moved: Condvar::new(), tell: Box::new(tell), patience }))
    }

    /// Says that somebody still watches the motor.
    pub fn watched(&self) {
        if let Some(drive) = &self.line().0 { drive.watched(); }
    }

    /// The line to the motor connected now, to try what happens on a bad one.
    pub fn noise(&self) -> Noise {
        self.line().1.clone()
    }

    fn line(&self) -> MutexGuard<'_, (Option<Arc<Drive>>, Noise)> {
        self.0.line.lock().expect("nothing can go wrong while it is held")
    }

    pub fn permit(&self) -> Permit {
        let s = self.lock();
        Permit { generation: s.generation, ticket: s.drive.as_ref().map(|d| d.ticket()) }
    }

    /// Everything worth showing.
    pub fn view(&self) -> Value {
        self.lock().view()
    }

    /// Something that happened elsewhere and belongs in the journal.
    pub fn note(&self, text: &str, more: Map<String, Value>) {
        self.write_down(&mut self.lock(), "event", text, more);
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.0.state.lock().expect("no thread ends while it holds the state")
    }

    /// Waits until `found` gives something, at most this long.
    fn wait_for<T>(&self, longest: Duration, mut found: impl FnMut(&mut State) -> Option<T>) -> Option<T> {
        let end = Instant::now() + longest;
        let mut s = self.lock();
        loop {
            if let Some(answer) = found(&mut s) { return Some(answer); }
            let left = end.checked_duration_since(Instant::now()).filter(|l| !l.is_zero())?;
            s = self.0.moved.wait_timeout(s, left).expect("no thread ends while it holds the state").0;
        }
    }

    fn changed(&self, s: &State) {
        (self.0.tell)(News::State(s.view()));
        self.0.moved.notify_all();
    }

    fn event(&self, s: &mut State, text: &str, more: Value) {
        let Value::Object(more) = more else { unreachable!("what more there is to say has names") };
        self.write_down(s, "event", text, more);
    }

    fn write_down(&self, s: &mut State, kind: &str, text: &str, more: Map<String, Value>) {
        s.entry += 1;
        let mut entry = Map::new();
        entry.insert("n".into(), s.entry.into());
        entry.insert("at".into(), now_ms().into());
        entry.insert("t".into(), json!(s.samples.back().map(|r| r.t)));
        entry.insert("generation".into(), s.generation.into());
        entry.insert("kind".into(), kind.into());
        entry.insert("text".into(), text.into());
        entry.extend(more);
        let entry = Value::Object(entry);
        s.journal.push_back(entry.clone());
        if s.journal.len() > JOURNAL_MAX { s.journal.pop_front(); }
        (self.0.tell)(News::Journal(entry));
    }
}

const JOURNAL_MAX: usize = 600;

impl State {
    /// A new connection knows nothing of the one before.
    fn reset(&mut self) {
        self.source = None;
        self.device = None;
        self.status = None;
        self.off.clear();
        self.values = Values::new();
        self.stored = None;
        self.own_lease = None;
        self.learned = false;
        self.run = None;
        self.calibration = None;
        self.results = Map::new();
        self.fault = None;
        self.samples.clear();
        self.frames.clear();
        self.last_us = None;
        self.turns = 0;
        self.pair = None;
        self.tables = Map::new();
        self.writing = false;
        self.board = None;
        self.unstopped = false;
    }

    fn calibrating(&self) -> bool {
        self.calibration.as_ref().is_some_and(|c| c.running)
    }

    /// Whether the device may still turn the motor for it.
    fn measuring(&self) -> bool {
        self.calibration.as_ref().is_some_and(|c| c.running && !c.over)
    }

    fn moving(&self) -> bool {
        self.run.is_some() || self.measuring() || self.status.as_ref().is_some_and(|s| s.state == "running" || s.state == "ready")
    }

    fn running(&self, id: &str) -> Option<&Run> {
        self.run.as_ref().filter(|r| r.id == id)
    }

    /// Whoever set the motor moving, as long as it moves.
    fn owner(&self) -> Option<&String> {
        self.run.as_ref().and_then(|r| r.owner.as_ref()).or(self.calibration.as_ref().filter(|c| c.running).and_then(|c| c.owner.as_ref()))
    }

    /// Why nothing new can be begun now.
    fn busy(&self, fault_allowed: bool) -> Option<Refusal> {
        if self.phase != Phase::Open { return Some("closed".into()); }
        if self.moving() || self.calibrating() { return Some("moving".into()); }
        if self.writing { return Some("writing".into()); }
        (!fault_allowed && self.status.as_ref().is_some_and(|s| s.state == "fault")).then(|| "fault".into())
    }

    /// Why the motor cannot run in this mode now; empty when it can.
    fn blocks(&self, mode: Mode) -> Vec<&'static str> {
        if self.phase != Phase::Open { return vec!["closed"]; }
        let set = |name| at(&self.values, name) > 0.0;
        // Locked firmware is asked all the same: that it refuses is what a rehearsal is to show.
        let locked = self.board.as_ref().is_some_and(|b| b.locked);
        let mut blocks = Vec::new();
        if self.board.is_some() && mode != Mode::Velocity { blocks.push("not-on-a-board"); }
        if self.status.as_ref().is_some_and(|s| s.state == "fault") { blocks.push("fault"); }
        if self.calibrating() { blocks.push("calibrating"); }
        if !set("commutation-valid") { blocks.push("no-commutation"); } else if !locked && at(&self.values, "adc-zero-state") != 1.0 { blocks.push("zero-pending"); }
        match mode {
            Mode::Velocity | Mode::Position if !set("velocity-kp") => blocks.push("no-speed-gains"),
            Mode::Impedance if !set("model-flux") => blocks.push("no-flux"),
            _ => {}
        }
        blocks
    }

    /// Whether a restart would lose something. The device's own word for it comes only with a later
    /// reading, and also counts the time limit this host widened and values put back; so it is asked
    /// only as long as nobody knows what is stored.
    fn unsaved(&self) -> bool {
        if self.learned { return true; }
        // Only the limits, which are meant to be lost.
        if self.board.is_some() { return false; }
        let Some(stored) = &self.stored else { return self.status.as_ref().is_some_and(|s| s.unsaved) };
        stored.iter().any(|(name, value)| self.values.get(name) != Some(value) && !(*name == "command-lease-us" && self.own_lease.is_some()))
    }

    fn view(&self) -> Value {
        let status = self.status.as_ref().map(|s| json!({
            "state": s.state, "mode": s.mode, "faults": s.faults, "inhibited": s.output_off, "dirty": self.unsaved(), "sensorFresh": s.position.is_some(),
            "physicalApplied": s.physical, "crcErrors": s.crc_errors, "droppedFrames": s.dropped_frames, "receiveLosses": s.receive_losses,
        }));
        let link = self.drive.as_ref().map(|d| { let ((damaged, unanswered), pace) = (d.losses(), d.pace()); json!({ "damaged": damaged, "unanswered": unanswered, "commands": pace.commands, "longestMs": pace.longest.as_secs_f64() * 1e3 }) });
        let ready: Map<String, Value> = [Mode::Current, Mode::Velocity, Mode::Position, Mode::Impedance].map(|m| (m.name().into(), json!(self.blocks(m)))).into_iter().collect();
        let run = self.run.as_ref().map(|r| json!({
            "since": r.targets.first().map(|t| t[0]), "id": r.id, "kind": r.kind, "mode": r.mode.name(), "target": { "mode": r.mode.name(), "values": r.target },
            "phase": match r.phase { RunPhase::Starting => "starting", RunPhase::Running => "running", RunPhase::Stopping => "stopping" },
            "size": r.size, "loop": r.looped.map(Mode::name),
        }));
        let calibration = self.calibration.as_ref().map(|c| {
            let mut view = json!({
                "stage": c.stage, "owner": c.owner, "running": c.running, "state": c.state, "failure": c.failure, "startedAt": c.started_at, "t": c.t, "passed": c.passed,
            });
            if let Some(at) = &c.failed_at { view["failedAt"] = json!(at); }
            view
        });
        json!({
            "phase": match self.phase { Phase::Closed => "closed", Phase::Opening => "opening", Phase::Open => "open", Phase::Updating => "updating", Phase::Lost => "lost" },
            "generation": self.generation, "source": self.source.as_ref().map(|s| &s.about), "device": self.device, "status": status, "link": link, "ready": ready,
            "values": self.values, "stored": self.stored, "storedKnown": self.stored.is_some(), "run": run, "calibration": calibration, "results": self.results,
            "tables": self.tables, "fault": self.fault, "writing": self.writing, "moving": self.moving(), "owner": self.owner(),
            "board": self.board.as_ref().map(|b| json!({ "locked": b.locked, "speed": crate::board::SPEED, "seconds": crate::board::LONGEST.as_secs() })), "unstopped": self.unstopped, "update": self.update,
            "commanded": self.drive.as_ref().is_some_and(|d| d.commands()),
        })
    }
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |t| t.as_millis() as u64)
}

/// UTC as 20261227T135900, for names that sort by time.
fn stamp(ms: u64) -> String {
    let seconds = ms / 1000;
    let (days, rest) = ((seconds / 86_400) as i64, seconds % 86_400);
    // Years are counted from March, so that the leap day comes last (Howard Hinnant's civil_from_days).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (day, month) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}{month:02}{day:02}T{:02}{:02}{:02}", rest / 3600, rest / 60 % 60, rest % 60)
}

/// A few letters that differ from one run to the next.
fn few_letters() -> String {
    use std::hash::{BuildHasher, Hasher};
    let mut n = std::hash::RandomState::new().build_hasher().finish();
    (0..4).map(|_| { let c = char::from_digit((n % 36) as u32, 36).unwrap_or('0'); n /= 36; c }).collect()
}

fn as_json(values: &BTreeMap<&'static str, Option<f64>>) -> Value {
    json!(values)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The device says so only in a later reading, of which nobody is told.
    #[test]
    fn what_differs_from_storage_counts_as_unsaved_at_once() {
        let session = Session::new(Duration::from_secs(1), |_| {});
        let mut s = session.lock();
        s.values = Values::from([("velocity-limit", Some(12.0)), ("command-lease-us", Some(2500.0))]);
        s.stored = Some(s.values.clone());
        assert!(!s.unsaved());
        s.values.insert("velocity-limit", Some(50.0));
        assert!(s.unsaved());
        s.values.insert("velocity-limit", Some(12.0));
        s.values.insert("command-lease-us", Some(100_000.0));
        s.own_lease = Some(2500.0);
        assert!(!s.unsaved(), "only this host widened it");
    }

    #[test]
    fn a_name_carries_its_date() {
        assert_eq!(stamp(0), "19700101T000000");
        assert_eq!(stamp(1_709_210_096_000), "20240229T123456");
        assert_eq!(stamp(1_798_379_940_999), "20261227T135900");
    }
}
