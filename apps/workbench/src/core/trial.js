/** Turns a kept record into what the tuning page compares: points on one time axis, and figures. */
import { TAU, analyse, applyLut, unwrap, windowedSpeed } from './analysis.js';
import { strongOrders } from './causes.js';
import { stepBand, stepFigures, stepNoise } from './step.js';

const DEG = 360 / TAU;
/** Speed is the slope of the encoder angle over this long. Shorter shows noise, longer blunts the edge. */
export const SLOPE_S = 0.0032;
const WINDOWS = [0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.6, 0.8, 1.2];

const lutOf = (record) => (record.parameters['encoder-lut-enable'] && record.tables?.encoder ? record.tables.encoder.map((rad) => Math.round((rad / TAU) * 65536)) : null);
const wayOf = (record) => (record.parameters['runtime-direction'] === 2 ? -1 : 1);

/**
 * When the device began to act. The host knows between which two moments the command arrived; within
 * them the record itself decides: the torque current moves first, and leaves what it did just
 * before by more than its noise. Outside them a jump is something else, a cogging tooth perhaps.
 * @param earliest seconds into the record, @param latest likewise
 * @returns seconds into the record, or null when nothing stands out
 */
export function onset(iq, periodS, earliest, latest) {
  const past = Math.max(12, Math.round(0.006 / periodS));
  const last = Math.min(iq.length - 7, Math.ceil(latest / periodS));
  for (let i = Math.max(past, Math.floor(earliest / periodS)); i <= last; i += 1) {
    const before = iq.slice(i - past, i);
    const mean = before.reduce((sum, v) => sum + v, 0) / past;
    const noise = Math.sqrt(before.reduce((sum, v) => sum + (v - mean) ** 2, 0) / past);
    const jump = (from) => (iq[from] + iq[from + 1] + iq[from + 2]) / 3 - mean;
    const least = 3.5 * noise + 1e-3;
    // It has to stay there, on the same side, for the next three readings as well.
    if (Math.abs(jump(i)) > least && jump(i + 3) * Math.sign(jump(i)) > 0.6 * least && Math.abs(iq[i] - mean) > least / 2) return i * periodS;
  }
  return null;
}
/** The loop acts on a command a moment after the device has answered it. */
const LAG_S = 0.004;
/** Records made before the earliest moment was kept. */
const UNKNOWN_S = 0.005;

/** The figures, and the band they were judged by: the one the picture shows. */
const judged = (points, step) => { const figures = stepFigures(points, step); return { figures, band: figures?.near ?? step.band, judge: (band) => stepFigures(points, { ...step, band }) }; };

/**
 * @returns { loop, from, to, band, points: [t, value, asked, torque current, speed], figures, window, lead, unsure }
 * in A, rad/s or degrees; `unsure` is how many seconds the start may be off when the record does not show it
 */
export function readTrial(record) {
  const { loop, fast } = record;
  if (loop === 'current') {
    const to = record.targets.at(-1)[1];
    const points = fast.id.map((v, i) => [i * fast.periodS, v]);
    // The step time is not in the record; it lies just before the current first leaves zero.
    const first = points.findIndex((p) => p[1] > 0.08 * to);
    const at = points[Math.max(0, first - 1)]?.[0] ?? 0;
    return { loop, to, from: 0, points: points.map(([t, v], i) => [t - at, v, t >= at ? to : 0, fast.iq[i]]), ...judged(points, { from: 0, to, at, band: stepBand('current', to), noise: stepNoise('current', 0, to) }), window: 0.02, lead: 0.002 };
  }
  const { edge } = record;
  if (!edge) return null;
  const gear = record.parameters['gear-ratio'] || 1;
  const theta = unwrap(applyLut(Uint16Array.from(edge.codes), lutOf(record)), wayOf(record)).map((v) => v / gear);
  const latest = edge.at ?? 0;
  const earliest = Math.max(0, edge.earliest ?? latest - UNKNOWN_S);
  const seen = onset(edge.iq, edge.periodS, earliest, latest + LAG_S);
  const at = seen ?? latest;
  const from = loop === 'velocity' ? record.from ?? 0 : 0;
  const to = loop === 'velocity' ? record.size : record.size * DEG;
  const slope = () => windowedSpeed(theta, edge.periodS, Math.max(2, Math.round(SLOPE_S / edge.periodS)));
  let measured;
  if (loop === 'velocity') {
    const { speed, time } = slope();
    measured = Array.from(speed, (v, i) => [time[i], v, edge.iq[Math.round(time[i] / edge.periodS)]]);
  } else {
    const before = theta.slice(0, Math.max(1, Math.floor(at / edge.periodS)));
    const start = before.reduce((sum, v) => sum + v, 0) / before.length;
    const { speed, time } = slope();
    measured = Array.from(speed, (v, i) => { const k = Math.round(time[i] / edge.periodS); return [time[i], (theta[k] - start) * DEG, edge.iq[k], v]; });
  }
  const { band, figures, judge } = judged(measured, { from, to, at, band: stepBand(loop, to - from), noise: stepNoise(loop, from, to) });
  const long = measured.at(-1)[0] - at;
  const wanted = figures?.settling ? Math.max(figures.settling * 2.5, (figures.rise ?? 0) * 6) : long;
  const window = Math.min(long, WINDOWS.find((w) => w >= wanted) ?? long);
  return { loop, from, to, band, points: measured.map(([t, v, iq, speed]) => [t - at, v, t >= at ? to : from, iq, speed]), figures, judge, window, long, lead: Math.min(at, window * 0.08), unsure: seen === null ? latest + LAG_S - earliest : null };
}

/** The steady turn a speed trial ends with, ready for the ring; null when the record has none. */
export function readTurn(record) {
  if (record.loop !== 'velocity' || !record.fast || !record.targets.length) return null;
  const v = record.parameters;
  const { tables } = record;
  const run = { codes: Uint16Array.from(record.fast.codes), iq: Float32Array.from(record.fast.iq), periodS: record.fast.periodS, speed: record.targets.at(-1)[1] * (v['gear-ratio'] || 1), direction: wayOf(record), lut: lutOf(record) };
  const known = {
    polePairs: v['pole-pairs'],
    cogging: tables?.cogging ? strongOrders(tables.cogging, 40) : new Set(),
    encoder: tables?.encoder ? strongOrders(tables.encoder, 16) : new Set(),
  };
  return { analysis: analyse(run), known };
}
