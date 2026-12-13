/**
 * scope-math.js 单元测试（node:test + node:assert，零依赖）。
 *
 * 运行（在 apps/frontend 下）：
 *   node --test tests/scope-math.test.mjs
 *
 * 覆盖 CONTRACT.md / design-system §5 的显示语义红线：
 * - 抽稀步长上限 <= MAX_STRIDE（10 < 最小缺口宽 41 样本）；
 * - 缺口把序列切成多段且段边界精确等于缺口边界（缺口宽 41 样本仍然可见）；
 * - 视窗夹取（0 / 60 s 端、最小 / 最大时长、零时长）；
 * - 滚轮缩放锚定后鼠标处时间不变；
 * - 轴刻度步长随窗口时长变化。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_STRIDE,
  MAX_WINDOW_S,
  MIN_WINDOW_S,
  TARGET_POINTS,
  axisTickStep,
  axisTicks,
  clampWindow,
  decimateIndices,
  niceTickLabel,
  niceTicks,
  normalizeWindow,
  sampleRange,
  selectStride,
  splitByGaps,
  timeToX,
  visibleExtent,
  xToTime,
  yToValue,
  zoomRangeAt,
  zoomWindowAt,
} from '../src/views/workbench/scope-math.js';

/** 与原型一致的两处缺口：[i0, i1) 样本索引区间。 */
const GAPS = [
  [900, 951],
  [30500, 30541],
];

test('抽稀步长：始终落在 [1, MAX_STRIDE]，可见样本越多步长越大', () => {
  assert.equal(selectStride(0, 0), 1);
  assert.equal(selectStride(0, 1), 1);
  assert.equal(selectStride(0, 2000), 1); // 2 s 视窗 @ 1 kHz
  assert.equal(selectStride(0, 60000), MAX_STRIDE); // 60 s 视窗 @ 1 kHz
  assert.equal(selectStride(0, 60000), 10);

  // 扫描不同视窗长度：步长永不超过 10、永不低于 1。
  for (const count of [1, 10, 3999, 4000, 4001, 8000, 20000, 60000, 600000]) {
    const stride = selectStride(0, count);
    assert.ok(stride >= 1, `stride(${count}) 应 >= 1`);
    assert.ok(stride <= MAX_STRIDE, `stride(${count}) 应 <= ${MAX_STRIDE}，实际 ${stride}`);
    assert.ok(Number.isInteger(stride));
  }

  // 目标点数可配置，但仍受上限约束。
  assert.equal(selectStride(0, 60000, { targetPoints: 100 }), MAX_STRIDE);
  assert.equal(selectStride(0, 60000, { maxStride: 4 }), 4);
  assert.equal(selectStride(0, 60000, { targetPoints: TARGET_POINTS }), MAX_STRIDE);
});

test('抽稀保峰：stride=10 时 1 个样本宽的已知尖峰不被吞掉', () => {
  const length = 60000;
  const data = new Float64Array(length); // 全 0
  const spikeIndex = 1500; // 原型 fv[1500] = 9.6
  data[spikeIndex] = 9.6;

  const stride = selectStride(0, length);
  assert.equal(stride, MAX_STRIDE);
  const indices = decimateIndices(data, 0, length, stride);

  assert.ok(indices.includes(spikeIndex), `抽稀索引必须包含尖峰样本 ${spikeIndex}`);
  assert.equal(data[indices.find((i) => i === spikeIndex)], 9.6);
  assert.equal(Math.max(...indices.map((i) => data[i])), 9.6);

  // 索引严格升序、无重复；点数受控（每个桶最多 3 个索引）。
  for (let k = 1; k < indices.length; k += 1) {
    assert.ok(indices[k] > indices[k - 1], '抽稀索引必须严格升序');
  }
  assert.ok(indices.length <= Math.ceil(length / stride) * 3 + 3);
});

