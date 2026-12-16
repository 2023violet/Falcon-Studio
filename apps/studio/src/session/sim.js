/**
 * Deterministic mock plant + loop model for the design preview.
 *
 * This is NOT firmware, NOT a validated motor model and NOT physical evidence.
 * It exists so the interaction prototype can draw coherent, reproducible traces
 * and compute review metrics from the same samples it plots.
 *
 * Model values follow the public Board1 evidence snapshot (2026-12-16):
 *   2804 bare rotor, 7 pole pairs, 12 V, Rs ≈ 3.2 Ω, Ld ≈ 0.90 mH, Lq ≈ 0.95 mH,
 *   flux ≈ 3.4 mWb, J ≈ 1.53e-6 kg·m², B ≈ 2.1e-4 N·m·s/rad.
 * Gain rules mirror the public Host tuning script, used here as a preview rule:
 *   current: Kp = L·ωc, Ki = Rs·ωc
 *   velocity: Kp = J·ωc / Kt, Ki = 0.25·Kp·ωc
 *   position: Kp = 0.25·min(ωc, 2π·30 Hz)
 *
 * The mock profile starts where the bench snapshot stands: 60 Hz-equivalent
 * manual gains, velocity bandwidth 0. The 80 Hz candidate is derived.
 */

export const MOCK_PLANT = Object.freeze({
  rs: 3.2,
  ld: 0.0009,
  lq: 0.00095,
  flux: 0.0034,
  polePairs: 7,
  kt: 1.5 * 7 * 0.0034, // 0.0357 N·m/A
  inertia: 1.526e-6,
  damping: 2.1e-4,
  frictionTorque: 0.00004,
  coggingTorque: 0.00072,
  busNominal: 12.0,
  currentSampleRateHz: 100, // host-visible mock trace rate
  fastCurrentRateHz: 10000,
});

export const STREAM_RATE_HZ = 100;
export const REVIEW_BAND_MIN_RAD_S = 0.1;
export const REVIEW_BAND_PCT = 0.05;

export const DEFAULT_TARGETS = Object.freeze({
  current: Object.freeze({ id: 0, iq: 0.4 }),
  velocity: Object.freeze({ omega: 3.0 }),
  position: Object.freeze({ theta: 1.0 }),
  impedance: Object.freeze({ theta: 0.2, omega: 0.0, kpTune: 0.02, kdTune: 0.00035, torque: 0.0 }),
});

export function deriveLoopGains({ currentBandwidthHz, velocityBandwidthHz, plant = MOCK_PLANT }) {
  const wcC = 2 * Math.PI * currentBandwidthHz;
  const wcV = 2 * Math.PI * velocityBandwidthHz;
  const velocityKp = (plant.inertia * wcV) / plant.kt;
  return {
    currentKpD: plant.ld * wcC,
    currentKpQ: plant.lq * wcC,
    currentKi: plant.rs * wcC,
    velocityKp: velocityKp,
    velocityKi: 0.25 * velocityKp * wcV,
    positionKp: 0.25 * Math.min(wcV, 2 * Math.PI * 30),
  };
}

/** Equivalent velocity bandwidth for a pair of manual gains (preview estimate). */
export function equivalentBandwidthHz({ velocityKp, plant = MOCK_PLANT }) {
  if (!(velocityKp > 0)) return 0;
  return (velocityKp * plant.kt) / (plant.inertia * 2 * Math.PI);
}

export function resolveGains(config, plant = MOCK_PLANT) {
  const derived = deriveLoopGains({
    currentBandwidthHz: config.currentBandwidthHz ?? 150,
    velocityBandwidthHz: config.velocityBandwidthHz ?? 0,
    plant,
  });
  if (config.velocityBandwidthHz > 0) return { ...derived, source: 'derived' };
  return {
    currentKpD: derived.currentKpD,
    currentKpQ: derived.currentKpQ,
    currentKi: derived.currentKi,
    velocityKp: config.velocityKp,
    velocityKi: config.velocityKi,
    positionKp: config.positionKp,
    source: 'manual',
  };
}

export function reviewBandFor(targetAbs) {
  return Math.max(REVIEW_BAND_PCT * Math.abs(targetAbs), REVIEW_BAND_MIN_RAD_S);
}

