/**
 * 波形视图纯数学层（零 DOM、零依赖）。
 *
 * 提供：时间↔像素映射、显示抽稀步长、缺口分段、抽稀保峰、Y 轴范围锚定缩放、
 * 视窗夹取与锚定缩放、键盘平移/缩放/跳转定位、坐标轴刻度选择。
 * 由 scope.js（渲染/交互）与 tests/scope-math.test.mjs（node --test）共用；
 * 本文件不得出现任何 DOM/浏览器 API，也不得 import 任何模块。
 *
 * 语义红线（CONTRACT.md §0、design-system §5）：
 * - 缺口区间 [i0, i1) 内没有样本，折线必须在此断开，禁止跨缺口连线。
 * - 抽稀只影响显示分辨率；步长上限 MAX_STRIDE（10）小于最小缺口宽（41 样本），
 *   且每个抽稀桶保留首点与极值点，保证已知尖峰不会被吞掉。
 */

/** 最小时间窗（秒）：已批准原型的缩放下限。 */
export const MIN_WINDOW_S = 0.02;
/** 最大时间窗（秒）：会话时长上限。 */
export const MAX_WINDOW_S = 60;
/** 显示抽稀步长上限：必须显著小于最小缺口宽 41 样本。 */
export const MAX_STRIDE = 10;
/** 单条曲线单次绘制的目标点数；步长 = floor(可见样本数 / 该值)，再夹到 MAX_STRIDE。 */
export const TARGET_POINTS = 4000;

/** @param {number} value @param {number} lo @param {number} hi @returns {boolean} */
function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 数值夹取；非有限输入退回边界（不在渲染路径抛错）。 */
export function clampNumber(value, lo, hi) {
  if (!isFiniteNumber(value)) return lo;
  return Math.min(hi, Math.max(lo, value));
}

/** 会话允许的最大时间窗：min(会话时长, MAX_WINDOW_S)，至少 MIN_WINDOW_S。 */
export function maxWindowDuration(totalS) {
  const total = isFiniteNumber(totalS) ? totalS : MAX_WINDOW_S;
  return Math.max(MIN_WINDOW_S, Math.min(total, MAX_WINDOW_S));
}

/**
 * 视窗规范化：时长夹到 [MIN_WINDOW_S, min(会话时长, MAX_WINDOW_S)]，
 * 起点夹到 [0, 会话时长 - 时长]。
 * @param {{start?:number,duration?:number}} win
 * @param {number} totalS 会话时长（秒）
 * @returns {{start:number,duration:number}}
 */
export function normalizeWindow(win, totalS) {
  const total = isFiniteNumber(totalS) ? Math.max(0, totalS) : MAX_WINDOW_S;
  const maxDuration = maxWindowDuration(totalS);
  const rawDuration = win && isFiniteNumber(win.duration) ? win.duration : MIN_WINDOW_S;
  const duration = Math.min(maxDuration, Math.max(MIN_WINDOW_S, rawDuration));
  const maxStart = Math.max(0, total - duration);
  const rawStart = win && isFiniteNumber(win.start) ? win.start : 0;
  const start = Math.min(maxStart, Math.max(0, rawStart));
  return { start, duration };
}

/**
 * 视窗夹取（normalizeWindow 的参数式便捷封装）。
 * @param {number} start @param {number} duration @param {number} totalS
 * @returns {{start:number,duration:number}}
 */
export function clampWindow(start, duration, totalS) {
  return normalizeWindow({ start, duration }, totalS);
}

/**
 * 以某个时间点为锚缩放时间窗：缩放前后锚点时刻不变（锚点位于视窗内时）。
 * 用于滚轮以鼠标位置为锚缩放；时长夹到 [MIN_WINDOW_S, maxWindowDuration]。
 * @param {{start?:number,duration?:number}} win
 * @param {number} anchorT 锚点时刻（秒）
 * @param {number} factor >1 放大时间窗（缩小），<1 缩小时间窗（放大）
 * @param {number} totalS 会话时长（秒）
 * @returns {{start:number,duration:number}}
 */
export function zoomWindowAt(win, anchorT, factor, totalS) {
  const base = normalizeWindow(win, totalS);
  const maxDuration = maxWindowDuration(totalS);
  const f = isFiniteNumber(factor) && factor > 0 ? factor : 1;
  const duration = Math.min(maxDuration, Math.max(MIN_WINDOW_S, base.duration * f));
  const anchor = isFiniteNumber(anchorT) ? anchorT : base.start + base.duration / 2;
  const ratio = (anchor - base.start) / base.duration;
  const start = anchor - ratio * duration;
  return normalizeWindow({ start, duration }, totalS);
}

