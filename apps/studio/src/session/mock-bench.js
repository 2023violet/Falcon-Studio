/**
 * Deterministic Mock session for the Gen 2 preview: no device, frames or real
 * calibration. Invariants worth preserving: capability/runtime/precondition
 * stay separate; writes are locked while output is active; ARM/START/STOP each
 * go through pending → receipt; calibration starts only from DISABLED; nothing
 * is auto-saved; reconnect never resumes motion.
 */
import { PARAMETERS, PARAMETER_BY_ID, PARAM_SNAPSHOT } from '../data/parameters.js';
import { READBACK_BY_NAME, UNREAD_NAMES } from '../data/mock-readback.js';
import { clamp, parseNumberInput } from '../core/format.js';
import * as sim from './sim.js';
import { createSeedRuns } from './seed-runs.js';

const NAME_TO_ID = new Map(PARAMETERS.map((p) => [p.name, p.id]));
const PLAN_SPEEDS = [0.5, 1, 3, 6];
const PLAN_STEPS = [
  { id: 'disarm', labelKey: 'plan.step.disarm', detailKey: 'plan.step.disarmDetail', durMs: 700, tag: 'safe' },
  { id: 'baseline', labelKey: 'plan.step.baseline', detailKey: 'plan.step.baselineDetail', durMs: 1900, tag: 'motion' },
  { id: 'apply', labelKey: 'plan.step.apply', detailKey: 'plan.step.applyDetail', durMs: 1100, tag: 'config' },
  { id: 'candidate', labelKey: 'plan.step.candidate', detailKey: 'plan.step.candidateDetail', durMs: 1900, tag: 'motion' },
  { id: 'review', labelKey: 'plan.step.review', detailKey: 'plan.step.reviewDetail', tag: 'review' },
];
const PLAN_TOTAL_MS = PLAN_STEPS.reduce((a, s) => a + (s.durMs ?? 0), 0);
const TRAFFIC_IDS = {
  HELLO: '0x01', CAPABILITY_READ: '0x02', STATUS_READ: '0x03', SETPOINT: '0x10', STOP: '0x11',
  ARM: '0x12', START: '0x13', SET_MODE: '0x14', LIFECYCLE_READ: '0x15', FAULT_READ: '0x20',
  FAULT_CLEAR: '0x21', PARAM_READ_BATCH: '0x34', PARAM_WRITE: '0x31', PARAM_SAVE: '0x32',
  TELEMETRY_STREAM: '0x41', CALIBRATE_START: '0x50', CALIBRATE_READ: '0x51', CALIBRATE_ABORT: '0x52',
  SET_ZERO: '0x54', COGGING_READ: '0x55', ENCODER_LUT_READ: '0x56', REBOOT: '0x57',
};

function idOf(name) {
  const id = NAME_TO_ID.get(name);
  if (id == null) throw new Error(`unknown parameter name: ${name}`);
  return id;
}

function initReadback() {
  const rb = {};
  for (const [name, value] of Object.entries(READBACK_BY_NAME)) {
    rb[idOf(name)] = value;
  }
  // Unknown read-only diagnostics stay absent (": never zero-filled").
  for (const name of UNREAD_NAMES) idOf(name);
  return rb;
}

function cloneSamples(samples) {
  return samples.map((s) => ({ ...s }));
}