test('缺口分段：把序列切成多段，段边界精确等于缺口边界', () => {
  const segments = splitByGaps(GAPS, 0, 60000);
  assert.deepEqual(segments, [
    [0, 900],
    [951, 30500],
    [30541, 60000],
  ]);

  // 缺口宽 41 样本必须仍然可见：分段边界之间正好留出完整的缺口区间。
  assert.equal(segments[1][0] - segments[0][1], 951 - 900);
  assert.equal(segments[2][0] - segments[1][1], 30541 - 30500);
  assert.equal(GAPS[1][1] - GAPS[1][0], 41);

  // 任何分段的内部都不包含缺口样本。
  for (const [gapStart, gapEnd] of GAPS) {
    for (const [segStart, segEnd] of segments) {
      const overlaps = segStart < gapEnd && gapStart < segEnd;
      assert.equal(overlaps, false, `分段 [${segStart},${segEnd}) 不得覆盖缺口 [${gapStart},${gapEnd})`);
    }
  }

  // 抽稀不影响分段：对真实 stride 之后的每个分段做抽稀，抽稀索引仍只落在段内，
  // 缺口区间（断线处）永远不会被抽稀索引覆盖（断线语义与显示分辨率解耦）。
  const data = new Float64Array(60000);
  const stride = selectStride(0, 60000);
  for (const [segStart, segEnd] of segments) {
    const indices = decimateIndices(data, segStart, segEnd, stride);
    assert.ok(indices.length > 0);
    assert.equal(indices[0], segStart);
    for (const index of indices) {
      assert.ok(index >= segStart && index < segEnd, '抽稀索引不得跨出分段');
      for (const [gapStart, gapEnd] of GAPS) {
        assert.equal(index >= gapStart && index < gapEnd, false, '抽稀索引不得落在缺口内');
      }
    }
  }
});

test('缺口分段：视窗部分覆盖 / 完全落在缺口内 / 无缺口', () => {
  // 视窗横跨缺口尾部：只返回缺口之后的段。
  assert.deepEqual(splitByGaps(GAPS, 30520, 30600), [[30541, 30600]]);
  // 视窗横跨缺口头部：只返回缺口之前的段。
  assert.deepEqual(splitByGaps(GAPS, 30400, 30520), [[30400, 30500]]);
  // 视窗完全落在缺口内：没有可绘制的样本段。
  assert.deepEqual(splitByGaps(GAPS, 30505, 30535), []);
  // 视窗在缺口之前：单段。
  assert.deepEqual(splitByGaps(GAPS, 0, 100), [[0, 100]]);
  // 无缺口 / 非法输入。
  assert.deepEqual(splitByGaps([], 10, 20), [[10, 20]]);
  assert.deepEqual(splitByGaps(undefined, 10, 20), [[10, 20]]);
  assert.deepEqual(splitByGaps(GAPS, 20, 20), []);
  assert.deepEqual(splitByGaps(GAPS, 30, 10), []);
});

test('缺口分段：重叠 / 乱序缺口仍按并集切分', () => {
  const segments = splitByGaps([[930, 960], [900, 951]], 0, 1000);
  assert.deepEqual(segments, [
    [0, 900],
    [960, 1000],
  ]);
});

test('视窗夹取：0 / 60 s 端与时长上下限', () => {
  // 起点越界。
  assert.deepEqual(clampWindow(-5, 2, 60), { start: 0, duration: 2 });
  assert.deepEqual(clampWindow(59, 2, 60), { start: 58, duration: 2 });
  assert.deepEqual(clampWindow(60, 2, 60), { start: 58, duration: 2 });

  // 时长下限：零/负/NaN 时长都退回 MIN_WINDOW_S。
  assert.deepEqual(clampWindow(0, 0, 60), { start: 0, duration: MIN_WINDOW_S });
  assert.deepEqual(clampWindow(0, -1, 60), { start: 0, duration: MIN_WINDOW_S });
  assert.deepEqual(clampWindow(0, Number.NaN, 60), { start: 0, duration: MIN_WINDOW_S });

  // 时长上限：不许超过会话时长与 MAX_WINDOW_S。
  const whole = clampWindow(0, 120, 60);
  assert.deepEqual(whole, { start: 0, duration: 60 });
  assert.equal(whole.duration, MAX_WINDOW_S);
  assert.deepEqual(clampWindow(10, 60, 60), { start: 0, duration: 60 });

  // 边界恰好贴到 60 s 末缘。
  const atEnd = clampWindow(58, 2, 60);
  assert.equal(atEnd.start + atEnd.duration, 60);

  // 非法输入不抛错。
  assert.deepEqual(normalizeWindow(undefined, 60), { start: 0, duration: MIN_WINDOW_S });
  assert.deepEqual(normalizeWindow({ start: Number.NaN, duration: Number.NaN }, 60), {
    start: 0,
    duration: MIN_WINDOW_S,
  });
});

