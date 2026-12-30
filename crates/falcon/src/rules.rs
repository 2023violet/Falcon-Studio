//! What a request must satisfy before it is sent. These checks save a pointless trip and give a
//! clear answer; the firmware checks everything again and has the last word.

use std::collections::BTreeMap;
use std::f64::consts::TAU;

use crate::messages::Mode;

/// Parameters by name; `None` for one that is not a number.
pub(crate) type Values = BTreeMap<&'static str, Option<f64>>;

/// Not a number when it is not known, so that every comparison with it fails.
pub(crate) fn at(v: &Values, name: &str) -> f64 {
    v.get(name).copied().flatten().unwrap_or(f64::NAN)
}

fn set(v: &Values, name: &str) -> bool {
    at(v, name) > 0.0
}

fn current_limit(v: &Values) -> f64 {
    at(v, "remote-current-cap").min(at(v, "current-limit"))
}

fn speed_limit(v: &Values) -> f64 {
    at(v, "velocity-limit") / at(v, "gear-ratio")
}

/// Why a target is refused. Units: A, rad/s, rad on the output side.
pub(crate) fn refuse_target(mode: Mode, values: &[f64], v: &Values) -> Option<&'static str> {
    let count = match mode { Mode::Current => 2, Mode::Velocity | Mode::Position => 1, Mode::Impedance => 5 };
    if values.len() != count || values.iter().any(|x| !x.is_finite()) { return Some("bad-value"); }
    // Written so that an unknown limit refuses.
    let within = |x: f64, limit: f64| x.abs() <= limit;
    match mode {
        Mode::Current if !within(values[0].hypot(values[1]), current_limit(v) + 1e-9) => Some("over-current-limit"),
        Mode::Velocity if !within(values[0], speed_limit(v) + 1e-9) => Some("over-speed-limit"),
        Mode::Position if !within(values[0], at(v, "remote-position-cap")) => Some("over-position-limit"),
        Mode::Impedance if !within(values[0], at(v, "remote-position-cap")) || values[2] < 0.0 || values[3] < 0.0 => Some("bad-value"),
        _ => None,
    }
}

/// The target that asks for no motion, held while the output switches on.
pub(crate) fn neutral(mode: Mode, position: f64, values: &[f64]) -> Vec<f64> {
    match mode {
        Mode::Position => vec![position],
        Mode::Impedance => vec![position, 0.0, 0.0, values[3], 0.0],
        Mode::Current | Mode::Velocity => vec![0.0; values.len()],
    }
}

/// Every how-many-th step to keep so that 1024 of them last this long.
pub(crate) fn record_step(seconds: f64) -> u8 {
    (seconds / 0.1024).ceil().clamp(2.0, 15.0) as u8
}

/// How a loop is tried: a fixed motion with a step in it.
pub(crate) struct Trial {
    /// Seconds to hold still before the step.
    pub settle: f64,
    /// Seconds the motion lasts after the step.
    pub seconds: f64,
}

pub(crate) fn trial(mode: Mode) -> Option<Trial> {
    match mode {
        Mode::Current => Some(Trial { settle: 0.05, seconds: 0.1 }),
        Mode::Velocity => Some(Trial { settle: 0.25, seconds: 1.5 }),
        Mode::Position => Some(Trial { settle: 0.25, seconds: 0.0 }),
        Mode::Impedance => None,
    }
}

/// The current step goes to the d axis, which pulls the rotor to where it already is.
pub(crate) fn trial_target(mode: Mode, value: f64, position: f64) -> Vec<f64> {
    match mode {
        Mode::Current => vec![value, 0.0],
        Mode::Position => vec![position + value],
        _ => vec![value],
    }
}

pub(crate) fn refuse_trial(mode: Mode, value: f64, from: f64, v: &Values) -> Option<&'static str> {
    let fits = value.is_finite() && from.is_finite() && match mode {
        Mode::Current => value > 0.0 && value <= current_limit(v),
        Mode::Velocity => value.abs() <= speed_limit(v) && from.abs() <= speed_limit(v),
        Mode::Position => value != 0.0 && value.abs() <= 2.0 * TAU,
        Mode::Impedance => false,
    };
    if !fits { return Some("bad-value"); }
    // Below this the encoder's own noise is as large as the step.
    (mode == Mode::Velocity && (value - from).abs() < 0.5).then_some("small-step")
}

/// How finely the step itself is recorded.
pub(crate) fn edge_step(mode: Mode, size: f64, v: &Values) -> u8 {
    if mode == Mode::Position { return 12; }
    // Four periods of the loop's bandwidth, and the ramp when there is one: fine enough to see a rise of milliseconds.
    let bandwidth = Some(at(v, "velocity-bandwidth")).filter(|b| *b > 0.0).unwrap_or(10.0);
    let ramp = ["accel", "decel"].map(|name| at(v, name)).into_iter().filter(|a| *a > 0.0).map(|a| size.abs() / a).fold(0.0, f64::max);
    record_step(4.0 / bandwidth + ramp)
}

