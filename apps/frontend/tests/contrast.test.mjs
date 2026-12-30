/**
 * 对比度工具测试（CONTRACT §7.25）。
 * 运行：node --test tests/contrast.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { parseColor, relativeLuminance, contrastRatio } from '../tools/contrast.mjs';

test('parseColor：hex / 短 hex / rgb / rgba / 非法输入', () => {
  assert.deepEqual(parseColor('#000000'), { r: 0, g: 0, b: 0, a: 1 });
  assert.deepEqual(parseColor('#fff'), { r: 1, g: 1, b: 1, a: 1 });
  const rgb = parseColor('rgb(255, 0, 0)');
  assert.equal(Math.round(rgb.r), 1);
  const rgba = parseColor('rgba(0, 0, 0, 0.5)');
  assert.equal(rgba.a, 0.5);
  assert.equal(parseColor('not-a-color'), null);
  assert.equal(parseColor(null), null);
});

test('relativeLuminance：黑 0、白 1、中灰约 0.21', () => {
  assert.equal(relativeLuminance('#000000'), 0);
  assert.equal(relativeLuminance('#ffffff'), 1);
  assert.ok(Math.abs(relativeLuminance('#808080') - 0.2158) < 0.002);
});

test('contrastRatio：黑白 21:1、同色 1:1、已知灰阶', () => {
  assert.equal(contrastRatio('#000000', '#ffffff'), 21);
  assert.equal(contrastRatio('#ffffff', '#ffffff'), 1);
  // #777777 on white ≈ 4.48（WCAG 4.5 的经典边界样本）
  assert.ok(Math.abs(contrastRatio('#777777', '#ffffff') - 4.48) < 0.02);
  assert.ok(Number.isNaN(contrastRatio('bogus', '#fff')));
});

test('本项目 a11y 文本 token 在浅/深主题下均 ≥4.5', () => {
  const pairs = [
    ['#B8420A', '#FFFFFF'],
    ['#B8420A', '#F7F7F4'],
    ['#17795A', '#FFFFFF'],
    ['#17795A', '#F7F7F4'],
    ['#FF8A4C', '#1C1C1C'],
    ['#FF8A4C', '#171717'],
    ['#4AD8A6', '#1C1C1C'],
    ['#4AD8A6', '#171717'],
  ];
  for (const [fg, bg] of pairs) {
    const ratio = contrastRatio(fg, bg);
    assert.ok(ratio >= 4.5, `${fg} on ${bg} = ${ratio.toFixed(2)} < 4.5`);
  }
});
