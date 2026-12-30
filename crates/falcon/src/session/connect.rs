//! The connection and the parameters.

use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Map, Value as Json, json};

use super::{Phase, Refusal, Reply, Session, Source, State, To, board, done};
use crate::drive::{Answer, Drive, DriveError, Event, result_of};
use crate::generated::TABLES;
use crate::messages::{ACCEPTED, APPLIED, About, Calibration, OK, Order, Part, Question, Telemetry, UNKNOWN_COMMAND, many_values, one_value};
use crate::parameters::{Parameter, Value};
use crate::rules::{Values, at};
use crate::serial::{BAUDS, SerialPort};
use crate::virtual_motor::{Noise, VirtualMotor};

/// How long a boot loader may take to start the firmware.
const BOOTING: Duration = Duration::from_secs(2);
/// How often is looked at what the readings do not tell.
const TEND: Duration = Duration::from_millis(60);

/// The bytes of an answer that says OK, or the device's own word for why not.
pub(super) fn granted(answer: Answer) -> Result<Vec<u8>, Refusal> {
    let body = answer?;
    if body.first() == Some(&OK) { Ok(body) } else { Err(Refusal::from("device").with("result", result_of(&body))) }
}

impl Session {
    pub fn connect(&self, source: Source) -> Reply {
        let fits = matches!(source.to, To::Virtual { .. });
        {
            let mut s = self.lock();
            if matches!(s.phase, Phase::Closed | Phase::Lost) { s.update = None; }
        }
        let reply = self.join(source);
        if fits && matches!(&reply, Err(why) if why.reason == "no-firmware") {
            // It waits for one, and can be given one.
            let mut s = self.lock();
            s.update = Some(json!({ "running": false, "failure": "no-firmware", "erased": true }));
            self.changed(&s);
        }
        reply
    }

    pub(super) fn join(&self, mut source: Source) -> Reply {
        // Whoever asks does not decide this.
        source.about.insert("kind".into(), if matches!(source.to, To::Board { .. }) { "board" } else { "virtual" }.into());
        let generation = {
            let mut s = self.lock();
            if s.phase == Phase::Updating { return Err("updating".into()); }
            if s.phase != Phase::Closed && s.phase != Phase::Lost { return Err("already-open".into()); }
            // A board that was not seen to stop stays one until it is seen off, even if it cannot be reached now.
            let unstopped = s.unstopped && !matches!(source.to, To::Virtual { .. });
            s.reset();
            s.unstopped = unstopped;
            s.generation += 1;
            s.phase = Phase::Opening;
            s.source = Some(source.clone());
            self.changed(&s);
            s.generation
        };
        let Err(why) = self.open(generation, &source) else { return done() };
        let mut s = self.lock();
        if s.generation != generation { return Err("closed".into()); }
        let drive = self.shut(&mut s, Phase::Closed);
        self.changed(&s);
        drop(s);
        if let Some(drive) = drive { drive.end(); }
        Err(why)
    }

