/**
 * core/roving.js 单元测试（CONTRACT §7.12）。
 * 运行：node --test tests/roving.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { nextRovingIndex } from '../src/core/roving.js';

test('nextRovingIndex：方向键循环、Home/End、非法输入', () => {
  assert.equal(nextRovingIndex(0, 'ArrowRight', 4), 1);
  assert.equal(nextRovingIndex(0, 'ArrowDown', 4), 1);
  assert.equal(nextRovingIndex(3, 'ArrowRight', 4), 0);
  assert.equal(nextRovingIndex(0, 'ArrowLeft', 4), 3);
  assert.equal(nextRovingIndex(0, 'ArrowUp', 4), 3);
  assert.equal(nextRovingIndex(2, 'Home', 4), 0);
  assert.equal(nextRovingIndex(1, 'End', 4), 3);
  assert.equal(nextRovingIndex(-1, 'ArrowRight', 4), 1, '非法当前下标按 0 处理后再移动');
  assert.equal(nextRovingIndex(0, 'Enter', 4), -1);
  assert.equal(nextRovingIndex(0, 'ArrowRight', 0), -1);
  assert.equal(nextRovingIndex(0, 'ArrowRight', -2), -1);
  assert.equal(nextRovingIndex(0, 'ArrowRight', 2.5), -1, '非整数 count 视为无效');
});
