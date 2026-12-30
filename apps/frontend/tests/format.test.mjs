import { test } from 'node:test';
import assert from 'node:assert/strict';

import { format } from '../src/core/format.js';

test('未知/无效数值显示 "—"，不得显示 0 冒充事实', () => {
  assert.equal(format.num(NaN), '—');
  assert.equal(format.num(undefined), '—');
  assert.equal(format.num(Infinity), '—');
  assert.equal(format.num(undefined, 3), '—');
  assert.equal(format.int(NaN), '—');
});

test('读数保留固定小数位（等宽数字列口径）', () => {
  assert.equal(format.num(8, 2), '8.00');
  assert.equal(format.num(-6.004, 2), '-6.00');
  assert.equal(format.num(23.96, 2), '23.96');
});

test('整数计数使用千分位（缓冲/序列/丢包）', () => {
  assert.equal(format.int(100000), '100,000');
  assert.equal(format.int(60000), '60,000');
  assert.equal(format.int(0), '0');
});

test('时间与百分比', () => {
  assert.equal(format.time(1.2, 3), '1.200 s');
  assert.equal(format.percent(0.6), '60%');
  assert.equal(format.time(NaN), '—');
});

test('clamp 边界', () => {
  assert.equal(format.clamp(5, 0, 3), 3);
  assert.equal(format.clamp(-1, 0, 3), 0);
  assert.equal(format.clamp(2, 0, 3), 2);
});
