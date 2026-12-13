/** 确定性合成遥测（Mock，仅呈现与交互演示，不连接任何真实设备）。
 *
 *  来源与口径：与已批准原型 docs/product/design-01c2/workbench-b-split.html 的合成会话 v4 一致
 *  （60 s @ 1 kHz、多段速度阶跃、一阶滞后反馈、积分位置、边沿电流、双缺口、1.5 s 单点尖峰）。
 *  缺口与尖峰是**故意注入**的：用于验证「不跨缺口连线」「抽稀不吞极值」两条红线。
 *  这不是设备实测数据，也不是 Virtual Motor 的 wire 协议数据；UI 必须显式标注 Mock · 仿真。
 */

export const SAMPLE_RATE_HZ = 1000;
export const DURATION_S = 60;
export const SAMPLE_COUNT = SAMPLE_RATE_HZ * DURATION_S;

/** 已知数据缺口：样本索引区间 [i0, i1) 表示该区间数据缺失（0.900–0.951 s、30.500–30.541 s）。 */
export const GAP_RANGES = Object.freeze([
  Object.freeze([900, 951]),
  Object.freeze([30500, 30541]),
]);

/** 1.5 s 处的单点尖峰（9.6 rad/s）：显示抽稀不得吞掉它。 */
export const SPIKE_SAMPLE_INDEX = 1500;

/** 速度目标多段阶跃（确定性，覆盖整个 60 s 会话） */
const VELOCITY_SEGMENTS = Object.freeze([
  [0, 0], [0.6, 6], [2, -4], [3.2, 3], [4.4, 0], [5.6, -2], [7, 4], [8.5, 0],
  [10, 5], [12, -6], [14, 2], [16, 0], [18, 4], [20, -3], [22, 0], [24, 6],
  [26, -4], [28, 2], [30, 0], [32, 5], [34, -2], [36, 0], [38, 3], [40, -5],
  [42, 1], [44, 0], [46, 4], [48, -2], [50, 0], [52, 6], [54, -3], [56, 0],
  [58, 2], [60, 0],
]);

/** 波形分轨：同一量纲才可同轨比较（PRD SCO-01）；y0/y1 为初始视窗，可由用户按轨缩放。 */
export const TELEMETRY_TRACKS = Object.freeze([
  Object.freeze({ id: 'pos', labelKey: 'trPos', unit: 'rad', y0: -2, y1: 46 }),
  Object.freeze({ id: 'vel', labelKey: 'trVel', unit: 'rad/s', y0: -8, y1: 10 }),
  Object.freeze({ id: 'iq', labelKey: 'trIq', unit: 'A', y0: -6, y1: 6 }),
]);

/** 通道字典：id 稳定；target/feedback/measured 为角色标签，颜色只用于区分线，不单独承载语义。 */
export const TELEMETRY_CHANNELS = Object.freeze([
  Object.freeze({ id: 'pos.measured', trackId: 'pos', labelKey: 'measured', unit: 'rad', colorToken: '--t2' }),
  Object.freeze({ id: 'vel.target', trackId: 'vel', labelKey: 'target', unit: 'rad/s', colorToken: '--t1' }),
  Object.freeze({ id: 'vel.feedback', trackId: 'vel', labelKey: 'feedback', unit: 'rad/s', colorToken: '--t2' }),
  Object.freeze({ id: 'iq.target', trackId: 'iq', labelKey: 'target', unit: 'A', colorToken: '--t1' }),
  Object.freeze({ id: 'iq.measured', trackId: 'iq', labelKey: 'measured', unit: 'A', colorToken: '--t2' }),
]);

function velocityTargetAtIndex(index) {
  const t = index / SAMPLE_RATE_HZ;
  let v = VELOCITY_SEGMENTS[0][1];
  for (let k = 0; k < VELOCITY_SEGMENTS.length - 1; k++) {
    if (t >= VELOCITY_SEGMENTS[k][0] && t < VELOCITY_SEGMENTS[k + 1][0]) {
      v = VELOCITY_SEGMENTS[k][1];
      break;
    }
  }
  if (t >= VELOCITY_SEGMENTS[VELOCITY_SEGMENTS.length - 1][0]) {
    v = VELOCITY_SEGMENTS[VELOCITY_SEGMENTS.length - 1][1];
  }
  return v;
}