/**
 * 时间窗平移：按窗宽比例移动起点（负值向左/过去，正值向右/未来），窗宽不变，
 * 起点夹到 [0, totalS - duration]（0 / 60 s 端不回绕、不越界）。
 * 键盘 ←/→ 使用：deltaFraction = ∓0.1（Shift 时 ∓0.5）。
 * @param {{start?:number,duration?:number}} win
 * @param {number} deltaFraction 以窗宽为单位的平移量
 * @param {number} totalS 会话时长（秒）
 * @returns {{start:number,duration:number}}
 */
export function panWindow(win, deltaFraction, totalS) {
  const base = normalizeWindow(win, totalS);
  const fraction = isFiniteNumber(deltaFraction) ? deltaFraction : 0;
  return normalizeWindow(
    { start: base.start + fraction * base.duration, duration: base.duration },
    totalS,
  );
}

/**
 * 把时间窗居中到指定时刻（事件面板点击跳转 / scope:seek 使用），窗宽不变，
 * 起点夹到 [0, totalS - duration]。非法时刻保持原视窗（不伪造跳转）。
 * @param {{start?:number,duration?:number}} win
 * @param {number} timeS 目标时刻（秒）
 * @param {number} totalS 会话时长（秒）
 * @returns {{start:number,duration:number}}
 */
export function centerWindowAt(win, timeS, totalS) {
  const base = normalizeWindow(win, totalS);
  const center = isFiniteNumber(timeS) ? timeS : base.start + base.duration / 2;
  return normalizeWindow({ start: center - base.duration / 2, duration: base.duration }, totalS);
}

/**
 * 键盘缩放：以当前窗中心为锚（与滚轮的“鼠标位置锚定”区分），
 * factor < 1 放大（时长变短），factor > 1 缩小；时长夹到 [MIN_WINDOW_S, maxWindowDuration]。
 * 贴边时归一化会夹取起点（窗宽仍然正确，锚点允许偏移——不越出 0..totalS）。
 * @param {{start?:number,duration?:number}} win
 * @param {number} factor 缩放因子
 * @param {number} totalS 会话时长（秒）
 * @returns {{start:number,duration:number}}
 */
export function keyboardZoomWindow(win, factor, totalS) {
  const base = normalizeWindow(win, totalS);
  return zoomWindowAt(base, base.start + base.duration / 2, factor, totalS);
}

/**
 * 视窗覆盖的样本区间 [i0, i1)（整数样本索引）。
 * @param {{start?:number,duration?:number}} win
 * @param {number} sampleRateHz
 * @param {number} totalS
 * @returns {{i0:number,i1:number,totalSamples:number}}
 */
export function sampleRange(win, sampleRateHz, totalS) {
  const hz = isFiniteNumber(sampleRateHz) && sampleRateHz > 0 ? sampleRateHz : 1;
  const total = isFiniteNumber(totalS) && totalS > 0 ? totalS : MAX_WINDOW_S;
  const totalSamples = Math.max(1, Math.round(total * hz));
  const start = win && isFiniteNumber(win.start) ? win.start : 0;
  const duration = win && isFiniteNumber(win.duration) && win.duration > 0 ? win.duration : MIN_WINDOW_S;
  const rawI0 = Math.floor(start * hz);
  const rawI1 = Math.ceil((start + duration) * hz);
  const i0 = Math.min(totalSamples, Math.max(0, rawI0));
  const i1 = Math.min(totalSamples, Math.max(i0, rawI1));
  return { i0, i1, totalSamples };
}

/**
 * 显示抽稀步长：按可见样本数/目标点数计算，夹到 [1, maxStride]。
 * 步长永远不超过 MAX_STRIDE；缺口断线语义由 splitByGaps 独立保证，不依赖步长。
 * @param {number} i0 @param {number} i1
 * @param {{targetPoints?:number,maxStride?:number}} [options]
 * @returns {number}
 */
export function selectStride(i0, i1, options = {}) {
  const target = Number.isFinite(options.targetPoints) && options.targetPoints > 0
    ? Math.floor(options.targetPoints)
    : TARGET_POINTS;
  const cap = Number.isFinite(options.maxStride) && options.maxStride > 0
    ? Math.floor(options.maxStride)
    : MAX_STRIDE;
  const count = isFiniteNumber(i0) && isFiniteNumber(i1) ? Math.max(0, i1 - i0) : 0;
  const raw = Math.floor(count / target);
  return Math.min(cap, Math.max(1, raw));
}

