/**
 * What a request must satisfy before it is sent. These checks save a pointless trip and give a
 * clear answer; the firmware checks everything again and has the last word.
 */
const TURN = 2 * Math.PI;
const finite = (list) => list.every((v) => typeof v === 'number' && Number.isFinite(v));
const currentLimit = (v) => Math.min(v['remote-current-cap'], v['current-limit']);
const speedLimit = (v) => v['velocity-limit'] / v['gear-ratio'];

/** Returns why a target is refused, or null. Units: A, rad/s, rad on the output side. */
export function refuseTarget(mode, values, v) {
  if (!Array.isArray(values) || !finite(values) || values.length !== { current: 2, velocity: 1, position: 1, impedance: 5 }[mode]) return 'bad-value';
  if (mode === 'current' && Math.hypot(...values) > currentLimit(v) + 1e-9) return 'over-current-limit';
  if (mode === 'velocity' && Math.abs(values[0]) > speedLimit(v) + 1e-9) return 'over-speed-limit';
  if (mode === 'position' && Math.abs(values[0]) > v['remote-position-cap']) return 'over-position-limit';
  if (mode === 'impedance' && (Math.abs(values[0]) > v['remote-position-cap'] || values[2] < 0 || values[3] < 0)) return 'bad-value';
  return null;
}

/** The target that asks for no motion, held while the output switches on. */
export function neutral(mode, status, values) {
  if (mode === 'position') return [status.position];
  if (mode === 'impedance') return [status.position, 0, 0, values[3], 0];
  return values.map(() => 0);
}

/** Every how-many-th step to keep so that 1024 of them last this long. */
export const seconds = (s) => Math.max(2, Math.min(15, Math.ceil(s / 0.1024)));

export const LOOPS = {
  // The step goes to the d axis, which pulls the rotor to where it already is.
  current: {
    settle: 0.05, seconds: 0.1, decimation: () => 1,
    values: (a) => [a, 0], accepts: (a, v) => finite([a]) && a > 0 && a <= currentLimit(v),
  },
  velocity: {
    settle: 0.25, seconds: 1.5,
    // Four periods of the loop's bandwidth, and the ramp when there is one: fine enough to see a rise of milliseconds.
    edge: (v, size) => seconds(4 / (v['velocity-bandwidth'] || 10) + Math.max(0, ...[v.accel, v.decel].filter((a) => a > 0).map((a) => Math.abs(size) / a))),
    // Enough turns to judge evenness, within about eight seconds.
    decimation: (w) => Math.min(80, Math.max(2, Math.ceil((2.2 * TURN) / Math.abs(w) / 0.1024))),
    values: (w) => [w], accepts: (w, v, from = 0) => finite([w, from]) && Math.abs(w) <= speedLimit(v) && Math.abs(from) <= speedLimit(v),
    // Below this the encoder’s own noise is as large as the step.
    big: (w, from) => Math.abs(w - from) >= 0.5,
    // Slower than this the record does not hold one whole turn, and says nothing about evenness.
    turns: (w) => Math.abs(w) >= 0.8,
  },
  position: {
    settle: 0.25, edge: () => 12,
    values: (d, s) => [(s?.position ?? 0) + d], accepts: (d) => finite([d]) && d !== 0 && Math.abs(d) <= 2 * TURN,
  },
};

const calibrated = (v) => (v['commutation-valid'] ? null : 'no-commutation');
const steady = (v) => calibrated(v) ?? (v['adc-zero-state'] !== 1 ? 'zero-pending' : v['velocity-kp'] > 0 ? null : 'no-speed-gains');
export const STAGES = {
  rotor: { mask: 1, needs: () => null },
  electrical: { mask: 2, needs: calibrated },
  inertia: { mask: 8, needs: (v) => calibrated(v) ?? (v['model-flux'] > 0 && v['model-rs'] > 0 ? null : 'no-model') },
  encoder: { mask: 32, needs: (v) => steady(v) ?? (v['pole-pairs'] >= 2 ? null : 'one-pole-pair') },
  cogging: { mask: 16, needs: steady },
  'encoder-fine': {
    mask: 128,
    needs: (v) => steady(v) ?? (!(v['pole-pairs'] >= 2) ? 'one-pole-pair' : !v['encoder-lut-enable'] ? 'encoder-table-off' : v['velocity-limit'] >= 7.5 ? null : 'speed-limit-low'),
  },
};
