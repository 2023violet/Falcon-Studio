/**
 * mock-session 事件/记录契约测试（CONTRACT §7.1）。
 * 运行：node --test tests/session-events.test.mjs
 *
 * 只测会话层事实（不依赖 DOM）：初始事件、拒绝事件、连接/记录生命周期、有界性与订阅。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { createMockSession } from '../src/session/mock-session.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('初始事件：会话就绪 + 已知缺口（warn，带 from/to 秒）', () => {
  const session = createMockSession();
  try {
    const events = session.events.list();
    assert.equal(events[0].key, 'evSessionReady');
    assert.equal(events[0].kind, 'system');
    const gaps = events.filter((e) => e.key === 'evGapKnown');
    assert.equal(gaps.length, 2);
    for (const gap of gaps) {
      assert.equal(gap.severity, 'warn');
      assert.equal(typeof gap.params.from, 'number');
      assert.ok(gap.params.to > gap.params.from);
      assert.ok(gap.mockTimeS >= 0 && gap.mockTimeS <= 60);
    }
  } finally {
    session.dispose();
  }
});

test('未连接时使能请求被拒 → evEnableRejected(NO_TRANSPORT)', () => {
  const session = createMockSession();
  try {
    session.commands.disconnect();
    const result = session.commands.setEnabled(true);
    assert.equal(result.accepted, false);
    const last = session.events.list().at(-1);
    assert.equal(last.key, 'evEnableRejected');
    assert.equal(last.severity, 'error');
    assert.equal(last.params.code, 'NO_TRANSPORT');
    assert.equal(last.code, 'NO_TRANSPORT');
  } finally {
    session.dispose();
  }
});

test('连接 → 握手完成事件带世代；断开 → warn 事件', async () => {
  const session = createMockSession();
  try {
    // Mock 初始即已连接：重复 connect 幂等（不重置握手、不重复记请求）
    const before = session.events.list().length;
    const unchanged = session.commands.connect();
    assert.equal(unchanged.accepted, true);
    assert.equal(unchanged.unchanged, true);
    assert.equal(session.events.list().length, before, '已连接时重复 connect 不应新增事件');
    session.commands.disconnect();
    const closed = session.events.list().at(-1);
    assert.equal(closed.key, 'evDisconnected');
    assert.equal(closed.severity, 'warn');
    // 重连：请求 → 握手完成，世代 +1
    session.commands.connect();
    const opening = session.events.list().at(-1);
    assert.equal(opening.key, 'evConnectRequested');
    await wait(550);
    const identified = session.events.list().find((e) => e.key === 'evDeviceIdentified');
    assert.ok(identified, '应有握手完成事件');
    assert.equal(identified.params.generation, session.getState().generation);
  } finally {
    session.dispose();
  }
});

test('记录生命周期：start → recording，stop → completed 且 written=false；订阅被通知', async () => {
  const session = createMockSession();
  try {
    session.commands.connect();
    await wait(550);
    let notified = 0;
    const off = session.recordings.subscribe(() => {
      notified += 1;
    });
    session.commands.setRecording(true);
    let list = session.recordings.list();
    assert.equal(list.length, 1);
    assert.equal(list[0].status, 'recording');
    assert.equal(list[0].written, false);
    assert.equal(session.getState().recording.status, 'recording');
    await wait(250);
    session.commands.setRecording(false);
    list = session.recordings.list();
    assert.equal(list[0].status, 'completed');
    assert.equal(list[0].written, false);
    assert.ok(list[0].endedMockS > list[0].startedMockS);
    assert.ok(list[0].samples > 0);
    assert.equal(notified, 2, '开始/结束各通知一次');
    const keys = session.events.list().map((e) => e.key);
    assert.ok(keys.includes('evRecordingStarted'));
    assert.ok(keys.includes('evRecordingStopped'));
    off();
  } finally {
    session.dispose();
  }
});

test('断开时未完成记录标记 cancelled（不假装完成、不写盘）', async () => {
  const session = createMockSession();
  try {
    session.commands.connect();
    await wait(550);
    session.commands.setRecording(true);
    session.commands.disconnect();
    const record = session.recordings.list()[0];
    assert.equal(record.status, 'cancelled');
    assert.equal(record.written, false);
    const keys = session.events.list().map((e) => e.key);
    assert.ok(keys.includes('evRecordingCancelled'));
    assert.equal(session.getState().recording.status, 'idle');
  } finally {
    session.dispose();
  }
});

test('STOP 被拒 → evStopRejected(NO_TRANSPORT)；设备级动作 → evDeviceActionRejected', () => {
  const session = createMockSession();
  try {
    session.commands.stop();
    let last = session.events.list().at(-1);
    assert.equal(last.key, 'evStopRejected');
    assert.equal(last.severity, 'error');
    assert.equal(last.params.code, 'NO_TRANSPORT');

    session.commands.clearFault();
    last = session.events.list().at(-1);
    assert.equal(last.key, 'evDeviceActionRejected');
    assert.equal(last.params.action, 'clearFault');
    assert.equal(last.severity, 'warn');
  } finally {
    session.dispose();
  }
});

test('事件有界：超过 200 条后只保留最新 200 条', () => {
  const session = createMockSession();
  try {
    for (let i = 0; i < 260; i += 1) session.commands.stop();
    const events = session.events.list();
    assert.equal(events.length, 200);
    // 保留的是最新（seq 单调递增，最后一条是第 260 次 stop）
    assert.equal(events.at(-1).key, 'evStopRejected');
    assert.ok(events[0].seq > 60);
  } finally {
    session.dispose();
  }
});
test('断开撤销使能，重连不自动恢复运动（behavior-contract）', async () => {
  const session = createMockSession();
  try {
    session.commands.connect();
    await wait(550);
    session.commands.setEnabled(true);
    assert.equal(session.getState().control.enabled, true);
    session.commands.disconnect();
    assert.equal(session.getState().control.enabled, false, '断开必须撤销使能');
    session.commands.connect();
    await wait(550);
    assert.equal(session.getState().control.enabled, false, '重连不得自动恢复使能');
  } finally {
    session.dispose();
  }
});
