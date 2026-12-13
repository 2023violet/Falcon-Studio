/**
 * 底部「事件 / 记录」面板 —— 第二轮 P0 IA 欠账（诊断与记录 P0 由面板承担）。
 *
 * 权威依据：
 *  - CONTRACT.md §7.1（session.events / session.recordings 数据契约）、§7.2（bottom-panel:open/close、
 *    scope:seek 总线事件）、§7.3（视图契约：open(tab)/close()/isOpen()/dispose()）。
 *  - docs/product/design-01c2/ia-research.md 方案 B「诊断 P0 形态」「记录管理 P0 形态」两行
 *    （状态栏 + 数据条常驻 + 状态栏展开的底部事件面板；记录管理列表 = 面板而非独立页）。
 *  - docs/product/design-system.md §2（控件形态）/§4（i18n 叶子规则、切换语言不重建会话）/§5（反模式）；
 *    docs/product/experience.md §2（日志可收起、避免持续抢占视图）/§3（记录/回放状态显式）。
 *
 * 语义边界（不得越过）：
 *  - 数据只来自 ctx.session.events / ctx.session.recordings，视图不构造、不补造任何事实。
 *  - Mock 不写盘、不上传：记录 written=false 一律显示「未写盘（Mock）」；打开/导出/定位禁用并给
 *    **可见**原因（不是仅 tooltip）。事件/记录仅本地演示。
 *  - 事件 list() 为旧→新；表格按**新→旧**渲染（最新在最上）。带 mockTimeS 的行可点击 →
 *    bus.emit('scope:seek', { timeS })；暂停跟随与窗口居中由 scope 视图处理（§7.2），面板不关闭。
 *  - 10 Hz tick 不订阅：只有事件/记录订阅回调、open() 与语言切换会触发渲染；面板关闭时不重建 DOM。
 *  - 关闭后焦点回到触发元素（open 时记录 document.activeElement）。
 *
 * 导出：createBottomPanel(ctx) -> { root, open(tab), close(), isOpen(), dispose() }
 * 纯函数/字典另导出供 node:test 单元测试（视图自身零依赖）。
 */

/** 事件类别（CONTRACT §7.1 EventRecord.kind）→ 视图自己的类别文案 key。 */
export const EVENT_KIND_KEYS = Object.freeze({
  transport: 'evKindTransport',
  device: 'evKindDevice',
  control: 'evKindControl',
  command: 'evKindCommand',
  recording: 'evKindRecording',
  data: 'evKindData',
  system: 'evKindSystem',
});

/** 事件级别（文字 + 颜色辅助；颜色不作唯一载体）。 */
export const EVENT_SEVERITY_KEYS = Object.freeze({
  info: 'evSeverityInfo',
  warn: 'evSeverityWarn',
  error: 'evSeverityError',
});

/** 记录状态（RecordingRecord.status）。 */
export const RECORD_STATUS_KEYS = Object.freeze({
  recording: 'bpRecStatusRecording',
  completed: 'bpRecStatusCompleted',
  cancelled: 'bpRecStatusCancelled',
});

/** 事件 key 全集（与 lead 在 session 侧的产生点一一对应；测试断言字典全覆盖）。 */
export const EVENT_KEYS = Object.freeze([
  'evSessionReady',
  'evGapKnown',
  'evConnectRequested',
  'evDeviceIdentified',
  'evDisconnected',
  'evModeChanged',
  'evEnabled',
  'evDisabled',
  'evPaused',
  'evResumed',
  'evEnableRejected',
  'evCommandSent',
  'evStopRejected',
  'evDeviceActionRejected',
  'evRecordingStarted',
  'evRecordingStopped',
  'evRecordingCancelled',
  'evReplayEnded',
]);

