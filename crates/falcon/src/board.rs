//! What may be done with a real board, and when its motor is stopped without being asked. All of it
//! is fixed here: neither the page nor an agent nor the command line can widen it.
//!
//! The firmware has its own limits and stays the last word. It does not notice a motor that runs away
//! because its stored zero is wrong, though; [`Guard`] does.

use std::collections::VecDeque;
use std::time::{Duration, Instant};

use crate::generated::TABLES;
use crate::messages::{Mode, Order, Telemetry};
use crate::parameters::{Parameter, Value};

/// The fastest speed that may be asked for, in rad/s.
pub const SPEED: f64 = 5.0;
/// The longest a motor may be switched on.
pub const LONGEST: Duration = Duration::from_secs(10);

/// Written to the device's memory before every run and never saved; a restart drops them. These are
/// the figures, and the order, that Board1 was run with before (scripts/board/closed_loop.py of the
/// firmware): the inner limit goes down before the outer one.
const LIMITS: [(&str, f64); 8] = [
    ("iq-limit", 0.6), ("current-limit", 1.0), ("trip-overcurrent", 1.5), ("rated-current", 0.5), ("peak-current", 1.0),
    ("velocity-limit", 10.0), ("trip-overspeed", 20.0), ("command-lease-us", 100_000.0),
];
/// Follows `iq-limit` down by itself.
const FOLLOWS: (&str, f64) = ("remote-current-cap", 0.6);

/// What the firmware's records say Board1 has stored since 2026-12-26 (firmware 30a0f5f).
pub(crate) const BOARD1: [(&str, f64); 7] = [
    ("pole-pairs", 7.0), ("commutation-valid", 1.0), ("gear-ratio", 1.0), ("velocity-kp", 0.012766915), ("velocity-ki", 1.5040668),
    ("store-loaded-sequence", 23.0), ("uart-baud", 115_200.0),
];

/// In A and rad/s. A single reading of the speed is off by up to 2.6 rad/s on Board1, so a lower
/// bound would stop a motor that runs well.
const CURRENT: f64 = 0.9;
const RUNAWAY: f64 = 17.0;
/// The angle is known a hundred times better than the speed, so a mean speed from two angles this far
/// apart can be held to much less. Simulated motors that run well stay below 5.4 rad/s, turning round
/// and with six times the noise as well; with a zero that is wrong by 80 degrees they reach 8.5
/// (tests/board_mode.rs), which neither the firmware nor [`RUNAWAY`] notices.
const MEAN: (f64, u32) = (1.5 * SPEED, 100_000);
/// A current above this for so long while the rotor moves less than so many rad. Judged by angle, for
/// the speed is too noisy for it.
const STUCK: (f64, Duration, f64) = (0.5, Duration::from_millis(500), 0.1);
/// Without readings nothing here can tell that something is wrong.
const BLIND: Duration = Duration::from_millis(300);

pub(crate) fn limits() -> impl Iterator<Item = (&'static Parameter, Value)> {
    LIMITS.iter().map(|(name, limit)| {
        let p = TABLES[0].parameter(name).expect("every limit is in the table");
        (p, p.kind.of(*limit).expect("every limit is a number of its kind"))
    })
}

/// What a value may be instead of the stored one, because an earlier run has set it.
pub(crate) fn limit_of(name: &str) -> Option<f64> {
    LIMITS.iter().chain([&FOLLOWS]).find(|(n, _)| *n == name).map(|(_, limit)| *limit)
}

/// Whether two numbers are the same, though one of them went through 32 bits.
pub(crate) fn same(a: f64, b: f64) -> bool {
    (a - b).abs() <= a.abs().max(b.abs()) * 1e-6
}

pub(crate) fn permits(order: &Order) -> bool {
    match order {
        Order::Stop | Order::Arm | Order::Start | Order::ClearFault | Order::SetMode(Mode::Velocity) => true,
        Order::Setpoint(Mode::Velocity, values) => matches!(values[..], [speed] if speed.abs() <= SPEED),
        Order::Write(id, value) => limits().any(|(p, limit)| p.id == *id && limit == *value),
        _ => false,
    }
}

/// Watches a motor that has been switched on, and says why it must stop.
#[derive(Default)]
pub(crate) struct Guard {
    /// When it was switched on, and for how long it may be.
    on: Option<(Instant, Duration)>,
    /// When the last reading came that says what the motor does, and the device's time in it.
    seen: Option<Instant>,
    sample: Option<u32>,
    /// Back to just before the stretch in which a stuck rotor shows.
    window: VecDeque<Seen>,
}