    fn open(&self, generation: u64, source: &Source) -> Result<(), Refusal> {
        let missing = |e: std::io::Error| Refusal::from("no-device").with("detail", e.to_string());
        let patience = self.0.patience;
        let ((drive, news), noise) = match &source.to {
            To::Virtual { simulator, arguments } => {
                let motor = VirtualMotor::start(simulator, arguments).map_err(missing)?;
                let noise = motor.noise();
                (Drive::new(motor, patience), noise)
            }
            To::Practice { simulator, arguments, locked, .. } => {
                let motor = VirtualMotor::start(simulator, arguments).map_err(missing)?;
                let noise = motor.noise();
                noise.slow();
                if *locked { noise.lock(); }
                (Drive::board(motor.into(), patience), noise)
            }
            To::Board { port, .. } => (Drive::board(SerialPort::open(port, BAUDS[0]).map_err(missing)?.into(), patience), Noise::default()),
        };
        let drive = Arc::new(drive);
        drive.watched();
        {
            let mut s = self.lock();
            if s.generation != generation { return Err("closed".into()); }
            s.drive = Some(drive.clone());
            *self.line() = (Some(drive.clone()), noise);
        }
        let listener = self.clone();
        thread::spawn(move || listener.listen(generation, news));

        // After power-up a boot loader listens for a moment before it starts the firmware, and does not know
        // HELLO. One that goes on like that has none to start.
        let end = Instant::now() + BOOTING;
        let hello = loop {
            let answer = drive.ask(&Question::Hello);
            if !matches!(&answer, Ok(body) if body.first() == Some(&UNKNOWN_COMMAND)) { break answer; }
            if Instant::now() > end { return Err("no-firmware".into()); }
            thread::sleep(Duration::from_millis(100));
        };
        let about = About::read(&granted(hello)?)?;
        // The one table whoever shows this knows as well.
        let table = &TABLES[0];
        let known = about.parameter_table == table.fingerprint;
        // The simulator calls itself locked, whatever it is to be.
        let locked = if let To::Practice { locked, .. } = &source.to { *locked } else { about.locked };
        let firmware = about.firmware.to_string();
        self.lock().device = Some(json!({
            "firmware": about.firmware, "protocol": about.protocol, "modes": about.modes, "physicalModes": about.physical_modes, "locked": locked,
            "storage": about.storage, "calibration": about.calibration, "build": super::update::build(about.build), "parameterTable": format!("0x{:08X}", about.parameter_table), "known": known,
        }));
        if !known { return Err("unknown-parameter-table".into()); }

        let asked = Instant::now();
        let first = Telemetry::read(&granted(drive.ask(&Question::Telemetry))?)?;
        let unsaved = first.unsaved;
        self.ingest(generation, first, asked, Instant::now());
        let values = read_all(&drive)?;
        let tables = read_tables(&drive)?;
        let kept = match &source.to { To::Virtual { .. } => None, To::Practice { kept, .. } => Some((kept, false)), To::Board { kept, .. } => Some((kept, true)) };
        if let Some((kept, real)) = kept { board::known(kept, board::facts(real), &board::Found { values: &values, tables: &tables, firmware: &firmware, locked, unsaved })?; }
        let mut s = self.lock();
        if s.generation != generation || s.phase != Phase::Opening { return Err("closed".into()); }
        s.values = values;
        s.board = kept.map(|_| board::Connected { locked });
        // Right after power-up memory equals storage, unless the device says something changed.
        if !unsaved { keep_stored(&mut s); }
        s.tables = tables;
        s.phase = Phase::Open;
        let id = source.about.get("id").cloned();
        self.event(&mut s, "connected", json!({ "source": id }));
        self.changed(&s);
        let tender = self.clone();
        thread::spawn(move || tender.tend(generation, &drive));
        Ok(())
    }

    fn listen(&self, generation: u64, news: Receiver<Event>) {
        for event in news {
            match event {
                Event::Reading { telemetry, asked, came } => self.ingest(generation, telemetry, asked, came),
                Event::Seen { way, name, sequence, payload, .. } => self.seen(generation, way, name, sequence, &payload),
                Event::Unattended => self.unattended(generation),
                Event::Halted(why) => self.halted(generation, why),
                Event::Lost(why) => return self.dropped(generation, why),
            }
        }
        self.dropped(generation, "gone");
    }

    fn dropped(&self, generation: u64, why: &str) {
        let mut s = self.lock();
        if s.generation != generation || s.phase == Phase::Closed || s.phase == Phase::Lost { return; }
        if s.board.as_ref().is_some_and(|b| !b.locked) && s.moving() { s.unstopped = true; }
        if why == "no-reply" { self.event(&mut s, "no-reply", json!({})); }
        self.end_run(&mut s, "link-lost");
        let phase = if s.phase == Phase::Opening { Phase::Closed } else { Phase::Lost };
        let drive = self.shut(&mut s, phase);
        self.event(&mut s, "link-lost", json!({}));
        self.changed(&s);
        drop(s);
        if let Some(drive) = drive { drive.end(); }
    }

