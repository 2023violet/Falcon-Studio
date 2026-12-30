//! Running, stopping and faults.

use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::thread;
use std::time::{Duration, Instant};

use serde_json::json;

use super::connect::LEASE;
use super::{Permit, Phase, Refusal, Reply, Run, RunPhase, Session, State, as_json, done, few_letters, now_ms, stamp};
use crate::board::{LONGEST, SPEED};
use crate::drive::{Answer, Arrival, Drive, DriveError, Ticket, result_of};
use crate::messages::{ACCEPTED, Lifecycle, Mode, Order, Question, order_number};
use crate::rules::{at, neutral, refuse_target};

/// A host that repeats its command over a wire needs longer than the 2.5 ms the device allows by itself.
const LEASE_US: f64 = 100_000.0;
/// A stop is confirmed by what the device reports after it. A motor may need this long to be switched off.
const CONFIRM: Duration = Duration::from_millis(1500);
/// A stop whose effect does not show is sent again this often.
const AGAIN: Duration = Duration::from_millis(250);

/// A run to start.
pub struct Start {
    pub mode: Mode,
    /// In A (d, q), rad/s or rad on the output side; for impedance position, speed, stiffness, damping, torque.
    pub values: Vec<f64>,
    /// For how long, with a board; it never runs longer than [`crate::board::LONGEST`].
    pub seconds: Option<f64>,
    pub owner: Option<String>,
}

pub(super) struct Plan {
    pub kind: &'static str,
    /// How long a board's motor stays on.
    pub time: Duration,
    pub looped: Option<Mode>,
    pub mode: Mode,
    pub size: Option<f64>,
    pub from: Option<f64>,
    pub values: Vec<f64>,
    pub owner: Option<String>,
}

/// A STOP that has been sent, still to be confirmed.
pub struct Halt {
    session: Session,
    generation: u64,
    drive: Option<Arc<Drive>>,
    answer: Option<Receiver<Answer>>,
    why: String,
}

impl Session {
    pub fn start(&self, permit: Permit, start: Start) -> Reply {
        let time = match (start.seconds, self.lock().board.is_some()) {
            (None, _) => LONGEST,
            (Some(seconds), true) if seconds > 0.0 && seconds <= LONGEST.as_secs_f64() => Duration::from_secs_f64(seconds),
            _ => return Err("bad-value".into()),
        };
        let plan = Plan { kind: "run", time, looped: None, mode: start.mode, size: None, from: None, values: start.values, owner: start.owner };
        self.begin(permit, plan).map(|id| [("id".into(), id.into())].into_iter().collect())
    }

    pub(super) fn begin(&self, permit: Permit, plan: Plan) -> Result<String, Refusal> {
        let (id, drive, ticket) = {
            let mut s = self.lock();
            if let Some(why) = s.busy(false) { return Err(why); }
            if let Some(why) = s.blocks(plan.mode).first() { return Err((*why).into()); }
            if let Some(why) = s.refuse(plan.mode, &plan.values) { return Err(why.into()); }
            // Its first command is to stay where it is, and that has to be within reach as well.
            if matches!(plan.mode, Mode::Position | Mode::Impedance) && s.position().is_some_and(|p| p.abs() > at(&s.values, "remote-position-cap")) { return Err("over-position-limit".into()); }
            let (Some(drive), Some(ticket)) = (s.drive.clone(), permit.ticket.filter(|_| permit.generation == s.generation)) else { return Err("stopped".into()) };
            if !drive.allows(ticket) { return Err("stopped".into()); }
            // Not before this one is the only one to start: a refused request must not change the time of another.
            drive.stay_on(plan.time);
            let at = now_ms();
            let id = format!("{}-{}", stamp(at), few_letters());
            s.run = Some(Run {
                id: id.clone(), kind: plan.kind, looped: plan.looped, mode: plan.mode, size: plan.size, from: plan.from, owner: plan.owner, ticket,
                target: plan.values.clone(), phase: RunPhase::Starting, rows: Vec::new(), targets: Vec::new(), at, ending: "stopped".into(), fast: None, edge: None, parameters: None,
            });
            self.changed(&s);
            (id, drive, ticket)
        };
        match self.switch_on(&id, &drive, ticket, plan.mode, &plan.values, plan.kind) {
            Ok(()) => Ok(id),
            Err(why) => Err(self.fail_start(&id, &drive, why)),
        }
    }