export function createPlantState() {
  return {
    theta: 0,
    omega: 0,
    integral: 0,
    t: 0,
    iqRef: 0,
    idRef: 0,
    omegaRef: null,
    thetaRef: null,
  };
}

/**
 * Advance one internal step. Config:
 * {mode, enabled, target, gains, iqLimit, velocityLimit, plant, extraDamping}
 */
function stepInternal(state, dt, cfg) {
  const plant = cfg.plant ?? MOCK_PLANT;
  const target = cfg.target ?? {};
  const gains = cfg.gains;
  const iqLimit = cfg.iqLimit ?? 0.6;
  const velocityLimit = cfg.velocityLimit ?? 12;
  let iqCmd = 0;
  let idCmd = 0;
  let omegaRef = null;
  let thetaRef = null;

  if (cfg.enabled) {
    if (cfg.mode === 'current') {
      idCmd = Number(target.id ?? 0);
      iqCmd = Number(target.iq ?? 0);
      idCmd = Math.max(-iqLimit, Math.min(iqLimit, idCmd));
    } else if (cfg.mode === 'velocity') {
      omegaRef = Number(target.omega ?? 0);
      const e = omegaRef - state.omega;
      const integralNext = state.integral + e * dt;
      const raw = gains.velocityKp * e + gains.velocityKi * integralNext;
      // Conditional integration (anti-windup).
      if ((raw < iqLimit && raw > -iqLimit) || Math.sign(e) !== Math.sign(raw)) {
        state.integral = integralNext;
      }
      iqCmd = gains.velocityKp * e + gains.velocityKi * state.integral;
    } else if (cfg.mode === 'position') {
      thetaRef = Number(target.theta ?? 0);
      const posError = thetaRef - state.theta;
      omegaRef = Math.max(-velocityLimit, Math.min(velocityLimit, gains.positionKp * posError));
      const e = omegaRef - state.omega;
      const integralNext = state.integral + e * dt;
      const raw = gains.velocityKp * e + gains.velocityKi * integralNext;
      if ((raw < iqLimit && raw > -iqLimit) || Math.sign(e) !== Math.sign(raw)) {
        state.integral = integralNext;
      }
      iqCmd = gains.velocityKp * e + gains.velocityKi * state.integral;
    } else if (cfg.mode === 'impedance') {
      thetaRef = Number(target.theta ?? 0);
      omegaRef = Number(target.omega ?? 0);
      const kpTune = Number(target.kpTune ?? 0);
      const kdTune = Number(target.kdTune ?? 0);
      const torqueFF = Number(target.torque ?? 0);
      const torque =
        kpTune * (thetaRef - state.theta) +
        kdTune * (omegaRef - state.omega) +
        torqueFF;
      iqCmd = torque / plant.kt;
    }
    iqCmd = Math.max(-iqLimit, Math.min(iqLimit, iqCmd));
  }

  state.iqRef = iqCmd;
  state.idRef = idCmd;
  state.omegaRef = omegaRef;
  state.thetaRef = thetaRef;

  // Plant integration (semi-implicit Euler).
  const effDamping = cfg.extraDamping ?? plant.damping;
  const friction = plant.frictionTorque * Math.tanh(state.omega / 0.02);
  const cog =
    plant.coggingTorque *
    (Math.sin(plant.polePairs * state.theta) +
      0.35 * Math.sin(2 * plant.polePairs * state.theta + 0.7) +
      0.2 * Math.sin(3 * state.theta + 1.3) +
      0.15 * Math.sin(36 * state.theta));
  const disturbance = 0.00003 * Math.sin(2 * Math.PI * 11.7 * state.t);
  const torque = plant.kt * iqCmd - effDamping * state.omega - friction - cog + disturbance;
  state.omega += (torque / plant.inertia) * dt;
  state.theta += state.omega * dt;
  state.t += dt;
}

/** Convert live plant state into one host-visible telemetry sample. */
export function sampleState(state, cfg, t) {
  const plant = cfg.plant ?? MOCK_PLANT;
  const iqRef = state.iqRef;
  const phase = Math.sin(2 * Math.PI * 13.0 * t);
  const iq = Math.max(-1.2, Math.min(1.2, iqRef + 0.0004 * phase));
  const id = state.idRef + 0.0003 * Math.sin(2 * Math.PI * 9.0 * t + 0.4);
  return {
    t,
    theta: state.theta,
    omega: state.omega,
    iq,
    id,
    iqRef,
    idRef: state.idRef,
    omegaRef: state.omegaRef,
    thetaRef: state.thetaRef,
    bus: plant.busNominal + 0.05 * Math.sin(2 * Math.PI * 0.31 * t + 0.2),
    faultBits: cfg.faultBits ?? 0,
    valid: cfg.enabled !== false,
  };
}

