import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { clash } from '../src/core/clash.js';
import { csvOf } from '../src/core/evidence.js';
import { springSpeed } from '../src/core/margins.js';
import { spacing, stepBand, stepFigures, stepNoise } from '../src/core/step.js';
import { readTrial } from '../src/core/trial.js';
import { turned } from '../src/core/text.js';
import { canClear, faultName, faultHelp } from '../src/core/words.js';
import { NAMES, englishName } from '../src/data/parameter-names.js';
import { Scope } from '../src/ui/scope.js';
import { faultNames } from '../host/messages.mjs';

const near = (a, b, tolerance) => assert.ok(Math.abs(a - b) <= tolerance, `${a} vs ${b}`);
const sampled = (f, seconds, step) => Array.from({ length: Math.round(seconds / step) }, (_, i) => [i * step, f(i * step)]);

test('a first-order step reads back its own time constant, and settles where it enters the band', () => {
  const tau = 0.02;
  const f = stepFigures(sampled((t) => 4 * (1 - Math.exp(-t / tau)), 0.4, 0.001), { from: 0, to: 4, at: 0, band: 0.2 });
  near(f.rise, tau * Math.log(9), 2e-4);
  near(f.settling, tau * Math.log(20), 2e-3);
  assert.equal(f.overshoot, 0);
  near(f.error, 0, 1e-6);
  assert.equal(f.hole, 0);
});

test('a spring lets go: the top speed is that of the damped swing, below, at and above critical damping', () => {
  const values = { 'model-inertia': 2.8e-6, 'gear-ratio': 1 };
  for (const damping of [0.0001, 0.0003, 2 * Math.sqrt(0.02 * 2.8e-6), 0.002]) {
    let [angle, speed, top] = [1, 0, 0];
    for (let i = 0; i < 200000; i += 1) { speed -= ((0.02 * angle + damping * speed) / 2.8e-6) * 1e-6; angle += speed * 1e-6; top = Math.max(top, -speed); }
    near(springSpeed(values, 1, 0.02, damping), top, 0.002 * top);
  }
  assert.equal(springSpeed({ 'model-inertia': 0 }, 1, 0.02, 0.0003), null, 'nothing is said about an unknown motor');
});

test('a held picture keeps its readings after the page has let go of them, and takes on the new ones once', () => {
  const scope = Object.assign(Object.create(Scope.prototype), { end: null });
  const rows = (from, to) => Array.from({ length: to - from }, (_, i) => [from + i, 0]);
  assert.equal(scope.held(rows(0, 10), 1).length, 10);
  scope.end = 9;
  scope.held(rows(0, 10), 1);
  assert.deepEqual(scope.held(rows(5, 20), 1).map((r) => r[0]), rows(0, 20).map((r) => r[0]));
  assert.equal(scope.held(rows(15, 30), 1).length, 30);
  assert.equal(scope.held(rows(0, 3), 2).length, 3, 'another connection has another clock');
  assert.equal(scope.end, null);
});

test('a refused value is explained by the limit it breaks, with the number that would do', () => {
  const table = Object.fromEntries(JSON.parse(readFileSync(new URL('../data/parameters.json', import.meta.url), 'utf8')).parameters.map((p) => [p.name, p]));
  const v = { 'model-inertia': 2.8e-6, 'model-flux': 0.003, 'current-bandwidth': 150, 'velocity-bandwidth': 20, 'current-limit': 2.5, 'iq-limit': 2.5, 'velocity-limit': 12, 'max-speed': 0, 'peak-current': 0, 'rated-current': 0, 'trip-overspeed': 0, 'trip-overcurrent': 3, 'trip-undervoltage': 8, 'trip-overvoltage': 16 };
  const why = (name, asked, more = {}) => clash(table[name], asked, { ...v, ...more }, (n) => NAMES[n]);
  assert.match(why('current-bandwidth', 80), /不能低于“速度环带宽”（现在 20）的五倍，也就是 100/);
  assert.match(why('velocity-bandwidth', 31), /不能超过“电流环带宽”（现在 150）的五分之一，也就是 30/);
  assert.equal(why('current-bandwidth', 80, { 'model-inertia': 0 }), null, 'without an inertia nothing is derived, and nothing refused');
  assert.match(why('velocity-limit', 5000), /最大是 1000/);
  assert.match(why('velocity-limit', 50, { 'max-speed': 40 }), /不能大于“电机最高转速”（现在 40）/);
  assert.match(why('trip-overspeed', 10), /不能小于“转速上限”（现在 12）/);
  assert.equal(why('trip-overspeed', 0), null, '0 leaves it to the firmware');
  assert.match(why('trip-overcurrent', 2.5), /要大于“电流矢量上限”（现在 2.5）/);
  assert.match(why('iq-limit', 2.6), /不能大于“电流矢量上限”/);
  assert.equal(why('velocity-limit', 50), null);
});