function nearlyEqual(a, b) {
  if (a == null || b == null) return a === b;
  if (typeof a !== 'number' || typeof b !== 'number') return a === b;
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

function makeFault() {
  return {
    code: 'OVER_CURRENT',
    bit: 9,
    at: Date.now(),
    labelKey: 'bench.faultOvercurrent',
  };
}

export class MockBench {
  constructor(options = {}) {
    this.options = { ...options };
    this.runId = options.runId ?? 'R-042';
    this.archivedRuns = Array.isArray(options.archivedRuns) ? options.archivedRuns : [];
    this.listeners = new Set();
    this.device = {
      name: 'FalconFOC 02',
      firmware: '2.0.0',
      protocol: 1,
      hardware: 'Virtual bench (Mock profile)',
      algorithmModes: 0x0f,
      physicalModes: 0x00,
      capability: 0x00ff,
      fingerprint: '0xCD9961E4',
      paramCount: 122,
      schema: 1,
      snapshot: PARAM_SNAPSHOT,
    };
    const now = Date.now();
    this.connection = {
      open: true,
      source: 'mock',
      kind: 'mock-virtual',
      generation: 8,
      sessionId: 8,
      hostRateHz: sim.STREAM_RATE_HZ,
      connectedAt: now,
      protocols: { uart: 'V1', can: 'CANSimple / MIT' },
    };
    this.clockMs = 0;
    this.seq = 1;
    this.readback = initReadback();
    this.mode = options.mode ?? 'velocity';
    this.targets = JSON.parse(JSON.stringify(sim.DEFAULT_TARGETS));
    this.output = 'disabled';
    this.pending = null;
    this.fault = null;
    this.zeroOffset = 0;
    this.plant = sim.createPlantState();
    this.liveSamples = [];
    this._sampleClockMs = 0;
    this.recording = null;
    this.observation = null;
    this.gapUntilClock = 0;
    this.gapStartedClock = null;
    this.drafts = new Map();
    this.tuningUnsaved = false;
    this.calUnsaved = false;
    this.calSavedSeq = null;
    this.saveSeq = 15;
    this.tuningRevision = 14;
    this.runStartedClockMs = null;
    this.targetChangedClockMs = 0;
    this.lastTargetLog = null;
    this.pendingTargetLog = null;
    this.rxBudget = 24;
    this.calScenarios = {
      encoder: options.encoderOutcome ?? 'valid',
      cogging: options.cal8Outcome ?? 'valid',
    };
    this.calStages = this._initialCalStages();
    this.calibration = { state: 'idle', stageId: null, elapsed: 0, durationS: 0, startedClockMs: null, cancelDueAt: null };
    this.calLastTrace = null;
    this.calLastCancelled = null;
    this.planRun = null;
    this.currentRun = this._createLiveRun(now);
    this.seedRuns = createSeedRuns({ now });
    this._bootstrap();
  }

  // ── subscriptions ─────────────────────────────────────────────────────────
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit(type, detail = {}) {
    for (const fn of [...this.listeners]) {
      try {
        fn({ type, ...detail });
      } catch {
        /* A listener must never break the bench state machine. */
      }
    }
  }

  // ── basic getters ─────────────────────────────────────────────────────────
  get elapsedS() { return this.clockMs / 1000; }

  get effectiveOutput() {
    if (this.calibration.state === 'running' || this.calibration.state === 'cancelling') return 'calibrating';
    return this.output;
  }

  get gains() {
    return sim.resolveGains(this.config, sim.MOCK_PLANT);
  }

  get config() {
    const rb = this.readback;
    return {
      currentBandwidthHz: this._num(104, 150),
      velocityBandwidthHz: this._num(108, 0),
      velocityKp: this._num(69, 0),
      velocityKi: this._num(70, 0),
      positionKp: this._num(71, 0),
      iqLimit: this._num(73, 0.6),
      currentLimit: this._num(68, 1.0),
      velocityLimit: this._num(72, 12),
      commandLeaseUs: this._num(74, 100000),
      candidateBandwidthHz: 80,
    };
  }

  _num(nameOrId, fallback) {
    const id = typeof nameOrId === 'number' ? nameOrId : NAME_TO_ID.get(nameOrId);
    const raw = this.readback[id];
    return raw == null ? fallback : raw;
  }

  read(nameOrId) {
    const id = typeof nameOrId === 'number' ? nameOrId : NAME_TO_ID.get(nameOrId);
    return this.readback[id];
  }

  get effectiveReadback() {
    return { ...this.readback };
  }

  // ── story / traffic helpers ───────────────────────────────────────────────
  _nextSeq() {
    this.seq = (this.seq + 1) >>> 0;
    return this.seq;
  }

  _addEvent(spec, run = this.currentRun) {
    if (!run) return null;
    const ev = {
      id: `ev-${run.events.length + 1}`,
      at: spec.at ?? Date.now(),
      elapsedS: spec.elapsedS ?? Math.round(this.elapsedS * 10) / 10,
      kind: spec.kind ?? 'system',
      titleKey: spec.titleKey,
      titleVars: spec.titleVars,
      detailKey: spec.detailKey,
      detailVars: spec.detailVars,
      ids: spec.ids,
      author: spec.author ?? 'device',
      mock: true,
    };
    run.events.push(ev);
    return ev;
  }

  _addTraffic(spec, run = this.currentRun) {
    if (!run) return null;
    const entry = {
      t: Math.round((spec.t ?? this.elapsedS) * 100) / 100,
      at: spec.at ?? Date.now(),
      id: spec.id ?? TRAFFIC_IDS[spec.name] ?? '0x00',
      name: spec.name,
      seq: spec.seq ?? this._nextSeq(),
      result: spec.result ?? 'OK',
      bytes: spec.bytes ?? 10,
      note: spec.note ?? 'protocol summary',
      mock: true,
    };
    run.traffic.push(entry);
    return entry;
  }

  _bootstrap() {
    this._addEvent({ kind: 'system', titleKey: 'ev.sessionOpened', detailKey: 'ev.sessionOpenedD', detailVars: { gen: this.connection.generation } });
    this._addEvent({ kind: 'system', titleKey: 'ev.handshake', detailKey: 'ev.handshakeD', detailVars: { protocol: this.device.protocol, fw: this.device.firmware, params: this.device.paramCount } });
    this._addTraffic({ name: 'HELLO', seq: 0, result: 'OK', bytes: 14, note: 'session 08 opened' });
    this._addTraffic({ name: 'CAPABILITY_READ', result: 'OK', bytes: 29, note: 'capability 0x00FF · protocol 1 · FW 2.0.0' });
    this._addTraffic({ name: 'STATUS_READ', result: 'OK', bytes: 31, note: 'output locked · no faults' });
    this._addTraffic({ name: 'PARAM_READ_BATCH', result: 'OK', bytes: 122, note: '122 parameters · fingerprint 0xCD9961E4' });
    this._addTraffic({ name: 'TELEMETRY_STREAM', result: 'ACCEPTED', bytes: 10, note: '100 Hz host trace' });
  }

  _createLiveRun(now) {
    return {
      id: this.runId,
      kind: 'live',
      live: true,
      example: false,
      titleKey: 'rec.liveRun.title',
      startedAt: now,
      endedAt: null,
      durationS: null,
      source: 'Mock',
      events: [],
      captures: [],
      changes: [],
      traffic: [],
    };
  }

  _initialCalStages() {
    return {
      baseline: {
        status: 'done',
        result: {
          kind: 'baseline',
          fromStored: true,
          values: {
            polePairs: 7,
            elecOffset: 0.557,
            rs: 3.2,
            ld: 0.0009,
            lq: 0.00095,
            flux: 0.0034,
            kt: 0.0357,
            currentPi: 150,
          },
        },
      },
      inertia: {
        status: 'done',
        result: {
          kind: 'inertia',
          fromStored: true,
          values: {
            j: 1.526e-6,
            b: 0.00021,
            velKp: 0.016114,
            velKi: 1.5187,
            posKp: 47.12,
          },
        },
      },
      encoder: { status: 'ready', result: null },
      cogging: { status: 'ready', result: null },
    };
  }

  getRuns() {
    const seen = new Set([this.currentRun.id]);
    const archived = [];
    for (const run of this.archivedRuns ?? []) {
      if (!run || seen.has(run.id)) continue;
      seen.add(run.id);
      archived.push(run);
    }
    const seeds = (this.seedRuns ?? []).filter((run) => !seen.has(run.id));
    return [this.currentRun, ...archived, ...seeds];
  }

  getRun(id) {
    return this.getRuns().find((r) => r.id === id) ?? null;
  }

  // ── target helpers ────────────────────────────────────────────────────────
  _modesTargetLimits() {
    const rb = this.readback;
    const cap = rb[idOf('remote-position-cap')] ?? 100;
    return {
      iq: this._num(73, 0.6),
      id: this._num(68, 1.0),
      speed: this._num(72, 12),
      pos: cap,
      kp: this._num('mit-kp-max', 100),
      kd: this._num('mit-kd-max', 10),
      torque: this._num('mit-t-max', 0.5),
    };
  }

  _simTargetForMode() {
    const lim = this._modesTargetLimits();
    const t = this.targets[this.mode];
    if (this.mode === 'current') {
      return { id: clamp(t.id, -lim.iq, lim.iq), iq: clamp(t.iq, -lim.iq, lim.iq) };
    }
    if (this.mode === 'velocity') return { omega: clamp(t.omega, -lim.speed, lim.speed) };
    if (this.mode === 'position') return { theta: clamp(t.theta, -lim.pos, lim.pos) + this.zeroOffset };
    return {
      theta: clamp(t.theta, -lim.pos, lim.pos) + this.zeroOffset,
      omega: clamp(t.omega, -lim.speed, lim.speed),
      kpTune: clamp(t.kpTune, 0, lim.kp),
      kdTune: clamp(t.kdTune, 0, lim.kd),
      torque: clamp(t.torque, -lim.torque, lim.torque),
    };
  }

  _simConfig(enabled) {
    const cfg = this.config;
    return {
      mode: this.mode,
      enabled,
      target: this._simTargetForMode(),
      gains: this.gains,
      iqLimit: cfg.iqLimit,
      velocityLimit: cfg.velocityLimit,
      plant: sim.MOCK_PLANT,
    };
  }

  // ── simulation tick ───────────────────────────────────────────────────────
  _idleSample(t) {
    return {
      t,
      theta: this.plant.theta - this.zeroOffset,
      omega: 0,
      iq: 0,
      id: 0,
      iqRef: 0,
      idRef: 0,
      omegaRef: null,
      thetaRef: null,
      bus: sim.MOCK_PLANT.busNominal + 0.05 * Math.sin(2 * Math.PI * 0.31 * t + 0.2),
      faultBits: this.fault ? 1 << this.fault.bit : 0,
      valid: true,
      mode: this.mode,
      running: false,
    };
  }

  _pushLiveSample(sampleMs = this.clockMs) {
    const skip = this.clockMs < this.gapUntilClock;
    if (skip) return;
    if (this.gapStartedClock != null) {
      this.gapStartedClock = null;
    }
    const t = sampleMs / 1000;
    let sample;
    if (this.output === 'running') {
      const cfg = this._simConfig(this.mode);
      // Ten 1 ms internal steps per 100 Hz host-visible sample.
      for (let i = 0; i < 10; i += 1) sim.stepPlant(this.plant, 0.001, cfg);
      const raw = sim.sampleState(this.plant, cfg, t);
      sample = {
        t,
        theta: raw.theta - this.zeroOffset,
        omega: raw.omega,
        iq: raw.iq,
        id: raw.id,
        iqRef: raw.iqRef,
        idRef: raw.idRef,
        omegaRef: raw.omegaRef,
        thetaRef: raw.thetaRef == null ? null : raw.thetaRef - this.zeroOffset,
        bus: raw.bus,
        faultBits: 0,
        valid: true,
        mode: this.mode,
        running: true,
      };
    } else {
      sample = this._idleSample(t);
    }
    this.liveSamples.push(sample);
    if (this.liveSamples.length > 6000) this.liveSamples.splice(0, this.liveSamples.length - 6000);
    this._updateObservation(sampleMs);
  }

  _updateObservation(sampleMs = this.clockMs) {
    if (this.planRun?.status === 'running') return;
    if (this.output !== 'running' || this.mode !== 'velocity') return;
    const stableSince = Math.max(this.runStartedClockMs ?? 0, this.targetChangedClockMs ?? 0);
    if (sampleMs - stableSince < 2080) return;
    const target = this.targets.velocity.omega;
    const nowT = sampleMs / 1000;
    const windowSamples = this.liveSamples.filter((s) => s.t >= nowT - 2.0 - 1e-6 && s.running && s.mode === 'velocity');
    if (windowSamples.length < 150) return;
    const band = sim.reviewBandFor(target);
    const n = windowSamples.length;
    const mean = windowSamples.reduce((a, s) => a + s.omega, 0) / n;
    const sigma = Math.sqrt(windowSamples.reduce((a, s) => a + (s.omega - mean) ** 2, 0) / n);
    const sev = sigma > band ? 'bad' : 'good';
    const prev = this.observation;
    this.observation = {
      kind: 'ripple',
      severity: sev,
      speed: Math.abs(target),
      target,
      mean,
      sigma,
      pct: Math.abs(target) > 1e-9 ? (sigma / Math.abs(target)) * 100 : null,
      band,
      from: windowSamples[0].t,
      to: windowSamples[n - 1].t,
      samples: n,
      rate: sim.STREAM_RATE_HZ,
      at: Date.now(),
      mock: true,
    };
    if (!prev || prev.severity !== sev) {
      // Inform listeners about an observation state change only; numeric updates
      // are picked up by the live annotation renderer.
      this._emit('observation', { severity: sev });
    }
  }

  _advanceCalibrationTick() {
    if (this.calibration.state === 'running') {
      this.calibration.elapsed = Math.max(0, (this.clockMs - this.calibration.startedClockMs) / 1000);
      if (this.calibration.elapsed >= this.calibration.durationS - 1e-9) {
        this._completeCalibration();
        return true;
      }
    } else if (this.calibration.state === 'cancelling') {
      this.calibration.elapsed = Math.max(0, (this.clockMs - this.calibration.startedClockMs) / 1000);
      if (this.clockMs >= this.calibration.cancelDueAt) {
        this._finishCalibrationCancel();
        return true;
      }
    }
    return false;
  }

  _resolvePending() {
    const action = this.pending?.action;
    if (!action) return false;
    this.pending = null;
    if (action === 'arm') {
      if (this.output !== 'disabled') return false;
      this.output = 'armed';
      this._addEvent({ kind: 'motion', titleKey: 'ev.arm', detailKey: 'ev.armD' });
      this._addTraffic({ name: 'ARM', result: 'APPLIED', bytes: 10, note: 'bridge ready · no torque' });
      return true;
    }
    if (action === 'start') {
      if (this.output !== 'armed') return false;
      this.output = 'running';
      this.plant.omega = 0;
      this.plant.integral = 0;
      this.runStartedClockMs = this.clockMs;
      this.targetChangedClockMs = this.clockMs;
      this.observation = null;
      const targetLabel = this._targetSummary();
      this._addEvent({ kind: 'motion', titleKey: 'ev.start', detailKey: 'ev.startD', detailVars: { target: targetLabel } });
      this._addTraffic({ name: 'START', result: 'APPLIED', bytes: 10, note: 'running' });
      this._addTraffic({ name: 'SETPOINT', result: 'ACCEPTED', bytes: 19, note: `initial target ${targetLabel}` });
      return true;
    }
    if (action === 'stop') {
      if (this.calibration.state === 'running' || this.calibration.state === 'cancelling') {
        this._finishCalibrationCancel();
      }
      const wasActive = this.output !== 'disabled' || this.calibration.state === 'idle';
      this.output = 'disabled';
      this.plant.omega = 0;
      this.plant.integral = 0;
      // A stopped run must not keep presenting its last ripple figure as the
      // current observation; it stays in the trace and event log only.
      this.observation = null;
      if (this.recording) this._finishRecordingInternal();
      if (wasActive) {
        this._addEvent({ kind: 'motion', titleKey: 'ev.stop', detailKey: 'ev.stopD' });
        this._addTraffic({ name: 'STOP', result: 'ACCEPTED', bytes: 10, note: 'revoke + request INHIBIT' });
      }
      return true;
    }
    if (action === 'clear') {
      if (this.output !== 'fault') return false;
      this.fault = null;
      this.output = 'disabled';
      this._addEvent({ kind: 'fault', titleKey: 'ev.faultClear', detailKey: 'ev.faultClearD' });
      this._addTraffic({ name: 'FAULT_CLEAR', result: 'APPLIED', bytes: 10, note: 'rechecked · output disabled' });
      return true;
    }
    if (action === 'reconnect') {
      this._reconnectNow();
      return true;
    }
    return false;
  }

  tick(dtMs = 50) {
    if (!this.connection.open) return;
    const dt = Number.isFinite(dtMs) ? Math.max(0, Math.min(500, dtMs)) : 0;
    this.clockMs += dt;
    let dirty = false;
    // The host-visible stream runs at a uniform 100 Hz (10 ms per sample)
    // regardless of how coarsely tick() is called; plant stepping advances 10 ms
    // per sample, so sample timestamps must advance with it (not share one clock).
    while (this._sampleClockMs + 10 <= this.clockMs) {
      this._sampleClockMs += 10;
      const sampleMs = this._sampleClockMs;
      if (this.pending?.action !== 'reconnect') {
        if (sampleMs >= this.gapUntilClock) this._pushLiveSample(sampleMs);
        else if (this.output === 'running') {
          // Keep the plant moving under a telemetry gap, even though the host sees nothing.
          const cfg = this._simConfig(this.mode);
          for (let i = 0; i < 10; i += 1) sim.stepPlant(this.plant, 0.001, cfg);
        }
      }
    }
    if (this.pending && this.clockMs >= this.pending.dueAt) {
      if (this._resolvePending()) dirty = true;
    }
    // Freeze an active calibration while a reconnect is pending so it cannot
    // finish inside the 520 ms teardown window; the reconnect then cancels it
    // explicitly and records the cancellation.
    if ((this.calibration.state === 'running' || this.calibration.state === 'cancelling') && this.pending?.action !== 'reconnect') {
      // Calibration elapsed uses wall-independent session time; progress in 10 ms units.
      const calDirty = this._advanceCalibrationTick();
      if (calDirty) dirty = true;
    }
    if (this.planRun?.status === 'running') {
      const planDirty = this._advancePlanTick();
      if (planDirty) dirty = true;
    }
    if (this.pendingTargetLog && this.clockMs - this.pendingTargetLog.at >= 220) {
      const t = this.pendingTargetLog;
      this.pendingTargetLog = null;
      if (t.value !== t.from) {
        this._addEvent({ kind: 'motion', titleKey: 'ev.target', detailKey: 'ev.targetD', detailVars: { target: t.label } });
        this._addTraffic({ name: 'SETPOINT', result: 'ACCEPTED', bytes: 19, note: `target ${t.label}` });
      }
    }
    if (dirty) this._emit('change');
  }

  // ── target / mode commands ────────────────────────────────────────────────
  _formatTarget(mode = this.mode, t = this.targets[mode]) {
    if (mode === 'velocity') return `${Number(t.omega).toFixed(2)} rad/s`;
    if (mode === 'current') return `Id ${Number(t.id).toFixed(2)} A · Iq ${Number(t.iq).toFixed(2)} A`;
    if (mode === 'position') return `${Number(t.theta).toFixed(2)} rad`;
    return `p ${Number(t.theta).toFixed(2)} rad · v ${Number(t.omega).toFixed(2)} rad/s`;
  }

  _targetSummary() {
    return this._formatTarget();
  }

  setTarget(patch) {
    if (this.planRun?.status === 'running') return { ok: false, code: 'busy' };
    if (this.calibration.state !== 'idle') return { ok: false, code: 'busy' };
    const lim = this._modesTargetLimits();
    const prev = this.targets[this.mode];
    const next = { ...prev };
    let clamped = false;
    const apply = (key, value, min, max) => {
      if (value == null) return;
      const n = Number(value);
      if (!Number.isFinite(n)) return;
      const c = clamp(n, min, max);
      if (Math.abs(c - n) > 1e-9) clamped = true;
      next[key] = c;
    };
    if (this.mode === 'velocity') {
      apply('omega', patch.omega, -lim.speed, lim.speed);
    } else if (this.mode === 'current') {
      apply('id', patch.id, -lim.iq, lim.iq);
      apply('iq', patch.iq, -lim.iq, lim.iq);
    } else if (this.mode === 'position') {
      apply('theta', patch.theta, -lim.pos, lim.pos);
    } else {
      apply('theta', patch.theta, -lim.pos, lim.pos);
      apply('omega', patch.omega, -lim.speed, lim.speed);
      apply('kpTune', patch.kpTune, 0, lim.kp);
      apply('kdTune', patch.kdTune, 0, lim.kd);
      apply('torque', patch.torque, -lim.torque, lim.torque);
    }
    const changed = Object.keys(next).some((k) => next[k] !== prev[k]);
    this.targets[this.mode] = next;
    if (changed && this.output === 'running') {
      this.targetChangedClockMs = this.clockMs;
      this.observation = null;
      this.pendingTargetLog = { at: this.clockMs, value: this._formatTarget(), from: this._formatTarget(this.mode, prev), label: this._formatTarget() };
    }
    return { ok: true, clamped, target: { ...next } };
  }

  resetTarget() {
    const defaults = sim.DEFAULT_TARGETS[this.mode];
    const res = this.setTarget(defaults);
    return res;
  }

  setMode(mode) {
    const valid = ['current', 'velocity', 'position', 'impedance'];
    if (!valid.includes(mode)) return { ok: false, code: 'invalidMode' };
    if (this.planRun?.status === 'running') return { ok: false, code: 'busy' };
    if (this.calibration.state !== 'idle') return { ok: false, code: 'busy' };
    if (this.pending) return { ok: false, code: 'busy' };
    if (this.output !== 'disabled') return { ok: false, code: 'modeLocked' };
    if (this.mode === mode) return { ok: true, unchanged: true };
    let capture = null;
    if (this.recording) capture = this._finishRecordingInternal();
    this.mode = mode;
    this.plant = sim.createPlantState();
    this.zeroOffset = 0;
    this.liveSamples = [];
    this._sampleClockMs = this.clockMs;
    this.observation = null;
    this.targetChangedClockMs = this.clockMs;
    this.pendingTargetLog = null;
    this._addEvent({ kind: 'config', titleKey: 'ev.mode', detailKey: 'ev.modeD', ids: { mode } });
    this._addTraffic({ name: 'SET_MODE', result: 'APPLIED', bytes: 11, note: `${mode.toUpperCase()} · output disabled` });
    this._emit('mode');
    return { ok: true, capture };
  }

  // ── output lifecycle ──────────────────────────────────────────────────────
  arm() {
    if (this.planRun?.status === 'running') return { ok: false, code: 'busy' };
    if (this.calibration.state !== 'idle') return { ok: false, code: 'busy' };
    if (this.pending) return { ok: false, code: 'busy' };
    if (this.output === 'fault') return { ok: false, code: 'faultBlocked' };
    if (this.output !== 'disabled') return { ok: false, code: 'badState' };
    this.pending = { action: 'arm', dueAt: this.clockMs + 300 };
    this._emit('pending');
    return { ok: true };
  }

  start() {
    if (this.planRun?.status === 'running') return { ok: false, code: 'busy' };
    if (this.calibration.state !== 'idle') return { ok: false, code: 'busy' };
    if (this.pending) return { ok: false, code: 'busy' };
    if (this.output === 'fault') return { ok: false, code: 'faultBlocked' };
    if (this.output !== 'armed') return { ok: false, code: 'badState' };
    this.pending = { action: 'start', dueAt: this.clockMs + 300 };
    this._emit('pending');
    return { ok: true };
  }

  stop() {
    if (this.planRun?.status === 'running') {
      const res = this.cancelPlan('stop');
      return { ...res, code: 'planStopped' };
    }
    if (this.calibration.state === 'running' || this.calibration.state === 'cancelling') {
      this._finishCalibrationCancel();
      this.output = 'disabled';
      this.plant.omega = 0;
      this.plant.integral = 0;
      this.pending = null;
      if (this.recording) this._finishRecordingInternal();
      this._addEvent({ kind: 'motion', titleKey: 'ev.stop', detailKey: 'ev.stopD' });
      this._addTraffic({ name: 'STOP', result: 'ACCEPTED', bytes: 10, note: 'STOP aborted calibration' });
      this._emit('change');
      return { ok: true, abortedCalibration: true };
    }
    if (this.pending?.action === 'stop') return { ok: true, alreadyPending: true };
    if (this.output === 'fault') return { ok: false, code: 'faultLatched' };
    if (this.output === 'disabled' && !this.pending) return { ok: false, code: 'alreadyDisabled' };
    // STOP supersedes pending ARM/START and is never blocked by them.
    this.pending = { action: 'stop', dueAt: this.clockMs + 180 };
    this._emit('pending');
    return { ok: true };
  }

  clearFault() {
    if (this.planRun?.status === 'running') return { ok: false, code: 'busy' };
    if (this.calibration.state !== 'idle') return { ok: false, code: 'busy' };
    if (this.pending) return { ok: false, code: 'busy' };
    if (this.output !== 'fault') return { ok: false, code: 'badState' };
    this.pending = { action: 'clear', dueAt: this.clockMs + 260 };
    this._emit('pending');
    return { ok: true };
  }

  setZero() {
    if (this.output !== 'disabled' || this.calibration.state !== 'idle' || this.pending || this.planRun?.status === 'running') {
      return { ok: false, code: 'badState' };
    }
    this.zeroOffset = this.plant.theta;
    this._addEvent({ kind: 'config', titleKey: 'ev.zero', detailKey: 'ev.zeroD' });
    this._addTraffic({ name: 'SET_ZERO', result: 'APPLIED', bytes: 10, note: 'output zero set' });
    this._emit('change');
    return { ok: true };
  }

  // ── drafts / tuning transactions ──────────────────────────────────────────
  _boundFor(param, which) {
    const ref = which === 'min' ? param.minRef : param.maxRef;
    if (!ref) return null;
    if (ref === 'runtime_iq_limit') return this._num(73, 0.6);
    if (ref === 'tuning_current_limit') return this._num(68, 1.0);
    if (ref === 'current_ceiling') return 3.2;
    return null;
  }

  _validateForParam(param, raw) {
    const parsed = parseNumberInput(raw);
    if (parsed === null) return { ok: false, error: 'invalid' };
    let value = parsed;
    if (param.type === 'u32') value = Math.round(value);
    if (Array.isArray(param.allowed) && !param.allowed.includes(value)) {
      return { ok: false, error: 'allowed', allowed: param.allowed };
    }
    let clamped = false;
    const min = param.min ?? this._boundFor(param, 'min');
    const max = param.max ?? this._boundFor(param, 'max');
    if (min != null && value < min) {
      value = min;
      clamped = true;
    }
    if (max != null && value > max) {
      value = max;
      clamped = true;
    }
    return { ok: true, value, clamped };
  }

  stageDraft(idOrName, raw) {
    const id = typeof idOrName === 'number' ? idOrName : NAME_TO_ID.get(idOrName);
    const param = PARAMETER_BY_ID.get(id);
    if (!param) return { ok: false, error: 'unknown' };
    if (param.access === 'ro') return { ok: false, error: 'readonly' };
    const v = this._validateForParam(param, raw);
    if (!v.ok) return v;
    if (nearlyEqual(v.value, this.readback[id])) {
      this.drafts.delete(id);
      return { ok: true, value: v.value, clamped: v.clamped, noChange: true };
    }
    this.drafts.set(id, v.value);
    return { ok: true, value: v.value, clamped: v.clamped };
  }

  discardDraft(id) {
    this.drafts.delete(id);
  }

  discardAllDrafts() {
    this.drafts.clear();
  }

  _proposedMap() {
    const proposed = new Map();
    const explicit = new Set(this.drafts.keys());
    const rb = this.readback;
    const bwDraft = this.drafts.has(108) ? this.drafts.get(108) : null;
    const cwDraft = this.drafts.has(104) ? this.drafts.get(104) : null;
    if (cwDraft != null) {
      const g = sim.deriveLoopGains({ currentBandwidthHz: cwDraft, velocityBandwidthHz: bwDraft ?? (rb[108] ?? 0), plant: sim.MOCK_PLANT });
      proposed.set(64, g.currentKpD);
      proposed.set(65, g.currentKpQ);
      proposed.set(66, g.currentKi);
      proposed.set(67, g.currentKi);
    }
    if (bwDraft != null && bwDraft > 0) {
      const g = sim.deriveLoopGains({
        currentBandwidthHz: cwDraft ?? (rb[104] ?? 150),
        velocityBandwidthHz: bwDraft,
        plant: sim.MOCK_PLANT,
      });
      proposed.set(69, g.velocityKp);
      proposed.set(70, g.velocityKi);
      proposed.set(71, g.positionKp);
    }
    return { proposed, explicit };
  }

  getChanges() {
    const { proposed, explicit } = this._proposedMap();
    const ids = new Set([...explicit, ...proposed.keys()]);
    const out = [];
    for (const id of [...ids].sort((a, b) => a - b)) {
      const param = PARAMETER_BY_ID.get(id);
      if (!param) continue;
      const to = proposed.has(id) ? proposed.get(id) : explicit.has(id) ? this.drafts.get(id) : this.readback[id];
      const from = this.readback[id];
      if (to == null) continue;
      if (nearlyEqual(to, from)) continue;
      out.push({ id, param, from, to, explicit: explicit.has(id) });
    }
    return out;
  }

  _canWriteNow({ allowDuringPlan = false } = {}) {
    if (this.planRun?.status === 'running' && !allowDuringPlan) return { ok: false, code: 'busy' };
    if (this.calibration.state !== 'idle') return { ok: false, code: 'busy' };
    if (this.pending) return { ok: false, code: 'busy' };
    if (this.output !== 'disabled') return { ok: false, code: 'outputActive' };
    return { ok: true };
  }

  applyDrafts(options = {}) {
    const guard = this._canWriteNow({ allowDuringPlan: options.allowDuringPlan === true });
    if (!guard.ok) return guard;
    if (this.drafts.size === 0) return { ok: false, code: 'noDrafts' };
    const changes = this.getChanges();
    if (changes.length === 0) {
      this.drafts.clear();
      return { ok: false, code: 'noDrafts' };
    }
    for (const change of changes) this.readback[change.id] = change.to;
    this.tuningRevision += 1;
    this.readback[idOf('tuning-revision')] = this.tuningRevision;
    this.readback[idOf('tuning-result')] = 2;
    this.readback[idOf('tuning-sequence')] = this._nextSeq();
    this.drafts.clear();
    this.tuningUnsaved = true;
    const event = options.event ?? { kind: 'config', titleKey: 'ev.apply', detailKey: 'ev.applyD', detailVars: { n: changes.length } };
    this._addEvent(event);
    this._addTraffic({ name: 'PARAM_WRITE', result: 'APPLIED', bytes: 10, note: `${changes.length} item(s) · RAM write` });
    this._addTraffic({ name: 'PARAM_READ_BATCH', result: 'OK', bytes: 122, note: 'readback confirmed' });
    this.currentRun.changes.push({
      at: Date.now(),
      elapsedS: Math.round(this.elapsedS * 10) / 10,
      source: options.source ?? 'tuning',
      changes: changes.map((c) => ({ id: c.id, from: c.from, to: c.to })),
    });
    this._emit('applied');
    return { ok: true, changes };
  }

  saveToDevice() {
    const guard = this._canWriteNow();
    if (!guard.ok) return guard;
    if (this.drafts.size > 0) return { ok: false, code: 'draftsPending' };
    if (!this.tuningUnsaved && !this.calUnsaved) return { ok: false, code: 'noChanges' };
    const savedCalibration = this.calUnsaved || this.calSavedSeq != null;
    this.saveSeq += 1;
    this.readback[idOf('store-stored-sequence')] = this.saveSeq;
    this.readback[idOf('store-loaded-sequence')] = this.saveSeq;
    this.readback[idOf('store-state')] = 2;
    this.readback[idOf('store-calibration')] = 1;
    this.tuningUnsaved = false;
    this.calUnsaved = false;
    if (savedCalibration) this.calSavedSeq = this.saveSeq;
    this._addEvent({ kind: 'config', titleKey: 'ev.save', detailKey: 'ev.saveD', detailVars: { seq: this.saveSeq } });
    this._addTraffic({ name: 'PARAM_SAVE', result: 'APPLIED', bytes: 10, note: `store sequence ${this.saveSeq}` });
    this._emit('saved');
    return { ok: true, seq: this.saveSeq };
  }

  // ── captures ──────────────────────────────────────────────────────────────
  startRecording() {
    if (this.planRun?.status === 'running') return { ok: false, code: 'busy' };
    if (this.recording) return { ok: false, code: 'alreadyRecording' };
    this.recording = { startedClockMs: this.clockMs, fromT: this.clockMs / 1000, startedAt: Date.now() };
    this._addEvent({ kind: 'capture', titleKey: 'ev.captureStart', detailKey: 'ev.captureStartD', detailVars: { from: this.recording.fromT.toFixed(2) } });
    this._emit('record');
    return { ok: true };
  }

  _finishRecordingInternal() {
    if (!this.recording) return null;
    const fromT = this.recording.fromT;
    const toT = this.clockMs / 1000;
    let samples = this.liveSamples.filter((s) => s.t >= fromT - 1e-6 && s.t <= toT + 1e-6).map((s) => ({ ...s }));
    if (samples.length === 0) {
      const last = this.liveSamples[this.liveSamples.length - 1];
      if (last) samples = [{ ...last }];
    }
    if (samples.length === 0) {
      this.recording = null;
      return null;
    }
    // Gap count as discontinuities larger than 2.5 sample periods.
    let gapCount = 0;
    for (let i = 1; i < samples.length; i += 1) {
      if (samples[i].t - samples[i - 1].t > 0.025) gapCount += 1;
    }
    const n = this.currentRun.captures.length + 1;
    const duration = Math.max(0.1, Math.round((samples[samples.length - 1].t - samples[0].t) * 10) / 10);
    const capture = {
      id: `cap-${this.currentRun.id}-${n}`,
      n,
      status: 'complete',
      from: samples[0].t,
      to: samples[samples.length - 1].t,
      duration,
      sampleRate: sim.STREAM_RATE_HZ,
      samples,
      gapCount,
      mock: true,
      recordedAt: Date.now(),
    };
    this.recording = null;
    this.currentRun.captures.push(capture);
    this._addEvent({ kind: 'capture', titleKey: 'ev.captureStop', detailKey: 'ev.captureStopD', detailVars: { duration: duration.toFixed(1), samples: samples.length }, ids: { capture: n } });
    return capture;
  }

  stopRecording() {
    if (!this.recording) return { ok: false, code: 'notRecording' };
    const capture = this._finishRecordingInternal();
    this._emit('record');
    return capture ? { ok: true, capture } : { ok: false, code: 'empty' };
  }

  recordingElapsedS() {
    if (!this.recording) return 0;
    return Math.max(0, (this.clockMs - this.recording.startedClockMs) / 1000);
  }

  // ── calibration ───────────────────────────────────────────────────────────
  _stagePreconditionState(stageId) {
    const cfg = this.config;
    const rb = this.readback;
    const shared = [
      { key: 'output', ok: this.output === 'disabled' && this.calibration.state === 'idle' && !this.pending, failKey: 'cal.pre.outputFail' },
      { key: 'commutation', ok: rb[idOf('commutation-valid')] === 1 },
      { key: 'adc', ok: true },
      { key: 'shaft', ok: true, manual: true },
    ];
    if (stageId === 'encoder') {
      return [...shared, { key: 'poles', ok: (rb[idOf('pole-pairs')] ?? 0) >= 2 }];
    }
    if (stageId === 'cogging') {
      return [...shared, { key: 'gains', ok: cfg.velocityKp > 0 || cfg.velocityBandwidthHz > 0 }];
    }
    return shared;
  }

  canStartCalibration(stageId) {
    if (!['encoder', 'cogging'].includes(stageId)) return { ok: false, code: 'notRunnable' };
    if (this.planRun?.status === 'running') return { ok: false, code: 'busy' };
    if (this.calibration.state !== 'idle') return { ok: false, code: 'busy' };
    if (this.pending) return { ok: false, code: 'busy' };
    if (this.drafts.size > 0) return { ok: false, code: 'draftsPending' };
    const states = this._stagePreconditionState(stageId);
    const failed = states.filter((s) => !s.manual && !s.ok);
    if (failed.length) return { ok: false, code: 'precondition', failed: failed.map((f) => f.key) };
    if (this.calStages[stageId]?.status === 'running') return { ok: false, code: 'busy' };
    return { ok: true };
  }

  startCalibration(stageId, { shaftClear = false } = {}) {
    const can = this.canStartCalibration(stageId);
    if (!can.ok) return can;
    if (!shaftClear) return { ok: false, code: 'shaftNotConfirmed' };
    if (this.recording) this._finishRecordingInternal();
    const model = sim.CALIBRATION_STAGE_MODEL[stageId];
    const trace = sim.buildStageTrace(stageId, { outcome: stageId === 'cogging' ? this.calScenarios.cogging : 'valid' });
    const stage = this.calStages[stageId];
    stage.previousStatus = stage.status;
    stage.previousResult = stage.result;
    stage.result = null;
    stage.status = 'running';
    this.calLastCancelled = null;
    this.calibration = {
      state: 'running',
      stageId,
      elapsed: 0,
      durationS: trace.duration,
      startedClockMs: this.clockMs,
      cancelDueAt: null,
      trace,
      result: null,
    };
    this._addEvent({ kind: 'calibration', titleKey: 'ev.calStart', detailKey: 'ev.calStartD', detailVars: { mask: model.mask }, ids: { stageId } });
    this._addTraffic({ name: 'CALIBRATE_START', result: 'ACCEPTED', bytes: 11, note: `mask ${model.mask} · ${stageId}` });
    this._emit('calibration');
    return { ok: true };
  }

  requestCancelCalibration() {
    if (this.calibration.state !== 'running') return { ok: false, code: 'notRunning' };
    this.calibration.state = 'cancelling';
    this.calibration.cancelDueAt = this.clockMs + 620;
    this._addEvent({ kind: 'calibration', titleKey: 'ev.calAbort', detailKey: 'ev.calAbortD', ids: { stageId: this.calibration.stageId } });
    this._addTraffic({ name: 'CALIBRATE_ABORT', result: 'ACCEPTED', bytes: 10, note: 'mock · waiting for drive stop' });
    this._emit('calibration');
    return { ok: true };
  }

  _restoreStageAfterCancel() {
    const stageId = this.calibration.stageId;
    if (!stageId) return;
    const stage = this.calStages[stageId];
    if (stage.previousStatus) {
      stage.status = stage.previousStatus;
      delete stage.previousStatus;
    } else {
      stage.status = 'ready';
    }
    if (stage.previousResult !== undefined) {
      stage.result = stage.previousResult;
      delete stage.previousResult;
    } else {
      stage.result = null;
    }
  }

  _finishCalibrationCancel() {
    const stageId = this.calibration.stageId;
    this._restoreStageAfterCancel();
    this.calLastCancelled = stageId;
    this.calibration = { state: 'idle', stageId: null, elapsed: 0, durationS: 0, startedClockMs: null, cancelDueAt: null };
    this._addEvent({ kind: 'calibration', titleKey: 'ev.calCancelled', detailKey: 'ev.calCancelledD', ids: { stageId } });
    this._addTraffic({ name: 'CALIBRATE_ABORT', result: 'APPLIED', bytes: 10, note: 'drive stopped · previous table kept' });
  }

  _completeCalibration() {
    const stageId = this.calibration.stageId;
    const trace = this.calibration.trace;
    const stage = this.calStages[stageId];
    let success = true;
    let result;
    const changes = [];
    if (stageId === 'encoder') {
      if (this.calScenarios.encoder === 'inconsistent') {
        success = false;
        const values = { 'encoder-lut-status': 3, 'encoder-lut-peak': 0.0029, 'encoder-lut-rms': 0.0014, 'encoder-lut-consistency': 0.41 };
        for (const [name, value] of Object.entries(values)) {
          const id = idOf(name);
          changes.push({ id, from: this.readback[id], to: value });
          this.readback[id] = value;
        }
        result = { kind: 'encoder', status: 'INCONSISTENT', code: 3, peak: 0.0029, rms: 0.0014, consistency: 0.41, knots: 0 };
      } else {
        const values = { 'encoder-lut-enable': 1, 'encoder-lut-status': 1, 'encoder-lut-peak': 0.0042, 'encoder-lut-rms': 0.0019, 'encoder-lut-consistency': 0.88 };
        for (const [name, value] of Object.entries(values)) {
          const id = idOf(name);
          changes.push({ id, from: this.readback[id], to: value });
          this.readback[id] = value;
        }
        result = { kind: 'encoder', status: 'VALID', code: 1, peak: 0.0042, rms: 0.0019, consistency: 0.88, knots: 128 };
      }
    } else {
      if (this.calScenarios.cogging === 'inconsistent') {
        success = false;
        // Audit 2026-12-16 CAL-8: peak 44.5 mA, RMS 13.3 mA, friction 29.2 mA, consistency 0.49.
        const values = { 'cogging-status': 3, 'cogging-peak': 0.0445, 'cogging-rms': 0.0133, 'cogging-friction': 0.0292, 'cogging-consistency': 0.49 };
        for (const [name, value] of Object.entries(values)) {
          const id = idOf(name);
          changes.push({ id, from: this.readback[id], to: value });
          this.readback[id] = value;
        }
        result = { kind: 'cogging', status: 'INCONSISTENT', code: 3, peak: 0.0445, rms: 0.0133, friction: 0.0292, consistency: 0.49, table: 'previous-kept' };
      } else {
        const values = { 'cogging-enable': 1, 'cogging-status': 1, 'cogging-peak': 0.021, 'cogging-rms': 0.011, 'cogging-friction': 0.012, 'cogging-consistency': 0.82 };
        for (const [name, value] of Object.entries(values)) {
          const id = idOf(name);
          changes.push({ id, from: this.readback[id], to: value });
          this.readback[id] = value;
        }
        result = { kind: 'cogging', status: 'VALID', code: 1, peak: 0.021, rms: 0.011, friction: 0.012, consistency: 0.82, table: 'valid' };
      }
    }
    stage.status = success ? 'done' : 'failed';
    delete stage.previousStatus;
    delete stage.previousResult;
    stage.result = result;
    this.calLastTrace = { stageId, trace, success, at: Date.now() };
    // A refused calibration still writes its status registers to RAM (above),
    // but no new table became valid: it must not enable "save calibration".
    // Keep any earlier unsaved valid result; never promote a rejected one.
    if (success) {
      this.calUnsaved = true;
      this.calSavedSeq = null;
    }
    this.calibration = { state: 'idle', stageId: null, elapsed: 0, durationS: 0, startedClockMs: null, cancelDueAt: null };
    this.currentRun.changes.push({
      at: Date.now(),
      elapsedS: Math.round(this.elapsedS * 10) / 10,
      source: 'calibration',
      changes,
    });
    const detailKey = success ? `cal.done.${stageId}` : `cal.fail.${stageId}`;
    const detailVars = success ? {} : { corr: result.consistency.toFixed(2) };
    this._addEvent({
      kind: 'calibration',
      titleKey: success ? 'ev.calDone' : 'ev.calFail',
      detailKey,
      detailVars,
      ids: { stageId },
    });
    this._addTraffic({
      name: 'CALIBRATE_READ',
      result: 'OK',
      bytes: 98,
      note: success ? `${stageId} · commit VALID` : `${stageId} · INCONSISTENT · previous table kept`,
    });
    this._addTraffic({
      name: stageId === 'encoder' ? 'ENCODER_LUT_READ' : 'COGGING_READ',
      result: success ? 'OK' : 'INCONSISTENT',
      bytes: 20,
      note: success ? 'result quality readback' : 'result quality · previous table kept',
    });
    this._emit('calibration-done', { stageId, success });
  }

  // ── plan P-014 ────────────────────────────────────────────────────────────
  startPlan({ authorized = false } = {}) {
    if (!authorized) return { ok: false, code: 'notAuthorized' };
    if (this.planRun?.status === 'running') return { ok: false, code: 'busy' };
    if (this.calibration.state !== 'idle') return { ok: false, code: 'busy' };
    if (this.pending) return { ok: false, code: 'busy' };
    if (this.output === 'fault') return { ok: false, code: 'faultBlocked' };
    if (this.drafts.size > 0) return { ok: false, code: 'draftsPending' };
    const evaluation = sim.evaluateGuardPlan({ config: this.config, speeds: PLAN_SPEEDS, plant: sim.MOCK_PLANT, duration: 6 });
    this.planRun = {
      planId: 'P-014',
      status: 'running',
      stepIndex: 0,
      stepStartedClockMs: this.clockMs,
      startedClockMs: this.clockMs,
      startedAt: Date.now(),
      endedAt: null,
      progress: 0,
      authorized: true,
      baselineBandwidthHz: evaluation.baselineBandwidthHz,
      candidateBandwidthHz: evaluation.candidateBandwidthHz,
      originalTarget: this.targets.velocity.omega,
        originalMode: this.mode,
        applied: false,
        alreadyAtCandidate: false,
        changes: [],
      evaluation,
      result: evaluation,
      cancelled: false,
      error: null,
    };
    this.observation = null;
    this._addEvent({ kind: 'falcon', titleKey: 'ev.planAuth', titleVars: { plan: 'P-014' }, detailKey: 'ev.planAuthD', detailVars: { n: PLAN_STEPS.length } });
    this._enterPlanStep(0);
    this._emit('plan-step');
    return { ok: true };
  }

  _enterPlanStep(stepIndex) {
    const run = this.planRun;
    if (!run) return;
    run.stepIndex = stepIndex;
    run.stepStartedClockMs = this.clockMs;
    const step = PLAN_STEPS[stepIndex];
    if (!step) return;
    if (step.id === 'disarm') {
      const wasActive = this.output !== 'disabled';
      this.pending = null;
      if (this.calibration.state !== 'idle') this._finishCalibrationCancel();
      this.output = 'disabled';
      this.plant.omega = 0;
      this.plant.integral = 0;
      if (wasActive) {
        this._addEvent({ kind: 'motion', titleKey: 'ev.stop', detailKey: 'ev.stopD' });
        this._addTraffic({ name: 'STOP', result: 'ACCEPTED', bytes: 10, note: 'plan pre-step · disarm' });
      }
      if (this.mode !== 'velocity') {
        this.mode = 'velocity';
        this.plant = sim.createPlantState();
        this.zeroOffset = 0;
        this.liveSamples = [];
        this._sampleClockMs = this.clockMs;
        this._addEvent({ kind: 'config', titleKey: 'ev.mode', detailKey: 'ev.modeD', ids: { mode: 'velocity' } });
        this._addTraffic({ name: 'SET_MODE', result: 'APPLIED', bytes: 11, note: 'VELOCITY · plan baseline' });
      }
      this._addTraffic({ name: 'PARAM_READ_BATCH', result: 'OK', bytes: 122, note: 'snapshot before plan' });
      this._addTraffic({ name: 'LIFECYCLE_READ', result: 'OK', bytes: 18, note: 'output disabled · no faults' });
    } else if (step.id === 'baseline') {
      this._startPlanSweep('ev.planBaseline', 'ev.planBaselineD', `plan baseline · current ${run.baselineBandwidthHz} Hz configuration`, { base: run.baselineBandwidthHz });
    } else if (step.id === 'apply') {
      this._stopPlanMotion('apply');
      const candidate = run.candidateBandwidthHz ?? this.config.candidateBandwidthHz;
      const g = sim.deriveLoopGains({ currentBandwidthHz: this.config.currentBandwidthHz, velocityBandwidthHz: candidate, plant: sim.MOCK_PLANT });
      this.drafts.set(idOf('velocity-bandwidth'), candidate);
      this.drafts.set(idOf('velocity-kp'), g.velocityKp);
      this.drafts.set(idOf('velocity-ki'), g.velocityKi);
      this.drafts.set(idOf('position-kp'), g.positionKp);
      const applied = this.applyDrafts({
        source: 'plan',
        allowDuringPlan: true,
        event: { kind: 'config', titleKey: 'ev.planApply', detailKey: 'ev.planApplyD', titleVars: { cand: candidate }, detailVars: { cand: candidate, from: this.config.velocityBandwidthHz } },
      });
      if (applied.ok) {
        run.applied = true;
        run.changes = applied.changes.map((c) => ({ id: c.id, from: c.from, to: c.to }));
      } else if (applied.code === 'noDrafts') {
        // Already at the 80 Hz candidate: comparison is same-config baseline vs
        // candidate and writes nothing. This is not a failed application.
        run.alreadyAtCandidate = true;
      } else {
        run.error = applied.code ?? 'applyFailed';
      }
    } else if (step.id === 'candidate') {
      this._startPlanSweep('ev.planCandidate', 'ev.planCandidateD', `plan candidate · ${run.candidateBandwidthHz} Hz derived gains`, { cand: run.candidateBandwidthHz });
    }
  }

  _startPlanSweep(titleKey, detailKey, note, vars = {}) {
    this.output = 'running';
    this.plant = sim.createPlantState();
    this.zeroOffset = 0;
    this.runStartedClockMs = this.clockMs;
    this.targetChangedClockMs = this.clockMs;
    this.targets.velocity.omega = PLAN_SPEEDS[0];
    this.observation = null;
    this._addEvent({ kind: 'motion', titleKey, detailKey, titleVars: vars, detailVars: vars });
    this._addTraffic({ name: 'ARM', result: 'APPLIED', bytes: 10, note: note });
    this._addTraffic({ name: 'START', result: 'APPLIED', bytes: 10, note: note });
    this._addTraffic({ name: 'SETPOINT', result: 'ACCEPTED', bytes: 19, note: '0.5 / 1 / 3 / 6 rad/s' });
  }

  _stopPlanMotion(reason) {
    if (this.output === 'running' || this.output === 'armed') {
      this.output = 'disabled';
      this.plant.omega = 0;
      this.plant.integral = 0;
      this._addEvent({ kind: 'motion', titleKey: 'ev.stop', detailKey: 'ev.stopD' });
      this._addTraffic({ name: 'STOP', result: 'ACCEPTED', bytes: 10, note: `plan · ${reason}` });
    } else {
      this.output = 'disabled';
    }
  }

  _advancePlanTick() {
    const run = this.planRun;
    if (!run || run.status !== 'running') return false;
    const step = PLAN_STEPS[run.stepIndex];
    if (!step) return false;
    const elapsed = this.clockMs - run.stepStartedClockMs;
    if (step.id === 'baseline' || step.id === 'candidate') {
      const p = clamp(elapsed / step.durMs, 0, 1);
      const idx = Math.min(PLAN_SPEEDS.length - 1, Math.floor(p * PLAN_SPEEDS.length));
      const next = PLAN_SPEEDS[idx];
      if (this.targets.velocity.omega !== next) {
        this.targets.velocity.omega = next;
        this.targetChangedClockMs = this.clockMs;
      }
      run.progress = this._planProgress(run);
      if (elapsed >= step.durMs) {
        if (run.stepIndex + 1 >= PLAN_STEPS.length - 1) {
          this._finishPlan();
          return true;
        }
        this._enterPlanStep(run.stepIndex + 1);
        run.progress = this._planProgress(run);
        return true;
      }
      return false;
    }
    run.progress = this._planProgress(run);
    if (elapsed >= step.durMs) {
      const next = run.stepIndex + 1;
      if (next >= PLAN_STEPS.length - 1) {
        this._finishPlan();
        return true;
      }
      this._enterPlanStep(next);
      run.progress = this._planProgress(run);
      return true;
    }
    return false;
  }

  _planProgress(run) {
    let before = 0;
    for (let i = 0; i < run.stepIndex; i += 1) before += PLAN_STEPS[i].durMs ?? 0;
    const cur = PLAN_STEPS[run.stepIndex];
    const elapsed = cur?.durMs ? clamp(this.clockMs - run.stepStartedClockMs, 0, cur.durMs) : 0;
    return clamp((before + elapsed) / PLAN_TOTAL_MS, 0, 1);
  }

  _finishPlan() {
    const run = this.planRun;
    if (!run) return;
    this._stopPlanMotion('review');
    this.targets.velocity.omega = run.originalTarget ?? 3.0;
    this.targetChangedClockMs = this.clockMs;
    run.targetRestored = true;
    run.status = 'done';
    run.stepIndex = PLAN_STEPS.length - 1;
    run.progress = 1;
      run.endedAt = Date.now();
      run.lastTarget = this.targets.velocity.omega;
      this._addEvent({ kind: 'falcon', titleKey: 'ev.planDone', titleVars: { plan: 'P-014' }, detailKey: run.applied ? 'ev.planDoneD' : 'ev.planDoneNoChangeD', detailVars: { cand: run.candidateBandwidthHz } });
      this._addTraffic({ name: 'PARAM_READ_BATCH', result: 'OK', bytes: 122, note: run.applied ? 'plan end · unsaved RAM changes' : 'plan end · no RAM write by plan' });
      this._emit('plan-done');
  }

  cancelPlan(reason = 'operator') {
    const run = this.planRun;
    if (!run || run.status !== 'running') return { ok: false, code: 'notRunning' };
    this._stopPlanMotion('cancel');
    if (run.originalTarget != null) {
      this.targets.velocity.omega = run.originalTarget;
      this.targetChangedClockMs = this.clockMs;
    }
    run.status = 'cancelled';
    run.cancelled = true;
    run.cancelReason = reason;
    run.endedAt = Date.now();
    run.progress = this._planProgress(run);
    const detailKey = run.applied ? 'plan.cancelledAfter' : 'plan.cancelledBefore';
    this._addEvent({ kind: 'falcon', titleKey: 'ev.planCancel', titleVars: { plan: 'P-014' }, detailKey, detailVars: { cand: run.candidateBandwidthHz } });
    this._emit('plan-cancelled');
    return { ok: true };
  }

  clearPlanRun() {
    if (this.planRun?.status === 'running') return { ok: false, code: 'busy' };
    this.planRun = null;
    this._emit('plan-cleared');
    return { ok: true };
  }

  // ── events / fault injection ──────────────────────────────────────────────
  injectFault(kind = 'overcurrent') {
    if (kind === 'overspeed') {
      this.fault = { code: 'OVER_SPEED', bit: 12, at: Date.now(), labelKey: 'bench.faultOverspeed' };
    } else {
      this.fault = makeFault();
    }
    this.pending = null;
    if (this.calibration.state !== 'idle') this._finishCalibrationCancel();
    if (this.planRun?.status === 'running') {
      // A protection event ends any active plan motion immediately: restore
      // the pre-plan target, stop output, record the cancellation and emit.
      this.cancelPlan('fault');
    }
    this.output = 'fault';
    this.plant.omega = 0;
    this.plant.integral = 0;
    this.observation = null;
    this._addEvent({ kind: 'fault', titleKey: 'ev.fault', detailKey: 'ev.faultD', detailVars: { fault: this.fault.code, bit: this.fault.bit } });
    this._addTraffic({ name: 'STATUS_READ', result: 'OK', bytes: 31, note: `fault latched · bit ${this.fault.bit} · injected` });
    this._emit('fault');
    return { ok: true, fault: this.fault };
  }

  injectGap(durationMs = 180) {
    const ms = clamp(Number(durationMs) || 180, 20, 2000);
    this.gapUntilClock = this.clockMs + ms;
    return { ok: true, untilS: this.gapUntilClock / 1000 };
  }

  reconnect() {
    if (this.pending?.action === 'reconnect') return { ok: true, alreadyPending: true };
    if (this.planRun?.status === 'running') this.cancelPlan('reconnect');
    this.pending = { action: 'reconnect', dueAt: this.clockMs + 520 };
    this._emit('pending');
    return { ok: true };
  }

  _reconnectNow() {
    if (this.recording) this._finishRecordingInternal();
    if (this.calibration.state !== 'idle') this._finishCalibrationCancel();
    this.connection.generation += 1;
    this.connection.sessionId += 1;
    this.seq += 1;
    this.output = 'disabled';
    this.pending = null;
    this.fault = null;
    this.plant = sim.createPlantState();
    this.zeroOffset = 0;
    this.liveSamples = [];
    this._sampleClockMs = this.clockMs;
    this.observation = null;
    this.gapUntilClock = 0;
    this.recording = null;
    this.calibration = { state: 'idle', stageId: null, elapsed: 0, durationS: 0, startedClockMs: null, cancelDueAt: null };
    for (const stage of Object.values(this.calStages)) {
      delete stage.previousStatus;
      delete stage.previousResult;
    }
    this.targetChangedClockMs = this.clockMs;
    this._addEvent({ kind: 'system', titleKey: 'ev.reconnect', detailKey: 'ev.reconnectD', detailVars: { gen: this.connection.generation } });
    this._addTraffic({ name: 'HELLO', result: 'OK', bytes: 14, note: `new generation ${this.connection.generation} · motion does not resume` });
    this._addTraffic({ name: 'STATUS_READ', result: 'OK', bytes: 31, note: 'output disabled · no faults' });
    this._emit('reconnect');
  }

  // ── exports / helpers ─────────────────────────────────────────────────────
  /** Snapshot for the device dossier and plan export. No secrets. */
  dossierSnapshot() {
    const rb = this.readback;
    return {
      mock: true,
      source: 'Mock · Virtual Motor profile',
      session: this.connection.sessionId,
      generation: this.connection.generation,
      device: this.device,
      mode: this.mode,
      output: this.effectiveOutput,
      fault: this.fault?.code ?? null,
      store: { state: rb[idOf('store-state')], sequence: this.saveSeq, restored: rb[idOf('store-calibration')] === 1 },
      tuning: {
        revision: this.tuningRevision,
        unsaved: this.tuningUnsaved,
        manual: this.config.velocityBandwidthHz === 0,
        bandwidthHz: this.config.velocityBandwidthHz,
      },
      calibration: { statuses: Object.fromEntries(Object.entries(this.calStages).map(([k, v]) => [k, v.status])), unsaved: this.calUnsaved },
      parameters: { total: 122, schema: 1, fingerprint: this.device.fingerprint, snapshot: this.device.snapshot },
    };
  }

  setCalScenario(stage, outcome) {
    if (stage === 'encoder' || stage === 'cogging') this.calScenarios[stage] = outcome;
  }
}

export { PLAN_STEPS, PLAN_SPEEDS, PLAN_TOTAL_MS };
