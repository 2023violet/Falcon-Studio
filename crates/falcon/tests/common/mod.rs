//! What the tests against the firmware's own simulator share. Everything here is a virtual motor.
#![allow(dead_code)]

pub mod load;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering::SeqCst};
use std::sync::{Arc, Condvar, Mutex};
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use falcon::drive::{Drive, Event, Ticket, result_of};
use falcon::messages::{Mode, Order, Question, Telemetry};
use falcon::parameters::{Kind, TABLES, Value};
use falcon::virtual_motor::VirtualMotor;

/// As the workbench's "2804, bare rotor" (apps/workbench/host/virtual.mjs).
pub const M2804: &[&str] = &[
    "--motor-rs-ohm", "3.255", "--motor-ld-h", "0.000897", "--motor-lq-h", "0.000967", "--motor-psi-f-wb", "0.00341",
    "--motor-pole-pairs", "7", "--motor-offset-rad", "1.1", "--motor-damping", "0.00001", "--friction-nm", "0.00115",
    "--adc-offset", "2061,2040,2052", "--adc-noise", "1.2", "--encoder-noise", "3", "--cogging-nm", "0.00034,7,0.3",
    "--encoder-error-rad", "0.014,0.4,0.0236,1.2", "--encoder-harmonic", "36,0.0019,1.4", "--encoder-harmonic-lag-hz", "220",
    "--motor-inertia", "0.00000278",
];

/// A place at the computer. Each simulator keeps a processor busy, and with too many at once their
/// motors stall: that would test the computer. A test takes its place first and keeps it to its end.
pub struct Place;

static TAKEN: (Mutex<u32>, Condvar) = (Mutex::new(0), Condvar::new());

pub fn place() -> Place {
    let taken = TAKEN.0.lock().unwrap();
    *TAKEN.1.wait_while(taken, |n| *n >= 3).unwrap() += 1;
    Place
}

impl Drop for Place {
    fn drop(&mut self) {
        *TAKEN.0.lock().unwrap() -= 1;
        TAKEN.1.notify_one();
    }
}

pub fn local() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/workbench/.local")
}

/// FALCON_SIMULATOR, or the one the workbench built.
pub fn simulator() -> PathBuf {
    let path = std::env::var_os("FALCON_SIMULATOR").map_or_else(|| local().join("virtual/falconfoc-board1-sil.exe"), PathBuf::from);
    assert!(path.exists(), "no simulator at {}: node apps/workbench/tools/build-virtual.mjs", path.display());
    path
}

/// A folder of its own for one test.
pub fn folder() -> PathBuf {
    static COUNT: AtomicU32 = AtomicU32::new(0);
    let path = std::env::temp_dir().join(format!("falcon-test-{}-{}", std::process::id(), COUNT.fetch_add(1, SeqCst)));
    std::fs::create_dir_all(&path).unwrap();
    path
}

/// A copy of the storage of a virtual 2804 on which all six steps were done and the speed limit set to 200.
pub fn calibrated_flash() -> PathBuf {
    let from = local().join(format!("verify/calibrated-2804-{}.flash", TABLES[0].commit));
    assert!(from.exists(), "no calibrated virtual motor at {}: node apps/workbench/tools/verify.mjs run makes one", from.display());
    let to = folder().join("2804.flash");
    std::fs::copy(from, &to).unwrap();
    to
}

pub fn motor(flash: &Path, more: &[&str]) -> VirtualMotor {
    let flash = flash.to_str().unwrap();
    VirtualMotor::start(&simulator(), ["--flash", flash].iter().chain(M2804).chain(more)).unwrap()
}

pub fn read(drive: &Drive, name: &str) -> Value {
    let p = TABLES[0].parameter(name).unwrap();
    let body = drive.ask(&Question::Parameter(p.id)).unwrap();
    assert_eq!(result_of(&body), "OK", "{name}");
    let raw = body[14..18].try_into().unwrap();
    match p.kind {
        Kind::U32 => Value::U32(u32::from_le_bytes(raw)),
        Kind::F32 => Value::F32(f32::from_le_bytes(raw)),
    }
}

