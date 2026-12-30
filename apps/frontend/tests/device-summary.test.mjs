/**
 * 设备面板「诊断摘要」纯函数测试（CONTRACT §7.13）。
 * 运行：node --test tests/device-summary.test.mjs
 *
 * 只测纯函数（不创建 DOM）：真实字段进摘要、未识别字段为 null（不填 0）、Mock 标注。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildDiagnosticsSummary } from '../src/views/device-panel.js';

const identified = {
  transport: { status: 'open' },
  device: {
    status: 'identified',
    identity: { name: 'FalconFOC Proto', protocolVersion: 1, firmware: '0.1.0', algorithmMode: 15, node: 0 },
    gates: {
      layers: [
        { id: 'enable', labelKey: 'gateLayerEnable', code: 'OK', ok: true },
        { id: 'arm', labelKey: 'gateLayerArm', code: 'NOT_CALIBRATED', ok: false },
        { id: 'output', labelKey: 'gateLayerOutput', code: 'MOCK', ok: true },
      ],
    },
    storage: { status: 'loaded', statusSource: 'ID 48-51', sequence: 3 },
  },
  generation: 3,
};

test('已识别：摘要包含传输/身份/门禁码/存储，且标注 Mock', () => {
  const summary = buildDiagnosticsSummary(identified);
  assert.equal(summary.mock, true);
  const byKey = Object.fromEntries(summary.lines.map((line) => [line.labelKey, line]));
  assert.equal(byKey.dpTransport.value, 'open');
  assert.equal(byKey.dpDiagDevice.value, 'identified');
  assert.equal(byKey.dpDiagGen.value, 3);
  assert.equal(byKey.dpName.value, 'FalconFOC Proto');
  assert.equal(byKey.dpProtocolVer.value, 1);
  assert.equal(byKey.dpFirmware.value, '0.1.0');
  assert.equal(byKey.dpAlgorithmMode.value, 15);
  assert.equal(byKey.dpNode.value, 0, '节点 0 是真实值，应保留');
  assert.equal(byKey.gateLayerArm.value, 'NOT_CALIBRATED');
  assert.equal(byKey.gateLayerArm.ok, false);
  assert.equal(byKey.gateLayerEnable.ok, true);
  assert.match(byKey.dpDiagStorage.value, /loaded/);
  assert.match(byKey.dpDiagStorage.value, /ID 48-51/);
  assert.match(byKey.dpDiagStorage.value, /seq 3/);
});

test('未识别：身份字段为 null（视图显示未识别，不填 0）', () => {
  const summary = buildDiagnosticsSummary({
    transport: { status: 'closed' },
    device: { status: 'unidentified', identity: null, gates: { layers: [] }, storage: null },
    generation: 1,
  });
  const byKey = Object.fromEntries(summary.lines.map((line) => [line.labelKey, line]));
  assert.equal(byKey.dpTransport.value, 'closed');
  assert.equal(byKey.dpDiagDevice.value, 'unidentified');
  for (const key of ['dpName', 'dpProtocolVer', 'dpFirmware', 'dpAlgorithmMode', 'dpNode', 'dpDiagStorage']) {
    assert.equal(byKey[key].value, null, `${key} 未知时必须为 null，不得填 0`);
  }
});

test('缺省/异常输入不抛错，仍返回 Mock 标注与来源行', () => {
  for (const input of [null, undefined, {}, { device: null }, { transport: {} }]) {
    const summary = buildDiagnosticsSummary(input);
    assert.equal(summary.mock, true);
    assert.ok(Array.isArray(summary.lines) && summary.lines.length >= 2);
    assert.equal(summary.lines[0].labelKey, 'dpDiagSource');
    assert.equal(summary.lines[0].value, 'Mock');
  }
});
