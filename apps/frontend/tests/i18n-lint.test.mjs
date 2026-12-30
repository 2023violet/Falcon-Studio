/**
 * i18n 文本一致性工具测试（CONTRACT §7.31）。
 * 运行：node --test tests/i18n-lint.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { auditI18n, cjkInEnglish, terminologyConflicts, unitViolations, TERM_GROUPS } from '../tools/i18n-lint.mjs';

test('单位间距：正确形式不报错，缺失/多余空格报错', () => {
  const entries = {
    zh: { a: '60 s / 1 kHz / 2.5 ms / 9.6 rad/s / 35.0 °C / 24 V / 50%' },
    en: { b: '60 s, 10 Hz, 1.200 s' },
  };
  assert.deepEqual(unitViolations(entries), []);
  const bad = { zh: { a: '2.4s / 35.0°C / 50 % / 3.5  ms' } };
  const problems = unitViolations(bad);
  assert.equal(problems.length, 4);
  assert.deepEqual(problems.map((p) => p.match).sort(), ['2.4s', '3.5  ms', '35.0°C', '50 %']);
});

test('英文词条不得混入 CJK；中文词条允许 CJK', () => {
  assert.deepEqual(cjkInEnglish({ en: { a: 'Motor temp', b: '总线电压' } }), [{ key: 'b', text: '总线电压' }]);
  assert.deepEqual(cjkInEnglish({ en: {} }), []);
});

test('术语唯一：同一概念两种写法报冲突，单一写法不报', () => {
  const ok = { zh: { a: '读回一致', b: '已提交·待读回' } };
  assert.deepEqual(terminologyConflicts(ok, { readback: { zh: ['读回', '回读'] } }), []);
  const bad = { zh: { a: '读回一致', b: '初始回读值' } };
  assert.deepEqual(terminologyConflicts(bad, { readback: { zh: ['读回', '回读'] } }), [{ concept: 'readback', variants: ['读回', '回读'] }]);
});

test('汇总审计：真实术语表结构合法（每个概念 ≥2 个候选写法）', () => {
  for (const [name, group] of Object.entries(TERM_GROUPS)) {
    assert.ok(Array.isArray(group.zh) && group.zh.length >= 2, `${name} 需至少两种候选写法`);
  }
  const report = auditI18n({ zh: {}, en: {} });
  assert.deepEqual(report, { units: [], cjk: [], terms: [] });
});
