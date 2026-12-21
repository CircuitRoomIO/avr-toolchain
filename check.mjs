// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Optional standalone CLI. Only the test driver needs @playwright/test.
// With a sketch argument, print Intel HEX on stdout. Otherwise run self-tests.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { readCompiler } from './pack.mjs';

const [, , directory, sketch] = process.argv;
assert(directory, 'Usage: node check.mjs DIST [FILE.ino]');
const { chromium } = createRequire(import.meta.url)('@playwright/test');
const { worker, archive } = readCompiler(directory);

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const unexpected = [];
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === 'http://uno.invalid/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    if (url === 'http://uno.invalid/uno.bin') return route.fulfill({ contentType: 'application/octet-stream', body: archive });
    if (url === 'http://uno.invalid/uno.worker.js') return route.fulfill({
      contentType: 'text/javascript; charset=utf-8', body: worker,
      headers: { 'content-security-policy': "default-src 'none'; script-src 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'" },
    });
    unexpected.push(url);
    return route.abort();
  });
  await page.goto('http://uno.invalid/');
  const compile = source => page.evaluate(async source => {
    const archive = await (await fetch('/uno.bin')).arrayBuffer();
    const w = new Worker('/uno.worker.js', { type: 'module' });
    try {
      return await new Promise((ok, fail) => {
        const timeout = setTimeout(() => fail(Error('Compiler timeout')), 30000);
        w.onerror = e => { clearTimeout(timeout); fail(Error(e.message)); };
        w.onmessage = e => { clearTimeout(timeout); ok(e.data); };
        w.postMessage({ source, archive }, [archive]);
      });
    } finally { w.terminate(); }
  }, source);

  const blink = 'void setup() { pinMode(13, OUTPUT); }\nvoid loop() { digitalWrite(13,HIGH); delay(500); digitalWrite(13,LOW); delay(500); }';
  const result = await compile(sketch ? readFileSync(sketch, 'utf8') : blink);
  if (!result.hex) throw Error(JSON.stringify(result));
  const records = result.hex.trim().split(/\r?\n/);
  assert.equal(records.pop(), ':00000001FF');
  assert(records.length > 0);
  for (const row of records) {
    assert.match(row, /^:(?:[\da-f]{2})+$/i);
    const bytes = Buffer.from(row.slice(1), 'hex');
    assert.equal(bytes.length, bytes[0] + 5);
    assert.equal(bytes[3], 0);
    assert(bytes.readUInt16BE(1) + bytes[0] <= 32256);
    assert.equal(bytes.reduce((a, b) => a + b, 0) % 256, 0);
  }
  if (sketch) process.stdout.write(result.hex);
  else {
    assert.equal((await compile(blink)).hex, result.hex);
    const error = await compile('void setup() {}\nvoid loop() {\n  missingFunction();\n}\n');
    assert.equal(error.line, 3);
    for (const text of ['\0', 'a'.repeat(16385), 'á'.repeat(8193)]) {
      assert.equal((await compile(text)).error, 'editError.invalid-sketch');
    }
    console.log('Blink, repeatability, HEX, diagnostics and input limits passed.');
  }
  assert.deepEqual(unexpected, []);
} finally { await browser.close(); }
