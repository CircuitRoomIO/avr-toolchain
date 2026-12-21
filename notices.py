#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 CircuitRoom contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Collect and verify local license evidence. Do not publish the output as a release."""
import argparse
import hashlib
import io
import json
import re
import subprocess
import tarfile
from pathlib import Path
from tempfile import TemporaryDirectory

from prepare import require, digest, regular

ROOT = Path(__file__).resolve().parent
EMSCRIPTEN = "emscripten-4.0.22.tar.gz"
EM_SHA = "ee506a6c9fcfcd06d0fb5dfc5529f8c6d36beb88a4a73505b8619eac6dc81776"
ZLIB = "cache/ports/zlib.3.1.tar.gz"
Z_LICENSE = "cache/ports/zlib/zlib-1.3.1/LICENSE"
PORT = "tools/ports/zlib.py"
SDK = [
    "LICENSE", "AUTHORS", "system/lib/libc/musl/COPYRIGHT", "system/lib/mimalloc/LICENSE",
    *[f"system/lib/{lib}/LICENSE.TXT" for lib in
      ("compiler-rt", "libcxx", "libcxxabi", "libunwind", "llvm-libc")], PORT,
]
FILES = {
    "gcc": "COPYING COPYING3 COPYING.RUNTIME COPYING.LIB COPYING3.LIB zlib/zlib.h "
           "libiberty/COPYING.LIB libbacktrace/backtrace.h libbacktrace/atomic.c libbacktrace/dwarf.c "
           "libbacktrace/fileline.c libbacktrace/posix.c libbacktrace/print.c libbacktrace/sort.c "
           "libbacktrace/state.c libbacktrace/backtrace.c libbacktrace/simple.c libbacktrace/unknown.c "
           "libbacktrace/mmapio.c libbacktrace/mmap.c",
    "binutils": "COPYING COPYING3 COPYING.LIB COPYING3.LIB bfd/COPYING gas/COPYING zlib/zlib.h libiberty/COPYING.LIB",
    "gmp": "COPYING COPYINGv2 COPYINGv3 COPYING.LESSERv3 AUTHORS README",
    "mpfr": "COPYING COPYING.LESSER AUTHORS README",
    "mpc": "COPYING.LESSER AUTHORS src/mpc.h",
    "avr-libc": "LICENSE AUTHORS",
    "Servo": "LICENSE.txt src/Servo.h src/avr/ServoTimers.h src/avr/Servo.cpp",
    "ArduinoCore-avr": "cores/arduino/Arduino.h variants/standard/pins_arduino.h "
                       "libraries/SPI/src/SPI.h libraries/Wire/src/Wire.h",
}


def select(path, required):
    """Keep regular files with original notices, never extract paths from a tar."""
    files = {}
    with tarfile.open(path, "r|*") as archive:
        for item in archive:
            name = item.name.partition("/")[2]
            if not item.isfile():
                continue
            if name in required:
                require(name not in files, name)
                files[name] = archive.extractfile(item).read()
    missing = set(required) - files.keys()
    require(not missing, f"{path}: missing {missing}")
    return files


def members(path):
    """Read the GNU ar member names, including entries in the long-name table."""
    data = path.read_bytes()
    require(data.startswith(b"!<arch>\n"), path)
    i, names = 8, b""
    while i < len(data):
        require(data[i + 58:i + 60] == b"`\n", path)
        name = data[i:i + 16].strip()
        size = int(data[i + 48:i + 58])
        i += 60
        require(0 <= size <= len(data) - i, path)
        if name == b"//":
            names = data[i:i + size]
        elif name != b"/":
            if name.startswith(b"/"):
                name = names[int(name[1:]):].split(b"/\n", 1)[0]
            yield name.rstrip(b"/").decode("ascii")
        i += size + size % 2
    require(i == len(data), path)