/**
 * 缺口分段：把可见样本区间 [i0, i1) 按缺口切成若干连续有效段（升序、互不重叠）。
 * 缺口区间 [gapStart, gapEnd) 内无样本，返回的分段边界精确等于缺口边界——
 * 折线按分段分别绘制，从结构上禁止跨缺口连线。
 * @param {Array<[number,number]>|undefined} gaps
 * @param {number} i0 @param {number} i1
 * @returns {Array<[number,number]>}
 */
export function splitByGaps(gaps, i0, i1) {
  const lo = isFiniteNumber(i0) ? i0 : 0;
  const hi = isFiniteNumber(i1) ? i1 : 0;
  if (hi <= lo) return [];
  const list = Array.isArray(gaps)
    ? gaps
      .filter((gap) => Array.isArray(gap) && gap.length >= 2)
      .map((gap) => [gap[0], gap[1]])
      .filter(([a, b]) => isFiniteNumber(a) && isFiniteNumber(b) && b > a)
      .sort((p, q) => p[0] - q[0])
    : [];
  const segments = [];
  let cursor = lo;
  for (const [gapStart, gapEnd] of list) {
    if (gapEnd <= cursor) continue;
    if (gapStart >= hi) break;
    const a = Math.max(gapStart, lo);
    const b = Math.min(gapEnd, hi);
    if (b <= cursor) continue;
    if (a > cursor) segments.push([cursor, a]);
    cursor = Math.max(cursor, b);
    if (cursor >= hi) break;
  }
  if (cursor < hi) segments.push([cursor, hi]);
  return segments;
}

/**
 * 抽稀保峰：按步长分桶，每桶返回首点与最小/最大极值点的索引（升序、去重）。
 * 步长为 1 时等价于逐样本；步长 > 1 时仍保留桶内极值，故 1 个样本宽的已知尖峰
 * 在其桶内被选中，不会因抽稀被吞掉。
 * @param {ArrayLike<number>|undefined} data
 * @param {number} from 起始样本索引（含）
 * @param {number} to 结束样本索引（不含）
 * @param {number} stride 步长（>=1）
 * @returns {number[]}
 */
export function decimateIndices(data, from, to, stride) {
  const out = [];
  if (!data || typeof data.length !== 'number') return out;
  const start = isFiniteNumber(from) ? Math.max(0, Math.floor(from)) : 0;
  const end = isFiniteNumber(to) ? Math.min(data.length, Math.floor(to)) : 0;
  if (end <= start) return out;
  const step = isFiniteNumber(stride) ? Math.max(1, Math.floor(stride)) : 1;
  for (let bucketStart = start; bucketStart < end; bucketStart += step) {
    const bucketEnd = Math.min(end, bucketStart + step);
    let firstIndex = -1;
    let minIndex = -1;
    let maxIndex = -1;
    let minValue = Infinity;
    let maxValue = -Infinity;
    for (let i = bucketStart; i < bucketEnd; i += 1) {
      const value = data[i];
      if (!isFiniteNumber(value)) continue;
      if (firstIndex < 0) firstIndex = i;
      if (value < minValue) {
        minValue = value;
        minIndex = i;
      }
      if (value > maxValue) {
        maxValue = value;
        maxIndex = i;
      }
    }
    if (firstIndex < 0) continue;
    const picks = [firstIndex, minIndex, maxIndex].sort((a, b) => a - b);
    for (const index of picks) {
      if (index !== out[out.length - 1]) out.push(index);
    }
  }
  return out;
}

/** 时间（秒）→ 绘图区像素 x；绘图区宽度非正时退回左内边距。 */
export function timeToX(time, win, width, padL = 0, padR = 0) {
  const totalWidth = isFiniteNumber(width) ? width : 0;
  const plotWidth = totalWidth - padL - padR;
  if (!(plotWidth > 0)) return padL;
  const start = win && isFiniteNumber(win.start) ? win.start : 0;
  const duration = win && isFiniteNumber(win.duration) && win.duration > 0 ? win.duration : MIN_WINDOW_S;
  const t = isFiniteNumber(time) ? time : start;
  return padL + ((t - start) / duration) * plotWidth;
}

