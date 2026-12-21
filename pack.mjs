// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Read only the fixed Uno subset, with a core built for the standard variant.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';

export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const uno = 'sysroot/arduino/lib/atmega328p-uno/';
const required = new Set([
  ...['core', 'Servo', 'Wire', 'SPI'].map(name => uno + 'lib' + name + '.a'),
  'sysroot/arduino/libraries/Servo/src/Servo.h', 'sysroot/arduino/libraries/Servo/src/avr/ServoTimers.h',
  'sysroot/arduino/libraries/SPI/src/SPI.h', 'sysroot/arduino/libraries/Wire/src/Wire.h',
  'sysroot/arduino/libraries/Wire/src/utility/twi.h',
  'sysroot/arduino/cores/arduino/new', 'sysroot/avr/lib/ldscripts/avr5.x', 'sysroot/libgcc/avr5/libgcc.a',
  'sysroot/avr/lib/avr5/crtatmega328p.o', 'sysroot/avr/lib/avr5/libatmega328p.a',
  'sysroot/avr/lib/avr5/libm.a', 'sysroot/avr/lib/avr5/libc.a',
  'sysroot/arduino/variants/standard/pins_arduino.h', 'sysroot/arduino/cores/arduino/Arduino.h']);
const loaders = { cpp: 'cc1plus', assemble: 'avr-as', link: 'avr-ld', copy: 'objcopy' };

export function readCompiler(root) {
  const worker = readFileSync(join(root, 'uno.worker.js'));
  const archive = readFileSync(join(root, 'uno.bin'));
  const metadata = JSON.parse(readFileSync(join(root, 'uno.json')));
  assert.equal(metadata.target, 'atmega328p');
  assert.equal(metadata.clock, 16000000);
  const entry = readFileSync(join(root, 'compile.js'));
  const runtime = readFileSync(join(root, 'runtime.js'));
  assert.equal(sha(entry), metadata.entry);
  assert.equal(sha(runtime), metadata.runtime);
  assert.equal(sha(worker), metadata.worker);
  assert.equal(sha(archive), metadata.archive);
  assert.equal(archive.length, metadata.size);
  return { worker, archive, entry, runtime };
}

export function manifest(path) {
  return new Map(readFileSync(path, 'utf8').trim().split('\n').map(line => {
    const [, sum, path] = line.split(/\s+/);
    return [path, sum];
  }));
}

export function pack(root, sums = manifest(join(root, 'manifest.txt'))) {
  const wasm = new Set(Object.values(loaders).map(tool => tool + '.wasm'));
  assert(sums.has('cc1plus.wasm'), 'Missing C++ frontend');
  const inputs = new Map();
  function checked(path) {
    const bytes = readFileSync(join(root, path));
    const hash = sha(bytes);
    assert.equal(hash, sums.get(path), path);
    inputs.set(path, hash);
    return bytes;
  }
  const sources = Object.entries(loaders).map(([name, path]) => {
    const js = new TextDecoder('utf-8', { fatal: true }).decode(checked(path + '.js'));
    return 'const ' + name + ' = (() => {\n' + js + '\nreturn ' + (name === 'cpp' ? 'createModule' : 'Module') + ';\n})();\n';
  });
  const worker = Buffer.from(sources.join('') + readFileSync(new URL('compiler.js', import.meta.url), 'utf8'));
  const chunks = [], index = [];
  let offset = 0;
  for (const name of required) assert(sums.has(name), name);
  for (const path of [...sums.keys()].sort()) {
    const header = /^sysroot\/(arduino\/(cores\/arduino|variants\/standard)|avr\/include|gcc-include)\/[\w./+-]+\.h$/.test(path)
      && (!path.includes('/avr/io') || /\/avr\/io(m328p)?\.h$/.test(path));
    if (!header && !required.has(path) && !wasm.has(path)) continue;
    assert(!path.includes('..'));
    const bytes = checked(path);
    index.push([wasm.has(path) ? path : '/' + path, offset, bytes.length]);
    chunks.push(bytes);
    offset += bytes.length;
  }
  const archive = gzipSync(Buffer.concat([Buffer.from(JSON.stringify(index) + '\n'), ...chunks]));
  return { worker, archive, inputs };
}
