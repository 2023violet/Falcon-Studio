/**
 * How close the motor is, and came in the last minute, to overspeed, overcurrent and overheating.
 * A stall, a lost target and failing sensors switch it off as well, and have no such distance.
 */
import { tx } from './text.js';

/** The rotor speed above which the firmware switches off, by its own rule when none is set. */
export const tripSpeed = (values) => values['trip-overspeed'] || values['velocity-limit'] * 1.25;

/**
 * About how fast the rotor gets when a spring pulls it over this angle (rad, output side) and nothing loads
 * it: a damped spring on the inertia measured. The current limit only makes it slower. Null when unknown.
 */
export function springSpeed(values, angle, stiffness, damping) {
  const inertia = values['model-inertia'];
  if (!(inertia > 0) || !(stiffness > 0)) return null;
  const own = Math.sqrt(stiffness / inertia);
  const share = damping / (2 * Math.sqrt(stiffness * inertia) * (values['gear-ratio'] || 1));
  const root = Math.sqrt(Math.abs(1 - share * share));
  const slowed = root < 1e-6 ? Math.exp(-1) : share < 1 ? Math.exp(-share * Math.acos(share) / root) : Math.exp(-share * Math.acosh(share) / root);
  return Math.abs(angle) * own * slowed;
}

export function margins(values, rows, c, now) {
  // The firmware judges the speed of the rotor, before the gear.
  const gear = values['gear-ratio'] || 1;
  let speed = 0;
  let current = 0;
  const amps = (r) => Math.hypot(r[c.iq] ?? 0, r[c.id] ?? 0);
  for (const r of rows) {
    speed = Math.max(speed, Math.abs(r[c.velocity] ?? 0) * gear);
    current = Math.max(current, amps(r));
  }
  // Current is measured only while the output is on.
  const heat = values['i2t-load'] ?? null;
  const rated = values['rated-current'] > 0;
  return [
    { id: 'speed', name: gear === 1 ? tx('转速', 'Speed') : tx('转子转速', 'Rotor speed'), now: now && now[c.velocity] !== null ? Math.abs(now[c.velocity]) * gear : null, peak: speed, trip: tripSpeed(values), unit: 'rad/s' },
    { id: 'current', name: tx('电流', 'Current'), now: now && now[c.iq] !== null ? amps(now) : null, peak: current, trip: values['trip-overcurrent'], unit: 'A' },
    { id: 'heat', name: tx('发热', 'Heat'), now: now && rated ? heat : null, off: rated ? null : tx('没设额定电流，不估算', 'no rated current, not estimated'), peak: null, trip: 1.25, unit: tx('倍额定', '× rated') },
  ];
}
