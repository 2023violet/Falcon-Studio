import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { analyse } from '../src/core/analysis.js';
import { csv } from '../src/core/evidence.js';
import { check, verdict } from '../src/core/plan.js';
import { num, plain } from '../src/core/text.js';
import { decode } from '../src/data/recordings.js';

const board = decode(JSON.parse(readFileSync(new URL('../data/recordings.json', import.meta.url))));

test('an exported CSV holds the untouched readings, so the figures can be computed again', () => {
  for (const run of [board.runs.bandwidth[0], board.runs.encoder.find((r) => r.row === 'cal9b')]) {
    const a = analyse(run);
    const lines = csv(run, a).trim().split('\n');
    assert.ok(lines.some((l) => l === `# sha256,${run.sha256}`));
    const codes = Uint16Array.from(lines.filter((l) => /^\d/.test(l)), (l) => Number(l.split(',')[1]));
    assert.equal(analyse({ ...run, codes }).figures.std, a.figures.std);
  }
});

test('numbers never show a negative zero, and small values keep their exponent', () => {
  assert.equal(num(-0.01, 1), '0.0');
  assert.equal(num(-2.5, 1), '−2.5');
  assert.equal(plain(0.0008971764473244548), '8.972×10⁻⁴');
});

test('a row that was not fully measured is never called best', () => {
  const plan = { question: 'q', rows: [{ hz: 30, cogging: false, encoder: false }, { hz: 60, cogging: false, encoder: false }], speeds: [1, 3], turns: 2, current: 0.6, cells: { '0/1': { speed: 1, std: 0.2, iqRipple: 0 }, '0/3': { speed: 3, std: 0.3, iqRipple: 0 }, '1/1': { speed: 1, std: 0.01, iqRipple: 0 } } };
  assert.deepEqual(check(plan), []);
  assert.equal(verdict(plan).best.row, plan.rows[0]);
});
