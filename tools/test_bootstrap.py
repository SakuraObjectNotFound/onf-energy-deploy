# SPDX-FileCopyrightText: 2026 object not found
# SPDX-License-Identifier: MIT

"""Check the bootstrap statements without opening a database connection."""
import importlib.util
import secrets
from pathlib import Path
import unittest
from unittest.mock import patch


class BootstrapTest(unittest.TestCase):
    def test_only_schema_statements_are_sent_from_init_file(self):
        path = Path(__file__).resolve().parents[1] / "deploy" / "tdengine" / "bootstrap.py"
        spec = importlib.util.spec_from_file_location("bootstrap", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        environment = {
            "ONF_TD_URL": "http://127.0.0.1:16041",
            "ONF_TD_USER": "review",
            "ONF_TD_ROOT_PASSWORD": "test",
            "ONF_TD_PASSWORD": secrets.token_hex(10),
        }
        with patch.dict("os.environ", environment, clear=True), patch("builtins.print"), \
                patch("sys.argv", ["bootstrap.py", "--initialize-local"]), \
                patch.object(module, "execute", return_value=[["review"]]) as execute:
            module.main()
        statements = [call.args[2].split()[0:2] for call in execute.call_args_list]
        self.assertEqual(statements, [
            ["SELECT", "SERVER_VERSION()"], ["CREATE", "DATABASE"],
            ["CREATE", "STABLE"], ["SHOW", "USERS"], ["SELECT", "ts"],
        ])
