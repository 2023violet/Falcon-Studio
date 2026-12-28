#!/usr/bin/env node
/**
 * Takes the message numbers, the shared test frames and the parameter table from one commit of the
 * firmware, read only: node tools/import-firmware.mjs [path to Hollow-Gimbal] [commit, main].
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../../../../Hollow-Gimbal', import.meta.url)));
const ref = process.argv[3] ?? 'main';
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 24 });
const text = (path) => git('show', `${ref}:${path}`);
const data = (name) => new URL(`../data/${name}.json`, import.meta.url);
const commit = git('rev-parse', '--short', `${ref}^{commit}`).trim();

const messages = Object.fromEntries(JSON.parse(text('protocol/messages.json')).messages.map((m) => [m.name, Number(m.id)]));
const vectors = text('protocol/tests/vectors.tsv').trim().split(/\r?\n/).map((line) => line.split('\t').map((cell) => (cell === '-' ? '' : cell)));
writeFileSync(data('protocol'), `${JSON.stringify({ schema: 'falcon.protocol/1', commit, uncommitted: false, messages, vectors }, null, 1)}\n`);

// The values read back from Board1 on readbackDate stay; the table around them is the firmware's.
const { readbackDate, parameters: before } = JSON.parse(readFileSync(data('parameters'), 'utf8'));
const values = new Map(before.map((p) => [p.name, p.value]));
const bound = (value) => (value && typeof value === 'object' ? (value.value ?? value.ref ?? null) : (value ?? null));
const { parameters } = JSON.parse(text('firmware/at32f415/parameters.json'));
writeFileSync(data('parameters'), JSON.stringify({
  schema: 'falcon.parameters/1',
  fingerprint: `0x${text('firmware/at32f415/include/foc_parameter_table.h').match(/FOC_PARAMETER_TABLE_HASH\s+0x([0-9A-F]+)U/)[1]}`,
  commit, uncommitted: false, readbackDate,
  parameters: parameters.map((p) => ({
    id: p.id, name: p.name, type: p.type, unit: p.unit === 'none' ? '' : p.unit, access: p.access,
    min: bound(p.min), max: bound(p.max), saved: Boolean(p.persist), brief: p.brief,
    value: values.get(p.name) ?? null,
  })),
}, null, 1));
console.log(`${commit}: messages ${Object.keys(messages).length}, frames ${vectors.length}, parameters ${parameters.length}`);
