//! Trials: one fixed motion, recorded finely enough to judge a loop.

use std::sync::mpsc::Receiver;
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::connect::granted;
use super::motion::Plan;
use super::{Permit, Refusal, Reply, RunPhase, Session};
use crate::drive::{Arrival, Drive, Ticket, result_of};
use crate::messages::{ACCEPTED, Mode, Order, Question, Recorded};
use crate::rules::{edge_step, even_step, record_step, refuse_trial, trial, trial_target};

/// The time between two steps of the device's current loop, in s.
const STEP: f64 = 1e-4;

pub struct Trial {
    pub mode: Mode,
    /// The step, in A, rad/s or rad.
    pub value: f64,
    /// The speed to step from.
    pub from: f64,
    /// How many seconds to record around the step; without it as long as the loop should need.
    pub length: Option<f64>,
    pub owner: Option<String>,
}

/// A run under way, and what is needed to go on with it.
struct Try<'a> {
    session: &'a Session,
    drive: &'a Drive,
    ticket: Ticket,
    id: &'a str,
}

impl Session {
    pub fn trial(&self, permit: Permit, t: Trial) -> Reply {
        let spec = trial(t.mode).ok_or("bad-value")?;
        if t.length.is_some_and(|l| !(0.2..=1.5).contains(&l)) { return Err("bad-value".into()); }
        let values = {
            let s = self.lock();
            if let Some(why) = s.barred().or(s.busy(false)) { return Err(why); }
            if let Some(why) = refuse_trial(t.mode, t.value, t.from, &s.values) { return Err(why.into()); }
            trial_target(t.mode, t.value, s.position().unwrap_or(0.0))
        };
        let from = (t.mode == Mode::Velocity).then_some(t.from);
        let id = self.begin(permit, Plan { kind: "trial", time: crate::board::LONGEST, looped: Some(t.mode), mode: t.mode, size: Some(t.value), from, values, owner: t.owner.clone() })?;
        let (drive, ticket) = {
            let s = self.lock();
            let (Some(drive), Some(run)) = (s.drive.clone(), s.running(&id)) else { return Err("trial-stopped".into()) };
            (drive, run.ticket)
        };
        let run = Try { session: self, drive: &drive, ticket, id: &id };
        if let Err(why) = run.carry_out(&t, spec.settle, spec.seconds) {
            if self.lock().running(&id).is_some_and(|r| r.phase == RunPhase::Running) { let _ = self.stop("trial-failed"); }
            return Err(why);
        }
        self.stop("finished")?;
        self.wait_for(Duration::from_millis(500), |s| s.running(&id).is_none().then_some(()));
        Ok([("id".into(), id.into())].into_iter().collect())
    }
}

