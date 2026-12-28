/**
 * Meaning of the V1 payloads. The message numbers come from data/protocol.json, imported from the
 * firmware's own messages.json; the layouts follow its protocol/README.md. A longer reply is read
 * as far as it is known, a shorter one is refused.
 */
import { readFileSync } from 'node:fs';

const TYPE = JSON.parse(readFileSync(new URL('../data/protocol.json', import.meta.url), 'utf8')).messages;
export const typeOf = (name) => TYPE[name];
export const nameOf = (type) => Object.keys(TYPE).find((name) => TYPE[name] === type) ?? `0x${type.toString(16)}`;

const at = (list, index) => list[index] ?? `UNKNOWN_${index}`;
export const RESULTS = ['OK', 'ACCEPTED', 'APPLIED', 'BAD_FRAME', 'BAD_CRC', 'UNSUPPORTED_VERSION', 'UNKNOWN_COMMAND', 'INVALID_ARGUMENT', 'BAD_SESSION', 'REPLAY', 'BUSY', 'BAD_STATE', 'OUTPUT_LOCKED', 'NOT_SUPPORTED', 'INTERNAL_ERROR', 'NOT_CALIBRATED'];
export const MODES = ['current', 'velocity', 'position', 'impedance'];
export const STATES = ['boot', 'disabled', 'ready', 'running', 'fault'];
const RECEIPTS = ['NONE', 'PENDING', 'APPLIED', 'REJECTED', 'CANCELLED'];
const FAULTS = ['COMMAND_TIMEOUT', 'SAMPLE_TIMEOUT', 'SAMPLE_INVALID', 'FAST_HEARTBEAT', 'FOREGROUND_HEARTBEAT', 'INVALID_STATE', 'WDT', 'FLASH', 'FATAL_RESET_REQUIRED', 'OVER_CURRENT', 'OVER_VOLTAGE', 'UNDER_VOLTAGE', 'OVER_SPEED', 'SUSTAINED_CURRENT', 'STALL', 'TRACKING_DIVERGENCE', 'DRIVER_FAULT', 'OVER_TEMPERATURE_FET', 'OVER_TEMPERATURE_MOTOR', 'OVERLOAD'];
const CAL_STATES = ['IDLE', 'ADC_ZERO', 'DRIVE_MODE', 'DRIVE_ARM', 'DRIVE_START', 'ALIGN', 'SWEEP', 'DRIVE_STOP', 'APPLY', 'DONE', 'FAILED', 'RL_D', 'RL_Q', 'FLUX', 'TUNE', 'RESTORE', 'INERTIA', 'COAST', 'COGGING_MODE', 'COGGING_ARM', 'COGGING_START', 'COGGING', 'COGGING_STOP', 'ENCODER_MODE', 'ENCODER_ARM', 'ENCODER_START', 'ENCODER_ALIGN', 'ENCODER', 'ENCODER_STOP', 'ZERO_SWITCHING'];
const CAL_FAILURES = ['NONE', 'STATE', 'ADC', 'LIFECYCLE', 'DRIVE', 'CURRENT', 'SENSOR', 'ROTOR', 'OFFSET', 'ADMISSION', 'APPLY', 'ABORTED', 'TIMEOUT', 'RL', 'FLUX', 'TUNE', 'CAPTURE', 'INERTIA', 'COGGING', 'ENCODER'];
const CAL_SOURCES = ['boot', 'run', 'storage', 'host', 'supply'];
export const RECORD_UNIT_A = 1 / 2048;
export const RECORD_STEP_S = 1e-4;

export const faultNames = (mask) => Array.from({ length: 32 }, (_, bit) => bit).filter((bit) => (mask >>> bit) & 1).map((bit) => at(FAULTS, bit));
const floats = (body, offset, count) => Array.from({ length: count }, (_, i) => body.readFloatLE(offset + 4 * i));

function need(body, length) {
  if (body.length < length) throw new Error('BAD_RESPONSE');
}

function status(b) {
  need(b, 30);
  const flags = b[3];
  return {
    state: at(STATES, b[1]), mode: at(MODES, b[2]),
    locked: Boolean(flags & 1), inhibited: Boolean(flags & 2), sensorFresh: Boolean(flags & 4),
    commandSeen: Boolean(flags & 8), stopping: Boolean(flags & 16), dirty: Boolean(flags & 32), sampled: Boolean(flags & 128),
    faults: b.readUInt32LE(5), uptimeUs: b.readUInt32LE(9), clear: at(['NONE', 'PENDING', 'APPLIED', 'REJECTED'], b[17]),
    sampleUs: b.readUInt32LE(18), publication: b.readUInt32LE(26),
  };
}