/** Advance the shared plant by one small step (used by the live mock session). */
export function stepPlant(state, dt, cfg) {
  stepInternal(state, dt, cfg);
}

/**
 * Produce a complete deterministic velocity trace for analysis / plan previews.
 * Internal step 1 ms; host-visible samples at 100 Hz.
 */
export function simulateTrace({
  mode = 'velocity',
  target,
  gains,
  iqLimit = 0.6,
  velocityLimit = 12,
  plant = MOCK_PLANT,
  duration = 6,
  sampleRate = STREAM_RATE_HZ,
  extraDamping = null,
}) {
  const state = createPlantState();
  const cfg = {
    mode,
    enabled: true,
    target,
    gains,
    iqLimit,
    velocityLimit,
    plant,
    extraDamping: extraDamping ?? (mode === 'current' ? 0.02 : null),
  };
  const dt = 0.001;
  const sampleEvery = Math.max(1, Math.round(1 / (dt * sampleRate)));
  const samples = [];
  let k = 0;
  const total = Math.round(duration / dt);
  for (let i = 0; i < total; i += 1) {
    stepInternal(state, dt, cfg);
    if (k % sampleEvery === 0) samples.push(sampleState(state, cfg, state.t));
    k += 1;
  }
  return samples;
}

/** Standard deviation over the final `windowS` seconds (mock measurement definition). */
export function analyzeSteady(samples, target, { windowS = 2, band = null, sampleRate = STREAM_RATE_HZ } = {}) {
  const n = Math.min(samples.length, Math.round(windowS * sampleRate));
  if (n < 10) return null;
  const slice = samples.slice(samples.length - n);
  const mean = slice.reduce((a, s) => a + s.omega, 0) / n;
  const variance = slice.reduce((a, s) => a + (s.omega - mean) ** 2, 0) / n;
  const sigma = Math.sqrt(variance);
  const limit = band ?? reviewBandFor(target);
  return {
    mean,
    sigma,
    pct: Math.abs(target) > 1e-9 ? (sigma / Math.abs(target)) * 100 : null,
    band: limit,
    pass: sigma <= limit + 1e-12,
    samples: n,
    from: slice[0]?.t ?? 0,
    to: slice[n - 1]?.t ?? 0,
    target,
  };
}

/**
 * Compare the current manual 60 Hz-equivalent setup with the 80 Hz derived candidate.
 * Speeds are the low-speed guard set used by the prototype plan P-014.
 */
export function evaluateGuardPlan({ config, speeds = [0.5, 1, 3, 6], plant = MOCK_PLANT, duration = 6 }) {
  const beforeGains = resolveGains(config, plant);
  const afterGains = deriveLoopGains({
    currentBandwidthHz: config.currentBandwidthHz,
    velocityBandwidthHz: config.candidateBandwidthHz ?? 80,
    plant,
  });
  const rows = speeds.map((speed) => {
    const band = reviewBandFor(speed);
    const beforeTrace = simulateTrace({
      mode: 'velocity',
      target: { omega: speed },
      gains: beforeGains,
      iqLimit: config.iqLimit,
      velocityLimit: config.velocityLimit,
      plant,
      duration,
    });
    const afterTrace = simulateTrace({
      mode: 'velocity',
      target: { omega: speed },
      gains: afterGains,
      iqLimit: config.iqLimit,
      velocityLimit: config.velocityLimit,
      plant,
      duration,
    });
    const before = analyzeSteady(beforeTrace, speed, { band });
    const after = analyzeSteady(afterTrace, speed, { band });
    return { speed, band, before, after };
  });
  const beforePass = rows.filter((r) => r.before.pass).length;
  const afterPass = rows.filter((r) => r.after.pass).length;
  return {
    rows,
    beforePass,
    afterPass,
    total: rows.length,
    beforeGains,
    afterGains,
    candidateBandwidthHz: config.candidateBandwidthHz ?? 80,
  };
}

