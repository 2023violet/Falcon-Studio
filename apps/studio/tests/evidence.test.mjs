/** Evidence primitives: canonical JSON, SHA-256, manifest verification and readables. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { MockBench } from '../src/session/mock-bench.js';
import { applyAnnotationEdit, buildAutoRecord, sealRecord } from '../src/core/run-archive.js';
import {
  buildCopySummary,
  buildReadableReport,
  canonicalJson,
  computeManifestDigest,
  finalizeManifest,
  sha256Hex,
  sha256Text,
  shortHash,
  utf8Bytes,
  verifyEvidenceManifest,
} from '../src/core/evidence.js';

const advance = (s, ms) => {
  let left = ms;
  while (left > 0) {
    const step = Math.min(50, left);
    s.tick(step);
    left -= step;
  }
};

const NOW = Date.UTC(2026, 11, 18, 3, 0, 0);

const buildDraft = (runId = 'R-046', now = NOW) => {
  const s = new MockBench({ runId });
  s.arm();
  advance(s, 300);
  s.start();
  advance(s, 400);
  s.startRecording();
  advance(s, 900);
  assert.equal(s.stopRecording().ok, true);
  return buildAutoRecord({ run: s.currentRun, session: s, now, reason: 'state' });
};

test('canonicalJson: sorts object keys, keeps array order and omits undefined members', () => {
  assert.equal(canonicalJson({ b: 1, a: [3, { z: true, y: null }], c: undefined, s: 'x' }), '{"a":[3,{"y":null,"z":true}],"b":1,"s":"x"}');
  assert.equal(canonicalJson({ nested: { b: 2, a: 1 } }), '{"nested":{"a":1,"b":2}}');
  assert.equal(canonicalJson([undefined, 1, 'a']), '[null,1,"a"]');
  assert.equal(canonicalJson(Number.NaN), 'null');
  assert.equal(canonicalJson(-0), '0');
  assert.equal(canonicalJson('中文'), '"中文"');
  assert.equal(canonicalJson(null), 'null');
  assert.equal(canonicalJson(undefined), 'null');
});

test('sha256Hex: matches known vectors over UTF-8 text and bytes', () => {
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('中文'), sha256Hex(utf8Bytes('中文')));
  assert.equal(sha256Text('abc'), sha256Hex('abc'));
  assert.equal(utf8Bytes('中文').length, 6);
  assert.equal(shortHash('abcdef0123456789', 12), 'abcdef012345');
});

test('manifest digest: covers all non-integrity members, is stable and changes when content changes', () => {
  const record = buildDraft();
  const manifest = record.manifest;
  const digest = manifest.integrity.manifestSha256;
  assert.equal(digest, computeManifestDigest(manifest));
  assert.equal(computeManifestDigest({ ...manifest, integrity: undefined }), digest);
  const reordered = Object.fromEntries(Object.entries(manifest).reverse());
  assert.equal(computeManifestDigest(reordered), digest, 'property order must not affect the digest');
  assert.notEqual(computeManifestDigest({ ...manifest, generatedAt: '2000-01-01T00:00:00.000Z' }), digest);
  const reFinal = finalizeManifest(manifest);
  assert.equal(reFinal.integrity.manifestSha256, digest);
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.match(sha256Hex('stable-key-json-v1'), /^[0-9a-f]{64}$/);
});

test('manifest verification: healthy record and artifact bytes verify; tampering is rejected', () => {
  const record = buildDraft();
  const manifest = record.manifest;
  const artifacts = record.artifacts;
  const good = verifyEvidenceManifest(manifest, artifacts);
  assert.equal(good.ok, true, JSON.stringify(good.errors));
  assert.equal(good.manifestSha256, manifest.integrity.manifestSha256);
  assert.equal(good.recomputed, good.manifestSha256);
  assert.deepEqual(good.artifactResults.map((a) => a.id), ['run-export', 'capture-cap-R-046-1']);
  assert.equal(good.artifactResults.every((a) => a.ok), true);

  const tamperedDigest = { ...manifest, integrity: { ...manifest.integrity, manifestSha256: '0'.repeat(64) } };
  const badDigest = verifyEvidenceManifest(tamperedDigest, artifacts);
  assert.equal(badDigest.ok, false);
  assert.ok(badDigest.errors.includes('manifest digest mismatch'));

  const tamperedBody = { ...manifest, generatedAt: '2000-01-01T00:00:00.000Z' };
  assert.equal(verifyEvidenceManifest(tamperedBody, artifacts).ok, false, 'body change without digest update fails');
  assert.equal(verifyEvidenceManifest(finalizeManifest(tamperedBody), artifacts).ok, true, 're-finalizing a structural manifest is consistent');

  const tamperedArtifacts = artifacts.map((a) => (a.id === 'run-export' ? { ...a, text: `${a.text} ` } : a));
  const badArtifact = verifyEvidenceManifest(manifest, tamperedArtifacts);
  assert.equal(badArtifact.ok, false);
  assert.ok(badArtifact.errors.includes('artifact hash/bytes mismatch'));
  assert.equal(badArtifact.artifactResults.find((a) => a.id === 'run-export').ok, false);

  const missing = verifyEvidenceManifest(manifest, artifacts.slice(1));
  assert.equal(missing.ok, false);
  assert.equal(missing.artifactResults.find((a) => a.id === 'run-export').ok, false);

  const extra = verifyEvidenceManifest(manifest, [...artifacts, { id: 'sneaky', text: 'x' }]);
  assert.equal(extra.ok, false);
  assert.equal(verifyEvidenceManifest({ ...manifest, artifacts: undefined }, artifacts).ok, false);
  assert.equal(verifyEvidenceManifest(null).ok, false);
});

test('boundary: Mock source, no real hardware/device writes/cloud upload, explicit exclusions and limit notes', () => {
  const manifest = buildDraft().manifest;
  assert.equal(manifest.schema, 'falcon-studio.gen2.evidence-manifest/1');
  assert.equal(manifest.boundary.sourceKind, 'mock');
  assert.equal(manifest.boundary.label, 'Mock only — not device, safety or legal evidence');
  assert.equal(manifest.boundary.realHardware, false);
  assert.equal(manifest.boundary.serialTransport, false);
  assert.equal(manifest.boundary.deviceWrites, false);
  assert.equal(manifest.boundary.cloudUpload, false);
  assert.match(manifest.boundary.storage, /IndexedDB/);
  assert.ok(manifest.boundary.excluded.some((x) => /legal signature/i.test(x)));
  assert.ok(manifest.boundary.excluded.some((x) => /real device telemetry/i.test(x)));
  assert.ok(manifest.boundary.notes.some((x) => /deterministic Mock data/i.test(x)));
  assert.ok(manifest.boundary.notes.some((x) => /does not prove who created it/i.test(x)));
  assert.equal(manifest.provenance.source.kind, 'mock');
  assert.equal(manifest.provenance.source.realHardware, false);
  const report = buildReadableReport(manifest, { lang: 'zh' });
  assert.match(report, /不是法律签署|legal signature/i);
  assert.match(report, /不替代 manifest/);
  assert.match(report, /Mock/);
  assert.equal(report.includes('\\u'), false, 'readable report should not expose escaped unicode for ordinary text');
});

test('readable report and copy summary render the current revision, annotations and history counts', () => {
  const rev1 = buildDraft('R-046', NOW);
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
  const report = buildReadableReport(rev3.manifest, { lang: 'zh' });
  assert.match(report, /^# 证据可读报告 — R-046/m);
  assert.match(report, /修订 \| 3 · 草稿/);
  assert.match(report, /rev 2 · 本地已封存/);
  assert.match(report, /rev 1 · 草稿/);
  assert.match(report, /封存后复核：T2 附近电流尖峰需复测/);
  assert.match(report, /不是法律签署/);
  assert.match(report, /不替代 manifest/);
  assert.match(report, new RegExp(rev3.manifest.integrity.manifestSha256));
  assert.equal(report.includes('undefined'), false);
  assert.equal(report.includes('[object Object]'), false);

  const sealedSummary = buildCopySummary(sealed.manifest, { lang: 'zh' });
  assert.match(sealedSummary, /本地证据摘要（Mock/);
  assert.match(sealedSummary, /R-046 · 修订 2 · 本地已封存/);
  assert.match(sealedSummary, /封存摘要 [0-9a-f]{64}/);
  assert.match(sealedSummary, /T1–T2 电流尖峰需复核/);
  assert.match(sealedSummary, /非真机/);
  assert.match(sealedSummary, /非法律签署/);

  const draftSummary = buildCopySummary(rev3.manifest, { lang: 'zh' });
  assert.match(draftSummary, /R-046 · 修订 3 · 草稿/);
  assert.match(draftSummary, /前版修订 2 个/);
  assert.match(draftSummary, /封存后复核：T2 附近电流尖峰需复测/);
  assert.notEqual(draftSummary, sealedSummary);
  assert.equal(draftSummary.includes('T1–T2 电流尖峰需复核'), false, 'current summary shows the latest note, not the older one');

  const enReport = buildReadableReport(rev3.manifest, { lang: 'en' });
  assert.match(enReport, /Readable evidence report/i);
  assert.match(enReport, /mock/i);
  assert.match(enReport, /not a legal signature/i);
  const enSummary = buildCopySummary(rev3.manifest, { lang: 'en' });
  assert.match(enSummary, /Local evidence summary/i);
  assert.match(enSummary, /not a legal signature or device evidence/i);
});

test('fixture sanity: deterministic benchmark build has Mock source facts and one capture window', () => {
  const manifest = buildDraft().manifest;
  assert.equal(manifest.windows.captures.length, 1);
  assert.ok(manifest.windows.captures[0].samples > 0);
  assert.equal(manifest.artifacts.length, 2);
  assert.equal(manifest.annotations.length, 0);
  assert.equal(manifest.plan, null);
});
