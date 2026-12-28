# SPDX-FileCopyrightText: 2026 object not found
# SPDX-License-Identifier: MIT

from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import release_check as review


class ReleaseCheckTest(unittest.TestCase):
    def test_rename_skips_only_missing_deleted_paths_in_worktree(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(review, "ROOT", Path(tmp)):
            (review.ROOT / ".git").mkdir()
            (review.ROOT / "restored.py").touch()
            (review.ROOT / "new.py").touch()
            (review.ROOT / "directory").mkdir()
            deleted = b"old.py\0restored.py\0directory\0"
            paths = deleted + b"new.py\0missing.py\0"
            with patch.object(review, "git", side_effect=[deleted, paths]):
                self.assertEqual(list(review.candidates(False)), [
                    ("restored.py", None), ("directory", None), ("new.py", None), ("missing.py", None)
                ])
            with patch.object(review, "git", return_value=b"100644 abc123 0\told.py\0") as git:
                self.assertEqual(list(review.candidates(True)), [("old.py", "abc123")])
                git.assert_called_once_with("ls-files", "-z", "--stage")
