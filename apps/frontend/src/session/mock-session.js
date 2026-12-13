/** Mock 设备会话 —— 前端切片 v0 的唯一数据源。
 *
 *  语义边界（必须如实呈现，不得冒充）：
 *  - 来源 = Mock（呈现与交互演示），**不是** Virtual Motor（真实 wire 协议进程）、不是 Replay、不是物理设备。
 *  - 遥测是确定性合成数据（telemetry.js），含故意注入的缺口与尖峰。
 *  - 命令不下发任何真实传输；STOP/设备级动作返回「不可用」而不是假装成功。
 *  - 设备身份/能力位/存储/门禁事实来自 docs/architecture/device-compatibility.md 与
 *    docs/product/design-01c2/device-research.md §1（协议 README @ f93e47a）；未回执字段不填 0。
 *  - Mock 会话语义下虚拟设备接受 ARM（设备基线 Virtual Motor 行），因此门禁 outputLocked=false；
 *    能力位 bit0「输出锁定」仍按协议当前值 63+64+128 显示为 on（协议声明事实），两者差异由设备面板显式说明。
 */

import { buildTelemetry, DURATION_S, SAMPLE_RATE_HZ } from './telemetry.js';

const TICK_MS = 100;
const HANDSHAKE_MS = 450;
const INITIAL_PLAYHEAD_S = 2.4;
const REVISION = 12; // 固件参数修订号（原型演示值，Mock 标注）
const INITIAL_GENERATION = 2;

const DEVICE_IDENTITY = Object.freeze({
  name: 'FalconFOC Proto',
  protocolVersion: 1,
  firmware: '0.1.0',
  algorithmMode: 15,
  node: 0,
});

/** 能力位 0–7（协议「Capability response」节；当前值 63 + 64 + 128 = bit0-7 全置位）。 */
const CAPABILITY_BITS = Object.freeze([
  Object.freeze({ bit: 0, key: 'capOutputLocked', on: true }),
  Object.freeze({ bit: 1, key: 'capRamParams', on: true }),
  Object.freeze({ bit: 2, key: 'capPollingTelemetry', on: true }),
  Object.freeze({ bit: 3, key: 'capUart', on: true }),
  Object.freeze({ bit: 4, key: 'capRemoteMode', on: true }),
  Object.freeze({ bit: 5, key: 'capTuning', on: true }),
  Object.freeze({ bit: 6, key: 'capPersistent', on: true }),
  Object.freeze({ bit: 7, key: 'capOnboardCalibration', on: true }),
]);

const MODE_IDS = ['mit', 'vel', 'pos', 'emit'];

