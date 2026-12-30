/**
 * 工作台波形视图（FOUNDATION-01F Mock 切片 · A / scope）。
 *
 * 布局/标记/渲染与交互来源：已批准原型 docs/product/design-01c2/workbench-b-split.html
 * （波形区标记 414-468 行；数据合成与渲染/交互 JS 482-670、806-830 行），
 * CSS 复用 styles/app.css 已批准类（.mod.scope / .scopebar / .track / .axis / .databar / .cursor-chip）。
 *
 * 数据只来自 ctx.session.telemetry（tracks / channels / series / gaps / getPlayhead / isAtEnd）
 * 与 ctx.session.getState()；时间窗由本视图本地管理（初始 start=0.4 s、duration=2 s）。
 *
 * 语义红线（CONTRACT.md §0、design-system §5）：
 * - 缺口区间 [i0, i1) 必须断线：渲染先按缺口分段，逐段建 path，结构上禁止跨缺口连线；
 * - 显示抽稀 stride <= 10 且按桶保留极值，已知尖峰（fv[1500] = 9.6）不会被吞掉；
 * - 暂停只停“窗口跟随”，不停止采集：坐标/统计/已接收填充照常更新；
 * - 实时未暂停时窗口末缘跟随 getPlayhead()；到缓冲区末尾如实显示 Mock 回放结束。
 *
 * 键盘可达（第二轮 P1，experience.md「组件必须独立可体验状态」/「键盘导航、焦点可见」）：
 * - 每条轨道的 .tracksvg 是 tabindex=0 的 role="group"：←/→ 平移时间窗（Shift 50%），
 *   +/= 以窗中心放大、-/_ 缩小，0/Home 复位本轨 Y，Shift+0/End 复位整视图，Esc 取消焦点；
 * - 监听器只挂在该容器上（焦点在其中才生效），只对已处理键 preventDefault，
 *   带 Ctrl/Alt/Meta 的组合键保留给浏览器/系统，不劫持页面快捷键；
 * - 键盘与鼠标共用同一份 windowState/trackStates，不移动 DOM 焦点，不重建 DOM。
 *
 * bus 'scope:seek'（CONTRACT §7.2）：底部事件面板点击事件行时暂停跟随、窗口居中到该时刻并重绘；
 * 与键盘/鼠标共用同一窗口状态，dispose 时解除订阅。
 *
 * 零依赖：只用标准浏览器 API；纯数学在 ./scope-math.js（可被 node --test 直接测试）。
 */
import {
  axisTickStep,
  axisTicks,
  centerWindowAt,
  clampNumber,
  clampWindow,
  decimateIndices,
  keyboardZoomWindow,
  moveCursor,
  niceTickLabel,
  niceTicks,
  normalizeWindow,
  panWindow,
  sampleRange,
  selectStride,
  splitByGaps,
  timeToX,
  valueToY,
  visibleExtent,
  xToTime,
  yToValue,
  zoomRangeAt,
  zoomWindowAt,
} from './scope-math.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** 绘图区内边距（与原型一致）。 */
const PAD = Object.freeze({ l: 44, r: 8, t: 6, b: 6 });

/** 初始视窗（与原型一致）：start=0.4 s、duration=2 s。 */
const INITIAL_WINDOW = Object.freeze({ start: 0.4, duration: 2 });

/** 初始同步光标（与原型一致）：T1=1.200 s、T2=1.400 s。 */
const INITIAL_CURSORS = Object.freeze({ t1: 1.2, t2: 1.4 });

/** 视窗预设按钮（秒）。 */
const DURATION_PRESETS = Object.freeze([2, 5, 20, 60]);

/** 光标命中半径（屏幕像素）。 */
const CURSOR_HIT_PX = 16;

/** 滚轮缩放因子（与原型一致）。 */
const WHEEL_ZOOM_IN = 0.8;
const WHEEL_ZOOM_OUT = 1.25;
const Y_ZOOM_IN = 0.85;
const Y_ZOOM_OUT = 1 / 0.85;

/** 键盘平移量（窗宽比例）：默认 10%，Shift 50%；键盘缩放因子与滚轮一致（×0.8 / ×1.25）。 */
const KEY_PAN_STEP = 0.1;
const KEY_PAN_STEP_LARGE = 0.5;
const KEY_ZOOM_IN = 0.8;
const KEY_CURSOR_STEP = 0.01;
const KEY_CURSOR_STEP_LARGE = 0.1;
const KEY_ZOOM_OUT = 1.25;

/** 本视图注入的 i18n key（只含本视图文案；labelKey 映射到 scope.* 命名空间，避免污染全局词条）。 */
const I18N = {
  zh: {
    'scope.ariaLabel': '波形模块',
    'scope.live': '实时',
    'scope.paused': '已暂停',
    'scope.mockEnd': 'Mock 回放结束',
    'scope.pauseTitle': '暂停显示（不停止采集）',
    'scope.resumeTitle': '恢复实时跟随（采集未停止）',
    'scope.endTitle': 'Mock 回放已到缓冲区末尾；实时跟随已停止，暂停不影响采集',
    'scope.record': '记录',
    'scope.stopRec': '停止记录',
    'scope.recStartTitle': 'Mock：仅演示状态，不写盘',
    'scope.recStopTitle': 'Mock：仅演示状态，不写盘 · 点击停止记录',
    'scope.staleDisconnected': '已断开 · 数据不再刷新（不得当作实时）',
    'scope.durGroup': '视窗预设',
    'scope.resetView': '复位视图',
    'scope.resetTitle': '复位时间窗与各轨 Y 轴',
    'scope.params': '参数',
    'scope.paramsTitle': '参数面板（固定分屏 / 收起）',
    'scope.autoRange': '自动范围',
    'scope.autoRangeTitle': '按当前视窗数据自动调整各轨 Y 轴',
    'scope.fullscreen': '全屏',
    'scope.fullscreenTitle': '全屏显示波形',
    'scope.fullscreenUnsupported': '全屏不可用（当前浏览器不支持）',
    'scope.track.pos': '位置',
    'scope.track.vel': '速度',
    'scope.track.iq': 'Iq',
    'scope.legend.target': '目标',
    'scope.legend.feedback': '反馈',
    'scope.legend.measured': '实测',
    'scope.legendToggle': '点击显示/隐藏',
    'scope.channelHidden': '已隐藏：点击图例恢复显示',
    'scope.aria.pos': '位置轨道：实测位置，单位 rad',
    'scope.aria.vel': '速度轨道：目标与反馈，单位 rad/s，含数据缺口断线与尖峰',
    'scope.aria.iq': 'Iq 电流轨道：目标与实测，单位 A',
    'scope.kbAria.pos': '位置轨道（可键盘操作）：←/→ 平移时间窗 10%（Shift 50%），+/= 以窗中心放大，-/_ 缩小，0 或 Home 复位本轨 Y 轴，Shift+0 或 End 复位整个视图，Esc 取消焦点',
    'scope.kbAria.vel': '速度轨道（可键盘操作）：←/→ 平移时间窗 10%（Shift 50%），+/= 以窗中心放大，-/_ 缩小，0 或 Home 复位本轨 Y 轴，Shift+0 或 End 复位整个视图，Esc 取消焦点',
    'scope.kbAria.iq': 'Iq 轨道（可键盘操作）：←/→ 平移时间窗 10%（Shift 50%），+/= 以窗中心放大，-/_ 缩小，0 或 Home 复位本轨 Y 轴，Shift+0 或 End 复位整个视图，Esc 取消焦点',
    'scope.kbTitle': '键盘：←/→ 平移（Shift 50%）· +/− 缩放（窗中心）· 0 复位本轨 · Shift+0 复位视图 · [ ] 移动 T1 · ; \' 移动 T2（Shift 大步）· F 暂停/恢复跟随 · Esc 取消焦点',
    'scope.databarAria': '数据条：会话范围、缺口位置与缓冲统计',
    'scope.buffer': '缓冲',
    'scope.seq': '序列',
    'scope.lost': '丢包',
    'scope.perCh': '/ch',
    'scope.gapLabel': '数据缺口',
    'scope.gapTip': '数据缺口（无样本，折线在此断开）',
    'scope.gapTipRange': '数据缺口 {from}–{to} s · 缺 {lost} 个样本（折线在此断开，可点跳转）',
    'scope.gapAriaRange': '数据缺口 {from} 到 {to} 秒，缺 {lost} 个样本；点击跳到该时刻',
    'scope.t1': 'T1',
    'scope.t2': 'T2',
    'scope.dt': 'Δt',
    'scope.dw': 'Δω',
    'scope.diq': 'ΔIq',
    'scope.sec': 's',
    'scope.ms': 'ms',
  },
  en: {
    'scope.ariaLabel': 'Waveform module',
    'scope.live': 'Live',
    'scope.paused': 'Paused',
    'scope.mockEnd': 'Mock playback ended',
    'scope.pauseTitle': 'Pause display (acquisition keeps running)',
    'scope.resumeTitle': 'Resume live follow (acquisition never stopped)',
    'scope.endTitle': 'Mock playback reached the end of the buffer; live follow stopped, pausing does not stop acquisition',
    'scope.record': 'Record',
    'scope.stopRec': 'Stop recording',
    'scope.recStartTitle': 'Mock: demo state only, nothing written to disk',
    'scope.recStopTitle': 'Mock: demo state only, nothing written to disk · click to stop recording',
    'scope.staleDisconnected': 'Disconnected · data not refreshing (not live)',
    'scope.durGroup': 'Window preset',
    'scope.resetView': 'Reset view',
    'scope.resetTitle': 'Reset time window and all track Y axes',
    'scope.params': 'Parameters',
    'scope.paramsTitle': 'Parameter panel (docked / collapsed)',
    'scope.autoRange': 'Auto range',
    'scope.autoRangeTitle': 'Fit each track Y axis to the visible window data',
    'scope.fullscreen': 'Fullscreen',
    'scope.fullscreenTitle': 'Show scope fullscreen',
    'scope.fullscreenUnsupported': 'Fullscreen unavailable in this browser',
    'scope.track.pos': 'Position',
    'scope.track.vel': 'Velocity',
    'scope.track.iq': 'Iq',
    'scope.legend.target': 'Target',
    'scope.legend.feedback': 'Feedback',
    'scope.legend.measured': 'Measured',
    'scope.legendToggle': 'Click to show/hide',
    'scope.channelHidden': 'Hidden: click the legend to show it again',
    'scope.aria.pos': 'Position track: measured position in rad',
    'scope.aria.vel': 'Velocity track: target and feedback in rad/s, with data gaps and spike',
    'scope.aria.iq': 'Iq current track: target and measured in A',
    'scope.kbAria.pos': 'Position track (keyboard operable): Left/Right pan the time window by 10% (Shift 50%), +/= zoom in around the window centre, -/_ zoom out, 0 or Home reset this track Y axis, Shift+0 or End reset the whole view, Esc leave the track',
    'scope.kbAria.vel': 'Velocity track (keyboard operable): Left/Right pan the time window by 10% (Shift 50%), +/= zoom in around the window centre, -/_ zoom out, 0 or Home reset this track Y axis, Shift+0 or End reset the whole view, Esc leave the track',
    'scope.kbAria.iq': 'Iq track (keyboard operable): Left/Right pan the time window by 10% (Shift 50%), +/= zoom in around the window centre, -/_ zoom out, 0 or Home reset this track Y axis, Shift+0 or End reset the whole view, Esc leave the track',
    'scope.kbTitle': 'Keys: Left/Right pan (Shift 50%) · +/− zoom around centre · 0 reset this track · Shift+0 reset view · [ ] move T1 · ; \' move T2 (Shift larger) · F pause/resume follow · Esc leave',
    'scope.databarAria': 'Data bar: session range, gap positions and buffer statistics',
    'scope.buffer': 'Buffer',
    'scope.seq': 'Seq',
    'scope.lost': 'Lost',
    'scope.perCh': '/ch',
    'scope.gapLabel': 'Data gap',
    'scope.gapTip': 'Data gap (no samples, line broken here)',
    'scope.gapTipRange': 'Data gap {from}–{to} s · {lost} samples missing (line broken here; click to jump)',
    'scope.gapAriaRange': 'Data gap from {from} to {to} seconds, {lost} samples missing; click to jump',
    'scope.t1': 'T1',
    'scope.t2': 'T2',
    'scope.dt': 'Δt',
    'scope.dw': 'Δω',
    'scope.diq': 'ΔIq',
    'scope.sec': 's',
    'scope.ms': 'ms',
  },
};

