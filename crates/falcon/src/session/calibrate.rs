//! Calibration: the firmware measures, this asks for it and reports.

use std::time::Duration;

use serde_json::{Value, json};

use super::connect::{read_all, read_tables};
use super::record::Row;
use super::{Calibrating, Permit, Phase, Refusal, Reply, Session, done, now_ms, stamp};
use crate::drive::{Drive, DriveError, result_of};
use crate::messages::{ACCEPTED, Calibration, Order, Question};
use crate::rules::stage;

/// One calibration step to do.
pub struct Stage {
    /// rotor, electrical, inertia, encoder, cogging or encoder-fine.
    pub name: String,
    pub owner: Option<String>,
}

impl Session {
    pub fn calibrate(&self, permit: Permit, wanted: Stage) -> Reply {
        let (mask, drive, ticket) = {
            let mut s = self.lock();
            if let Some(why) = s.barred().or(s.busy(false)) { return Err(why); }
            let mask = stage(&wanted.name, &s.values)?;
            let (Some(drive), Some(ticket)) = (s.drive.clone(), permit.ticket.filter(|_| permit.generation == s.generation)) else { return Err("stopped".into()) };
            if !drive.allows(ticket) { return Err("stopped".into()); }
            // From here on it counts as moving: STOP, and closing the page, must reach it while it waits.
            s.calibration = Some(Calibrating {
                stage: wanted.name.clone(), owner: wanted.owner, running: true, over: false, state: "WAITING".into(), failure: "NONE".into(), failed_at: None,
                started_at: now_ms(), t: 0.0, passed: Vec::new(),
            });
            self.changed(&s);
            (mask, drive, ticket)
        };
        let answer = self.settled(permit.generation).and_then(|()| ask(&drive, ticket, mask));
        // It may be calibrating, and no time limit of the device ends that.
        if answer.as_ref().is_err_and(|why| why.reason == "no-reply") {
            let _ = self.stop("no-reply");
            return answer.and_then(|()| done());
        }
        let mut s = self.lock();
        let t = s.samples.back().map_or(0.0, |r| r.t);
        // A stop that came while the request was on its way has gone after it, and taken this back.
        let Some(c) = s.calibration.as_mut().filter(|c| c.running && c.state == "WAITING" && drive.allows(ticket)) else { return Err("stopped".into()) };
        if let Err(why) = answer {
            s.calibration = None;
            self.changed(&s);
            return Err(why);
        }
        c.state = "IDLE".into();
        c.started_at = now_ms();
        c.t = t;
        self.event(&mut s, "calibrating", json!({ "stage": wanted.name }));
        self.changed(&s);
        done()
    }

    /// The firmware refuses to calibrate a turning shaft; wait for it to come to rest.
    fn settled(&self, generation: u64) -> Result<(), Refusal> {
        let rests = self.wait_for(Duration::from_secs(20), |s| {
            if s.generation != generation || s.phase != Phase::Open || s.calibration.is_none() { return Some(Err("stopped".into())); }
            let last = s.samples.back().map_or(0.0, |r| r.t);
            let (mut n, mut low, mut high) = (0, f64::INFINITY, f64::NEG_INFINITY);
            for angle in s.samples.iter().rev().take_while(|r| r.t > last - 0.5).filter_map(|r| r.rotor) {
                n += 1;
                low = low.min(angle);
                high = high.max(angle);
            }
            (n > 20 && high - low < 0.02).then_some(Ok(()))
        });
        rests.unwrap_or_else(|| Err("not-still".into()))
    }

    pub(super) fn watch_calibration(&self, generation: u64, drive: &Drive, now: Calibration) {
        let (good, view) = (now.state == "DONE", as_view(&now));
        let (stage, began, t) = {
            let mut s = self.lock();
            if s.generation != generation { return; }
            let Some(c) = s.calibration.as_mut().filter(|c| c.running && !c.over && c.state != "WAITING") else { return };
            // The first reading can still show the previous run's outcome.
            if now.over() && c.passed.is_empty() && now_ms().saturating_sub(c.started_at) < 400 { return; }
            if c.state != now.state {
                c.state = now.state.clone();
                c.failure = now.failure.clone();
                c.failed_at = Some(now.failed_at.clone());
                if !now.over() { c.passed.push(now.state.clone()); }
                if !now.over() { self.changed(&s); }
            }
            if !now.over() { return; }
            let (stage, began, t) = { let c = s.calibration.as_mut().expect("it was there"); c.over = true; (c.stage.clone(), c.started_at, c.t) };
            // The device does not mark what a calibration adopted as unsaved, so the host keeps count.
            if good { s.learned = true; }
            self.event(&mut s, if good { "calibrated" } else { "calibration-failed" }, json!({ "stage": stage, "failure": now.failure }));
            // A stop may be waiting for just this.
            self.0.moved.notify_all();
            (stage, began, t)
        };
        // The motor is off, but nothing else begins yet: whoever hears that it is over gets the result
        // and what it changed in the same moment.
        let read = read_all(drive).and_then(|values| Ok((values, read_tables(drive)?)));
        let mut s = self.lock();
        if s.generation != generation { return; }
        if let Some(c) = s.calibration.as_mut() { c.running = false; }
        s.results.insert(stage.clone(), json!({ "at": now_ms(), "ok": good, "view": view }));
        let Ok((values, tables)) = read else { return self.changed(&s) };
        s.values = values;
        s.tables = tables;
        let rows: Vec<Value> = s.samples.iter().filter(|r| r.t >= t).map(Row::json).collect();
        self.keep(&s, json!({
            "id": format!("{}-cal", stamp(began)), "kind": "calibration", "loop": stage, "at": began, "ending": if good { "finished" } else { "failed" }, "rows": rows, "calibration": view,
        }));
        self.changed(&s);
    }
}

fn ask(drive: &Drive, ticket: crate::drive::Ticket, mask: u8) -> Result<(), Refusal> {
    match drive.order(ticket, &Order::Calibrate(mask)) {
        Ok(body) if body.first() == Some(&ACCEPTED) => Ok(()),
        Ok(body) => {
            let result = result_of(&body);
            Err(Refusal::from(if result == "BUSY" { "busy" } else { "device" }).with("result", result))
        }
        // It is not asked for again; whether it was taken is seen by what the device does.
        Err(DriveError::NoReply) => {
            let Some(now) = drive.ask_once(&Question::Calibration).ok().and_then(|body| Calibration::read(&body).ok()) else { return Err("no-reply".into()) };
            if now.over() || now.state == "IDLE" { Err("no-reply".into()) } else { Ok(()) }
        }
        Err(e) => Err(e.into()),
    }
}

fn as_view(c: &Calibration) -> Value {
    let [rs, ld, lq, flux, kt, kp_d, kp_q, ki] = c.model;
    json!({
        "result": "OK", "state": c.state, "failure": c.failure, "failedAt": c.failed_at, "admission": c.admission, "samples": c.samples, "polePairs": c.pole_pairs,
        "direction": c.direction, "offset": c.offset, "residual": c.residual, "adcZero": c.adc_zero, "adcNoise": c.adc_noise, "rs": rs, "ld": ld, "lq": lq,
        "flux": flux, "kt": kt, "kpD": kp_d, "kpQ": kp_q, "ki": ki, "committed": c.committed, "results": c.results, "source": c.source,
    })
}