/** 绘图区像素 x → 时间（秒）；把鼠标位置夹到绘图区内（与原型交互语义一致）。 */
export function xToTime(px, win, width, padL = 0, padR = 0) {
  const totalWidth = isFiniteNumber(width) ? width : 0;
  const plotWidth = totalWidth - padL - padR;
  const start = win && isFiniteNumber(win.start) ? win.start : 0;
  const duration = win && isFiniteNumber(win.duration) && win.duration > 0 ? win.duration : MIN_WINDOW_S;
  if (!(plotWidth > 0)) return start;
  const ratio = clampNumber(((isFiniteNumber(px) ? px : padL) - padL) / plotWidth, 0, 1);
  return start + ratio * duration;
}

/** 数值 → 绘图区像素 y（y0 在下、y1 在上，与 SVG 坐标一致）。 */
export function valueToY(value, lo, hi, height, padT = 0, padB = 0) {
  const totalHeight = isFiniteNumber(height) ? height : 0;
  const plotHeight = totalHeight - padT - padB;
  if (!(plotHeight > 0)) return padT;
  const span = isFiniteNumber(hi) && isFiniteNumber(lo) ? hi - lo : 0;
  if (!(span > 0)) return padT + plotHeight / 2;
  const v = isFiniteNumber(value) ? value : lo;
  return padT + (1 - (v - lo) / span) * plotHeight;
}

/** 绘图区像素 y → 数值；把鼠标位置夹到绘图区内。 */
export function yToValue(py, lo, hi, height, padT = 0, padB = 0) {
  const totalHeight = isFiniteNumber(height) ? height : 0;
  const plotHeight = totalHeight - padT - padB;
  const low = isFiniteNumber(lo) ? lo : -1;
  const high = isFiniteNumber(hi) ? hi : 1;
  const span = high - low;
  if (!(plotHeight > 0)) return high;
  if (!(span > 0)) return high;
  const ratio = clampNumber(((isFiniteNumber(py) ? py : padT) - padT) / plotHeight, 0, 1);
  return high - ratio * span;
}

/**
 * 以某个数值为锚缩放 Y 范围（Ctrl+滚轮）。
 * 缩放前后锚点数值在绘图区中的相对位置不变；跨度夹到 baseSpan*[minRatio, maxRatio]。
 * @param {{lo:number,hi:number}} range
 * @param {number} anchorValue
 * @param {number} factor
 * @param {number} baseSpan 该轨默认跨度（y1-y0）
 * @param {{minRatio?:number,maxRatio?:number}} [options]
 * @returns {{lo:number,hi:number}}
 */
export function zoomRangeAt(range, anchorValue, factor, baseSpan, options = {}) {
  const lo0 = range && isFiniteNumber(range.lo) ? range.lo : -1;
  const hi0 = range && isFiniteNumber(range.hi) ? range.hi : 1;
  const span = hi0 - lo0;
  if (!(span > 0)) return { lo: lo0 - 0.5, hi: lo0 + 0.5 };
  const base = isFiniteNumber(baseSpan) && baseSpan > 0 ? baseSpan : span;
  const minRatio = isFiniteNumber(options.minRatio) && options.minRatio > 0 ? options.minRatio : 0.05;
  const maxRatio = isFiniteNumber(options.maxRatio) && options.maxRatio > 0 ? options.maxRatio : 8;
  const f = isFiniteNumber(factor) && factor > 0 ? factor : 1;
  const nextSpan = clampNumber(span * f, base * minRatio, base * maxRatio);
  const anchor = isFiniteNumber(anchorValue) ? anchorValue : (lo0 + hi0) / 2;
  const hi = anchor + (hi0 - anchor) * (nextSpan / span);
  return { lo: hi - nextSpan, hi };
}

/**
 * 可见区间内多个序列的数值极值（跳过 NaN/Infinity）；无有效值时返回 null。
 * 供「自动范围」按钮使用。
 * @param {Array<ArrayLike<number>>} seriesList
 * @param {number} i0 @param {number} i1
 * @returns {{lo:number,hi:number}|null}
 */
export function visibleExtent(seriesList, i0, i1) {
  const list = Array.isArray(seriesList) ? seriesList : [];
  const start = isFiniteNumber(i0) ? Math.max(0, Math.floor(i0)) : 0;
  const requestedEnd = isFiniteNumber(i1) ? Math.floor(i1) : 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (const data of list) {
    if (!data || typeof data.length !== 'number') continue;
    const end = Math.min(requestedEnd, data.length);
    for (let i = start; i < end; i += 1) {
      const value = data[i];
      if (!isFiniteNumber(value)) continue;
      if (value < lo) lo = value;
      if (value > hi) hi = value;
    }
  }
  return hi >= lo ? { lo, hi } : null;
}

