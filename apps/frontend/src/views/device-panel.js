/**
 * 全局设备面板（路线 α）— 600px 右锚抽屉 overlay。
 *
 * 权威语义：docs/product/design-01c2/device-research.md §8（D1–D9）、§6（校准发起归校准页）、
 * docs/product/design-01c2/device-panel.html（探索稿结构 / .dp* 样式）、
 * docs/architecture/device-compatibility.md、docs/product/design-system.md §2.7、CONTRACT.md。
 *
 * 三态（unidentified / handshaking / identified）完全由 ctx.session 驱动；本视图只按 state 渲染，
 * 不自行模拟握手、不构造事实。未回执字段一律显示「未识别」，不用 0 冒充事实。
 *
 * 导出：createDevicePanel(ctx) -> { root, open(trigger?), close(), isOpen(), dispose() }
 */
// 能力位 0–7 的兜底文案；会话返回的 i18n key 优先（见 renderCapabilities）
const CAP_BITS = [
  { bit: 0, fallback: 'dpCap0' },
  { bit: 1, fallback: 'dpCap1' },
  { bit: 2, fallback: 'dpCap2' },
  { bit: 3, fallback: 'dpCap3' },
  { bit: 4, fallback: 'dpCap4' },
  { bit: 5, fallback: 'dpCap5' },
  { bit: 6, fallback: 'dpCap6' },
  { bit: 7, fallback: 'dpCap7' }
];

// 传输层状态（D4：与设备识别状态分层显示）
const TRANSPORT_KEYS = {
  closed: 'dpTransportClosed',
  opening: 'dpTransportOpening',
  open: 'dpTransportOpen',
  closing: 'dpTransportClosing',
  failed: 'dpTransportFailed'
};

// 存储状态 ID 48-51（device-research §1.3）
const STORAGE_KEYS = {
  unavailable: 'dpStoreUnavailable',
  empty: 'dpStoreEmpty',
  loaded: 'dpStoreLoaded',
  invalid: 'dpStoreInvalid'
};

// 三层门禁的固定顺序：使能 / INHIBIT → 运行门禁（换相组 ID 88 + ADC 零点）→ 输出锁定
const GATE_ROWS = [
  { index: 0, id: 'enable', fallbackLabel: 'dpGateEnable' },
  { index: 1, id: 'arm', fallbackLabel: 'dpGateRun' },
  { index: 2, id: 'output', fallbackLabel: 'dpGateLock' }
];

let panelSeq = 0;

