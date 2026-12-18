/**
 * Browser-local run store (IndexedDB) with retention, validation and graceful
 * degradation. No network, no backend, no third-party dependencies.
 *
 * The store accepts only local records that pass structural + manifest/artifact
 * hash validation. Corrupt raw records are skipped and kept untouched for
 * inspection; they are never silently deleted. If IndexedDB is unavailable or a
 * write fails, the store falls back to in-memory retention and reports the
 * degraded state so the UI can tell the operator that refresh will lose it.
 */
import { MANIFEST_SCHEMA, verifyEvidenceManifest } from './evidence.js';

export const STORE_DB_NAME = 'falcon-studio-gen2-local';
export const STORE_NAME = 'runs';
export const STORE_VERSION = 1;
export const RECORD_SCHEMA = 'falcon-studio.gen2.local-run/1';
export const MAX_RETAINED_RUNS = 20;

const clone = (value) => {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
};

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Structural + integrity validation for one stored record. Hash checking is the
 * default because a record that fails its manifest/artifact hashes must be
 * surfaced as corrupt rather than reopened as trustworthy evidence.
 */
export function validateRecord(record, { verifyHashes = true } = {}) {
  const errors = [];
  if (!isPlainObject(record)) return { ok: false, errors: ['record is not an object'] };
  if (record.schema !== RECORD_SCHEMA) errors.push(`unexpected record schema: ${record.schema}`);
  if (typeof record.id !== 'string' || !/^R-\d{3,}$/.test(record.id)) errors.push('invalid record id');
  if (!Number.isInteger(record.revision) || record.revision < 1) errors.push('invalid revision');
  if (!['draft', 'sealed'].includes(record.status)) errors.push('invalid status');
  if (!isPlainObject(record.run)) errors.push('missing run snapshot');
  else {
    if (record.run.id !== record.id) errors.push('run id mismatch');
    if (record.run.live) errors.push('archived run must not be live');
    if (!Array.isArray(record.run.events) || !Array.isArray(record.run.captures)) errors.push('run snapshot incomplete');
  }
  if (!isPlainObject(record.manifest)) errors.push('missing manifest');
  if (!Array.isArray(record.artifacts)) errors.push('missing artifacts');
  if (!Array.isArray(record.history)) errors.push('missing history');
  if (!isPlainObject(record.annotations)) errors.push('missing annotations');
  if (errors.length) return { ok: false, errors };
  if (record.manifest.schema !== MANIFEST_SCHEMA) errors.push('manifest schema mismatch');
  if (record.manifest.run?.id !== record.id) errors.push('manifest run id mismatch');
  if (record.manifest.record?.id !== record.id) errors.push('manifest record id mismatch');
  if (record.manifest.record?.revision !== record.revision) errors.push('manifest revision mismatch');
  if (record.manifest.record?.status !== record.status) errors.push('manifest status mismatch');
  if (record.status === 'sealed') {
    const digest = record.manifest.integrity?.manifestSha256;
    if (typeof record.sealedHash !== 'string' || !record.sealedHash || record.sealedHash !== digest) errors.push('sealed digest mismatch');
    if (typeof record.sealedAt !== 'string' || !record.sealedAt) errors.push('sealedAt missing on sealed record');
  } else if (record.sealedHash != null) {
    errors.push('draft record must not carry a sealed digest');
  }
  const artifactIds = new Set();
  for (const artifact of record.artifacts) {
    if (!isPlainObject(artifact) || typeof artifact.id !== 'string' || typeof artifact.text !== 'string' || typeof artifact.filename !== 'string') {
      errors.push('invalid artifact entry');
      break;
    }
    if (artifactIds.has(artifact.id)) errors.push(`duplicate artifact id: ${artifact.id}`);
    artifactIds.add(artifact.id);
  }
  if (verifyHashes) {
    const check = verifyEvidenceManifest(record.manifest, record.artifacts);
    if (!check.ok) errors.push(...check.errors);
    for (const entry of record.history) {
      if (!isPlainObject(entry) || !Number.isInteger(entry.revision) || entry.revision >= record.revision) {
        errors.push('invalid history entry');
        continue;
      }
      if (!entry.manifest) {
        errors.push(`history rev ${entry.revision} missing manifest`);
        continue;
      }
      const h = verifyEvidenceManifest(entry.manifest);
      if (!h.ok) errors.push(`history rev ${entry.revision}: ${h.errors.join(', ')}`);
      if (entry.status === 'sealed' && entry.sealedHash !== entry.manifest.integrity?.manifestSha256) {
        errors.push(`history rev ${entry.revision} sealed digest mismatch`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

// ── backends ────────────────────────────────────────────────────────────────
/** Deterministic in-memory backend for Node tests and graceful fallback. */
export class MemoryBackend {
  constructor(seed = []) {
    this.name = 'memory';
    this.map = new Map();
    for (const record of seed) this.map.set(record.id, clone(record));
  }

  async open() {}

  async getAll() {
    return [...this.map.values()].map(clone);
  }

  async put(record) {
    this.map.set(record.id, clone(record));
  }

  async delete(id) {
    this.map.delete(id);
  }

  async clear() {
    this.map.clear();
  }

  async close() {}
}

/** Real browser IndexedDB backend (single object store keyed by record id). */
export class IndexedDbBackend {
  constructor({ factory = globalThis.indexedDB, dbName = STORE_DB_NAME, storeName = STORE_NAME } = {}) {
    this.name = 'indexeddb';
    this.factory = factory;
    this.dbName = dbName;
    this.storeName = storeName;
    this.db = null;
  }

  async open() {
    if (!this.factory) throw new Error('IndexedDB is not available in this environment');
    if (this.db) return;
    this.db = await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      };
      const timer = setTimeout(() => finish(reject, new Error('IndexedDB open timed out')), 6000);
      let req;
      try {
        req = this.factory.open(this.dbName, STORE_VERSION);
      } catch (error) {
        finish(reject, error);
        return;
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(this.storeName)) db.createObjectStore(this.storeName, { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => db.close();
        finish(resolve, db);
      };
      req.onerror = () => finish(reject, req.error ?? new Error('IndexedDB open failed'));
      req.onblocked = () => finish(reject, new Error('IndexedDB open blocked by another tab'));
    });
  }

  _request(mode, run) {
    return new Promise((resolve, reject) => {
      let result;
      let tx;
      try {
        tx = this.db.transaction(this.storeName, mode);
        const req = run(tx.objectStore(this.storeName));
        req.onsuccess = () => { result = req.result; };
      } catch (error) {
        reject(error);
        return;
      }
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    });
  }

  async getAll() {
    return this._request('readonly', (store) => store.getAll());
  }

  async put(record) {
    await this._request('readwrite', (store) => store.put(record));
  }

  async delete(id) {
    await this._request('readwrite', (store) => store.delete(id));
  }

  async clear() {
    await this._request('readwrite', (store) => store.clear());
  }

  async close() {
    try { this.db?.close(); } catch { /* ignore */ }
    this.db = null;
  }
}

// ── store ───────────────────────────────────────────────────────────────────
export class LocalRunStore {
  constructor({ backend = null, maxRecords = MAX_RETAINED_RUNS, now = () => Date.now() } = {}) {
    this.backend = backend;
    this.maxRecords = maxRecords;
    this.now = now;
    this.records = new Map();
    this.corrupt = [];
    this.opened = false;
    this.storage = {
      persistent: false,
      degraded: false,
      unavailable: false,
      reason: null,
      detail: null,
      corruptCount: 0,
    };
  }

  get size() {
    return this.records.size;
  }

  /** Sorted newest-updated first. */
  list() {
    return [...this.records.values()].sort((a, b) => {
      const ta = Date.parse(a.updatedAt ?? a.savedAt ?? 0) || 0;
      const tb = Date.parse(b.updatedAt ?? b.savedAt ?? 0) || 0;
      return tb - ta || b.id.localeCompare(a.id);
    });
  }

  get(id) {
    return this.records.get(id) ?? null;
  }

  /** True when records were written to the durable backend (not memory only). */
  get persistent() {
    return this.storage.persistent;
  }

  async open() {
    if (this.opened) return this.storage;
    this.opened = true;
    if (!this.backend) {
      this.backend = new MemoryBackend();
      this._degrade('unavailable', 'IndexedDB is not available; records stay in this page memory only.');
      return this.storage;
    }
    try {
      await this.backend.open();
      const raws = await this.backend.getAll();
      let hadCorrupt = false;
      for (const raw of raws) {
        const id = raw && typeof raw === 'object' && typeof raw.id === 'string' ? raw.id : '(unknown)';
        const check = validateRecord(raw);
        if (!check.ok) {
          hadCorrupt = true;
          this.corrupt.push({ id, errors: check.errors, raw });
          continue;
        }
        this.records.set(raw.id, raw);
      }
      this.storage.persistent = true;
      this.storage.degraded = hadCorrupt;
      this.storage.reason = hadCorrupt ? 'corrupt' : null;
      this.storage.corruptCount = this.corrupt.length;
      this.storage.detail = hadCorrupt ? `${this.corrupt.length} record(s) failed validation and were skipped` : null;
    } catch (error) {
      // Keep whatever backend data exists untouched; do not delete. Fall back to
      // page-memory records so the bench workflow is not blocked.
      this._degrade('unavailable', error?.message ?? String(error));
    }
    return this.storage;
  }

  _degrade(reason, detail, memorySeed = []) {
    this.backend = new MemoryBackend(memorySeed);
    this.storage.persistent = false;
    this.storage.degraded = true;
    this.storage.unavailable = reason === 'unavailable';
    this.storage.reason = reason;
    this.storage.detail = detail ?? null;
  }

  async _write(record) {
    // Validate before persisting; callers already built the record, so a failure
    // here is a programming error and should not be silently stored.
    const check = validateRecord(record);
    if (!check.ok) throw new Error(`refusing to store invalid record: ${check.errors.join('; ')}`);
    const evicted = [];
    const nextMap = new Map(this.records);
    if (!nextMap.has(record.id) && nextMap.size >= this.maxRecords) {
      const doomed = [...nextMap.values()]
        .sort((a, b) => (Date.parse(a.updatedAt ?? a.savedAt ?? 0) || 0) - (Date.parse(b.updatedAt ?? b.savedAt ?? 0) || 0) || a.id.localeCompare(b.id))
        .slice(0, nextMap.size - this.maxRecords + 1);
      for (const old of doomed) {
        evicted.push({ id: old.id, revision: old.revision, status: old.status, savedAt: old.updatedAt ?? old.savedAt });
        nextMap.delete(old.id);
      }
    }
    nextMap.set(record.id, record);
    try {
      if (evicted.length) {
        for (const old of evicted) await this.backend.delete(old.id);
      }
      await this.backend.put(record);
      this.records = nextMap;
      return { saved: true, persistent: this.storage.persistent, degraded: this.storage.degraded, reason: this.storage.reason, evicted };
    } catch (error) {
      // Write failed (quota, private mode, blocked DB…): keep the record and the
      // evicted view in memory for this page, and state that it is not durable.
      this.records = nextMap;
      this._degrade('write-failed', error?.message ?? String(error), [...nextMap.values()]);
      return { saved: true, persistent: false, degraded: true, reason: 'write-failed', evicted, writeError: error?.message ?? String(error) };
    }
  }

  async putRecord(record) {
    return this._write(clone(record));
  }

  async deleteRecord(id) {
    if (!this.records.has(id)) return { removed: false, persistent: this.storage.persistent, degraded: this.storage.degraded, reason: this.storage.reason };
    const nextMap = new Map(this.records);
    nextMap.delete(id);
    try {
      await this.backend.delete(id);
      this.records = nextMap;
      return { removed: true, persistent: this.storage.persistent, degraded: this.storage.degraded, reason: this.storage.reason };
    } catch (error) {
      this.records = nextMap;
      this._degrade('write-failed', error?.message ?? String(error), [...nextMap.values()]);
      return { removed: true, persistent: false, degraded: true, reason: 'write-failed', writeError: error?.message ?? String(error) };
    }
  }

  async clearRecords() {
    try {
      await this.backend.clear();
      this.records.clear();
      this.corrupt = [];
      this.storage.corruptCount = 0;
      if (this.storage.reason === 'corrupt') {
        this.storage.degraded = false;
        this.storage.reason = null;
        this.storage.detail = null;
      }
      return { cleared: true, persistent: this.storage.persistent, degraded: this.storage.degraded, reason: this.storage.reason };
    } catch (error) {
      this.records.clear();
      this.corrupt = [];
      this.storage.corruptCount = 0;
      this._degrade('write-failed', error?.message ?? String(error), []);
      return { cleared: true, persistent: false, degraded: true, reason: 'write-failed', writeError: error?.message ?? String(error) };
    }
  }

  summary() {
    return {
      count: this.records.size,
      maxRecords: this.maxRecords,
      corruptCount: this.corrupt.length,
      ...this.storage,
    };
  }
}

/**
 * Create a store for the current environment. In a browser with IndexedDB this
 * is durable; elsewhere (or when indexing is blocked) LocalRunStore.open()
 * degrades to page memory and reports it.
 */
export function createLocalRunStore(options = {}) {
  let backend = null;
  try {
    if (globalThis.indexedDB) backend = new IndexedDbBackend();
  } catch {
    backend = null;
  }
  return new LocalRunStore({ ...options, backend });
}