def compilation_log(log):
    """Map shipped objects to primary units. Never use a log entry as a filesystem path."""
    with log.open(errors="replace") as stream:
        return primary_units(stream)


def primary_units(stream):
    compiled = {}
    startup_alias = stack_alias = False
    pending = ""
    for line in stream:
        line = pending + line.rstrip("\n")
        if line.endswith("\\"):
            pending = line[:-1]
            continue
        pending = ""
        if line.startswith("ln gcrt1.o crtatmega328p.o "):
            startup_alias = True
        if line.startswith("ln -s /work/src/gcc/libgcc/enable-execute-stack-empty.c enable-execute-stack.c"):
            stack_alias = True
        if not re.search(r" -mmcu=(avr5|atmega328p) ", line):
            continue
        obj = re.search(r" -o ([\w.-]+\.o) ", line)
        src = re.search(r"/work/src/((?:gcc/libgcc|avr-libc)/[\w/.-]+\.(?:c|S|sx))\b", line)
        if obj and src:
            name, unit = obj[1], src[1]
            require(".." not in unit and compiled.setdefault(name, unit) == unit, name)
        elif obj and obj[1] == "enable-execute-stack.o" and " -c enable-execute-stack.c " in line:
            compiled[obj[1]] = "gcc/libgcc/enable-execute-stack-empty.c"
    require(startup_alias and stack_alias, "Missing startup or libgcc source alias in native build log")
    return compiled


def library_sources(build, inputs):
    compiled = compilation_log(build / "native.log")
    result = {}
    for path in inputs:
        if not path.endswith((".o", ".a")):
            continue
        file = build / "out" / path
        if file.name == "crtatmega328p.o":
            result[path] = {file.name: compiled["gcrt1.o"]}
            continue
        objects = list(members(file))
        require(objects and len(objects) == len(set(objects)), path)
        if path.startswith("sysroot/arduino/"):
            prefix = {"libcore.a": "ArduinoCore-avr/cores/arduino/",
                      "libSPI.a": "ArduinoCore-avr/libraries/SPI/src/",
                      "libWire.a": "ArduinoCore-avr/libraries/Wire/src/",
                      "libServo.a": "Servo/src/avr/"}[file.name]
            result[path] = {obj: prefix + ("utility/" if obj == "twi.c.o" else "") + obj[:-2]
                            for obj in objects}
        else:
            result[path] = {obj: compiled[obj] for obj in objects}
    return result


def sdk_files(source):
    require(hashlib.sha256(source.read_bytes()).hexdigest() == EM_SHA, EMSCRIPTEN)
    original = select(source, SDK)
    contents = subprocess.check_output([
        "docker", "run", "--rm", "--pull=never", "--network", "none", "--security-opt=no-new-privileges",
        "--memory=768m", "circuitroom/avr-toolchain:local", "tar", "-C",
        "/emsdk/upstream/emscripten", "-cf", "-", *SDK, "emscripten-version.txt", ZLIB, Z_LICENSE,
    ])
    with tarfile.open(fileobj=io.BytesIO(contents)) as image:
        for name, data in original.items():
            require(image.extractfile(name).read() == data, name)
        require(json.loads(image.extractfile("emscripten-version.txt").read()) == "4.0.22", EMSCRIPTEN)
        zlib = image.extractfile(ZLIB).read()
        digest = hashlib.sha512(zlib).hexdigest()
        require(f"HASH = '{digest}'".encode() in original[PORT], ZLIB)
        with tarfile.open(fileobj=io.BytesIO(zlib)) as archive:
            license_text = archive.extractfile("zlib-1.3.1/LICENSE").read()
        require(license_text == image.extractfile(Z_LICENSE).read(), Z_LICENSE)
    return original, license_text