/** trackId → 标题 i18n key（未知 track 用 `scope.track.<id>` 回退）。 */
const TRACK_LABEL_KEYS = {
  pos: 'scope.track.pos',
  vel: 'scope.track.vel',
  iq: 'scope.track.iq',
};

/** trackId → 轨道 svg aria-label i18n key。 */
const TRACK_ARIA_KEYS = {
  pos: 'scope.aria.pos',
  vel: 'scope.aria.vel',
  iq: 'scope.aria.iq',
};

/** trackId → 可聚焦绘图容器（键盘入口）aria-label i18n key（含键位说明）。 */
const TRACK_KB_ARIA_KEYS = {
  pos: 'scope.kbAria.pos',
  vel: 'scope.kbAria.vel',
  iq: 'scope.kbAria.iq',
};

/** telemetry channel.labelKey → 图例/读数 i18n key。 */
const LEGEND_KEYS = {
  target: 'scope.legend.target',
  feedback: 'scope.legend.feedback',
  measured: 'scope.legend.measured',
};

function trackLabelKey(trackId) {
  return TRACK_LABEL_KEYS[trackId] || `scope.track.${trackId}`;
}

function trackAriaKey(trackId) {
  return TRACK_ARIA_KEYS[trackId] || `scope.aria.${trackId}`;
}

function trackKbAriaKey(trackId) {
  return TRACK_KB_ARIA_KEYS[trackId] || `scope.kbAria.${trackId}`;
}

function legendKey(labelKey) {
  return LEGEND_KEYS[labelKey] || `scope.legend.${labelKey}`;
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPositiveNumber(value) {
  return isFiniteNumber(value) && value > 0;
}

/** 带 Ctrl/Alt/Meta 的组合键保留给浏览器/系统（如 Ctrl+/- 页面缩放、Alt+← 后退）；不劫持。 */
function hasSystemModifier(event) {
  return Boolean(event && (event.ctrlKey || event.metaKey || event.altKey));
}

/** 0 键：Shift+0 在 US 布局上 key 为 ')'，因此同时看物理 code。 */
function isZeroKey(event) {
  return event.key === '0'
    || event.key === ')'
    || event.code === 'Digit0'
    || event.code === 'Numpad0';
}

/** +/= 键：主键盘未按 Shift 的 '=' 与 Shift 的 '+'，以及小键盘 Add。 */
function isPlusKey(event) {
  return event.key === '+' || event.key === '=' || event.code === 'NumpadAdd';
}

/** -/_ 键：主键盘 '-' 与 Shift 的 '_'，以及小键盘 Subtract。 */
function isMinusKey(event) {
  return event.key === '-' || event.key === '_' || event.code === 'NumpadSubtract';
}

/** scope:seek 载荷解析：只接受有限数值（或纯数字字符串），非法载荷不跳转、不抛错。 */
function readSeekTime(payload) {
  const raw = payload && typeof payload === 'object' ? payload.timeS : payload;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : Number.NaN;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const value = Number(raw);
    return Number.isFinite(value) ? value : Number.NaN;
  }
  return Number.NaN;
}

/** 创建普通元素：class / 文案 / data-i 系列 / 属性 / 内联样式 / 子节点。 */
function el(tag, options = {}, children = []) {
  const node = document.createElement(tag);
  if (options.cls) node.className = options.cls;
  if (options.text !== undefined) node.textContent = String(options.text);
  if (options.i18n) node.dataset.i = options.i18n;
  if (options.titleKey) node.dataset.iTitle = options.titleKey;
  if (options.ariaKey) node.dataset.iAria = options.ariaKey;
  if (options.attrs) {
    for (const [name, value] of Object.entries(options.attrs)) {
      if (value !== undefined && value !== null) node.setAttribute(name, String(value));
    }
  }
  if (options.style) {
    for (const [name, value] of Object.entries(options.style)) node.style.setProperty(name, value);
  }
  for (const child of children) {
    if (child) node.appendChild(child);
  }
  return node;
}

/** 创建 SVG 元素（不参与 HTML 解析）。 */
function svgNode(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null) node.setAttribute(name, String(value));
  }
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function appendSvgGroup(svg) {
  const group = svgNode('g');
  svg.appendChild(group);
  return group;
}

/** 轴刻度标签小数位（随步长）。 */
function tickDecimals(step) {
  if (step >= 1) return 0;
  if (step >= 0.1) return 1;
  if (step >= 0.01) return 2;
  return 3;
}

/** Y 轴刻度标签：按跨度保留有效位，去掉无意义尾零。 */
function rangeLabel(value, span) {
  const digits = span >= 10 ? 1 : span >= 1 ? 2 : span >= 0.1 ? 3 : 4;
  return String(Number(value.toFixed(digits)));
}

function durationLabel(seconds) {
  return Number.isInteger(seconds) ? String(seconds) : seconds.toFixed(1);
}