// ── Calibration trace helpers (mock stage shapes, not device data) ─────────────

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const ramp = (t, a, b) => smooth((t - a) / (b - a));

function travelFromSpeed(t, speed, segments) {
  // Integrate a piecewise speed profile analytically by stepping at 1 ms.
  let theta = 0;
  const dt = 0.001;
  for (let s = 0; s < t; s += dt) {
    let w = 0;
    for (const seg of segments) {
      if (s >= seg.from && s < seg.to) {
        const u = (s - seg.from) / (seg.to - seg.from);
        w = seg.value * (seg.ease === 'smooth' ? smooth(u) : 1);
        break;
      }
    }
    theta += w * dt;
  }
  return theta;
}

export function buildStageTrace(stageId, { outcome = 'valid' } = {}) {
  const sampleRate = STREAM_RATE_HZ;
  const dt = 1 / sampleRate;
  const samples = [];
  if (stageId === 'encoder') {
    const duration = 4.8;
    const speedSegments = [
      { from: 0.9, to: 1.4, value: 1.8, ease: 'smooth' },
      { from: 1.4, to: 3.1, value: 1.8 },
      { from: 3.1, to: 3.45, value: 0 },
      { from: 3.45, to: 4.35, value: -1.8 },
      { from: 4.35, to: 4.55, value: -0.9, ease: 'smooth' },
    ];
    // Easier to integrate incrementally for the plotted trace.
    let theta = 0;
    let w = 0;
    let field = 0;
    const phases = [
      { key: 'cal.phase.field', from: 0, to: 0.8 },
      { key: 'cal.phase.lead', from: 0.8, to: 1.4 },
      { key: 'cal.phase.forward', from: 1.4, to: 3.1 },
      { key: 'cal.phase.turn', from: 3.1, to: 3.45 },
      { key: 'cal.phase.backward', from: 3.45, to: 4.35 },
      { key: 'cal.phase.fit', from: 4.35, to: 4.8 },
    ];
    for (let t = 0; t < duration; t += dt) {
      const fieldTarget = t < 0.15 ? 0 : t < 0.75 ? 0.5 * ramp(t, 0.15, 0.75) : t < 4.05 ? 0.5 : 0.5 * (1 - ramp(t, 4.05, 4.45));
      field += (fieldTarget - field) * Math.min(1, dt / 0.045);
      let wTarget = 0;
      if (t >= 0.9 && t < 1.4) wTarget = 1.8 * smooth((t - 0.9) / 0.5);
      else if (t >= 1.4 && t < 3.1) wTarget = 1.8;
      else if (t >= 3.1 && t < 3.45) wTarget = 0;
      else if (t >= 3.45 && t < 4.35) wTarget = -1.8;
      else if (t >= 4.35 && t < 4.55) wTarget = -1.8 * (1 - smooth((t - 4.35) / 0.2));
      w += (wTarget - w) * Math.min(1, dt / 0.04);
      theta += w * dt;
      const ripple = 0.012 * Math.sin(2 * Math.PI * 8 * t);
      samples.push({
        t,
        field,
        fieldRef: fieldTarget,
        theta,
        thetaRef: theta,
        omega: w,
        omegaRef: wTarget,
        iq: field * 0.0 + 0.012 * Math.sin(2 * Math.PI * 3 * t),
        iqRef: 0,
      });
    }
    return {
      stageId,
      duration,
      sampleRate,
      phases,
      samples,
      lanes: [
        { id: 'field', labelKey: 'cal.lane.fieldCurrent', unit: 'A', target: 'fieldRef', measured: 'field', decimals: 2 },
        { id: 'travel', labelKey: 'cal.lane.rotorTravel', unit: 'rad', target: 'thetaRef', measured: 'theta', decimals: 2 },
      ],
    };
  }
  if (stageId === 'cogging') {
    const duration = 5.2;
    let theta = 0;
    let w = 0;
    let field = 0;
    const phases = [
      { key: 'cal.phase.position', from: 0, to: 0.6 },
      { key: 'cal.phase.forward', from: 0.6, to: 2.5 },
      { key: 'cal.phase.turn', from: 2.5, to: 2.9 },
      { key: 'cal.phase.backward', from: 2.9, to: 4.7 },
      { key: 'cal.phase.fit', from: 4.7, to: 5.2 },
    ];
    const inconsistent = outcome === 'inconsistent';
    for (let t = 0; t < duration; t += dt) {
      let wTarget = 0;
      if (t >= 0.6 && t < 0.9) wTarget = 1.7 * smooth((t - 0.6) / 0.3);
      else if (t >= 0.9 && t < 2.5) wTarget = 1.7;
      else if (t >= 2.5 && t < 2.9) wTarget = 0;
      else if (t >= 2.9 && t < 3.2) wTarget = -1.7 * smooth((t - 2.9) / 0.3);
      else if (t >= 3.2 && t < 4.7) wTarget = -1.7;
      w += (wTarget - w) * Math.min(1, dt / 0.04);
      theta += w * dt;
      const direction = Math.sign(wTarget);
      const base = 0.004;
      const rippleAmp = inconsistent ? 0.0095 : 0.006;
      const ripple = rippleAmp * (Math.sin(7 * theta + (inconsistent ? 0.25 : 0)) + 0.35 * Math.sin(14 * theta + 0.7)) + 0.0015 * Math.sin(2 * Math.PI * 1.3 * t);
      const iqRef = wTarget === 0 ? 0.002 : base + 0.0006 * Math.abs(w) + 0;
      const iq = Math.max(0, iqRef + ripple + 0.0008 * Math.sin(2 * Math.PI * 11 * t));
      samples.push({ t, theta, thetaRef: theta, omega: w, omegaRef: wTarget, iq, iqRef, field: iq });
    }
    return {
      stageId,
      duration,
      sampleRate,
      phases,
      samples,
      lanes: [
        { id: 'speed', labelKey: 'cal.lane.rotorSpeed', unit: 'rad/s', target: 'omegaRef', measured: 'omega', decimals: 2 },
        { id: 'iq', labelKey: 'cal.lane.iq', unit: 'A', target: 'iqRef', measured: 'iq', decimals: 3 },
      ],
    };
  }
  return { stageId, duration: 0, sampleRate, phases: [], samples: [], lanes: [] };
}

