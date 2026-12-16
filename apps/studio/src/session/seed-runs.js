/**
 * Two example runs for the Record workspace. Everything here is explicitly
 * example/mock content: the 60 Hz manual bench state and the commissioning
 * narrative mirror public Hollow-Gimbal evidence, but no sample is a device
 * measurement. Example runs are read-only in the UI.
 */
import { MOCK_PLANT, deriveLoopGains, simulateTrace } from './sim.js';

const baseGains60 = {
  velocityKp: 0.016114,
  velocityKi: 1.5187,
  positionKp: 47.12,
  currentKpD: 0.8482,
  currentKpQ: 0.8954,
  currentKi: 3016,
};

function seedCapture() {
  const samples = simulateTrace({
    mode: 'velocity',
    target: { omega: 3.0 },
    gains: baseGains60,
    iqLimit: 0.6,
    velocityLimit: 12,
    plant: MOCK_PLANT,
    duration: 6,
  });
  return {
    id: 'cap-example-1',
    n: 1,
    status: 'complete',
    from: 0,
    to: 6,
    duration: 6,
    sampleRate: 100,
    samples,
    example: true,
    gapCount: 0,
  };
}

/** @param {{ now: number }} options */
export function createSeedRuns({ now }) {
  const ten = deriveLoopGains({ currentBandwidthHz: 150, velocityBandwidthHz: 10, plant: MOCK_PLANT });
  const yesterday = now - 26 * 3600 * 1000;
  const threeHoursAgo = now - 3 * 3600 * 1000;

  const r041 = {
    id: 'R-041',
    kind: 'baseline',
    live: false,
    example: true,
    titleKey: 'rec.seed.r041.title',
    summaryKey: 'rec.seed.r041.summary',
    startedAt: threeHoursAgo,
    endedAt: threeHoursAgo + 6 * 60 * 1000 + 12 * 1000,
    durationS: 372,
    source: 'Mock archive',
    events: [
      { at: threeHoursAgo, elapsedS: 0, kind: 'system', titleKey: 'seed.r041.e1', detailKey: 'seed.r041.e1d' },
      { at: threeHoursAgo + 12_000, elapsedS: 12, kind: 'motion', titleKey: 'seed.r041.e2', detailKey: 'seed.r041.e2d' },
      { at: threeHoursAgo + 278_000, elapsedS: 278, kind: 'falcon', titleKey: 'seed.r041.e3', detailKey: 'seed.r041.e3d' },
      { at: threeHoursAgo + 352_000, elapsedS: 352, kind: 'config', titleKey: 'seed.r041.e4', detailKey: 'seed.r041.e4d' },
    ],
    captures: [seedCapture()],
    changes: [{
      at: threeHoursAgo + 300_000,
      elapsedS: 300,
      source: 'config',
      changes: [
        { id: 108, from: 10, to: 0 },
        { id: 69, from: ten.velocityKp, to: 0.016114 },
        { id: 70, from: ten.velocityKi, to: 1.5187 },
        { id: 71, from: ten.positionKp, to: 47.12 },
      ],
    }],
    traffic: [
      { t: 0.0, id: '0x01', seq: 0, name: 'HELLO', result: 'OK', bytes: 14, note: 'mock example · session 07' },
      { t: 0.01, id: '0x02', seq: 1, name: 'CAPABILITY_READ', result: 'OK', bytes: 29, note: 'capability 0x00FF · 122 params' },
      { t: 0.02, id: '0x03', seq: 2, name: 'STATUS_READ', result: 'OK', bytes: 31, note: 'output locked · no faults' },
      { t: 0.1, id: '0x41', seq: 3, name: 'TELEMETRY_STREAM', result: 'ACCEPTED', bytes: 10, note: 'mock example stream' },
      { t: 0.6, id: '0x14', seq: 5, name: 'SET_MODE', result: 'APPLIED', bytes: 11, note: 'VELOCITY · output disabled' },
      { t: 12.0, id: '0x12', seq: 6, name: 'ARM', result: 'APPLIED', bytes: 10, note: 'example only' },
      { t: 12.1, id: '0x13', seq: 7, name: 'START', result: 'APPLIED', bytes: 10, note: 'output-side target' },
      { t: 12.2, id: '0x10', seq: 8, name: 'SETPOINT', result: 'ACCEPTED', bytes: 19, note: 'sweep 0.5 → 6 rad/s' },
      { t: 364.0, id: '0x11', seq: 12, name: 'STOP', result: 'ACCEPTED', bytes: 10, note: 'INHIBIT confirmed' },
      { t: 365.0, id: '0x32', seq: 14, name: 'PARAM_SAVE', result: 'APPLIED', bytes: 10, note: 'mock example · seq 14' },
    ],
  };

  const r040 = {
    id: 'R-040',
    kind: 'calibration',
    live: false,
    example: true,
    titleKey: 'rec.seed.r040.title',
    summaryKey: 'rec.seed.r040.summary',
    startedAt: yesterday,
    endedAt: yesterday + 2 * 60 * 1000 + 48 * 1000,
    durationS: 168,
    source: 'Mock archive',
    events: [
      { at: yesterday, elapsedS: 0, kind: 'system', titleKey: 'seed.r040.e1', detailKey: 'seed.r040.e1d' },
      { at: yesterday + 14_000, elapsedS: 14, kind: 'calibration', titleKey: 'seed.r040.e2', detailKey: 'seed.r040.e2d' },
      { at: yesterday + 70_000, elapsedS: 70, kind: 'calibration', titleKey: 'seed.r040.e3', detailKey: 'seed.r040.e3d' },
      { at: yesterday + 112_000, elapsedS: 112, kind: 'calibration', titleKey: 'seed.r040.e4', detailKey: 'seed.r040.e4d' },
      { at: yesterday + 154_000, elapsedS: 154, kind: 'config', titleKey: 'seed.r040.e5', detailKey: 'seed.r040.e5d' },
    ],
    captures: [],
    changes: [{
      at: yesterday + 58_000,
      elapsedS: 58,
      source: 'calibration',
      changes: [
        { id: 16, from: null, to: 7 },
        { id: 17, from: null, to: 0.557 },
        { id: 80, from: null, to: 3.2 },
        { id: 81, from: null, to: 0.0009 },
        { id: 82, from: null, to: 0.00095 },
        { id: 83, from: null, to: 0.0034 },
      ],
    }, {
      at: yesterday + 146_000,
      elapsedS: 146,
      source: 'calibration',
      changes: [
        { id: 85, from: null, to: 1.526e-6 },
        { id: 86, from: null, to: 0.00021 },
        { id: 149, from: 0, to: 0 },
        { id: 157, from: 0, to: 1 },
        { id: 158, from: 0, to: 1 },
      ],
    }],
    traffic: [
      { t: 0.0, id: '0x01', seq: 0, name: 'HELLO', result: 'OK', bytes: 14, note: 'mock example · session 06' },
      { t: 0.02, id: '0x02', seq: 1, name: 'CAPABILITY_READ', result: 'OK', bytes: 29, note: 'capability 0x00FF' },
      { t: 0.1, id: '0x41', seq: 2, name: 'TELEMETRY_STREAM', result: 'ACCEPTED', bytes: 10, note: 'mock example stream' },
      { t: 13.0, id: '0x50', seq: 4, name: 'CALIBRATE_START', result: 'ACCEPTED', bytes: 11, note: 'mask 3 · CAL-1…5' },
      { t: 58.0, id: '0x51', seq: 5, name: 'CALIBRATE_READ', result: 'OK', bytes: 98, note: 'baseline committed' },
      { t: 69.0, id: '0x50', seq: 6, name: 'CALIBRATE_START', result: 'ACCEPTED', bytes: 11, note: 'mask 8 · CAL-7' },
      { t: 110.0, id: '0x51', seq: 7, name: 'CALIBRATE_READ', result: 'OK', bytes: 98, note: 'inertia committed' },
      { t: 112.0, id: '0x50', seq: 8, name: 'CALIBRATE_START', result: 'ACCEPTED', bytes: 11, note: 'mask 32 · CAL-9' },
      { t: 147.0, id: '0x56', seq: 9, name: 'ENCODER_LUT_READ', result: 'OK', bytes: 20, note: 'status 1 · peak 0.0042 rad' },
      { t: 154.0, id: '0x32', seq: 10, name: 'PARAM_SAVE', result: 'APPLIED', bytes: 10, note: 'mock example · seq 13' },
    ],
  };

  return [r041, r040];
}
