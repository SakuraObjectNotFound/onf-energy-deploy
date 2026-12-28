#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 object not found
# SPDX-License-Identifier: MIT

"""在本机 TDengine 创建示例库、超级表和缺失的应用账号，最后验证读取。"""
import argparse
import base64
import json
import os
from pathlib import Path
import re
import time
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def execute(account, credential, statement):
    encoded = base64.b64encode(f"{account}:{credential}".encode()).decode()
    req = Request("http://127.0.0.1:16041/rest/sql", data=statement.encode(),
                  headers={"Authorization": "Basic " + encoded, "Content-Type": "text/plain"})
    with build_opener(ProxyHandler({}), NoRedirect()).open(req, timeout=45 if statement.startswith("CREATE ") else 5) as reply:
        body = json.load(reply)
    if body.get("code") != 0:
        raise RuntimeError("TDengine rejected an initialization step", body.get("code"))
    return body.get("data", [])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--initialize-local", action="store_true", required=True,
                        help="确认初始化 127.0.0.1:16041 的 onfenergy 测试库")
    parser.parse_args()
    if os.getenv("ONF_TD_URL") != "http://127.0.0.1:16041" or os.getenv("ONF_TD_DATABASE", "onfenergy") != "onfenergy":
        parser.error("Expected the stock Compose endpoint and database")
    admin = os.environ["ONF_TD_ROOT_PASSWORD"]
    user = os.environ["ONF_TD_USER"]
    credential = os.environ["ONF_TD_PASSWORD"]
    if not re.fullmatch(r"[a-z][a-z0-9_]{1,21}", user) or user == "root":
        parser.error("Use a non-root account with a short lowercase identifier")
    if not re.fullmatch(r"[a-zA-Z0-9_.~-]{16,64}", credential) or credential == admin:
        parser.error("Choose a distinct 16 to 64 character application password (letters, digits, _ . ~ -)")
    deadline = time.monotonic() + 90
    while True:
        try:
            execute("root", admin, "SELECT SERVER_VERSION()")
            break
        except (OSError, ValueError, RuntimeError):
            if time.monotonic() >= deadline:
                parser.exit(1, "Check TDengine container readiness and root credentials\n")
            time.sleep(2)
    for statement in Path(__file__).with_name("init.sql").read_text(encoding="utf-8").splitlines():
        if statement.strip() and not statement.lstrip().startswith("--"):
            # Creating vgroups can outlive a REST request on a cold host.
            # Only idempotent schema DDL may be retried.
            deadline = time.monotonic() + 120
            while True:
                try:
                    execute("root", admin, statement.rstrip(";"))
                    break
                except (OSError, RuntimeError) as error:
                    if (isinstance(error, RuntimeError) and error.args[-1] != 918) or time.monotonic() >= deadline:
                        raise
                    time.sleep(2)
    users = execute("root", admin, "SHOW USERS")
    if not any(row[0] == user for row in users):
        execute("root", admin, f"CREATE USER {user} PASS '{credential}'")
    execute(user, credential, "SELECT ts FROM onfenergy.samples LIMIT 1")
    print("TDengine database, supertable and non-root login verified.")


if __name__ == "__main__":
    try:
        main()
    except (KeyError, OSError, ValueError, IndexError, RuntimeError):
        raise SystemExit("Initialization failed. Check variables, existing credentials and TDengine readiness.") from None