const I18N = {
  zh: {
    dpTitle: '设备',
    dpSim: '仿真',
    dpClose: '关闭',
    dpDockPush: '压挤',
    dpDockOverlay: '覆盖',
    dpDockPushTitle: '切换为压挤布局：面板挤占右侧、参数面板临时收起，波形保持可见',
    dpDockOverlayTitle: '恢复覆盖布局（已批准路线 α：面板覆盖内容）',
    dpDockUnavailable: '压挤布局需要窗口宽度 ≥ 1440px；当前宽度不足，只能覆盖',
    dpCopy: '复制摘要',
    dpCopyTitle: '复制当前设备事实摘要（纯文本；Mock 标注；不含任何虚构值）',
    dpCopyOk: '已复制诊断摘要（Mock）',
    dpCopyFail: '复制失败：浏览器不允许剪贴板访问；摘要未复制',
    dpDiagTitle: 'Falcon Studio — 设备诊断摘要（Mock · 仿真，非设备实测）',
    dpDiagFooter: '事实来源：HELLO / CAPABILITY_READ / STATUS_READ / ID 48-51（Mock 会话）',
    dpDiagSource: '数据来源',
    dpDiagDevice: '设备状态',
    dpDiagGen: '连接世代',
    dpDiagGates: '门禁',
    dpDiagStorage: '存储',
    dpStateUnidentified: '未连接',
    dpStateHandshaking: '握手中',
    dpStateIdentified: '已识别',
    dpGeneration: '世代',
    dpMockValueNote: '（Mock 仿真值）',
    dpReceipt: '回执',
    dpResultCode: '结果码',

    dpGConn: '连接配置',
    dpGConnSub: '设备语境唯一写面 · 断开 / 重连 = 新世代，不恢复运动',
    dpSource: '来源',
    dpSourceMock: 'Mock',
    dpSourceVirtual: 'Virtual Motor',
    dpSourcePhysical: '物理设备',
    dpSourceMockTitle: 'Mock · 仿真：本切片唯一可用来源，不接触真实传输',
    dpSourceVirtualTitle: '禁用：Virtual Motor 需要真实 wire 协议进程，本切片未提供',
    dpSourcePhysicalTitle: '禁用：物理设备需要 UART 适配与端口枚举，本切片未实现',
    dpSourceNote:
      '仅 Mock 可用；Virtual Motor 需真实 wire 协议进程，物理设备需 UART 适配——均未实现。Mock 不冒充真实传输。',
    dpTransport: '传输状态',
    dpTransportClosed: '已关闭',
    dpTransportOpening: '打开中',
    dpTransportOpen: '已打开',
    dpTransportClosing: '关闭中',
    dpTransportFailed: '失败',
    dpTransportUnknown: '未知',
    dpPort: '端口',
    dpPortValue: '—（Mock 无物理端口）',
    dpProcess: '虚拟设备进程',
    dpProcessValue: '—（未启动）',
    dpLink: '链路参数',
    dpLinkValue: '—（Mock 不经过 wire 帧）',
    dpIoNote:
      '端口枚举与 Virtual Motor 进程均未实现；COBS/CRC16/115200 8N1 属 UART V1，Mock 不伪造这些回执。',
    dpStateDemo: '状态（演示）',
    dpStateDemoNote: '三态由 Mock 会话驱动，握手延时由会话模拟；未回执字段显示「未识别」。',
    dpNewGen: '重连 = 新连接世代；不自动恢复运动。',
    dpReconnect: '应用并重连',
    dpReconnectTitle: 'Mock：不接触真实传输；重连 = 新连接世代，不恢复运动',
    dpDisconnect: '断开',
    dpDisconnectTitle: '断开连接（Mock）：重连不恢复运动',
    dpSegDisconnectTitle: '断开当前连接（Mock，不接触真实传输）',
    dpSegDisconnectedTitle: '当前未连接',
    dpSegHandshakeTitle: '开始握手（Mock 模拟延时；「握手中」为过渡态）',
    dpSegHandshakeNowTitle: '握手中——Mock 会话正在等待 HELLO 回执',
    dpSegHandshakeBlockedTitle: '重新握手（新世代；Mock 不接触真实传输）',
    dpSegIdentifiedTitle: '连接并完成识别（Mock）',
    dpSegIdentifiedBlockedTitle: '已连接；如需重连请先「断开」',

    dpGIdentity: '身份与来源',
    dpGIdentitySub: '设备是谁、从哪来（Mock）',
    dpDeviceSource: '设备来源',
    dpName: '名称',
    dpProtocolVer: '协议版本',
    dpFirmware: '固件版本',
    dpAlgorithmMode: '算法模式',
    dpNode: '节点',
    dpEmptyIdentity: '未识别——打开端口并握手（HELLO）后显示',
    dpHandshakingWait: '握手中……等待 HELLO 回执（Mock 会话模拟延时；超时、端口占用、版本不符的故障注入本切片未实现）',
    dpHandshakingShort: '握手中……',
    dpUnidentified: '未识别',
    dpAlgoSupports: '算法掩码 15：CURRENT/VELOCITY/POSITION/IMPEDANCE 全支持',

    dpGCaps: '能力位',
    dpGCapsSub: '能做什么（协议声明的能力位）',
    dpCap0: '输出锁定',
    dpCap1: 'RAM 策略参数',
    dpCap2: '轮询遥测',
    dpCap3: 'UART 传输',
    dpCap4: '远程模式切换',
    dpCap5: '控制器整定',
    dpCap6: '持久化设置',
    dpCap7: '片上校准',
    capOutputLocked: '输出锁定',
    capRamParams: 'RAM 策略参数',
    capPollingTelemetry: '轮询遥测',
    capUart: 'UART 传输',
    capRemoteMode: '远程模式切换',
    capTuning: '控制器整定',
    capPersistent: '持久化设置',
    capOnboardCalibration: '片上校准',
    dpCapSet: '置位',
    dpCapUnset: '未置位',
    dpCapRaw: '原始值',
    dpCapRawNote: 'capability = 63 + 64 + 128（bit 0–7 置位；来自 CAPABILITY_READ）',
    dpLockSourceNote:
      '能力位 bit0（输出锁定）是 CAPABILITY_READ 的协议声明；门禁 outputLocked 是 STATUS_READ 的当前锁定状态（Mock：虚拟设备接受 ARM；物理 Board1 为锁定镜像）。来源不同，不合并。',
    dpEmptyCaps: '未识别——握手后显示',

    dpGGates: '门禁与运行状态',
    dpGGatesSub: '为什么现在不能动 · 分层不混',
    dpGateEnable: '使能 / INHIBIT',
    dpGateRun: '运行门禁',
    dpGateLock: '输出锁定',
    gateLayerEnable: '使能 / INHIBIT',
    gateLayerArm: '运行门禁',
    gateLayerOutput: '输出锁定',
    gateReasonDisabled: '未使能——使能由工作台「电机状态」控制（Mock）',
    gateReasonEnabled: '已使能——由工作台「电机状态」控制（Mock）',
    gateReasonCalibrated: '换相组有效（ID 88）且 ADC 零点就绪（本上电）',
    gateReasonNotCalibrated: '未校准——换相组或 ADC 零点未就绪',
    gateReasonOutputMock: 'Mock：虚拟设备接受 ARM；物理 Board1 锁定版将拒绝并报告 OUTPUT_LOCKED',
    gateReasonOutputLocked: '输出锁定——拒绝 ARM/START',
    gateReasonInhibitMissing: 'INHIBIT 未确认',
    dpEnabled: '已使能',
    dpDisabled: '未使能',
    dpInhibitOk: 'INHIBIT 已确认',
    dpInhibitMissing: 'INHIBIT 未确认',
    dpGatePass: '通过',
    dpGateFail: '未通过',
    dpCommValid: '换相组有效（ID 88）',
    dpCommInvalid: '换相组无效（ID 88）',
    dpAdcReady: 'ADC 零点就绪（本上电）',
    dpAdcMissing: 'ADC 零点未就绪（本上电）',
    dpLocked: '已锁定——拒绝 ARM/START',
    dpUnlocked: '未锁定——接受 ARM',
    dpLockSourceShort: '输出锁定为镜像属性，独立于门禁先行检查',
    dpProtocolCodes: '协议拒绝码',
    dpCodeNotCalibratedText: '换相组或 ADC 零点未就绪时，ARM/START 返回此码',
    dpCodeOutputLockedText: '输出锁定设备拒绝 ARM/START 时报告此码',
    dpCalHint: '校准发起归「校准」页签；本面板只保留门禁事实。',
    dpCalHintBtn: '打开校准页签',
    dpEmptyGates: '未识别——握手后显示',

    dpGStorage: '存储与固件',
    dpGStorageSub: '配置与数据安全 · FW-01 条件项',
    dpStoreStatus: '存储状态',
    dpStoreSeq: '记录序号',
    dpStoreUnavailable: '不可用（ID 48）',
    dpStoreEmpty: '空（ID 49）',
    dpStoreLoaded: '已加载（ID 50）',
    dpStoreInvalid: '无效（ID 51）',
    dpFwUpgrade: '固件升级',
    dpFwReason: '升级禁用：未确认可用 bootloader / 升级协议（FW-01 条件项）',
    dpFwTitle: '未确认可用升级协议——FW-01 条件项（设备基线）',
    dpFwNote: '固件版本来自 CAPABILITY_READ 的版本三字节回执。',
    dpEmptyStorage: '未识别——连接后显示存储状态',
    dpFoot:
      '事实来源：HELLO / CAPABILITY_READ / STATUS_READ / ID 48-51（Mock 会话）'
  },
  en: {
    dpTitle: 'Device',
    dpSim: 'Simulated',
    dpClose: 'Close',
    dpDockPush: 'Squeeze',
    dpDockOverlay: 'Overlay',
    dpDockPushTitle: 'Switch to squeeze layout: the panel takes the right side, params collapse temporarily, waveform stays visible',
    dpDockOverlayTitle: 'Restore overlay layout (approved route α: panel covers content)',
    dpDockUnavailable: 'Squeeze layout needs viewport width ≥ 1440px; too narrow here, overlay only',
    dpCopy: 'Copy summary',
    dpCopyTitle: 'Copy the current device facts as plain text (Mock-labelled, no fabricated values)',
    dpCopyOk: 'Diagnostics summary copied (Mock)',
    dpCopyFail: 'Copy failed: the browser denied clipboard access; nothing was copied',
    dpDiagTitle: 'Falcon Studio — device diagnostics summary (Mock · simulated, not a device measurement)',
    dpDiagFooter: 'Receipts: HELLO / CAPABILITY_READ / STATUS_READ / ID 48-51 (Mock session)',
    dpDiagSource: 'Data source',
    dpDiagDevice: 'Device state',
    dpDiagGen: 'Connection generation',
    dpDiagGates: 'Gates',
    dpDiagStorage: 'Storage',
    dpStateUnidentified: 'Not connected',
    dpStateHandshaking: 'Handshaking',
    dpStateIdentified: 'Identified',
    dpGeneration: 'Generation',
    dpMockValueNote: '(Mock simulated value)',
    dpReceipt: 'Receipt',
    dpResultCode: 'Result code',

    dpGConn: 'Connection',
    dpGConnSub: 'Sole write surface in device context · disconnect/reconnect = new generation, no motion restored',
    dpSource: 'Source',
    dpSourceMock: 'Mock',
    dpSourceVirtual: 'Virtual Motor',
    dpSourcePhysical: 'Physical device',
    dpSourceMockTitle: 'Mock · simulated: the only available source in this slice; no real transport',
    dpSourceVirtualTitle: 'Disabled: Virtual Motor needs a real wire-protocol process, not provided in this slice',
    dpSourcePhysicalTitle: 'Disabled: a physical device needs a UART adapter and port enumeration, not implemented in this slice',
    dpSourceNote:
      'Only Mock is available; Virtual Motor needs a real wire-protocol process and a physical device needs a UART adapter — neither is implemented. Mock does not impersonate a real transport.',
    dpTransport: 'Transport state',
    dpTransportClosed: 'Closed',
    dpTransportOpening: 'Opening',
    dpTransportOpen: 'Open',
    dpTransportClosing: 'Closing',
    dpTransportFailed: 'Failed',
    dpTransportUnknown: 'Unknown',
    dpPort: 'Port',
    dpPortValue: '— (Mock has no physical port)',
    dpProcess: 'Virtual device process',
    dpProcessValue: '— (not running)',
    dpLink: 'Link parameters',
    dpLinkValue: '— (Mock bypasses wire frames)',
    dpIoNote:
      'Port enumeration and the Virtual Motor process are not implemented; COBS/CRC16/115200 8N1 belong to UART V1 and Mock does not fake those receipts.',
    dpStateDemo: 'State (demo)',
    dpStateDemoNote:
      'The three states are driven by the Mock session; the handshake delay is simulated. Fields without receipts show “Unidentified”.',
    dpNewGen: 'Reconnect = new connection generation; motion is not restored automatically.',
    dpReconnect: 'Apply & reconnect',
    dpReconnectTitle: 'Mock: no real transport; reconnect = new connection generation, no motion restored',
    dpDisconnect: 'Disconnect',
    dpDisconnectTitle: 'Disconnect (Mock): reconnect does not restore motion',
    dpSegDisconnectTitle: 'Disconnect the current connection (Mock, no real transport)',
    dpSegDisconnectedTitle: 'Currently not connected',
    dpSegHandshakeTitle: 'Start handshaking (Mock simulates the delay; “Handshaking” is transient)',
    dpSegHandshakeNowTitle: 'Handshaking — the Mock session is waiting for the HELLO receipt',
    dpSegHandshakeBlockedTitle: 'Re-handshake (new generation; Mock, no real transport)',
    dpSegIdentifiedTitle: 'Connect and complete identification (Mock)',
    dpSegIdentifiedBlockedTitle: 'Already connected; disconnect first to reconnect',

    dpGIdentity: 'Identity & source',
    dpGIdentitySub: 'What it is and where it comes from (Mock)',
    dpDeviceSource: 'Device source',
    dpName: 'Name',
    dpProtocolVer: 'Protocol version',
    dpFirmware: 'Firmware version',
    dpAlgorithmMode: 'Algorithm mode',
    dpNode: 'Node',
    dpEmptyIdentity: 'Unidentified — open a port and handshake (HELLO) to populate',
    dpHandshakingWait:
      'Handshaking… waiting for the HELLO receipt (Mock simulates the delay; timeout / port-busy / version-mismatch fault injection is not implemented in this slice)',
    dpHandshakingShort: 'Handshaking…',
    dpUnidentified: 'Unidentified',
    dpAlgoSupports: 'Algorithm mask 15: CURRENT/VELOCITY/POSITION/IMPEDANCE all supported',

    dpGCaps: 'Capabilities',
    dpGCapsSub: 'What it can do (protocol capability bits)',
    dpCap0: 'Output lock',
    dpCap1: 'RAM policy params',
    dpCap2: 'Polled telemetry',
    dpCap3: 'UART transport',
    dpCap4: 'Remote mode switch',
    dpCap5: 'Controller tuning',
    dpCap6: 'Persistent settings',
    dpCap7: 'On-chip calibration',
    capOutputLocked: 'Output lock',
    capRamParams: 'RAM policy params',
    capPollingTelemetry: 'Polled telemetry',
    capUart: 'UART transport',
    capRemoteMode: 'Remote mode switch',
    capTuning: 'Controller tuning',
    capPersistent: 'Persistent settings',
    capOnboardCalibration: 'On-chip calibration',
    dpCapSet: 'Set',
    dpCapUnset: 'Not set',
    dpCapRaw: 'Raw value',
    dpCapRawNote: 'capability = 63 + 64 + 128 (bits 0–7 set; from CAPABILITY_READ)',
    dpLockSourceNote:
      'Capability bit 0 (output lock) is a CAPABILITY_READ protocol declaration; the gate outputLocked is the current lock state from STATUS_READ (Mock: the virtual device accepts ARM; physical Board1 is a locked mirror). Different sources — not merged.',
    dpEmptyCaps: 'Unidentified — shown after handshaking',

    dpGGates: 'Gates & runtime',
    dpGGatesSub: 'Why it cannot move now · layers kept separate',
    dpGateEnable: 'Enable / INHIBIT',
    dpGateRun: 'Motion gate',
    dpGateLock: 'Output lock',
    gateLayerEnable: 'Enable / INHIBIT',
    gateLayerArm: 'Motion gate',
    gateLayerOutput: 'Output lock',
    gateReasonDisabled: 'Not enabled — enable via the Workbench Motor Status (Mock)',
    gateReasonEnabled: 'Enabled — controlled from the Workbench Motor Status (Mock)',
    gateReasonCalibrated: 'Commutation group valid (ID 88) and ADC zero ready (this power cycle)',
    gateReasonNotCalibrated: 'Not calibrated — commutation group or ADC zero not ready',
    gateReasonOutputMock:
      'Mock: the virtual device accepts ARM; a locked physical Board1 refuses and reports OUTPUT_LOCKED',
    gateReasonOutputLocked: 'Output locked — ARM/START refused',
    gateReasonInhibitMissing: 'INHIBIT not confirmed',
    dpEnabled: 'Enabled',
    dpDisabled: 'Not enabled',
    dpInhibitOk: 'INHIBIT confirmed',
    dpInhibitMissing: 'INHIBIT not confirmed',
    dpGatePass: 'Passed',
    dpGateFail: 'Blocked',
    dpCommValid: 'Commutation group valid (ID 88)',
    dpCommInvalid: 'Commutation group invalid (ID 88)',
    dpAdcReady: 'ADC zero ready (this power cycle)',
    dpAdcMissing: 'ADC zero not ready (this power cycle)',
    dpLocked: 'Locked — ARM/START refused',
    dpUnlocked: 'Not locked — ARM accepted',
    dpLockSourceShort: 'Output lock is a mirror attribute checked before the gates',
    dpProtocolCodes: 'Protocol refusal codes',
    dpCodeNotCalibratedText: 'Returned by ARM/START when the commutation group or ADC zero is not ready',
    dpCodeOutputLockedText: 'Reported when an output-locked device refuses ARM/START',
    dpCalHint: 'Calibration start lives in the Calibration tab; this panel keeps gate facts only.',
    dpCalHintBtn: 'Open Calibration tab',
    dpEmptyGates: 'Unidentified — shown after handshaking',

    dpGStorage: 'Storage & firmware',
    dpGStorageSub: 'Configuration & data safety · FW-01 condition',
    dpStoreStatus: 'Storage status',
    dpStoreSeq: 'Record sequence',
    dpStoreUnavailable: 'Unavailable (ID 48)',
    dpStoreEmpty: 'Empty (ID 49)',
    dpStoreLoaded: 'Loaded (ID 50)',
    dpStoreInvalid: 'Invalid (ID 51)',
    dpFwUpgrade: 'Firmware update',
    dpFwReason: 'Update disabled: no confirmed bootloader / update protocol (FW-01 condition)',
    dpFwTitle: 'No confirmed update protocol — FW-01 condition (device baseline)',
    dpFwNote: 'Firmware version comes from the CAPABILITY_READ version triple receipt.',
    dpEmptyStorage: 'Unidentified — storage shown after connection',
    dpFoot:
      'Receipts: HELLO / CAPABILITY_READ / STATUS_READ / ID 48-51 (Mock session)'
  }
};