    fn switch_on(&self, id: &str, drive: &Drive, ticket: Ticket, mode: Mode, values: &[f64], kind: &str) -> Result<(), Refusal> {
        let (board, lease, now) = { let s = self.lock(); (s.board.is_some(), at(&s.values, LEASE), s.status.as_ref().map(|now| now.mode.clone())) };
        if board { self.bound(drive)?; } else if lease.is_nan() || lease < LEASE_US {
            // Noted before it is asked for: if the answer is lost, the device may have taken it all the same.
            // The device marks its memory as changed. Only the host did that, so nobody is asked to save it.
            if !lease.is_nan() { self.lock().own_lease.get_or_insert(lease); }
            self.set_lease(drive, LEASE_US)?;
            let mut s = self.lock();
            self.event(&mut s, "lease", json!({ "us": LEASE_US }));
        }
        if now.as_deref() != Some(mode.name()) {
            step(drive, ticket, &Order::SetMode(mode), None)?;
        }
        // The device takes its encoder's angle for old for a moment after a change of mode.
        let position = self.wait_for(Duration::from_millis(500), |s| if drive.allows(ticket) { s.position().map(Ok) } else { Some(Err("stopped")) });
        let position = position.ok_or_else(|| Refusal::from("device").with("result", "SENSOR"))??;
        let still = neutral(mode, position, values);
        {
            let mut s = self.lock();
            let parameters = as_json(&s.values);
            if let Some(run) = s.run.as_mut().filter(|r| r.id == id) { run.parameters = Some(parameters); }
        }
        let rehearsed = kind == "rehearsal";
        // One command reaches the device before it is armed, so arming never meets an empty lease.
        let arrival = drive.hold(ticket, &Order::Setpoint(mode, still.clone()));
        match arrival.recv_timeout(Duration::from_secs(1)) {
            Ok(Ok(_)) => {}
            Ok(Err(result)) => return Err(Refusal::from("device").with("result", result)),
            Err(_) => return Err(if drive.allows(ticket) { "no-reply" } else { "stopped" }.into()),
        }
        if !rehearsed {
            step(drive, ticket, &Order::Arm, Some("ready"))?;
            step(drive, ticket, &Order::Start, Some("running"))?;
        }
        let mut s = self.lock();
        let Some(run) = s.run.as_mut().filter(|r| r.id == id && r.phase == RunPhase::Starting) else { return Err("stopped".into()) };
        run.phase = RunPhase::Running;
        run.target = still;
        if kind == "run" { s.aim(id, values.to_vec()); }
        self.event(&mut s, if rehearsed { "rehearsing" } else { "running" }, json!({ "mode": mode.name(), "values": values }));
        self.changed(&s);
        Ok(())
    }

    fn fail_start(&self, id: &str, drive: &Drive, why: Refusal) -> Refusal {
        let stopped = |s: &State| s.running(id).is_none_or(|r| r.phase == RunPhase::Stopping);
        // Stopped on the way: STOP has gone out and closes the run itself.
        { let s = self.lock(); if stopped(&s) { return if s.drive.is_some() { "stopped" } else { "closed" }.into(); } }
        let halt = {
            let mut s = self.lock();
            if stopped(&s) { return "stopped".into(); }
            s.run = None;
            s.off.clear();
            Halt { session: self.clone(), generation: s.generation, drive: s.drive.clone(), answer: Some(drive.halt()), why: "start-refused".into() }
        };
        // It may be on: perhaps only the answer that said so was lost.
        let _ = halt.confirm();
        let mut s = self.lock();
        self.event(&mut s, "start-refused", json!({ "result": why.more.get("result").cloned().unwrap_or(why.reason.clone().into()) }));
        self.changed(&s);
        why
    }