pub fn until(what: &str, seconds: u64, mut done: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(seconds);
    while !done() {
        assert!(Instant::now() < end, "never came: {what}");
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// HELLO, the current zero measured, and the 100 ms a host needs between two commands.
pub fn ready(drive: &Drive) {
    drive.watched();
    let hello = drive.ask(&Question::Hello).unwrap();
    assert_eq!(result_of(&hello), "OK");
    until("the current zero", 10, || {
        drive.watched();
        read(drive, "adc-zero-state") == Value::U32(1)
    });
    let lease = TABLES[0].parameter("command-lease-us").unwrap().id;
    // The device takes a new value over between two control steps.
    until("the lease", 2, || result_of(&drive.change(&Order::Write(lease, Value::U32(100_000))).unwrap()) != "BUSY");
    until("the lease in force", 2, || read(drive, "command-lease-us") == Value::U32(100_000));
}

/// Sends a step of the way to running and waits until the device has done it.
pub fn step(drive: &Drive, ticket: Ticket, order: &Order) {
    until(&format!("{order:?}"), 3, || {
        let sent = drive.order(ticket, order).unwrap();
        assert_eq!(result_of(&sent), "ACCEPTED", "{order:?}");
        let mut receipt = 1;
        until("a receipt", 2, || {
            let now = drive.ask(&Question::Lifecycle).unwrap();
            if now[4..8] == sent[1..5] { receipt = now[1]; }
            receipt > 1
        });
        // Right after a stop the device refuses until it has sensed anew (protocol/README.md).
        receipt == 2
    });
}

/// From off to turning at this speed.
pub fn turn(drive: &Drive, speed: f64) -> Ticket {
    ready(drive);
    let ticket = drive.ticket();
    if latest_mode(drive) != Mode::Velocity as u8 {
        step(drive, ticket, &Order::SetMode(Mode::Velocity));
    }
    drive.hold(ticket, &Order::Setpoint(Mode::Velocity, vec![0.0])).recv_timeout(Duration::from_secs(1)).expect("the first command is answered").unwrap();
    step(drive, ticket, &Order::Arm);
    step(drive, ticket, &Order::Start);
    drive.hold(ticket, &Order::Setpoint(Mode::Velocity, vec![speed]));
    ticket
}

fn latest_mode(drive: &Drive) -> u8 {
    drive.ask(&Question::Telemetry).unwrap()[2]
}

/// Every reading that waits.
pub fn readings(news: &Receiver<Event>) -> Vec<Telemetry> {
    news.try_iter().filter_map(|e| if let Event::Reading { telemetry, .. } = e { Some(telemetry) } else { None }).collect()
}

// ── Sessions ─────────────────────────────────────────────────────────────────

use std::sync::atomic::AtomicBool;

use falcon::session::{News, Permit, Row, Session, Source, Start, To};
use serde_json::{Map, Value as Json, json};

/// A session somebody watches, and all it told.
pub struct Bench {
    pub session: Session,
    pub attended: Arc<AtomicBool>,
    pub told: Arc<Mutex<Told>>,
    pub flash: PathBuf,
    _place: Place,
}

#[derive(Default)]
pub struct Told {
    pub rows: Vec<Row>,
    pub records: Vec<Json>,
    pub journal: Vec<Json>,
    pub sent: Vec<String>,
    /// Calibrations said to be over without their result.
    pub unfinished: Vec<Json>,
}

impl Drop for Bench {
    fn drop(&mut self) {
        self.attended.store(false, SeqCst);
        let _ = self.session.disconnect();
    }
}

impl Bench {
    pub fn new(flash: PathBuf) -> Self {
        Self::patient(flash, Duration::from_secs(1))
    }

    /// Its motor may be left alone for so long.
    pub fn patient(flash: PathBuf, patience: Duration) -> Self {
        let _place = place();
        let told = Arc::new(Mutex::new(Told::default()));
        let all = told.clone();
        let session = Session::new(patience, move |news| {
            let mut told = all.lock().unwrap();
            match news {
                News::State(view) => {
                    let c = &view["calibration"];
                    if c["running"] == false && view["results"][c["stage"].as_str().unwrap()]["at"].as_u64() < c["startedAt"].as_u64() { told.unfinished.push(c.clone()); }
                    // What a step has found is there as soon as the step is over.
                    let found = match c["stage"].as_str() { Some("rotor") => "commutation-valid", Some("electrical") => "model-flux", Some("inertia") => "model-inertia", _ => "pole-pairs" };
                    if c["running"] == false && c["state"] == "DONE" && !view["values"][found].as_f64().is_some_and(|v| v > 0.0) { told.unfinished.push(json!(format!("{found} is missing"))); }
                }
                News::Sample { row, .. } => told.rows.push(row),
                News::Journal(entry) => told.journal.push(entry),
                News::Frame(frame) => if frame["way"] == "out" { told.sent.push(frame["name"].as_str().unwrap().into()); },
                News::Record(record) => told.records.push(record),
            }
        });
        let attended = Arc::new(AtomicBool::new(true));
        let (watcher, there) = (session.clone(), attended.clone());
        std::thread::spawn(move || {
            // Ends with the test's process.
            loop {
                if there.load(SeqCst) { watcher.watched(); }
                std::thread::sleep(Duration::from_millis(100));
            }
        });
        Bench { session, attended, told, flash, _place }
    }

    pub fn source(&self, more: &[&str]) -> Source {
        let arguments = ["--flash", self.flash.to_str().unwrap()].iter().chain(M2804).chain(more).map(|a| a.to_string()).collect();
        Source { about: Map::from_iter([("id".to_string(), json!("virtual-2804")), ("kind".to_string(), json!("serial"))]), to: To::Virtual { simulator: simulator(), arguments } }
    }

    /// Connected, and ready to run as soon as the device has measured its current zero.
    pub fn connected(flash: PathBuf, more: &[&str]) -> Self {
        let bench = Bench::new(flash);
        bench.session.connect(bench.source(more)).unwrap();
        if bench.value("commutation-valid") == 1.0 { until("ready to run", 10, || bench.view()["ready"]["velocity"] == json!([])); }
        bench
    }

    pub fn view(&self) -> Json {
        self.session.view()
    }

    pub fn value(&self, name: &str) -> f64 {
        self.view()["values"][name].as_f64().unwrap()
    }

    pub fn state(&self) -> String {
        self.view()["status"]["state"].as_str().unwrap_or("-").into()
    }

    pub fn permit(&self) -> Permit {
        self.session.permit()
    }

    pub fn start(&self, mode: Mode, values: &[f64]) {
        self.session.start(self.permit(), Start { mode, values: values.to_vec(), seconds: None, owner: Some("a".into()) }).unwrap();
    }

    pub fn last(&self) -> Row {
        *self.told.lock().unwrap().rows.last().unwrap()
    }

    pub fn record(&self) -> Json {
        self.told.lock().unwrap().records.last().cloned().expect("a record")
    }

    pub fn assert_off_or_fault(&self) {
        let view = self.view();
        assert!(["disabled", "fault"].contains(&self.state().as_str()) && view["moving"] == false, "{}", view["status"]);
    }

    /// Disabled, and still so a while later.
    pub fn assert_off(&self, what: &str) {
        for _ in 0..10 {
            let view = self.view();
            assert_eq!((view["status"]["state"].as_str(), view["moving"].as_bool()), (Some("disabled"), Some(false)), "{what}");
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}
