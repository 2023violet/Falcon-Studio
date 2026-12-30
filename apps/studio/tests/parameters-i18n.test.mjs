/**
 * Frozen public parameter surface + bilingual UI dictionary checks.
 * These pin the Hollow-Gimbal @ f528d65 UART V1 / 122-parameter readback.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PARAM_SNAPSHOT, PARAMETERS, PARAM_GROUPS, PARAMETER_BY_ID } from '../src/data/parameters.js';
import { STRINGS, t, setLang, getLang, hasKey } from '../src/core/i18n.js';
import { fmtChangeValue, fmtNum } from '../src/core/format.js';

test('parameter snapshot pins Hollow-Gimbal f528d65, schema 1, 122 items', () => {
  assert.equal(PARAM_SNAPSHOT.repo, 'Hollow-Gimbal');
  assert.equal(PARAM_SNAPSHOT.shortCommit, 'f528d65');
  assert.equal(PARAM_SNAPSHOT.total, 122);
  assert.equal(PARAM_SNAPSHOT.schema, 1);
  assert.equal(PARAMETERS.length, 122);
  assert.equal(new Set(PARAMETERS.map((p) => p.id)).size, 122);
  assert.equal(new Set(PARAMETERS.map((p) => p.name)).size, 122);
});

test('group counts add up to 122 and every parameter is complete', () => {
  assert.equal(PARAM_GROUPS.reduce((sum, g) => sum + g.count, 0), 122);
  for (const g of PARAM_GROUPS) {
    assert.equal(PARAMETERS.filter((p) => p.group === g.id).length, g.count, g.id);
  }
  for (const p of PARAMETERS) {
    assert.ok(p.name && p.brief && p.type && p.access && p.group, `incomplete parameter #${p.id}`);
    assert.equal(PARAMETER_BY_ID.get(p.id), p);
    assert.ok(['ro', 'rw', 'trim', 'tuning'].includes(p.access), `access ${p.access} on #${p.id}`);
  }
});

test('bench facts: 60 Hz manual gains, 80 Hz derivation inputs, limits and CAL readbacks', () => {
  const v = (id) => PARAMETER_BY_ID.get(id);
  assert.equal(v(108).name, 'velocity-bandwidth');
  assert.equal(v(108).min, 0);
  assert.equal(v(108).max, 100);
  assert.equal(v(69).name, 'velocity-kp');
  assert.equal(v(70).name, 'velocity-ki');
  assert.equal(v(71).name, 'position-kp');
  assert.equal(v(72).name, 'velocity-limit');
  assert.equal(v(73).name, 'iq-limit');
  assert.equal(v(68).name, 'current-limit');
  assert.equal(v(104).name, 'current-bandwidth');
  for (const id of [69, 70, 71, 108]) assert.equal(v(id).access, 'tuning', `#${id} should be TUNE`);
  assert.equal(v(152).name, 'cogging-status');
  assert.equal(v(156).name, 'cogging-consistency');
  assert.equal(v(157).name, 'encoder-lut-enable');
  assert.equal(v(158).name, 'encoder-lut-status');
  assert.equal(v(18).name, 'velocity-limit-ro');
  assert.equal(v(18).access, 'ro');
  assert.equal(v(16).name, 'pole-pairs');
  assert.equal(v(16).access, 'ro');
  assert.equal(v(17).name, 'electrical-offset');
  assert.equal(v(17).access, 'trim');
});

test('change-log formatting keeps gain resolution without raw float tails', () => {
  const kp = PARAMETER_BY_ID.get(69);
  const ki = PARAMETER_BY_ID.get(70);
  const pos = PARAMETER_BY_ID.get(71);
  const bw = PARAMETER_BY_ID.get(108);
  assert.equal(fmtChangeValue(kp, 0.016114), '0.016114');
  assert.equal(fmtChangeValue(kp, 0.00268575371953951), '0.002686');
  assert.equal(fmtChangeValue(ki, 1.5187), '1.5187');
  assert.equal(fmtChangeValue(pos, 47.12), '47.120');
  assert.equal(fmtChangeValue(bw, 80), '80');
  assert.equal(fmtChangeValue({ id: 999, type: 'f32', decimals: 2 }, 1.5), '1.50');
  // negative zero must not leak into labels
  assert.equal(fmtNum(-0.0001, { decimals: 2 }), '0.00');
  assert.equal(fmtNum(-0.4, { decimals: 0 }), '0');
});

test('i18n zh/en key sets are identical, non-empty, unique and placeholder-compatible', () => {
  const zh = Object.keys(STRINGS.zh);
  const en = Object.keys(STRINGS.en);
  assert.ok(zh.length >= 885, `expected the full bilingual dictionary (>=885 keys), got ${zh.length}`);
  assert.deepEqual([...zh].sort(), [...en].sort(), 'zh/en keys must match');
  for (const key of zh) {
    assert.equal(typeof STRINGS.zh[key], 'string', key);
    assert.equal(typeof STRINGS.en[key], 'string', key);
    assert.ok(STRINGS.zh[key].trim().length > 0, `empty zh value for ${key}`);
    assert.ok(STRINGS.en[key].trim().length > 0, `empty en value for ${key}`);
    const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    assert.deepEqual(ph(STRINGS.zh[key]), ph(STRINGS.en[key]), `placeholder mismatch on ${key}`);
  }
});

test('i18n lookup switches language, interpolates and never returns a raw key for known entries', () => {
  setLang('zh');
  assert.equal(getLang(), 'zh');
  assert.equal(t('settings.shortcuts'), '快捷键');
  assert.equal(t('scope.gapLabel', { s: '0.18' }), '数据缺失 0.18 s');
  assert.equal(t('plan.result.changes'), '已写入 RAM 的变更');
  setLang('en');
  assert.equal(getLang(), 'en');
  assert.equal(t('settings.shortcuts'), 'Keyboard');
  assert.equal(t('scope.gapLabel', { s: '0.18' }), 'Data gap 0.18 s');
  assert.equal(t('plan.result.changes'), 'Changes written to RAM');
  assert.equal(t('does.not.exist'), 'does.not.exist');
  assert.equal(hasKey('scope.gapLabel'), true);
  assert.equal(hasKey('does.not.exist'), false);
  setLang('zh');
});