    /// Whoever calls this ends the drive it gives back, after letting go of the state.
    #[must_use]
    pub(super) fn shut(&self, s: &mut State, phase: Phase) -> Option<Arc<Drive>> {
        s.phase = phase;
        s.status = None;
        s.off.clear();
        if let Some(c) = s.calibration.as_mut().filter(|c| c.running) {
            c.running = false;
            if !c.over {
                c.state = "FAILED".into();
                c.failure = "LINK".into();
            }
        }
        self.line().0 = None;
        s.drive.take()
    }

    pub fn disconnect(&self) -> Reply {
        {
            let s = self.lock();
            if s.phase == Phase::Closed { return done(); }
            // Halfway through, the motor would be left without a firmware.
            if s.phase == Phase::Updating { return Err("updating".into()); }
            if !s.moving() || s.drive.is_none() { drop(s); return self.leave("disconnected"); }
        }
        let _ = self.stop("disconnect");
        self.leave("disconnected")
    }

    /// Gives the connection up. That a board was not seen to stop outlives it.
    fn leave(&self, text: &str) -> Reply {
        let mut s = self.lock();
        // A virtual motor is switched off with its connection.
        s.unstopped &= s.board.is_some();
        let unstopped = s.unstopped;
        self.end_run(&mut s, "disconnect");
        s.generation += 1;
        let drive = self.shut(&mut s, Phase::Closed);
        self.event(&mut s, text, json!({}));
        self.changed(&s);
        drop(s);
        if let Some(drive) = drive { drive.end(); }
        if unstopped { Err("stop-unconfirmed".into()) } else { done() }
    }

    /// A restart is a power cycle: what was not saved is gone. Nothing runs afterwards.
    pub fn restart(&self) -> Reply {
        let (source, drive) = {
            let s = self.lock();
            if let Some(why) = s.barred().or(s.busy(true)) { return Err(why); }
            (s.source.clone(), s.drive.clone())
        };
        let (Some(source), Some(drive)) = (source, drive) else { return Err("closed".into()) };
        let _ = drive.change(&Order::Reboot);
        let old = {
            let mut s = self.lock();
            s.generation += 1;
            self.shut(&mut s, Phase::Closed)
        };
        // Its storage must have been let go of before the next one takes it up.
        if let Some(old) = old { old.end(); }
        self.connect(source)
    }

    /// Looks regularly at what the readings do not tell.
    fn tend(&self, generation: u64, drive: &Drive) {
        for round in 1u64.. {
            thread::sleep(TEND);
            let (calibrating, zero_pending) = {
                let s = self.lock();
                if s.generation != generation || s.drive.is_none() { return; }
                if s.unstopped && round % 8 == 0 { let _ = drive.halt(); }
                let waits = !s.moving() && at(&s.values, "commutation-valid") > 0.0 && at(&s.values, "adc-zero-state") != 1.0;
                (s.calibration.as_ref().is_some_and(|c| c.running && !c.over && c.state != "WAITING"), waits)
            };
            if calibrating {
                if let Ok(now) = granted(drive.ask_once(&Question::Calibration)).and_then(|b| Ok(Calibration::read(&b)?)) { self.watch_calibration(generation, drive, now); }
            } else if round % 7 == 0 && zero_pending {
                // The current zero is measured by the device itself shortly after power-up.
                if let Ok(values) = read_all(drive) { self.refresh(generation, |s| s.values = values); }
            } else if round % 10 == 0 {
                self.feel_heat(generation, drive);
            }
        }
    }

    pub(super) fn refresh(&self, generation: u64, change: impl FnOnce(&mut State)) {
        let mut s = self.lock();
        if s.generation != generation { return; }
        change(&mut s);
        self.changed(&s);
    }