const second = (z, w) => { const d = w * Math.sqrt(1 - z * z); return (t) => 1 - Math.exp(-z * w * t) * (Math.cos(d * t) + ((z * w) / d) * Math.sin(d * t)); };
const peakOf = (z) => Math.exp((-Math.PI * z) / Math.sqrt(1 - z * z));

test('a damped second-order step reads back its overshoot, downwards as well, and even inside the band', () => {
  for (const z of [0.4, 0.72]) for (const height of [2, -2]) near(stepFigures(sampled((t) => 1 + height * second(z, 60)(t), 0.6, 0.001), { from: 1, to: 1 + height, at: 0, band: 0.2 }).share, peakOf(z), 2e-3);
});

test('ripple gives the overshoot an upper limit, and swinging out of the band leaves no settling time', () => {
  const ripple = (size) => sampled((t) => 1 - Math.exp(-t / 0.01) + size * Math.sin(2 * Math.PI * 9 * t), 1, 0.005);
  const small = stepFigures(ripple(0.02), { from: 0, to: 1, at: 0, band: 0.05 });
  assert.equal(small.atMost, true);
  assert.ok(small.settling < 0.06);
  const uneven = stepFigures(ripple(0.07), { from: 0, to: 1, at: 0, band: 0.05 });
  assert.ok(uneven.near > 0.12 && uneven.settling < 0.06, 'judged by its own ripple, and that band is told');
  const large = stepFigures(ripple(0.2), { from: 0, to: 1, at: 0, band: 0.05 });
  assert.deepEqual([large.settling, large.error, large.unsettled], [null, null, 'swinging']);
});

test('a loop that swings on is given its overshoot in full, never as noise', () => {
  const f = stepFigures(sampled((t) => 1 - Math.cos(2 * Math.PI * 12 * t), 0.6, 0.001), { from: 0, to: 1, at: 0, band: 0.05 });
  assert.deepEqual([f.settling, f.unsettled, f.atMost], [null, 'swinging', false]);
  near(f.share, 1, 0.02);
});

test('a slow overshoot is found however late it peaks', () => {
  const late = (t) => (1 - Math.exp(-t / 0.004)) + 0.2 * Math.exp(-(((t - 0.1) / 0.03) ** 2));
  near(stepFigures(sampled(late, 0.5, 0.0005), { from: 0, to: 1, at: 0, band: 0.05 }).share, 0.2, 0.005);
});

test('encoder noise neither delays the settling time nor passes for a large overshoot', () => {
  let seed = 7;
  const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.7; };
  const f = stepFigures(sampled((t) => 8 * (1 - Math.exp(-t / 0.016)) + noise(), 0.4, 0.0004), { from: 0, to: 8, at: 0, band: 0.4 });
  near(f.settling, 0.016 * Math.log(20), 0.01);
  assert.ok(f.atMost && f.share < 0.04, String(f.share));
});

test('a step that never arrives, rests outside the band, or is cut short says so', () => {
  const never = stepFigures(sampled(() => 0.2, 1, 0.005), { from: 0, to: 1, at: 0, band: 0.05 });
  assert.deepEqual([never.rise, never.overshoot, never.settling, never.unsettled], [null, null, null, 'away']);
  const beside = stepFigures(sampled((t) => 0.93 * (1 - Math.exp(-t / 0.02)), 1, 0.002), { from: 0, to: 1, at: 0, band: 0.05 });
  assert.equal(beside.unsettled, 'away');
  near(beside.error, -0.07, 1e-3);
  const cut = stepFigures(sampled((t) => 1 - Math.exp(-t / 0.4), 0.4, 0.001), { from: 0, to: 1, at: 0, band: 0.05 });
  assert.deepEqual([cut.settling, cut.unsettled, cut.error], [null, 'moving', null]);
  assert.equal(stepFigures(sampled(() => 0.9, 1, 0.005), { from: 0, to: 1, at: 0, band: 0.05 }), null);
});

test('a hole in the readings on the way is reported', () => {
  const points = sampled((t) => 1 - Math.exp(-t / 0.02), 0.5, 0.005).filter(([t]) => t < 0.01 || t > 0.045);
  near(stepFigures(points, { from: 0, to: 1, at: 0, band: 0.05 }).hole, 0.045, 0.006);
  assert.ok(spacing(points).gap < 0.03);
});

