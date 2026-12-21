// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Optional standalone CLI. Only the test driver needs @playwright/test.
// With a sketch argument, print Intel HEX on stdout. Otherwise run self-tests.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { readCompiler } from './pack.mjs';

const [, , directory, sketch] = process.argv;
assert(directory, 'Usage: node check.mjs DIST [FILE.ino]');
const { chromium } = createRequire(import.meta.url)('@playwright/test');
const { worker, archive, entry, runtime } = readCompiler(directory);
const unexpected = [];
const files = new Map([
  ['/', ['text/html', '<!doctype html><link rel="icon" href="data:,">']],
  ['/uno.bin', ['application/octet-stream', archive]],
  ['/uno.worker.js', ['application/octet-stream', worker]],
  ['/compile.js', ['text/javascript', entry]],
  ['/runtime.js', ['text/javascript', runtime]],
]);
const server = createServer(({ url }, res) => {
  if (!files.has(url)) {
    unexpected.push(url);
    return res.writeHead(404).end();
  }
  const [type, body] = files.get(url);
  res.setHeader('content-type', type);
  if (url === '/compile.js') {
    res.setHeader('content-security-policy', "default-src 'none'; connect-src " + origin +
      "/uno.worker.js " + origin + "/uno.bin; worker-src " + origin + "/runtime.js");
  } else if (url === '/runtime.js') {
    res.setHeader('content-security-policy', "default-src 'none'; script-src blob: 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'");
  }
  res.end(body);
});
const browser = await chromium.launch();
let origin;
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  const page = await browser.newPage();
  await page.goto(origin);
  const compile = source => page.evaluate(async source => {
    const w = new Worker('/compile.js', { type: 'module' });
    try {
      return await new Promise((ok, fail) => {
        const timeout = setTimeout(() => fail(Error('Compiler timeout')), 30000);
        w.onerror = e => { clearTimeout(timeout); fail(Error(e.message)); };
        w.onmessage = e => { clearTimeout(timeout); ok(e.data); };
        w.postMessage(source);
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
    assert.equal(error.error, 'compile');
    assert.equal(error.line, 3);
    for (const text of ['\0', 'a'.repeat(16385), 'á'.repeat(8193)]) {
      assert.equal((await compile(text)).error, 'invalid-source');
    }
    console.log('Blink, repeatability, HEX, diagnostics and input limits passed.');
  }
  assert.deepEqual(unexpected, []);
} finally {
  server.close();
  await browser.close();
}
