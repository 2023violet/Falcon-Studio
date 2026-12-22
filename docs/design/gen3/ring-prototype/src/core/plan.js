/**
 * An experiment as data: a grid of settings × speeds plus the limits it may not leave.
 * A person or an agent can write one. Only a person's signature lets it move the motor.
 */
import { allowed } from './analysis.js';
import { recordPeriod, RECORD_SAMPLES } from '../sim/bench.js';

export const HARD = Object.freeze({ speed: 200, current: 1, seconds: 600, cells: 48 });
/** The bench script ends a ladder here: this much q-current ripple means the loop oscillates. */
export const RIPPLE_STOP_A = 0.1;

export const cellSeconds = (speed, turns) => Math.abs(speed) / 100 + 1 + recordPeriod(speed, turns) * RECORD_SAMPLES * 4e-4;

export const planSeconds = (plan) => plan.rows.length * plan.speeds.reduce((sum, v) => sum + cellSeconds(v, plan.turns), 0);

const isNumber = (v, low, high) => typeof v === 'number' && Number.isFinite(v) && v >= low && v <= high;

/** Returns a list of reasons the plan cannot be offered for signature; empty when it can. */
export function check(plan) {
  const bad = [];
  if (!plan || typeof plan !== 'object') return ['plan'];
  if (typeof plan.question !== 'string' || !plan.question.trim() || plan.question.length > 120) bad.push('question');
  if (!Array.isArray(plan.rows) || !plan.rows.length || !plan.rows.every((r) => r && isNumber(r.hz, 5, 100) && typeof r.cogging === 'boolean' && typeof r.encoder === 'boolean')) bad.push('rows');
  if (!Array.isArray(plan.speeds) || !plan.speeds.length || !plan.speeds.every((v) => isNumber(v, -HARD.speed, HARD.speed) && Math.abs(v) >= 0.5)) bad.push('speeds');
  if (!isNumber(plan.turns, 1, 20)) bad.push('turns');
  if (!isNumber(plan.current, 0.1, HARD.current)) bad.push('current');
  if (bad.length) return bad;
  if (new Set(plan.speeds).size !== plan.speeds.length) bad.push('speeds');
  if (plan.rows.length * plan.speeds.length > HARD.cells) bad.push('cells');
  if (planSeconds(plan) > HARD.seconds) bad.push('seconds');
  return bad;
}

export function propose(input, author) {
  const reasons = check(input);
  if (reasons.length) return { ok: false, reasons };
  const { question, rows, speeds, turns, current } = input;
  return {
    ok: true,
    plan: {
      question: question.trim(), turns, current, author, status: 'draft', cells: {}, stopped: null,
      rows: rows.map(({ hz, cogging, encoder }) => ({ hz, cogging, encoder })),
      speeds: [...speeds].sort((a, b) => a - b),
    },
  };
}

/** A plan that would test the leading cause of what the current run shows. */
export function suggest(lead, config) {
  const base = { turns: 2, current: config.current };
  if (lead === 'encoder') return { ...base, turns: 10, speeds: [60, 120, 180], rows: [false, true].map((encoder) => ({ hz: config.hz, cogging: config.cogging, encoder })) };
  if (lead === 'cogging' && !config.cogging) return { ...base, speeds: [-6, -3, 3, 6], rows: [false, true].map((cogging) => ({ hz: config.hz, cogging, encoder: config.encoder })) };
  return { ...base, speeds: [1, 3, 6, 15], rows: [30, 45, 60, 80, 100].map((hz) => ({ hz, cogging: config.cogging, encoder: config.encoder })) };
}

/** Which row meets the allowance most often; ties go to the smaller average excess. */
export function verdict(plan) {
  const scores = plan.rows.map((row, r) => {
    const cells = plan.speeds.map((v) => plan.cells[`${r}/${v}`]).filter((c) => c?.std !== undefined);
    return {
      row, measured: cells.length,
      met: cells.filter((c) => c.std <= allowed(c.speed)).length,
      excess: cells.reduce((sum, c) => sum + c.std / allowed(c.speed), 0) / (cells.length || 1),
      unstable: cells.some((c) => c.iqRipple > RIPPLE_STOP_A) || plan.speeds.some((v) => plan.cells[`${r}/${v}`]?.fault),
    };
  });
  const fair = scores.filter((s) => s.measured === plan.speeds.length && !s.unstable);
  return { scores, best: fair.sort((a, b) => b.met - a.met || a.excess - b.excess)[0] ?? null };
}
