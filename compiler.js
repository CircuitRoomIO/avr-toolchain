// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The tool factories are static and take their WASM from the verified archive.
// All paths, flags and tools are fixed. Each worker handles one sketch.
async function compile(source, archive) {
  const stream = new Blob([archive]).stream().pipeThrough(new DecompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  const end = bytes.indexOf(10);
  const files = new Map(JSON.parse(new TextDecoder().decode(bytes.subarray(0, end)))
    .map(([name, offset, length]) => [name, bytes.subarray(end + 1 + offset, end + 1 + offset + length)]));
  const binaries = new Map([[cpp, 'cc1plus'], [assemble, 'avr-as'], [link, 'avr-ld'], [copy, 'objcopy']]);
  const headers = [], objects = [];
  for (const [name, data] of files) {
    if (name.endsWith('.wasm')) continue;
    (/\.(o|a|x)$/.test(name) ? objects : headers).push([name, data]);
  }
  async function run(tool, args, input, output) {
    const log = [];
    let status = 0;
    const wasmBinary = files.get(binaries.get(tool) + '.wasm');
    const mod = await tool({
      arguments: args,
      ...(wasmBinary ? { wasmBinary, noInitialRun: true } : {}),
      preRun: [({ FS }) => {
        for (const [name, data] of input) {
          FS.mkdirTree(name.slice(0, name.lastIndexOf('/')) || '/');
          FS.writeFile(name, data);
        }
      }],
      printErr: line => { if (log.length < 64) log.push(line.slice(0, 2048)); },
      onExit: value => { status = value; },
    });
    if (wasmBinary) status = mod.callMain(args);
    if (status || log.some(line => /error:|undefined reference|will not fit|overflowed|not within region/.test(line)) || !mod.FS.analyzePath(output).exists) {
      throw Error(log.join('\n') || 'No ' + output);
    }
    return mod.FS.readFile(output);
  }
  const main = '#include <Arduino.h>\n#line 1 "sketch.ino"\n' + source;
  const asm = await run(cpp, [
    '-quiet', '-imultilib', 'avr5', '-mmcu=avr5', '-mn-flash=1', '-mno-skip-bug',
    '-mdouble=32', '-mlong-double=64', '-fno-rtti', '-fno-enforce-eh-specs',
    '-D__AVR_RODATA_IN_RAM__=1', '-D__AVR_ATmega328P__', '-D__AVR_DEVICE_NAME__=atmega328p', '-DF_CPU=16000000L',
    '-DARDUINO=10819', '-DARDUINO_AVR_UNO', '-DARDUINO_ARCH_AVR',
    '-I/sysroot/arduino/cores/arduino', '-I/sysroot/arduino/variants/standard',
    '-I/sysroot/arduino/libraries/Servo/src', '-I/sysroot/arduino/libraries/SPI/src',
    '-I/sysroot/arduino/libraries/Wire/src', '-I/sysroot/arduino/libraries/Wire/src/utility',
    '-I/sysroot/gcc-include', '-I/sysroot/avr/include',
    '-Os', '-fmax-errors=4', '-std=gnu++11', '-fpermissive', '-fno-exceptions', '-fno-threadsafe-statics',
    '-ffunction-sections', '-fdata-sections', '-Wno-error=narrowing', '/sketch.cpp', '-o', '/sketch.s',
  ], [...headers, ['/sketch.cpp', main]], '/sketch.s');
  const obj = await run(assemble, ['-mmcu=atmega328p', '-o', '/sketch.o', '/sketch.s'],
    [['/sketch.s', asm]], '/sketch.o');
  const lib = '/sysroot/avr/lib/avr5/';
  const elf = await run(link, [
    '-m', 'avr5', '--defsym=__TEXT_REGION_LENGTH__=32256',
    '--defsym=__DATA_REGION_ORIGIN__=0x800100', '--defsym=__DATA_REGION_LENGTH__=2048',
    '-T', '/sysroot/avr/lib/ldscripts/avr5.x', '-Tdata=0x800100',
    '--gc-sections', '-o', '/sketch.elf', lib + 'crtatmega328p.o', '/sketch.o', '--start-group',
    ...['core', 'Servo', 'SPI', 'Wire'].map(name => '/sysroot/arduino/lib/atmega328p-uno/lib' + name + '.a'),
    '/sysroot/libgcc/avr5/libgcc.a',
    lib + 'libm.a', lib + 'libc.a', lib + 'libatmega328p.a', '--end-group',
  ], [...objects, ['/sketch.o', obj]], '/sketch.elf');
  const out = await run(copy, ['-O', 'ihex', '-R', '.eeprom', '/sketch.elf', '/sketch.hex'],
    [['/sketch.elf', elf]], '/sketch.hex');
  return new TextDecoder().decode(out);
}

self.onmessage = async ({ data: { source, archive } }) => {
  self.onmessage = null;
  if (typeof source !== 'string' || source.includes('\0') || new TextEncoder().encode(source).length > 16384) {
    return self.postMessage({ error: 'editError.invalid-sketch' });
  }
  try {
    const hex = await compile(source, archive);
    for (const row of hex.trim().split(/\r?\n/)) {
      if (row === ':00000001FF') continue;
      if (row.slice(7, 9) !== '00' || parseInt(row.slice(3, 7), 16) + parseInt(row.slice(1, 3), 16) > 32256) {
        return self.postMessage({ error: 'uno.sizeError' });
      }
    }
    self.postMessage({ hex });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (/region .text. overflowed|will not fit in region .text./.test(message)) {
      return self.postMessage({ error: 'uno.sizeError' });
    }
    const diagnostic = message.match(/sketch\.ino:(\d+):(?:\d+:)?\s*(?:fatal )?error:\s*(.+)/);
    self.postMessage({ error: 'uno.compileError', line: Number(diagnostic?.[1]) || undefined,
      detail: (diagnostic?.[2] ?? message).slice(0, 360) });
  }
};
