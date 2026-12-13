/**
 * core/prefs.js 单元测试（CONTRACT §7.8）。
 * 运行：node --test tests/prefs.test.mjs
 *
 * 只测纯逻辑（注入内存 storage），不依赖 DOM。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { createPrefs, PREF_KEYS } from '../src/core/prefs.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    dump: () => Object.fromEntries(data),
  };
}

test('默认值：空存储返回 fallback，不抛错', () => {
  const prefs = createPrefs(memoryStorage());
  assert.equal(prefs.get('paramsMode', 'fixed'), 'fixed');
  assert.equal(prefs.get('deviceDock', false), false);
  assert.deepEqual(prefs.all(), {});
});

test('写入/读取：白名单 key 持久化并可跨实例读取', () => {
  const storage = memoryStorage();
  const a = createPrefs(storage);
  assert.equal(a.set('paramsMode', 'collapsed'), true);
  assert.equal(a.set('bottomTab', 'records'), true);
  assert.equal(a.set('deviceDock', true), true);
  const b = createPrefs(storage);
  assert.equal(b.get('paramsMode'), 'collapsed');
  assert.equal(b.get('bottomTab'), 'records');
  assert.equal(b.get('deviceDock'), true);
  assert.ok(storage.dump()['falcon.prefs.v1'].includes('collapsed'));
});

test('白名单：未知 key 不写入；非法值被拒绝（不污染已存值）', () => {
  const storage = memoryStorage();
  const prefs = createPrefs(storage);
  assert.equal(prefs.set('evil', 1), false);
  assert.equal(prefs.set('paramsMode', 'floating'), false);
  assert.equal(prefs.set('bottomTab', 'nope'), false);
  assert.equal(prefs.get('paramsMode', 'fixed'), 'fixed');
  assert.equal(prefs.get('evil', null), null);
});

test('损坏 JSON / storage 抛错：退化为默认，不抛错', () => {
  const broken = memoryStorage({ 'falcon.prefs.v1': '{not json' });
  const prefs = createPrefs(broken);
  assert.equal(prefs.get('paramsMode', 'fixed'), 'fixed');
  assert.equal(prefs.set('paramsMode', 'collapsed'), true);

  const throwing = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('quota');
    },
  };
  const safe = createPrefs(throwing);
  assert.equal(safe.get('bottomTab', 'events'), 'events');
  assert.equal(safe.set('bottomTab', 'records'), true, '写入失败也应返回 true（内存态已更新）');
  assert.equal(safe.get('bottomTab'), 'records');
});

test('onChange：订阅收到 key/value，取消订阅后不再通知', () => {
  const prefs = createPrefs(memoryStorage());
  const seen = [];
  const off = prefs.onChange((key, value) => seen.push([key, value]));
  prefs.set('paramsMode', 'collapsed');
  prefs.set('bottomSqueeze', true);
  off();
  prefs.set('bottomTab', 'records');
  assert.deepEqual(seen, [
    ['paramsMode', 'collapsed'],
    ['bottomSqueeze', true],
  ]);
});

test('clear：清空偏好并通知订阅者（null/null）', () => {
  const storage = memoryStorage();
  const prefs = createPrefs(storage);
  prefs.set('paramsMode', 'collapsed');
  const seen = [];
  prefs.onChange((key, value) => seen.push([key, value]));
  prefs.clear();
  assert.deepEqual(prefs.all(), {});
  assert.deepEqual(seen, [[null, null]]);
  assert.deepEqual(createPrefs(storage).all(), {});
});

test('PREF_KEYS 与文档约定一致（布局/视图偏好，不含设备事实）', () => {
  assert.deepEqual([...PREF_KEYS], ['paramsMode', 'deviceDock', 'bottomSqueeze', 'bottomTab']);
});