const I18N = {
  zh: {
    // ── 面板框架 ────────────────────────────────────────────────────────
    bpTitle: '事件与记录',
    bpSource: 'Mock · 仿真',
    bpTablistAria: '事件与记录页签',
    bpTabEvents: '事件',
    bpTabRecords: '记录',
    bpClose: '关闭',
    bpDockPush: '压挤',
    bpDockOverlay: '覆盖',
    bpDockPushTitle: '切换为压挤布局：内容上移，波形变矮但不被面板遮挡',
    bpDockOverlayTitle: '恢复覆盖布局（默认：底部抽屉覆盖内容）',
    bpDockUnavailable: '压挤布局需要窗口高度 ≥ 720px；当前高度不足，只能覆盖',
    bpCount: '共 {n} 条',
    bpUnknown: '未知',
    bpMockNote: 'Mock：事件与记录仅本地演示，不写盘、不上传',

    // ── 事件页 ──────────────────────────────────────────────────────────
    bpEventsHint: '时间列为 Mock 回放时间；点击带时间的行跳到波形对应时刻（面板保持打开）。',
    bpFilterLabel: '筛选',
    bpFilterAria: '事件级别筛选（方向键切换，Home/End 到两端）',
    bpFilterAll: '全部',
    bpFilterInfo: '信息',
    bpFilterWarn: '警告',
    bpFilterError: '错误',
    bpSearchAria: '搜索事件（类别 / 级别 / 文案 / 代码）',
    bpSearchPlaceholder: '搜索事件…',
    bpEmptyEventsFiltered: '无匹配事件（调整筛选或清空搜索）',
    bpEmptyEvents: '本会话尚无事件',
    bpColTime: '时间',
    bpColTimeTitle: 'Mock 回放时间；title 显示实际时钟（wall clock）',
    bpColKind: '类别',
    bpColSeverity: '级别',
    bpColEvent: '事件',
    bpColGeneration: '世代',
    bpSeekAria: '跳到波形 {t}',
    evKindTransport: '传输',
    evKindDevice: '设备',
    evKindControl: '控制',
    evKindCommand: '命令',
    evKindRecording: '记录',
    evKindData: '数据',
    evKindSystem: '系统',
    evSeverityInfo: '信息',
    evSeverityWarn: '警告',
    evSeverityError: '错误',

    // 事件文案（params 由 lead 约定：from/to 秒、generation、mode、code、action、id、durationS）
    evSessionReady: '会话已启动（Mock 仿真）',
    evGapKnown: '已知数据缺口 {from}–{to} s（Mock 注入；渲染断线）',
    evConnectRequested: '请求连接传输（Mock 模拟握手）',
    evDeviceIdentified: '设备识别完成（HELLO 回执，连接世代 {generation}）',
    evDisconnected: '传输已断开（不自动恢复运动）',
    evModeChanged: '控制模式切换为 {mode}',
    evEnabled: '已使能（Mock 虚拟设备接受 ARM）',
    evDisabled: '已失能',
    evPaused: '回放跟随已暂停（采集与记录继续）',
    evResumed: '回放跟随已恢复',
    evEnableRejected: '使能被拒绝（{code}）',
    evCommandSent: '单发命令已记录（{mode}）',
    evStopRejected: 'STOP 未发送：Mock 无真实传输（{code}）',
    evDeviceActionRejected: '设备级动作被拒绝：{action}',
    evRecordingStarted: '记录开始（{id}；Mock 不写盘）',
    evRecordingStopped: '记录结束（{id}，时长 {durationS} s；Mock 不写盘）',
    evRecordingCancelled: '记录已取消（{id}；Mock 不写盘）',
    evReplayEnded: '回放结束（到达 60 s 末尾）',

    // ── 记录页 ──────────────────────────────────────────────────────────
    bpRecordsHint:
      '记录仅本地演示：Mock 切片不写盘、不上传；打开/导出无文件可操作，定位仅跳转视图（不依赖文件）。',
    bpRecordsSummary: '共 {total} 条 · 完成 {completed} · 录制中 {recording} · 取消 {cancelled} · 累计 {duration} · 缺口 {gaps}',
    bpEmptyRecords: '本会话尚无记录',
    bpColName: '名称',
    bpColStart: '开始',
    bpColDuration: '时长',
    bpColSamples: '样本',
    bpColGaps: '缺口',
    bpColStatus: '状态',
    bpColFile: '文件',
    bpRecStatusRecording: '录制中',
    bpRecStatusCompleted: '已完成',
    bpRecStatusCancelled: '已取消',
    bpNotWritten: '未写盘（Mock）',
    bpFileNotProvided: '文件路径未提供',
    bpFileUnknown: '文件状态未知',
    bpRecOngoing: '进行中',
    bpActionsOpen: '打开',
    bpActionsExport: '导出',
    bpActionsLocate: '定位',
    bpActionsLocateTitle: '定位到记录起点（暂停跟随、波形居中；不依赖记录文件）',
    bpActionsBlocked: 'Mock 切片不写盘：无记录文件可打开或导出；「定位」只跳转视图，不依赖文件。',
  },
  en: {
    // ── panel chrome ────────────────────────────────────────────────────
    bpTitle: 'Events & records',
    bpSource: 'Mock · simulated',
    bpTablistAria: 'Events and records tabs',
    bpTabEvents: 'Events',
    bpTabRecords: 'Records',
    bpClose: 'Close',
    bpDockPush: 'Squeeze',
    bpDockOverlay: 'Overlay',
    bpDockPushTitle: 'Switch to squeeze layout: content moves up, the waveform gets shorter but stays uncovered',
    bpDockOverlayTitle: 'Restore overlay layout (default: the bottom drawer covers content)',
    bpDockUnavailable: 'Squeeze layout needs viewport height ≥ 720px; too short here, overlay only',
    bpCount: '{n} total',
    bpUnknown: 'Unknown',
    bpMockNote:
      'Mock: events and records are local demos only — nothing is written to disk or uploaded',

    // ── events page ─────────────────────────────────────────────────────
    bpEventsHint:
      'The time column is Mock replay time; click a row with a time to seek the scope to that moment (the panel stays open).',
    bpFilterLabel: 'Filter',
    bpFilterAria: 'Event level filter (arrow keys switch, Home/End jump to the ends)',
    bpFilterAll: 'All',
    bpFilterInfo: 'Info',
    bpFilterWarn: 'Warn',
    bpFilterError: 'Error',
    bpSearchAria: 'Search events (category / level / text / code)',
    bpSearchPlaceholder: 'Search events…',
    bpEmptyEventsFiltered: 'No matching events (adjust the filter or clear the search)',
    bpEmptyEvents: 'No events in this session yet',
    bpColTime: 'Time',
    bpColTimeTitle: 'Mock replay time; the title shows the wall clock',
    bpColKind: 'Category',
    bpColSeverity: 'Level',
    bpColEvent: 'Event',
    bpColGeneration: 'Gen',
    bpSeekAria: 'Seek scope to {t}',
    evKindTransport: 'Transport',
    evKindDevice: 'Device',
    evKindControl: 'Control',
    evKindCommand: 'Command',
    evKindRecording: 'Recording',
    evKindData: 'Data',
    evKindSystem: 'System',
    evSeverityInfo: 'Info',
    evSeverityWarn: 'Warning',
    evSeverityError: 'Error',

    evSessionReady: 'Session started (Mock simulated)',
    evGapKnown: 'Known data gap {from}–{to} s (injected in Mock; rendered as a break)',
    evConnectRequested: 'Transport connect requested (Mock simulates the handshake)',
    evDeviceIdentified: 'Device identified (HELLO receipt, generation {generation})',
    evDisconnected: 'Transport disconnected (motion is not restored)',
    evModeChanged: 'Control mode changed to {mode}',
    evEnabled: 'Enabled (Mock virtual device accepts ARM)',
    evDisabled: 'Disabled',
    evPaused: 'Replay follow paused (acquisition and recording continue)',
    evResumed: 'Replay follow resumed',
    evEnableRejected: 'Enable rejected ({code})',
    evCommandSent: 'Single-shot command recorded ({mode})',
    evStopRejected: 'STOP not sent: Mock has no real transport ({code})',
    evDeviceActionRejected: 'Device-level action rejected: {action}',
    evRecordingStarted: 'Recording started ({id}; Mock writes no file)',
    evRecordingStopped: 'Recording stopped ({id}, duration {durationS} s; Mock writes no file)',
    evRecordingCancelled: 'Recording cancelled ({id}; Mock writes no file)',
    evReplayEnded: 'Replay finished (reached the 60 s end)',

    // ── records page ────────────────────────────────────────────────────
    bpRecordsHint:
      'Records are local demos only: this Mock slice writes nothing and uploads nothing, so Open/Export have no file to act on; Locate only moves the view.',
    bpRecordsSummary:
      '{total} total · {completed} completed · {recording} recording · {cancelled} cancelled · {duration} recorded · {gaps} gaps',
    bpEmptyRecords: 'No recordings in this session yet',
    bpColName: 'Name',
    bpColStart: 'Start',
    bpColDuration: 'Duration',
    bpColSamples: 'Samples',
    bpColGaps: 'Gaps',
    bpColStatus: 'Status',
    bpColFile: 'File',
    bpRecStatusRecording: 'Recording',
    bpRecStatusCompleted: 'Completed',
    bpRecStatusCancelled: 'Cancelled',
    bpNotWritten: 'Not written to disk (Mock)',
    bpFileNotProvided: 'File path not provided',
    bpFileUnknown: 'File state unknown',
    bpRecOngoing: 'In progress',
    bpActionsOpen: 'Open',
    bpActionsExport: 'Export',
    bpActionsLocate: 'Locate',
    bpActionsLocateTitle: 'Jump to the recording start (pauses follow, centres waveform; needs no file)',
    bpActionsBlocked:
      'Mock slice writes no file: no recording file to open or export; Locate only moves the view and needs no file.',
  },
};

