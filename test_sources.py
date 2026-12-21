# SPDX-FileCopyrightText: 2026 CircuitRoom contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Run the fast, offline source selection and evidence checks with unittest."""
import io
import tarfile
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from notices import members, primary_units
from prepare import ROOT, prepare, regular, subset


def archive(entries):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as src:
        for path, data in entries:
            info = tarfile.TarInfo("upstream-1/" + path)
            if data is None:
                info.type = tarfile.SYMTYPE
                info.linkname = "/outside"
                src.addfile(info)
            else:
                info.size = len(data)
                src.addfile(info, io.BytesIO(data))
    return buf.getvalue()


class SourceTests(unittest.TestCase):
    def test_selected_files_only(self):
        names = (ROOT / "arduino-files.txt").read_text().splitlines()
        self.assertEqual(len(names), len(set(names)))
        for project, count in (("ArduinoCore-avr", 52), ("Servo", 4)):
            selected = sorted(n for n in names if n.startswith(project + "/"))
            self.assertEqual(len(selected), count)
            entries = [(n.split("/", 1)[1], n.encode()) for n in selected]
            entries.extend([("drivers/usb.sys", b"omit"), ("bootloaders/opt.hex", b"omit"),
                            ("../other", b"omit"), ("link", None)])
            result = subset(archive(entries), project, names)
            self.assertEqual(result, subset(archive(reversed(entries)), project, names))
            with tarfile.open(fileobj=io.BytesIO(result)) as dest:
                self.assertEqual(dest.getnames(), selected)
                for name in selected:
                    self.assertEqual(dest.extractfile(name).read(), name.encode())

    def test_missing_duplicate_or_link(self):
        for entries in ([], [("file", b"x"), ("file", b"y")], [("file", None)]):
            with self.subTest(entries=entries), self.assertRaises(ValueError):
                subset(archive(entries), "Servo", ["Servo/file"])

    def test_bad_cache_does_not_leave_partial_build(self):
        with TemporaryDirectory() as tmp:
            cache = Path(tmp)
            dest = cache / "new"
            sha = (ROOT / "sources.lock").read_text().split()[1]
            (cache / sha).write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "Unexpected download"):
                prepare(dest, cache)
            self.assertFalse(dest.exists())
            with self.assertRaises(ValueError):
                prepare(cache, cache)
            self.assertEqual((cache / sha).read_bytes(), b"changed")

    def test_symlink_not_a_source(self):
        with TemporaryDirectory() as tmp:
            link = Path(tmp) / "link"
            link.symlink_to(ROOT / "LICENSE")
            with self.assertRaises(ValueError):
                regular(link)

    def test_reject_incomplete_evidence(self):
        with self.assertRaises(ValueError):
            primary_units(["compilation terminated\n"])
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "lib.a"
            path.write_bytes(b"!<arch>\ntruncated")
            with self.assertRaises(ValueError):
                list(members(path))


if __name__ == "__main__":
    unittest.main()
