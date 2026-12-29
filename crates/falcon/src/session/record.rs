//! What is measured, what is said on the line, and what is kept of it.

use std::time::Instant;

use serde_json::{Map, Value, json};

use super::{News, Pair, Run, RunPhase, Session, State, as_json, now_ms};
use crate::drive::Way;
use crate::messages::{Mode, Telemetry, result_name};

/// What a row holds, in this order. Units: s, rad/s, rad, A.
pub const COLUMNS: [&str; 10] = ["t", "velocity", "position", "iq", "iqTarget", "id", "idTarget", "command", "rotor", "mode"];

const WINDOW_S: f64 = 120.0;
const RUN_SAMPLES_MAX: usize = 200_000;
const FRAMES_MAX: usize = 120;
/// Routine polling would bury everything else in the journal; it is kept only among the last frames.
const POLLS: [&str; 6] = ["TELEMETRY_READ", "SETPOINT", "CALIBRATE_READ", "LIFECYCLE_READ", "FAST_RECORD_READ", "PARAM_READ_BATCH"];

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Row {
    /// Device time since it was switched on, in s.
    pub t: f64,
    pub velocity: Option<f64>,
    pub position: Option<f64>,
    pub iq: Option<f64>,
    pub iq_target: Option<f64>,
    pub id: Option<f64>,
    pub id_target: Option<f64>,
    pub command: Option<f64>,
    pub rotor: Option<f64>,
    /// The mode `command` belongs to.
    pub mode: Option<Mode>,
}

impl Row {
    pub fn json(&self) -> Value {
        json!([self.t, self.velocity, self.position, self.iq, self.iq_target, self.id, self.id_target, self.command, self.rotor, self.mode.map(Mode::name)])
    }
}

impl Session {
    pub(super) fn ingest(&self, generation: u64, now: Telemetry, asked: Instant, came: Instant) {
        let mut s = self.lock();
        if s.generation != generation || s.drive.is_none() { return; }
        self.sample(&mut s, &now, came);
        if now.output_off && (now.state == "disabled" || now.state == "fault") {
            if s.off.len() == 3 { s.off.remove(0); }
            s.off.push(asked);
            if s.off.len() == 3 { s.unstopped = false; }
        } else {
            s.off.clear();
        }
        let before = s.status.replace(now);
        let now = s.status.as_ref().expect("it was just put there");
        let new = before.is_some_and(|b| b.state != now.state || b.faults != now.faults);
        let tripped = new && now.state == "fault";
        let ended = !tripped && now.state == "disabled" && now.output_off && s.run.as_ref().is_some_and(|r| r.phase == RunPhase::Stopping);
        if tripped { self.tripped(&mut s); }
        if ended {
            let why = s.run.as_ref().map(|r| r.ending.clone()).unwrap_or_default();
            self.end_run(&mut s, &why);
        }
        if new || ended { self.changed(&s); }
        self.0.moved.notify_all();
    }

    fn sample(&self, s: &mut State, now: &Telemetry, came: Instant) {
        let Some(us) = now.sample_us else { return };
        if s.last_us == Some(us) { return; }
        // The device clock counts microseconds in 32 bits; unfold it within this connection.
        if s.last_us.is_some_and(|last| us < last && last - us > 1 << 31) { s.turns += 1; }
        s.last_us = Some(us);
        let t = (f64::from(us) + f64::from(s.turns) * 4_294_967_296.0) / 1e6;
        s.pair = Some(Pair { device: t, host: came });
        if s.samples.back().is_some_and(|last| t <= last.t) { return; }
        let live = s.run.as_ref().filter(|r| r.phase == RunPhase::Running && r.mode != Mode::Impedance);
        let command = live.map(|r| r.target[usize::from(r.mode == Mode::Current)]);
        let mode = live.map(|r| r.mode);
        let wide = |v: Option<f32>| v.map(f64::from).filter(|v| v.is_finite());
        let row = Row {
            t, velocity: wide(now.velocity), position: wide(now.position), iq: wide(now.iq), iq_target: wide(now.iq_target),
            id: wide(now.id), id_target: wide(now.id_target), command, rotor: wide(now.rotor), mode,
        };
        s.samples.push_back(row);
        while s.samples.front().is_some_and(|first| first.t < t - WINDOW_S) { s.samples.pop_front(); }
        if let Some(run) = s.run.as_mut().filter(|r| r.rows.len() < RUN_SAMPLES_MAX) { run.rows.push(row); }
        (self.0.tell)(News::Sample { generation: s.generation, row });
    }

    pub(super) fn seen(&self, generation: u64, way: Way, name: &'static str, sequence: u32, payload: &[u8]) {
        let mut s = self.lock();
        if s.generation != generation { return; }
        let hex: String = payload.iter().map(|b| format!("{b:02x}")).collect();
        let result = (way == Way::In).then(|| payload.first().map_or("BAD_RESPONSE".into(), |code| result_name(*code)));
        let word = match way { Way::Out => "out", Way::In => "in", Way::None => "none" };
        let frame = json!({ "at": now_ms(), "way": word, "name": name, "sequence": sequence, "result": result, "hex": hex });
        s.frames.push_back(frame.clone());
        if s.frames.len() > FRAMES_MAX { s.frames.pop_front(); }
        (self.0.tell)(News::Frame(frame));
        if POLLS.contains(&name) { return; }
        let mut more = Map::new();
        if way != Way::None {
            more.insert("result".into(), json!(result));
            more.insert("hex".into(), hex.into());
        }
        self.write_down(&mut s, if way == Way::None { "lost" } else { word }, name, more);
    }

