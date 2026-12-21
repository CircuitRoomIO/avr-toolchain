// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Exercise the standalone compiler without editing its worker, the app or the input sketch.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [, , build, modified] = process.argv;
assert(build && modified, 'Usage: node test-relink.mjs BUILD MODIFIED_OUTPUT');
const work = mkdtempSync(join(tmpdir(), 'uno-relink-'));
const libs = 'sysroot/arduino/lib/atmega328p-uno';
const sketches = {
  core: 'void setup() { pinMode(13, OUTPUT); digitalWrite(13, HIGH); }',
  Servo: '#include <Servo.h>\nServo motor;\nvoid setup() { motor.attach(9); }',
  SPI: '#include <SPI.h>\nvoid setup() { SPI.begin(); }',
  Wire: '#include <Wire.h>\nvoid setup() { Wire.begin(); }',
};
function firmware(dist, sketch) {
  return execFileSync(process.execPath, [join(build, 'check.mjs'), dist, sketch], { encoding: 'ascii' });
}
function size(hex) {
  return hex.trim().split(/\r?\n/).reduce((total, row) => total + parseInt(row.slice(1, 3), 16), 0);
}

try {
  const clean = join(build, 'dist');
  const metadata = dir => JSON.parse(readFileSync(join(dir, 'uno.json')));
  const original = metadata(clean);
  const out = join(work, 'out');
  cpSync(join(build, 'out'), out, { recursive: true });
  for (const [lib, source] of Object.entries(sketches)) {
    const archive = libs + '/lib' + lib + '.a';
    const sketch = join(work, lib + '.ino');
    writeFileSync(sketch, source + '\nvoid loop() {}\n');
    const before = firmware(clean, sketch);
    copyFileSync(join(modified, archive), join(out, archive));
    const dist = join(work, lib);
    execFileSync(process.execPath, [join(build, 'bundle.mjs'), out, dist]);
    copyFileSync(join(build, 'out', archive), join(out, archive));
    const updated = metadata(dist);
    assert.equal(updated.worker, original.worker);
    const changed = Object.keys(updated.inputs).filter(k => original.inputs[k] !== updated.inputs[k]);
    assert.deepEqual(changed, [archive]);
    const after = firmware(dist, sketch);
    assert.notEqual(after, before);
    assert.equal(size(after), size(before) + 2, lib + ': expected one additional AVR nop');
    console.log(lib, size(before), '->', size(after), 'bytes');
  }
  execFileSync(process.execPath, [join(build, 'bundle.mjs'), out, join(work, 'restored')]);
  assert.deepEqual(metadata(join(work, 'restored')), original);
} finally {
  rmSync(work, { recursive: true, force: true });
}
