#!/usr/bin/env node
/**
 * Builds the firmware's board simulator into .local/virtual, outside the firmware checkout:
 * node tools/build-virtual.mjs [path to Hollow-Gimbal]. Needs cmake, ninja and clang.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../../../../Hollow-Gimbal', import.meta.url)));
const home = fileURLToPath(new URL('../.local/virtual', import.meta.url));
const build = join(home, 'build');
mkdirSync(build, { recursive: true });
const run = (tool, ...args) => execFileSync(tool, args, { stdio: ['ignore', 'ignore', 'inherit'] });
run('cmake', '-S', join(root, 'firmware/at32f415'), '-B', build, '-G', 'Ninja', '-DCMAKE_C_COMPILER=clang', '-DCMAKE_BUILD_TYPE=Release');
run('cmake', '--build', build, '--target', 'falconfoc-board1-sil', '--parallel', '4');
const name = `falconfoc-board1-sil${process.platform === 'win32' ? '.exe' : ''}`;
copyFileSync(join(build, name), join(home, name));
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
writeFileSync(join(home, 'build.json'), JSON.stringify({ commit: git('rev-parse', '--short', 'HEAD'), uncommitted: git('status', '--short', '--untracked-files=no') !== '', built: new Date().toISOString() }));
console.log(join(home, name));
