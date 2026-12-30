/**
 * Names what an order probably is, by checking it against what the board learned about this
 * same motor. An order nothing explains is said to be unexplained.
 */
import { TAU, harmonics } from './analysis.js';
import { tx } from './text.js';

/** Orders that carry real weight in a table: at least a fifth of its strongest order. */
export function strongOrders(table, max) {
  const angle = Float64Array.from(table, (_, i) => ((i + 0.5) / table.length) * TAU);
  const list = harmonics(table, angle, Array.from({ length: max }, (_, i) => i + 1)).list
    .map((o) => ({ k: o.k, size: Math.hypot(o.c, o.s) }));
  const top = Math.max(...list.map((o) => o.size));
  return new Set(list.filter((o) => o.size >= 0.2 * top).map((o) => o.k));
}

export function causeOf(k, known) {
  if (known.encoder.has(k)) return 'encoder';
  if (known.cogging.has(k) || k % known.polePairs === 0) return 'cogging';
  return 'open';
}

export const causeName = (cause) => ({
  encoder: tx('编码器误差', 'Encoder error'),
  cogging: tx('齿槽力矩', 'Cogging torque'),
  open: tx('来源未定', 'Unexplained'),
}[cause]);

export const causeReason = (cause, k, known) => ({
  encoder: tx(`编码器修正表里也有每圈 ${k} 次`, `The encoder table also has ${k} per turn`),
  cogging: k % known.polePairs === 0
    ? tx(`${k} 是 ${known.polePairs} 对极的整数倍`, `${k} is a multiple of the ${known.polePairs} pole pairs`)
    : tx(`齿槽表里也有每圈 ${k} 次`, `The cogging table also has ${k} per turn`),
  open: tx('已知的表里都没有这一阶', 'No known table has this order'),
}[cause]);

/** The strongest orders of a turn, and which cause carries most of the uneven speed. */
export function diagnose(a, known, count = 5) {
  const list = a.orders.map((o) => ({ ...o, cause: causeOf(o.k, known) })).sort((x, y) => y.swing - x.swing);
  const total = list.reduce((sum, o) => sum + o.swing ** 2, 0);
  const share = { encoder: 0, cogging: 0, open: 0 };
  for (const o of list) share[o.cause] += o.swing ** 2 / total;
  const lead = Object.entries(share).sort((x, y) => y[1] - x[1])[0][0];
  return { list: list.slice(0, count), share, lead, oscillating: a.iqRipple !== null && a.iqRipple > 0.1 };
}