/**
 * 本视图窄宽兜底样式（注入到视图 root 内的 <style>，只在带 data-scope-view 的 .scope 内生效）。
 *
 * 背景：B 固定分屏在 1280×800 时波形列只有约 420px；若沿用 1440 的单行工具栏与固定轨头，
 * 会出现设计系统 §5 明确禁止的横向裁切（参数钮半露、自动范围/全屏被推出）和 CJK 字符级竖排。
 * 处理：用容器查询（.scope 自身即 container，不依赖窗口宽度）在窄宽换行/隐藏低优先级读数；
 * 颜色不新增，全部走既有 token（var(--...)），浅/深主题自动一致；不改 styles/app.css。
 */
const SCOPE_CSS = `
.scope[data-scope-view="v1"]{container-type:inline-size}
/* 每条轨道绘图容器可聚焦（键盘平移/缩放入口）：内描边焦点环，避免被相邻轨道边界裁切；
   全局 :focus-visible 仍然保留，此处只让轨道这个大面积容器上的焦点环更清晰可见。 */
.scope[data-scope-view="v1"] .tracksvg:focus-visible{outline:2px solid var(--focus);outline-offset:-2px}
.scope[data-scope-view="v1"] .track-head{min-width:0}
.scope[data-scope-view="v1"] .track-head .name,
.scope[data-scope-view="v1"] .track-head .unit,
.scope[data-scope-view="v1"] .track-head .lgd,
.scope[data-scope-view="v1"] .track-head .track-cur,
.scope[data-scope-view="v1"] .track-head .track-cur > *{white-space:nowrap}
.scope[data-scope-view="v1"] .track-head .name,
.scope[data-scope-view="v1"] .track-head .unit,
.scope[data-scope-view="v1"] .track-head .lgd{flex:none}
/* 断开/过期：数据本身可见地失效（横幅 + 曲线降饱和），避免把冻结数据当实时 */
.scope[data-scope-view="v1"] .scope-stale{position:absolute;top:8px;left:50%;transform:translateX(-50%);z-index:6;
  display:none;align-items:center;gap:6px;padding:2px 9px;border:1px solid var(--warn);border-radius:4px;
  background:var(--surface);color:var(--warn);font-size:11px;font-weight:600;white-space:nowrap}
.scope[data-scope-view="v1"].is-stale .scope-stale{display:inline-flex}
.scope[data-scope-view="v1"].is-stale .tracksvg{opacity:.4}
@container (max-width:520px){
  .scope[data-scope-view="v1"] .scopebar{flex-wrap:wrap;row-gap:4px;overflow:visible}
  .scope[data-scope-view="v1"] .scopebar .spacer{display:none}
  .scope[data-scope-view="v1"] .track-head{gap:6px;padding:0 8px}
  .scope[data-scope-view="v1"] .track-head .track-cur{display:none}
}
@container (max-width:520px){
  /* 窄宽只保留 T1/T2/Δt，Δω/ΔIq 仍可从轨头读数与波形读到 */
  .scope[data-scope-view="v1"] .cursor-chip .cc-dw,
  .scope[data-scope-view="v1"] .cursor-chip .cc-diq{display:none}
}`;

/** 缺口区间规范化：只保留 [i0, i1) 形式的有效区间，升序。 */
function normalizeGaps(rawGaps) {
  if (!Array.isArray(rawGaps)) return [];
  return rawGaps
    .filter((gap) => Array.isArray(gap) && gap.length >= 2)
    .map(([start, end]) => [Number(start), Number(end)])
    .filter(([start, end]) => isFiniteNumber(start) && isFiniteNumber(end) && end > start)
    .sort((a, b) => a[0] - b[0]);
}

/**
 * 工作台波形视图工厂。
 * @param {{session:object, i18n:object, theme?:object, bus:object, format:object, icons:object}} ctx
 * @returns {{root:HTMLElement, dispose:()=>void}}
 */
