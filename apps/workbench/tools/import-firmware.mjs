#!/usr/bin/env node
/**
 * Takes the message numbers and the shared test frames from a FalconFOC checkout, read only:
 * node tools/import-firmware.mjs [path to Hollow-Gimbal]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? new URL('../../../../Hollow-Gimbal', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const text = (path) => readFileSync(join(root, path), 'utf8');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
const messages = Object.fromEntries(JSON.parse(text('protocol/messages.json')).messages.map((m) => [m.name, Number(m.id)]));
const vectors = text('protocol/tests/vectors.tsv').trim().split(/\r?\n/).map((line) => line.split('\t').map((cell) => (cell === '-' ? '' : cell)));
writeFileSync(new URL('../data/protocol.json', import.meta.url), `${JSON.stringify({
  schema: 'falcon.protocol/1', commit: git('rev-parse', '--short', 'HEAD'),
  uncommitted: git('status', '--short', '--', 'protocol') !== '', messages, vectors,
}, null, 1)}\n`);
console.log(`messages ${Object.keys(messages).length}, frames ${vectors.length}`);
