/**
 * 底部「事件 / 记录」面板测试（CONTRACT §7.1–§7.3）。
 * 运行：node --test tests/bottom-panel.test.mjs（apps/frontend）
 *
 * 视图本体需要浏览器 DOM，本文件只测可导出的纯逻辑：
 *  - i18n 字典完整性（zh/en key 集合一致、占位符一致、非空）与源码引用 key 全覆盖；
 *  - 事件/记录行模型（时间格式化、类别/级别/状态映射、written=false 语义、缺失字段）；
 *  - 模板插值（params 约定：from/to/durationS 一位小数、generation 整数、其余原样）；
 *  - 新→旧渲染顺序，列表防御；
 *  - 与真实 mock-session 初始事件的契约对齐（事件 key 全覆盖、params 无残留占位符）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  I18N,
  EVENT_KEYS,
  EVENT_KIND_KEYS,
  EVENT_SEVERITY_KEYS,
  RECORD_STATUS_KEYS,
  formatMockSeconds,
  formatCount,
  formatParamValue,
  templatePlaceholders,
  splitTemplate,
  interpolateTemplate,
  sanitizeEventList,
  sanitizeRecordList,
  toNewestFirst,
  buildEventRow,
  buildRecordRow,
  filterEvents,
  nextFilterIndex,
  summarizeRecordings,
} from '../src/views/bottom-panel.js';

const SOURCE = readFileSync(new URL('../src/views/bottom-panel.js', import.meta.url), 'utf8');

/** lead 在 2026-12-13 确认的最终事件 key 清单（新增/改名必须同步本视图字典与产生点）。 */
const EXPECTED_EVENT_KEYS = [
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
];

/** 每个事件模板的示例 params（与 lead 约定一致）：占位符必须能被这些参数解析。 */
const SAMPLE_PARAMS = {
  evGapKnown: { from: 0.9, to: 1.0 },
  evDeviceIdentified: { generation: 3 },
  evModeChanged: { mode: 'MIT' },
  evCommandSent: { mode: 'VELOCITY' },
  evEnableRejected: { code: 'OUTPUT_LOCKED' },
  evStopRejected: { code: 'NO_TRANSPORT' },
  evDeviceActionRejected: { action: 'clearFault' },
  evRecordingStarted: { id: 'mock-rec-1' },
  evRecordingStopped: { id: 'mock-rec-1', durationS: 3.2 },
  evRecordingCancelled: { id: 'mock-rec-1' },
};

const bothLangs = (key) => [I18N.zh[key], I18N.en[key]];

test('i18n 字典：zh/en key 集合完全一致，且全部为非空字符串', () => {
  const zhKeys = Object.keys(I18N.zh).sort();
  const enKeys = Object.keys(I18N.en).sort();
  assert.deepEqual(zhKeys, enKeys, 'zh/en key 集合必须一致');
  assert.ok(zhKeys.length >= 60, `字典规模异常偏小：${zhKeys.length}`);
  for (const key of zhKeys) {
    for (const lang of ['zh', 'en']) {
      const text = I18N[lang][key];
      assert.equal(typeof text, 'string', `${lang}.${key} 必须是字符串`);
      assert.ok(text.trim().length > 0, `${lang}.${key} 不能为空`);
    }
  }
});

test('i18n 占位符：同一 key 的 zh/en 占位符集合一致（插值不会因语言缺参）', () => {
  for (const key of Object.keys(I18N.zh)) {
    const zh = templatePlaceholders(I18N.zh[key]).sort();
    const en = templatePlaceholders(I18N.en[key]).sort();
    assert.deepEqual(zh, en, `${key} 的 zh/en 占位符不一致`);
  }
});

test('18 个事件 key 与 lead 清单一致且字典全覆盖', () => {
  assert.deepEqual([...EVENT_KEYS].sort(), [...EXPECTED_EVENT_KEYS].sort());
  assert.equal(new Set(EVENT_KEYS).size, EVENT_KEYS.length, '事件 key 不得重复');
  for (const key of EVENT_KEYS) {
    const [zh, en] = bothLangs(key);
    assert.equal(typeof zh, 'string', `缺少 zh.${key}`);
    assert.equal(typeof en, 'string', `缺少 en.${key}`);
    assert.notEqual(zh, key, `zh.${key} 仍是裸 key（会显示未翻译文本）`);
    assert.notEqual(en, key, `en.${key} 仍是裸 key（会显示未翻译文本）`);
  }
});

