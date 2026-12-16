#!/usr/bin/env node
/**
 * One-way sync: Hollow-Gimbal firmware/at32f415/parameters.json
 *   -> apps/studio/src/data/parameters.js
 *
 * The firmware file is the authority for IDs, names, types, units, access,
 * bounds and persistence. This script adds only:
 *   - a UI grouping (purpose-oriented; one group per parameter, full coverage),
 *   - display metadata (unit typography, decimal places, UI relation hints).
 *
 * Usage (from apps/studio):
 *   node tools/sync-parameters.mjs [--source <Hollow-Gimbal path>]
 *
 * No runtime dependency on the firmware repository is created: the generated
 * module is committed with a source snapshot hash.
 */
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const sourceArg = args.indexOf('--source');
const SOURCE_REPO = resolve(
  sourceArg >= 0 ? args[sourceArg + 1] : normalize(join(here, '..', '..', '..', '..', 'Hollow-Gimbal')),
);
const SOURCE_FILE = join(SOURCE_REPO, 'firmware', 'at32f415', 'parameters.json');
const OUT_FILE = join(here, '..', 'src', 'data', 'parameters.js');

/** Purpose-oriented grouping. Every ID appears exactly once. */
const GROUPS = [
  { id: 'current', label: 'Current loop', labelZh: '电流环', ids: [64, 65, 66, 67, 68, 87, 104] },
  { id: 'motion', label: 'Velocity & position', labelZh: '速度 / 位置环', ids: [69, 70, 71, 72, 106, 107, 108] },
  { id: 'motor', label: 'Motor & mechanics', labelZh: '电机与机械', ids: [80, 81, 82, 83, 84, 85, 86, 96, 97, 98, 99, 109] },
  { id: 'safety', label: 'Limits, protection & thermal', labelZh: '限幅、保护与热管理', ids: [73, 74, 112, 113, 114, 115, 116, 117, 118, 119, 127, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148] },
  { id: 'rotor', label: 'Rotor, ADC & encoder', labelZh: '转子、ADC 与编码器', ids: [16, 17, 18, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 88, 89, 90, 91, 92, 93, 94, 95] },
  { id: 'lut', label: 'Compensation & LUTs', labelZh: '补偿与查找表', ids: [149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161] },
  { id: 'comms', label: 'Communication & CAN', labelZh: '通信与 CAN', ids: [1, 2, 3, 120, 121, 122, 123, 124, 125, 126, 128, 129, 130, 131, 132, 133, 134, 170] },
  { id: 'storage', label: 'Boot, storage & receipts', labelZh: '启动、存储与回执', ids: [32, 33, 34, 35, 48, 49, 50, 51, 60, 61, 62] },
  { id: 'diagnostics', label: 'Diagnostics & fast step', labelZh: '诊断与快速电流步', ids: [162, 163, 164, 165, 166, 167, 168, 169] },
];

/** UI hints only: which parameters are derived from another control. */
const DERIVED_FROM = {
  64: 104, 65: 104, 66: 104, 67: 104,
  69: 108, 70: 108,
  84: 83,
};

const UNITS = {
  none: { text: '', decimals: 0 },
  A: { text: 'A', decimals: 2 },
  rad: { text: 'rad', decimals: 3 },
  'rad/s': { text: 'rad/s', decimals: 2 },
  'rad/s^2': { text: 'rad/s²', decimals: 0 },
  'V/A': { text: 'V/A', decimals: 2 },
  'V/(A*s)': { text: 'V/(A·s)', decimals: 0 },
  'A/(rad/s)': { text: 'A/(rad/s)', decimals: 3, sci: true },
  'A/rad': { text: 'A/rad', decimals: 2, sci: true },
  '1/s': { text: '1/s', decimals: 1 },
  us: { text: 'µs', decimals: 0 },
  ms: { text: 'ms', decimals: 0 },
  s: { text: 's', decimals: 0 },
  Hz: { text: 'Hz', decimals: 0 },
  ohm: { text: 'Ω', decimals: 2 },
  H: { text: 'H', decimals: 4, sci: true },
  Wb: { text: 'Wb', decimals: 4, sci: true },
  'N*m/A': { text: 'N·m/A', decimals: 4 },
  'kg*m^2': { text: 'kg·m²', decimals: 3, sci: true },
  'N*m*s/rad': { text: 'N·m·s/rad', decimals: 4, sci: true },
  V: { text: 'V', decimals: 2 },
  C: { text: '°C', decimals: 1 },
  K: { text: 'K', decimals: 0 },
  'N*m': { text: 'N·m', decimals: 2 },
  'N*m/rad': { text: 'N·m/rad', decimals: 2 },
  'N*m*s/rad ': { text: 'N·m·s/rad', decimals: 2 },
};

const REF_LABELS = {
  runtime_iq_limit: 'Iq limit (73)',
  current_ceiling: 'board ceiling',
  tuning_current_limit: 'current limit (68)',
};

function numericBound(bound) {
  if (typeof bound === 'number') return bound;
  if (bound && typeof bound === 'object' && 'value' in bound) return bound.value;
  return null;
}