/**
 * 诊断摘要（纯函数，便于单元测试）：把设备面板事实整理成可复制文本行。
 * 只使用会话快照中的真实字段；未识别/缺失一律 value=null（视图显示「未识别」，不填 0）。
 * 门禁层保留协议结果码与 ok 标记（ok=false 时视图附 FAIL），不翻译技术码。
 */
export function buildDiagnosticsSummary(state) {
  const safe = state && typeof state === 'object' ? state : {};
  const device = safe.device && typeof safe.device === 'object' ? safe.device : {};
  const identity = device.identity && typeof device.identity === 'object' ? device.identity : null;
  const layers = device.gates && Array.isArray(device.gates.layers) ? device.gates.layers : [];
  const storage = device.storage && typeof device.storage === 'object' ? device.storage : null;
  const valueOrNull = (value) => (value === undefined || value === null || value === '' ? null : value);
  const lines = [
    { labelKey: 'dpDiagSource', value: 'Mock' },
    { labelKey: 'dpTransport', value: valueOrNull(safe.transport && safe.transport.status) },
    { labelKey: 'dpDiagDevice', value: valueOrNull(device.status) },
    { labelKey: 'dpDiagGen', value: valueOrNull(safe.generation) },
    { labelKey: 'dpName', value: valueOrNull(identity && identity.name) },
    { labelKey: 'dpProtocolVer', value: valueOrNull(identity && identity.protocolVersion) },
    { labelKey: 'dpFirmware', value: valueOrNull(identity && identity.firmware) },
    { labelKey: 'dpAlgorithmMode', value: valueOrNull(identity && identity.algorithmMode) },
    { labelKey: 'dpNode', value: valueOrNull(identity && identity.node) },
    ...layers.map((layer) => ({
      labelKey: layer && layer.labelKey ? layer.labelKey : 'dpDiagGates',
      value: valueOrNull(layer && layer.code),
      ok: Boolean(layer && layer.ok),
    })),
    {
      labelKey: 'dpDiagStorage',
      value: storage
        ? `${storage.status ?? '—'} / ${storage.statusSource ?? '—'} / seq ${storage.sequence ?? '—'}`
        : null,
    },
  ];
  return { mock: true, lines };
}