export { I18N };

/* ─────────────────────────── 纯函数（可测试） ─────────────────────────── */

/** Mock 回放秒 → 显示文本（如 "12.3 s"）；非有限值显示 "—"（不显示 0 冒充事实）。 */
export function formatMockSeconds(value, digits = 1) {
  return Number.isFinite(value) ? `${value.toFixed(digits)} s` : '—';
}

/** 计数值 → 千分位整数；非有限值显示 "—"。0 是真实计数，如实显示。 */
export function formatCount(value) {
  return Number.isFinite(value) ? Math.trunc(value).toLocaleString('en-US') : '—';
}

/**
 * 事件 params 占位符格式化。lead 约定 params 只放可直接显示的技术值：
 * - from/to（缺口秒）与 durationS → 一位小数（如 0.9、3.2）；
 * - generation → 整数；其余 mode/code/action/id 原样显示（不二次翻译）。
 */
export function formatParamValue(name, value) {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '—';
    // 缺口边界用 2 位小数：41 样本 ≈ 0.041 s，1 位会显示成「30.5–30.5」看似零宽缺口
    if (name === 'from' || name === 'to') return value.toFixed(2);
    if (name === 'durationS') return value.toFixed(1);
    return String(value);
  }
  return String(value);
}

/** 模板占位符名（去重，保持出现顺序），用于测试 zh/en 占位符一致与参数覆盖。 */
export function templatePlaceholders(template) {
  const names = [];
  const re = /\{([a-zA-Z0-9_]+)\}/g;
  let match;
  while ((match = re.exec(String(template == null ? '' : template))) !== null) {
    if (!names.includes(match[1])) names.push(match[1]);
  }
  return names;
}

/**
 * 把 i18n 模板拆成 [{type:'text'|'param', name?, text, missing?}]：
 * 渲染层据此把参数用 mono 小字呈现；缺参数时保留 "{name}"（不静默吞掉，暴露数据缺口）。
 */
export function splitTemplate(template, params = {}) {
  const source = typeof template === 'string' ? template : '';
  const parts = [];
  const re = /\{([a-zA-Z0-9_]+)\}/g;
  let last = 0;
  let match;
  while ((match = re.exec(source)) !== null) {
    if (match.index > last) parts.push({ type: 'text', text: source.slice(last, match.index) });
    const name = match[1];
    const has = params != null && Object.prototype.hasOwnProperty.call(params, name);
    parts.push({
      type: 'param',
      name,
      text: has ? formatParamValue(name, params[name]) : `{${name}}`,
      missing: !has,
    });
    last = re.lastIndex;
  }
  if (last < source.length) parts.push({ type: 'text', text: source.slice(last) });
  return parts;
}

/** 拼接 splitTemplate 结果（测试与无 i18n 兜底用）。 */
export function interpolateTemplate(template, params = {}) {
  return splitTemplate(template, params)
    .map((part) => part.text)
    .join('');
}

/** 事件列表防御：非数组/脏条目一律忽略（接口未就绪时也不抛错）。 */
export function sanitizeEventList(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (record) => record !== null && typeof record === 'object' && typeof record.key === 'string' && record.key !== '',
  );
}

/** 记录列表防御：非数组/脏条目一律忽略。 */
export function sanitizeRecordList(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((record) => record !== null && typeof record === 'object');
}

/** 事件 list() 为旧→新；面板按新→旧渲染（最新在最上）。返回副本，不修改入参。 */
export function toNewestFirst(list) {
  return Array.isArray(list) ? [...list].reverse() : [];
}

/** EventRecord → 行模型（纯函数；DOM 层只按此填充，不另造事实）。 */
export function buildEventRow(record) {
  if (!record || typeof record !== 'object') return null;
  const mockTimeS = Number.isFinite(record.mockTimeS) ? record.mockTimeS : null;
  const knownSeverity = EVENT_SEVERITY_KEYS[record.severity] ? record.severity : 'unknown';
  const knownKind = EVENT_KIND_KEYS[record.kind] ? record.kind : 'system';
  return {
    seq: record.seq,
    key: typeof record.key === 'string' ? record.key : '',
    params: record.params !== null && typeof record.params === 'object' ? record.params : {},
    code: typeof record.code === 'string' ? record.code : '',
    wallIso: typeof record.wallIso === 'string' ? record.wallIso : '',
    mockTimeS,
    seekTimeS: mockTimeS,
    timeText: mockTimeS === null ? '—' : formatMockSeconds(mockTimeS),
    kind: knownKind,
    kindKey: EVENT_KIND_KEYS[knownKind],
    severity: knownSeverity,
    severityKey: EVENT_SEVERITY_KEYS[knownSeverity] || 'bpUnknown',
    generationText: Number.isFinite(record.generation) ? `#${Math.trunc(record.generation)}` : '—',
  };
}

/** RecordingRecord → 行模型（纯函数）。written=false 必须显示「未写盘（Mock）」。 */
export function buildRecordRow(record) {
  if (!record || typeof record !== 'object') return null;
  const started = Number.isFinite(record.startedMockS) ? record.startedMockS : null;
  const ended = Number.isFinite(record.endedMockS) ? record.endedMockS : null;
  const knownStatus = RECORD_STATUS_KEYS[record.status] ? record.status : 'unknown';
  let fileKey;
  if (record.written === false) fileKey = 'bpNotWritten';
  else if (record.written === true) fileKey = 'bpFileNotProvided';
  else fileKey = 'bpFileUnknown';
  return {
    id: typeof record.id === 'string' && record.id !== '' ? record.id : '—',
    startMockS: started,
    startText: started === null ? '—' : formatMockSeconds(started),
    durationText:
      started !== null && ended !== null ? formatMockSeconds(Math.max(0, ended - started)) : null,
    durationKey: ended === null ? 'bpRecOngoing' : 'bpUnknown',
    samplesText: formatCount(record.samples),
    gapsText: formatCount(record.gapCount),
    status: knownStatus,
    statusKey: RECORD_STATUS_KEYS[knownStatus] || 'bpUnknown',
    written: record.written === true,
    fileKey,
    // 打开/导出依赖记录文件（Mock 不写盘 → 禁用）；定位只依赖记录起点时间，可独立可用
    actionsDisabled: true,
    locateEnabled: started !== null,
    reasonKey: 'bpActionsBlocked',
  };
}

/**
 * 筛选组方向键（roving）：与 core/roving 共用实现；保留此导出以兼容既有测试/契约。
 */
import { nextRovingIndex } from '../core/roving.js';
export const nextFilterIndex = nextRovingIndex;

