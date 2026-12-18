/** Run archive: auto drafts, annotation revisions, local seal and retained history. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { MockBench } from '../src/session/mock-bench.js';
import { applyAnnotationEdit, buildAutoRecord, sealRecord } from '../src/core/run-archive.js';
import { buildCopySummary, buildReadableReport, computeManifestDigest, sha256Hex, verifyEvidenceManifest } from '../src/core/evidence.js';

const advance = (s, ms) => {
  let left = ms;
  while (left > 0) {
    const step = Math.min(50, left);
    s.tick(step);
    left -= step;
  }
};

const sessionWithCapture = (runId = 'R-046') => {
  const s = new MockBench({ runId });
  s.arm();
  advance(s, 300);
  s.start();
  advance(s, 400);
  s.startRecording();
  advance(s, 900);
  const res = s.stopRecording();
  assert.equal(res.ok, true);
  return s;
};

const NOW = Date.UTC(2026, 11, 18, 3, 0, 0);

const buildDraft = (runId = 'R-046', now = NOW) => {
  const session = sessionWithCapture(runId);
  const record = buildAutoRecord({ run: session.currentRun, session, now, reason: 'state' });
  return { session, record };
};

test('auto draft: deterministic Mock record with matching manifest digest, artifacts and no legal claim', () => {
  const a = buildDraft('R-046', NOW);
  const b = { record: buildAutoRecord({ run: a.session.currentRun, session: a.session, now: NOW, reason: 'state' }) };
  const r = a.record;
  assert.equal(r.schema, 'falcon-studio.gen2.local-run/1');
  assert.equal(r.id, 'R-046');
  assert.equal(r.revision, 1);
  assert.equal(r.status, 'draft');
  assert.deepEqual(r.history, []);
  assert.equal(r.createdAt, new Date(NOW).toISOString());
  assert.equal(r.manifest.schema, 'falcon-studio.gen2.evidence-manifest/1');
  assert.equal(r.manifest.record.revision, 1);
  assert.equal(r.manifest.record.status, 'draft');
  assert.equal(r.manifest.record.sealedHash, null);
  assert.equal(r.manifest.integrity.manifestSha256, computeManifestDigest(r.manifest));
  assert.equal(r.manifest.boundary.sourceKind, 'mock');
  assert.equal(r.manifest.boundary.realHardware, false);
  assert.equal(r.manifest.boundary.deviceWrites, false);
  assert.equal(r.manifest.boundary.cloudUpload, false);
  assert.match(r.manifest.boundary.notes.join(' '), /Mock/);
  const artifactIds = r.artifacts.map((x) => x.id);
  assert.deepEqual(artifactIds, ['run-export', 'capture-cap-R-046-1']);
  const verify = verifyEvidenceManifest(r.manifest, r.artifacts);
  assert.equal(verify.ok, true, JSON.stringify(verify.errors));
  assert.equal(verify.artifactResults.length, 2);
  assert.equal(r.manifest.artifacts.find((x) => x.role === 'run-export').sha256, sha256Hex(r.artifacts[0].text));
  assert.equal(JSON.stringify(a.record.manifest), JSON.stringify(b.record.manifest), 'same session state and time produce the same manifest');
});

test('annotation edit: always creates a new draft revision, keeps prior sealed revision, and never alters artifact bytes', () => {
  const { record: rev1 } = buildDraft('R-046', NOW);
  const captureId = rev1.run.captures[0].id;
  const rev2 = applyAnnotationEdit({
    record: rev1,
    captureId,
    view: { note: 'T1–T2 电流尖峰需复核', cursors: { a: 0.32, b: 0.7 }, cursorMode: true },
    now: NOW + 1000,
  });
  assert.equal(rev2.revision, 2);
  assert.equal(rev2.status, 'draft');
  assert.equal(rev2.history.length, 1);
  assert.equal(rev2.history[0].revision, 1);
  assert.equal(rev2.history[0].status, 'draft');
  assert.equal(rev2.annotations[captureId].note, 'T1–T2 电流尖峰需复核');
  assert.equal(rev2.annotations[captureId].cursorMode, true);
  assert.equal(rev2.manifest.record.revision, 2);
  assert.deepEqual(rev2.manifest.annotations[0].note, rev2.annotations[captureId].note);
  assert.equal(rev2.manifest.annotations[0].cursors.a, 0.32);
  assert.equal(rev2.manifest.annotations[0].cursors.b, 0.7);
  assert.notEqual(rev2.manifest.integrity.manifestSha256, rev1.manifest.integrity.manifestSha256);
  assert.deepEqual(rev2.artifacts.map((a) => [a.id, a.text]), rev1.artifacts.map((a) => [a.id, a.text]));
  assert.equal(verifyEvidenceManifest(rev2.manifest, rev2.artifacts).ok, true);
  assert.equal(rev2.manifest.integrity.manifestSha256, computeManifestDigest(rev2.manifest));
});

test('local seal: stamps sealedAt/hash without a self-referencing manifest field; re-sealing is idempotent', () => {
  const { record: rev1 } = buildDraft('R-046', NOW);
  const captureId = rev1.run.captures[0].id;
  const rev2 = applyAnnotationEdit({
    record: rev1,
    captureId,
    view: { note: 'T1–T2 电流尖峰需复核', cursors: { a: 0.32, b: 0.7 }, cursorMode: true },
    now: NOW + 1000,
  });
  const sealed = sealRecord(rev2, NOW + 2000);
  assert.equal(sealed.changed, true);
  const r = sealed.record;
  assert.equal(r.status, 'sealed');
  assert.equal(r.revision, 2);
  assert.equal(r.sealedAt, new Date(NOW + 2000).toISOString());
  assert.equal(r.manifest.record.status, 'sealed');
  assert.equal(r.manifest.record.sealedAt, r.sealedAt);
  assert.equal(r.manifest.record.sealedHash, null, 'manifest must not self-reference the seal hash');
  assert.equal(r.manifest.integrity.manifestSha256, r.sealedHash);
  assert.equal(r.manifest.integrity.manifestSha256, computeManifestDigest(r.manifest));
  assert.equal(verifyEvidenceManifest(r.manifest, r.artifacts).ok, true);
  const again = sealRecord(r, NOW + 3000);
  assert.equal(again.changed, false);
  assert.equal(again.record.sealedAt, r.sealedAt);
  assert.equal(again.record.sealedHash, r.sealedHash);
  assert.equal(again.record.revision, 2);
  const report = buildReadableReport(r.manifest, { lang: 'zh' });
  assert.match(report, /^# 证据可读报告 — R-046/m);
  assert.match(report, /修订 \| 2 · 本地已封存/);
  assert.match(report, /source\.kind = `mock`/);
  assert.match(report, /realHardware = `false`/);
  assert.match(report, /不是法律签署/);
  assert.match(report, /不替代 manifest/);
  assert.match(report, /T1–T2 电流尖峰需复核/);
  const summary = buildCopySummary(r.manifest, { lang: 'zh' });
  assert.match(summary, /Falcon Studio Gen 2 本地证据摘要（Mock/);
  assert.match(summary, /修订 2 · 本地已封存/);
  assert.match(summary, /封存摘要 [0-9a-f]{64}/);
  assert.match(summary, new RegExp(r.manifest.integrity.manifestSha256));
  assert.match(summary, /非真机/);
  assert.match(summary, /非法律签署/);
});

test('revision after seal: rev 3 is a draft that retains rev 1 draft and rev 2 sealed history with its own hashes', () => {
  const { record: rev1 } = buildDraft('R-046', NOW);
  const captureId = rev1.run.captures[0].id;
  const rev2 = applyAnnotationEdit({
    record: rev1,
    captureId,
    view: { note: 'T1–T2 电流尖峰需复核', cursors: { a: 0.32, b: 0.7 }, cursorMode: true },
    now: NOW + 1000,
  });
  const sealed = sealRecord(rev2, NOW + 2000).record;
  const rev3 = applyAnnotationEdit({
    record: sealed,
    captureId,
    view: { note: '封存后复核：T2 附近电流尖峰需复测', cursors: { a: 0.33, b: 0.66 }, cursorMode: true },
    now: NOW + 3000,
  });
  assert.equal(rev3.revision, 3);
  assert.equal(rev3.status, 'draft');
  assert.equal(rev3.sealedAt, null);
  assert.equal(rev3.sealedHash, null);
  assert.equal(rev3.history.length, 2);
  assert.deepEqual(rev3.history.map((h) => [h.revision, h.status]), [[1, 'draft'], [2, 'sealed']]);
  assert.equal(rev3.history[1].sealedHash, sealed.sealedHash);
  assert.equal(rev3.history[1].sealedHash, rev3.history[1].manifest.integrity.manifestSha256);
  assert.equal(rev3.history[0].sealedHash, null);
  assert.equal(rev3.manifest.record.revision, 3);
  assert.equal(rev3.manifest.record.status, 'draft');
  assert.equal(rev3.manifest.record.sealedHash, null);
  assert.equal(rev3.manifest.record.history.length, 2);
  assert.deepEqual(rev3.manifest.record.history.map((h) => [h.revision, h.status]), [[1, 'draft'], [2, 'sealed']]);
  assert.equal(rev3.manifest.annotations.length, 1);
  assert.equal(rev3.manifest.annotations[0].note, '封存后复核：T2 附近电流尖峰需复测');
  assert.equal(verifyEvidenceManifest(rev3.manifest, rev3.artifacts).ok, true);
  assert.deepEqual(rev3.artifacts.map((a) => [a.id, a.text]), rev1.artifacts.map((a) => [a.id, a.text]));
  assert.equal(rev3.artifacts.find((a) => a.id === 'plan-export'), undefined);
});

test('annotation clear: an empty view removes the annotation but still creates a new revision', () => {
  const { record: rev1 } = buildDraft('R-046', NOW);
  const captureId = rev1.run.captures[0].id;
  const rev2 = applyAnnotationEdit({
    record: rev1,
    captureId,
    view: { note: '暂时记录', cursors: { a: 0.1, b: 0.2 }, cursorMode: true },
    now: NOW + 1000,
  });
  const cleared = applyAnnotationEdit({ record: rev2, captureId, view: { note: '', cursors: { a: null, b: null }, cursorMode: false }, now: NOW + 2000 });
  assert.equal(cleared.revision, 3);
  assert.equal(cleared.annotations[captureId], undefined);
  assert.equal(cleared.manifest.annotations.length, 0);
  assert.equal(cleared.history.length, 2);
  assert.equal(cleared.manifest.record.revision, 3);
  assert.equal(verifyEvidenceManifest(cleared.manifest, cleared.artifacts).ok, true);
});