/** 生成全部通道数组（Float64Array，60000 点/通道）。同一输入每次结果完全一致。 */
export function buildTelemetry() {
  const n = SAMPLE_COUNT;

  const velTarget = new Float64Array(n);
  for (let i = 0; i < n; i++) velTarget[i] = velocityTargetAtIndex(i);

  const velFeedback = new Float64Array(n);
  {
    const k = 1 - Math.exp(-(1 / SAMPLE_RATE_HZ) / 0.11);
    let v = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE_HZ;
      v += (velTarget[i] - v) * k;
      const ringing = t > 1.2 && t < 1.25 ? Math.sin((t - 1.2) * 90) * 0.5 : 0;
      velFeedback[i] = v + Math.sin(i * 0.113) * 0.06 + ringing;
    }
    velFeedback[SPIKE_SAMPLE_INDEX] = 9.6; // 注入单点尖峰
  }

  const posMeasured = new Float64Array(n);
  {
    let p = 0;
    for (let i = 0; i < n; i++) {
      posMeasured[i] = p;
      p += velFeedback[i] / SAMPLE_RATE_HZ;
    }
  }

  // 电流目标：仅在速度目标阶跃边沿出现脉冲（与原型公式一致）
  const edges = [];
  for (let k = 0; k < VELOCITY_SEGMENTS.length - 1; k++) {
    const dv = VELOCITY_SEGMENTS[k + 1][1] - VELOCITY_SEGMENTS[k][1];
    if (dv !== 0) edges.push([VELOCITY_SEGMENTS[k + 1][0], dv]);
  }

  const iqTarget = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE_HZ;
    let q = 0.25;
    for (const [edgeT, dv] of edges) {
      if (t >= edgeT - 0.02 && t < edgeT + 0.13) q += dv * 0.42;
    }
    iqTarget[i] = Math.max(-5, Math.min(5, q));
  }

  const iqMeasured = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    iqMeasured[i] = iqTarget[i] + Math.sin(i * 0.9) * 0.05 + Math.sin(i * 0.37) * 0.07;
  }

  return {
    sampleRateHz: SAMPLE_RATE_HZ,
    durationS: DURATION_S,
    sampleCount: n,
    gaps: GAP_RANGES,
    spikeIndex: SPIKE_SAMPLE_INDEX,
    tracks: TELEMETRY_TRACKS,
    channels: TELEMETRY_CHANNELS,
    series: {
      'pos.measured': posMeasured,
      'vel.target': velTarget,
      'vel.feedback': velFeedback,
      'iq.target': iqTarget,
      'iq.measured': iqMeasured,
    },
  };
}

/** 样本索引是否落在已知缺口内（[i0, i1)）。 */
export function isGapIndex(index) {
  return GAP_RANGES.some(([a, b]) => index >= a && index < b);
}

/** 返回覆盖该索引的缺口区间，无缺口返回 null。 */
export function gapRangeAt(index) {
  return GAP_RANGES.find(([a, b]) => index >= a && index < b) ?? null;
}

/** 序列中的连续段（以缺口切分）：[{i0,i1}]，用于断线渲染与测量拒绝。 */
export function contiguousSegments(start = 0, end = SAMPLE_COUNT) {
  const segments = [];
  let cursor = start;
  for (const [g0, g1] of GAP_RANGES) {
    const a = Math.max(start, g0);
    const b = Math.min(end, g1);
    if (b <= a) continue;
    if (a > cursor) segments.push({ i0: cursor, i1: a });
    cursor = Math.max(cursor, b);
  }
  if (cursor < end) segments.push({ i0: cursor, i1: end });
  return segments;
}
