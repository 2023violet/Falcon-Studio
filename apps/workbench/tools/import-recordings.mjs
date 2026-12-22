#!/usr/bin/env node
/**
 * Builds data/recordings.json and data/parameters.json from a local Hollow-Gimbal checkout.
 * The recordings are raw Board1 bench files the firmware scripts wrote under build/; that
 * folder is not in the firmware repository, so this only runs on the bench machine.
 *
 * Run: node tools/import-recordings.mjs <Hollow-Gimbal path>
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
if (!root) {
  console.error('usage: node tools/import-recordings.mjs <Hollow-Gimbal path>');
  process.exit(2);
}
const out = (name) => new URL(`../data/${name}`, import.meta.url);
const sources = {};

function load(path) {
  const bytes = readFileSync(join(root, path));
  sources[path] = createHash('sha256').update(bytes).digest('hex');
  return JSON.parse(bytes);
}

const b64 = (typed) => Buffer.from(typed.buffer).toString('base64');
const codes = (list) => b64(Uint16Array.from(list));
const UNIT_A = 1 / 2048; // FAST_RECORD current unit, protocol/README.md
const amps = (list) => b64(Int16Array.from(list, (a) => Math.round(a / UNIT_A)));

/** What the firmware script itself computed: the independent reading our analysis is tested against. */
function reading(row) {
  const { mean, std, stopped, iq_ripple_a: iqRipple, orders } = row;
  return { mean, std, stopped, ...(iqRipple === undefined ? {} : { iqRipple }), ...(orders ? { orders } : {}) };
}

// ── Question 1: how high can the speed-loop bandwidth go? (2026-12-16) ────────
const rung = (letter, hz) => {
  const path = `build/tune-run/20261216-${letter}/tune.json`;
  return { path, step: load(path).find((s) => s.hz === hz) };
};
const bandwidth = [['a', 10], ['a', 20], ['a', 30], ['d', 45], ['d', 60], ['d', 80], ['b', 100]].flatMap(([letter, hz]) => {
  const { path, step } = rung(letter, hz);
  return step.rows.map((row) => ({
    row: String(hz),
    speed: row.speed,
    periodUs: row.period_us,
    code: codes(row.codes),
    source: path,
    unstable: step.unstable ?? undefined,
    reading: reading(row),
  }));
});

// ── Question 2: does the cogging table work? (2026-12-19) ─────────────────────
const comparePath = 'build/cogging-run/cal8b-final/compare.json';
const cogging = load(comparePath).rows.map((row) => ({
  row: row.enabled ? 'on' : 'off',
  speed: row.speed_rad_s,
  periodUs: row.record.period_us,
  code: codes(row.record.code),
  iq: amps(row.record.q_a),
  source: comparePath,
  reading: { rippleRad: row.ripple_rms_rad, order7Rad: row.position7_rad, order7Speed: row.speed7_rad_s },
}));

// ── Question 3: does the encoder table hold at speed? (2026-12-18 and 12-19) ──
const speeds = [30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180, -180, 205, -205];
const encoder = [['none', '20261218-235607'], ['cal9', '20261218-235809'], ['cal9b', '20261219-011254']].flatMap(([row, folder]) => {
  const path = `build/speed-run/${folder}/speeds.json`;
  return load(path)
    .filter((r) => speeds.includes(r.speed) && r.record)
    .map((r) => ({
      row,
      speed: r.speed,
      periodUs: r.record.period_us,
      code: codes(r.record.code),
      iq: amps(r.record.q_a),
      source: path,
      ...(row === 'none' ? {} : { lut: row }),
      reading: reading(r),
    }));
});

const lut = (folder) => load(`build/speed-run/${folder}/encoder_lut.json`).offsets;
const sweep = load('build/cogging-run/cal8b-final/sweep.json');

writeFileSync(out('recordings.json'), JSON.stringify({
  schema: 'falcon.recordings/1',
  device: 'Board1',
  motor: '2804',
  countsPerTurn: 65536,
  currentUnitA: UNIT_A,
  direction: -1,
  runs: { bandwidth, cogging, encoder },
  luts: { cal9: lut('20261218-235809'), cal9b: lut('20261219-011254') },
  cogging: { scaleA: sweep.table.scale_a, codes: sweep.table.codes },
  sources,
}));

// ── Parameters: the firmware table, and the values read back from Board1 ─────
const table = load('firmware/at32f415/parameters.json');
const readback = load('build/slot1k/final.json');
const header = readFileSync(join(root, 'firmware/at32f415/include/foc_parameter_table.h'), 'utf8');
const bound = (value) => (value && typeof value === 'object' ? (value.value ?? value.ref ?? null) : (value ?? null));
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
writeFileSync(out('parameters.json'), JSON.stringify({
  schema: 'falcon.parameters/1',
  fingerprint: `0x${header.match(/FOC_PARAMETER_TABLE_HASH\s+0x([0-9A-F]+)U/)[1]}`,
  commit: git('rev-parse', '--short', 'HEAD'),
  uncommitted: git('status', '--short', '--', 'firmware/at32f415/parameters.json') !== '',
  readbackDate: '2026-12-17',
  parameters: table.parameters.map((p) => ({
    id: p.id, name: p.name, type: p.type, unit: p.unit === 'none' ? '' : p.unit, access: p.access,
    min: bound(p.min), max: bound(p.max), saved: Boolean(p.persist), brief: p.brief,
    value: readback.values[p.name] ?? null,
  })),
}, null, 1));
console.log(`runs ${bandwidth.length + cogging.length + encoder.length}, parameters ${table.parameters.length}`);
