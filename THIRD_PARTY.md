# Source provenance and third-party notices

## Scope

This repository publishes the original compiler adapter, build and test scripts, documentation, input manifest and license. The [GPLv3 text](LICENSE) is an unmodified copy from GCC 15.2.0. The project's choice of GPL-3.0-or-later applies to its original work. No upstream compiler executables, device drivers, firmware images or prebuilt libraries are checked in.

The build fetches upstream code under its own terms. [sources.lock](sources.lock) records the release URLs and SHA-256 digests of the eight upstream archives. The [Dockerfile](Dockerfile) pins the Emscripten SDK base image. The build downloads system packages and prepares the zlib port. Preserve these inputs and the build environment when recording a particular build.

## Compiler and build environment

| Upstream | License information and evidence |
|---|---|
| GCC 15.2.0 and GNU Binutils 2.45 | Principal tools under GPL-3.0-or-later. See each archive's `COPYING3` and individual files. Preserve the accompanying GPL and LGPL versions, `libiberty/COPYING.LIB`, the BSD-style notices in GCC's libbacktrace and the permission in the generated linker script `avr5.x`. |
| GMP 6.3.0 | The release README permits LGPL-3.0-or-later or GPL-2.0-or-later. Retain the README and license texts. |
| MPFR 4.2.1 and MPC 1.3.1 | LGPL-3.0-or-later for the principal libraries. See MPFR's README and MPC's `src/mpc.h`. The C++ frontend links GMP, MPFR and MPC. Preserve sources, build instructions and the ability to recombine the software under the applicable terms. |
| Emscripten 4.0.22 | MIT or University of Illinois/NCSA. Keep LICENSE and AUTHORS. The SDK includes separately licensed runtime code, including musl, LLVM components with LLVM exceptions, and other allocator and support code. The notice collector includes candidate runtime notices even when a particular build omits those components. |
| zlib | The SDK port uses 1.3.1. GCC and Binutils also carry copies with headers identifying 1.2.11 and 1.2.12 respectively. Preserve each original zlib notice and mark changes if modifying those sources. |

## AVR target files

| Upstream | Treatment |
|---|---|
| ArduinoCore-avr 1.8.8 | The standard Uno variant, most core files and Wire carry LGPL-2.1-or-later notices. Both SPI source files offer GPL version 2 or LGPL version 2.1. This build uses the LGPL 2.1 option for SPI. Preserve the permissive notices in the USB sources and `Udp.h`. The compatibility header `cores/arduino/new.h` forwards to `new` and is retained with the core's notices. |
| Servo 1.3.0 | The AVR source and headers specify LGPL-2.1-or-later. Keep `LICENSE.txt` and the file notices. |
| avr-libc 2.2.1 | The root LICENSE describes a modified BSD license and refers to individual sources. Keep LICENSE, AUTHORS and the specific attributions, disclaimers and conditions in the source files and headers, including the Atmel notice in `avr/iom328p.h`. |
| GCC runtime | Preserve `COPYING3`, `COPYING.RUNTIME` and individual notices. The [GCC Runtime Library Exception 3.1](https://spdx.org/licenses/GCC-exception-3.1.html) is an additional permission for qualifying files and eligible compilation processes. It does not generally exempt a compiler distribution from the GPL. |

### Files with no separate notice in the pinned versions

The following records trace the files to their upstream projects. Preserve the project notices together with the original content. This inventory makes no public-domain assumption and grants no additional exceptions.

- **avr-libc.** Keep the top-level modified BSD notice with `libc/misc/ccp_write.S`, `ccp_write_spm.S`, `eewr_block_xmega.c`, `flmap_init.S`, `libc/stdlib/getenv.c`, `system.c`, and the headers `include/locale.h`, `unistd.h`, `fcntl.h`, `signal.h` and `sys/types.h`. The root `signal.h` is distinct from `avr/signal.h`.
- **GCC.** Retain the GCC project terms with `libgcc/enable-execute-stack-empty.c`, the build's implementation of `enable-execute-stack.c`, and the three wrapper headers below. No separate runtime exception is claimed for these files. The collector checks the build aliases and compares the installed headers to the actual archived files.

| Installed GCC header | Upstream path |
|---|---|
| `stdint.h` | `gcc/ginclude/stdint-wrap.h` |
| `syslimits.h` | `gcc/gsyslimits.h` |
| `varargs.h` | `gcc/ginclude/varargs.h` |

## Source selection and changes

The recipe keeps upstream source bytes intact. It repacks ArduinoCore-avr and Servo with a [fixed selection](arduino-files.txt), normalized tar metadata and a new archive root. The build manifest records the resulting hashes. Original platform drivers and bootloaders are excluded. The build configures the native tools for AVR, cross-builds the browser tools with Emscripten and combines the generated loaders with the project's worker. The optional relinking test changes only temporary copies.

## Collect evidence for a local build

Use the exact checkout that built the tools, the build directory including its logs, and its local Docker image. Set `WORK` as in the [build instructions](README.md#build-from-source).

```sh
curl -fsSL --proto '=https' --proto-redir '=https' \
  https://github.com/emscripten-core/emscripten/archive/refs/tags/4.0.22.tar.gz \
  -o "$WORK/emscripten-4.0.22.tar.gz"
python3 notices.py "$WORK/build" "$WORK/emscripten-4.0.22.tar.gz" "$WORK/notices"
(cd "$WORK/notices" && shasum -a 256 -c SHA256SUMS)
```

[notices.py](notices.py) repeats packaging and verifies the three generated files. It compares selected notices in the SDK image with the pinned Emscripten archive and checks the port's zlib source checksum. It records primary translation units for library members in `library-inputs.json`. This is a local audit directory containing original source excerpts and files. It is not a self-contained source release or a grant of rights.

## Before redistributing binaries

Review the exact build and all applicable file notices, including transitive runtime code. Preserve copyright, warranty and license notices and mark changes with dates. Provide corresponding sources for covered artifacts, including changes, interface files, scripts and configuration needed to rebuild them. For network distribution under [GPLv3 section 6(d)](https://gcc.gnu.org/onlinedocs/gcc/Copying.html), provide equivalent source access alongside the object code at no further charge, with clear directions if using a different server. Checksums and upstream URLs alone are insufficient.

Apply the relevant [LGPL 2.1](https://spdx.org/licenses/LGPL-2.1-only.html) or [LGPL 3](https://spdx.org/licenses/LGPL-3.0-or-later.html) requirements to each library and combined work. Where required, provide materials and permission to replace libraries, relink and debug those modifications. Assess firmware separately, including the source and libraries that actually contributed code to it. Review the integration boundary before shipping the compiler with a host application.
