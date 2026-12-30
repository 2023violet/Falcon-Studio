import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildTelemetry,
  SAMPLE_COUNT,
  SAMPLE_RATE_HZ,
  DURATION_S,
  GAP_RANGES,
  SPIKE_SAMPLE_INDEX,
  isGapIndex,
  gapRangeAt,
  contiguousSegments,
} from '../src/session/telemetry.js';
import { createMockSession } from '../src/session/mock-session.js';

test('遥测会话口径：60 s @ 1 kHz，5 通道，3 轨', () => {
  const t = buildTelemetry();
  assert.equal(t.sampleRateHz, 1000);
  assert.equal(t.durationS, 60);
  assert.equal(t.sampleCount, 60000);
  assert.equal(SAMPLE_COUNT, 60000);
  assert.equal(SAMPLE_RATE_HZ * DURATION_S, SAMPLE_COUNT);
  assert.equal(t.channels.length, 5);
  assert.equal(t.tracks.length, 3);
  for (const channel of t.channels) {
    assert.equal(t.series[channel.id].length, SAMPLE_COUNT, `series ${channel.id} 长度`);
    assert.ok(t.tracks.some((track) => track.id === channel.trackId), `轨道 ${channel.trackId} 必须存在`);
  }
});

test('确定性：同一输入两次生成结果完全一致', () => {
  const a = buildTelemetry();
  const b = buildTelemetry();
  for (const id of Object.keys(a.series)) {
    assert.deepEqual(Array.from(a.series[id].slice(0, 5000)), Array.from(b.series[id].slice(0, 5000)), id);
  }
});

test('已知缺口与尖峰被注入且可诊断', () => {
  const t = buildTelemetry();
  assert.deepEqual(t.gaps, [[900, 951], [30500, 30541]]);
  assert.equal(isGapIndex(900), true);
  assert.equal(isGapIndex(951), false);
  assert.deepEqual(gapRangeAt(30520), [30500, 30541]);
  assert.equal(gapRangeAt(0), null);
  assert.equal(t.series['vel.feedback'][SPIKE_SAMPLE_INDEX], 9.6);
});

test('缺口把序列切成连续段（渲染必须断线）', () => {
  const segments = contiguousSegments(0, 40000);
  assert.equal(segments.length, 3);
  assert.deepEqual(segments[0], { i0: 0, i1: 900 });
  assert.deepEqual(segments[1], { i0: 951, i1: 30500 });
  assert.deepEqual(segments[2], { i0: 30541, i1: 40000 });
  // 段之间不重叠、递增
  for (let i = 1; i < segments.length; i++) {
    assert.ok(segments[i].i0 > segments[i - 1].i1);
  }
});

test('Mock 会话初始态与来源标注（不得冒充 Virtual Motor / Replay）', () => {
  const session = createMockSession();
  try {
    const s = session.getState();
    assert.equal(session.source.kind, 'mock');
    assert.equal(session.source.simulated, true);
    assert.equal(s.transport.status, 'open');
    assert.equal(s.device.status, 'identified');
    assert.equal(s.device.identity.protocolVersion, 1);
    assert.equal(s.device.identity.firmware, '0.1.0');
    assert.equal(s.device.capabilities.raw, '63 + 64 + 128');
    assert.equal(s.device.capabilities.bits.length, 8);
    assert.equal(s.device.gates.layers.length, 3);
    assert.equal(s.control.enabled, false);
    assert.equal(s.device.gates.inhibitConfirmed, true);
    assert.equal(s.generation, 2);
  } finally {
    session.dispose();
  }
});

test('STOP / 设备级动作在 Mock 下如实拒绝，不伪造成功', () => {
  const session = createMockSession();
  try {
    assert.equal(session.commands.stop().accepted, false);
    assert.equal(session.commands.stop().reasonKey, 'mockStopNoTransport');
    assert.equal(session.commands.clearFault().accepted, false);
    assert.equal(session.commands.saveZero().accepted, false);
    const sent = session.commands.sendSetpoint({ position: 0, velocity: 1, kp: 10, kd: 1, torque: 0 });
    assert.equal(sent.mock, true);
    assert.equal(sent.accepted, true);
  } finally {
    session.dispose();
  }
});

test('使能切换驱动门禁与 INHIBIT（参数写入门槛的数据源）', () => {
  const session = createMockSession();
  try {
    const enabled = session.commands.setEnabled(true);
    assert.equal(enabled.accepted, true);
    const s = session.getState();
    assert.equal(s.control.enabled, true);
    assert.equal(s.device.gates.inhibitConfirmed, false);
    assert.equal(s.device.gates.layers.find((l) => l.id === 'enable').ok, true);

    const disabled = session.commands.setEnabled(false);
    assert.equal(disabled.accepted, true);
    assert.equal(session.getState().device.gates.inhibitConfirmed, true);
  } finally {
    session.dispose();
  }
});

test('暂停只停显示跟随，不停止采集/记录（playhead 继续推进）', async () => {
  const session = createMockSession();
  try {
    session.commands.setRecording(true);
    assert.equal(session.getState().recording.status, 'recording');
    session.commands.setPaused(true);
    const before = session.getState().data.playheadS;
    await new Promise((resolve) => setTimeout(resolve, 350));
    const after = session.getState().data.playheadS;
    assert.equal(session.getState().control.paused, true);
    assert.ok(after > before, `暂停时采集应继续：${before} → ${after}`);
    assert.equal(session.getState().recording.status, 'recording');
    session.commands.setPaused(false);
    session.commands.setRecording(false);
    assert.equal(session.getState().recording.status, 'idle');
  } finally {
    session.dispose();
  }
});

test('断开后命令被拒绝，重连产生新连接世代（不自动恢复）', async () => {
  const session = createMockSession();
  try {
    const genBefore = session.getState().generation;
    session.commands.disconnect();
    const off = session.getState();
    assert.equal(off.transport.status, 'closed');
    assert.equal(off.device.status, 'unidentified');
    assert.equal(session.commands.setMode('vel').accepted, false);
    assert.equal(session.commands.setEnabled(true).reasonKey, 'noTransport');

    const pending = session.commands.connect();
    assert.equal(pending.pending, true);
    assert.equal(session.getState().transport.status, 'opening');
    assert.equal(session.getState().device.status, 'handshaking');
    await new Promise((resolve) => setTimeout(resolve, 650));
    const on = session.getState();
    assert.equal(on.transport.status, 'open');
    assert.equal(on.device.status, 'identified');
    assert.equal(on.generation, genBefore + 1);
    assert.equal(on.control.enabled, false); // 重连不恢复运动/使能
  } finally {
    session.dispose();
  }
});