# Files without individual license text. Keep the upstream project notices
# and the unaltered source of every unit. Never infer a runtime exception.
HEADERS = {
    "gcc": {"stdint.h": "gcc/ginclude/stdint-wrap.h", "syslimits.h": "gcc/gsyslimits.h",
            "varargs.h": "gcc/ginclude/varargs.h"},
    "avr-libc": {h: "include/" + h for h in ("locale.h", "unistd.h", "fcntl.h", "signal.h", "sys/types.h")},
    "ArduinoCore-avr": {"new.h": "cores/arduino/new.h"},
}
PREFIXES = {"gcc": "gcc-include", "avr-libc": "avr/include", "ArduinoCore-avr": "arduino/cores/arduino"}


def verified_inputs(build, temp):
    subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"], cwd=build, check=True)
    subprocess.run(["node", ROOT / "bundle.mjs", build / "out", temp], check=True)
    for name in ("compile.js", "runtime.js", "uno.worker.js", "uno.bin", "uno.json"):
        require(regular(temp / name) == regular(build / "dist" / name), name)
    return json.loads(regular(temp / "uno.json"))["inputs"]


def collect(build, emscripten, dest):
    require(not dest.exists() and not dest.is_symlink(), "Use a new notices directory")
    with TemporaryDirectory(dir=dest.parent) as tmp:
        root = Path(tmp) / "notices"
        root.mkdir()
        inputs = verified_inputs(build, Path(tmp) / "dist")
        sources = dict(row.split() for row in (build / "build-inputs.lock").read_text().splitlines())
        require(sources.keys() == FILES.keys(), "Review the updated list of upstream sources")
        libraries = library_sources(build, inputs)
        units = {unit for entries in libraries.values() for unit in entries.values()}

        def save(path, data):
            require(not Path(path).is_absolute() and ".." not in Path(path).parts, path)
            file = root / path
            file.parent.mkdir(parents=True, exist_ok=True)
            with file.open("xb") as output:
                output.write(data)

        save("library-inputs.json", (json.dumps(libraries, indent=2, sort_keys=True) + "\n").encode())
        for name in ("LICENSE", "THIRD_PARTY.md"):
            save(name, regular(ROOT / name))
        for name in ("uno.json", "sources.lock", "build-inputs.lock", "arduino-files.txt"):
            save(name, regular(build / ("dist/" if name == "uno.json" else "") / name))
        sdk, license_text = sdk_files(emscripten)
        save("zlib/LICENSE", license_text)
        for name, data in sdk.items():
            save("emscripten/" + name, data)
        selected = set((build / "arduino-files.txt").read_text().splitlines())
        for project, sha in sources.items():
            require(re.fullmatch("[0-9a-f]{64}", sha), project)
            archive = build / "sources" / sha
            require(digest(regular(archive)) == sha, project)
            required = set(FILES[project].split())
            required.update(s.split("/", 1)[1] for s in units | selected if s.startswith(project + "/"))
            required.update(HEADERS.get(project, {}).values())
            files = select(archive, required)
            for name, data in files.items():
                save(f"{project}/{name}", data)
                units.discard(f"{project}/{name}")
            for header, original in HEADERS.get(project, {}).items():
                installed = f"sysroot/{PREFIXES[project]}/{header}"
                require(digest(files[original]) == inputs[installed], installed)
        require(not units, f"Unmapped library sources: {units}")
        for path in inputs:
            if path.startswith(("sysroot/avr/include/", "sysroot/gcc-include/")) or path.endswith("avr5.x"):
                save(path, regular(build / "out" / path))
        sums = [f"{digest(f.read_bytes())}  {f.relative_to(root)}\n"
                for f in sorted(root.rglob("*")) if f.is_file()]
        save("SHA256SUMS", "".join(sums).encode())
        root.rename(dest)
        print(f"Indexed {len(sums)} local evidence files in {dest}")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("build", type=Path)
    cli.add_argument("emscripten", type=Path, help=EMSCRIPTEN)
    cli.add_argument("destination", type=Path)
    args = cli.parse_args()
    collect(args.build.absolute(), args.emscripten, args.destination)