/// Enough turns at this speed to judge evenness, within about eight seconds. Slower than 0.8 rad/s the
/// record does not hold one whole turn, and says nothing.
pub(crate) fn even_step(speed: f64) -> Option<u8> {
    (speed.abs() >= 0.8).then(|| (2.2 * TAU / speed.abs() / 0.1024).ceil().clamp(2.0, 80.0) as u8)
}

/// The byte that asks the firmware for a calibration step, or what is missing for it.
pub(crate) fn stage(name: &str, v: &Values) -> Result<u8, &'static str> {
    let calibrated = || if set(v, "commutation-valid") { Ok(()) } else { Err("no-commutation") };
    let steady = || {
        calibrated()?;
        if at(v, "adc-zero-state") != 1.0 { return Err("zero-pending"); }
        if set(v, "velocity-kp") { Ok(()) } else { Err("no-speed-gains") }
    };
    let pairs = || if at(v, "pole-pairs") >= 2.0 { Ok(()) } else { Err("one-pole-pair") };
    match name {
        "rotor" => Ok(1),
        "electrical" => calibrated().map(|()| 2),
        "inertia" => {
            calibrated()?;
            if set(v, "model-flux") && set(v, "model-rs") { Ok(8) } else { Err("no-model") }
        }
        "encoder" => steady().and_then(|()| pairs()).map(|()| 32),
        "cogging" => steady().map(|()| 16),
        "encoder-fine" => {
            steady().and_then(|()| pairs())?;
            if !set(v, "encoder-lut-enable") { return Err("encoder-table-off"); }
            if at(v, "velocity-limit") >= 7.5 { Ok(128) } else { Err("speed-limit-low") }
        }
        _ => Err("bad-value"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn limits(more: &[(&'static str, f64)]) -> Values {
        [("remote-current-cap", 0.5), ("current-limit", 2.5), ("velocity-limit", 200.0), ("gear-ratio", 2.0), ("remote-position-cap", 100.0)]
            .iter().chain(more).map(|(k, v)| (*k, Some(*v))).collect()
    }

    /// The cases of apps/workbench/tests/host.test.mjs.
    #[test]
    fn targets_beyond_a_limit_or_not_numbers_never_leave_this_computer() {
        let v = limits(&[]);
        let ask = |mode, values: &[f64]| refuse_target(mode, values, &v);
        assert_eq!(ask(Mode::Current, &[0.0, 0.5]), None);
        assert_eq!(ask(Mode::Current, &[0.4, 0.4]), Some("over-current-limit"));
        assert_eq!(ask(Mode::Velocity, &[100.0]), None);
        assert_eq!(ask(Mode::Velocity, &[-100.1]), Some("over-speed-limit"));
        assert_eq!(ask(Mode::Position, &[101.0]), Some("over-position-limit"));
        for bad in [&[f64::NAN][..], &[f64::INFINITY], &[], &[1.0, 2.0]] { assert_eq!(ask(Mode::Velocity, bad), Some("bad-value")); }
        assert_eq!(ask(Mode::Impedance, &[0.0, 0.0, -1.0, 0.0, 0.0]), Some("bad-value"));
        assert_eq!(refuse_target(Mode::Velocity, &[1.0], &Values::new()), Some("over-speed-limit"), "an unknown limit refuses");
    }

    #[test]
    fn the_output_switches_on_with_a_target_that_asks_for_no_motion() {
        assert_eq!(neutral(Mode::Velocity, 3.0, &[50.0]), [0.0]);
        assert_eq!(neutral(Mode::Position, 3.0, &[50.0]), [3.0]);
        assert_eq!(neutral(Mode::Impedance, 3.0, &[9.0, 1.0, 2.0, 0.1, 1.0]), [3.0, 0.0, 0.0, 0.1, 0.0]);
        assert_eq!(refuse_trial(Mode::Current, -0.1, 0.0, &limits(&[])), Some("bad-value"));
        assert_eq!(refuse_trial(Mode::Position, 13.0, 0.0, &limits(&[])), Some("bad-value"));
    }

    #[test]
    fn a_calibration_step_names_the_one_that_is_missing() {
        let ask = |name, v: &[(&'static str, f64)]| stage(name, &v.iter().map(|(k, v)| (*k, Some(*v))).collect());
        assert_eq!(ask("rotor", &[]), Ok(1));
        assert_eq!(ask("electrical", &[]), Err("no-commutation"));
        assert_eq!(ask("inertia", &[("commutation-valid", 1.0)]), Err("no-model"));
        assert_eq!(ask("cogging", &[("commutation-valid", 1.0), ("adc-zero-state", 1.0), ("velocity-kp", 0.0)]), Err("no-speed-gains"));
        let ready = [("commutation-valid", 1.0), ("adc-zero-state", 1.0), ("velocity-kp", 1.0), ("pole-pairs", 7.0)];
        let fine = |more: &[(&'static str, f64)]| ask("encoder-fine", &[&ready[..], more].concat());
        assert_eq!(fine(&[("encoder-lut-enable", 1.0), ("velocity-limit", 12.0)]), Ok(128));
        assert_eq!(fine(&[("encoder-lut-enable", 0.0), ("velocity-limit", 12.0)]), Err("encoder-table-off"));
        assert_eq!(fine(&[("encoder-lut-enable", 1.0), ("velocity-limit", 7.0)]), Err("speed-limit-low"));
    }
}