/**
 * 坐标轴刻度步长：随视窗时长变化（已批准原型阈值 + 更短视窗细分，避免 0.02 s 窗只剩一个刻度）。
 * @param {number} duration 秒
 * @returns {number} 秒
 */
export function axisTickStep(duration) {
  const d = isFiniteNumber(duration) && duration > 0 ? duration : MIN_WINDOW_S;
  if (d <= 0.02) return 0.005;
  if (d <= 0.05) return 0.01;
  if (d <= 0.1) return 0.02;
  if (d <= 0.2) return 0.05;
  if (d <= 0.5) return 0.1;
  if (d <= 2) return 0.5;
  if (d <= 5) return 1;
  if (d <= 15) return 2;
  if (d <= 35) return 5;
  return 10;
}

/**
 * 视窗内落在刻度上的时间点（升序，含端点容差）。
 * @param {number} start 秒
 * @param {number} duration 秒
 * @param {number} step 秒
 * @returns {number[]}
 */
export function axisTicks(start, duration, step) {
  const s = isFiniteNumber(step) && step > 0 ? step : 1;
  const t0 = isFiniteNumber(start) ? start : 0;
  const d = isFiniteNumber(duration) && duration > 0 ? duration : MIN_WINDOW_S;
  const end = t0 + d;
  const first = Math.ceil(t0 / s - 1e-9);
  const last = Math.floor(end / s + 1e-9);
  const ticks = [];
  for (let k = first; k <= last; k += 1) {
    ticks.push(Math.round(k * s * 1e6) / 1e6);
  }
  return ticks;
}

/**
 * Y 轴「圆整」刻度：步长取 1 / 2 / 2.5 / 5 × 10^n，返回落在 [lo, hi] 内的刻度值。
 * 目的：仪器类界面用整步长（如 0/20/40）而不是 range/4 得到的 46/34/22/10/-2。
 */
export function niceTicks(lo, hi, maxTicks = 4) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || !(hi > lo)) return [];
  const target = Math.max(2, Math.min(10, Math.floor(maxTicks)));
  const rawStep = (hi - lo) / target;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;
  const niceNormalized = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  const step = niceNormalized * magnitude;
  const first = Math.ceil(lo / step - 1e-9) * step;
  const ticks = [];
  for (let value = first; value <= hi + step * 1e-9; value += step) {
    ticks.push(Number(value.toFixed(10)));
    if (ticks.length > 20) break;
  }
  return ticks;
}

/** 刻度标签：按步长决定有效位，去掉无意义尾零（20 而非 20.0）。 */
export function niceTickLabel(value, step) {
  if (!Number.isFinite(value)) return '—';
  const absStep = Math.abs(Number.isFinite(step) && step !== 0 ? step : 1);
  const digits = absStep >= 1
    ? (Number.isInteger(absStep) ? 0 : 1)
    : Math.min(4, Math.ceil(-Math.log10(absStep)) + 1);
  return String(Number(value.toFixed(digits)));
}

/**
 * 键盘移动游标（T1/T2）：保持 T1 < T2（最小间隔 minGapS），夹取到 0..durationS。
 * which='t1' 时 T1 不得越过 T2-gap；which='t2' 时 T2 不得越过 T1+gap。
 */
export function moveCursor(cursors, which, deltaS, durationS, minGapS = 0.001) {
  const total = Number.isFinite(durationS) && durationS > 0 ? durationS : 60;
  const gap = Number.isFinite(minGapS) && minGapS > 0 ? minGapS : 0.001;
  const round = (value) => Math.round(value * 1e6) / 1e6; // 避免 0.1 步进的浮点尾差
  const t1 = Number.isFinite(cursors && cursors.t1) ? clampNumber(cursors.t1, 0, total) : 0;
  const t2 = Number.isFinite(cursors && cursors.t2) ? clampNumber(cursors.t2, 0, total) : total;
  const delta = Number.isFinite(deltaS) ? deltaS : 0;
  if (which === 't1') {
    const upper = Math.max(0, Math.min(total, t2 - gap));
    return { t1: round(clampNumber(t1 + delta, 0, upper)), t2: round(t2) };
  }
  const lower = Math.min(total, Math.max(0, t1 + gap));
  return { t1: round(t1), t2: round(clampNumber(t2 + delta, lower, total)) };
}
