#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 CircuitRoom contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Prepare a fresh build directory. Never copy a checkout or a cache recursively."""
import argparse
import hashlib
import io
import re
import subprocess
import tarfile
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent
RECIPE = """LICENSE Dockerfile sources.lock arduino-files.txt prepare.py
build.sh common.sh native.sh uno.sh wasm.sh compiler.js compile.js runtime.js pack.mjs bundle.mjs
check.mjs rebuild-libraries.sh test-relink.mjs""".split()
PROJECTS = {"gcc", "binutils", "gmp", "mpfr", "mpc", "avr-libc", "ArduinoCore-avr", "Servo"}


def require(test, error):
    if not test:
        raise ValueError(error)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def regular(path):
    require(path.is_file() and not path.is_symlink(), f"Expected a regular file: {path.name}")
    return path.read_bytes()


def subset(data, project, selection):
    """Keep the original file contents. Normalize tar headers and order."""
    names = {path for path in selection if path.startswith(project + "/")}
    require(names, f"No selection for {project}")
    found = {}
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as src:
        for entry in src:
            path = project + "/" + entry.name.partition("/")[2]
            if path in names:
                require(entry.isfile() and path not in found, path)
                found[path] = src.extractfile(entry).read()
    require(names == found.keys(), f"Missing files: {names - found.keys()}")
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w", format=tarfile.USTAR_FORMAT) as dst:
        for name, body in sorted(found.items()):
            info = tarfile.TarInfo(name)
            info.size = len(body)
            dst.addfile(info, io.BytesIO(body))
    return buf.getvalue()


def prepare(dest, cache=None):
    require(not dest.exists() and not dest.is_symlink(), "Use a new directory")
    with TemporaryDirectory(dir=dest.parent) as tmp:
        root = Path(tmp) / "build"
        (root / "sources").mkdir(parents=True)
        for name in RECIPE:
            (root / name).write_bytes(regular(ROOT / name))
        selection = (root / "arduino-files.txt").read_text().splitlines()
        for name in selection:
            require(re.fullmatch(r"(ArduinoCore-avr|Servo)/[\w./-]+", name)
                    and ".." not in name, name)
        inputs = {}
        for row in (root / "sources.lock").read_text().splitlines():
            project, sha, url = row.split()
            require(project in PROJECTS and project not in inputs, project)
            require(re.fullmatch("[0-9a-f]{64}", sha) and url.startswith("https://"), project)
            if cache:
                data = regular(cache / sha)
            else:
                print(f"Downloading {project}", flush=True)
                data = subprocess.check_output(["curl", "--proto", "=https", "--proto-redir", "=https",
                                                "-fsSL", "--retry", "2", "--max-time", "300", url])
            require(digest(data) == sha, f"Unexpected download for {project}")
            if project in ("ArduinoCore-avr", "Servo"):
                data = subset(data, project, selection)
            actual = digest(data)
            (root / "sources" / actual).write_bytes(data)
            inputs[project] = f"{project} {actual}\n"
        require(inputs.keys() == PROJECTS, "Incomplete sources.lock")
        (root / "build-inputs.lock").write_text("".join(inputs.values()))
        sums = [f"{digest(file.read_bytes())}  {file.relative_to(root)}\n"
                for file in sorted(root.rglob("*")) if file.is_file()]
        (root / "SHA256SUMS").write_text("".join(sums))
        root.rename(dest)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("destination", type=Path)
    cli.add_argument("--cache", type=Path, help="Offline directory of original downloads named by SHA-256")
    args = cli.parse_args()
    prepare(args.destination, args.cache)
