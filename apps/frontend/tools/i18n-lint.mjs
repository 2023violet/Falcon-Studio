/**
 * i18n 文本一致性审计工具（仅测试/验证用，不进入运行时）。
 *
 * 审计三件事（CONTRACT §7.31）：
 *  1. 数字与单位间距统一：`%` 前不留空格；其余单位（ms/s/min/rad/s/°C/A/V/Hz/kHz/rpm）前恰好一个空格。
 *  2. 英文词条不得混入 CJK（防漏译/复制粘贴）。
 *  3. 术语唯一：同一概念的中文写法只允许一种（读回/回读、压挤/压缩、未识别/未辨识、缺口/断点…）。
 */

const UNIT_RE = /(\d+(?:\.\d+)?)(\s*)(%|ms|min|rad\/s|°C|kHz|Hz|rpm|r\/s|V|A|s)(?![a-zA-Z])/g;

/** 单位间距违规：返回 [{key, lang, text, match, expected}]。 */
export function unitViolations(entries) {
  const problems = [];
  for (const [lang, dict] of Object.entries(entries)) {
    for (const [key, value] of Object.entries(dict)) {
      if (typeof value !== 'string') continue;
      for (const match of value.matchAll(UNIT_RE)) {
        const [whole, , gap, unit] = match;
        const expected = unit === '%' ? '' : ' ';
        if (gap !== expected) {
          problems.push({ key, lang, text: value, match: whole, expected: `${expected || '无'}空格` });
        }
      }
    }
  }
  return problems;
}

/** 英文词条中的 CJK 字符。 */
export function cjkInEnglish(entries) {
  const problems = [];
  for (const [key, value] of Object.entries(entries.en || {})) {
    if (typeof value === 'string' && /[\u4e00-\u9fff]/.test(value)) problems.push({ key, text: value });
  }
  return problems;
}

/** 同一概念出现多种中文写法。groups: {name: {zh:['读回','回读']}} */
export function terminologyConflicts(entries, groups) {
  const problems = [];
  const zh = entries.zh || {};
  for (const [name, group] of Object.entries(groups)) {
    const found = new Set();
    for (const value of Object.values(zh)) {
      if (typeof value !== 'string') continue;
      for (const variant of group.zh) {
        if (value.includes(variant)) found.add(variant);
      }
    }
    if (found.size > 1) problems.push({ concept: name, variants: [...found] });
  }
  return problems;
}

/** 术语表（同一概念只允许一种中文写法；英文可读性优先，不强制单一形式）。 */
export const TERM_GROUPS = {
  readback: { zh: ['读回', '回读'] },
  squeeze: { zh: ['压挤', '压缩'] },
  unidentified: { zh: ['未识别', '未辨识'] },
  gap: { zh: ['缺口', '断点'] },
  generation: { zh: ['世代', '连接代'] },
  draft: { zh: ['草稿', '草案'] },
};

/** 汇总审计。 */
export function auditI18n(entries, groups = TERM_GROUPS) {
  return {
    units: unitViolations(entries),
    cjk: cjkInEnglish(entries),
    terms: terminologyConflicts(entries, groups),
  };
}