/** Calibration results used by the mock commissioning flow. */
export const CALIBRATION_STAGE_MODEL = Object.freeze({
  baseline: {
    index: 1,
    code: 'CAL-1…5',
    mask: 3,
    durationS: 3.6,
    phases: [
      { key: 'cal.phase.adc', from: 0, to: 0.25 },
      { key: 'cal.phase.rotor', from: 0.25, to: 0.55 },
      { key: 'cal.phase.electrical', from: 0.55, to: 0.9 },
      { key: 'cal.phase.commit', from: 0.9, to: 1 },
    ],
  },
  inertia: {
    index: 2,
    code: 'CAL-7',
    mask: 8,
    durationS: 3.4,
    phases: [
      { key: 'cal.phase.excite', from: 0, to: 0.75 },
      { key: 'cal.phase.fit', from: 0.75, to: 0.95 },
      { key: 'cal.phase.commit', from: 0.95, to: 1 },
    ],
  },
  encoder: { index: 3, code: 'CAL-9', mask: 32, durationS: 4.8 },
  cogging: { index: 4, code: 'CAL-8', mask: 16, durationS: 5.2 },
});

/** Lane descriptions for a calibration stage, known before any trace exists. */
export function stageLanes(stageId) {
  if (stageId === 'encoder') {
    return [
      { id: 'field', labelKey: 'cal.lane.fieldCurrent', unit: 'A', target: 'fieldRef', measured: 'field', decimals: 2, minSpan: 0.2 },
      { id: 'travel', labelKey: 'cal.lane.rotorTravel', unit: 'rad', target: 'thetaRef', measured: 'theta', decimals: 2, minSpan: 0.2 },
    ];
  }
  if (stageId === 'cogging') {
    return [
      { id: 'speed', labelKey: 'cal.lane.rotorSpeed', unit: 'rad/s', target: 'omegaRef', measured: 'omega', decimals: 2, minSpan: 0.5 },
      { id: 'iq', labelKey: 'cal.lane.iq', unit: 'A', target: 'iqRef', measured: 'iq', decimals: 3, minSpan: 0.1 },
    ];
  }
  return [];
}
