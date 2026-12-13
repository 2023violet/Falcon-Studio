/**
 * i18n 完整性审计（CONTRACT §7.16）。
 *
 * 不引入第三方解析器：用最小括号匹配从各视图模块提取 `zh`/`en` 字典块，
 * 再扫描源码中的 key 引用（data-i* / t() / tf() / tr() / labelKey / 事件 key），
 * 断言：
 *   1) 每个被引用的 key 在 zh 与 en 字典中都有定义；
 *   2) 每个字典块 zh/en key 集合一致（不能只加一边）；
 *   3) 跨模块重复 key 的值不冲突（i18n.extend 是 Object.assign，冲突会静默覆盖）。
 *
 * 运行：node --test tests/i18n-audit.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SRC = join(ROOT, 'src');

/** 递归收集 src 下的 .js/.html 文件。 */
function collectFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...collectFiles(path));
    else if (/\.(js|html)$/.test(name)) out.push(path);
  }
  return out;
}

/** 从 start（指向 '{'）起做字符串感知的括号匹配，返回块内容与结束下标。 */
function matchBrace(text, start) {
  let depth = 0;
  let quote = '';
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return { body: text.slice(start + 1, i), end: i };
    }
  }
  return { body: '', end: -1 };
}

/** 提取一个字典块里的顶层 key（按行首 key: 约定，字典值为字符串）。 */
function keysOf(body) {
  const keys = new Set();
  const re = /^\s*(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$.-]*))\s*:/gm;
  let match;
  while ((match = re.exec(body))) {
    const key = match[1] ?? match[2] ?? match[3];
    if (key) keys.add(key);
  }
  return keys;
}

/** 提取某文件里所有 zh/en 字典块。 */
function extractDicts(file, text) {
  const dicts = [];
  const re = /\b(zh|en)\s*:\s*\{/g;
  let match;
  while ((match = re.exec(text))) {
    const braceIndex = text.indexOf('{', match.index + match[0].length - 1);
    const { body } = matchBrace(text, braceIndex);
    // 跳过运行时快照（如 i18n.entries() 的 { zh:{...dict.zh}, en:{...dict.en} }）：
    // 带展开运算符的块不是字面字典，解析它会把 1 个展开项误当词条
    if (body.includes('...')) continue;
    dicts.push({ file: relative(ROOT, file), lang: match[1], keys: keysOf(body), body });
  }
  return dicts;
}

const files = collectFiles(SRC);
const allDicts = [];
for (const file of files) {
  if (!file.endsWith('.js')) continue;
  const text = readFileSync(file, 'utf8');
  allDicts.push(...extractDicts(file, text));
}

/** key → { zh:Set(files), en:Set(files) } */
const defined = new Map();
for (const entry of allDicts) {
  if (entry.keys.size === 0) continue;
  if (!defined.has(entry.file)) defined.set(entry.file, { zh: new Set(), en: new Set() });
  for (const key of entry.keys) defined.get(entry.file)[entry.lang].add(key);
}
const definedAll = new Map();
for (const [file, langs] of defined) {
  for (const key of langs.zh) {
    if (!definedAll.has(key)) definedAll.set(key, { zh: new Set(), en: new Set() });
    definedAll.get(key).zh.add(file);
  }
  for (const key of langs.en) {
    if (!definedAll.has(key)) definedAll.set(key, { zh: new Set(), en: new Set() });
    definedAll.get(key).en.add(file);
  }
}

/** 收集源码中的 key 引用。 */
function collectRefs() {
  const refs = new Map(); // key → Set(file:line)
  const add = (key, file, line) => {
    if (!key || key.includes('${')) return; // 模板表达式是运行时 key，不参与静态审计
    if (!refs.has(key)) refs.set(key, new Set());
    refs.get(key).add(`${file}:${line}`);
  };
  const patterns = [
    /data-i(?:-aria|-title|-placeholder)?="([^"]+)"/g,
    /\b(?:i18n\.)?t\('([^']+)'\)/g,
    /\b(?:i18n\.)?tf\('([^']+)'/g,
    /\btr\('([^']+)'/g,
    // 视图层/参数数据里的静态 labelKey 是真实 i18n key；telemetry 的 labelKey 是间接映射（见 scope LEGEND_KEYS），单独排除
    /\blabelKey\s*:\s*'([^']+)'/g,
    /\bkey\s*:\s*'(ev[A-Za-z]+)'/g,
    // scope 命名空间 key 的直接字面量引用（映射表值、常量等）
    /'(scope\.[A-Za-z0-9_.]+)'/g,
  ];
  for (const file of files) {
    const rel = relative(ROOT, file);
    const text = readFileSync(file, 'utf8');
    const isTelemetry = /session[\\/]telemetry\.js$/.test(file);
    for (const re of patterns) {
      if (isTelemetry && /labelKey/.test(re.source)) continue;
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(text))) {
        const line = text.slice(0, match.index).split('\n').length;
        add(match[1], rel, line);
      }
    }
    // 双引号 t("...") 变体（少见但允许）
    const re2 = /\bt\("([^"]+)"\)/g;
    let m2;
    while ((m2 = re2.exec(text))) {
      const line = text.slice(0, m2.index).split('\n').length;
      add(m2[1], rel, line);
    }
  }
  return refs;
}

