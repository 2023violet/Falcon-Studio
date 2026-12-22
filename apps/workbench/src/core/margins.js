/**
 * How close the motor is, and came in the last minute, to overspeed, overcurrent and overheating.
 * A stall, a lost target and failing sensors switch it off as well, and have no such distance.
 */
import { tx } from './text.js';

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
    { id: 'speed', name: gear === 1 ? tx('转速', 'Speed') : tx('转子转速', 'Rotor speed'), now: now && now[c.velocity] !== null ? Math.abs(now[c.velocity]) * gear : null, peak: speed, trip: values['trip-overspeed'] || values['velocity-limit'] * 1.25, unit: 'rad/s' },
    { id: 'current', name: tx('电流', 'Current'), now: now && now[c.iq] !== null ? amps(now) : null, peak: current, trip: values['trip-overcurrent'], unit: 'A' },
    { id: 'heat', name: tx('发热', 'Heat'), now: now && rated ? heat : null, off: rated ? null : tx('没设额定电流，不估算', 'no rated current, not estimated'), peak: null, trip: 1.25, unit: tx('倍额定', '× rated') },
  ];
}
