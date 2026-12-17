/** MockBench state-machine tests; receipts, faults and store state are Mock only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { MockBench } from '../src/session/mock-bench.js';
import { deriveLoopGains, MOCK_PLANT } from '../src/session/sim.js';

const advance = (s, ms) => {
  let left = ms;
  while (left > 0) {
    const d = Math.min(50, left);
    s.tick(d);
    left -= d;
  }
};

const runningAt = (extraMs = 0) => {
  const s = new MockBench();
  s.arm();
  advance(s, 300);
  assert.equal(s.effectiveOutput, 'armed');
  s.start();
  advance(s, 300);
  assert.equal(s.effectiveOutput, 'running');
  if (extraMs) advance(s, extraMs);
  return s;
};

const maxSampleGap = (samples) => {
  let max = 0;
  for (let i = 1; i < samples.length; i += 1) max = Math.max(max, samples[i].t - samples[i - 1].t);
  return max;
};

// ── sampling clock ──────────────────────────────────────────────────────────
test('uniform 100 Hz sampling: 50 ms ticks produce five distinct 10 ms samples', () => {
  const s = new MockBench();
  for (let i = 0; i < 20; i += 1) s.tick(50);
  assert.equal(s.liveSamples.length, 100);
  const ts = s.liveSamples.map((x) => x.t);
  assert.ok(Math.abs(ts[0] - 0.01) < 1e-9);
  assert.ok(Math.abs(ts.at(-1) - 1.0) < 1e-9);
  for (let i = 1; i < ts.length; i += 1) {
    assert.ok(ts[i] > ts[i - 1], 'timestamps must increase');
    assert.ok(Math.abs(ts[i] - ts[i - 1] - 0.01) < 1e-9, 'consecutive samples are 10 ms apart');
  }
  assert.equal(new Set(ts).size, ts.length, 'no duplicate timestamps');
});

test('sampling is independent of tick granularity (10 ms and 50 ms calls agree)', () => {
  const coarse = new MockBench();
  const fine = new MockBench();
  for (let i = 0; i < 20; i += 1) coarse.tick(50);
  for (let i = 0; i < 100; i += 1) fine.tick(10);
  assert.deepEqual(coarse.liveSamples.map((x) => x.t), fine.liveSamples.map((x) => x.t));
  assert.equal(coarse.liveSamples.length, fine.liveSamples.length);
  // one call with a large dt is clamped to 500 ms but still emits 50 uniform samples
  const bulk = new MockBench();
  bulk.tick(5000);
  assert.equal(bulk.clockMs, 500);
  assert.equal(bulk.liveSamples.length, 50);
  assert.ok(Math.abs(maxSampleGap(bulk.liveSamples) - 0.01) < 1e-9);
});

// ── output lifecycle ────────────────────────────────────────────────────────
test('ARM and START require explicit pending receipts; START is only valid after ARM', () => {
  const s = new MockBench();
  assert.equal(s.effectiveOutput, 'disabled');
  assert.equal(s.start().code, 'badState');
  assert.equal(s.stop().code, 'alreadyDisabled');
  assert.equal(s.arm().ok, true);
  assert.equal(s.pending?.action, 'arm');
  assert.equal(s.start().code, 'busy', 'cannot start while an ARM request is pending');
  assert.equal(s.effectiveOutput, 'disabled');
  advance(s, 300);
  assert.equal(s.pending, null);
  assert.equal(s.effectiveOutput, 'armed');
  assert.equal(s.start().ok, true);
  assert.equal(s.pending?.action, 'start');
  advance(s, 300);
  assert.equal(s.pending, null);
  assert.equal(s.effectiveOutput, 'running');
  assert.equal(s.arm().code, 'badState');
});

test('STOP supersedes a pending ARM request and leaves the output disabled', () => {
  const s = new MockBench();
  s.arm();
  advance(s, 50);
  assert.equal(s.pending?.action, 'arm');
  assert.equal(s.stop().ok, true);
  assert.equal(s.pending?.action, 'stop');
  advance(s, 360);
  assert.equal(s.pending, null);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.ok(s.arm().ok === true, 'the superseded ARM must not resolve later; a fresh ARM is required');
});

test('observation needs 2080 ms of steady run and is flagged bad at 3 rad/s', () => {
  const s = runningAt();
  advance(s, 1500);
  assert.equal(s.effectiveOutput, 'running');
  assert.equal(s.observation, null, 'not enough steady samples yet');
  advance(s, 700);
  assert.ok(s.observation, 'observation appears once 2.08 s is available');
  assert.equal(s.observation.severity, 'bad');
  assert.equal(s.observation.mock, true);
  assert.ok(Math.abs(s.observation.sigma - 0.242) < 0.012, `sigma ${s.observation.sigma}`);
  assert.ok(s.observation.sigma > s.observation.band, 'sigma above the 0.15 rad/s band');
  assert.ok(s.observation.pct > 5);
  assert.ok(s.observation.samples >= 180);
  assert.ok(Math.abs(s.observation.target - 3) < 1e-9);
});

test('STOP and a latched fault retire the live observation, so it is never shown as current', () => {
  const s = runningAt(2300);
  assert.equal(s.observation?.severity, 'bad');
  assert.equal(s.stop().ok, true);
  advance(s, 240);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.equal(s.observation, null, 'STOP clears the current observation');
  assert.ok(s.liveSamples.length > 0, 'the historical trace remains for review');

  s.arm();
  advance(s, 300);
  s.start();
  advance(s, 2600);
  assert.ok(s.observation, 'a fresh run produces a fresh observation');
  s.injectFault('overcurrent');
  assert.equal(s.effectiveOutput, 'fault');
  assert.equal(s.observation, null, 'fault latch clears the current observation');
  assert.equal(s.clearFault().ok, true);
  advance(s, 300);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.equal(s.observation, null, 'clearing the fault does not resurrect the old observation');
});

test('apply/save are blocked while output is active; STOP then apply then save walks the store sequence', () => {
  const s = runningAt();
  assert.equal(s.stageDraft(69, 0.02).ok, true);
  assert.equal(s.drafts.size, 1);
  assert.deepEqual(s.getChanges().map((c) => c.id), [69]);
  assert.deepEqual(s.applyDrafts(), { ok: false, code: 'outputActive' });
  assert.deepEqual(s.saveToDevice(), { ok: false, code: 'outputActive' });
  assert.equal(s.readback[69], 0.016114, 'RAM must be unchanged by a blocked apply');

  assert.equal(s.stop().ok, true);
  advance(s, 240);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.deepEqual(s.saveToDevice(), { ok: false, code: 'draftsPending' });
  const applied = s.applyDrafts();
  assert.equal(applied.ok, true);
  assert.equal(applied.changes.length, 1);
  assert.ok(Math.abs(s.readback[69] - 0.02) < 1e-12);
  assert.equal(s.drafts.size, 0);
  assert.equal(s.tuningUnsaved, true);
  assert.equal(s.tuningRevision, 15);
  assert.equal(s.readback[60], 15);
  assert.equal(s.readback[61], 2);

  const saved = s.saveToDevice();
  assert.equal(saved.ok, true);
  assert.equal(saved.seq, 16);
  assert.equal(s.saveSeq, 16);
  assert.equal(s.readback[50], 16);
  assert.equal(s.tuningUnsaved, false);
  assert.equal(s.calUnsaved, false);
  assert.equal(s.saveToDevice().code, 'noChanges');
});

test('velocity-bandwidth drafts derive the three loop gains and 80 Hz follows the pin', () => {
  const s = new MockBench();
  assert.equal(s.stageDraft(108, 80).ok, true);
  const changes = s.getChanges();
  assert.deepEqual(changes.map((c) => c.id), [69, 70, 71, 108]);
  const g = deriveLoopGains({ currentBandwidthHz: 150, velocityBandwidthHz: 80, plant: MOCK_PLANT });
  const byId = Object.fromEntries(changes.map((c) => [c.id, c]));
  assert.ok(Math.abs(byId[69].to - g.velocityKp) < 1e-15);
  assert.ok(Math.abs(byId[70].to - g.velocityKi) < 1e-15);
  assert.ok(Math.abs(byId[71].to - g.positionKp) < 1e-15);
  assert.equal(byId[108].to, 80);
  assert.ok(Math.abs(byId[69].from - 0.016114) < 1e-15);
  s.discardAllDrafts();
  assert.equal(s.getChanges().length, 0);
});

test('draft validation rejects blanks/read-only, clamps bounds and removes no-op drafts', () => {
  const s = new MockBench();
  assert.equal(s.stageDraft(18, 5).error, 'readonly');
  assert.equal(s.stageDraft(69, '').error, 'invalid');
  assert.equal(s.stageDraft(69, 'abc').error, 'invalid');
  const clamped = s.stageDraft(108, 500);
  assert.equal(clamped.ok, true);
  assert.equal(clamped.clamped, true);
  assert.equal(s.drafts.get(108), 100);
  s.discardAllDrafts();
  const same = s.stageDraft(69, 0.016114);
  assert.equal(same.noChange, true);
  assert.equal(s.drafts.has(69), false);
});

// ── plan P-014 ──────────────────────────────────────────────────────────────
test('P-014 requires authorization and no pending drafts; 80 Hz completes 4/4 on the Mock model', () => {
  const s = new MockBench();
  assert.deepEqual(s.startPlan(), { ok: false, code: 'notAuthorized' });
  s.stageDraft(108, 60);
  assert.equal(s.startPlan({ authorized: true }).code, 'draftsPending');
  s.discardAllDrafts();
  const started = s.startPlan({ authorized: true });
  assert.equal(started.ok, true);
  assert.equal(s.planRun.status, 'running');
  advance(s, 1000);
  assert.equal(s.planRun.status, 'running');
  assert.equal(s.planRun.stepIndex, 1);
  assert.equal(s.effectiveOutput, 'running');
  advance(s, 5000);
  assert.equal(s.planRun.status, 'done');
  assert.equal(s.planRun.applied, true);
  assert.equal(s.planRun.result.beforePass, 2);
  assert.equal(s.planRun.result.afterPass, 4);
  assert.equal(s.planRun.changes.length, 4);
  assert.equal(s.config.velocityBandwidthHz, 80);
  assert.ok(Math.abs(s.config.velocityKp - 0.02148602975631608) < 1e-15);
  assert.ok(Math.abs(s.config.velocityKi - 2.7000141294901714) < 1e-14);
  assert.ok(Math.abs(s.config.positionKp - 47.12388980384689) < 1e-14);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.equal(s.mode, 'velocity');
  assert.equal(s.targets.velocity.omega, 3);
  assert.equal(s.tuningUnsaved, true);
  assert.equal(s.saveSeq, 15, 'plan never saves');
  assert.equal(s.fault, null);
  assert.equal(s.observation, null);
});

test('operator STOP cancels P-014 before apply, keeps 60 Hz RAM and leaves output disabled', () => {
  const s = runningAt(600);
  assert.equal(s.startPlan({ authorized: true }).ok, true);
  advance(s, 700);
  assert.equal(s.planRun.status, 'running');
  assert.equal(s.planRun.stepIndex, 1);
  const res = s.stop();
  assert.equal(res.ok, true);
  assert.equal(res.code, 'planStopped');
  assert.equal(s.planRun.status, 'cancelled');
  assert.equal(s.planRun.applied, false);
  assert.equal(s.config.velocityBandwidthHz, 0);
  assert.ok(Math.abs(s.config.velocityKp - 0.016114) < 1e-15);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.equal(s.targets.velocity.omega, 3);
  assert.equal(s.tuningUnsaved, false);
  assert.equal(s.saveSeq, 15);
});

test('P-014 baseline follows the configured bandwidth: manual ~60 Hz first, an applied 80 Hz rerun writes nothing', () => {
  const s = new MockBench();
  s.startPlan({ authorized: true });
  const first = s.planRun;
  assert.ok(Math.abs(first.baselineBandwidthHz - 60) < 0.01, `manual baseline ${first.baselineBandwidthHz}`);
  assert.equal(first.candidateBandwidthHz, 80);
  assert.equal(first.evaluation.beforePass, 2);
  assert.equal(first.evaluation.afterPass, 4);
  const six = first.evaluation.rows.find((r) => r.speed === 6);
  assert.equal(six.before.pass, false);
  assert.equal(six.after.pass, true);
  advance(s, 6200);
  assert.equal(first.status, 'done');
  assert.equal(first.applied, true);
  assert.equal(first.changes.length, 4);
  assert.equal(s.config.velocityBandwidthHz, 80);
  assert.equal(s.tuningUnsaved, true);
  const firstDone = s.currentRun.events.filter((e) => e.titleKey === 'ev.planDone').at(-1);
  assert.equal(firstDone.detailKey, 'ev.planDoneD');
  assert.equal(s.saveToDevice().ok, true);
  assert.equal(s.saveSeq, 16);
  assert.equal(s.tuningUnsaved, false);

  // Rerun at an already applied 80 Hz: same-config comparison, no RAM write.
  s.startPlan({ authorized: true });
  const second = s.planRun;
  assert.equal(second.baselineBandwidthHz, 80);
  assert.equal(second.candidateBandwidthHz, 80);
  assert.equal(second.evaluation.beforePass, 4);
  assert.equal(second.evaluation.afterPass, 4);
  advance(s, 6200);
  assert.equal(second.status, 'done');
  assert.equal(second.applied, false);
  assert.equal(second.alreadyAtCandidate, true);
  assert.equal(second.error, null, 'already at candidate is not an apply failure');
  assert.equal(second.changes.length, 0);
  assert.equal(s.config.velocityBandwidthHz, 80);
  assert.equal(s.tuningUnsaved, false);
  assert.equal(s.saveSeq, 16);
  const secondDone = s.currentRun.events.filter((e) => e.titleKey === 'ev.planDone').at(-1);
  assert.equal(secondDone.detailKey, 'ev.planDoneNoChangeD');
  assert.equal(secondDone.detailVars.cand, 80);
  const endTraffic = s.currentRun.traffic.filter((x) => x.name === 'PARAM_READ_BATCH').at(-1);
  assert.match(endTraffic.note, /plan end · no RAM write by plan/);
});

test('operator STOP after P-014 apply keeps the 80 Hz RAM change, marks it unsaved and explains cancelledAfter', () => {
  const s = new MockBench();
  s.startPlan({ authorized: true });
  advance(s, 3000);
  assert.equal(s.planRun.status, 'running');
  assert.equal(s.planRun.applied, true);
  assert.equal(s.planRun.changes.length, 4);
  assert.equal(s.config.velocityBandwidthHz, 80);
  assert.equal(s.tuningUnsaved, true);
  const res = s.stop();
  assert.equal(res.ok, true);
  assert.equal(res.code, 'planStopped');
  assert.equal(s.planRun.status, 'cancelled');
  assert.equal(s.planRun.cancelReason, 'stop');
  assert.equal(s.planRun.applied, true);
  assert.equal(s.config.velocityBandwidthHz, 80);
  assert.equal(s.tuningUnsaved, true);
  assert.equal(s.saveSeq, 15);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.equal(s.targets.velocity.omega, 3);
  const cancelEv = s.currentRun.events.filter((e) => e.titleKey === 'ev.planCancel').at(-1);
  assert.equal(cancelEv.detailKey, 'plan.cancelledAfter');
  assert.equal(cancelEv.detailVars.cand, 80);
  advance(s, 800);
  assert.equal(s.planRun.status, 'cancelled');
  assert.equal(s.effectiveOutput, 'disabled');
});

test('a stopped plan can be dismissed for a fresh authorisation while a running plan cannot', () => {
  const s = new MockBench();
  assert.equal(s.startPlan({ authorized: true }).ok, true);
  assert.equal(s.clearPlanRun().code, 'busy');
  assert.equal(s.planRun.status, 'running');
  advance(s, 3000);
  assert.equal(s.planRun.applied, true);
  assert.equal(s.stop().ok, true);
  assert.equal(s.planRun.status, 'cancelled');
  const cleared = s.clearPlanRun();
  assert.equal(cleared.ok, true);
  assert.equal(s.planRun, null);
  assert.equal(s.config.velocityBandwidthHz, 80);
  assert.equal(s.tuningUnsaved, true);
  assert.equal(s.startPlan().code, 'notAuthorized');
  assert.equal(s.startPlan({ authorized: true }).ok, true);
  assert.equal(s.planRun.baselineBandwidthHz, 80);
  assert.equal(s.planRun.candidateBandwidthHz, 80);
});

test('a fault after P-014 apply keeps the 80 Hz RAM change, latches fault and escapes only via clear', () => {
  const s = new MockBench();
  s.startPlan({ authorized: true });
  advance(s, 3000);
  assert.equal(s.planRun.applied, true);
  s.injectFault('overcurrent');
  assert.equal(s.planRun.status, 'cancelled');
  assert.equal(s.planRun.applied, true);
  assert.equal(s.planRun.cancelReason, 'fault');
  assert.equal(s.effectiveOutput, 'fault');
  assert.equal(s.config.velocityBandwidthHz, 80);
  assert.equal(s.tuningUnsaved, true);
  assert.equal(s.saveSeq, 15);
  const cancelEv = s.currentRun.events.filter((e) => e.titleKey === 'ev.planCancel').at(-1);
  assert.equal(cancelEv.detailKey, 'plan.cancelledAfter');
  assert.equal(s.clearFault().ok, true);
  advance(s, 400);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.equal(s.config.velocityBandwidthHz, 80);
  assert.equal(s.planRun.status, 'cancelled');
});

test('reconnect during P-014 cancels it, keeps RAM readback, bumps generation and never resumes motion', () => {
  const s = new MockBench();
  s.startPlan({ authorized: true });
  advance(s, 3000);
  assert.equal(s.planRun.applied, true);
  const gen = s.connection.generation;
  assert.equal(s.reconnect().ok, true);
  assert.equal(s.planRun.status, 'cancelled');
  assert.equal(s.planRun.cancelReason, 'reconnect');
  assert.equal(s.planRun.applied, true);
  assert.equal(s.config.velocityBandwidthHz, 80);
  assert.equal(s.pending?.action, 'reconnect');
  advance(s, 600);
  assert.equal(s.pending, null);
  assert.equal(s.connection.generation, gen + 1);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.equal(s.targets.velocity.omega, 3);
  assert.equal(s.config.velocityBandwidthHz, 80);
  advance(s, 1000);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.equal(s.planRun.status, 'cancelled');
});

test('a fault during P-014 cancels the plan and latches protection; clearing restores disabled only', () => {
  const s = new MockBench();
  s.startPlan({ authorized: true });
  advance(s, 1000);
  assert.equal(s.planRun.status, 'running');
  s.injectFault('overcurrent');
  assert.equal(s.planRun.status, 'cancelled');
  assert.equal(s.planRun.cancelReason, 'fault');
  assert.equal(s.planRun.applied, false);
  assert.equal(s.effectiveOutput, 'fault');
  assert.equal(s.config.velocityBandwidthHz, 0);
  assert.equal(s.arm().code, 'faultBlocked');
  assert.equal(s.stop().code, 'faultLatched');
  assert.equal(s.startPlan({ authorized: true }).code, 'faultBlocked');
  assert.equal(s.clearFault().ok, true);
  advance(s, 300);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.equal(s.fault, null);
  assert.equal(s.canStartCalibration('encoder').ok, true);
});

// ── calibration ─────────────────────────────────────────────────────────────
test('CAL-9 encoder linearization requires shaft confirmation, writes RAM and stages a save', () => {
  const s = new MockBench();
  assert.equal(s.startCalibration('encoder', { shaftClear: false }).code, 'shaftNotConfirmed');
  assert.equal(s.startCalibration('baseline', { shaftClear: true }).code, 'notRunnable');
  assert.equal(s.startCalibration('encoder', { shaftClear: true }).ok, true);
  advance(s, 1000);
  assert.equal(s.calibration.state, 'running');
  assert.ok(s.calibration.elapsed >= 0.9 && s.calibration.elapsed <= 1.1);
  assert.equal(s.arm().code, 'busy');
  assert.equal(s.canStartCalibration('cogging').code, 'busy');
  assert.equal(s.startCalibration('encoder', { shaftClear: true }).code, 'busy');
  advance(s, 4000);
  assert.equal(s.calibration.state, 'idle');
  assert.equal(s.calStages.encoder.status, 'done');
  assert.equal(s.calStages.encoder.result.status, 'VALID');
  assert.equal(s.calStages.encoder.result.consistency, 0.88);
  assert.equal(s.calStages.encoder.result.knots, 128);
  assert.equal(s.readback[157], 1);
  assert.equal(s.readback[158], 1);
  assert.equal(s.calUnsaved, true);
  assert.equal(s.saveSeq, 15);
  const save = s.saveToDevice();
  assert.equal(save.ok, true);
  assert.equal(save.seq, 16);
  assert.equal(s.calUnsaved, false);
  assert.ok(s.currentRun.changes.some((g) => g.source === 'calibration'));
});

test('STOP aborts a running calibration without a result or a staged save', () => {
  const s = new MockBench();
  s.startCalibration('encoder', { shaftClear: true });
  advance(s, 500);
  assert.equal(s.calibration.state, 'running');
  const res = s.stop();
  assert.equal(res.ok, true);
  assert.equal(res.abortedCalibration, true);
  assert.equal(s.calibration.state, 'idle');
  assert.equal(s.calStages.encoder.status, 'ready');
  assert.equal(s.calStages.encoder.result, null);
  assert.equal(s.calUnsaved, false);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.equal(s.calLastCancelled, 'encoder');
  assert.ok(s.currentRun.events.some((e) => e.titleKey === 'ev.calCancelled'), 'cancelled calibration event recorded');
  assert.ok(s.currentRun.traffic.some((x) => x.name === 'CALIBRATE_ABORT'), 'CALIBRATE_ABORT traffic recorded');
  advance(s, 500);
  assert.equal(s.calibration.state, 'idle');
  assert.equal(s.calStages.encoder.status, 'ready');
});

test('reconnect during a first CAL-9 run aborts it and restores a ready stage with no save', () => {
  const s = new MockBench();
  assert.equal(s.startCalibration('encoder', { shaftClear: true }).ok, true);
  advance(s, 600);
  assert.equal(s.calibration.state, 'running');
  const gen = s.connection.generation;
  assert.equal(s.reconnect().ok, true);
  advance(s, 600);
  assert.equal(s.pending, null);
  assert.equal(s.connection.generation, gen + 1);
  assert.equal(s.calibration.state, 'idle');
  assert.equal(s.calStages.encoder.status, 'ready');
  assert.equal(s.calStages.encoder.result, null);
  assert.equal(s.calLastCancelled, 'encoder');
  assert.equal(s.calUnsaved, false);
  assert.equal(s.calSavedSeq, null);
  assert.equal(s.saveSeq, 15);
  assert.equal(s.effectiveOutput, 'disabled');
  const ev = s.currentRun.events.filter((e) => e.titleKey === 'ev.calCancelled').at(-1);
  assert.ok(ev, 'cancelled calibration event recorded');
  assert.equal(ev.ids.stageId, 'encoder');
  assert.ok(s.currentRun.traffic.some((x) => x.name === 'CALIBRATE_ABORT' && /drive stopped/.test(x.note)));
  advance(s, 500);
  assert.equal(s.calibration.state, 'idle');
  assert.equal(s.calStages.encoder.status, 'ready');
});

test('cancelling a CAL-9 rerun with STOP restores the previous unsaved result', () => {
  const s = new MockBench();
  assert.equal(s.startCalibration('encoder', { shaftClear: true }).ok, true);
  advance(s, 5200);
  const first = s.calStages.encoder.result;
  assert.equal(s.calStages.encoder.status, 'done');
  assert.equal(first.status, 'VALID');
  assert.equal(s.calUnsaved, true);
  assert.equal(s.calSavedSeq, null);
  assert.equal(s.startCalibration('encoder', { shaftClear: true }).ok, true);
  assert.equal(s.calStages.encoder.status, 'running');
  assert.equal(s.calStages.encoder.result, null);
  advance(s, 600);
  const res = s.stop();
  assert.equal(res.abortedCalibration, true);
  assert.equal(s.calStages.encoder.status, 'done');
  assert.deepEqual(s.calStages.encoder.result, first);
  assert.equal(s.calUnsaved, true);
  assert.equal(s.calSavedSeq, null);
  assert.equal(s.saveSeq, 15);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.equal(s.calLastCancelled, 'encoder');
});

test('a reconnect-cancelled CAL-9 rerun restores the saved prior table; a later success stages a fresh unsaved result', () => {
  const s = new MockBench();
  assert.equal(s.startCalibration('encoder', { shaftClear: true }).ok, true);
  advance(s, 5200);
  const first = s.calStages.encoder.result;
  assert.equal(s.calStages.encoder.status, 'done');
  assert.equal(first.consistency, 0.88);
  assert.equal(first.knots, 128);
  assert.equal(s.saveToDevice().ok, true);
  assert.equal(s.saveSeq, 16);
  assert.equal(s.calSavedSeq, 16);
  assert.equal(s.calUnsaved, false);
  // Rerun and reconnect mid-flight: previous table and its saved status return.
  assert.equal(s.startCalibration('encoder', { shaftClear: true }).ok, true);
  assert.equal(s.calStages.encoder.status, 'running');
  assert.equal(s.calStages.encoder.result, null);
  advance(s, 600);
  const gen = s.connection.generation;
  assert.equal(s.reconnect().ok, true);
  advance(s, 600);
  assert.equal(s.connection.generation, gen + 1);
  assert.equal(s.calibration.state, 'idle');
  assert.equal(s.calStages.encoder.status, 'done');
  assert.equal(s.calStages.encoder.result, first);
  assert.equal(s.calLastCancelled, 'encoder');
  assert.equal(s.calSavedSeq, 16);
  assert.equal(s.calUnsaved, false);
  assert.equal(s.saveSeq, 16);
  // A fresh success replaces the visible result and is unsaved again.
  assert.equal(s.startCalibration('encoder', { shaftClear: true }).ok, true);
  advance(s, 5200);
  assert.equal(s.calStages.encoder.status, 'done');
  assert.notEqual(s.calStages.encoder.result, first);
  assert.equal(s.calUnsaved, true);
  assert.equal(s.calSavedSeq, null);
  assert.equal(s.saveSeq, 16);
  assert.equal(s.saveToDevice().ok, true);
  assert.equal(s.saveSeq, 17);
  assert.equal(s.calSavedSeq, 17);
  assert.equal(s.calUnsaved, false);
});

test('CAL-8 flagged inconsistent is refused: 0.49 consistency, old table kept, no staged save', () => {
  const s = new MockBench();
  s.setCalScenario('cogging', 'inconsistent');
  assert.equal(s.startCalibration('cogging', { shaftClear: true }).ok, true);
  advance(s, 5400);
  assert.equal(s.calStages.cogging.status, 'failed');
  const r = s.calStages.cogging.result;
  assert.equal(r.status, 'INCONSISTENT');
  assert.equal(r.code, 3);
  assert.equal(r.consistency, 0.49);
  assert.equal(r.peak, 0.0445);
  assert.equal(r.rms, 0.0133);
  assert.equal(r.friction, 0.0292);
  assert.equal(r.table, 'previous-kept');
  assert.equal(s.readback[152], 3);
  assert.equal(s.readback[153], 0.0445);
  assert.equal(s.readback[154], 0.0133);
  assert.equal(s.readback[155], 0.0292);
  assert.equal(s.readback[156], 0.49);
  assert.equal(s.calUnsaved, false, 'a refused table is not a saveable result');
  assert.deepEqual(s.saveToDevice(), { ok: false, code: 'noChanges' });
  assert.equal(s.saveSeq, 15);
});

test('CAL-8 valid Mock scenario (default) passes with 0.82 consistency and stages a save', () => {
  const s = new MockBench();
  assert.equal(s.startCalibration('cogging', { shaftClear: true }).ok, true);
  advance(s, 5400);
  assert.equal(s.calStages.cogging.status, 'done');
  assert.equal(s.calStages.cogging.result.status, 'VALID');
  assert.equal(s.calStages.cogging.result.consistency, 0.82);
  assert.equal(s.calStages.cogging.result.table, 'valid');
  assert.equal(s.calUnsaved, true);
  assert.equal(s.saveToDevice().ok, true);
  assert.equal(s.saveSeq, 16);
});

test('calibration preconditions reject active output and running plans', () => {
  const running = runningAt();
  const res = running.startCalibration('encoder', { shaftClear: true });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'precondition');
  assert.deepEqual(res.failed, ['output']);
  const planned = new MockBench();
  planned.startPlan({ authorized: true });
  assert.equal(planned.startCalibration('encoder', { shaftClear: true }).code, 'busy');
  assert.equal(planned.canStartCalibration('cogging').code, 'busy');
});

// ── gaps, reconnect, capture ────────────────────────────────────────────────
test('a 180 ms telemetry gap removes samples without a fault and keeps the steady observation', () => {
  const s = runningAt(2500);
  assert.equal(s.observation?.severity, 'bad');
  const before = s.liveSamples.length;
  s.injectGap(180);
  advance(s, 600);
  const gap = maxSampleGap(s.liveSamples);
  assert.ok(Math.abs(gap - 0.18) < 1e-9, `max gap ${gap}`);
  assert.equal(s.fault, null);
  assert.equal(s.effectiveOutput, 'running');
  assert.equal(s.observation?.severity, 'bad');
  // 600 ms at 100 Hz would be 60 samples; ~18 fall inside the gap instead.
  const added = s.liveSamples.length - before;
  assert.ok(added >= 40 && added <= 44, `added ${added} samples across the gap`);
  assert.ok(s.liveSamples.every((x, i, a) => i === 0 || x.t > a[i - 1].t));
});

test('reconnect builds a new generation and never resumes motion; sampling restarts cleanly', () => {
  const s = runningAt(600);
  const gen = s.connection.generation;
  const sessionId = s.connection.sessionId;
  const samplesBefore = s.liveSamples.length;
  assert.equal(s.reconnect().ok, true);
  advance(s, 300);
  assert.equal(s.pending?.action, 'reconnect');
  assert.equal(s.liveSamples.length, samplesBefore, 'no host-visible samples while reconnecting');
  advance(s, 400);
  assert.equal(s.pending, null);
  assert.equal(s.connection.generation, gen + 1);
  assert.equal(s.connection.sessionId, sessionId + 1);
  assert.equal(s.effectiveOutput, 'disabled');
  assert.equal(s.fault, null);
  assert.ok(s.liveSamples.length > 0 && s.liveSamples.length <= 20);
  assert.ok(s.liveSamples[0].t > 1.75 && s.liveSamples[0].t < 1.9, `new samples restart near reconnect (${s.liveSamples[0].t})`);
  assert.ok(Math.abs(maxSampleGap(s.liveSamples) - 0.01) < 1e-9);
  advance(s, 1000);
  assert.equal(s.effectiveOutput, 'disabled', 'no hidden auto-resume after reconnect');
  assert.equal(s.targets.velocity.omega, 3);
});

test('recording captures the recent monotonic samples; a gap is counted, not bridged', () => {
  const s = runningAt(1000);
  assert.equal(s.startRecording().ok, true);
  advance(s, 400);
  s.injectGap(180);
  advance(s, 500);
  const res = s.stopRecording();
  assert.equal(res.ok, true);
  const cap = res.capture;
  assert.equal(cap.id, 'cap-R-042-1');
  assert.equal(cap.sampleRate, 100);
  assert.equal(cap.gapCount, 1);
  assert.ok(cap.samples.length >= 70 && cap.samples.length <= 76, `samples ${cap.samples.length}`);
  assert.ok(Math.abs(maxSampleGap(cap.samples) - 0.18) < 1e-9);
  assert.ok(cap.duration >= 0.8 && cap.duration <= 1.0);
  assert.equal(s.currentRun.captures.length, 1);
  assert.equal(s.recording, null);
  assert.equal(s.stopRecording().code, 'notRecording');
});

// ── dossier snapshot ────────────────────────────────────────────────────────
test('dossier snapshot pins 122 params, fingerprint, firmware, Mock provenance and store state', () => {
  const s = new MockBench();
  const snap = s.dossierSnapshot();
  assert.equal(snap.mock, true);
  assert.match(snap.source, /Mock/);
  assert.equal(snap.output, 'disabled');
  assert.equal(snap.fault, null);
  assert.equal(snap.store.sequence, 15);
  assert.equal(snap.store.restored, true);
  assert.equal(snap.tuning.manual, true);
  assert.equal(snap.parameters.total, 122);
  assert.equal(snap.parameters.schema, 1);
  assert.equal(snap.parameters.fingerprint, '0xCD9961E4');
  assert.equal(snap.parameters.snapshot.shortCommit, 'f528d65');
  assert.equal(snap.device.firmware, '2.0.0');
  assert.equal(snap.device.protocol, 1);
  assert.deepEqual(snap.calibration.statuses, { baseline: 'done', inertia: 'done', encoder: 'ready', cogging: 'ready' });
  assert.equal(snap.calibration.unsaved, false);
});
