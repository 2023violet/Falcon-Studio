/**
 * The simulated bench: runs the plant, applies the firmware's trips, keeps records in the
 * same shape as the board's FAST_RECORD so both go through the same analysis.
 */
import { COUNTS, TAU, harmonics } from '../core/analysis.js';
import { LOOP_STEPS, MOTOR, Plant, gainsFor } from './plant.js';

export const RECORD_SAMPLES = 1024;
const DT = 1e-4 * LOOP_STEPS;
const RAMP = 100; // rad/s², as the bench scripts ramp
const SETTLE_S = 1;

/** Sample period, in whole speed-loop periods, that fits the asked turns into one record. */
export function recordPeriod(speed, turns) {
  const seconds = Math.max(1, (turns * TAU) / Math.abs(speed));
  return Math.max(1, Math.round(seconds / RECORD_SAMPLES / DT));
}

/**
 * One bounded run as a generator: ramp, settle, record, stop. Each `next()` advances
 * `chunk` loop periods and yields progress, so the caller decides the pace.
 */
export function* run({ flaws, speed, turns, settings, trips, seed = 1, chunk = 40 }) {
  const plant = new Plant(flaws, seed);
  const every = recordPeriod(speed, turns);
  const codes = new Uint16Array(RECORD_SAMPLES);
  const iq = new Float32Array(RECORD_SAMPLES);
  const settle = Math.ceil((Math.abs(speed) / RAMP + SETTLE_S) / DT);
  let reference = 0;
  let count = 0;
  let behind = 0;
  let peak = 0;
  for (let i = 0; count < RECORD_SAMPLES; i += 1) {
    const gap = speed - reference;
    reference += Math.sign(gap) * Math.min(Math.abs(gap), RAMP * DT);
    plant.step(reference, settings);
    peak = Math.max(peak, Math.abs(plant.iq));
    behind = Math.abs(plant.reference) >= 0.95 * settings.limit ? behind + DT : Math.max(0, behind - DT);
    let fault = null;
    if (Math.abs(plant.trace) > trips.overspeed) fault = 'OVER_SPEED';
    else if (Math.abs(plant.iq) > trips.overcurrent) fault = 'OVER_CURRENT';
    else if (behind > trips.divergenceS) fault = 'TRACKING_DIVERGENCE';
    if (fault) return { fault, peak, codes: codes.slice(0, count), iq: iq.slice(0, count), every };
    if (i >= settle && (i - settle) % every === 0) {
      const raw = plant.read();
      codes[count] = ((Math.round((raw / TAU) * COUNTS) % COUNTS) + COUNTS) % COUNTS;
      iq[count] = plant.iq;
      count += 1;
    }
    if (i % chunk === chunk - 1) yield { phase: i < settle ? 'settle' : 'record', count, codes, iq, angle: plant.angle, speed: plant.trace, seconds: i * DT };
  }
  return { fault: null, peak, codes, iq, every };
}

export function finish(generator) {
  for (;;) {
    const { value, done } = generator.next();
    if (done) return value;
  }
}

/** How fast two estimates of one order may differ and still count as the same thing. */
const agree = (a, b) => Math.hypot(a.c - b.c, a.s - b.s) <= 0.5 * Math.max(Math.hypot(a.c, a.s), Math.hypot(b.c, b.s));
const average = (a, b) => ({ k: a.k, c: (a.c + b.c) / 2, s: (a.s + b.s) / 2 });

function synthesize(orders, length) {
  return Float32Array.from({ length }, (_, i) => {
    const angle = (i / length) * TAU;
    let sum = 0;
    for (const o of orders) sum += o.c * Math.cos(o.k * angle) + o.s * Math.sin(o.k * angle);
    return sum;
  });
}

/**
 * CAL-8B in the model: turn at two speeds both ways, take the q current plus what the rotor's
 * own acceleration used, and keep only the orders both speeds agree on.
 */
export function* learnCogging({ flaws, encoderTable, speed = 1.5 }) {
  const wanted = Array.from({ length: 39 }, (_, i) => i + 2);
  const settings = { ...gainsFor(60), limit: 0.6, coggingTable: null, encoderTable };
  const at = [];
  for (const [index, w] of [speed, -speed, 2 * speed, -2 * speed].entries()) {
    const plant = new Plant(flaws, 11 + index);
    const total = Math.ceil(((TAU * 2) / Math.abs(w) + 1) / DT);
    const theta = [];
    const current = [];
    for (let i = 0; i < total; i += 1) {
      const measured = plant.step(w, settings);
      if (i * DT > 1 && i % 5 === 0) {
        theta.push(measured);
        current.push(plant.iq);
      }
      if (i % 250 === 249) yield { progress: (index + i / total) / 4, angle: plant.angle };
    }
    const error = harmonics(theta, theta, wanted);
    const drive = harmonics(current, theta, wanted);
    at.push(drive.list.map((o, j) => {
      const inertia = (MOTOR.inertia / MOTOR.kt) * (o.k * w) ** 2;
      return { k: o.k, c: o.c + inertia * error.list[j].c, s: o.s + inertia * error.list[j].s };
    }));
  }
  const slow = at[0].map((o, j) => average(o, at[1][j]));
  const fast = at[2].map((o, j) => average(o, at[3][j]));
  const kept = slow.filter((o, j) => agree(o, fast[j]));
  const table = synthesize(kept.map((o) => average(o, fast[o.k - 2])), 1024);
  return { table, kept: kept.map((o) => o.k), dropped: slow.filter((o, j) => !agree(o, fast[j])).map((o) => o.k), peak: Math.max(...table.map(Math.abs)) };
}

/**
 * CAL-9B in the model: a slowly turning field drags the rotor at 0.5 A and at 0.25 A; what
 * the encoder adds stays the same at both currents, what cogging adds does not.
 */
export function* learnEncoder({ flaws }) {
  const wanted = Array.from({ length: 16 }, (_, i) => i + 1).filter((k) => k % MOTOR.polePairs);
  const at = [];
  for (const [index, amps] of [0.5, 0.25].entries()) {
    const plant = new Plant(flaws, 21 + index);
    const both = [1, -1].map((way) => {
      const field = [];
      const lead = [];
      for (let i = 0; i < 2048; i += 1) {
        const target = way * (i / 2048) * TAU;
        const x = (((target % TAU) + TAU) % TAU / TAU) * flaws.cogging.length;
        const load = flaws.cogging[Math.floor(x) % flaws.cogging.length] + way * MOTOR.coulomb;
        plant.angle = target - Math.asin(Math.max(-1, Math.min(1, load / amps))) / MOTOR.polePairs;
        const measured = plant.read();
        field.push(measured);
        lead.push(target - measured);
      }
      return harmonics(lead, field, wanted).list;
    });
    at.push(both[0].map((o, j) => average(o, both[1][j])));
    yield { progress: (index + 1) / 2, angle: plant.angle };
  }
  const kept = at[0].filter((o, j) => agree(o, at[1][j])).map((o) => average(o, at[1].find((p) => p.k === o.k)));
  const table = synthesize(kept, 128).map((rad) => (rad / TAU) * COUNTS);
  return { table, kept: kept.map((o) => o.k), dropped: wanted.filter((k) => !kept.some((o) => o.k === k)), peak: (Math.max(...table.map(Math.abs)) / COUNTS) * TAU };
}