impl Try<'_> {
    fn carry_out(&self, t: &Trial, settle: f64, seconds: f64) -> Result<(), Refusal> {
        let moving_already = t.mode == Mode::Velocity && t.from != 0.0;
        if moving_already { self.aim(vec![t.from])?; }
        self.hold_for(settle + if moving_already { 0.6 } else { 0.0 })?;
        let origin = self.session.wait_for(Duration::from_millis(500), |s| s.position()).ok_or_else(|| Refusal::from("device").with("result", "SENSOR"))?;
        let edge = {
            let s = self.session.lock();
            let from = if t.mode == Mode::Velocity { t.from } else { 0.0 };
            t.length.map_or_else(|| edge_step(t.mode, t.value - from, &s.values), record_step)
        };
        let target = trial_target(t.mode, t.value, origin);
        if t.mode == Mode::Current {
            let fast = self.record(1, Some(target))?;
            return self.keep(|r| r.fast = Some(fast));
        }
        let edge = self.record(edge, Some(target))?;
        self.keep(|r| r.edge = Some(edge))?;
        let Some(even) = even_step(t.value).filter(|_| t.mode == Mode::Velocity) else { return Ok(()) };
        // Then an even turn: how round it runs once the step is over.
        let since = {
            let s = self.session.lock();
            let step = s.running(self.id).and_then(|r| r.targets.last()).map(|t| t[0]);
            s.samples.back().zip(step).map_or(0.0, |(last, step)| last.t - step)
        };
        if since < seconds { self.hold_for(seconds - since)?; }
        let fast = self.record(even, None)?;
        self.keep(|r| r.fast = Some(fast))
    }

    fn keep(&self, put: impl FnOnce(&mut super::Run)) -> Result<(), Refusal> {
        let mut s = self.session.lock();
        put(s.run.as_mut().filter(|r| r.id == self.id).ok_or("trial-stopped")?);
        Ok(())
    }

    fn aim(&self, values: Vec<f64>) -> Result<Receiver<Result<Arrival, String>>, Refusal> {
        self.session.lock().aim(self.id, values).ok_or_else(|| "trial-stopped".into())
    }

    /// Lets the motion go on for so many seconds, unless somebody ends it.
    fn hold_for(&self, seconds: f64) -> Result<(), Refusal> {
        let over = self.session.wait_for(Duration::from_secs_f64(seconds), |s| (!s.running(self.id).is_some_and(|r| r.phase == RunPhase::Running)).then_some(()));
        if over.is_some() { Err("trial-stopped".into()) } else { Ok(()) }
    }

    /// 1024 samples of the current loop and the raw encoder, taken by the firmware itself, with a step in them.
    fn record(&self, decimation: u8, step: Option<Vec<f64>>) -> Result<Value, Refusal> {
        let before = self.session.lock().pair;
        let asked = Instant::now();
        let body = self.drive.order(self.ticket, &Order::Record(decimation))?;
        if body.first() != Some(&ACCEPTED) { return Err(result_of(&body).as_str().into()); }
        let began = Instant::now();
        let every = f64::from(decimation) * STEP;
        // A stretch before the step shows the noise the step has to stand out from.
        thread::sleep(Duration::from_secs_f64(if step.is_some() { (16.0 * every).max(0.02) } else { 0.005 }));
        let mut came = None;
        if let Some(target) = step {
            let arrival = self.aim(target)?.recv_timeout(Duration::from_secs(1)).map_err(|_| "trial-stopped")?.map_err(|result| Refusal::from("device").with("result", result))?;
            let after = self.session.wait_for(Duration::from_millis(200), |s| s.pair.filter(|p| p.host > arrival.reached));
            // The record began between `asked` and `began`, the step between `sent` and `reached`: that bounds when
            // it came. What the device's clock ran ahead or behind meanwhile widens those bounds.
            let ahead = before.zip(after).map_or(0.0, |(a, b)| (b.device - a.device) - (b.host - a.host).as_secs_f64());
            came = Some(((arrival.sent - began).as_secs_f64() + ahead.min(0.0), (arrival.reached - asked).as_secs_f64() + ahead.max(0.0)));
        }
        let deadline = Instant::now() + Duration::from_secs_f64(1024.0 * every + 2.0);
        let mut rows = loop {
            self.hold_for(0.03)?;
            let first = Recorded::read(&granted(self.drive.ask(&Question::FastRecord(0)))?)?;
            if first.complete { break first; }
            if Instant::now() > deadline { return Err("record-timeout".into()); }
        };
        while rows.rows.len() < rows.kept {
            let next = Recorded::read(&granted(self.drive.ask(&Question::FastRecord(rows.rows.len() as u16)))?)?;
            if next.rows.is_empty() { return Err("record-incomplete".into()); }
            rows.rows.extend(next.rows);
        }
        let rows = rows.rows;
        Ok(json!({
            "periodS": every, "earliest": came.map(|c| c.0), "at": came.map(|c| c.1), "id": rows.iter().map(|r| r.0).collect::<Vec<_>>(),
            "iq": rows.iter().map(|r| r.1).collect::<Vec<_>>(), "codes": rows.iter().map(|r| r.2).collect::<Vec<_>>(),
        }))
    }
}
