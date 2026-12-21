# AVR Toolchain for the browser

[License](LICENSE) · [Upstream notices](THIRD_PARTY.md)

Compile an Arduino Uno R3 sketch to Intel HEX inside a browser worker. The target is an ATmega328P running at 16 MHz. You can use this tool independently of CircuitRoom.

The build produces a C++ frontend, assembler, linker and object converter in WebAssembly, plus the headers and libraries for one board. The worker accepts one C++ translation unit, prepends `Arduino.h` and expects `setup()` and `loop()`. Declare functions before use. The standard Uno variant, Servo, SPI and Wire are included. Library installation, automatic prototype generation, device programming and emulation are outside its scope.

## Build from source

Use Bash, Python 3.10+, Node.js 22+, curl, shasum and Docker with Linux containers. Run from a fresh checkout. Choose a new build directory. The first run downloads the sources and prepares the build image.

```sh
WORK="$(mktemp -d)"
python3 prepare.py "$WORK/build"
bash "$WORK/build/build.sh"
```

[prepare.py](prepare.py) verifies the eight downloads against [sources.lock](sources.lock). It keeps only the [selected files](arduino-files.txt) from ArduinoCore-avr and Servo. The new directory contains the isolated recipe, filtered inputs, their digests in `build-inputs.lock` and a `SHA256SUMS` inventory. To prepare offline, pass `--cache DIRECTORY` containing the eight original downloads named by SHA-256. Docker still needs a prepared image or internet access to set one up.

[build.sh](build.sh) checks the inventory and sends just the Dockerfile to Docker. The native and WebAssembly builds run in separate containers without networking. Each has an 8 GiB limit. For parallel builds on larger machines, prefix the build command with `AVR_PARALLEL=1`. See `native.log` and `wasm.log` in the build directory. Start with a new directory when rebuilding. The Emscripten base image is pinned by digest. System packages installed by apt may change.

| Under `$WORK/build/dist` | Purpose |
|---|---|
| `compile.js` | Browser entry point with pinned integrity values |
| `runtime.js` | Isolated child worker for a single compilation |
| `uno.worker.js` | Compiler module loaded from verified bytes |
| `uno.bin` | Gzip archive of the WebAssembly modules and the AVR sysroot |
| `uno.json` | Target, clock, archive size and SHA-256 digests of the worker, archive and inputs |

## Compile Blink

The standalone test driver uses Playwright and Chromium. Install them outside the checkout. The driver serves the compiler from the local build and intercepts requests in a temporary browser context.

```sh
npm install --prefix "$WORK/test" --no-save @playwright/test
"$WORK/test/node_modules/.bin/playwright" install chromium
export NODE_PATH="$WORK/test/node_modules"
node check.mjs "$WORK/build/dist"
```

To compile your own program, supply a file. Standard output contains the HEX records.

```sh
cat > "$WORK/blink.ino" <<'CPP'
void setup() { pinMode(13, OUTPUT); }
void loop() {
  digitalWrite(13, HIGH);
  delay(500);
  digitalWrite(13, LOW);
  delay(500);
}
CPP
node check.mjs "$WORK/build/dist" "$WORK/blink.ino" > "$WORK/blink.hex"
```

## Worker interface

Use a fresh module worker for each request. Send one UTF-8 sketch as a JavaScript string. The reply contains either Intel HEX in `hex` or an `error` code (`invalid-source`, `compile`, `size`, `runtime` or `unavailable`). The caller handles timeout and cancellation by terminating the worker.

Serve all four files together. The trusted entry and child scripts require a JavaScript MIME type. Serve `uno.worker.js` and `uno.bin` as binary data and preserve the archive's gzip bytes. The entry verifies both downloads before passing them to a child module worker. The child imports the compiler from memory. See `check.mjs` for the HTTP headers restricting the entry to those resources and disabling network and child workers inside the compiler.

```js
const worker = new Worker('/compile.js', { type: 'module' });
worker.onmessage = ({ data }) => {
  worker.terminate();
  if (data.hex) console.log(data.hex);
  else console.error(data.error, data.line, data.detail);
};
worker.postMessage(source);
```

The worker uses fixed tool arguments and an in-memory filesystem. It requires WebAssembly and `DecompressionStream`. It can run with network access disabled. Keep compiler diagnostics as plain text. The input limit is 16,384 UTF-8 bytes with no NUL characters. The linker checks 32,256 bytes of program space and 2,048 bytes of static SRAM. Stack and heap use at runtime depend on the program.

## Verify the build

Run `python3 -B -m unittest -v test_sources` for offline tests of input selection, integrity checks and malformed inputs. The optional relinking test rebuilds the native libraries, checks the unmodified sysroot, then adds a single AVR instruction to a function in each of four libraries. It compiles each test sketch twice, changing only one archive at a time.

```sh
bash rebuild-libraries.sh "$WORK/build" "$WORK/changed"
node test-relink.mjs "$WORK/build" "$WORK/changed"
```

See [THIRD_PARTY.md](THIRD_PARTY.md) to generate the per-file notice inventory and check the origin of library objects before considering binary distribution.

## License

Copyright © 2026 CircuitRoom contributors.

The original source in this repository is free software under the [GNU General Public License](LICENSE), version 3 or, at your option, any later version (`GPL-3.0-or-later`). It is provided without warranty, including any implied warranty of merchantability or fitness for a particular purpose. Upstream projects retain their own licenses. This repository distributes the build recipe and source code. Dependencies and compiled artifacts are built locally.

Arduino and Arduino Uno are trademarks of their respective owners. This independent project is maintained by [CircuitRoom](https://circuitroom.io).
