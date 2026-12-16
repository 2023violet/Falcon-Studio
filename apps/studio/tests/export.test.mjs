/**
 * Export builders are pure; the provenance/read-only wording is part of the
 * deliverable, so tests pin "mock, not device evidence" on every export.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedRuns } from '../src/session/seed-runs.js';
import { MockBench } from '../src/session/mock-bench.js';
import { deriveLoopGains, MOCK_PLANT } from '../src/session/sim.js';
import { buildCaptureCsv, buildRunExport, buildPlanExport, safeFileStem } from '../src/core/export.js';
import { setLang } from '../src/core/i18n.js';

const advance = (s, ms) => {
  let left = ms;
  while (left > 0) {
    const d = Math.min(50, left);
    s.tick(d);
    left -= d;
  }
};

test('capture CSV carries mock provenance, units and gap metadata with unbridged rows', () => {
  const s = new MockBench();
  s.arm();
  advance(s, 300);
  s.start();
  advance(s, 360);
  advance(s, 1500);
  s.startRecording();
  advance(s, 850);
  const { capture } = s.stopRecording();
  const csv = buildCaptureCsv(capture);
  const lines = csv.split('\r\n');
  assert.ok(lines[0].includes('evidence capture (CSV)'));
  assert.ok(lines.includes('# source=mock'));
  assert.ok(lines.some((l) => l.startsWith('# sample_rate_hz=100')));
  assert.ok(lines.some((l) => l.startsWith('# samples=')));
  assert.ok(lines.some((l) => l.startsWith('# gaps=0')));
  assert.ok(lines.some((l) => l.startsWith('# units: t=s, theta=rad, omega=rad/s, iq=A')));
  assert.ok(lines.some((l) => /not a measurement or device evidence/i.test(l)));
  const header = lines.find((l) => l.startsWith('source,t_s,theta_rad'));
  assert.ok(header.includes('omega_rad_s') && header.includes('fault_bits'));
  const rows = lines.filter((l) => l.startsWith('mock,'));
  assert.equal(rows.length, capture.samples.length);
  assert.ok(rows.length >= 80);
  const ts = rows.map((r) => Number(r.split(',')[1]));
  for (let i = 1; i < ts.length; i += 1) assert.ok(ts[i] > ts[i - 1], 'timestamps must strictly increase');
  assert.ok(Math.abs((ts[1] - ts[0]) - 0.01) < 1e-9);
});

test('capture CSV counts and preserves a real telemetry gap', () => {
  const s = new MockBench();
  s.arm();
  advance(s, 300);
  s.start();
  advance(s, 360);
  advance(s, 2000);
  s.startRecording();
  advance(s, 400);
  s.injectGap(180);
  advance(s, 500);
  const { capture } = s.stopRecording();
  assert.equal(capture.gapCount, 1);
  const csv = buildCaptureCsv(capture);
  assert.ok(csv.includes('# gaps=1'));
  const ts = csv.split('\r\n').filter((l) => l.startsWith('mock,')).map((r) => Number(r.split(',')[1]));
  const deltas = ts.slice(1).map((t, i) => t - ts[i]);
  assert.ok(Math.max(...deltas) > 0.1, 'gap must be visible as a timestamp jump, not bridged rows');
});

test('run export is explicitly Mock, includes story/changes/captures and never claims device evidence', () => {
  const seed = createSeedRuns({ now: Date.now() }).find((r) => r.id === 'R-041');
  const exp = buildRunExport(seed, null);
  assert.equal(exp.schema, 'falcon-studio.gen2.mock-run/1');
  assert.equal(exp.source.kind, 'mock');
  assert.match(exp.source.note, /No device, serial port or bridge was accessed\. Not device evidence\./);
  assert.equal(exp.run.id, 'R-041');
  assert.equal(exp.run.example, true);
  assert.equal(exp.run.kind, 'baseline');
  assert.equal(exp.captures.length, 1);
  assert.equal(exp.captures[0].mock, true);
  assert.equal(exp.captures[0].samples.length, 600);
  assert.equal(exp.story.length, 4);
  assert.ok(exp.story.every((e) => e.mock === true));
  const rows = exp.changes[0].changes;
  assert.equal(rows.length, 4);
  const kp = rows.find((c) => c.id === 69);
  assert.equal(kp.name, 'velocity-kp');
  assert.equal(kp.formatted, '0.016 A/(rad/s)');
});

test('live session exports carry captured samples and the generator that produced them', () => {
  const s = new MockBench();
  s.arm();
  advance(s, 300);
  s.start();
  advance(s, 360);
  advance(s, 1000);
  s.startRecording();
  advance(s, 800);
  s.stopRecording();
  const run = s.currentRun;
  const exp = buildRunExport(run, s);
  assert.equal(exp.run.id, 'R-042');
  assert.equal(exp.run.mock, true);
  assert.equal(exp.facts.outputAtExport, 'running');
  assert.equal(exp.facts.captures, 1);
  assert.ok(exp.captures[0].samples.length >= 79 && exp.captures[0].samples.length <= 82, `got ${exp.captures[0].samples.length}`);
  assert.equal(exp.source.parameterSnapshot?.total, 122);
  assert.equal(exp.source.firmware, '2.0.0');
  assert.equal(exp.source.protocol, 1);
});

test('plan export records authorization bounds, excluded high-speed guard and simulation-only notes', () => {
  const s = new MockBench();
  s.startPlan({ authorized: true });
  advance(s, 6200);
  assert.equal(s.planRun.status, 'done');
  const ev = s.planRun.result;
  const exp = buildPlanExport({
    session: s,
    evaluation: ev,
    changes: s.planRun.changes,
    authorized: true,
    status: 'done',
  });
  assert.equal(exp.schema, 'falcon-studio.gen2.mock-plan/1');
  assert.equal(exp.planId, 'P-014');
  assert.equal(exp.authorization.authorized, true);
  assert.equal(exp.authorization.stopOutsideScope, true);
  assert.deepEqual(exp.bounds.speedsRadS, [0.5, 1, 3, 6]);
  assert.ok(exp.bounds.excluded.includes('15 rad/s high-speed guard'));
  assert.equal(exp.evaluation.beforePass, 2);
  assert.equal(exp.evaluation.afterPass, 4);
  assert.equal(exp.evaluation.rows.length, 4);
  assert.ok(exp.notes.some((n) => /Simulation only/.test(n)));
  assert.ok(exp.notes.some((n) => /Board1/.test(n)));
  assert.equal(exp.changes.length, 4);
  const kp = exp.changes.find((c) => c.id === 69);
  assert.equal(kp.name, 'velocity-kp');
  assert.equal(kp.unit, 'A/(rad/s)');
});

test('export filenames are safe stems', () => {
  assert.equal(safeFileStem('falcon-R-042-mock-run'), 'falcon-R-042-mock-run');
  assert.equal(safeFileStem('falcon / P-014: plan'), 'falcon-P-014-plan');
  assert.equal(safeFileStem(''), 'export');
});