    pub(super) fn end_run(&self, s: &mut State, why: &str) {
        let Some(run) = s.run.take() else { return };
        self.event(s, "ended", json!({ "why": why, "id": run.id }));
        if run.rows.len() > 1 { self.keep_run(s, run, why, None); }
    }

    pub(super) fn keep_run(&self, s: &State, run: Run, ending: &str, fault: Option<Value>) {
        let pace = s.drive.as_ref().map(|d| d.pace());
        self.keep(s, json!({
            "pace": pace.map(|p| json!({ "commands": p.commands, "longestMs": p.longest.as_secs_f64() * 1e3 })),
            "id": run.id, "kind": run.kind, "loop": run.looped.map(Mode::name), "mode": run.mode.name(), "size": run.size, "from": run.from, "at": run.at, "ending": ending,
            "parameters": run.parameters.unwrap_or_else(|| as_json(&s.values)), "targets": run.targets, "truncated": run.rows.len() >= RUN_SAMPLES_MAX,
            "rows": run.rows.iter().map(Row::json).collect::<Vec<_>>(), "fast": run.fast, "edge": run.edge, "fault": fault,
        }));
    }

    /// Adds what every record has. What is not given is null.
    pub(super) fn keep(&self, s: &State, own: Value) {
        let mut record = json!({
            "schema": "falcon.record/1", "loop": null, "mode": null, "size": null, "from": null, "source": s.source.as_ref().map(|s| &s.about), "device": s.device,
            "parameters": null, "targets": [], "truncated": false, "columns": COLUMNS, "fast": null, "edge": null, "fault": null, "calibration": null, "tables": s.tables,
        });
        let (Value::Object(all), Value::Object(own)) = (&mut record, own) else { unreachable!("both are objects") };
        all.extend(own);
        if all["parameters"].is_null() { all.insert("parameters".into(), as_json(&s.values)); }
        (self.0.tell)(News::Record(record));
    }

    /// The device has switched itself off. What led to it is kept, with what it says about it.
    fn tripped(&self, s: &mut State) {
        let faults = s.status.as_ref().map(|now| now.faults.clone()).unwrap_or_default();
        self.event(s, "fault", json!({ "faults": faults }));
        let run = s.run.as_ref();
        let mut fault = Map::new();
        fault.insert("at".into(), now_ms().into());
        fault.insert("t".into(), json!(s.samples.back().map(|r| r.t)));
        fault.insert("faults".into(), json!(faults));
        fault.insert("snapshot".into(), Value::Null);
        fault.insert("run".into(), json!(run.map(|r| &r.id)));
        fault.insert("target".into(), json!(run.map(|r| json!({ "mode": r.mode.name(), "values": r.target }))));
        s.fault = Some(fault.clone());
        let (session, generation, drive) = (self.clone(), s.generation, s.drive.clone());
        let frames: Vec<Value> = s.frames.iter().rev().take(60).rev().cloned().collect();
        let id = run.map(|r| r.id.clone());
        // Held by itself: a person may clear the fault while its record is still being completed.
        std::thread::spawn(move || session.keep_fault(generation, drive, id, fault, frames));
    }

    fn keep_fault(&self, generation: u64, drive: Option<std::sync::Arc<crate::drive::Drive>>, run: Option<String>, mut fault: Map<String, Value>, frames: Vec<Value>) {
        use crate::messages::{FaultSnapshot, OK, Question};
        // The link may be gone; the fault is still known.
        if let Some(Ok(body)) = drive.map(|d| d.ask(&Question::FaultSnapshot))
            && body.first() == Some(&OK)
            && let Ok(Some(f)) = FaultSnapshot::read(&body)
        {
            fault.insert("snapshot".into(), json!({
                "valid": true, "mode": f.mode, "faults": f.faults, "atUs": f.at_us, "speed": f.velocity, "speedRef": f.velocity_target,
                "id": f.id, "iq": f.iq, "iqRef": f.iq_target, "phasePeak": f.phase_peak, "bus": f.bus_voltage,
            }));
        }
        // How it ran out belongs to it.
        std::thread::sleep(std::time::Duration::from_millis(400));
        let mut s = self.lock();
        if s.generation != generation { return; }
        let id = run.clone().unwrap_or_else(|| format!("F{}", now_ms()));
        fault.insert("record".into(), id.clone().into());
        if let Some(now) = s.fault.as_mut().filter(|now| now.get("at") == fault.get("at")) { *now = fault.clone(); }
        fault.insert("frames".into(), frames.into());
        fault.insert("journal".into(), s.journal.iter().rev().take(40).rev().cloned().collect());
        let mode = s.status.as_ref().map(|now| now.mode.clone());
        let mine = run.and_then(|id| s.run.take_if(|r| r.id == id));
        // Nothing ended when nothing was running; what is new is the record.
        self.event(&mut s, if mine.is_some() { "ended" } else { "kept" }, json!({ "why": "fault", "id": id }));
        match mine {
            Some(run) => self.keep_run(&s, run, "fault", Some(fault.into())),
            None => {
                let from = fault["t"].as_f64().unwrap_or(0.0) - 5.0;
                let rows: Vec<Value> = s.samples.iter().filter(|r| r.t >= from).map(Row::json).collect();
                self.keep(&s, json!({ "id": id, "kind": "fault", "mode": mode, "at": now_ms(), "ending": "fault", "rows": rows, "fault": fault }));
            }
        }
        self.changed(&s);
    }
}