export function createScopeView(ctx) {
  const services = ctx || {};
  const session = services.session;
  const i18n = services.i18n;
  const bus = services.bus;
  const format = services.format || {};
  const telemetry = (session && session.telemetry) || {};

  const tracks = Array.isArray(telemetry.tracks) ? telemetry.tracks.slice() : [];
  const channels = Array.isArray(telemetry.channels) ? telemetry.channels.slice() : [];
  const series = telemetry.series && typeof telemetry.series === 'object' ? telemetry.series : {};
  const gaps = normalizeGaps(telemetry.gaps);
  const sampleRateHz = isPositiveNumber(telemetry.sampleRateHz) ? telemetry.sampleRateHz : 1000;
  const sessionDurationS = isPositiveNumber(telemetry.durationS) ? telemetry.durationS : 60;
  const totalSamples = Math.max(1, Math.round(sessionDurationS * sampleRateHz));

  if (i18n && typeof i18n.extend === 'function') i18n.extend(I18N);

  // ── 文案/格式化（全部可见文案经 t()；数据单位来自 telemetry 的 unit 字段） ──
  function t(key, fallback) {
    if (!key) return fallback !== undefined ? fallback : '';
    let value;
    if (i18n && typeof i18n.t === 'function') value = i18n.t(key);
    if (typeof value === 'string' && value !== key) return value;
    const lang = i18n && i18n.lang === 'en' ? 'en' : 'zh';
    const dict = I18N[lang] || I18N.zh;
    if (typeof dict[key] === 'string') return dict[key];
    if (typeof I18N.zh[key] === 'string') return I18N.zh[key];
    return fallback !== undefined ? fallback : key;
  }

  /** 带占位符的文案：优先 i18n.tf，其次按本视图字典做 {name} 替换。 */
  function tf(key, vars) {
    if (i18n && typeof i18n.tf === 'function') {
      try {
        return i18n.tf(key, vars);
      } catch (_) {
        /* fall through */
      }
    }
    const template = t(key);
    return String(template).replace(/\{(\w+)\}/g, (match, name) =>
      vars && Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
    );
  }

  function numOrDash(value, digits = 2) {
    if (typeof format.numOrDash === 'function') return format.numOrDash(value, digits);
    return isFiniteNumber(value) ? value.toFixed(digits) : '—';
  }

  function intText(value) {
    if (typeof format.int === 'function') return format.int(value);
    return isFiniteNumber(value) ? String(Math.trunc(value)) : '—';
  }

  function secondsWithUnit(value, digits = 3) {
    if (typeof format.time === 'function') return format.time(value, digits);
    return isFiniteNumber(value) ? `${value.toFixed(digits)} s` : '—';
  }

  function secondsValue(value) {
    return isFiniteNumber(value) ? value.toFixed(3) : '—';
  }

  function iconMarkup(name, size = 13) {
    return services.icons && typeof services.icons.svg === 'function'
      ? services.icons.svg(name, size)
      : '';
  }

  // ── 本地状态（窗口由视图本地管理；暂停只停跟随） ──
  let windowState = normalizeWindow(INITIAL_WINDOW, sessionDurationS);
  const cursors = { t1: INITIAL_CURSORS.t1, t2: INITIAL_CURSORS.t2 };
  let playheadS = readPlayhead();
  let atEnd = readAtEnd();
  let paused = false;
  let recording = false;
  let disconnected = false;
  let paramsMode = 'fixed';
  const hiddenChannels = new Set();
  const trackStates = new Map();
  const channelById = new Map();
  const disposers = [];
  const dragListeners = [];
  let rafHandle = 0;
  let resizeObserver = null;
  let disposed = false;
  let drag = null;

  for (const channel of channels) {
    if (channel && typeof channel.id === 'string') channelById.set(channel.id, channel);
  }

  const lostSampleTotal = gaps.reduce((sum, [start, end]) => (
    sum + Math.max(0, Math.min(end, totalSamples) - Math.max(start, 0))
  ), 0);

  // ── 生命周期辅助 ──
  function addDisposer(off) {
    if (typeof off === 'function') disposers.push(off);
  }

  function listen(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    disposers.push(() => target.removeEventListener(type, handler, options));
  }

  function addWindowListener(type, handler) {
    window.addEventListener(type, handler);
    dragListeners.push(() => window.removeEventListener(type, handler));
  }

  function stopWindowDragListeners() {
    while (dragListeners.length > 0) {
      const off = dragListeners.pop();
      if (typeof off === 'function') off();
    }
  }

  function scheduleRender() {
    if (disposed || rafHandle) return;
    rafHandle = requestAnimationFrame(() => {
      rafHandle = 0;
      renderAll();
    });
  }

  function cancelScheduledRender() {
    if (!rafHandle) return;
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafHandle);
    rafHandle = 0;
  }

  function readPlayhead() {
    try {
      if (telemetry && typeof telemetry.getPlayhead === 'function') {
        const value = telemetry.getPlayhead();
        if (isFiniteNumber(value)) return Math.min(sessionDurationS, Math.max(0, value));
      }
    } catch {
      /* telemetry 尚未就绪：保持保守值 */
    }
    return 0;
  }

  function readAtEnd() {
    try {
      if (telemetry && typeof telemetry.isAtEnd === 'function') return Boolean(telemetry.isAtEnd());
    } catch {
      /* 同上 */
    }
    return false;
  }

  function readState() {
    try {
      return session && typeof session.getState === 'function' ? session.getState() : null;
    } catch {
      return null;
    }
  }

  // ── DOM：scopebar（实时 / 记录 / 视窗预设 / 复位视图 / 参数 / 自动范围 / 全屏） ──
  const root = document.createElement('section');
  root.className = 'mod scope';
  root.dataset.scopeView = 'v1'; // SCOPE_CSS 的作用域锚点（容器查询容器）
  root.dataset.iAria = 'scope.ariaLabel';

  const liveTxt = el('span', { i18n: 'scope.live' });
  const liveBtn = el('button', { cls: 'tbtn', attrs: { type: 'button' } }, [
    el('span', { cls: 'live-dot', attrs: { 'aria-hidden': 'true' } }),
    liveTxt,
  ]);

  const recTxt = el('span', { i18n: 'scope.record' });
  const recBtn = el('button', { cls: 'tbtn recbtn', attrs: { type: 'button' } });
  recBtn.innerHTML = iconMarkup('rec');
  recBtn.appendChild(recTxt);

  const durSeg = el('div', { cls: 'seg', attrs: { role: 'group' }, ariaKey: 'scope.durGroup' });
  const durationButtons = DURATION_PRESETS.map((duration) => {
    const button = el('button', {
      attrs: {
        type: 'button',
        'aria-pressed': duration === INITIAL_WINDOW.duration ? 'true' : 'false',
      },
    });
    button.dataset.dur = String(duration);
    button.textContent = `${duration} ${t('scope.sec')}`;
    durSeg.appendChild(button);
    return button;
  });

  const resetBtn = el('button', { cls: 'tbtn', attrs: { type: 'button' }, titleKey: 'scope.resetTitle' });
  resetBtn.innerHTML = iconMarkup('reset');
  resetBtn.appendChild(el('span', { i18n: 'scope.resetView' }));

  const paramBtn = el('button', {
    cls: 'tbtn',
    attrs: { type: 'button', 'aria-pressed': 'true' },
    titleKey: 'scope.paramsTitle',
  });
  paramBtn.appendChild(el('span', { i18n: 'scope.params' }));

  const autoBtn = el('button', {
    cls: 'tbtn',
    attrs: { type: 'button' },
    titleKey: 'scope.autoRangeTitle',
    ariaKey: 'scope.autoRange',
  });
  autoBtn.innerHTML = iconMarkup('scale');

  const fullscreenBtn = el('button', {
    cls: 'tbtn',
    attrs: { type: 'button' },
    titleKey: 'scope.fullscreenTitle',
    ariaKey: 'scope.fullscreen',
  });
  fullscreenBtn.innerHTML = iconMarkup('expand');

  const scopebar = el('div', { cls: 'scopebar' }, [
    liveBtn,
    recBtn,
    el('span', { cls: 'vsep', attrs: { 'aria-hidden': 'true' } }),
    durSeg,
    resetBtn,
    el('span', { cls: 'spacer', attrs: { 'aria-hidden': 'true' } }),
    paramBtn,
    autoBtn,
    fullscreenBtn,
  ]);

  // ── DOM：三轨（数据来自 telemetry.tracks / channels） ──
  const tracksEl = el('div', { cls: 'tracks' });
  const axisEl = el('div', { cls: 'axis', attrs: { 'aria-hidden': 'true' } });
  tracksEl.appendChild(axisEl);

  function buildTrack(track) {
    const trackEl = el('div', { cls: 'track' });
    trackEl.dataset.track = track.id;

    const head = el('div', { cls: 'track-head' });
    head.appendChild(el('span', { cls: 'name', i18n: trackLabelKey(track.id) }));
    head.appendChild(el('span', { cls: 'unit mono', text: track.unit || '' }));

    const trackChannels = channels.filter((channel) => channel && channel.trackId === track.id);
    const currentWrap = el('span', { cls: 'track-cur' });

    const baseRange = {
      lo: isFiniteNumber(track.y0) ? track.y0 : -1,
      hi: isFiniteNumber(track.y1) ? track.y1 : 1,
    };
    if (!(baseRange.hi > baseRange.lo)) {
      baseRange.lo = -1;
      baseRange.hi = 1;
    }

    const state = {
      id: track.id,
      el: trackEl,
      svg: null,
      gridGroup: null,
      gapGroup: null,
      seriesGroup: null,
      cursorGroup: null,
      cursors: [],
      baseRange,
      baseSpan: baseRange.hi - baseRange.lo,
      range: { ...baseRange },
      channels: [],
    };

    trackChannels.forEach((channel, index) => {
      const legend = el('button', {
        cls: 'lgd',
        attrs: { type: 'button', 'aria-pressed': 'true' },
        titleKey: 'scope.legendToggle',
      });
      const swatch = el('span', { cls: 'sw', attrs: { 'aria-hidden': 'true' } });
      swatch.style.setProperty('background', `var(${channel.colorToken})`);
      legend.appendChild(swatch);
      legend.appendChild(el('span', { i18n: legendKey(channel.labelKey) }));
      listen(legend, 'click', () => toggleChannel(channel.id));
      head.appendChild(legend);

      if (index > 0) currentWrap.appendChild(el('span', { text: ' · ' }));
      currentWrap.appendChild(el('span', { i18n: legendKey(channel.labelKey) }));
      currentWrap.appendChild(el('span', { text: ' ' }));
      const currentValue = el('b');
      currentValue.textContent = '—';
      currentWrap.appendChild(currentValue);

      state.channels.push({ channel, legendEl: legend, currentEl: currentValue, pathEl: null });
    });

    if (track.unit) {
      currentWrap.appendChild(el('span', { text: ' ' }));
      currentWrap.appendChild(el('span', { cls: 'unit mono', text: track.unit }));
    }
    head.appendChild(currentWrap);
    trackEl.appendChild(head);

    const svgWrap = el('div', {
      cls: 'tracksvg',
      attrs: {
        tabindex: '0',
        role: 'group',
        // 供辅助技术宣告快捷键（实际处理仍在 keydown；组合键/未处理键不劫持）
        'aria-keyshortcuts': 'ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight + = - _ 0 Home Shift+0 End F',
      },
      ariaKey: trackKbAriaKey(track.id),
      titleKey: 'scope.kbTitle',
    });
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('role', 'img');
    svg.dataset.iAria = trackAriaKey(track.id);
    svgWrap.appendChild(svg);
    trackEl.appendChild(svgWrap);
    state.svg = svg;

    state.gridGroup = appendSvgGroup(svg);
    state.gapGroup = appendSvgGroup(svg);
    state.cursorGroup = appendSvgGroup(svg);
    state.seriesGroup = appendSvgGroup(svg);

    for (const name of ['t1', 't2']) {
      const color = name === 't1' ? 'var(--t1)' : 'var(--t2)';
      const line = svgNode('line', { stroke: color, 'stroke-dasharray': '3 3', opacity: 0.8 });
      const dot = svgNode('circle', { r: 3, fill: color });
      state.cursorGroup.appendChild(line);
      state.cursorGroup.appendChild(dot);
      state.cursors.push({ name, line, dot });
    }

    for (const channelState of state.channels) {
      const pathEl = svgNode('path', {
        'data-channel': channelState.channel.id,
        fill: 'none',
        stroke: `var(${channelState.channel.colorToken})`,
        'stroke-width': 1.5,
        'stroke-linejoin': 'round',
        'stroke-linecap': 'round',
      });
      state.seriesGroup.appendChild(pathEl);
      channelState.pathEl = pathEl;
    }

    listen(svgWrap, 'pointerdown', (event) => beginCursorDrag(event, svgWrap));
    listen(svgWrap, 'dblclick', () => resetTrackRange(state));
    // 键盘只在焦点位于本轨道容器时处理（监听挂在容器自身，不挂 document/window）。
    listen(svgWrap, 'keydown', (event) => onTrackKeydown(event, state, svgWrap));

    trackStates.set(state.id, state);
    tracksEl.insertBefore(trackEl, axisEl);
  }

  // 轨道结构完全由 telemetry.tracks / telemetry.channels 驱动；不内置任何轨道事实。
  for (const track of tracks) buildTrack(track);

  // ── DOM：axis 后的数据条（fill / 缺口刻度 / 视窗浅带 / 通道圆点 / 统计）与 cursor-chip ──
  const dbSession = el('span', { cls: 'dbsession mono' });
  const fillEl = el('span', { cls: 'fill', attrs: { 'aria-hidden': 'true' } });
  const winBandEl = el('span', { cls: 'winband', attrs: { 'aria-hidden': 'true' } });
  const gapTrackEl = el('div', { cls: 'gaptrack' }, [
    el('span', { cls: 'rail', attrs: { 'aria-hidden': 'true' } }),
    fillEl,
    winBandEl,
  ]);
  const chandotsEl = el('span', { cls: 'chandots', attrs: { 'aria-hidden': 'true' } });
  const bufferStat = el('b', { cls: 'mono' });
  const seqStat = el('b', { cls: 'mono' });
  const lostStat = el('b', { cls: 'mono' });
  bufferStat.textContent = '—';
  seqStat.textContent = '—';
  lostStat.textContent = '—';

  const databar = el('div', { cls: 'databar', ariaKey: 'scope.databarAria' }, [
    dbSession,
    gapTrackEl,
    chandotsEl,
    el('span', { cls: 'dbstats' }, [
      el('span', { i18n: 'scope.buffer' }),
      el('span', { text: ' ' }),
      bufferStat,
      el('span', { text: ' ' }),
      el('span', { i18n: 'scope.perCh' }),
      el('span', { text: ' · ' }),
      el('span', { i18n: 'scope.seq' }),
      el('span', { text: ' ' }),
      seqStat,
      el('span', { text: ' · ' }),
      el('span', { i18n: 'scope.lost' }),
      el('span', { text: ' ' }),
      lostStat,
    ]),
  ]);

  const cursorChip = el('div', { cls: 'cursor-chip mono' });
  const chipT1 = el('b');
  const chipT2 = el('b');
  const chipDt = el('b');
  const chipDw = el('b');
  const chipDiq = el('b');
  const chipDwUnit = el('span');
  const chipIqUnit = el('span');
  cursorChip.appendChild(el('span', { cls: 'c1 mono' }, [
    el('span', { i18n: 'scope.t1' }),
    el('span', { text: ' ' }),
    chipT1,
    el('span', { text: ' ' }),
    el('span', { i18n: 'scope.sec' }),
  ]));
  cursorChip.appendChild(el('span', { cls: 'mono', style: { color: 'var(--t2)' } }, [
    el('span', { i18n: 'scope.t2' }),
    el('span', { text: ' ' }),
    chipT2,
    el('span', { text: ' ' }),
    el('span', { i18n: 'scope.sec' }),
  ]));
  cursorChip.appendChild(el('span', { cls: 'mono cc-dt' }, [
    el('span', { i18n: 'scope.dt' }),
    el('span', { text: ' ' }),
    chipDt,
    el('span', { text: ' ' }),
    el('span', { i18n: 'scope.ms' }),
  ]));
  cursorChip.appendChild(el('span', { cls: 'mono cc-dw' }, [
    el('span', { i18n: 'scope.dw' }),
    el('span', { text: ' ' }),
    chipDw,
    el('span', { text: ' ' }),
    chipDwUnit,
  ]));
  cursorChip.appendChild(el('span', { cls: 'mono cc-diq' }, [
    el('span', { i18n: 'scope.diq' }),
    el('span', { text: ' ' }),
    chipDiq,
    el('span', { text: ' ' }),
    chipIqUnit,
  ]));

  // 数据来源失效横幅（断开后数据冻结：必须让数据本身可见地“过期”，不只靠状态栏）
  const staleBanner = el('div', { cls: 'scope-stale', attrs: { role: 'status', 'aria-live': 'polite' } });
  const staleBannerText = el('span', { i18n: 'scope.staleDisconnected' });
  staleBanner.appendChild(staleBannerText);
  tracksEl.appendChild(staleBanner);

  // 光标读数条在数据条之前（CSS order 兜底），不再覆盖绘图区
  tracksEl.appendChild(cursorChip);
  tracksEl.appendChild(databar);
  root.appendChild(scopebar);
  root.appendChild(tracksEl);

  // 窄宽兜底样式随视图 root 注入（不碰 styles/app.css；<style> 默认 display:none，不参与布局）
  const scopeStyle = document.createElement('style');
  scopeStyle.textContent = SCOPE_CSS;
  root.appendChild(scopeStyle);

  // ── 数据条：缺口刻度（可点跳转）与通道圆点 ──
  const tickRefs = gaps.map((gap) => {
    const button = el('button', { cls: 'tick', attrs: { type: 'button' } });
    listen(button, 'click', () => {
      // 实时跟随时窗口末缘每拍都被拉回播放头；缺口刻度是“跳转检视”，先暂停显示
      // （只停跟随的同一命令面），否则跳转会立刻被跟随覆盖、等于没跳。恢复实时由「实时」钮完成。
      if (!paused && session && session.commands && typeof session.commands.setPaused === 'function') {
        session.commands.setPaused(true);
      }
      const centerS = (gap[0] + gap[1]) / 2 / sampleRateHz;
      windowState = clampWindow(centerS - windowState.duration / 2, windowState.duration, sessionDurationS);
      scheduleRender();
    });
    gapTrackEl.appendChild(button);
    return { button, gap };
  });

  const dotRefs = channels.map((channel) => {
    const dot = el('span');
    if (channel.colorToken) dot.style.setProperty('background', `var(${channel.colorToken})`);
    chandotsEl.appendChild(dot);
    return { dot, channel };
  });

  // ── 渲染 ──
  function measureTrack(state) {
    const svg = state.svg;
    if (!svg) return null;
    const parent = svg.parentNode;
    const width = svg.clientWidth || (parent && parent.clientWidth) || 0;
    const height = svg.clientHeight || (parent && parent.clientHeight) || 0;
    if (!(width > PAD.l + PAD.r + 8) || !(height > PAD.t + PAD.b + 8)) return null;
    return {
      width,
      height,
      plotHeight: height - PAD.t - PAD.b,
    };
  }

  function isGapSample(index) {
    for (const [start, end] of gaps) {
      if (index >= start && index < end) return true;
    }
    return false;
  }

  function lastFiniteValue(channel, i0, i1) {
    if (!channel) return Number.NaN;
    const data = series[channel.id];
    if (!data || typeof data.length !== 'number') return Number.NaN;
    const start = Math.min(data.length, Math.max(0, i0));
    const end = Math.min(data.length, i1);
    for (let i = end - 1; i >= start; i -= 1) {
      if (isGapSample(i)) continue;
      const value = data[i];
      if (isFiniteNumber(value)) return value;
    }
    return Number.NaN;
  }

  function renderTrack(state) {
    const geometry = measureTrack(state);
    if (!geometry) return;
    const { width, height, plotHeight } = geometry;
    state.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    const { i0, i1 } = sampleRange(windowState, sampleRateHz, sessionDurationS);
    const stride = selectStride(i0, i1);
    const xOfSample = (index) => timeToX(index / sampleRateHz, windowState, width, PAD.l, PAD.r);
    const { lo, hi } = state.range;

    // 网格 + Y 轴刻度标签：整步长（1/2/2.5/5×10^n），零线单独加重（仪器读数习惯）
    const gridNodes = [];
    const yTicks = niceTicks(lo, hi, 4);
    const tickStep = yTicks.length > 1 ? yTicks[1] - yTicks[0] : (hi - lo) || 1;
    for (const value of yTicks) {
      const y = valueToY(value, lo, hi, height, PAD.t, PAD.b);
      const isZero = Math.abs(value) < 1e-9;
      gridNodes.push(svgNode('line', {
        x1: PAD.l,
        y1: y,
        x2: width - PAD.r,
        y2: y,
        stroke: isZero ? 'var(--text2)' : 'var(--grid)',
        opacity: isZero ? 0.28 : 1,
      }));
      gridNodes.push(svgNode('text', {
        x: PAD.l - 5,
        y: y + 3.5,
        'text-anchor': 'end',
        'font-size': 10,
        fill: 'var(--text2)',
        'font-family': 'ui-monospace,Consolas,monospace',
      }, niceTickLabel(value, tickStep)));
    }
    // 范围跨越 0 但刻度未落在 0 时，仍画出零线作为参考
    if (lo < 0 && hi > 0 && !yTicks.some((value) => Math.abs(value) < 1e-9)) {
      gridNodes.push(svgNode('line', {
        x1: PAD.l,
        y1: valueToY(0, lo, hi, height, PAD.t, PAD.b),
        x2: width - PAD.r,
        y2: valueToY(0, lo, hi, height, PAD.t, PAD.b),
        stroke: 'var(--text2)',
        opacity: 0.28,
      }));
    }
    state.gridGroup.replaceChildren(...gridNodes);

    // 缺口：整段浅色 + 边界虚线（渲染分段另见下方；此层仅让“缺口可见”）
    const gapNodes = [];
    for (const [gapStart, gapEnd] of gaps) {
      const clippedStart = Math.max(gapStart, i0);
      const clippedEnd = Math.min(gapEnd, i1);
      if (clippedStart >= clippedEnd) continue;
      const x0 = xOfSample(clippedStart);
      const x1 = xOfSample(clippedEnd);
      const rect = svgNode('rect', {
        x: x0,
        y: PAD.t,
        width: Math.max(2, x1 - x0),
        height: plotHeight,
        fill: 'var(--warn)',
        opacity: 0.1,
      });
      rect.appendChild(svgNode('title', {}, t('scope.gapTip')));
      gapNodes.push(rect);
      for (const boundary of [clippedStart, clippedEnd]) {
        gapNodes.push(svgNode('line', {
          x1: xOfSample(boundary),
          y1: PAD.t,
          x2: xOfSample(boundary),
          y2: height - PAD.b,
          stroke: 'var(--warn)',
          'stroke-dasharray': '3 3',
          opacity: 0.55,
        }));
      }
    }
    state.gapGroup.replaceChildren(...gapNodes);

    // 同步光标 T1/T2
    for (const cursor of state.cursors) {
      const time = cursors[cursor.name];
      const visible = time >= windowState.start - 1e-9
        && time <= windowState.start + windowState.duration + 1e-9;
      const x = timeToX(time, windowState, width, PAD.l, PAD.r);
      cursor.line.setAttribute('x1', x);
      cursor.line.setAttribute('y1', PAD.t);
      cursor.line.setAttribute('x2', x);
      cursor.line.setAttribute('y2', height - PAD.b);
      cursor.line.setAttribute('visibility', visible ? 'visible' : 'hidden');
      cursor.dot.setAttribute('cx', x);
      cursor.dot.setAttribute('cy', PAD.t + 3);
      cursor.dot.setAttribute('visibility', visible ? 'visible' : 'hidden');
    }

    // 曲线：先按缺口分段，再抽稀保峰，逐段建 path → 缺口两侧不会连线
    const segments = splitByGaps(gaps, i0, i1);
    for (const channelState of state.channels) {
      const { channel, pathEl } = channelState;
      if (!pathEl) continue;
      const hidden = hiddenChannels.has(channel.id);
      const data = series[channel.id];
      if (hidden || !data || typeof data.length !== 'number') {
        pathEl.setAttribute('d', '');
        pathEl.setAttribute('visibility', 'hidden');
        continue;
      }
      let path = '';
      for (const [segmentStart, segmentEnd] of segments) {
        const limit = Math.min(segmentEnd, data.length);
        if (limit <= segmentStart) continue;
        const indices = decimateIndices(data, segmentStart, limit, stride);
        let penDown = false;
        for (const index of indices) {
          const value = data[index];
          if (!isFiniteNumber(value)) {
            penDown = false;
            continue;
          }
          const x = xOfSample(index);
          const y = valueToY(value, lo, hi, height, PAD.t, PAD.b);
          path += `${penDown ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
          penDown = true;
        }
      }
      pathEl.setAttribute('d', path);
      pathEl.setAttribute('visibility', 'visible');
    }

    // 轨头当前值：视窗内最后一个有效样本，无则 “—”；隐藏通道显示 “—” 并说明（不冒充无数据）
    for (const channelState of state.channels) {
      const hidden = hiddenChannels.has(channelState.channel.id);
      if (hidden) {
        channelState.currentEl.textContent = '—';
        channelState.currentEl.title = t('scope.channelHidden');
      } else {
        channelState.currentEl.textContent = numOrDash(lastFiniteValue(channelState.channel, i0, i1), 2);
        channelState.currentEl.title = '';
      }
    }
  }

  function renderAxis() {
    const width = axisEl.clientWidth || 0;
    if (!(width > 0)) {
      axisEl.replaceChildren();
      return;
    }
    const step = axisTickStep(windowState.duration);
    const decimals = tickDecimals(step);
    const nodes = [];
    for (const time of axisTicks(windowState.start, windowState.duration, step)) {
      const x = timeToX(time, windowState, width, PAD.l, PAD.r);
      if (x > width - PAD.r - 6) continue;
      nodes.push(el('span', {
        style: { left: `${x.toFixed(1)}px` },
        text: `${time.toFixed(decimals)} ${t('scope.sec')}`,
      }));
    }
    axisEl.replaceChildren(...nodes);
  }

  function findChannel(preferredId, trackId, labelKey) {
    if (preferredId && channelById.has(preferredId)) return channelById.get(preferredId);
    const fallback = channels.find((channel) => (
      channel && channel.trackId === trackId && channel.labelKey === labelKey
    ));
    return fallback || null;
  }

  function sampleAt(channel, index) {
    if (!channel) return Number.NaN;
    const data = series[channel.id];
    if (!data || typeof data.length !== 'number') return Number.NaN;
    if (!Number.isInteger(index) || index < 0 || index >= data.length) return Number.NaN;
    if (isGapSample(index)) return Number.NaN;
    const value = data[index];
    return isFiniteNumber(value) ? value : Number.NaN;
  }

  function renderCursorChip() {
    chipT1.textContent = secondsValue(cursors.t1);
    chipT2.textContent = secondsValue(cursors.t2);
    const deltaMs = (cursors.t2 - cursors.t1) * 1000;
    chipDt.textContent = `${deltaMs >= 0 ? '+' : ''}${Math.round(deltaMs)}`;

    const velocityChannel = findChannel('vel.feedback', 'vel', 'feedback');
    const iqChannel = findChannel('iq.measured', 'iq', 'measured');
    chipDwUnit.textContent = velocityChannel && velocityChannel.unit ? velocityChannel.unit : '';
    chipIqUnit.textContent = iqChannel && iqChannel.unit ? iqChannel.unit : '';

    const sampleT1 = Math.round(cursors.t1 * sampleRateHz);
    const sampleT2 = Math.round(cursors.t2 * sampleRateHz);
    chipDw.textContent = numOrDash(sampleAt(velocityChannel, sampleT2) - sampleAt(velocityChannel, sampleT1), 2);
    chipDiq.textContent = numOrDash(sampleAt(iqChannel, sampleT2) - sampleAt(iqChannel, sampleT1), 2);
  }

  function renderDatabar() {
    const progress = sessionDurationS > 0 ? clampNumber(playheadS / sessionDurationS, 0, 1) : 0;
    fillEl.style.width = `${(progress * 100).toFixed(2)}%`;
    winBandEl.style.left = `${(clampNumber(windowState.start / sessionDurationS, 0, 1) * 100).toFixed(3)}%`;
    winBandEl.style.width = `${(clampNumber(windowState.duration / sessionDurationS, 0, 1) * 100).toFixed(3)}%`;
    dbSession.textContent = `${durationLabel(sessionDurationS)} ${t('scope.sec')}`;
    bufferStat.textContent = intText(Math.max(0, totalSamples - lostSampleTotal));
    seqStat.textContent = intText(totalSamples);
    lostStat.textContent = intText(lostSampleTotal);

    for (const { button, gap } of tickRefs) {
      const ratio = clampNumber((gap[0] / sampleRateHz) / sessionDurationS, 0, 1);
      button.style.left = `calc(${(ratio * 100).toFixed(3)}% - 1.5px)`;
      const fromS = (gap[0] / sampleRateHz).toFixed(2);
      const toS = (gap[1] / sampleRateHz).toFixed(2);
      const lost = Math.max(0, gap[1] - gap[0]);
      button.setAttribute('title', tf('scope.gapTipRange', { from: fromS, to: toS, lost }));
      button.setAttribute('aria-label', tf('scope.gapAriaRange', { from: fromS, to: toS, lost }));
    }
    for (const { dot, channel } of dotRefs) {
      const label = t(legendKey(channel.labelKey));
      dot.setAttribute('title', channel.unit ? `${label} · ${channel.unit}` : label);
    }
  }

  function setI18nText(element, key) {
    element.dataset.i = key;
    element.textContent = t(key);
  }

  function updateScopebarLabels() {
    // root 本身不在 root.querySelectorAll 范围内（DOM 语义），显式同步其 aria-label。
    root.setAttribute('aria-label', t('scope.ariaLabel'));

    const liveKey = paused ? 'scope.paused' : atEnd ? 'scope.mockEnd' : 'scope.live';
    setI18nText(liveTxt, liveKey);
    liveBtn.classList.toggle('paused', paused);
    liveBtn.setAttribute('aria-pressed', String(paused));
    liveBtn.setAttribute(
      'title',
      t(paused ? 'scope.resumeTitle' : atEnd ? 'scope.endTitle' : 'scope.pauseTitle'),
    );
    // 可操作状态：辅助技术听到的是"动作"（暂停/恢复），不是纯状态词
    liveBtn.setAttribute(
      'aria-label',
      t(paused ? 'scope.resumeTitle' : atEnd ? 'scope.endTitle' : 'scope.pauseTitle'),
    );

    setI18nText(recTxt, recording ? 'scope.stopRec' : 'scope.record');
    recBtn.classList.toggle('on', recording);
    recBtn.setAttribute('aria-pressed', String(recording));
    recBtn.setAttribute('title', t(recording ? 'scope.recStopTitle' : 'scope.recStartTitle'));
    paramBtn.setAttribute('aria-pressed', String(paramsMode !== 'collapsed'));
    refreshLegendA11y();

    for (const button of durationButtons) {
      const duration = Number(button.dataset.dur);
      button.textContent = `${duration} ${t('scope.sec')}`;
      button.setAttribute('aria-pressed', String(Math.abs(windowState.duration - duration) < 1e-9));
    }
  }

  function renderAll() {
    if (disposed) return;
    for (const state of trackStates.values()) renderTrack(state);
    renderAxis();
    renderCursorChip();
    renderDatabar();
    updateScopebarLabels();
  }

  function applyI18n() {
    renderAll();
    if (i18n && typeof i18n.localize === 'function') i18n.localize(root);
  }

  // ── 交互 ──
  function resetTrackRange(state) {
    state.range = { ...state.baseRange };
    scheduleRender();
  }

  function toggleChannel(channelId) {
    if (hiddenChannels.has(channelId)) hiddenChannels.delete(channelId);
    else hiddenChannels.add(channelId);
    const hidden = hiddenChannels.has(channelId);
    for (const state of trackStates.values()) {
      for (const channelState of state.channels) {
        if (channelState.channel.id === channelId) channelState.legendEl.classList.toggle('off', hidden);
      }
    }
    refreshLegendA11y();
    scheduleRender();
  }

  /** 图例按钮的可访问状态：aria-pressed = 显示中；aria-label = 通道名 + 动作提示。 */
  function refreshLegendA11y() {
    for (const trackState of trackStates.values()) {
      for (const channelState of trackState.channels) {
        const { channel, legendEl } = channelState;
        if (!legendEl) continue;
        const hidden = hiddenChannels.has(channel.id);
        legendEl.setAttribute('aria-pressed', String(!hidden));
        legendEl.setAttribute('aria-label', `${t(legendKey(channel.labelKey))} · ${t('scope.legendToggle')}`);
      }
    }
  }

  function beginCursorDrag(event, svgWrap) {
    if (!event || (event.button !== undefined && event.button !== 0)) return;
    const rect = svgWrap.getBoundingClientRect();
    if (!rect || !(rect.width > 0)) return;
    const time = xToTime(event.clientX - rect.left, windowState, rect.width, PAD.l, PAD.r);
    const pxPerSecond = Math.max(1e-9, (rect.width - PAD.l - PAD.r) / windowState.duration);
    const distanceT1 = Math.abs(time - cursors.t1) * pxPerSecond;
    const distanceT2 = Math.abs(time - cursors.t2) * pxPerSecond;
    let target = null;
    if (distanceT1 <= CURSOR_HIT_PX && distanceT1 <= distanceT2) target = 't1';
    else if (distanceT2 <= CURSOR_HIT_PX) target = 't2';
    if (!target) return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    drag = { name: target, svgWrap };
    stopWindowDragListeners();
    addWindowListener('pointermove', onDragMove);
    addWindowListener('pointerup', endDrag);
    addWindowListener('pointercancel', endDrag);
  }

  function onDragMove(event) {
    if (!drag) return;
    const rect = drag.svgWrap.getBoundingClientRect();
    if (!rect || !(rect.width > 0)) return;
    const time = xToTime(event.clientX - rect.left, windowState, rect.width, PAD.l, PAD.r);
    const clamped = clampNumber(time, 0, sessionDurationS);
    if (drag.name === 't1') cursors.t1 = clamped;
    else cursors.t2 = clamped;
    scheduleRender();
  }

  function endDrag() {
    drag = null;
    stopWindowDragListeners();
  }

  function onWheel(event) {
    if (typeof event.preventDefault === 'function') event.preventDefault();
    const rect = tracksEl.getBoundingClientRect();
    if (!rect || !(rect.width > 0)) return;
    const plotWidth = Math.max(1, rect.width - PAD.l - PAD.r);
    const ratio = clampNumber((event.clientX - rect.left - PAD.l) / plotWidth, 0, 1);
    const anchorTime = windowState.start + ratio * windowState.duration;

    if (event.ctrlKey) {
      const trackElement = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('.track')
        : null;
      if (!trackElement) return;
      const state = trackStates.get(trackElement.dataset.track);
      if (!state) return;
      const svgRect = state.svg.getBoundingClientRect();
      if (!svgRect || !(svgRect.height > 0)) return;
      const plotHeight = Math.max(1, svgRect.height - PAD.t - PAD.b);
      const yRatio = clampNumber((event.clientY - svgRect.top - PAD.t) / plotHeight, 0, 1);
      const anchorValue = yToValue(
        PAD.t + yRatio * plotHeight,
        state.range.lo,
        state.range.hi,
        svgRect.height,
        PAD.t,
        PAD.b,
      );
      const factor = event.deltaY < 0 ? Y_ZOOM_IN : Y_ZOOM_OUT;
      state.range = zoomRangeAt(state.range, anchorValue, factor, state.baseSpan);
      scheduleRender();
      return;
    }

    const factor = event.deltaY < 0 ? WHEEL_ZOOM_IN : WHEEL_ZOOM_OUT;
    // 实时跟随时窗口末缘每拍被拉回，缩放锚点会被覆盖：时间缩放即视为“检视”，先脱离跟随
    pauseFollowForInspection();
    windowState = zoomWindowAt(windowState, anchorTime, factor, sessionDurationS);
    scheduleRender();
  }

  /** 检视操作（时间缩放）自动脱离实时跟随；恢复由「实时」钮完成。 */
  function pauseFollowForInspection() {
    if (paused) return;
    if (session && session.commands && typeof session.commands.setPaused === 'function') {
      session.commands.setPaused(true);
    }
  }

  // ── 键盘（焦点位于某条轨道绘图容器时生效；与鼠标共用 windowState/trackStates） ──
  /** 平移时间窗（键盘 ←/→）：视作检视，先脱离实时跟随。 */
  function panWindowByFraction(deltaFraction) {
    pauseFollowForInspection();
    windowState = panWindow(windowState, deltaFraction, sessionDurationS);
    scheduleRender();
  }

  /** 以窗中心缩放时间窗（键盘 +/-）：视作检视，先脱离实时跟随。 */
  function zoomWindowByKeyboard(factor) {
    pauseFollowForInspection();
    windowState = keyboardZoomWindow(windowState, factor, sessionDurationS);
    scheduleRender();
  }

  /**
   * 轨道键盘操作。只处理下列键并在处理时 preventDefault，其余键原样放行（不劫持页面快捷键）；
   * 不移动 DOM 焦点（Esc 例外：按 aria 说明取消本组焦点）。
   * - ←/→：平移 10% 窗宽（Shift 50%）；+/= 放大 ×0.8，-/_ 缩小 ×1.25（以窗中心为锚）；
   * - 0/Home：复位本轨 Y（等价双击）；Shift+0/End：复位整视图（等价「复位视图」）。
   */
  /** 游标键映射：[ ] 移 T1（Shift 大步），; ' 移 T2（Shift 大步）；返回 null 表示非游标键。 */
  function cursorKeyDelta(key) {
    switch (key) {
      case '[':
        return { which: 't1', delta: -KEY_CURSOR_STEP };
      case ']':
        return { which: 't1', delta: KEY_CURSOR_STEP };
      case '{':
        return { which: 't1', delta: -KEY_CURSOR_STEP_LARGE };
      case '}':
        return { which: 't1', delta: KEY_CURSOR_STEP_LARGE };
      case ';':
        return { which: 't2', delta: -KEY_CURSOR_STEP };
      case "'":
        return { which: 't2', delta: KEY_CURSOR_STEP };
      case ':':
        return { which: 't2', delta: -KEY_CURSOR_STEP_LARGE };
      case '"':
        return { which: 't2', delta: KEY_CURSOR_STEP_LARGE };
      default:
        return null;
    }
  }

  function onTrackKeydown(event, state, container) {
    if (!event || event.defaultPrevented || hasSystemModifier(event)) return;
    const large = Boolean(event.shiftKey);

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      panWindowByFraction(-(large ? KEY_PAN_STEP_LARGE : KEY_PAN_STEP));
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      panWindowByFraction(large ? KEY_PAN_STEP_LARGE : KEY_PAN_STEP);
      return;
    }
    if (isPlusKey(event)) {
      event.preventDefault();
      zoomWindowByKeyboard(KEY_ZOOM_IN);
      return;
    }
    if (isMinusKey(event)) {
      event.preventDefault();
      zoomWindowByKeyboard(KEY_ZOOM_OUT);
      return;
    }
    if (isZeroKey(event)) {
      event.preventDefault();
      if (event.shiftKey) resetView();
      else resetTrackRange(state);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      resetTrackRange(state);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      resetView();
      return;
    }
    const cursorMove = cursorKeyDelta(event.key);
    if (cursorMove) {
      event.preventDefault();
      const next = moveCursor(cursors, cursorMove.which, cursorMove.delta, sessionDurationS);
      cursors.t1 = next.t1;
      cursors.t2 = next.t2;
      pauseFollowForInspection();
      renderCursorChip();
      scheduleRender();
      return;
    }
    if (event.key === 'f' || event.key === 'F') {
      // F：暂停/恢复实时跟随（与点击「已暂停/实时」chip 等价；采集从不停）
      event.preventDefault();
      if (session && session.commands && typeof session.commands.setPaused === 'function') {
        session.commands.setPaused(!paused);
      }
      return;
    }
    if (event.key === 'Escape' || event.key === 'Esc') {
      // Esc 取消本组焦点：就地收口，不再冒出到页面级 Esc（面板/菜单）处理器。
      event.preventDefault();
      event.stopPropagation();
      if (container && typeof container.blur === 'function') container.blur();
    }
  }

  function resetView() {
    windowState = normalizeWindow(INITIAL_WINDOW, sessionDurationS);
    for (const state of trackStates.values()) state.range = { ...state.baseRange };
    scheduleRender();
  }

  function autoRange() {
    const { i0, i1 } = sampleRange(windowState, sampleRateHz, sessionDurationS);
    for (const state of trackStates.values()) {
      const visibleSeries = state.channels
        .filter((channelState) => !hiddenChannels.has(channelState.channel.id))
        .map((channelState) => series[channelState.channel.id])
        .filter((data) => data && typeof data.length === 'number');
      const extent = visibleExtent(visibleSeries, i0, i1);
      if (!extent) continue;
      let { lo, hi } = extent;
      if (!(hi - lo > state.baseSpan * 0.05)) {
        const middle = (lo + hi) / 2;
        lo = middle - state.baseSpan * 0.025;
        hi = middle + state.baseSpan * 0.025;
      }
      const padding = (hi - lo) * 0.05;
      state.range = { lo: lo - padding, hi: hi + padding };
    }
    scheduleRender();
  }

  // ── 事件绑定 ──
  listen(liveBtn, 'click', () => {
    const next = !paused;
    if (session && session.commands && typeof session.commands.setPaused === 'function') {
      session.commands.setPaused(next);
    }
  });

  listen(recBtn, 'click', () => {
    const next = !recording;
    if (session && session.commands && typeof session.commands.setRecording === 'function') {
      session.commands.setRecording(next);
    }
  });

  listen(paramBtn, 'click', () => {
    if (bus && typeof bus.emit === 'function') bus.emit('params:toggle');
  });

  listen(resetBtn, 'click', resetView);
  listen(autoBtn, 'click', autoRange);

  for (const button of durationButtons) {
    listen(button, 'click', () => {
      const duration = Number(button.dataset.dur);
      if (!isFiniteNumber(duration) || duration <= 0) return;
      const center = windowState.start + windowState.duration / 2;
      windowState = clampWindow(center - duration / 2, duration, sessionDurationS);
      scheduleRender();
    });
  }

  listen(tracksEl, 'wheel', onWheel, { passive: false });

  const supportsFullscreen = typeof root.requestFullscreen === 'function';
  if (supportsFullscreen) {
    listen(fullscreenBtn, 'click', () => {
      try {
        const result = document.fullscreenElement === root
          ? (typeof document.exitFullscreen === 'function' ? document.exitFullscreen() : null)
          : root.requestFullscreen();
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch {
        /* 浏览器拒绝进入/退出全屏时保持原状态，不伪造成功 */
      }
    });
    listen(document, 'fullscreenchange', () => {
      fullscreenBtn.setAttribute('aria-pressed', String(document.fullscreenElement === root));
    });
  } else {
    fullscreenBtn.disabled = true;
    fullscreenBtn.dataset.iTitle = 'scope.fullscreenUnsupported';
  }

  addDisposer(bus && typeof bus.on === 'function' ? bus.on('params:mode', (payload) => {
    const mode = payload && typeof payload === 'object' ? payload.mode : payload;
    paramsMode = mode === 'collapsed' ? 'collapsed' : 'fixed';
    paramBtn.setAttribute('aria-pressed', String(paramsMode !== 'collapsed'));
    // 收起时若焦点在参数面板内（行/搜索/组树），焦点会随 hidden 丢失 → 收到本轨工具栏的「参数」按钮
    if (paramsMode === 'collapsed') {
      const panel = document.querySelector('#viewHost .parampanel');
      const active = document.activeElement;
      if (panel && active && panel.contains(active) && typeof paramBtn.focus === 'function') {
        paramBtn.focus();
      }
    }
  }) : null);

  // 底部事件面板点击事件行 → bus 'scope:seek'（CONTRACT §7.2）：
  // 跳转即检视 —— 暂停跟随（与滚轮/缺口刻度同一命令面），窗口居中到该时刻并在 0..sessionDurationS 内夹取。
  // 与键盘/鼠标共用同一 windowState；dispose 时随 addDisposer 解除订阅。
  addDisposer(bus && typeof bus.on === 'function' ? bus.on('scope:seek', (payload) => {
    if (disposed) return;
    const timeS = readSeekTime(payload);
    if (!Number.isFinite(timeS)) return; // 非法载荷保持原视窗，不伪造跳转
    pauseFollowForInspection();
    windowState = centerWindowAt(windowState, timeS, sessionDurationS);
    scheduleRender();
  }) : null);

  // ── 会话/语言订阅 ──
  function syncFromState(state) {
    if (!state || typeof state !== 'object') return;
    paused = Boolean(state.control && state.control.paused);
    recording = Boolean(state.recording && state.recording.status === 'recording');
    disconnected = Boolean(state.transport && state.transport.status && state.transport.status !== 'open');
  }

  /** 断开/过期时让数据本身可见地失效（dim + 横幅），不只依赖状态栏一行小字。 */
  function applyStaleUI() {
    root.classList.toggle('is-stale', disconnected);
    staleBanner.hidden = !disconnected;
  }

  function followPlayhead() {
    if (!(playheadS > 0)) return; // 会话尚未推进时保留初始视窗
    windowState = clampWindow(playheadS - windowState.duration, windowState.duration, sessionDurationS);
  }

  function onTick() {
    if (disposed) return;
    playheadS = readPlayhead();
    atEnd = readAtEnd();
    if (!paused) followPlayhead();
    updateScopebarLabels();
    if (paused) {
      // 暂停只停“窗口跟随”：已接收填充与统计继续照实更新，坐标不变。
      renderDatabar();
    } else {
      scheduleRender();
    }
  }

  function onState(state) {
    if (disposed) return;
    const wasPaused = paused;
    syncFromState(state);
    applyStaleUI();
    updateScopebarLabels(); // 状态变化立即反映实时/记录按压态（不等下一次 tick）
    if (wasPaused && !paused) followPlayhead();
    scheduleRender();
  }

  addDisposer(session && typeof session.subscribeTick === 'function' ? session.subscribeTick(onTick) : null);
  addDisposer(session && typeof session.subscribeState === 'function' ? session.subscribeState(onState) : null);
  addDisposer(i18n && typeof i18n.onChange === 'function' ? i18n.onChange(() => applyI18n()) : null);

  // ── 尺寸变化 → 重绘（窗口尺寸/分屏切换都由 root 尺寸变化驱动） ──
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => scheduleRender());
    resizeObserver.observe(root);
  } else {
    listen(window, 'resize', () => scheduleRender());
  }

  // ── 启动 ──
  syncFromState(readState());
  applyStaleUI();
  // 实时未暂停时启动即对齐播放头：新会话 playhead=2.4 s 时窗口正好是原型初始 [0.4, 2.4)；
  // 若视图在会话已回放结束后重建，窗口也会如实停在缓冲区末尾（配合“Mock 回放结束”）。
  if (!paused) followPlayhead();
  applyI18n(); // 首帧即按当前语言本地化，不等外部再调 localize
  scheduleRender();

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelScheduledRender();
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    stopWindowDragListeners();
    drag = null;
    while (disposers.length > 0) {
      const off = disposers.pop();
      if (typeof off === 'function') {
        try {
          off();
        } catch {
          /* 单个取消失败不阻断其余清理 */
        }
      }
    }
  }

  return { root, dispose };
}
