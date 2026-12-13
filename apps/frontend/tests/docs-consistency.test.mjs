/**
 * 文档一致性审计（CONTRACT §7.22）。
 *
 * 单一事实源容易随迭代漂移：本测试用零依赖静态检查锁定几类最容易过时的表述：
 *   1) evidence 报告的章节号连续（## 1..N）；
 *   2) evidence 最后一个「复验（实际运行）」的 node --test / verify 计数，
 *      与 docs/status.md 的声明一致（status 是项目状态的事实源）；
 *   3) evidence 引用的截图文件真实存在（无坏链）；
 *   4) CONTRACT 的 §7.x 小节号连续、§8 草案小节连续（避免插入时跳号/重号）。
 *
 * 运行：node --test tests/docs-consistency.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND = fileURLToPath(new URL('../', import.meta.url));
const REPO = join(FRONTEND, '..', '..');
const EVIDENCE = join(REPO, 'docs', 'evidence', '2026-12-12-frontend-01f.md');
const STATUS = join(REPO, 'docs', 'status.md');
const CONTRACT = join(FRONTEND, 'CONTRACT.md');

const evidence = readFileSync(EVIDENCE, 'utf8');
const status = readFileSync(STATUS, 'utf8');
const contract = readFileSync(CONTRACT, 'utf8');

function sectionNumbers(text, pattern) {
  const out = [];
  for (const line of text.split('\n')) {
    const match = pattern.exec(line);
    if (match) out.push(Number(match[1]));
  }
  return out;
}

function assertSequential(numbers, label) {
  assert.ok(numbers.length > 0, `${label} 未解析到任何编号`);
  const sorted = [...numbers].sort((a, b) => a - b);
  assert.deepEqual(numbers, sorted, `${label} 编号乱序：${numbers.join(',')}`);
  assert.equal(new Set(numbers).size, numbers.length, `${label} 编号重复：${numbers.join(',')}`);
  for (let i = 0; i < numbers.length; i += 1) {
    assert.equal(numbers[i], i + 1, `${label} 编号不连续：期望 ${i + 1}，实际 ${numbers[i]}（${numbers.join(',')}）`);
  }
}

test('evidence 报告章节号连续（## 1..N）', () => {
  const numbers = sectionNumbers(evidence, /^## (\d+)\./);
  assertSequential(numbers, 'evidence 章节');
});

test('evidence 最新复验计数与 status.md 一致', () => {
  const re = /复验（实际运行）\*\*：`node --test` → \*\*(\d+)\/(\d+) pass\*\*；`node tools\/verify\.mjs` → \*\*(\d+)\/(\d+) 断言 pass/g;
  const matches = [...evidence.matchAll(re)];
  assert.ok(matches.length > 0, 'evidence 未找到任何「复验（实际运行）」计数');
  const last = matches[matches.length - 1];
  const unitTotal = Number(last[1]);
  const unitPass = Number(last[2]);
  const verifyTotal = Number(last[3]);
  const verifyPass = Number(last[4]);
  assert.equal(unitPass, unitTotal, `evidence 单测通过数不等于总数：${last[1]}/${last[2]}`);
  assert.equal(verifyPass, verifyTotal, `evidence 断言通过数不等于总数：${last[3]}/${last[4]}`);
  assert.ok(status.includes(`${unitTotal}/${unitTotal}`), `status.md 未声明单测 ${unitTotal}/${unitTotal}`);
  assert.ok(status.includes(`${verifyTotal}/${verifyTotal}`), `status.md 未声明运行验证 ${verifyTotal}/${verifyTotal}`);
});

test('evidence 引用的截图文件真实存在（无坏链）', () => {
  // 只认以字母数字开头的完整文件名，避免把 "`a.png` / `-1280x800.png`" 这类简写当成独立文件
  const refs = new Set([...evidence.matchAll(/(?:^|[\s`(])([A-Za-z0-9][A-Za-z0-9._-]*\.png)/gm)].map((m) => m[1]));
  assert.ok(refs.size > 0, 'evidence 未引用任何截图');
  const missing = [...refs].filter((name) => !existsSync(join(FRONTEND, 'evidence', name)));
  assert.deepEqual(missing, [], `evidence 引用了不存在的截图：${missing.join(', ')}`);
});

test('CONTRACT §7.x 与 §8.x 小节号连续', () => {
  const seven = sectionNumbers(contract, /^### 7\.(\d+)/);
  assertSequential(seven, 'CONTRACT §7.x');
  const eight = sectionNumbers(contract, /^### 8\.(\d+)/);
  assertSequential(eight, 'CONTRACT §8.x');
  assert.match(contract, /^## 8\. /m, 'CONTRACT 缺少 §8 记录文件格式草案');
});