export function createMockSession() {
  const telemetryData = buildTelemetry();

  const state = {
    transport: 'open', // closed | opening | open | closing | failed
    deviceStatus: 'identified', // unidentified | handshaking | identified
    generation: INITIAL_GENERATION,
    enabled: false,
    paused: false,
    mode: 'mit',
    outputLocked: false, // Mock 仿真语义（见文件头注释）
    commutationValid: true,
    adcZeroReady: true,
    recording: 'idle', // idle | recording
    playheadS: INITIAL_PLAYHEAD_S,
    ended: false,
    lastCommand: null,
  };

  const stateListeners = new Set();
  const tickListeners = new Set();
  let handshakeTimer = null;
  let tickTimer = null;
  let disposed = false;

  // ── 事件与记录（CONTRACT §7.1）：Mock 会话内的有界事实流，不写盘、不上传 ──────────
  const MAX_EVENTS = 200;
  const MAX_RECORDINGS = 50;
  const eventListeners = new Set();
  const recordingListeners = new Set();
  const events = [];
  const recordings = [];
  let eventSeq = 0;
  let recordingSeq = 0;
  let activeRecording = null;
  let lastLoggedCommand = null;

  function pushEvent({ kind, severity = 'info', key, params, code, mockTimeS }) {
    if (disposed) return null;
    const record = {
      seq: ++eventSeq,
      kind,
      severity,
      key,
      ...(params ? { params: { ...params } } : {}),
      mockTimeS: Number.isFinite(mockTimeS) ? mockTimeS : state.playheadS,
      wallIso: new Date().toISOString(),
      generation: state.generation,
      ...(code ? { code } : {}),
    };
    events.push(record);
    if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
    for (const fn of [...eventListeners]) {
      try {
        fn(record);
      } catch (_) {
        /* 订阅者异常不得影响会话 */
      }
    }
    return record;
  }

  function notifyRecordings() {
    for (const fn of [...recordingListeners]) {
      try {
        fn();
      } catch (_) {
        /* 订阅者异常不得影响会话 */
      }
    }
  }

  function recordingSnapshot(record) {
    const endS = record.endedMockS == null ? state.playheadS : record.endedMockS;
    return {
      ...record,
      samples: Math.max(0, Math.round((endS - record.startedMockS) * SAMPLE_RATE_HZ)),
      gapCount: telemetryData.gaps.length,
    };
  }

  function startRecording() {
    const record = {
      id: `mock-rec-${++recordingSeq}`,
      startedMockS: state.playheadS,
      endedMockS: null,
      status: 'recording',
      samples: 0,
      gapCount: telemetryData.gaps.length,
      written: false,
    };
    activeRecording = record;
    recordings.push(record);
    if (recordings.length > MAX_RECORDINGS) recordings.splice(0, recordings.length - MAX_RECORDINGS);
    pushEvent({ kind: 'recording', key: 'evRecordingStarted', params: { id: record.id } });
    notifyRecordings();
  }

  function stopRecording(reason = 'completed') {
    if (!activeRecording) return;
    activeRecording.endedMockS = state.playheadS;
    activeRecording.status = reason === 'cancelled' ? 'cancelled' : 'completed';
    const finished = recordingSnapshot(activeRecording);
    const id = activeRecording.id;
    activeRecording = null;
    pushEvent({
      kind: 'recording',
      severity: reason === 'cancelled' ? 'warn' : 'info',
      key: reason === 'cancelled' ? 'evRecordingCancelled' : 'evRecordingStopped',
      params:
        reason === 'cancelled'
          ? { id }
          : { id, durationS: Math.max(0, (finished.endedMockS ?? state.playheadS) - finished.startedMockS) },
    });
    notifyRecordings();
  }

  function buildCapabilities() {
    return {
      raw: '63 + 64 + 128',
      source: 'CAPABILITY_READ',
      bits: CAPABILITY_BITS.map((b) => ({ ...b })),
    };
  }

  function buildGates() {
    const armOk = state.commutationValid && state.adcZeroReady;
    const outputOk = !state.outputLocked;
    return {
      enabled: state.enabled,
      inhibitConfirmed: !state.enabled,
      commutationValid: state.commutationValid,
      adcZeroReady: state.adcZeroReady,
      outputLocked: state.outputLocked,
      layers: [
        {
          id: 'enable',
          ok: state.enabled,
          labelKey: 'gateLayerEnable',
          source: 'STATUS_READ',
          code: state.enabled ? 'OK' : 'BAD_STATE',
          reasonKey: state.enabled ? 'gateReasonEnabled' : 'gateReasonDisabled',
        },
        {
          id: 'arm',
          ok: armOk,
          labelKey: 'gateLayerArm',
          source: 'STATUS_READ',
          code: armOk ? 'OK' : 'NOT_CALIBRATED',
          reasonKey: armOk ? 'gateReasonCalibrated' : 'gateReasonNotCalibrated',
        },
        {
          id: 'output',
          ok: outputOk,
          labelKey: 'gateLayerOutput',
          source: 'STATUS_READ',
          code: state.outputLocked ? 'OUTPUT_LOCKED' : 'MOCK',
          reasonKey: state.outputLocked ? 'gateReasonOutputLocked' : 'gateReasonOutputMock',
        },
      ],
    };
  }

  function snapshot() {
    return {
      transport: { status: state.transport },
      device: {
        status: state.deviceStatus,
        identity: { ...DEVICE_IDENTITY },
        capabilities: buildCapabilities(),
        gates: buildGates(),
        storage: { status: 'loaded', statusSource: 'ID 48-51', sequence: 3 }, // sequence 为仿真值
      },
      control: { mode: state.mode, enabled: state.enabled, paused: state.paused },
      data: {
        playheadS: state.playheadS,
        durationS: DURATION_S,
        sampleRateHz: SAMPLE_RATE_HZ,
        ended: state.ended,
        // Mock 是回放式合成数据，没有"设备新鲜度"；不伪造 live 新鲜度，用 playhead 表达
        freshMs: state.transport === 'open' ? 0 : null,
      },
      recording: { status: state.recording },
      // Mock 合成读数（仅用于演示观察面；不是设备实测，UI 必须标注 Mock）
      thermal: {
        motorTempC: 35.0,
        driverTempC: 38.0,
        busVoltageV: 23.96,
        source: 'mock',
        simulated: true,
      },
      generation: state.generation,
      revision: REVISION,
      lastCommand: state.lastCommand ? { ...state.lastCommand } : null,
    };
  }

  function emitState() {
    if (disposed) return;
    const snap = snapshot();
    for (const fn of [...stateListeners]) fn(snap);
  }

  function emitTick() {
    if (disposed) return;
    for (const fn of [...tickListeners]) fn(snapshot());
  }

  function loop() {
    if (disposed) return;
    // 暂停显示 ≠ 停止采集（experience.md / PRD SCO-01）：暂停只影响视图跟随，
    // 数据侧继续推进 playhead，记录与统计照常。停止条件是传输断开或缓冲区结束。
    if (state.transport === 'open' && !state.ended) {
      state.playheadS = Math.min(DURATION_S, state.playheadS + TICK_MS / 1000);
      if (state.playheadS >= DURATION_S) {
        state.playheadS = DURATION_S;
        state.ended = true;
        pushEvent({ kind: 'data', severity: 'warn', key: 'evReplayEnded' });
        emitState(); // 回放结束必须显式（不假装仍在实时）
      }
      emitTick();
    }
  }

  const reject = (reasonKey) => ({ accepted: false, mock: true, reasonKey });
  const accept = (extra = {}) => ({ accepted: true, mock: true, ...extra });
  const noTransport = () => state.transport !== 'open';

  const commands = {
    setMode(mode) {
      if (!MODE_IDS.includes(mode)) return reject('invalidMode');
      if (noTransport()) return reject('noTransport');
      state.mode = mode;
      pushEvent({ kind: 'control', key: 'evModeChanged', params: { mode: String(mode).toUpperCase() } });
      emitState();
      return accept();
    },

    setEnabled(next) {
      if (noTransport()) {
        pushEvent({ kind: 'control', severity: 'error', key: 'evEnableRejected', params: { code: 'NO_TRANSPORT' }, code: 'NO_TRANSPORT' });
        return reject('noTransport');
      }
      if (state.deviceStatus !== 'identified') {
        pushEvent({ kind: 'control', severity: 'error', key: 'evEnableRejected', params: { code: 'DEVICE_UNIDENTIFIED' }, code: 'DEVICE_UNIDENTIFIED' });
        return reject('deviceUnidentified');
      }
      if (next === state.enabled) return accept({ unchanged: true });
      if (next && state.outputLocked) {
        pushEvent({ kind: 'control', severity: 'error', key: 'evEnableRejected', params: { code: 'OUTPUT_LOCKED' }, code: 'OUTPUT_LOCKED' });
        return reject('outputLocked');
      }
      state.enabled = Boolean(next);
      pushEvent({ kind: 'control', key: state.enabled ? 'evEnabled' : 'evDisabled' });
      emitState();
      return accept();
    },

    setPaused(next) {
      const changed = state.paused !== Boolean(next);
      state.paused = Boolean(next);
      if (changed) pushEvent({ kind: 'control', key: state.paused ? 'evPaused' : 'evResumed' });
      emitState();
      return accept();
    },

    setRecording(next) {
      const want = Boolean(next);
      const isRecording = state.recording === 'recording';
      state.recording = want ? 'recording' : 'idle';
      if (want && !isRecording) startRecording();
      else if (!want && isRecording) stopRecording();
      emitState();
      return accept();
    },

    /** 单发 MIT 帧：Mock 只记录命令意图，不接触任何传输。 */
    sendSetpoint(values) {
      if (noTransport()) return reject('noTransport');
      if (state.deviceStatus !== 'identified') return reject('deviceUnidentified');
      state.lastCommand = { kind: 'mit', values: { ...values }, atS: state.playheadS };
      // 连续下发 10Hz 不刷屏：相同值 1s 内只记一条事件
      const signature = JSON.stringify(values);
      const quiet =
        lastLoggedCommand &&
        lastLoggedCommand.signature === signature &&
        state.playheadS - lastLoggedCommand.atS < 1;
      if (!quiet) {
        pushEvent({ kind: 'command', key: 'evCommandSent', params: { mode: String(state.mode).toUpperCase() } });
        lastLoggedCommand = { signature, atS: state.playheadS };
      }
      emitState();
      return accept({ values: { ...values } });
    },

    /** 设备级动作在 Mock 下不可用：如实拒绝，不伪造成功（PRD MOT-01 / DIA-01）。 */
    clearFault() {
      pushEvent({ kind: 'device', severity: 'warn', key: 'evDeviceActionRejected', params: { action: 'clearFault' } });
      return reject('mockNoDeviceAction');
    },
    saveZero() {
      pushEvent({ kind: 'device', severity: 'warn', key: 'evDeviceActionRejected', params: { action: 'saveZero' } });
      return reject('mockNoDeviceAction');
    },
    /** STOP：Mock 没有真实传输，不能宣称已发送或已停止。 */
    stop() {
      pushEvent({ kind: 'command', severity: 'error', key: 'evStopRejected', params: { code: 'NO_TRANSPORT' }, code: 'NO_TRANSPORT' });
      return reject('mockStopNoTransport');
    },

    /** Mock 开发/验证辅助：把回放播放头复位到起始位置（不改变使能/记录状态）。
     *  仅用于截图与回归；不是产品功能，也不接触真实传输。 */
    restartReplay() {
      state.playheadS = INITIAL_PLAYHEAD_S;
      state.ended = false;
      emitState();
      return accept();
    },

    connect() {
      if (disposed) return reject('disposed');
      // 幂等：已打开/握手中重复请求不重置握手、不重复记事件（双击重连不应制造两条连接记录）
      if (state.transport === 'open' || state.transport === 'opening') return accept({ unchanged: true });
      if (handshakeTimer) clearTimeout(handshakeTimer);
      state.transport = 'opening';
      state.deviceStatus = 'handshaking';
      pushEvent({ kind: 'transport', key: 'evConnectRequested' });
      emitState();
      handshakeTimer = setTimeout(() => {
        handshakeTimer = null;
        if (disposed) return;
        state.transport = 'open';
        state.deviceStatus = 'identified';
        state.generation += 1; // 重连 = 新连接世代（行为契约）
        pushEvent({ kind: 'device', key: 'evDeviceIdentified', params: { generation: state.generation } });
        emitState();
      }, HANDSHAKE_MS);
      return accept({ pending: true });
    },

    disconnect() {
      // 幂等：已断开时重复请求不重复记事件
      if (state.transport === 'closed' && state.deviceStatus === 'unidentified') return accept({ unchanged: true });
      if (handshakeTimer) {
        clearTimeout(handshakeTimer);
        handshakeTimer = null;
      }
      // 断开时未完成的记录不能假装完成：标记 cancelled（Mock 不写盘）
      stopRecording('cancelled');
      state.recording = 'idle';
      // 安全语义（behavior-contract）：断开即撤销使能，重连不自动恢复运动
      state.enabled = false;
      state.transport = 'closed';
      state.deviceStatus = 'unidentified';
      state.ended = true; // 断开后不继续推进数据；不自动恢复运动/采集
      pushEvent({ kind: 'transport', severity: 'warn', key: 'evDisconnected' });
      emitState();
      return accept();
    },
  };

  tickTimer = setInterval(loop, TICK_MS);

  // 初始事实：会话就绪 + 已知数据缺口（缺口是数据信任语义的一部分，启动即登记）
  pushEvent({ kind: 'system', key: 'evSessionReady' });
  for (const [i0, i1] of telemetryData.gaps) {
    pushEvent({
      kind: 'data',
      severity: 'warn',
      key: 'evGapKnown',
      params: { from: i0 / SAMPLE_RATE_HZ, to: i1 / SAMPLE_RATE_HZ },
      mockTimeS: i0 / SAMPLE_RATE_HZ,
    });
  }

  return {
    source: Object.freeze({ kind: 'mock', label: 'Mock', simulated: true }),
    getState: snapshot,
    subscribeState(fn) {
      stateListeners.add(fn);
      return () => stateListeners.delete(fn);
    },
    subscribeTick(fn) {
      tickListeners.add(fn);
      return () => tickListeners.delete(fn);
    },
    telemetry: {
      sampleRateHz: telemetryData.sampleRateHz,
      durationS: telemetryData.durationS,
      sampleCount: telemetryData.sampleCount,
      gaps: telemetryData.gaps,
      tracks: telemetryData.tracks,
      channels: telemetryData.channels,
      series: telemetryData.series,
      getPlayhead: () => state.playheadS,
      isAtEnd: () => state.ended,
    },
    commands,
    /** 事件流（有界 200 条；旧→新；订阅仅在新事件时回调）。 */
    events: {
      list: () =>
        events.map((record) => ({
          ...record,
          ...(record.params ? { params: { ...record.params } } : {}),
        })),
      subscribe(fn) {
        if (typeof fn !== 'function') return () => {};
        eventListeners.add(fn);
        return () => eventListeners.delete(fn);
      },
    },
    /** 记录列表（Mock 不写盘：written 恒为 false；旧→新）。 */
    recordings: {
      list: () => recordings.map(recordingSnapshot),
      subscribe(fn) {
        if (typeof fn !== 'function') return () => {};
        recordingListeners.add(fn);
        return () => recordingListeners.delete(fn);
      },
    },
    dispose() {
      disposed = true;
      if (tickTimer) clearInterval(tickTimer);
      if (handshakeTimer) clearTimeout(handshakeTimer);
      tickTimer = null;
      handshakeTimer = null;
      stateListeners.clear();
      tickListeners.clear();
      eventListeners.clear();
      recordingListeners.clear();
    },
  };
}