export function createDevicePanel(ctx) {
  const session = ctx && ctx.session;
  const i18n = ctx && ctx.i18n;
  const bus = ctx && ctx.bus;
  const prefs = ctx && ctx.prefs;
  if (!session || typeof session.getState !== 'function') {
    throw new Error('createDevicePanel: ctx.session is required');
  }

  if (i18n && typeof i18n.extend === 'function') {
    i18n.extend({ zh: I18N.zh, en: I18N.en });
  }

  const commands = session.commands || {};
  const uid = 'dp' + ++panelSeq;
  let opened = false;
  let disposed = false;
  let returnFocus = null;
  let lastStatus = 'unidentified';
  let docked = false;
  const DOCK_MIN_WIDTH = 1440;
  const unsubs = [];

  const tr = (key) => {
    if (!key) return '';
    if (i18n && typeof i18n.t === 'function') {
      try {
        const text = i18n.t(key);
        if (text !== undefined && text !== null && text !== '' && text !== key) return text;
      } catch (_) {
        /* fall through to key */
      }
    }
    return key;
  };

  const fact = (value) => {
    if (value === null || value === undefined) return tr('dpUnidentified');
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : tr('dpUnidentified');
    const text = String(value).trim();
    return text === '' ? tr('dpUnidentified') : text;
  };

  /* ─────────────────────────── DOM 骨架 ─────────────────────────── */

  const root = document.createElement('div');
  root.id = 'devicePanel';
  root.className = 'dp-overlay';
  root.hidden = true;
  root.dataset.status = 'unidentified';
  root.classList.toggle('dp-no-demo', !(ctx && ctx.dev));

  const groupHead = (id, titleKey, subKey, receiptHtml) =>
    `<h3 class="dp-group-h" id="${id}">` +
    `<span class="dp-gh-t" data-i="${titleKey}"></span>` +
    `<span class="dp-fsub" data-i="${subKey}"></span>` +
    (receiptHtml || '') +
    `</h3>`;

  const receipt = (codes) =>
    `<span class="dp-receipt"><span class="dp-hint" data-i="dpReceipt"></span>` +
    codes.map((code) => `<b class="dp-code">${code}</b>`).join('') +
    `</span>`;

  const empty = (state, textKey, pulse) =>
    `<div class="dp-empty" data-state="${state}">` +
    (pulse ? '<span class="dp-pulse" aria-hidden="true"></span>' : '') +
    `<span data-i="${textKey}"></span></div>`;

  const gateRow = (index, fallbackLabel) =>
    `<div class="dp-gaterow">` +
    `<span class="dp-led" data-ref="gateLed${index}" aria-hidden="true"></span>` +
    `<div class="dp-gbody">` +
    `<span class="dp-gl" data-ref="gateLabel${index}" data-i="${fallbackLabel}"></span>` +
    `<span class="dp-gr" data-ref="gateText${index}"></span>` +
    `<span class="dp-greason" data-ref="gateReason${index}"></span>` +
    `<span class="dp-gsrc"><span class="dp-hint" data-i="dpReceipt"></span>` +
    `<b class="dp-code" data-ref="gateSource${index}"></b>` +
    `<span class="dp-hint" data-i="dpResultCode"></span>` +
    `<b class="dp-code" data-ref="gateCode${index}"></b></span>` +
    `</div></div>`;

  const capItems = CAP_BITS.map(
    (cap) =>
      `<div class="dp-capitem">` +
      `<span class="dp-led" data-ref="capLed${cap.bit}" aria-hidden="true"></span>` +
      `<span class="dp-capname" data-ref="capName${cap.bit}" data-i="${cap.fallback}"></span>` +
      `<span class="dp-capstate" data-ref="capState${cap.bit}"></span>` +
      `<span class="dp-bit">bit ${cap.bit}</span>` +
      `</div>`
  ).join('');

  root.innerHTML =
    `<div class="dp-scrim" data-ref="scrim"></div>` +
    `<div class="dp-panel" role="dialog" aria-modal="true" aria-labelledby="${uid}-title" data-ref="panel">` +
    `<div class="dp-h">` +
    `<span class="dp-title" id="${uid}-title" data-i="dpTitle"></span>` +
    `<span class="dp-src">Mock · <span class="dp-tag" data-i="dpSim"></span></span>` +
    `<span class="dp-statechip"><span class="dp-led" data-ref="stateLed" aria-hidden="true"></span>` +
    `<span data-ref="stateText"></span><span class="dp-gen" data-ref="genText"></span></span>` +
    `<button type="button" class="dp-act dp-dock" data-ref="dockBtn" aria-pressed="false"></button>` +
    `<button type="button" class="dp-close" data-ref="closeBtn" data-i="dpClose"></button>` +
    `</div>` +
    `<div class="dp-b">` +
    /* 1. 连接配置（唯一写面） */
    `<section class="dp-group" aria-labelledby="${uid}-conn">` +
    groupHead(`${uid}-conn`, 'dpGConn', 'dpGConnSub') +
    `<div class="dp-row">` +
    `<span class="dp-lbl" id="${uid}-src-lbl" data-i="dpSource"></span>` +
    `<div class="dp-seg" role="group" aria-labelledby="${uid}-src-lbl">` +
    `<button type="button" data-source="mock" aria-pressed="true" data-i="dpSourceMock" data-i-title="dpSourceMockTitle" data-ref="srcMock"></button>` +
    `<button type="button" data-source="virtual" aria-pressed="false" disabled aria-describedby="${uid}-src-note" data-i="dpSourceVirtual" data-i-title="dpSourceVirtualTitle" data-ref="srcVirtual"></button>` +
    `<button type="button" data-source="physical" aria-pressed="false" disabled aria-describedby="${uid}-src-note" data-i="dpSourcePhysical" data-i-title="dpSourcePhysicalTitle" data-ref="srcPhysical"></button>` +
    `</div>` +
    `<span class="dp-spacer"></span>` +
    `<button type="button" class="dp-act" data-ref="reconnectBtn" data-i="dpReconnect" data-i-title="dpReconnectTitle"></button>` +
    `<button type="button" class="dp-act" data-ref="disconnectBtn" data-i="dpDisconnect" data-i-title="dpDisconnectTitle"></button>` +
    `</div>` +
    `<p class="dp-note" id="${uid}-src-note" data-i="dpSourceNote"></p>` +
    `<dl class="dp-kv">` +
    `<dt data-i="dpTransport"></dt><dd class="dp-mono" data-ref="transportText"></dd>` +
    `<dt data-i="dpPort"></dt><dd class="dp-mono" data-i="dpPortValue"></dd>` +
    `<dt data-i="dpProcess"></dt><dd class="dp-mono" data-i="dpProcessValue"></dd>` +
    `<dt data-i="dpLink"></dt><dd class="dp-mono" data-i="dpLinkValue"></dd>` +
    `</dl>` +
    `<p class="dp-note" data-i="dpIoNote"></p>` +
    `<div class="dp-row">` +
    `<span class="dp-lbl" id="${uid}-demo-lbl" data-i="dpStateDemo"></span>` +
    `<div class="dp-seg" role="group" aria-labelledby="${uid}-demo-lbl" data-ref="stateSeg">` +
    `<button type="button" data-target="unidentified" data-i="dpStateUnidentified" data-ref="segDis"></button>` +
    `<button type="button" data-target="handshaking" data-i="dpStateHandshaking" data-ref="segHs"></button>` +
    `<button type="button" data-target="identified" data-i="dpStateIdentified" data-ref="segId"></button>` +
    `</div>` +
    `</div>` +
    `<p class="dp-note" data-i="dpStateDemoNote"></p>` +
    `<p class="dp-note" data-i="dpNewGen"></p>` +
    `</section>` +
    /* 2. 身份与来源 */
    `<section class="dp-group" aria-labelledby="${uid}-id">` +
    groupHead(`${uid}-id`, 'dpGIdentity', 'dpGIdentitySub', receipt(['HELLO'])) +
    empty('unidentified', 'dpEmptyIdentity', false) +
    empty('handshaking', 'dpHandshakingWait', true) +
    `<dl class="dp-kv" data-state="identified">` +
    `<dt data-i="dpDeviceSource"></dt><dd data-f="deviceSource"></dd>` +
    `<dt data-i="dpName"></dt><dd class="dp-mono" data-f="name"></dd>` +
    `<dt data-i="dpProtocolVer"></dt><dd class="dp-mono" data-f="protocolVersion"></dd>` +
    `<dt data-i="dpFirmware"></dt><dd class="dp-mono" data-f="firmware"></dd>` +
    `<dt data-i="dpAlgorithmMode"></dt><dd class="dp-mono" data-f="algorithmMode"></dd>` +
    `<dt data-i="dpNode"></dt><dd class="dp-mono" data-f="node"></dd>` +
    `<dt data-i="dpGeneration"></dt><dd class="dp-mono" data-f="generation"></dd>` +
    `</dl>` +
    `<p class="dp-note" data-state="identified" data-i="dpAlgoSupports" data-ref="algoNote" hidden></p>` +
    `</section>` +
    /* 3. 能力位 */
    `<section class="dp-group" aria-labelledby="${uid}-caps">` +
    groupHead(`${uid}-caps`, 'dpGCaps', 'dpGCapsSub', receipt(['CAPABILITY_READ'])) +
    empty('unidentified', 'dpEmptyCaps', false) +
    empty('handshaking', 'dpHandshakingShort', true) +
    `<div data-state="identified">` +
    `<div class="dp-caps">${capItems}</div>` +
    `<div class="dp-row">` +
    `<span class="dp-lbl" data-i="dpCapRaw"></span>` +
    `<span class="dp-mono" data-f="capRaw"></span>` +
    `<span class="dp-hint" data-i="dpCapRawNote"></span>` +
    `</div>` +
    `<p class="dp-note" data-i="dpLockSourceNote"></p>` +
    `</div>` +
    `</section>` +
    /* 4. 门禁与运行状态（三层，各带原因 + 回执/结果码） */
    `<section class="dp-group" aria-labelledby="${uid}-gates">` +
    groupHead(`${uid}-gates`, 'dpGGates', 'dpGGatesSub', receipt(['STATUS_READ'])) +
    empty('unidentified', 'dpEmptyGates', false) +
    empty('handshaking', 'dpHandshakingShort', true) +
    `<div data-state="identified">` +
    GATE_ROWS.map((row) => gateRow(row.index, row.fallbackLabel)).join('') +
    `<div class="dp-coderef"><span class="dp-hint" data-i="dpProtocolCodes"></span>` +
    `<b class="dp-code">NOT_CALIBRATED</b>` +
    `<span class="dp-hint" data-i="dpCodeNotCalibratedText"></span></div>` +
    `<div class="dp-coderef"><b class="dp-code">OUTPUT_LOCKED</b>` +
    `<span class="dp-hint" data-i="dpCodeOutputLockedText"></span></div>` +
    `<p class="dp-note" data-i="dpCalHint"></p>` +
    `<button type="button" class="dp-linkbtn" data-ref="calBtn" data-i="dpCalHintBtn" data-i-title="dpCalHint"></button>` +
    `</div>` +
    `</section>` +
    /* 5. 存储与固件 */
    `<section class="dp-group" aria-labelledby="${uid}-store">` +
    groupHead(`${uid}-store`, 'dpGStorage', 'dpGStorageSub', receipt(['CAPABILITY_READ', 'ID 48-51'])) +
    empty('unidentified', 'dpEmptyStorage', false) +
    empty('handshaking', 'dpHandshakingShort', true) +
    `<dl class="dp-kv" data-state="identified">` +
    `<dt data-i="dpStoreStatus"></dt><dd data-f="storeStatus"></dd>` +
    `<dt data-i="dpStoreSeq"></dt><dd class="dp-mono" data-ref="storeSeqText"></dd>` +
    `<dt data-i="dpFirmware"></dt><dd class="dp-mono" data-f="fwVersion"></dd>` +
    `</dl>` +
    `<p class="dp-note" data-state="identified" data-i="dpFwNote"></p>` +
    `<div class="dp-row" data-state="identified">` +
    `<button type="button" class="dp-act" data-ref="fwBtn" disabled data-i="dpFwUpgrade" data-i-title="dpFwTitle"></button>` +
    `<span class="dp-hint" data-i="dpFwReason"></span>` +
    `</div>` +
    `</section>` +
    `</div>` +
    `<div class="dp-foot"><span data-i="dpFoot"></span>` +
    `<button type="button" class="dp-act dp-copy" data-ref="copyBtn" data-i="dpCopy" data-i-title="dpCopyTitle" data-i-aria="dpCopyTitle"></button>` +
    `</div>` +
    `</div>`;

  const refs = {};
  root.querySelectorAll('[data-ref]').forEach((el) => {
    refs[el.dataset.ref] = el;
  });
  const fields = {};
  root.querySelectorAll('[data-f]').forEach((el) => {
    fields[el.dataset.f] = el;
  });

  /* ─────────────────────────── 渲染 ─────────────────────────── */

  const setField = (name, value) => {
    const el = fields[name];
    if (el) el.textContent = fact(value);
  };

  const applyStatus = (status) => {
    root.dataset.status = status;
    root.querySelectorAll('[data-state]').forEach((el) => {
      const allowed = String(el.dataset.state || '').split(/\s+/);
      el.hidden = !allowed.includes(status);
    });
  };

  const parseCapMask = (raw) => {
    if (typeof raw !== 'string') return null;
    const parts = raw.split('+').map((part) => part.trim());
    if (!parts.length || parts.some((part) => !/^\d+$/.test(part))) return null;
    let mask = 0;
    parts.forEach((part) => {
      mask |= Number(part);
    });
    return Number.isFinite(mask) ? mask : null;
  };

  const sourceLabel = () => {
    const src = session.source;
    if (src && typeof src === 'object') {
      const base = src.label || src.kind;
      if (base) {
        const suffix = src.simulated ? tr('dpSim') : '';
        return suffix ? base + ' · ' + suffix : String(base);
      }
    }
    return 'Mock · ' + tr('dpSim');
  };

  const updateStateSeg = (status) => {
    if (!refs.segDis) return;
    refs.segDis.setAttribute('aria-pressed', String(status === 'unidentified'));
    refs.segHs.setAttribute('aria-pressed', String(status === 'handshaking'));
    refs.segId.setAttribute('aria-pressed', String(status === 'identified'));
    refs.segDis.title = status === 'unidentified' ? tr('dpSegDisconnectedTitle') : tr('dpSegDisconnectTitle');
    refs.segHs.title =
      status === 'handshaking'
        ? tr('dpSegHandshakeNowTitle')
        : status === 'identified'
          ? tr('dpSegHandshakeBlockedTitle')
          : tr('dpSegHandshakeTitle');
    refs.segId.title = status === 'identified' ? tr('dpSegIdentifiedBlockedTitle') : tr('dpSegIdentifiedTitle');
  };

  const renderHeader = (state, status) => {
    const chipKey =
      status === 'identified' ? 'dpStateIdentified' : status === 'handshaking' ? 'dpStateHandshaking' : 'dpStateUnidentified';
    refs.stateText.textContent = tr(chipKey);
    refs.stateLed.className = 'dp-led' + (status === 'identified' ? ' ok' : status === 'handshaking' ? ' warn' : '');
    const generation = state.generation;
    refs.genText.textContent =
      status === 'identified' && Number.isFinite(generation) ? ' · ' + tr('dpGeneration') + ' #' + generation : '';
  };

  const renderConnection = (state, status) => {
    const transport = state.transport || {};
    const transportKey = TRANSPORT_KEYS[String(transport.status)] || 'dpTransportUnknown';
    refs.transportText.textContent = tr(transportKey);
    updateStateSeg(status);
  };

  const renderIdentity = (state, device) => {
    const identity = device.identity || {};
    setField('deviceSource', sourceLabel());
    setField('name', identity.name);
    setField('protocolVersion', identity.protocolVersion);
    setField('firmware', identity.firmware);
    setField('algorithmMode', identity.algorithmMode);
    setField('node', identity.node);
    setField('generation', state.generation);
    const algorithmMode = identity.algorithmMode;
    refs.algoNote.hidden = !(
      algorithmMode !== null &&
      algorithmMode !== undefined &&
      Number(algorithmMode) === 15
    );
  };

  const renderCapabilities = (device) => {
    const capabilities = device.capabilities || {};
    const bits = Array.isArray(capabilities.bits) ? capabilities.bits : [];
    const byBit = new Map();
    bits.forEach((entry) => {
      if (entry && Number.isFinite(Number(entry.bit))) byBit.set(Number(entry.bit), entry);
    });
    const mask = parseCapMask(capabilities.raw);
    CAP_BITS.forEach((cap) => {
      const entry = byBit.get(cap.bit);
      const on =
        entry && typeof entry.on === 'boolean' ? entry.on : mask === null ? null : ((mask >> cap.bit) & 1) === 1;
      const led = refs['capLed' + cap.bit];
      const stateEl = refs['capState' + cap.bit];
      const nameEl = refs['capName' + cap.bit];
      if (nameEl) {
        const labelKey = entry && entry.key;
        const label = labelKey ? tr(labelKey) : '';
        nameEl.textContent = label && label !== labelKey ? label : tr(cap.fallback);
      }
      if (led) led.className = 'dp-led' + (on === true ? ' ok' : '');
      if (stateEl) {
        stateEl.textContent = on === null ? tr('dpUnidentified') : on ? tr('dpCapSet') : tr('dpCapUnset');
        stateEl.classList.toggle('on', on === true);
      }
    });
    setField('capRaw', capabilities.raw);
  };

  const layerById = (gates, id) => {
    const layers = Array.isArray(gates.layers) ? gates.layers : [];
    return layers.find((layer) => layer && layer.id === id) || null;
  };

  const gateStatusText = (id, ok) => {
    if (id === 'enable') return ok ? tr('dpEnabled') : tr('dpDisabled');
    if (id === 'arm') return ok ? tr('dpGatePass') : tr('dpGateFail');
    if (id === 'output') return ok ? tr('dpUnlocked') : tr('dpLocked');
    return ok ? tr('dpGatePass') : tr('dpGateFail');
  };

  const gateReasonText = (id, layer, gates, ok) => {
    let base = '';
    if (layer && layer.reasonKey) {
      const text = tr(layer.reasonKey);
      if (text !== layer.reasonKey) base = text;
    }
    if (!base) {
      if (id === 'enable') base = ok ? tr('gateReasonEnabled') : tr('gateReasonDisabled');
      else if (id === 'arm') base = ok ? tr('gateReasonCalibrated') : tr('gateReasonNotCalibrated');
      else if (id === 'output') base = ok ? tr('gateReasonOutputMock') : tr('gateReasonOutputLocked');
    }
    const details = [];
    if (id === 'enable') {
      // 使能中 INHIBIT 已解除（会话 inhibitConfirmed=false），不再重复显示
      if (gates.enabled !== true) {
        details.push(
          gates.inhibitConfirmed === true ? tr('dpInhibitOk') : gates.inhibitConfirmed === false ? tr('dpInhibitMissing') : tr('dpUnidentified')
        );
      }
    } else if (id === 'arm') {
      // 已通过时门禁原因已含换相组/ADC 事实，避免重复；未通过时补充具体未就绪项
      if (ok !== true) {
        details.push(gates.commutationValid === true ? tr('dpCommValid') : gates.commutationValid === false ? tr('dpCommInvalid') : tr('dpUnidentified'));
        details.push(gates.adcZeroReady === true ? tr('dpAdcReady') : gates.adcZeroReady === false ? tr('dpAdcMissing') : tr('dpUnidentified'));
      }
    } else if (id === 'output') {
      details.push(tr('dpLockSourceShort'));
    }
    return [base].concat(details).filter(Boolean).join(' · ');
  };

  const renderGates = (device) => {
    const gates = device.gates || {};
    const isBool = (value) => typeof value === 'boolean';
    GATE_ROWS.forEach((row) => {
      const layer = layerById(gates, row.id);
      const led = refs['gateLed' + row.index];
      const label = refs['gateLabel' + row.index];
      const text = refs['gateText' + row.index];
      const reason = refs['gateReason' + row.index];
      const source = refs['gateSource' + row.index];
      const code = refs['gateCode' + row.index];
      if (!led || !label || !text || !reason || !source || !code) return;

      let known = false;
      let ok = false;
      if (layer && typeof layer.ok === 'boolean') {
        known = true;
        ok = layer.ok;
      } else if (row.id === 'enable' && (isBool(gates.enabled) || isBool(gates.inhibitConfirmed))) {
        known = true;
        ok = gates.enabled === true && gates.inhibitConfirmed !== false;
      } else if (row.id === 'arm' && (isBool(gates.commutationValid) || isBool(gates.adcZeroReady))) {
        known = true;
        ok = gates.commutationValid === true && gates.adcZeroReady === true;
      } else if (row.id === 'output' && isBool(gates.outputLocked)) {
        known = true;
        ok = gates.outputLocked === false;
      }

      if (layer && layer.labelKey) {
        const layerLabel = tr(layer.labelKey);
        if (layerLabel !== layer.labelKey) label.textContent = layerLabel;
      }

      led.className = 'dp-led' + (known ? (ok ? (row.id === 'enable' ? '' : ' ok') : ' warn') : '');
      text.textContent = known ? gateStatusText(row.id, ok) : tr('dpUnidentified');
      reason.textContent = known ? gateReasonText(row.id, layer, gates, ok) : '';
      source.textContent = (layer && layer.source) || 'STATUS_READ';
      code.textContent = (layer && layer.code) || '';
      code.hidden = !(layer && layer.code);
      if (!known) {
        source.textContent = 'STATUS_READ';
        code.hidden = true;
      }
    });
  };

  const renderStorage = (device) => {
    const storage = device.storage || {};
    const storageKey = STORAGE_KEYS[String(storage.status)];
    setField('storeStatus', storageKey ? tr(storageKey) : tr('dpUnidentified'));
    if (refs.storeSeqText) {
      refs.storeSeqText.textContent = storage.sequence === null || storage.sequence === undefined
        ? tr('dpUnidentified')
        : fact(storage.sequence) + ' ' + tr('dpMockValueNote');
    }
    setField('fwVersion', (device.identity || {}).firmware);
  };

  const render = () => {
    if (disposed) return;
    let state = {};
    try {
      state = session.getState() || {};
    } catch (_) {
      state = {};
    }
    const device = state.device || {};
    let status = 'unidentified';
    if (device.status === 'identified' || device.status === 'handshaking') status = device.status;
    lastStatus = status;

    applyStatus(status);
    renderHeader(state, status);
    renderConnection(state, status);
    renderIdentity(state, device);
    renderCapabilities(device);
    renderGates(device);
    renderStorage(device);
  };

  const applyStaticText = () => {
    root.querySelectorAll('[data-i]').forEach((el) => {
      el.textContent = tr(el.dataset.i);
    });
    root.querySelectorAll('[data-i-title]').forEach((el) => {
      el.title = tr(el.dataset.iTitle);
    });
    root.querySelectorAll('[data-i-aria]').forEach((el) => {
      el.setAttribute('aria-label', tr(el.dataset.iAria));
    });
    updateDockButton();
  };

  /* ─────────────────────────── 交互 ─────────────────────────── */

  const emit = (type, payload) => {
    if (bus && typeof bus.emit === 'function') {
      try {
        bus.emit(type, payload);
      } catch (_) {
        /* bus must never break the panel */
      }
    }
  };

  /** 复制诊断摘要：成功/失败都给出可见反馈（失败不静默，也不假装已复制）。 */
  async function copySummary() {
    let state = {};
    try {
      state = session.getState() || {};
    } catch (_) {
      state = {};
    }
    const { lines } = buildDiagnosticsSummary(state);
    const body = lines.map((line) => {
      const value = line.value === null || line.value === undefined ? tr('dpUnidentified') : String(line.value);
      const suffix = line.ok === false ? ' · FAIL' : '';
      return `${tr(line.labelKey)}: ${value}${suffix}`;
    });
    const text = [tr('dpDiagTitle'), ...body, tr('dpDiagFooter')].join('\n');
    let ok = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (_) {
      ok = false;
    }
    emit('toast:show', { text: tr(ok ? 'dpCopyOk' : 'dpCopyFail'), kind: ok ? 'ok' : 'warn' });
  }

  /* ── 覆盖 / 压挤（默认覆盖 = 已批准路线 α；压挤是可选布局，需 ≥1440px）── */
  function updateDockButton() {
    if (!refs.dockBtn) return;
    const tooNarrow = window.innerWidth < DOCK_MIN_WIDTH;
    refs.dockBtn.disabled = tooNarrow && !docked;
    refs.dockBtn.dataset.i = docked ? 'dpDockOverlay' : 'dpDockPush';
    refs.dockBtn.textContent = tr(docked ? 'dpDockOverlay' : 'dpDockPush');
    refs.dockBtn.setAttribute('aria-pressed', String(docked));
    const titleKey = tooNarrow && !docked ? 'dpDockUnavailable' : docked ? 'dpDockOverlayTitle' : 'dpDockPushTitle';
    refs.dockBtn.title = tr(titleKey);
    refs.dockBtn.setAttribute('aria-label', tr(titleKey));
  }

  function setDocked(next, { fromUser = false } = {}) {
    const want = Boolean(next) && window.innerWidth >= DOCK_MIN_WIDTH;
    if (want === docked) {
      updateDockButton();
      return;
    }
    docked = want;
    root.classList.toggle('dp-docked', docked);
    document.body.classList.toggle('dp-docked', docked);
    if (refs.panel) refs.panel.setAttribute('aria-modal', String(!docked));
    // 用户显式选择才持久化（窗口变窄等被动复位不覆盖偏好）
    if (fromUser && prefs && typeof prefs.set === 'function') prefs.set('deviceDock', docked);
    updateDockButton();
    emit('device-panel:dock');
  }

  function resetDock() {
    docked = false;
    root.classList.remove('dp-docked');
    document.body.classList.remove('dp-docked');
    if (refs.panel) refs.panel.setAttribute('aria-modal', 'true');
    updateDockButton();
  }

  const onWindowResize = () => {
    if (!opened) {
      updateDockButton();
      return;
    }
    if (docked && window.innerWidth < DOCK_MIN_WIDTH) setDocked(false);
    else updateDockButton();
  };
  window.addEventListener('resize', onWindowResize);

  const connect = () => {
    if (commands && typeof commands.connect === 'function') commands.connect();
  };

  const disconnect = () => {
    if (commands && typeof commands.disconnect === 'function' && lastStatus !== 'unidentified') commands.disconnect();
  };

  // 会话契约：已识别时再次 connect() 即重连（新世代）；握手期间不重复触发。
  const reconnect = () => {
    if (lastStatus === 'handshaking') return;
    connect();
  };

  const handleStateSegment = (target) => {
    if (target === 'unidentified') {
      disconnect();
      return;
    }
    if (target === 'handshaking') {
      if (lastStatus === 'unidentified') connect();
      else if (lastStatus === 'identified') reconnect();
      return;
    }
    if (target === 'identified' && lastStatus === 'unidentified') connect();
  };

  const onRootClick = (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target === refs.scrim) {
      close();
      return;
    }
    const button = event.target.closest('button');
    if (!button || !refs.panel.contains(button)) return;
    if (button === refs.closeBtn) {
      close();
      return;
    }
    if (button === refs.dockBtn) {
      setDocked(!docked, { fromUser: true });
      return;
    }
    if (button === refs.copyBtn) {
      copySummary();
      return;
    }
    if (button === refs.calBtn) {
      emit('tab:calibrate');
      close();
      return;
    }
    if (button.dataset.source) return; // 本切片仅 Mock 可选，其余为禁用态
    if (button.dataset.target) {
      handleStateSegment(button.dataset.target);
      return;
    }
    if (button === refs.reconnectBtn) {
      reconnect();
      return;
    }
    if (button === refs.disconnectBtn) {
      disconnect();
      return;
    }
    // 固件升级按钮为禁用态，点击不产生动作（原因在可见文本）
  };

  const getFocusable = () =>
    Array.from(
      root.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => !el.hidden && el.getClientRects().length > 0);

  const onDocKeydown = (event) => {
    if (!opened || disposed) return;
    if (event.key === 'Escape' || event.key === 'Esc') {
      // 压挤（非模态）时若底部面板也打开：底部面板是浮层（z 45），Esc 先关它，设备面板不动
      const bottom = document.getElementById('bottomPanel');
      const bottomOpen = Boolean(bottom) && bottom.hidden === false;
      if (docked && bottomOpen) return;
      event.preventDefault();
      // 同一 document 上还有底部面板的 Esc 监听：必须阻止同节点后续监听，
      // 否则"一次 Esc 关两个面板"（2026-12-13 窄屏组合回归发现）
      event.stopImmediatePropagation();
      close();
      return;
    }
    // 压挤布局是非模态（可继续操作波形）：不劫持 Tab 焦点
    if (docked) return;
    if (event.key !== 'Tab') return;
    const focusable = getFocusable();
    if (!focusable.length) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (!root.contains(active)) {
      event.preventDefault();
      first.focus();
      return;
    }
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  function open(trigger) {
    if (disposed || opened) return;
    opened = true;
    const active = document.activeElement;
    returnFocus = trigger instanceof HTMLElement ? trigger : active instanceof HTMLElement ? active : null;
    root.hidden = false;
    root.classList.add('dp-open');
    resetDock();
    // 偏好恢复：用户上次选择压挤且宽度允许 → 直接以压挤打开（默认仍是覆盖）
    if (prefs && typeof prefs.get === 'function' && prefs.get('deviceDock') === true) setDocked(true);
    render();
    emit('device-panel:open');
    const first = refs.closeBtn && refs.closeBtn.getClientRects().length > 0 ? refs.closeBtn : getFocusable()[0];
    if (first && typeof first.focus === 'function') first.focus();
    document.addEventListener('keydown', onDocKeydown, true);
  }

  function close(options) {
    const silent = !!(options && options.silent);
    if (!opened) return;
    opened = false;
    root.classList.remove('dp-open');
    root.hidden = true;
    resetDock();
    document.removeEventListener('keydown', onDocKeydown, true);
    const target = returnFocus;
    returnFocus = null;
    if (target && target.isConnected && typeof target.focus === 'function') {
      try {
        target.focus();
      } catch (_) {
        /* focus target may have been removed */
      }
    }
    if (!silent && !disposed) emit('device-panel:close');
  }

  const isOpen = () => opened;

  root.addEventListener('click', onRootClick);

  if (typeof session.subscribeState === 'function') {
    unsubs.push(session.subscribeState(() => render()));
  }
  if (i18n && typeof i18n.onChange === 'function') {
    unsubs.push(
      i18n.onChange(() => {
        applyStaticText();
        render();
      })
    );
  }

  applyStaticText();
  render();

  function dispose() {
    if (disposed) return;
    disposed = true;
    close({ silent: true });
    document.removeEventListener('keydown', onDocKeydown, true);
    window.removeEventListener('resize', onWindowResize);
    root.removeEventListener('click', onRootClick);
    unsubs.forEach((off) => {
      if (typeof off === 'function') {
        try {
          off();
        } catch (_) {
          /* ignore */
        }
      }
    });
    unsubs.length = 0;
    if (root.parentNode) root.parentNode.removeChild(root);
  }

  return { root, open, close, isOpen, dispose };
}