    /// Changes the target of the run in progress. It cannot start one.
    pub fn retarget(&self, values: Vec<f64>) -> Reply {
        let mut s = self.lock();
        let Some((id, mode)) = s.run.as_ref().filter(|r| r.phase == RunPhase::Running && r.kind == "run").map(|r| (r.id.clone(), r.mode)) else { return Err("not-running".into()) };
        if let Some(why) = s.refuse(mode, &values) { return Err(why.into()); }
        s.aim(&id, values);
        self.changed(&s);
        done()
    }

    /// Always allowed, from the moment there is a link. The command stream ends first, so the device's
    /// own time limit runs out even if STOP is lost. STOP is on its way when this returns.
    pub fn halt(&self, why: &str) -> Halt {
        // At once, whoever is busy with the state; again while it is held, for a start that slipped in between.
        // Whatever starts after that gets a permit from after the stop.
        if let Some(drive) = &self.line().0 { let _ = drive.halt(); }
        let mut s = self.lock();
        let drive = s.drive.clone();
        let answer = drive.as_ref().map(|d| d.halt());
        if drive.is_some() {
            s.stopping(why);
            self.changed(&s);
        }
        Halt { session: self.clone(), generation: s.generation, drive, answer, why: why.into() }
    }

    pub fn stop(&self, why: &str) -> Reply {
        self.halt(why).confirm()
    }

    /// Nobody watches the motor any more, and the drive has told it to stop. What the device says to that is not known here.
    pub(super) fn unattended(&self, generation: u64) {
        let mut s = self.lock();
        if s.generation != generation || !s.moving() { return; }
        s.stopping("page-gone");
        self.event(&mut s, "stop", json!({ "why": "page-gone" }));
        self.changed(&s);
        let board = s.board.is_some();
        drop(s);
        if board { self.confirm_later("page-gone"); }
    }

    pub fn clear_fault(&self) -> Reply {
        let drive = {
            let s = self.lock();
            if s.phase != Phase::Open { return Err("closed".into()); }
            if !s.status.as_ref().is_some_and(|now| now.state == "fault") { return Err("no-fault".into()); }
            s.drive.clone().ok_or("closed")?
        };
        let body = drive.change(&Order::ClearFault)?;
        if body.first() != Some(&ACCEPTED) { return Err(Refusal::from("device").with("result", result_of(&body))); }
        self.wait_for(Duration::from_millis(600), |s| s.status.as_ref().is_some_and(|now| now.state == "disabled").then_some(())).ok_or("still-faulty")?;
        let mut s = self.lock();
        s.fault = None;
        self.event(&mut s, "fault-cleared", json!({}));
        self.changed(&s);
        done()
    }
}

impl State {
    fn refuse(&self, mode: Mode, values: &[f64]) -> Option<&'static str> {
        refuse_target(mode, values, &self.values).or_else(|| {
            let slow = values.first().is_some_and(|v| v.abs() <= SPEED);
            (self.board.is_some() && !slow).then_some("over-board-speed")
        })
    }

    /// Where the output is, unless the device's last reading of it is too old.
    pub(super) fn position(&self) -> Option<f64> {
        self.status.as_ref().and_then(|now| now.position).map(f64::from).filter(|p| p.is_finite())
    }

    /// Whether something is under way that no stop has reached yet.
    fn starts_anew(&self) -> bool {
        self.run.as_ref().is_some_and(|r| r.phase != RunPhase::Stopping) || self.calibration.as_ref().is_some_and(|c| c.running && c.state == "WAITING")
    }

    pub(super) fn stopping(&mut self, why: &str) {
        if let Some(run) = self.run.as_mut().filter(|r| r.phase != RunPhase::Stopping) {
            run.phase = RunPhase::Stopping;
            run.ending = why.into();
        }
        // One that only waits for the rotor to rest has not reached the device yet.
        self.calibration.take_if(|c| c.running && c.state == "WAITING");
        self.off.clear();
    }

    /// Gives the run a new target. One that is over takes none: what waited for it may still ask.
    pub(super) fn aim(&mut self, id: &str, values: Vec<f64>) -> Option<Receiver<Result<Arrival, String>>> {
        let t = self.samples.back().map_or(0.0, |r| r.t);
        let run = self.run.as_mut().filter(|r| r.id == id && r.phase == RunPhase::Running)?;
        run.target = values.clone();
        run.targets.push(std::iter::once(t).chain(values.iter().copied()).collect());
        Some(self.drive.as_ref()?.hold(run.ticket, &Order::Setpoint(run.mode, values)))
    }
}