    /// The heat estimate changes by itself; every other parameter waits for someone to change it.
    fn feel_heat(&self, generation: u64, drive: &Drive) {
        let Some(p) = TABLES[0].parameter("i2t-load") else { return };
        // Asked once: trying again would hold back the command that keeps the motor alive.
        let Ok(body) = granted(drive.ask_once(&Question::Parameters(vec![p.id]))) else { return };
        let Some(heat) = many_values(&body, 1).ok().and_then(|raw| p.kind.value(raw[0]).number()) else { return };
        let known = at(&self.lock().values, p.name);
        if (heat - known).abs() < 0.002 { return; }
        self.refresh(generation, |s| { s.values.insert(p.name, Some(heat)); });
    }

    // ── Parameters ───────────────────────────────────────────────────────────

    /// Writes each change, then reads every value back. Each line reports its own outcome.
    pub fn write(&self, changes: &Map<String, Json>) -> Reply {
        let list: Option<Vec<(&'static Parameter, f64, Value)>> = changes
            .iter()
            .map(|(name, asked)| {
                let p = TABLES[0].parameter(name).filter(|p| p.writable)?;
                let asked = asked.as_f64().filter(|v| v.is_finite())?;
                Some((p, asked, p.kind.of(asked)?))
            })
            .collect();
        let (generation, drive) = self.begin_writing(|| list.as_ref().is_some_and(|l| !l.is_empty()))?;
        let answer = self.write_each(&drive, list.unwrap_or_default());
        self.refresh(generation, |s| s.writing = false);
        answer
    }

    fn begin_writing(&self, good: impl FnOnce() -> bool) -> Result<(u64, Arc<Drive>), Refusal> {
        let mut s = self.lock();
        if let Some(why) = s.barred().or(s.busy(false)) { return Err(why); }
        if !good() { return Err("bad-value".into()); }
        let drive = s.drive.clone().ok_or("closed")?;
        s.writing = true;
        self.changed(&s);
        Ok((s.generation, drive))
    }

    fn write_each(&self, drive: &Drive, list: Vec<(&'static Parameter, f64, Value)>) -> Reply {
        let mut outcome = Vec::new();
        for (p, asked, value) in list {
            let result = match tune(drive, p, value) {
                Ok(result) => result,
                Err(DriveError::Closed) => return Err("closed".into()),
                Err(_) => "UNKNOWN".into(),
            };
            outcome.push((p, asked, result));
        }
        let values = read_all(drive)?;
        let mut lines = Vec::new();
        let mut all = true;
        for (p, asked, mut result) in outcome {
            let now = at(&values, p.name);
            let there = (now - asked).abs() <= asked.abs() * 1e-6;
            // Only the answer was lost: the device has the value.
            if result == "UNKNOWN" && there { result = "APPLIED".into(); }
            let ok = there && result == "APPLIED";
            // From now on this is the device's own.
            if ok && p.name == LEASE { self.lock().own_lease = None; }
            all &= ok;
            lines.push(json!({ "name": p.name, "asked": asked, "result": result, "now": values.get(p.name).copied().flatten(), "ok": ok }));
        }
        self.lock().values = values;
        let outcome = Json::from(lines);
        if all { Ok([("outcome".into(), outcome)].into_iter().collect()) } else { Err(Refusal::from("partly").with("outcome", outcome)) }
    }

    pub fn save(&self) -> Reply {
        let (generation, drive) = self.begin_writing(|| true)?;
        let answer = self.store(&drive);
        self.refresh(generation, |s| s.writing = false);
        answer
    }

    fn store(&self, drive: &Drive) -> Reply {
        // The wide time limit serves this host only; storage gets back what the device had.
        // It is put back whatever is remembered of the device's memory: an answer may have been lost.
        let own = self.lock().own_lease;
        if let Some(own) = own {
            self.set_lease(drive, own)?;
            self.lock().own_lease = None;
        }
        let body = drive.change(&Order::Save)?;
        if body.first() != Some(&APPLIED) { return Err(Refusal::from("device").with("result", result_of(&body))); }
        let sequence = crate::messages::order_number(&body)?;
        let values = read_all(drive)?;
        let mut s = self.lock();
        s.values = values;
        keep_stored(&mut s);
        s.learned = false;
        self.event(&mut s, "saved", json!({ "sequence": sequence }));
        Ok([("sequence".into(), sequence.into())].into_iter().collect())
    }

    /// Sets the device's time limit between two commands.
    pub(super) fn set_lease(&self, drive: &Drive, us: f64) -> Result<(), Refusal> {
        let p = TABLES[0].parameter(LEASE).ok_or("bad-value")?;
        // Until the device has confirmed it, nobody knows which one is in force.
        self.lock().values.insert(LEASE, None);
        let result = tune(drive, p, p.kind.of(us).ok_or("bad-value")?)?;
        if result != "APPLIED" { return Err(Refusal::from("device").with("result", result)); }
        self.lock().values.insert(LEASE, Some(us));
        Ok(())
    }
}

pub(super) const LEASE: &str = "command-lease-us";

fn keep_stored(s: &mut State) {
    s.stored = Some(TABLES[0].parameters.iter().filter(|p| p.saved).map(|p| (p.name, s.values.get(p.name).copied().flatten())).collect());
}

/// The device's word for how the write ended. It takes a new value over between two of its control
/// steps, and answers BUSY as long as it is measuring its current zero.
pub(super) fn tune(drive: &Drive, p: &Parameter, value: Value) -> Result<String, DriveError> {
    let end = Instant::now() + Duration::from_secs(3);
    let sent = loop {
        let body = drive.change(&Order::Write(p.id, value))?;
        if result_of(&body) != "BUSY" || Instant::now() > end { break body; }
        thread::sleep(Duration::from_millis(20));
    };
    if sent.first() != Some(&ACCEPTED) { return Ok(result_of(&sent)); }
    let Some(receipt) = TABLES[0].parameter("tuning-result") else { return Ok("UNKNOWN".into()) };
    for _ in 0..200 {
        let body = drive.ask(&Question::Parameter(receipt.id))?;
        if body.first() == Some(&OK) && let Ok(raw) = one_value(&body) {
            match u32::from_le_bytes(raw) { 0 | 1 => {} 2 => return Ok("APPLIED".into()), 3 => return Ok("REJECTED".into()), 4 => return Ok("CANCELLED".into()), _ => break }
        }
        thread::sleep(Duration::from_millis(2));
    }
    Ok("UNKNOWN".into())
}

pub(super) fn read_all(drive: &Drive) -> Result<Values, Refusal> {
    let mut values = Values::new();
    for part in TABLES[0].parameters.chunks(32) {
        let body = drive.ask(&Question::Parameters(part.iter().map(|p| p.id).collect()))?;
        if body.first() == Some(&OK) {
            for (p, raw) in part.iter().zip(many_values(&body, part.len())?) { values.insert(p.name, p.kind.value(raw).number()); }
            continue;
        }
        for p in part {
            let body = drive.ask(&Question::Parameter(p.id))?;
            let raw = if body.first() == Some(&OK) { Some(one_value(&body)?) } else { None };
            values.insert(p.name, raw.and_then(|raw| p.kind.value(raw).number()));
        }
    }
    Ok(values)
}

/// The corrections the device has stored; null for one it does not have.
pub(super) fn read_tables(drive: &Drive) -> Result<Map<String, Json>, Refusal> {
    let whole = |ask: fn(u16) -> Question, read: fn(&[u8]) -> Result<Part, crate::messages::Short>| -> Result<Json, Refusal> {
        let mut values: Vec<f64> = Vec::new();
        loop {
            let body = drive.ask(&ask(values.len() as u16))?;
            if body.first() != Some(&OK) { return Ok(Json::Null); }
            let part = read(&body)?;
            if !(part.unit > 0.0) || part.values.is_empty() { return Ok(Json::Null); }
            values.extend(part.values.iter().map(|v| v * part.unit));
            if values.len() >= part.total { return Ok(json!(values)); }
        }
    };
    Ok([
        ("cogging".to_string(), whole(Question::CoggingTable, Part::cogging)?),
        ("encoder".to_string(), whole(Question::EncoderTable, Part::encoder)?),
        ("encoderFine".to_string(), whole(Question::EncoderFineTable, Part::encoder)?),
    ].into_iter().collect())
}