const refs = collectRefs();

test('i18n：每个被引用的 key 在 zh 与 en 中都有定义', () => {
  const missing = [];
  for (const [key, where] of refs) {
    const entry = definedAll.get(key);
    if (!entry || entry.zh.size === 0) missing.push(`zh 缺 ${key} ← ${[...where].slice(0, 3).join(', ')}`);
    if (!entry || entry.en.size === 0) missing.push(`en 缺 ${key} ← ${[...where].slice(0, 3).join(', ')}`);
  }
  assert.deepEqual(missing, [], `发现 ${missing.length} 个缺失/单边词条`);
});

test('i18n：每个字典块 zh/en key 集合一致（不允许只加一边）', () => {
  const problems = [];
  for (const [file, langs] of defined) {
    const onlyZh = [...langs.zh].filter((key) => !langs.en.has(key));
    const onlyEn = [...langs.en].filter((key) => !langs.zh.has(key));
    if (onlyZh.length || onlyEn.length) {
      problems.push(`${file}: zh-only=[${onlyZh.join(', ')}] en-only=[${onlyEn.join(', ')}]`);
    }
  }
  assert.deepEqual(problems, []);
});

test('i18n：跨模块重复 key 的值不冲突（extend 会静默覆盖）', () => {
  const valueOf = new Map(); // key → [{file, lang, value}]
  for (const entry of allDicts) {
    if (entry.keys.size === 0) continue;
    const re = /^\s*(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$.-]*))\s*:\s*(?:'([^']*)'|"([^"]*)"|`([^`]*)`)/gm;
    let match;
    while ((match = re.exec(entry.body))) {
      const key = match[1] ?? match[2] ?? match[3];
      const value = match[4] ?? match[5] ?? match[6] ?? '';
      if (!key) continue;
      if (!valueOf.has(key)) valueOf.set(key, []);
      valueOf.get(key).push({ file: entry.file, lang: entry.lang, value });
    }
  }
  const conflicts = [];
  for (const [key, list] of valueOf) {
    for (const lang of ['zh', 'en']) {
      const values = new Set(list.filter((item) => item.lang === lang).map((item) => item.value));
      if (values.size > 1) {
        conflicts.push(`${key}(${lang}): ${list.filter((i) => i.lang === lang).map((i) => `${i.file}=${i.value}`).join(' | ')}`);
      }
    }
  }
  assert.deepEqual(conflicts, []);
});

test('i18n：字典规模与扫描覆盖度健全（防止解析器空转）', () => {
  assert.ok(defined.size >= 7, `只解析到 ${defined.size} 个字典块`);
  assert.ok(definedAll.size >= 300, `词条总数异常偏少：${definedAll.size}`);
  assert.ok(refs.size >= 150, `引用 key 数异常偏少：${refs.size}`);
  // 每类字典至少解析出 5 个 key，避免括号匹配退化成空
  for (const [file, langs] of defined) {
    assert.ok(langs.zh.size >= 5 && langs.en.size >= 5, `${file} 字典解析异常：zh=${langs.zh.size} en=${langs.en.size}`);
  }
});