const READERS = {
  CAPABILITY_READ(b) {
    need(b, 13);
    const bits = b.readUInt16LE(7);
    return {
      protocol: b[1], firmware: `${b[2]}.${b[3]}.${b[4]}`,
      modes: MODES.filter((_, i) => b[5] & (1 << i)), physicalModes: MODES.filter((_, i) => b[6] & (1 << i)),
      locked: Boolean(bits & 1), storage: Boolean(bits & 64), calibration: Boolean(bits & 128),
      parameterTable: `0x${b.readUInt32LE(9).toString(16).toUpperCase().padStart(8, '0')}`,
    };
  },
  STATUS_READ: status,
  TELEMETRY_READ(b) {
    need(b, 83);
    const [idTarget, iqTarget] = floats(b, 63, 2);
    return {
      ...status(b), id: b.readFloatLE(30), iq: b.readFloatLE(34), position: b.readFloatLE(38), velocity: b.readFloatLE(42),
      sensorUs: b.readUInt32LE(46), crcErrors: b.readUInt32LE(50), droppedFrames: b.readUInt32LE(54), receiveLosses: b.readUInt32LE(58),
      physicalApplied: Boolean(b[62] & 1), currentValid: Boolean(b[62] & 2), idTarget, iqTarget,
      revision: b.readUInt32LE(71), rotorPosition: b.readFloatLE(75), rotorVelocity: b.readFloatLE(79),
    };
  },
  LIFECYCLE_READ(b) {
    need(b, 25);
    return { receipt: at(RECEIPTS, b[1]), id: b.readUInt32LE(4), state: at(STATES, b[8]), faults: b.readUInt32LE(9), pipeline: b.readInt32LE(17) };
  },
  FAULT_SNAPSHOT_READ(b) {
    need(b, 39);
    const [speed, speedRef, id, iq, iqRef, phasePeak, bus] = floats(b, 11, 7);
    return { valid: Boolean(b[1]), mode: at(MODES, b[2]), faults: faultNames(b.readUInt32LE(3)), atUs: b.readUInt32LE(7), speed, speedRef, id, iq, iqRef, phasePeak, bus };
  },
  PARAM_READ(b) {
    need(b, 18);
    const value = b[3] === 1 ? b.readUInt32LE(14) : b.readFloatLE(14);
    return { id: b.readUInt16LE(1), min: b[3] === 1 ? b.readUInt32LE(6) : b.readFloatLE(6), max: b[3] === 1 ? b.readUInt32LE(10) : b.readFloatLE(10), value };
  },
  PARAM_READ_BATCH(b) {
    need(b, 2 + 4 * b[1]);
    return { raw: Array.from({ length: b[1] }, (_, i) => b.subarray(2 + 4 * i, 6 + 4 * i)) };
  },
  CALIBRATE_READ(b) {
    need(b, 93);
    const [rs, ld, lq, flux, kt, kpD, kpQ, ki] = floats(b, 39, 8);
    return {
      state: at(CAL_STATES, b[1]), failure: at(CAL_FAILURES, b[2]), failedAt: at(CAL_STATES, b[3]), admission: b[4],
      samples: b.readUInt16LE(5), polePairs: b.readUInt16LE(7), direction: b.readInt8(9), offset: b.readFloatLE(11), residual: b.readFloatLE(15),
      adcZero: floats(b, 19, 3), adcNoise: b.readFloatLE(31), rs, ld, lq, flux, kt, kpD, kpQ, ki,
      committed: b[71], results: b[72], source: at(CAL_SOURCES, b[73]),
    };
  },
  COGGING_READ(b) {
    need(b, 10 + b[9]);
    return { total: b.readUInt16LE(1), scale: b.readFloatLE(3), values: Array.from({ length: b[9] }, (_, i) => b.readInt8(10 + i)) };
  },
  ENCODER_LUT_READ(b) {
    need(b, 11 + 2 * b[10]);
    return { total: b.readUInt16LE(1), counts: b.readUInt32LE(3), active: Boolean(b[7]), values: Array.from({ length: b[10] }, (_, i) => b.readInt16LE(11 + 2 * i)) };
  },
  FAST_RECORD_READ(b) {
    need(b, 8 + 6 * b[7]);
    return {
      state: at(['EMPTY', 'RECORDING', 'COMPLETE'], b[1]), decimation: b[2], kept: b.readUInt16LE(3),
      rows: Array.from({ length: b[7] }, (_, i) => [b.readInt16LE(8 + 6 * i) * RECORD_UNIT_A, b.readInt16LE(10 + 6 * i) * RECORD_UNIT_A, b.readUInt16LE(12 + 6 * i)]),
    };
  },
  PARAM_SAVE: (b) => ({ sequence: b.readUInt32LE(1) }),
  SET_ZERO: (b) => ({ zero: b.readFloatLE(1) }),
};
READERS.HELLO = READERS.CAPABILITY_READ;
READERS.FAULT_READ = READERS.STATUS_READ;
READERS.PARAM_WRITE = READERS.PARAM_READ;
for (const name of ['ARM', 'START', 'SET_MODE']) READERS[name] = (b) => ({ id: b.readUInt32LE(1) });

/** A reply in words: its result, and its fields when the device carried the request out. */
export function read(name, body) {
  need(body, 1);
  const result = at(RESULTS, body[0]);
  return body[0] > 2 || !READERS[name] ? { result } : { ...READERS[name](body), result };
}

// ── Requests ────────────────────────────────────────────────────────────────

const pack = (...parts) => Buffer.concat(parts.map(([kind, value]) => {
  const b = Buffer.alloc({ u8: 1, u16: 2, u32: 4, f32: 4 }[kind]);
  ({ u8: () => b.writeUInt8(value), u16: () => b.writeUInt16LE(value), u32: () => b.writeUInt32LE(value), f32: () => b.writeFloatLE(value) })[kind]();
  return b;
}));

export const write = {
  setpoint: (mode, values) => pack(['u8', MODES.indexOf(mode)], ...values.map((v) => ['f32', v])),
  mode: (mode) => pack(['u8', MODES.indexOf(mode)]),
  byte: (value) => pack(['u8', value]),
  offset: (value) => pack(['u16', value]),
  /** ENCODER_LUT_READ: this bit asks for the low-speed table instead. */
  fineOffset: (value) => pack(['u16', 0x8000 | value]),
  ids: (list) => pack(['u8', list.length], ...list.map((id) => ['u16', id])),
  parameter: ({ id, type }, value) => pack(['u16', id], ['u8', type === 'u32' ? 1 : 2], [type, value]),
};
export const parameterValue = (type, raw) => (type === 'u32' ? raw.readUInt32LE(0) : raw.readFloatLE(0));
