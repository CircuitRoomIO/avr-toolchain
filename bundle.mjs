// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Inputs are the two tool builds, never a site or an app bundle.
import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pack, sha } from './pack.mjs';

const [, , root, dest] = process.argv;
assert(root && dest, 'Usage: node bundle.mjs BUILD_OUTPUT NEW_DIRECTORY');
const names = new Set(['cc1plus', 'avr-as', 'avr-ld', 'objcopy'].flatMap(name => [name + '.js', name + '.wasm']));
const files = new Map();
for (const file of readdirSync(root, { recursive: true })) {
  const path = join(root, file);
  const stat = lstatSync(path);
  if (stat.isDirectory()) continue;
  assert(stat.isFile() && (names.has(file) || file === 'cc1plus-checksum.cc' || file.startsWith('sysroot/')),
    'Unexpected file in build: ' + file);
  files.set(file, sha(readFileSync(path)));
}
for (const file of names) assert(files.has(file), 'Missing tool: ' + file);
const { worker, archive, inputs } = pack(root, files);
const metadata = {
  target: 'atmega328p', clock: 16000000,
  worker: sha(worker), archive: sha(archive), size: archive.length,
  inputs: Object.fromEntries(inputs),
};
mkdirSync(dest);
writeFileSync(join(dest, 'uno.worker.js'), worker);
writeFileSync(join(dest, 'uno.bin'), archive);
writeFileSync(join(dest, 'uno.json'), JSON.stringify(metadata, null, 2) + '\n');
console.log('Built an Uno R3 compiler from ' + inputs.size + ' inputs.');