test('框架/表头/状态/动作 key 全部存在（含 buildRecordRow 的派生 key）', () => {
  const required = [
    // 框架
    'bpTitle',
    'bpSource',
    'bpTablistAria',
    'bpTabEvents',
    'bpTabRecords',
    'bpClose',
    'bpCount',
    'bpUnknown',
    'bpMockNote',
    // 事件页
    'bpEventsHint',
    'bpEmptyEvents',
    'bpColTime',
    'bpColTimeTitle',
    'bpColKind',
    'bpColSeverity',
    'bpColEvent',
    'bpColGeneration',
    'bpSeekAria',
    // 类别 / 级别
    ...Object.values(EVENT_KIND_KEYS),
    ...Object.values(EVENT_SEVERITY_KEYS),
    // 记录页
    'bpRecordsHint',
    'bpEmptyRecords',
    'bpColName',
    'bpColStart',
    'bpColDuration',
    'bpColSamples',
    'bpColGaps',
    'bpColStatus',
    'bpColFile',
    ...Object.values(RECORD_STATUS_KEYS),
    'bpNotWritten',
    'bpFileNotProvided',
    'bpFileUnknown',
    'bpRecOngoing',
    'bpActionsOpen',
    'bpActionsExport',
    'bpActionsLocate',
    'bpActionsBlocked',
  ];
  for (const key of required) {
    const [zh, en] = bothLangs(key);
    assert.equal(typeof zh, 'string', `缺少 zh.${key}`);
    assert.equal(typeof en, 'string', `缺少 en.${key}`);
    assert.ok(zh.trim() && en.trim(), `${key} 文案不能为空`);
  }
});