test('a speed trial is read from the encoder the firmware recorded, on the clock of the torque current', () => {
  const [periodS, at, tau] = [4e-4, 0.0212, 0.012];
  const angle = (t) => (t < at ? 0 : 8 * (t - at - tau * (1 - Math.exp(-(t - at) / tau))));
  const times = Array.from({ length: 1024 }, (_, i) => i * periodS);
  const record = { loop: 'velocity', size: 8, from: 0, targets: [[0, 8]], tables: {}, parameters: { 'runtime-direction': 1, 'gear-ratio': 1 }, fast: null,
    edge: { periodS, at: 0.0235, codes: times.map((t) => (Math.round((angle(t) / (2 * Math.PI)) * 65536) + 65000) % 65536), iq: times.map((t, i) => (t < at ? 0 : 0.03 * Math.exp(-(t - at) / tau)) + (i % 2 ? 1e-3 : -1e-3)) } };
  const { figures, points } = readTrial(record);
  near(figures.rise, tau * Math.log(9), 1.5e-3);
  near(figures.settling, tau * Math.log(20), 3e-3);
  assert.ok(points[0][0] < -0.015);
  assert.equal(readTrial(record).unsure, null);
  // The host could only bracket when the command arrived: within that the record decides.
  near(readTrial({ ...record, edge: { ...record.edge, earliest: 0.008, at: 0.12 } }).points[0][0], points[0][0], 1e-9);
  // A jump of the current outside it, from a cogging tooth, is not the start; what is not seen is said.
  const later = { ...record, edge: { ...record.edge, earliest: 0.03, at: 0.033 } };
  near(readTrial(later).unsure ?? 0, 0.007, 1e-9);
  const placed = readTrial({ ...record, loop: 'position', size: angle(0.4) });
  const last = placed.points.at(-1);
  near(last[1], (angle(last[0] + at) * 180) / Math.PI, 0.1);
});

test('every fault the firmware can report has a name, and only the ones it lets go offer to clear', () => {
  for (const code of faultNames(0xfffff)) {
    assert.equal(typeof faultHelp(code), 'string');
    if (canClear([code])) assert.notEqual(faultName(code), code, code);
  }
  const clearable = faultNames(0xfffff).filter((code) => canClear([code]));
  // protocol/README.md of the firmware: bit 0, bits 9 to 15, bit 16 and bits 17 to 19.
  assert.deepEqual(clearable, faultNames(0b1111_1111_1110_0000_0001));
});

test('every parameter has a name in both languages', () => {
  for (const p of JSON.parse(readFileSync(new URL('../data/parameters.json', import.meta.url))).parameters) {
    assert.ok(NAMES[p.name], p.name);
    assert.ok(englishName(p.name).length < 48, p.name);
  }
});

test('an exported file says where the numbers came from, and keeps holes empty', () => {
  const text = csvOf({ columns: ['t', 'velocity'], rows: [[0.5, 1], [0.6, null]], source: { kind: 'virtual', motor: '2804', commit: 'abc', uncommitted: true }, device: { firmware: '2.0.0', parameterTable: '0x1' }, at: 0, ending: 'stopped', targets: [[0.5, 5]] });
  assert.match(text, /Not evidence about hardware/);
  assert.match(text, /commit abc with uncommitted changes/);
  assert.ok(text.endsWith('t,velocity\n0.5,1\n0.6,\n'));
});

test('an angle is told within one turn, with the whole turns beside it', () => {
  assert.deepEqual(turned(3057.23), { angle: '177.2°', turns: '+8 圈' });
  assert.deepEqual(turned(-90), { angle: '270.0°', turns: '−1 圈' });
  assert.deepEqual(turned(359.99), { angle: '0.0°', turns: '+1 圈' });
  assert.deepEqual(turned(12), { angle: '12.0°', turns: '' });
});

test('a step no larger than the usual ripple gives no figures, and does not blame the loop', () => {
  const points = Array.from({ length: 800 }, (_, i) => { const t = i * 0.0005; return [t, 20 + (t < 0.02 ? 0 : 1 - Math.exp(-(t - 0.02) / 0.015)) + 0.2 * Math.sin(60 * t)]; });
  const f = stepFigures(points, { from: 20, to: 21, at: 0.02, band: stepBand('velocity', 1), noise: stepNoise('velocity', 20, 21) });
  assert.deepEqual([f.unsettled, f.rise, f.overshoot, f.settling], ['drowned', null, null, null]);
});

test('ripple with the period of the record’s tail is not taken for a motor still on its way', () => {
  for (let phase = 0; phase < 6.3; phase += 0.3) {
    const points = Array.from({ length: 1000 }, (_, i) => { const t = i * 0.0004; return [t, t < 0.02 ? 0 : 8 * (1 - Math.exp(-(t - 0.02) / 0.012)) + 0.28 * Math.sin((2 * Math.PI * t) / 0.112 + phase)]; });
    const f = stepFigures(points, { from: 0, to: 8, at: 0.02, band: stepBand('velocity', 8) });
    assert.equal(f.unsettled, null, `phase ${phase.toFixed(1)}`);
  }
});