impl Halt {
    /// Confirmed only by what the device reports after answering: one reading can fall between two
    /// things it does on its way down, so three in a row must agree. Until they do, STOP is repeated.
    pub fn confirm(self) -> Reply {
        let (Some(drive), Some(mut answer)) = (self.drive, self.answer) else { return Err("closed".into()) };
        let mut answered: Option<Instant> = None;
        let end = Instant::now() + 2 * CONFIRM;
        while Instant::now() < end && answered.is_none_or(|at| at.elapsed() < CONFIRM) {
            match answer.recv().unwrap_or(Err(DriveError::Closed)) {
                Ok(body) => {
                    if answered.is_none() {
                        let mut s = self.session.lock();
                        self.session.event(&mut s, "stop", json!({ "why": self.why, "result": result_of(&body) }));
                    }
                    let since = *answered.get_or_insert_with(Instant::now);
                    let off = self.session.wait_for(AGAIN, |s| {
                        if s.generation != self.generation || s.drive.is_none() { return Some(false); }
                        (s.off.len() == 3 && s.off[0] > since && !s.measuring()).then_some(true)
                    });
                    match off {
                        Some(true) => return Ok([("confirmed".into(), true.into())].into_iter().collect()),
                        Some(false) => break,
                        None => {}
                    }
                }
                Err(DriveError::Closed) => break,
                Err(_) => {}
            }
            let mut s = self.session.lock();
            answer = drive.halt();
            // Something that started meanwhile is stopped by this as well.
            if s.generation == self.generation && s.starts_anew() {
                s.stopping(&self.why);
                self.session.changed(&s);
            }
        }
        let mut s = self.session.lock();
        if s.generation == self.generation && s.drive.is_some() {
            s.unstopped = true;
            self.session.event(&mut s, "stop-unconfirmed", json!({}));
            self.session.changed(&s);
        }
        Err("stop-unconfirmed".into())
    }
}

/// Asks for one step on the way to running and waits until the device has taken it. A step whose answer
/// is lost is not asked for again: what the device says about itself then tells whether it was taken.
fn step(drive: &Drive, ticket: Ticket, order: &Order, wanted: Option<&str>) -> Result<(), Refusal> {
    let refused = |result: &str| Refusal::from(if result == "NOT_CALIBRATED" { "no-commutation" } else { "device" }).with("result", result);
    for _ in 0..60 {
        let number = match drive.order(ticket, order) {
            Ok(body) if result_of(&body) == "BUSY" => { thread::sleep(Duration::from_millis(20)); continue; }
            Ok(body) if body.first() == Some(&ACCEPTED) => Some(order_number(&body)?),
            Ok(body) => return Err(refused(&result_of(&body))),
            Err(DriveError::NoReply) => None,
            Err(e) => return Err(e.into()),
        };
        for _ in 0..100 {
            let body = drive.ask(&Question::Lifecycle)?;
            if !drive.allows(ticket) { return Err("stopped".into()); }
            let now = Lifecycle::read(&body)?;
            if number == Some(now.order) {
                match now.receipt {
                    Lifecycle::APPLIED if wanted.is_none_or(|w| w == now.state) => return Ok(()),
                    Lifecycle::APPLIED => return Err(refused(&now.state)),
                    Lifecycle::REJECTED => { break; }
                    0 | 1 => {}
                    _ => return Err(refused("CANCELLED")),
                }
            } else if number.is_none() && wanted == Some(now.state.as_str()) && now.receipt == Lifecycle::APPLIED {
                return Ok(());
            }
            thread::sleep(Duration::from_millis(1));
        }
        if number.is_none() { return Err("no-reply".into()); }
        // Right after a stop the device refuses until it has sensed anew.
        thread::sleep(Duration::from_millis(4));
    }
    Err(refused("REJECTED"))
}