test('视窗缩放锚定：鼠标处时间在缩放前后不变', () => {
  const width = 1000;
  const total = 60;
  const before = { start: 10, duration: 10 };
  const anchorTime = 15; // 视窗内 50% 处
  const anchorX = timeToX(anchorTime, before, width, 44, 8);

  for (const factor of [0.8, 0.5, 0.25, 1.25, 2]) {
    const after = zoomWindowAt(before, anchorTime, factor, total);
    const timeAtAnchorX = xToTime(anchorX, after, width, 44, 8);
    assert.ok(
      Math.abs(timeAtAnchorX - anchorTime) < 1e-9,
      `factor=${factor} 锚点时间应保持 ${anchorTime}，实际 ${timeAtAnchorX}`,
    );
    // 缩放比例正确（未触发夹取时）。
    const expected = Math.min(60, Math.max(MIN_WINDOW_S, before.duration * factor));
    assert.ok(Math.abs(after.duration - expected) < 1e-9);
  }

  // 极值缩放：时长夹到 [0.02, 60]。
  const zoomedIn = zoomWindowAt(before, anchorTime, 0.0001, total);
  assert.equal(zoomedIn.duration, MIN_WINDOW_S);
  const zoomedOut = zoomWindowAt(before, anchorTime, 1000, total);
  assert.equal(zoomedOut.duration, MAX_WINDOW_S);
  assert.ok(zoomedOut.start >= 0 && zoomedOut.start + zoomedOut.duration <= total + 1e-9);

  // 缩放后仍能通过时间↔像素往返恢复锚点。
  const after = zoomWindowAt(before, anchorTime, 0.5, total);
  assert.ok(Math.abs(xToTime(timeToX(anchorTime, after, width, 44, 8), after, width, 44, 8) - anchorTime) < 1e-9);
});

test('轴刻度步长随视窗时长变化，刻度落在视窗内并按步长排列', () => {
  const durations = [0.02, 0.05, 0.1, 0.2, 0.5, 2, 5, 15, 35, 60];
  const steps = durations.map((d) => axisTickStep(d));

  // 原型阈值上的关键取值。
  assert.equal(axisTickStep(2), 0.5);
  assert.equal(axisTickStep(5), 1);
  assert.equal(axisTickStep(20), 5);
  assert.equal(axisTickStep(60), 10);

  // 步长随时长单调不减。
  for (let k = 1; k < steps.length; k += 1) {
    assert.ok(steps[k] >= steps[k - 1], `step(${durations[k]}) 应不小于 step(${durations[k - 1]})`);
  }
  // 至少存在一次“窗口越大、步长越粗”的变化。
  assert.ok(axisTickStep(60) > axisTickStep(2));

  // 刻度必须落在 [start, start+duration] 内，相邻间隔等于步长，且至少有一个刻度。
  const start = 0.4;
  const duration = 2;
  const step = axisTickStep(duration);
  const ticks = axisTicks(start, duration, step);
  assert.ok(ticks.length >= 1);
  for (const tick of ticks) {
    assert.ok(tick >= start - 1e-9 && tick <= start + duration + 1e-9, `刻度 ${tick} 越界`);
  }
  for (let k = 1; k < ticks.length; k += 1) {
    assert.ok(Math.abs(ticks[k] - ticks[k - 1] - step) < 1e-9, '相邻刻度间隔应等于步长');
  }
  // 浮点噪声不应泄漏到标签值。
  for (const tick of axisTicks(0, 1, 0.1)) {
    assert.equal(tick, Math.round(tick * 1e6) / 1e6);
  }
});

test('时间↔像素映射与数值↔像素映射往返一致', () => {
  const win = { start: 0.4, duration: 2 };
  const width = 800;
  for (const time of [0.4, 0.9, 1.2, 2.4]) {
    const x = timeToX(time, win, width, 44, 8);
    assert.ok(Math.abs(xToTime(x, win, width, 44, 8) - time) < 1e-9);
  }
  // 绘图区左/右内边距。
  assert.equal(timeToX(win.start, win, width, 44, 8), 44);
  assert.equal(timeToX(win.start + win.duration, win, width, 44, 8), width - 8);

  // 鼠标位置超出绘图区时夹到端点（交互语义）。
  assert.equal(xToTime(-100, win, width, 44, 8), win.start);
  assert.equal(xToTime(10_000, win, width, 44, 8), win.start + win.duration);

  // Y 映射：y1 在上、y0 在下。
  assert.equal(yToValue(6, -8, 10, 100, 6, 6), 10);
  assert.equal(yToValue(94, -8, 10, 100, 6, 6), -8);
  const midValue = yToValue(6 + 44, -8, 10, 100, 6, 6);
  assert.ok(Math.abs(midValue - 1) < 1e-9); // 跨度 18 的中点 = 1
});