test('源码中静态引用的 i18n key（tr/data-i/data-i-title/data-i-aria）全部在字典内', () => {
  const used = new Set();
  for (const match of SOURCE.matchAll(/\btr\('([A-Za-z0-9_]+)'/g)) used.add(match[1]);
  for (const match of SOURCE.matchAll(/data-i(?:-title|-aria)?="([A-Za-z0-9_]+)"/g)) used.add(match[1]);
  assert.ok(used.size > 20, `静态 key 扫描结果异常：${used.size}`);
  for (const key of used) {
    assert.equal(typeof I18N.zh[key], 'string', `源码引用了字典缺失的 zh.${key}`);
    assert.equal(typeof I18N.en[key], 'string', `源码引用了字典缺失的 en.${key}`);
  }
});

test('verify.mjs 集成约定标记存在（id / class bp / data-* 钩子）', () => {
  const markers = [
    "root.id = 'bottomPanel'",
    'bp-panel bp',
    'data-tab="events"',
    'data-tab="records"',
    'data-ref="close"',
    '[data-seek-time]',
    'dataset.seekTime',
    'dataset.eventSeq',
    'dataset.recordId',
    'role="tablist"',
    'aria-selected',
  ];
  for (const marker of markers) {
    assert.ok(SOURCE.includes(marker), `源码缺少集成约定标记：${marker}`);
  }
});

test('Mock 回放时间格式化：一位小数 + s；未知/无效显示 —（不显示 0 冒充事实）', () => {
  assert.equal(formatMockSeconds(12.34), '12.3 s');
  assert.equal(formatMockSeconds(0), '0.0 s');
  assert.equal(formatMockSeconds(60), '60.0 s');
  assert.equal(formatMockSeconds(null), '—');
  assert.equal(formatMockSeconds(undefined), '—');
  assert.equal(formatMockSeconds(Number.NaN), '—');
  assert.equal(formatMockSeconds(Number.POSITIVE_INFINITY), '—');
});

test('计数格式化：0 是真实计数如实显示，缺失显示 —', () => {
  assert.equal(formatCount(0), '0');
  assert.equal(formatCount(3200), '3,200');
  assert.equal(formatCount(1.9), '1');
  assert.equal(formatCount(null), '—');
  assert.equal(formatCount(Number.NaN), '—');
});

test('params 格式化：缺口秒/时长一位小数、世代整数、模式与码原样（不二次翻译）', () => {
  assert.equal(formatParamValue('from', 0.94), '0.94');
  assert.equal(formatParamValue('to', 1.0), '1.00');
  assert.equal(formatParamValue('durationS', 3.24), '3.2');
  assert.equal(formatParamValue('generation', 3), '3');
  assert.equal(formatParamValue('mode', 'MIT'), 'MIT');
  assert.equal(formatParamValue('code', 'OUTPUT_LOCKED'), 'OUTPUT_LOCKED');
  assert.equal(formatParamValue('action', 'clearFault'), 'clearFault');
  assert.equal(formatParamValue('id', 'mock-rec-1'), 'mock-rec-1');
  assert.equal(formatParamValue('from', null), '—');
  assert.equal(formatParamValue('to', Number.NaN), '—');
});

test('filterEvents：级别筛选 + 文本搜索（含翻译文案与协议代码）', () => {
  const list = [
    { seq: 1, kind: 'system', severity: 'info', key: 'evSessionReady', mockTimeS: 0, generation: 2 },
    { seq: 2, kind: 'data', severity: 'warn', key: 'evGapKnown', params: { from: 0.9, to: 0.95 }, mockTimeS: 0.9, generation: 2 },
    { seq: 3, kind: 'command', severity: 'error', key: 'evStopRejected', params: { code: 'NO_TRANSPORT' }, code: 'NO_TRANSPORT', mockTimeS: 1.2, generation: 2 },
  ];
  assert.equal(filterEvents(list, { severity: 'all' }).length, 3);
  assert.equal(filterEvents(list, { severity: 'warn' }).length, 1);
  assert.equal(filterEvents(list, { severity: 'error' })[0].key, 'evStopRejected');
  assert.equal(filterEvents(list, { query: 'stop' }, (record) => (record.key === 'evStopRejected' ? 'STOP 未生效' : '')).length, 1);
  assert.equal(filterEvents(list, { query: 'NO_TRANSPORT' }).length, 1);
  assert.equal(filterEvents(list, { query: '缺口' }, (record) => (record.key === 'evGapKnown' ? '已知数据缺口' : '')).length, 1);
  assert.equal(filterEvents(list, { severity: 'warn', query: 'stop' }).length, 0);
  assert.equal(filterEvents(list, { query: 'zzz' }).length, 0);
  assert.equal(filterEvents(null, {}).length, 0);
  assert.equal(filterEvents(list, { severity: 'bogus' }).length, 3, '未知级别按 all 处理');
});

test('nextFilterIndex：方向键循环 / Home / End / 非导航键', () => {
  assert.equal(nextFilterIndex(0, 'ArrowRight', 4), 1);
  assert.equal(nextFilterIndex(3, 'ArrowRight', 4), 0);
  assert.equal(nextFilterIndex(0, 'ArrowLeft', 4), 3);
  assert.equal(nextFilterIndex(2, 'Home', 4), 0);
  assert.equal(nextFilterIndex(1, 'End', 4), 3);
  assert.equal(nextFilterIndex(-1, 'ArrowRight', 4), 1, '非法当前下标按 0 处理后再移动');
  assert.equal(nextFilterIndex(0, 'Enter', 4), -1);
  assert.equal(nextFilterIndex(0, 'ArrowRight', 0), -1);
});

test('summarizeRecordings：条数/状态/累计时长/缺口（录制中不计入时长）', () => {
  const list = [
    { id: 'r1', status: 'completed', startedMockS: 1, endedMockS: 4, gapCount: 2 },
    { id: 'r2', status: 'recording', startedMockS: 5, endedMockS: null, gapCount: 2 },
    { id: 'r3', status: 'cancelled', startedMockS: 6, endedMockS: 6.5, gapCount: 2 },
    { id: 'r4', status: 'weird', startedMockS: 7, endedMockS: 8, gapCount: 1 },
  ];
  assert.deepEqual(summarizeRecordings(list), {
    total: 4,
    recording: 1,
    completed: 1,
    cancelled: 1,
    unknown: 1,
    durationS: 4.5,
    gaps: 7,
  });
  assert.deepEqual(summarizeRecordings(null), { total: 0, recording: 0, completed: 0, cancelled: 0, unknown: 0, durationS: 0, gaps: 0 });
  assert.equal(summarizeRecordings([{}]).total, 1, '空对象也计入条数，但状态归 unknown');
});

test('i18n：新增筛选/搜索词条 zh/en 齐全', () => {
  for (const key of ['bpFilterLabel', 'bpFilterAll', 'bpFilterInfo', 'bpFilterWarn', 'bpFilterError', 'bpSearchAria', 'bpSearchPlaceholder', 'bpEmptyEventsFiltered']) {
    assert.ok(I18N.zh[key], `zh 缺 ${key}`);
    assert.ok(I18N.en[key], `en 缺 ${key}`);
  }
});

test('模板拆分/插值：文本与参数分段、缺参数保留占位符（不静默吞掉）', () => {
  assert.deepEqual(templatePlaceholders('已知缺口 {from}–{to} s，时长 {durationS}'), [
    'from',
    'to',
    'durationS',
  ]);
  assert.deepEqual(templatePlaceholders('没有占位符'), []);
  assert.deepEqual(templatePlaceholders(null), []);

  const parts = splitTemplate('a {x} b {y}', { x: 1, y: 2 });
  assert.deepEqual(
    parts.map((part) => part.type),
    ['text', 'param', 'text', 'param'],
  );
  assert.equal(interpolateTemplate('a {x} b {y}', { x: 1, y: 2 }), 'a 1 b 2');
  assert.equal(interpolateTemplate('缺口 {from}–{to} s', { from: 0.94, to: 1 }), '缺口 0.94–1.00 s');

  const missing = splitTemplate('{from}–{to}', { from: 0.9 });
  const missingParams = missing.filter((part) => part.type === 'param');
  assert.equal(missingParams.length, 2);
  assert.equal(missingParams[0].missing, false);
  assert.equal(missingParams[1].missing, true);
  assert.equal(missingParams[1].text, '{to}');
  assert.equal(interpolateTemplate('{from}–{to}', { from: 0.9 }), '0.90–{to}');

  assert.deepEqual(splitTemplate('', {}), []);
  assert.deepEqual(splitTemplate('纯文本', {}), [{ type: 'text', text: '纯文本' }]);
});

test('18 个事件模板：示例参数可解析全部占位符，不残留 {name}', () => {
  for (const key of EVENT_KEYS) {
    const params = SAMPLE_PARAMS[key] || {};
    for (const lang of ['zh', 'en']) {
      const template = I18N[lang][key];
      // 模板里的每个占位符都必须有示例参数覆盖
      for (const placeholder of templatePlaceholders(template)) {
        assert.ok(
          Object.prototype.hasOwnProperty.call(params, placeholder),
          `${lang}.${key} 的占位符 {${placeholder}} 未在 SAMPLE_PARAMS 覆盖`,
        );
      }
      const text = interpolateTemplate(template, params);
      assert.ok(!/\{[a-zA-Z0-9_]+\}/.test(text), `${lang}.${key} 残留占位符：${text}`);
      assert.ok(text.trim().length > 0, `${lang}.${key} 解析后为空`);
      assert.notEqual(text, key);
    }
  }
});

test('事件行模型：时间/类别/级别/世代/跳转时间，未知值给文字兜底', () => {
  const record = {
    seq: 7,
    kind: 'device',
    severity: 'warn',
    key: 'evDeviceIdentified',
    params: { generation: 3 },
    mockTimeS: 12.34,
    wallIso: '2026-12-13T10:00:00.000Z',
    generation: 2,
    code: 'OK',
  };
  const row = buildEventRow(record);
  assert.ok(row);
  assert.equal(row.timeText, '12.3 s');
  assert.equal(row.seekTimeS, 12.34, '有 mockTimeS 的行可点击跳转');
  assert.equal(row.wallIso, '2026-12-13T10:00:00.000Z');
  assert.equal(row.kindKey, 'evKindDevice');
  assert.equal(row.severityKey, 'evSeverityWarn');
  assert.equal(row.severity, 'warn');
  assert.equal(row.generationText, '#2');
  assert.equal(row.code, 'OK');

  // 无 mockTimeS：不可跳转，时间显示 —（但保留 wallIso 供 title）
  const noTime = buildEventRow({ ...record, mockTimeS: null });
  assert.equal(noTime.seekTimeS, null);
  assert.equal(noTime.timeText, '—');
  assert.equal(noTime.wallIso, record.wallIso);

  // 未知类别/级别：不抛错、给明确文字兜底
  const unknown = buildEventRow({ key: 'evSessionReady', kind: 'mystery', severity: 'fatal' });
  assert.equal(unknown.kindKey, 'evKindSystem');
  assert.equal(unknown.severityKey, 'bpUnknown');
  assert.equal(unknown.severity, 'unknown');
  assert.equal(unknown.generationText, '—');

  assert.equal(buildEventRow(null), null);
  assert.equal(buildEventRow('nope'), null);
});

test('记录行模型：written=false → 未写盘（Mock）；动作禁用且有可见原因 key；时长/样本/缺口', () => {
  const completed = buildRecordRow({
    id: 'mock-rec-1',
    startedMockS: 2.4,
    endedMockS: 5.6,
    status: 'completed',
    samples: 3200,
    gapCount: 1,
    written: false,
  });
  assert.equal(completed.id, 'mock-rec-1');
  assert.equal(completed.startText, '2.4 s');
  assert.equal(completed.durationText, '3.2 s');
  assert.equal(completed.durationKey, 'bpUnknown');
  assert.equal(completed.samplesText, '3,200');
  assert.equal(completed.gapsText, '1');
  assert.equal(completed.statusKey, 'bpRecStatusCompleted');
  assert.equal(completed.fileKey, 'bpNotWritten');
  assert.equal(completed.actionsDisabled, true);
  assert.equal(completed.reasonKey, 'bpActionsBlocked');
  assert.equal(completed.startMockS, 2.4);
  assert.equal(completed.locateEnabled, true, '定位只依赖记录起点，Mock 下也应可用');
  assert.ok(I18N.zh[completed.fileKey].includes('未写盘'), '文件列必须如实写「未写盘」');

  // 录制中：结束时间未知 → 时长显示进行中（不显示 0 冒充）
  const recording = buildRecordRow({
    id: 'mock-rec-2',
    startedMockS: 1.0,
    endedMockS: null,
    status: 'recording',
    samples: 500,
    gapCount: 0,
    written: false,
  });
  assert.equal(recording.durationText, null);
  assert.equal(recording.durationKey, 'bpRecOngoing');
  assert.ok(I18N.zh[recording.durationKey].length > 0);
  assert.equal(recording.statusKey, 'bpRecStatusRecording');
  assert.equal(recording.gapsText, '0', '缺口 0 是真实计数，如实显示');
  assert.equal(recording.fileKey, 'bpNotWritten');

  // 取消：状态可区分
  const cancelled = buildRecordRow({ id: 'r3', status: 'cancelled', written: false });
  assert.equal(cancelled.statusKey, 'bpRecStatusCancelled');
  assert.equal(cancelled.startText, '—');
  assert.equal(cancelled.samplesText, '—');
  assert.equal(cancelled.gapsText, '—');

  // 未知状态/文件状态：给明确文字，不抛错
  const unknown = buildRecordRow({ id: 'r4', status: 'weird' });
  assert.equal(unknown.statusKey, 'bpUnknown');
  assert.equal(unknown.fileKey, 'bpFileUnknown');
  assert.equal(buildRecordRow(null), null);
});

test('事件新→旧渲染：toNewestFirst 反转且不修改入参；脏列表防御', () => {
  const list = [{ seq: 1 }, { seq: 2 }, { seq: 3 }];
  const newest = toNewestFirst(list);
  assert.deepEqual(newest.map((r) => r.seq), [3, 2, 1]);
  assert.deepEqual(list.map((r) => r.seq), [1, 2, 3], '不得修改会话返回的数组');
  assert.deepEqual(toNewestFirst(null), []);
  assert.deepEqual(toNewestFirst('nope'), []);

  assert.deepEqual(sanitizeEventList(null), []);
  assert.deepEqual(sanitizeEventList([{ key: 'evSessionReady' }, null, {}, { key: '' }, { key: 'evEnabled' }]).map((r) => r.key), [
    'evSessionReady',
    'evEnabled',
  ]);
  assert.equal(sanitizeRecordList([{ id: 'a' }, null, 'x']).length, 1);
  assert.deepEqual(sanitizeRecordList(undefined), []);
});

test('与 mock-session 初始事件契约对齐：key 全覆盖、params 无残留占位符、时间可跳转', async () => {
  const { createMockSession } = await import('../src/session/mock-session.js');
  const session = createMockSession();
  try {
    const events = session.events.list();
    assert.ok(events.length >= 1, '初始应有会话事件');
    const keys = events.map((event) => event.key);
    assert.ok(keys.includes('evSessionReady'), '初始应有 evSessionReady');
    assert.ok(keys.includes('evGapKnown'), '初始应有已知缺口事件');
    for (const event of events) {
      assert.ok(EVENT_KEYS.includes(event.key), `事件 ${event.key} 不在视图字典 key 全集内`);
      const row = buildEventRow(event);
      assert.ok(row, `事件 ${event.key} 应能构建行模型`);
      assert.equal(row.seekTimeS, event.mockTimeS, 'mockTimeS 必须原样成为跳转时间');
      const text = interpolateTemplate(I18N.zh[event.key], event.params || {});
      assert.ok(!/\{[a-zA-Z0-9_]+\}/.test(text), `事件 ${event.key} 参数未解析：${text}`);
    }
  } finally {
    session.dispose();
  }
});

test('记录接口存在时：list 返回 written=false，视图模型如实呈现「未写盘（Mock）」', async () => {
  const { createMockSession } = await import('../src/session/mock-session.js');
  const session = createMockSession();
  try {
    const recordings = session.recordings.list();
    assert.ok(Array.isArray(recordings));
    for (const record of recordings) {
      const row = buildRecordRow(record);
      assert.ok(row);
      assert.equal(row.fileKey, 'bpNotWritten', 'Mock 记录必须显示未写盘');
    }
  } finally {
    session.dispose();
  }
});
