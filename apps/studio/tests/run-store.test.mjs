/** Local run store: retention, ordering, corrupt raw handling and graceful fallback. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { MockBench } from '../src/session/mock-bench.js';
import { applyAnnotationEdit, buildAutoRecord } from '../src/core/run-archive.js';
import {
  LocalRunStore,
  MemoryBackend,
  RECORD_SCHEMA,
  createLocalRunStore,
  validateRecord,
} from '../src/core/run-store.js';

const advance = (s, ms) => {
  let left = ms;
  while (left > 0) {
    const step = Math.min(50, left);
    s.tick(step);
    left -= step;
  }
};

const BASE_NOW = Date.UTC(2026, 11, 18, 3, 0, 0);

const makeRecord = (runId, now) => {
  const s = new MockBench({ runId });
  s.arm();
  advance(s, 300);
  s.start();
  advance(s, 400);
  s.startRecording();
  advance(s, 900);
  assert.equal(s.stopRecording().ok, true);
  const record = buildAutoRecord({ run: s.currentRun, session: s, now, reason: 'state' });
  assert.equal(validateRecord(record).ok, true);
  return record;
};

class FailingBackend {
  constructor() {
    this.name = 'indexeddb';
  }
  async open() {}
  async getAll() { return []; }
  async put() { throw new Error('QuotaExceededError: simulated write failure'); }
  async delete() { throw new Error('QuotaExceededError: simulated write failure'); }
  async clear() { throw new Error('QuotaExceededError: simulated write failure'); }
}

test('retention: keeps the newest 20 records, evicts the oldest and lists recent first', async () => {
  const backend = new MemoryBackend();
  const store = new LocalRunStore({ backend, maxRecords: 20 });
  await store.open();
  assert.equal(store.summary().persistent, true);
  const evicted = [];
  for (let i = 0; i < 21; i += 1) {
    const id = `R-${String(i + 1).padStart(3, '0')}`;
    const meta = await store.putRecord(makeRecord(id, BASE_NOW + i * 1000));
    assert.equal(meta.saved, true);
    evicted.push(...meta.evicted.map((x) => x.id));
  }
  const sum = store.summary();
  assert.equal(sum.count, 20);
  assert.equal(sum.maxRecords, 20);
  assert.equal(sum.corruptCount, 0);
  assert.deepEqual(evicted, ['R-001']);
  assert.equal(store.get('R-001'), null);
  assert.ok(store.get('R-002'));
  assert.ok(store.get('R-021'));
  const ids = store.list().map((r) => r.id);
  assert.equal(ids.length, 20);
  assert.equal(ids[0], 'R-021');
  assert.equal(ids[19], 'R-002');
  assert.deepEqual(store.list().map((r) => r.id), [...ids].sort((a, b) => b.localeCompare(a)));
  assert.equal((await backend.getAll()).length, 20, 'backend eviction removes the evicted raw record too');
});

test('retention: a new revision of an existing record replaces it in place without growing the archive', async () => {
  const backend = new MemoryBackend();
  const store = new LocalRunStore({ backend, maxRecords: 20 });
  await store.open();
  const first = makeRecord('R-050', BASE_NOW);
  await store.putRecord(first);
  const second = makeRecord('R-051', BASE_NOW + 1000);
  await store.putRecord(second);
  const captureId = first.run.captures[0].id;
  const edited = applyAnnotationEdit({
    record: first,
    captureId,
    view: { note: 'same record revision two', cursors: { a: 1000, b: 2000 }, cursorMode: true },
    now: BASE_NOW + 2000,
  });
  assert.equal(edited.revision, 2);
  assert.equal(validateRecord(edited).ok, true);
  const meta = await store.putRecord(edited);
  assert.equal(meta.saved, true);
  assert.deepEqual(meta.evicted, []);
  assert.equal(store.summary().count, 2);
  assert.equal(store.get('R-050').revision, 2);
  assert.equal(store.get('R-050').status, 'draft');
  assert.deepEqual(store.list().map((r) => r.id), ['R-050', 'R-051'], 'the edited record becomes the most recent');
  assert.equal((await backend.getAll()).length, 2);
});

test('corrupt raw records: skipped without deletion, surfaced, preserved across writes, removed only by explicit clear', async () => {
  const valid = makeRecord('R-060', BASE_NOW);
  const corrupt = { schema: 'broken', id: 'R-999', marker: 'raw garbage' };
  const backend = new MemoryBackend([valid, corrupt]);
  const store = new LocalRunStore({ backend });
  await store.open();
  const sum = store.summary();
  assert.equal(sum.count, 1);
  assert.equal(sum.corruptCount, 1);
  assert.equal(sum.persistent, true);
  assert.equal(sum.degraded, true);
  assert.equal(sum.unavailable, false);
  assert.equal(sum.reason, 'corrupt');
  assert.match(sum.detail, /1 record\(s\) failed validation/);
  assert.deepEqual(store.list().map((r) => r.id), ['R-060']);
  assert.equal(store.get('R-999'), null);
  assert.equal(validateRecord(corrupt).ok, false);
  assert.ok((await backend.getAll()).some((r) => r.id === 'R-999'), 'corrupt raw data is kept for inspection');
  assert.equal(store.corrupt.length, 1);

  const added = await store.putRecord(makeRecord('R-061', BASE_NOW + 1000));
  assert.equal(added.saved, true);
  assert.equal(store.summary().count, 2);
  assert.equal(store.summary().corruptCount, 1);
  assert.ok((await backend.getAll()).some((r) => r.id === 'R-999'));

  const removed = await store.deleteRecord('R-060');
  assert.equal(removed.removed, true);
  assert.equal(store.summary().count, 1);
  assert.ok((await backend.getAll()).some((r) => r.id === 'R-999'));

  const cleared = await store.clearRecords();
  assert.equal(cleared.cleared, true);
  const after = store.summary();
  assert.equal(after.count, 0);
  assert.equal(after.corruptCount, 0);
  assert.equal(after.degraded, false);
  assert.equal(after.reason, null);
  assert.equal(after.persistent, true);
  assert.deepEqual(await backend.getAll(), [], 'explicit clear removes both valid records and corrupt raw data');
  assert.equal(store.corrupt.length, 0);
});

test('write failure: keeps the record in page memory, reports degraded persistence and does not claim durability', async () => {
  const backend = new FailingBackend();
  const store = new LocalRunStore({ backend });
  await store.open();
  assert.equal(store.summary().persistent, true);
  const rec = makeRecord('R-070', BASE_NOW);
  const meta = await store.putRecord(rec);
  assert.equal(meta.saved, true);
  assert.equal(meta.persistent, false);
  assert.equal(meta.degraded, true);
  assert.equal(meta.reason, 'write-failed');
  assert.match(meta.writeError, /QuotaExceededError/);
  const sum = store.summary();
  assert.equal(sum.count, 1);
  assert.equal(sum.persistent, false);
  assert.equal(sum.degraded, true);
  assert.equal(sum.unavailable, false);
  assert.equal(sum.reason, 'write-failed');
  assert.equal(store.get('R-070').revision, 1);
  const second = await store.putRecord(makeRecord('R-071', BASE_NOW + 1000));
  assert.equal(second.saved, true);
  assert.equal(second.persistent, false);
  assert.equal(store.summary().count, 2, 'memory fallback continues accepting records');
});

test('unavailable IndexedDB: createLocalRunStore degrades to memory, warns, and loses memory records on a new store', async () => {
  assert.equal(globalThis.indexedDB, undefined, 'Node has no IndexedDB');
  const store = createLocalRunStore();
  await store.open();
  const sum = store.summary();
  assert.equal(sum.persistent, false);
  assert.equal(sum.degraded, true);
  assert.equal(sum.unavailable, true);
  assert.equal(sum.reason, 'unavailable');
  assert.equal(sum.count, 0);
  assert.match(sum.detail, /IndexedDB is not available/);
  const meta = await store.putRecord(makeRecord('R-080', BASE_NOW));
  assert.equal(meta.saved, true);
  assert.equal(meta.persistent, false);
  assert.equal(store.summary().count, 1);
  assert.equal(store.get('R-080').id, 'R-080');
  const reloaded = createLocalRunStore();
  await reloaded.open();
  assert.equal(reloaded.summary().count, 0, 'memory-only records are lost when the page/store is recreated');
  assert.equal(reloaded.summary().unavailable, true);
});

test('validateRecord: rejects wrong schema, tampered manifest and missing artifact text', () => {
  const rec = makeRecord('R-090', BASE_NOW);
  assert.equal(validateRecord(rec).ok, true);
  assert.equal(rec.schema, RECORD_SCHEMA);
  assert.equal(validateRecord({ ...rec, schema: 'other' }).ok, false);
  const badManifest = { ...rec, manifest: { ...rec.manifest, integrity: { ...rec.manifest.integrity, manifestSha256: '0'.repeat(64) } } };
  assert.equal(validateRecord(badManifest).ok, false);
  const badArtifact = { ...rec, artifacts: rec.artifacts.map((a, i) => (i === 0 ? { ...a, text: `${a.text} tampered` } : a)) };
  const result = validateRecord(badArtifact);
  assert.equal(result.ok, false);
  assert.equal(validateRecord(null).ok, false);
});