/**
 * 事件筛选（级别 + 文本搜索）：纯函数，便于单元测试。
 * @param {Array} list 事件记录（旧→新）
 * @param {{severity?:'all'|'info'|'warn'|'error', query?:string}} options
 * @param {(record:object)=>string} [textOf] 由视图提供的可搜索文案（已翻译），可选
 */
export function filterEvents(list, { severity = 'all', query = '' } = {}, textOf = null) {
  const source = Array.isArray(list) ? list : [];
  const wanted = severity === 'info' || severity === 'warn' || severity === 'error' ? severity : 'all';
  const needle = String(query == null ? '' : query).trim().toLowerCase();
  return source.filter((record) => {
    if (!record || typeof record !== 'object') return false;
    if (wanted !== 'all' && record.severity !== wanted) return false;
    if (!needle) return true;
    const params = record.params && typeof record.params === 'object' ? Object.values(record.params) : [];
    // 只匹配"用户能看到/能解释"的字段：翻译文案、协议码、参数值、世代/序号；
    // 不匹配内部 key/kind（如 evRecordingStopped 的 key 含 "stop"，会被误当成 STOP 事件）。
    const haystack = [
      record.code || '',
      record.seq,
      record.generation,
      ...params,
      textOf ? textOf(record) : '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
}

/**
 * 记录汇总（纯函数）：条数 / 各状态计数 / 累计时长 / 缺口合计。
 * 只统计列表里真实存在的记录；录制中的时长不计入累计（未完成，不虚构）。
 */
export function summarizeRecordings(list) {
  const source = Array.isArray(list) ? list : [];
  const summary = { total: 0, recording: 0, completed: 0, cancelled: 0, unknown: 0, durationS: 0, gaps: 0 };
  for (const record of source) {
    if (!record || typeof record !== 'object') continue;
    summary.total += 1;
    const status = RECORD_STATUS_KEYS[record.status] ? record.status : 'unknown';
    summary[status] += 1;
    const start = Number.isFinite(record.startedMockS) ? record.startedMockS : null;
    const end = Number.isFinite(record.endedMockS) ? record.endedMockS : null;
    if (start !== null && end !== null && end > start) summary.durationS += end - start;
    if (Number.isFinite(record.gapCount)) summary.gaps += record.gapCount;
  }
  return summary;
}

/* ─────────────────────────── 视图 ─────────────────────────── */

let panelSeq = 0;

const TAB_IDS = ['events', 'records'];

export function createBottomPanel(ctx) {
  const session = ctx && ctx.session;
  const i18n = ctx && ctx.i18n;
  const bus = ctx && ctx.bus;
  const prefs = ctx && ctx.prefs;
  if (!session || typeof session.getState !== 'function') {
    throw new Error('createBottomPanel: ctx.session is required');
  }

  if (i18n && typeof i18n.extend === 'function') {
    i18n.extend({ zh: I18N.zh, en: I18N.en });
  }

  const uid = 'bp' + ++panelSeq;
  const unsubs = [];
  let disposed = false;
  let opened = false;
  let returnFocus = null;
  let activeTab = 'events';
  let cachedEvents = [];
  let cachedRecords = [];
  let lastEventSeqs = [];
  let eventSeverity = 'all';
  let eventQuery = '';
  let visibleEvents = [];
  let lastRecordSignature = null;
  let recordingTimer = null;
  const recordRowRefs = new Map();

  /* ── i18n 辅助：缺失 key 回退字典，再回退裸 key（透明暴露，不伪造文案） ── */
  const tr = (key, vars) => {
    if (!key) return '';
    let text;
    if (i18n && typeof i18n.t === 'function') {
      try {
        text = i18n.t(key);
      } catch (_) {
        text = undefined;
      }
    }
    if (typeof text !== 'string' || text === key) {
      const lang = i18n && i18n.lang === 'en' ? 'en' : 'zh';
      const own = I18N[lang][key];
      const fallback = I18N.zh[key];
      text = typeof own === 'string' ? own : typeof fallback === 'string' ? fallback : key;
    }
    if (vars) {
      for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(value));
    }
    return text;
  };

  const emit = (type, payload) => {
    if (bus && typeof bus.emit === 'function') {
      try {
        bus.emit(type, payload);
      } catch (_) {
        /* 总线异常不得破坏面板 */
      }
    }
  };

  /* ── DOM 骨架（静态文案只挂 data-i 叶子） ── */
  const root = document.createElement('section');
  root.id = 'bottomPanel';
  root.className = 'bp-panel bp';
  root.hidden = true;
  root.setAttribute('role', 'region');

  root.innerHTML =
    `<div class="bp-h">` +
    `<div class="bp-tabs" role="tablist" aria-orientation="horizontal" data-ref="tablist" data-i-aria="bpTablistAria">` +
    `<button type="button" class="bp-tab" role="tab" id="${uid}-tab-events" data-tab="events" aria-selected="true" ` +
    `aria-controls="${uid}-page-events" tabindex="-1" data-i="bpTabEvents"></button>` +
    `<button type="button" class="bp-tab" role="tab" id="${uid}-tab-records" data-tab="records" aria-selected="false" ` +
    `aria-controls="${uid}-page-records" tabindex="-1" data-i="bpTabRecords"></button>` +
    `</div>` +
    `<span class="bp-src" data-i="bpSource"></span>` +
    `<span class="bp-count mono" data-ref="count" aria-live="polite"></span>` +
    `<button type="button" class="bp-dock" data-ref="dockBtn" aria-pressed="false"></button>` +
    `<button type="button" class="bp-close" data-ref="close" data-i="bpClose" data-i-aria="bpClose"></button>` +
    `</div>` +
    `<div class="bp-b">` +
    /* 事件页：时间 · 类别 · 级别 · 事件 · 世代（旧→新数据，新→旧渲染） */
    `<section class="bp-page" role="tabpanel" id="${uid}-page-events" data-page="events" ` +
    `aria-labelledby="${uid}-tab-events" data-ref="eventsPage">` +
    `<p class="bp-hint" data-i="bpEventsHint"></p>` +
    `<div class="bp-filter" data-ref="eventFilter" role="group" data-i-aria="bpFilterAria">` +
    `<span class="bp-filter-lbl" data-i="bpFilterLabel"></span>` +
    `<button type="button" class="bp-chip" data-severity="all" aria-pressed="true" tabindex="0" data-i="bpFilterAll"></button>` +
    `<button type="button" class="bp-chip" data-severity="info" aria-pressed="false" tabindex="-1" data-i="bpFilterInfo"></button>` +
    `<button type="button" class="bp-chip" data-severity="warn" aria-pressed="false" tabindex="-1" data-i="bpFilterWarn"></button>` +
    `<button type="button" class="bp-chip" data-severity="error" aria-pressed="false" tabindex="-1" data-i="bpFilterError"></button>` +
    `<span class="bp-spacer"></span>` +
    `<input type="search" class="bp-search" data-ref="eventSearch" data-i-aria="bpSearchAria" data-i-placeholder="bpSearchPlaceholder" aria-keyshortcuts="Slash">` +
    `</div>` +
    `<div class="bp-scroll" data-ref="eventScroll">` +
    `<table class="bp-table bp-events-table">` +
    `<colgroup><col class="bp-col-time"><col class="bp-col-kind"><col class="bp-col-sev"><col><col class="bp-col-gen"></colgroup>` +
    `<thead><tr>` +
    `<th scope="col" data-i="bpColTime" data-i-title="bpColTimeTitle"></th>` +
    `<th scope="col" data-i="bpColKind"></th>` +
    `<th scope="col" data-i="bpColSeverity"></th>` +
    `<th scope="col" data-i="bpColEvent"></th>` +
    `<th scope="col" data-i="bpColGeneration"></th>` +
    `</tr></thead>` +
    `<tbody data-ref="eventBody"></tbody>` +
    `</table>` +
    `<p class="bp-empty" data-ref="eventEmpty" data-i="bpEmptyEvents" hidden></p>` +
    `<p class="bp-empty" data-ref="eventEmptyFiltered" data-i="bpEmptyEventsFiltered" hidden></p>` +
    `</div>` +
    `</section>` +
    /* 记录页：名称 · 开始 · 时长 · 样本 · 缺口 · 状态 · 文件（每行下挂禁用动作 + 可见原因） */
    `<section class="bp-page" role="tabpanel" id="${uid}-page-records" data-page="records" ` +
    `aria-labelledby="${uid}-tab-records" data-ref="recordsPage" hidden>` +
    `<p class="bp-hint" data-i="bpRecordsHint"></p>` +
    `<p class="bp-summary mono" data-ref="recordSummary"></p>` +
    `<div class="bp-scroll" data-ref="recordScroll">` +
    `<table class="bp-table bp-records-table">` +
    `<colgroup><col class="bp-col-name"><col class="bp-col-start"><col class="bp-col-dur">` +
    `<col class="bp-col-samples"><col class="bp-col-gaps"><col class="bp-col-status"><col class="bp-col-file"></colgroup>` +
    `<thead><tr>` +
    `<th scope="col" data-i="bpColName"></th>` +
    `<th scope="col" data-i="bpColStart"></th>` +
    `<th scope="col" data-i="bpColDuration"></th>` +
    `<th scope="col" data-i="bpColSamples"></th>` +
    `<th scope="col" data-i="bpColGaps"></th>` +
    `<th scope="col" data-i="bpColStatus"></th>` +
    `<th scope="col" data-i="bpColFile"></th>` +
    `</tr></thead>` +
    `<tbody data-ref="recordBody"></tbody>` +
    `</table>` +
    `<p class="bp-empty" data-ref="recordEmpty" data-i="bpEmptyRecords" hidden></p>` +
    `</div>` +
    `</section>` +
    `</div>` +
    `<div class="bp-foot"><span data-i="bpMockNote"></span></div>`;

  const refs = {};
  root.querySelectorAll('[data-ref]').forEach((el) => {
    refs[el.dataset.ref] = el;
  });
  const tabButtons = Array.from(root.querySelectorAll('[data-tab]'));
  const tablist = refs.tablist;

  /* ── 覆盖 / 压挤（默认覆盖；压挤把内容上移，波形变矮但不被遮挡）── */
  let squeezed = false;
  const SQUEEZE_MIN_HEIGHT = 720;
  function updateDockButton() {
    const button = refs.dockBtn;
    if (!button) return;
    const tooShort = window.innerHeight < SQUEEZE_MIN_HEIGHT;
    button.disabled = tooShort && !squeezed;
    button.textContent = tr(squeezed ? 'bpDockOverlay' : 'bpDockPush');
    button.setAttribute('aria-pressed', String(squeezed));
    const titleKey = tooShort && !squeezed ? 'bpDockUnavailable' : squeezed ? 'bpDockOverlayTitle' : 'bpDockPushTitle';
    button.title = tr(titleKey);
    button.setAttribute('aria-label', tr(titleKey));
  }
  function setSqueezed(next, { fromUser = false } = {}) {
    const want = Boolean(next) && window.innerHeight >= SQUEEZE_MIN_HEIGHT;
    if (want === squeezed) {
      updateDockButton();
      return;
    }
    squeezed = want;
    root.classList.toggle('bp-squeezed', squeezed);
    document.body.classList.toggle('bp-squeezed', squeezed);
    // 用户显式选择才持久化（窗口变矮等被动复位不覆盖偏好）
    if (fromUser && prefs && typeof prefs.set === 'function') prefs.set('bottomSqueeze', squeezed);
    updateDockButton();
  }
  function resetSqueezed() {
    squeezed = false;
    root.classList.remove('bp-squeezed');
    document.body.classList.remove('bp-squeezed');
    updateDockButton();
  }
  const onWindowResize = () => {
    if (!opened) {
      updateDockButton();
      return;
    }
    if (squeezed && window.innerHeight < SQUEEZE_MIN_HEIGHT) setSqueezed(false);
    else updateDockButton();
  };
  window.addEventListener('resize', onWindowResize);

  /* ── 小工具 ── */
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  };

  const cell = (className, text) => {
    const td = document.createElement('td');
    if (className) td.className = className;
    if (text !== undefined && text !== null) td.textContent = String(text);
    return td;
  };

  /* ── 静态文案（data-i 只挂叶子；含插值的动态文案在渲染时生成，§4/§6-15） ── */
  const applyStaticText = () => {
    root.setAttribute('aria-label', tr('bpTitle'));
    root.querySelectorAll('[data-i]').forEach((node) => {
      if (node.children.length > 0) return; // 叶子规则
      node.textContent = tr(node.dataset.i);
    });
    root.querySelectorAll('[data-i-title]').forEach((node) => {
      node.title = tr(node.dataset.iTitle);
    });
    root.querySelectorAll('[data-i-aria]').forEach((node) => {
      node.setAttribute('aria-label', tr(node.dataset.iAria));
    });
    root.querySelectorAll('[data-i-placeholder]').forEach((node) => {
      node.setAttribute('placeholder', tr(node.dataset.iPlaceholder));
    });
    updateDockButton();
  };

  /* ── 数据读取（接口未就绪/抛错时退化为空，不阻塞页面） ── */
  const readEvents = () => {
    try {
      const api = session.events;
      if (!api || typeof api.list !== 'function') return [];
      return sanitizeEventList(api.list());
    } catch (_) {
      return [];
    }
  };

  const readRecords = () => {
    try {
      const api = session.recordings;
      if (!api || typeof api.list !== 'function') return [];
      return sanitizeRecordList(api.list());
    } catch (_) {
      return [];
    }
  };

  /* ── 事件行 ── */
  const buildEventRowEl = (record) => {
    const model = buildEventRow(record);
    if (!model) return null;

    const row = document.createElement('tr');
    row.className = 'bp-erow';
    if (model.severity) row.dataset.severity = String(model.severity);
    if (model.seq !== undefined) row.dataset.seq = String(model.seq);

    // 时间：Mock 回放秒；有 mockTimeS 才是可跳转按钮，title = wallIso（实际时钟）
    const timeTd = document.createElement('td');
    timeTd.className = 'bp-td-time';
    if (model.seekTimeS !== null) {
      const button = el('button', 'bp-timebtn mono', model.timeText);
      button.type = 'button';
      // verify 契约：可点击元素自带 data-seek-time / data-event-seq
      button.dataset.seekTime = String(model.seekTimeS);
      if (model.seq !== undefined) button.dataset.eventSeq = String(model.seq);
      if (model.wallIso) button.title = model.wallIso;
      button.setAttribute('aria-label', tr('bpSeekAria', { t: model.timeText }));
      timeTd.append(button);
      row.classList.add('bp-seekable');
      row.dataset.seekTime = String(model.seekTimeS);
    } else {
      const text = el('span', 'bp-na mono', model.timeText);
      if (model.wallIso) text.title = model.wallIso;
      timeTd.append(text);
    }
    row.append(timeTd);

    // 类别
    row.append(cell('bp-td-kind', tr(model.kindKey)));

    // 级别：文字 + 圆点（颜色辅助，不作唯一载体）
    const sevTd = document.createElement('td');
    sevTd.className = 'bp-td-sev';
    const severity = el('span', 'bp-sev bp-sev--' + model.severity);
    const dot = document.createElement('i');
    dot.setAttribute('aria-hidden', 'true');
    severity.append(dot, el('span', null, tr(model.severityKey)));
    sevTd.append(severity);
    row.append(sevTd);

    // 事件：i18n 模板 + params 插值（参数用 mono 小字；缺参数保留占位符）
    const eventTd = document.createElement('td');
    eventTd.className = 'bp-td-event';
    const wrap = el('span', 'bp-event-text');
    const template = tr(model.key);
    const placeholders = templatePlaceholders(template);
    const parts = splitTemplate(template, model.params);
    parts.forEach((part) => {
      if (part.type === 'text') {
        wrap.append(document.createTextNode(part.text));
      } else {
        const param = el('span', 'bp-param mono' + (part.missing ? ' bp-param--missing' : ''), part.text);
        wrap.append(param);
      }
    });
    // 结果码：模板已含 {code} 时不重复（避免同一码显示两次）
    if (model.code && !placeholders.includes('code')) wrap.append(el('span', 'bp-code mono', model.code));
    eventTd.append(wrap);
    row.append(eventTd);

    // 世代
    row.append(cell('bp-td-gen mono', model.generationText));

    return row;
  };

  /* ── 记录行（主行 + 动作行：动作禁用且可见原因） ── */
  const buildRecordRowEls = (record) => {
    const model = buildRecordRow(record);
    if (!model) return null;

    const main = document.createElement('tr');
    main.className = 'bp-recrow';
    main.dataset.recordId = model.id;
    main.append(cell('bp-td-name mono', model.id));
    main.append(cell('bp-td-start mono', model.startText));
    const durationTd = cell('bp-td-duration mono', model.durationText === null ? tr(model.durationKey) : model.durationText);
    main.append(durationTd);
    const samplesTd = cell('bp-td-samples mono', model.samplesText);
    main.append(samplesTd);
    const gapsTd = cell('bp-td-gaps mono', model.gapsText);
    main.append(gapsTd);

    const statusTd = document.createElement('td');
    statusTd.className = 'bp-td-status';
    const status = el('span', 'bp-recstatus bp-recstatus--' + model.status);
    const dot = document.createElement('i');
    dot.setAttribute('aria-hidden', 'true');
    const statusText = el('span', null, tr(model.statusKey));
    status.append(dot, statusText);
    statusTd.append(status);
    main.append(statusTd);

    main.append(cell('bp-td-file', tr(model.fileKey)));

    const actions = document.createElement('tr');
    actions.className = 'bp-arow';
    actions.dataset.recordId = model.id;
    const actionsTd = document.createElement('td');
    actionsTd.colSpan = 7;
    const actionsWrap = el('div', 'bp-actions-row');
    ['bpActionsOpen', 'bpActionsExport'].forEach((key) => {
      const button = el('button', 'bp-actbtn', tr(key));
      button.type = 'button';
      button.disabled = true; // Mock 不写盘：无文件可操作
      button.title = tr(model.reasonKey);
      actionsWrap.append(button);
    });
    // 定位不依赖文件：跳到记录起点（暂停跟随、波形居中），Mock 下也可用
    const locate = el('button', 'bp-actbtn', tr('bpActionsLocate'));
    locate.type = 'button';
    locate.disabled = model.locateEnabled !== true;
    locate.title = tr(model.locateEnabled ? 'bpActionsLocateTitle' : 'bpActionsBlocked');
    locate.setAttribute('aria-label', tr(model.locateEnabled ? 'bpActionsLocateTitle' : 'bpActionsBlocked'));
    locate.addEventListener('click', () => {
      if (!Number.isFinite(model.startMockS)) return;
      bus.emit('scope:seek', { timeS: model.startMockS });
    });
    actionsWrap.append(locate);
    // 可见原因（不是仅 tooltip）：只解释文件类动作，定位可用性单独说明
    // 读屏可达：禁用按钮用 aria-describedby 指向可见原因（title 对键盘/读屏不可靠）
    const reason = el('span', 'bp-actions-reason', tr(model.reasonKey));
    reason.id = `bp-reason-${String(model.id).replace(/[^\w-]/g, '_')}`;
    actionsWrap.append(reason);
    for (const button of actionsWrap.querySelectorAll('button[disabled]')) {
      button.setAttribute('aria-describedby', reason.id);
    }
    actionsTd.append(actionsWrap);
    actions.append(actionsTd);

    recordRowRefs.set(model.id, { samples: samplesTd, gaps: gapsTd, duration: durationTd, status: statusText });
    return { main, actions, model };
  };

  /* ── 渲染：事件（新→旧；新事件前置插入并保持阅读锚点） ── */
  const renderEvents = (force) => {
    const all = readEvents();
    cachedEvents = all;
    const filtering = eventSeverity !== 'all' || eventQuery.trim() !== '';
    const list = filterEvents(all, { severity: eventSeverity, query: eventQuery }, (record) =>
      tr(record.key, record.params),
    );
    visibleEvents = list;
    const seqs = list.map((record) => record.seq);
    const grew =
      !filtering &&
      !force &&
      lastEventSeqs.length > 0 &&
      seqs.length > lastEventSeqs.length &&
      lastEventSeqs.every((seq, index) => seqs[index] === seq);
    if (grew) {
      const added = list.slice(lastEventSeqs.length);
      const scroll = refs.eventScroll;
      const previousTop = scroll ? scroll.scrollTop : 0;
      const previousHeight = refs.eventBody.getBoundingClientRect().height;
      const fragment = document.createDocumentFragment();
      added
        .slice()
        .reverse()
        .forEach((record) => {
          const row = buildEventRowEl(record);
          if (row) fragment.append(row);
        });
      refs.eventBody.prepend(fragment);
      while (refs.eventBody.children.length > list.length) refs.eventBody.lastElementChild.remove();
      const delta = refs.eventBody.getBoundingClientRect().height - previousHeight;
      if (scroll && previousTop > 0 && delta > 0) scroll.scrollTop = previousTop + delta;
    } else {
      const fragment = document.createDocumentFragment();
      toNewestFirst(list).forEach((record) => {
        const row = buildEventRowEl(record);
        if (row) fragment.append(row);
      });
      refs.eventBody.replaceChildren(fragment);
    }
    lastEventSeqs = seqs;
    refs.eventEmpty.hidden = all.length > 0;
    if (refs.eventEmptyFiltered) refs.eventEmptyFiltered.hidden = !(all.length > 0 && list.length === 0);
    updateCount();
  };

  /* ── 渲染：记录（订阅只在开始/结束变化时回调；不变时原位更新数字，不重建 DOM） ── */
  const recordSignature = (list) =>
    list.map((record) => `${record.id}\u0000${record.status}\u0000${record.endedMockS == null ? 'open' : 'end'}`).join('\u0001');

  const renderRecords = (force) => {
    const list = readRecords();
    cachedRecords = list;
    syncRecordingTicker();
    const signature = recordSignature(list);
    if (!force && signature === lastRecordSignature && recordRowRefs.size === list.length) {
      list.forEach((record) => {
        const rowRefs = recordRowRefs.get(record.id);
        if (!rowRefs) return;
        const model = buildRecordRow(record);
        if (!model) return;
        if (rowRefs.samples) rowRefs.samples.textContent = model.samplesText;
        if (rowRefs.gaps) rowRefs.gaps.textContent = model.gapsText;
        if (rowRefs.duration && model.durationText !== null) rowRefs.duration.textContent = model.durationText;
      });
      renderRecordSummary(list);
      updateCount();
      return;
    }

    recordRowRefs.clear();
    const fragment = document.createDocumentFragment();
    list.forEach((record) => {
      const built = buildRecordRowEls(record);
      if (!built) return;
      fragment.append(built.main, built.actions);
    });
    refs.recordBody.replaceChildren(fragment);
    lastRecordSignature = signature;
    refs.recordEmpty.hidden = list.length > 0;
    renderRecordSummary(list);
    updateCount();
  };

  const renderRecordSummary = (list) => {
    if (!refs.recordSummary) return;
    const summary = summarizeRecordings(list);
    refs.recordSummary.textContent = tr('bpRecordsSummary', {
      total: summary.total,
      completed: summary.completed,
      recording: summary.recording,
      cancelled: summary.cancelled,
      duration: formatMockSeconds(summary.durationS),
      gaps: summary.gaps,
    });
  };

  /* 录制中：1Hz 就地刷新样本/时长（不随 10Hz tick 重建；renderRecords 的签名未变时只改数字） */
  const syncRecordingTicker = () => {
    const active = opened && cachedRecords.some((record) => record.status === 'recording');
    if (active && !recordingTimer) {
      recordingTimer = setInterval(() => {
        if (disposed || !opened) return;
        renderRecords();
      }, 1000);
    } else if (!active && recordingTimer) {
      clearInterval(recordingTimer);
      recordingTimer = null;
    }
  };

  const updateCount = () => {
    if (!refs.count) return;
    const total = activeTab === 'records' ? cachedRecords.length : visibleEvents.length;
    refs.count.textContent = tr('bpCount', { n: String(total) });
  };

  /* ── 页签（切换只改显示状态，不重建会话、不重读数据） ── */
  const setTab = (tab, focus) => {
    const next = TAB_IDS.includes(tab) ? tab : 'events';
    activeTab = next;
    // 只在面板已打开时持久化页签：初始化时的默认 events 不得覆盖用户上次选择
    if (opened && prefs && typeof prefs.set === 'function') prefs.set('bottomTab', next);
    tabButtons.forEach((button) => {
      const selected = button.dataset.tab === next;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    refs.eventsPage.hidden = next !== 'events';
    refs.recordsPage.hidden = next !== 'records';
    updateCount();
    if (focus) {
      const target = tabButtons.find((button) => button.dataset.tab === next);
      if (target && typeof target.focus === 'function') target.focus();
    }
  };

  /* ── 交互 ── */
  const onRootClick = (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-ref="close"]')) {
      close();
      return;
    }
    if (event.target.closest('[data-ref="dockBtn"]')) {
      setSqueezed(!squeezed, { fromUser: true });
      return;
    }
    const tabButton = event.target.closest('[data-tab]');
    if (tabButton) {
      setTab(tabButton.dataset.tab);
      return;
    }
    // 事件行（含键盘触发的时间按钮）：跳到波形对应时刻，面板保持打开
    const seekTarget = event.target.closest('[data-seek-time]');
    if (seekTarget) {
      const timeS = Number(seekTarget.dataset.seekTime);
      if (Number.isFinite(timeS)) emit('scope:seek', { timeS });
    }
  };

  // ARIA tabs 键盘：←/→ 切换（自动激活），Home/End 到首尾
  const onTablistKeydown = (event) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const index = tabButtons.findIndex((button) => button.dataset.tab === activeTab);
    let nextIndex = index < 0 ? 0 : index;
    if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabButtons.length) % tabButtons.length;
    else if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabButtons.length;
    else if (event.key === 'Home') nextIndex = 0;
    else nextIndex = tabButtons.length - 1;
    event.preventDefault();
    const next = tabButtons[nextIndex];
    if (next) setTab(next.dataset.tab, true);
  };

  const onDocKeydown = (event) => {
    if (!opened || disposed) return;
    const active = document.activeElement;
    const inEditable =
      active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
    // "/" 聚焦事件搜索（不在输入框内时；不劫持 Ctrl/Meta/Alt 组合）
    if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !inEditable) {
      if (refs.eventSearch) {
        event.preventDefault();
        refs.eventSearch.focus();
      }
      return;
    }
    if (event.key === 'Escape' || event.key === 'Esc') {
      // 搜索框内 Esc：先清空搜索（不关面板）；搜索为空才关闭面板
      if (active === refs.eventSearch && refs.eventSearch.value) {
        event.preventDefault();
        event.stopPropagation();
        refs.eventSearch.value = '';
        eventQuery = '';
        if (opened) renderEvents(true);
        return;
      }
      // 设备面板（覆盖式，z 60）在底部面板之上：Esc 先关它，本面板不动
      const devicePanel = document.getElementById('devicePanel');
      const deviceOpen = Boolean(devicePanel) && devicePanel.hidden === false;
      const deviceDocked = document.body.classList.contains('dp-docked');
      if (deviceOpen && !deviceDocked) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    }
  };

  /* ── 打开 / 关闭 ── */
  function open(tab, trigger) {
    if (disposed) return;
    const savedTab = prefs && typeof prefs.get === 'function' ? prefs.get('bottomTab') : null;
    const fallbackTab = TAB_IDS.includes(savedTab) ? savedTab : 'events';
    const requested = TAB_IDS.includes(tab) ? tab : fallbackTab;
    const wasOpen = opened;
    if (!wasOpen) {
      opened = true;
      // 关闭后焦点回到触发元素：打开前记录当前焦点（或调用方显式传入的 trigger）
      returnFocus =
        trigger instanceof HTMLElement
          ? trigger
          : document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
      ensureSubscriptions();
      // 面板关闭期间事件/记录可能已累积：打开时同步最新数据
      renderEvents(true);
      renderRecords(true);
      root.hidden = false;
      root.classList.add('bp-open');
      resetSqueezed();
      // 偏好恢复：用户上次选择压挤且高度允许 → 直接以压挤打开（默认仍是覆盖）
      if (prefs && typeof prefs.get === 'function' && prefs.get('bottomSqueeze') === true) setSqueezed(true);
      document.addEventListener('keydown', onDocKeydown, true);
    }
    setTab(requested);
    if (!wasOpen) {
      const target = tabButtons.find((button) => button.dataset.tab === requested);
      if (target && typeof target.focus === 'function') target.focus();
    }
  }

  function close(options) {
    const silent = !!(options && options.silent);
    if (!opened) return;
    opened = false;
    root.classList.remove('bp-open');
    root.hidden = true;
    resetSqueezed();
    if (recordingTimer) {
      clearInterval(recordingTimer);
      recordingTimer = null;
    }
    document.removeEventListener('keydown', onDocKeydown, true);
    const target = returnFocus;
    returnFocus = null;
    if (target && target.isConnected && typeof target.focus === 'function') {
      try {
        target.focus();
      } catch (_) {
        /* 触发元素可能已被移除 */
      }
    }
    if (!silent && !disposed) emit('bottom-panel:close');
  }

  const isOpen = () => opened;

  /* ── 订阅（工厂内完成；接口缺失时延迟到 open 再试，防御 lead 实现期） ── */
  const onEventsChanged = () => {
    if (disposed || !opened) return;
    renderEvents(false);
  };
  const onRecordsChanged = () => {
    if (disposed || !opened) return;
    renderRecords(false);
  };
  let eventsSubscribed = false;
  let recordsSubscribed = false;
  function ensureSubscriptions() {
    if (!eventsSubscribed && session.events && typeof session.events.subscribe === 'function') {
      try {
        const off = session.events.subscribe(onEventsChanged);
        if (typeof off === 'function') {
          unsubs.push(off);
          eventsSubscribed = true;
        }
      } catch (_) {
        /* 事件接口异常不影响面板 */
      }
    }
    if (!recordsSubscribed && session.recordings && typeof session.recordings.subscribe === 'function') {
      try {
        const off = session.recordings.subscribe(onRecordsChanged);
        if (typeof off === 'function') {
          unsubs.push(off);
          recordsSubscribed = true;
        }
      } catch (_) {
        /* 记录接口异常不影响面板 */
      }
    }
  }

  /* ── 接线 ── */
  root.addEventListener('click', onRootClick);
  tablist.addEventListener('keydown', onTablistKeydown);

  /* ── 事件筛选：级别 chips + 文本搜索（筛选只影响渲染，不改变数据源） ── */
  const filterChips = () => Array.from(root.querySelectorAll('.bp-chip[data-severity]'));
  const selectSeverity = (severity, { focus = false } = {}) => {
    const chips = filterChips();
    if (!chips.length) return;
    const wanted = chips.find((chip) => chip.dataset.severity === severity) || chips[0];
    eventSeverity = wanted.dataset.severity;
    chips.forEach((chip) => {
      const selected = chip === wanted;
      chip.setAttribute('aria-pressed', String(selected));
      chip.tabIndex = selected ? 0 : -1;
    });
    if (focus) wanted.focus();
    if (opened) renderEvents(true);
  };
  const onFilterClick = (event) => {
    const chip = event.target.closest('[data-severity]');
    if (!chip || !root.contains(chip)) return;
    selectSeverity(chip.dataset.severity);
  };
  const onFilterKeydown = (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const chips = filterChips();
    const nextIndex = nextFilterIndex(chips.indexOf(document.activeElement), event.key, chips.length);
    if (nextIndex < 0) return;
    event.preventDefault();
    selectSeverity(chips[nextIndex].dataset.severity, { focus: true });
  };
  const onSearchInput = (event) => {
    if (!refs.eventSearch || event.target !== refs.eventSearch) return;
    eventQuery = event.target.value || '';
    if (opened) renderEvents(true);
  };
  root.addEventListener('click', onFilterClick);
  if (refs.eventFilter) refs.eventFilter.addEventListener('keydown', onFilterKeydown);
  if (refs.eventSearch) refs.eventSearch.addEventListener('input', onSearchInput);
  ensureSubscriptions();
  if (i18n && typeof i18n.onChange === 'function') {
    unsubs.push(
      i18n.onChange(() => {
        applyStaticText();
        if (opened) {
          renderEvents(true);
          renderRecords(true);
        }
        updateCount();
      }),
    );
  }

  applyStaticText();
  renderEvents(true);
  renderRecords(true);
  setTab('events');

  function dispose() {
    if (disposed) return;
    disposed = true;
    close({ silent: true });
    window.removeEventListener('resize', onWindowResize);
    document.removeEventListener('keydown', onDocKeydown, true);
    root.removeEventListener('click', onRootClick);
    root.removeEventListener('click', onFilterClick);
    if (refs.eventFilter) refs.eventFilter.removeEventListener('keydown', onFilterKeydown);
    if (refs.eventSearch) refs.eventSearch.removeEventListener('input', onSearchInput);
    tablist.removeEventListener('keydown', onTablistKeydown);
    unsubs.forEach((off) => {
      if (typeof off !== 'function') return;
      try {
        off();
      } catch (_) {
        /* ignore */
      }
    });
    unsubs.length = 0;
    recordRowRefs.clear();
    if (root.parentNode) root.parentNode.removeChild(root);
  }

  return { root, open, close, isOpen, dispose };
}
