#!/usr/bin/env node
/**
 * Builds the firmware's board simulator from one commit into .local/virtual:
 * node tools/build-virtual.mjs [path to Hollow-Gimbal] [commit, main]. Needs cmake, ninja and clang.
 * The firmware checkout is only read; the commit's files are laid out beside the build.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { firmwareFile } from './firmware-file.mjs';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../../../../Hollow-Gimbal', import.meta.url)));
const ref = process.argv[3] ?? 'main';
const home = fileURLToPath(new URL('../.local/virtual', import.meta.url));
const [source, build, archive] = ['source', 'build', 'source.tar'].map((name) => join(home, name));
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
const run = (tool, args, cwd) => execFileSync(tool, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
const commit = git('rev-parse', '--short', `${ref}^{commit}`);
rmSync(source, { recursive: true, force: true });
mkdirSync(source, { recursive: true });
// The documents are most of the repository, and no part of the build.
git('archive', '--format=tar', '-o', archive, commit, ...git('ls-tree', '-d', '--name-only', commit).split('\n').filter((name) => name !== 'docs'));
run('tar', ['-xf', '../source.tar'], source);
rmSync(archive);
run('cmake', ['--fresh', '-S', join(source, 'firmware/at32f415'), '-B', build, '-G', 'Ninja', '-DCMAKE_C_COMPILER=clang', '-DCMAKE_BUILD_TYPE=Release']);
run('cmake', ['--build', build, '--target', 'falconfoc-board1-sil', '--parallel', '2']);
const name = `falconfoc-board1-sil${process.platform === 'win32' ? '.exe' : ''}`;
copyFileSync(join(build, name), join(home, name));
// One with a boot loader starts from a firmware file; the workbench sees by it that there is a boot loader.
const factory = join(home, 'factory.bin');
rmSync(factory, { force: true });
if (existsSync(join(source, 'firmware/at32f415/sil/foc_update_sil.c'))) {
  const header = readFileSync(join(source, 'firmware/at32f415/include/foc_version.h'), 'utf8');
  writeFileSync(factory, firmwareFile(['MAJOR', 'MINOR', 'PATCH'].map((part) => Number(new RegExp(`FOC_FIRMWARE_VERSION_${part} (\\d+)U`).exec(header)[1]))));
}
// The copy holds another project's documents and agent rules, which nobody should mistake for ours.
for (const folder of [source, build]) rmSync(folder, { recursive: true, force: true });
writeFileSync(join(home, 'build.json'), JSON.stringify({ commit, uncommitted: false, built: new Date().toISOString() }));
console.log(join(home, name));
