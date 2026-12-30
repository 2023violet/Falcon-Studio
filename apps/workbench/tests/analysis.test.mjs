import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decode } from '../src/data/recordings.js';
import { TAU, analyse, applyLut, deviation, figures, orders, profile, unwrap } from '../src/core/analysis.js';

const { runs } = decode(JSON.parse(readFileSync(new URL('../data/recordings.json', import.meta.url))));
const all = Object.values(runs).flat();
const near = (a, b, tolerance, label) => assert.ok(Math.abs(a - b) <= tolerance, `${label}: ${a} vs ${b}`);

test('every board record gives the numbers the bench script wrote down', () => {
  let compared = 0;
  for (const run of all) {
    if (run.reading.std === undefined) continue;
    const got = figures(unwrap(applyLut(run.codes, run.lut), run.direction), run.periodS, run.speed);
    near(got.std, run.reading.std, 1e-6 * Math.max(1, run.reading.std), `${run.id} std`);
    near(got.mean, run.reading.mean, 1e-6 * Math.max(1, Math.abs(run.speed)), `${run.id} mean`);
    near(got.stopped, run.reading.stopped, 1e-9, `${run.id} stopped`);
    if (run.iq && run.reading.iqRipple !== undefined) near(deviation(run.iq), run.reading.iqRipple, 1e-6, `${run.id} iq`);
    compared += 1;
  }
  assert.ok(compared >= 80, `only ${compared} records compared`);
});

test('order swings match the bench script when fitting the same three orders', () => {
  for (const run of runs.encoder) {
    const split = orders(unwrap(applyLut(run.codes, run.lut), run.direction), run.periodS, [1, 2, 7]);
    for (const o of split.list) near(o.swing, run.reading.orders[o.k], 1e-4, `${run.id} order ${o.k}`);
  }
});

test('the cogging comparison repeats: order seven nearly vanishes with the table on', () => {
  for (const run of runs.cogging) {
    near(figures(unwrap(run.codes, -1), run.periodS, run.speed).rippleRad, run.reading.rippleRad, 1e-7, `${run.id} ripple`);
  }
  const seventh = (row, speed) => analyse(runs.cogging.find((r) => r.row === row && r.speed === speed)).orders[6].amplitude;
  for (const speed of [3, -3, 6, -6]) assert.ok(seventh('on', speed) < 0.15 * seventh('off', speed));
});

test('a known ripple comes back as its order, amplitude and nothing else', () => {
  const periodS = 0.001;
  const codes = Uint16Array.from({ length: 4096 }, (_, i) => {
    const t = i * periodS;
    let angle = 6 * t;
    for (let j = 0; j < 8; j += 1) angle = 6 * t + 0.02 * Math.sin(7 * angle);
    return ((Math.round((-angle / TAU) * 65536) % 65536) + 65536) % 65536;
  });
  const split = orders(unwrap(codes, -1), periodS);
  near(split.list[6].amplitude, 0.02, 1e-4, 'order 7');
  for (const o of split.list) if (o.k !== 7) assert.ok(o.amplitude < 1e-4, `order ${o.k} leaked ${o.amplitude}`);
});

test('angles the rotor never passed stay empty', () => {
  assert.deepEqual(profile([0.1, 0.2, TAU + 0.1], [1, 3, 2], 4), [2, null, null, null]);
});

test('fast records do not claim orders their readings cannot resolve', () => {
  const fast = runs.encoder.find((r) => r.row === 'none' && r.speed === 180);
  const a = analyse(fast);
  assert.ok(a.finest < fast.codes.length / a.turns / 2);
  assert.equal(a.orders.length, a.finest);
  const strongest = [...a.orders].sort((x, y) => y.swing - x.swing)[0];
  assert.equal(strongest.k, 2);
  assert.equal(analyse(runs.bandwidth[0]).finest, 40);
});
