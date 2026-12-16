/**
 * MOCK READBACK VALUES — not device defaults, not firmware authority.
 *
 * Numeric values mirror the public 2026-12-16 Board1 snapshot where known
 * (manual 60 Hz-equivalent gains, model values, limits, store sequence) so the
 * prototype tells a coherent story. Unknown read-only diagnostics stay
 * undefined and render as "—"; they are never filled with zero.
 *
 * Writable values are synthetic demo configuration, labelled Mock in the UI.
 */
export const READBACK_BY_NAME = Object.freeze({
  // current loop (derived by preview rule at 150 Hz)
  'current-kp-d': 0.8482,
  'current-kp-q': 0.8954,
  'current-ki-d': 3016,
  'current-ki-q': 3016,
  'current-limit': 1.0,
  'dead-time-comp': 0.0,
  'current-bandwidth': 150,

  // speed / position loop (manual 60 Hz-equivalent from the bench snapshot)
  'velocity-kp': 0.016114,
  'velocity-ki': 1.5187,
  'position-kp': 47.12,
  'velocity-limit': 12.0,
  'accel': 0,
  'decel': 0,
  'velocity-bandwidth': 0,

  // motor & mechanics
  'model-rs': 3.2,
  'model-ld': 0.0009,
  'model-lq': 0.00095,
  'model-flux': 0.0034,
  'model-kt': 0.0357,
  'model-inertia': 1.526e-6,
  'model-damping': 0.00021,
  'rated-current': 0.5,
  'peak-current': 1.0,
  'max-speed': 60.0,
  'gear-ratio': 1.0,
  'inertia-travel': 1.0,

  // limits, protection, thermal
  'iq-limit': 0.6,
  'command-lease-us': 100000,
  'trip-overcurrent': 1.5,
  'trip-overvoltage': 16.0,
  'trip-undervoltage': 8.0,
  'trip-overspeed': 20.0,
  'trip-sustained-ms': 1000,
  'trip-stall-ms': 300,
  'trip-divergence-ms': 500,
  'raw-faults': 0,
  'thermal-tau': 30,
  'i2t-load': 0,
  'thermal-current-limit': 0.6,
  'fet-ntc-enable': 0,
  'fet-derate-temp': 75,
  'fet-limit-temp': 95,
  'motor-ntc-enable': 0,
  'motor-derate-temp': 75,
  'motor-limit-temp': 95,
  'ntc-beta': 3950,
  'ntc-r25': 10000,
  'ntc-pullup': 10000,
  'ntc-topology': 0,

  // rotor, ADC & encoder
  'pole-pairs': 7,
  'electrical-offset': 0.557,
  'velocity-limit-ro': 12.0,
  'phase-a-offset': 2046.2,
  'phase-b-offset': 2051.4,
  'phase-c-offset': 2047.9,
  'encoder-cpr': 65536,
  'runtime-direction': 1,
  'measurement-qualified': 0,
  'commutation-valid': 1,

  // compensation & LUTs
  'cogging-enable': 0,
  'cogging-speed': 0.25,
  'cogging-keep-first': 0,
  'encoder-lut-enable': 0,

  // communication & CAN
  'rx-budget': 24,
  'remote-current-cap': 0.6,
  'remote-position-cap': 100.0,
  'can-node-id': 63,
  'can-master-id': 0,
  'can-bitrate': 1000000,
  'can-heartbeat-ms': 0,
  'output-zero': 0.0,
  'can-estimates-ms': 0,
  'can-protocol': 0,
  'mit-p-max': 12.5,
  'mit-v-max': 12.0,
  'mit-t-max': 0.5,
  'mit-kp-max': 100.0,
  'mit-kd-max': 10.0,
  'mit-reply-format': 0,
  'uart-baud': 115200,

  // boot, storage & receipts
  'store-state': 2,
  'store-loaded-sequence': 15,
  'store-stored-sequence': 15,
  'store-calibration': 1,
  'tuning-revision': 14,
  'tuning-result': 2,
  'tuning-sequence': 14,
});

/** Diagnostics deliberately without mock readback (render as "—"). */
export const UNREAD_NAMES = Object.freeze([
  'calibration-rejection', 'admission-failure', 'supply-id', 'review-id', 'source-direction', 'calibration-direction',
  'coast-status', 'coast-flux', 'coast-angle-error', 'driven-flux', 'dead-time-v', 'adc-zero-state', 'commutation-source',
  'boot-configuration', 'calibration-input', 'can-status', 'fet-temperature', 'motor-temperature',
  'cogging-status', 'cogging-peak', 'cogging-rms', 'cogging-friction', 'cogging-consistency',
  'encoder-lut-status', 'encoder-lut-peak', 'encoder-lut-rms', 'encoder-lut-consistency',
  'fast-step-worst', 'fast-step-mean', 'fast-late-writes', 'fast-missed-periods', 'cpu-load',
  'fast-checks', 'fast-check-errors', 'fast-faults',
]);