struct Seen {
    came: Instant,
    /// The device's own time, in µs: exact, however late this computer looks.
    us: u32,
    current: f64,
    angle: f64,
}

impl Guard {
    pub fn switched_on(&mut self, now: Instant, longest: Duration) {
        *self = Guard { on: Some((now, longest.min(LONGEST))), seen: Some(now), ..Guard::default() };
    }

    pub fn over(&mut self) {
        *self = Guard::default();
    }

    /// Nothing of this is asked of a clock while no motor is on.
    pub fn due(&self) -> Option<Instant> {
        let (since, longest) = self.on?;
        Some((since + longest).min(self.seen? + BLIND))
    }

    pub fn late(&self, now: Instant) -> Option<&'static str> {
        let (since, longest) = self.on?;
        if now >= since + longest { return Some("time-up"); }
        (now >= self.seen? + BLIND).then_some("no-readings")
    }

    pub fn look(&mut self, now: &Telemetry, came: Instant) -> Option<&'static str> {
        self.on?;
        let known = |v: Option<f32>| v.map(f64::from).filter(|v| v.is_finite());
        // Each by itself: a reading that lacks one quantity may still show that another is wrong.
        let speed = known(now.velocity);
        if speed.is_some_and(|v| v.abs() > RUNAWAY) { return Some("over-speed"); }
        let current = known(now.id).zip(known(now.iq)).map(|(d, q)| d.hypot(q));
        if current.is_some_and(|a| a > CURRENT) { return Some("over-current"); }
        // The same sample once more says nothing new.
        let fresh = now.sample_us.filter(|_| now.sample_us != self.sample);
        self.sample = now.sample_us;
        let (Some(_), Some(current), Some(angle), Some(us)) = (speed, current, known(now.position), fresh) else { return None };
        self.seen = Some(came);
        self.window.push_back(Seen { came, us, current, angle });
        while self.window.get(1).is_some_and(|s| came - s.came >= STUCK.1) { self.window.pop_front(); }
        let past = |s: &&Seen| us.wrapping_sub(s.us);
        let mean = self.window.iter().rev().find(|s| past(s) >= MEAN.1).map(|s| (angle - s.angle) / (f64::from(past(&s)) * 1e-6));
        if mean.is_some_and(|v| v.abs() > MEAN.0) { return Some("over-speed"); }
        self.stuck(came).then_some("stuck")
    }

    fn stuck(&self, now: Instant) -> bool {
        let Some(first) = self.window.front() else { return false };
        let angles = || self.window.iter().map(|s| s.angle);
        now - first.came >= STUCK.1
            && self.window.iter().all(|s| s.current > STUCK.0)
            && angles().fold(f64::MIN, f64::max) - angles().fold(f64::MAX, f64::min) < STUCK.2
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::messages::Mode;

    #[test]
    fn a_board_is_told_nothing_but_to_turn_slowly_within_the_fixed_limits() {
        let id = |name: &str| TABLES[0].parameter(name).unwrap().id;
        for order in [
            Order::Stop, Order::Arm, Order::Start, Order::ClearFault, Order::SetMode(Mode::Velocity), Order::Setpoint(Mode::Velocity, vec![5.0]),
            Order::Setpoint(Mode::Velocity, vec![-5.0]), Order::Write(id("iq-limit"), Value::F32(0.6)), Order::Write(id("command-lease-us"), Value::U32(100_000)),
        ] {
            assert!(permits(&order), "{order:?}");
        }
        for order in [
            Order::Save, Order::Reboot, Order::Calibrate(1), Order::Calibrate(4), Order::Record(2),
            Order::SetMode(Mode::Current), Order::SetMode(Mode::Position), Order::SetMode(Mode::Impedance),
            Order::Setpoint(Mode::Velocity, vec![5.01]), Order::Setpoint(Mode::Velocity, vec![-5.01]), Order::Setpoint(Mode::Velocity, vec![f64::NAN]),
            Order::Setpoint(Mode::Velocity, vec![]), Order::Setpoint(Mode::Velocity, vec![1.0, 1.0]), Order::Setpoint(Mode::Current, vec![0.0, 0.0]),
            Order::Setpoint(Mode::Position, vec![0.0]), Order::Write(id("iq-limit"), Value::F32(0.7)), Order::Write(id("iq-limit"), Value::F32(0.5)),
            Order::Write(id("command-lease-us"), Value::U32(500_000)), Order::Write(id("electrical-offset"), Value::F32(1.0)), Order::Write(id("velocity-kp"), Value::F32(0.6)),
        ] {
            assert!(!permits(&order), "{order:?}");
        }
    }

    fn reading(us: u32, velocity: f32, iq: f32, position: f32) -> Telemetry {
        Telemetry {
            state: "running".into(), mode: "velocity".into(), faults: vec![], output_off: false, uptime_us: us, position: Some(position), velocity: Some(velocity),
            id: Some(0.0), iq: Some(iq), id_target: None, iq_target: None, rotor: Some(position), sample_us: Some(us), unsaved: true, physical: true,
            crc_errors: 0, dropped_frames: 0, receive_losses: 0,
        }
    }

    /// Readings every 20 ms from `make`, until the guard says something or two seconds have passed.
    fn watched(make: impl Fn(u32, f32) -> Telemetry) -> Option<(&'static str, u32)> {
        let began = Instant::now();
        let mut guard = Guard::default();
        guard.switched_on(began, LONGEST);
        (1..100).find_map(|n| {
            let now = began + Duration::from_millis(20 * n);
            guard.look(&make(n as u32 * 20_000, n as f32 * 0.02), now).or(guard.late(now)).map(|why| (why, n as u32 * 20))
        })
    }

    #[test]
    fn a_motor_that_does_as_it_is_told_is_left_alone() {
        // As noisy as Board1: the speed off by 2.6 rad/s now and then.
        assert_eq!(watched(|us, t| reading(us, if us % 60_000 == 0 { 7.6 } else { 5.0 }, 0.1, 5.0 * t)), None);
        assert_eq!(watched(|us, _| reading(us, 0.0, 0.3, 0.0)), None, "held at rest by a small current");
        assert_eq!(watched(|us, t| reading(us, 0.5, 0.6, 0.5 * t)), None, "a strong current that turns it");
    }

    #[test]
    fn whatever_goes_wrong_is_named() {
        assert_eq!(watched(|us, t| reading(us, 17.1, 0.1, 17.1 * t)), Some(("over-speed", 20)));
        assert_eq!(watched(|us, t| reading(us, -17.1, 0.1, -17.1 * t)), Some(("over-speed", 20)));
        assert_eq!(watched(|us, t| reading(us, 5.0, 0.1, -7.6 * t)), Some(("over-speed", 120)), "the angle says otherwise");
        assert_eq!(watched(|us, t| reading(us.wrapping_sub(70_000), 5.0, 0.1, 7.6 * t)), Some(("over-speed", 120)), "while the device's clock starts anew");
        assert_eq!(watched(|us, t| reading(us, 5.0, -0.95, 5.0 * t)), Some(("over-current", 20)));
        assert_eq!(watched(|us, _| Telemetry { iq: Some(0.7), id: Some(0.7), ..reading(us, 0.0, 0.0, 0.0) }), Some(("over-current", 20)), "both axes together");
        assert_eq!(watched(|us, _| reading(us, 1.0, 0.55, 0.05 * (us / 20_000 % 2) as f32)), Some(("stuck", 520)));
        assert_eq!(watched(|_, t| reading(7, 5.0, 0.1, 5.0 * t)), Some(("no-readings", 320)), "always the same sample");
        for blind in [|r| Telemetry { velocity: None, ..r }, |r| Telemetry { iq: None, ..r }, |r| Telemetry { position: Some(f32::NAN), ..r }] as [fn(Telemetry) -> Telemetry; 3] {
            assert_eq!(watched(|us, t| blind(reading(us, 5.0, 0.1, 5.0 * t))), Some(("no-readings", 300)));
        }
        assert_eq!(watched(|us, _| Telemetry { position: None, ..reading(us, 20.0, 0.1, 0.0) }), Some(("over-speed", 20)), "what is known still counts");
    }

    #[test]
    fn time_runs_out_and_nobody_can_ask_for_more() {
        let now = Instant::now();
        let mut guard = Guard::default();
        assert_eq!((guard.due(), guard.late(now + LONGEST)), (None, None), "nothing is on");
        guard.switched_on(now, Duration::from_secs(3600));
        for ms in (0..10_000).step_by(20) {
            let at = now + Duration::from_millis(ms);
            assert_eq!(guard.look(&reading(ms as u32 * 1000 + 1, 5.0, 0.1, ms as f32 * 0.005), at).or(guard.late(at)), None);
        }
        assert_eq!(guard.late(now + LONGEST), Some("time-up"));
        guard.over();
        assert_eq!(guard.late(now + 2 * LONGEST), None);
    }
}
