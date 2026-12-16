/**
 * Deterministic simulation tests. Everything in this file is a MOCK model:
 * these numbers describe the design-preview plant, not Board1 hardware.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOCK_PLANT,
  deriveLoopGains,
  equivalentBandwidthHz,
  reviewBandFor,
  simulateTrace,
  analyzeSteady,
  evaluateGuardPlan,
  buildStageTrace,
  CALIBRATION_STAGE_MODEL,
  resolveGains,
} from '../src/session/sim.js';

const close = (actual, expected, eps = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${actual} ≈ ${expected} (±${eps})`);
};

const manual60 = {
  currentBandwidthHz: 150,
  velocityBandwidthHz: 0,
  velocityKp: 0.016114,
  velocityKi: 1.5187,
  positionKp: 47.12,
  iqLimit: 0.6,
  velocityLimitRadS: 12,
  commandLeaseUs: 100000,
  candidateBandwidthHz: 80,
};

test('80 Hz candidate gains follow the documented J/Kt derivation', () => {
  const g = deriveLoopGains({ currentBandwidthHz: 150, velocityBandwidthHz: 80, plant: MOCK_PLANT });
  close(g.velocityKp, 0.02148602975631608, 1e-15);
  close(g.velocityKi, 2.7000141294901714, 1e-14);
  close(g.positionKp, 47.12388980384689, 1e-14);
  close(g.currentKpD, 0.8482300164692441, 1e-15);
  close(g.currentKpQ, 0.895353906273091, 1e-15);
  close(g.currentKi, 3015.9289474462016, 1e-12);
});

test('the 60 Hz-equivalent manual gains identify as ~60 Hz and select manual gains', () => {
  close(equivalentBandwidthHz({ velocityKp: 0.016114 }), 59.99805523033159, 1e-9);
  const gains = resolveGains({ ...manual60 });
  close(gains.velocityKp, 0.016114, 1e-15);
  close(gains.velocityKi, 1.5187, 1e-15);
  close(gains.positionKp, 47.12, 1e-15);
});

test('review band is max(5% of speed, 0.1 rad/s) over a 2 s steady window', () => {
  close(reviewBandFor(0.5), 0.1);
  close(reviewBandFor(1), 0.1);
  close(reviewBandFor(3), 0.15);
  close(reviewBandFor(6), 0.3);
});

test('P-014 guard evaluation is Mock-only: 60 Hz passes 2/4, 80 Hz candidate passes 4/4', () => {
  const ev = evaluateGuardPlan({ config: { ...manual60 }, speeds: [0.5, 1, 3, 6], plant: MOCK_PLANT, duration: 6 });
  assert.equal(ev.total, 4);
  assert.equal(ev.beforePass, 2);
  assert.equal(ev.afterPass, 4);
  assert.equal(ev.candidateBandwidthHz, 80);
  assert.deepEqual(ev.rows.map((r) => r.speed), [0.5, 1, 3, 6]);
  assert.deepEqual(ev.rows.map((r) => r.before.pass), [true, true, false, false]);
  assert.deepEqual(ev.rows.map((r) => r.after.pass), [true, true, true, true]);
  assert.deepEqual(ev.rows.map((r) => Number(r.before.sigma.toFixed(3))), [0.05, 0.091, 0.241, 0.404]);
  assert.deepEqual(ev.rows.map((r) => Number(r.after.sigma.toFixed(3))), [0.029, 0.053, 0.145, 0.253]);
  for (const row of ev.rows) {
    assert.equal(row.before.pass, row.before.sigma <= row.band, `60 Hz ${row.speed} pass flag`);
    assert.equal(row.after.pass, row.after.sigma <= row.band, `80 Hz ${row.speed} pass flag`);
    assert.ok(row.before.sigma < row.after.sigma * 2, `80 Hz ${row.speed} should reduce ripple vs 60 Hz`);
    close(row.band, reviewBandFor(row.speed));
  }
  for (const row of ev.rows.filter((r) => r.speed >= 3)) {
    assert.ok(row.before.sigma > row.band, `60 Hz ${row.speed} rad/s expected over band`);
    assert.ok(row.after.sigma <= row.band, `80 Hz ${row.speed} rad/s expected within band`);
  }
});

test('simulateTrace is deterministic, 100 Hz, and samples start 10 ms apart', () => {
  const args = {
    mode: 'velocity',
    target: { omega: 3 },
    gains: resolveGains({ ...manual60 }),
    iqLimit: 0.6,
    velocityLimit: 12,
    plant: MOCK_PLANT,
    duration: 2,
  };
  const a = simulateTrace(args);
  const b = simulateTrace(args);
  assert.equal(a.length, 200);
  assert.deepEqual(a, b, 'same inputs must produce identical mock samples');
  for (let i = 1; i < a.length; i += 1) close(a[i].t - a[i - 1].t, 0.01, 1e-9);
  assert.ok(a.every((s) => s.valid === true && s.faultBits === 0 && Number.isFinite(s.omega) && Number.isFinite(s.iq)));
  const analysis = analyzeSteady(a, 3, { windowS: 2, band: 0.15 });
  assert.equal(analysis.samples, 200);
  assert.ok(Number.isFinite(analysis.sigma) && analysis.sigma > 0.1);
  assert.equal(analysis.pass, analysis.sigma <= 0.15);
});

test('calibration stage traces expose their stage lanes and durations', () => {
  assert.deepEqual(Object.keys(CALIBRATION_STAGE_MODEL), ['baseline', 'inertia', 'encoder', 'cogging']);
  const enc = buildStageTrace('encoder', { outcome: 'valid' });
  assert.equal(enc.stageId, 'encoder');
  close(enc.duration, 4.8);
  assert.equal(enc.samples.length, 481);
  assert.deepEqual(enc.lanes.map((l) => l.id), ['field', 'travel']);
  const cogBad = buildStageTrace('cogging', { outcome: 'inconsistent' });
  const cogGood = buildStageTrace('cogging', { outcome: 'valid' });
  assert.equal(cogBad.samples.length, 521);
  assert.equal(cogGood.samples.length, 521);
  assert.deepEqual(cogBad.lanes.map((l) => l.id), ['speed', 'iq']);
  assert.notDeepEqual(cogBad.samples, cogGood.samples, 'inconsistent scenario must differ from the valid trace');
});
