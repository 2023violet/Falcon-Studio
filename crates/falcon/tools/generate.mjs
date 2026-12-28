#!/usr/bin/env node
/**
 * Writes src/generated.rs and tests/official_frames.tsv from the workbench's imported firmware data
 * and the further parameter tables in firmware/: node crates/falcon/tools/generate.mjs.
 *   --check                               only says whether they are up to date
 *   --add <path to Hollow-Gimbal> <commit>  first takes that firmware's table into firmware/, read only
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const here = (path) => new URL(path, import.meta.url);
const read = (name) => JSON.parse(readFileSync(here(`../../../apps/workbench/data/${name}.json`), 'utf8'));
const { messages, vectors, commit } = read('protocol');
const table = read('parameters');
if (table.commit !== commit) throw new Error(`protocol is from ${commit}, parameters from ${table.commit}`);

/** Only what reads. The number of a message that moves the motor or writes is not in the library at all. */
const READS = ['HELLO', 'PARAM_READ', 'PARAM_READ_BATCH', 'TELEMETRY_READ', 'FAULT_SNAPSHOT_READ'];

const add = process.argv.indexOf('--add');
if (add > 0) {
  const [root, ref] = process.argv.slice(add + 1);
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 24 }).trim();
  const show = (path) => git('show', `${ref}:${path}`);
  for (const m of JSON.parse(show('protocol/messages.json')).messages) {
    if (READS.includes(m.name) && Number(m.id) !== messages[m.name]) throw new Error(`${m.name} has another number in ${ref}`);
  }
  const added = {
    fingerprint: `0x${show('firmware/at32f415/include/foc_parameter_table.h').match(/FOC_PARAMETER_TABLE_HASH\s+0x([0-9A-F]+)U/)[1]}`,
    commit: git('rev-parse', '--short', ref),
    parameters: JSON.parse(show('firmware/at32f415/parameters.json')).parameters
      .map(({ id, name, type, unit }) => ({ id, name, type, unit: unit === 'none' ? '' : unit })),
  };
  mkdirSync(here('../firmware'), { recursive: true });
  writeFileSync(here(`../firmware/${added.commit}.json`), `${JSON.stringify(added, null, 1)}\n`);
}
const tables = [table, ...readdirSync(here('../firmware')).sort().map((name) => JSON.parse(readFileSync(here(`../firmware/${name}`), 'utf8')))];
if (new Set(tables.map((t) => t.fingerprint)).size !== tables.length) throw new Error('two tables have the same fingerprint');
const files = {
  '../src/generated.rs': `// Written by tools/generate.mjs. Do not edit.

use crate::parameters::{Kind, Parameter, Table};

${READS.map((name) => `pub const ${name}: u8 = ${messages[name]};`).join('\n')}

#[rustfmt::skip]
pub const TABLES: [Table; ${tables.length}] = [
${tables.map((t) => `    Table { fingerprint: ${t.fingerprint.toLowerCase().replace(/(....)$/, '_$1')}, commit: ${JSON.stringify(t.commit)}, parameters: &[
${t.parameters.map((p) => `        Parameter { id: ${p.id}, name: ${JSON.stringify(p.name)}, kind: Kind::${p.type.toUpperCase()}, unit: ${JSON.stringify(p.unit)} },`).join('\n')}
    ] },`).join('\n')}
];
`,
  '../tests/official_frames.tsv': `${vectors.map((v) => v.join('\t')).join('\n')}\n`,
};
for (const [path, text] of Object.entries(files)) {
  if (!process.argv.includes('--check')) { writeFileSync(here(path), text); continue; }
  let now = '';
  try { now = readFileSync(here(path), 'utf8').replaceAll('\r\n', '\n'); } catch { /* missing is out of date */ }
  if (now !== text) { console.error(`${path.slice(3)} is out of date`); process.exitCode = 1; }
}
