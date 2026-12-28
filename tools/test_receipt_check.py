# SPDX-FileCopyrightText: 2026 object not found
# SPDX-License-Identifier: MIT

from pathlib import Path
import tempfile
import unittest

from receipt_check import encode, pack, restore


class ReceiptCheckTest(unittest.TestCase):
    def test_exact_restore_and_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source, archive, output = root / "source", root / "archive", root / "output"
            rows = [[2*i, 1, 7, "gateway", "TELEMETRY_INGEST", "accepted=10, duplicates=0", i]
                    for i in range(1, 1002)]
            source.write_bytes(encode(rows))
            key = pack(source, archive, 1)
            self.assertEqual(restore(archive, output, key), len(rows))
            self.assertEqual(source.read_bytes(), output.read_bytes())
            with self.assertRaises(FileExistsError):
                restore(archive, output, key)
            with self.assertRaises(ValueError):
                restore(archive, root / "altered", "0" * 64)
            (archive / "000001.jsonl").write_bytes(encode(rows[500:999]))
            with self.assertRaises(ValueError):
                restore(archive, root / "altered", key)
            self.assertFalse((root / "altered").exists())
            with self.assertRaises(ValueError):
                pack(source, root / "other", 2)
            rows[1][4] = "INCIDENT_ACK"
            source.write_bytes(encode(rows))
            with self.assertRaises(ValueError):
                pack(source, root / "critical", 1)
