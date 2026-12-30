import { test } from 'node:test';
import assert from 'node:assert/strict';

// i18n 会触碰浏览器全局；测试里用最小桩，验证字典/回退/占位符/订阅语义。
const stored = new Map();
globalThis.localStorage = {
  getItem: (key) => stored.get(key) ?? null,
  setItem: (key, value) => stored.set(key, value),
};
globalThis.document = {
  documentElement: { lang: 'zh-CN' },
  querySelectorAll: () => [],
};

const { createI18n } = await import('../src/core/i18n.js');

test('默认中文；缺失 key 回退中文，再缺失回退 key 本身', () => {
  const i18n = createI18n('zh');
  i18n.extend({ zh: { hello: '你好' }, en: { hello: 'Hello' } });
  assert.equal(i18n.lang, 'zh');
  assert.equal(i18n.t('hello'), '你好');
  i18n.setLang('en');
  assert.equal(i18n.t('hello'), 'Hello');
  assert.equal(i18n.t('onlyZh'), 'onlyZh');
});

test('英文缺失时回退中文（zh 为回退语言）', () => {
  const i18n = createI18n('en');
  i18n.extend({ zh: { onlyChinese: '仅中文' } });
  assert.equal(i18n.t('onlyChinese'), '仅中文');
});

test('tf 占位符替换', () => {
  const i18n = createI18n('zh');
  i18n.extend({ zh: { gen: '连接世代 #{n}' } });
  assert.equal(i18n.tf('gen', { n: 7 }), '连接世代 #7');
  assert.equal(i18n.tf('gen'), '连接世代 #{n}');
});

test('切换语言通知订阅者并持久化，重复设置同一语言不重复通知', () => {
  const i18n = createI18n('zh');
  let calls = 0;
  const off = i18n.onChange(() => {
    calls += 1;
  });
  i18n.setLang('en');
  assert.equal(calls, 1);
  i18n.setLang('en');
  assert.equal(calls, 1);
  assert.equal(stored.get('falcon-studio.lang'), 'en');
  assert.equal(globalThis.document.documentElement.lang, 'en');
  off();
  i18n.setLang('zh');
  assert.equal(calls, 1);
});

test('非法语言被忽略', () => {
  const i18n = createI18n('zh');
  i18n.setLang('fr');
  assert.equal(i18n.lang, 'zh');
});