function rangeText(p) {
  if (Array.isArray(p.allowed)) return p.allowed.join(' / ');
  const min = numericBound(p.min);
  const max = numericBound(p.max);
  const minText =
    min !== null ? String(min) : p.min && typeof p.min === 'object' && p.min.ref ? REF_LABELS[p.min.ref] ?? p.min.ref : '';
  const maxText =
    max !== null ? String(max) : p.max && typeof p.max === 'object' && p.max.ref ? REF_LABELS[p.max.ref] ?? p.max.ref : '';
  if (minText && maxText) return `${minText} … ${maxText}`;
  if (minText) return `≥ ${minText}`;
  if (maxText) return `≤ ${maxText}`;
  return 'read-only';
}

function gitInfo() {
  try {
    const commit = execFileSync('git', ['-C', SOURCE_REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const short = execFileSync('git', ['-C', SOURCE_REPO, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    const branch = execFileSync('git', ['-C', SOURCE_REPO, 'branch', '--show-current'], { encoding: 'utf8' }).trim();
    return { commit, short, branch };
  } catch {
    return { commit: 'unknown', short: 'unknown', branch: 'unknown' };
  }
}

async function main() {
  const raw = JSON.parse(await readFile(SOURCE_FILE, 'utf8'));
  const byId = new Map(raw.parameters.map((p) => [p.id, p]));
  const groupOf = new Map();
  for (const group of GROUPS) {
    for (const id of group.ids) {
      if (groupOf.has(id)) throw new Error(`parameter ${id} assigned to two groups`);
      groupOf.set(id, group.id);
    }
  }
  const missing = raw.parameters.filter((p) => !groupOf.has(p.id));
  if (missing.length) throw new Error(`ungrouped parameters: ${missing.map((p) => `${p.id}:${p.name}`).join(', ')}`);
  const phantom = [...groupOf.keys()].filter((id) => !byId.has(id));
  if (phantom.length) throw new Error(`group references unknown parameters: ${phantom.join(', ')}`);

  const parameters = raw.parameters.map((p) => {
    const unit = UNITS[p.unit] ?? { text: p.unit, decimals: 2 };
    return {
      id: p.id,
      name: p.name,
      type: p.type,
      unit: p.unit,
      unitText: unit.text,
      decimals: unit.decimals,
      ...(unit.sci ? { sci: true } : {}),
      access: p.access,
      group: groupOf.get(p.id),
      persisted: Boolean(p.persist),
      brief: p.brief,
      min: numericBound(p.min),
      max: numericBound(p.max),
      ...(Array.isArray(p.allowed) ? { allowed: p.allowed } : {}),
      ...(p.min && typeof p.min === 'object' && p.min.ref ? { minRef: p.min.ref } : {}),
      ...(p.max && typeof p.max === 'object' && p.max.ref ? { maxRef: p.max.ref } : {}),
      rangeText: rangeText(p),
      editable: p.access !== 'ro',
      ...(DERIVED_FROM[p.id] ? { derivedFrom: DERIVED_FROM[p.id] } : {}),
    };
  });

  parameters.sort((a, b) => a.id - b.id);
  const git = gitInfo();
  const groups = GROUPS.map((g) => ({ id: g.id, label: g.label, labelZh: g.labelZh, count: g.ids.length }));
  const snapshot = {
    repo: 'Hollow-Gimbal',
    file: 'firmware/at32f415/parameters.json',
    commit: git.commit,
    shortCommit: git.short,
    branch: git.branch,
    syncedAt: new Date().toISOString(),
    total: parameters.length,
    schema: raw.schema,
  };

  const out = `/**
 * GENERATED FILE — do not edit by hand.
 * Source: ${snapshot.repo} ${snapshot.file} @ ${snapshot.shortCommit} (${snapshot.branch})
 * Regenerate: node tools/sync-parameters.mjs [--source <Hollow-Gimbal path>]
 *
 * Field authority: firmware JSON. Grouping/display metadata: this UI sync script.
 * Mock readback values live separately in src/data/mock-readback.js and are not
 * device defaults. No readback is stored in this module.
 */
export const PARAM_SNAPSHOT = Object.freeze(${JSON.stringify(snapshot, null, 2)});

export const PARAM_GROUPS = Object.freeze(${JSON.stringify(groups, null, 2)}.map(Object.freeze));

export const PARAMETERS = Object.freeze(${JSON.stringify(parameters, null, 2)}.map(Object.freeze));

export const PARAMETER_BY_ID = new Map(PARAMETERS.map((p) => [p.id, p]));
`;
  await mkdir(dirname(OUT_FILE), { recursive: true });
  await writeFile(OUT_FILE, out, 'utf8');
  console.log(`synced ${parameters.length} parameters from ${SOURCE_REPO} @ ${git.short}`);
  console.log(`groups: ${groups.map((g) => `${g.id}:${g.count}`).join(' ')}`);
  console.log(`wrote ${OUT_FILE}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