test('Y 轴锚定缩放：锚点数值位置不变，跨度夹到基准跨度的 [5%, 800%]', () => {
  const range = { lo: -8, hi: 10 };
  const baseSpan = 18;
  const anchor = 1; // 跨度中点
  for (const factor of [0.85, 1 / 0.85]) {
    const next = zoomRangeAt(range, anchor, factor, baseSpan);
    const oldRatio = (anchor - range.lo) / (range.hi - range.lo);
    const newRatio = (anchor - next.lo) / (next.hi - next.lo);
    assert.ok(Math.abs(oldRatio - newRatio) < 1e-9, '锚点数值在视图中的相对位置不变');
  }
  const minZoom = zoomRangeAt(range, anchor, 1e-9, baseSpan);
  assert.ok(Math.abs((minZoom.hi - minZoom.lo) - baseSpan * 0.05) < 1e-9);
  const maxZoom = zoomRangeAt(range, anchor, 1e9, baseSpan);
  assert.ok(Math.abs((maxZoom.hi - maxZoom.lo) - baseSpan * 8) < 1e-9);
});

test('可见区间样本范围与极值扫描（自动范围）', () => {
  const range = sampleRange({ start: 0.4, duration: 2 }, 1000, 60);
  assert.deepEqual(range, { i0: 400, i1: 2400, totalSamples: 60000 });

  const end = sampleRange({ start: 58, duration: 2 }, 1000, 60);
  assert.deepEqual(end, { i0: 58000, i1: 60000, totalSamples: 60000 });

  const dataA = new Float64Array(100);
  dataA[10] = -3;
  dataA[20] = 7;
  dataA[30] = Number.NaN;
  const extent = visibleExtent([dataA], 0, 100);
  assert.deepEqual(extent, { lo: -3, hi: 7 });
  // 全为 NaN（无有效样本）时无范围可算，返回 null（不得用 0 冒充）。
  const onlyNaNs = new Float64Array(10);
  onlyNaNs.fill(Number.NaN);
  assert.equal(visibleExtent([onlyNaNs], 0, 10), null);
  assert.equal(visibleExtent([], 0, 10), null);
  // 常量序列是有效范围（起点为零不是 NaN）。
  assert.deepEqual(visibleExtent([new Float64Array(10)], 0, 10), { lo: 0, hi: 0 });
});

// ── Y 轴圆整刻度（2026-12-12 可读性修复） ──────────────────────────────
test('niceTicks: 位置轨 -2..46 得到整步长刻度（0/20/40 类）', () => {
  const ticks = niceTicks(-2, 46, 4);
  assert.ok(ticks.length >= 2 && ticks.length <= 6, `ticks=${ticks}`);
  assert.ok(ticks.includes(0), `刻度必须包含 0：${ticks}`);
  const step = ticks[1] - ticks[0];
  assert.ok([1, 2, 2.5, 5, 10, 20, 25, 50].some((v) => Math.abs(step - v) < 1e-9), `步长应圆整：${step}`);
  assert.ok(ticks.every((v, i) => i === 0 || Math.abs((v - ticks[i - 1]) - step) < 1e-9));
});

test('niceTicks: 速度轨 -8..10 与电流轨 -6..6 步长圆整且落在范围内', () => {
  for (const [lo, hi] of [[-8, 10], [-6, 6], [0, 1], [0.001, 0.005]]) {
    const ticks = niceTicks(lo, hi, 4);
    assert.ok(ticks.length > 0, `range ${lo}..${hi} 应有刻度`);
    assert.ok(ticks.every((v) => v >= lo - 1e-9 && v <= hi + 1e-9), `${lo}..${hi} 刻度越界：${ticks}`);
  }
});

test('niceTickLabel: 整步长不带尾零，小数步长保留有效位', () => {
  assert.equal(niceTickLabel(20, 20), '20');
  assert.equal(niceTickLabel(0, 20), '0');
  assert.equal(niceTickLabel(0.5, 0.5), '0.5');
  assert.equal(niceTickLabel(-2.5, 2.5), '-2.5');
  assert.equal(niceTickLabel(NaN, 1), '—');
});
