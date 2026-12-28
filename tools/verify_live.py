#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 object not found
# SPDX-License-Identifier: MIT

"""在本机隔离双库写入模拟站点，核对遥测、告警和结算。结束后保留数据。"""
import argparse
import base64
from decimal import InvalidOperation
from importlib.util import module_from_spec, spec_from_file_location
from json import JSONDecodeError
import os
import re
from pathlib import Path
import time
from urllib.error import HTTPError


if __package__:
    from .verify_settlement import CheckFailed, require, verify_settlement
else:
    from verify_settlement import CheckFailed, require, verify_settlement


def requester(api, base, credentials):
    def request(path, body=None, role="operator", expected_error=None):
        try:
            result = api(base, path, credentials[role], body)
        except HTTPError as error:
            error.close()
            require(error.code == expected_error, f"Unexpected HTTP {error.code} on {path} as {role}")
            return None
        except JSONDecodeError as error:
            # The edge simulator always parses JSON. A successful acknowledgement has no body.
            require(path.endswith("/ack") and body is not None and error.doc == "",
                    f"Invalid JSON returned for {path}")
            result = None
        require(expected_error is None, f"Expected HTTP {expected_error} on {path} as {role}")
        return result
    return request


def load_simulator():
    # Import this checkout only; a module named simulator on PYTHONPATH may be unrelated.
    path = Path(__file__).resolve().parents[2] / "onf-energy-edge" / "tools" / "simulator.py"
    require(path.is_file(), "缺少同级 onf-energy-edge/tools/simulator.py，请先放好配套网关仓库")
    spec = spec_from_file_location("onfenergy_simulator", path)
    require(spec is not None and spec.loader is not None, "无法加载同级网关模拟器")
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    require(all(callable(getattr(module, name, None)) for name in ("api", "fetch", "samples")),
            "网关模拟器版本不匹配，请使用配套的 onf-energy-edge")
    return module


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--isolated-empty-databases", action="store_true", required=True,
                        help="确认 live 服务使用两个可丢弃的独立空库。禁止对业务库执行")
    parser.add_argument("--mysql-port", type=int, default=13306, help="与 ONF_DB_URL 一致的本机 MySQL 映射端口，默认 13306")
    args = parser.parse_args()
    simulator = load_simulator()
    api, fetch = simulator.api, simulator.fetch
    end_ms = int(time.time() // 900) * 900_000
    rows = list(simulator.samples("SIM-01", 2, end_ms))
    require([row["ts"] for row in rows] == [end_ms - 1_800_000, end_ms - 900_000],
            "网关模拟器必须按已完成的 15 分钟时段起点标时，请更新 onf-energy-edge")
    port = int(os.getenv("ONF_PORT", "8710"))
    require(1 <= port <= 65535, "Invalid port")
    base = f"http://127.0.0.1:{port}"
    require(os.getenv("ONF_TD_URL") == "http://127.0.0.1:16041", "Use the isolated Compose TDengine endpoint")
    require(os.getenv("ONF_TD_DATABASE", "onfenergy") == "onfenergy", "Use the stock test database name")
    require(1 <= args.mysql_port <= 65535 and os.getenv("ONF_DB_URL", "").split("?")[0] ==
            f"jdbc:mysql://127.0.0.1:{args.mysql_port}/onfenergy",
            "Use the isolated Compose MySQL endpoint")
    tokens = {role: os.environ[f"ONF_{role.upper()}_TOKEN"]
              for role in ("operator", "ingest", "viewer", "inspector")}
    require(len(set(tokens.values())) == 4 and all(re.fullmatch(r"[A-Za-z0-9_.~-]{32,160}", value)
                                                   for value in tokens.values()),
            "Four distinct API role tokens are required for this sandbox")
    user, password = os.environ["ONF_TD_USER"], os.environ["ONF_TD_PASSWORD"]
    require(user and user != "root" and password, "Check TDengine application credentials")
    encoded = base64.b64encode(f"{user}:{password}".encode()).decode()
    request = requester(api, base, tokens)

    def query(sql):
        result = fetch("http://127.0.0.1:16041/rest/sql",
                       {"Authorization": "Basic " + encoded, "Content-Type": "text/plain"}, sql.encode())
        require(result.get("code") == 0 and isinstance(result.get("data"), list), "TDengine query failed")
        return result["data"]

    me = request("/me")
    require(me.get("demo") is False and me.get("role") == "operator", "Expected the live operator profile")
    tenant = int(me["tenant"])
    require(tenant == int(os.getenv("ONF_TENANT_ID", "1")), "Unexpected live tenant")
    for role in ("inspector", "viewer"):
        identity = request("/me", role=role)
        require(identity.get("demo") is False and identity.get("role") == role and identity.get("tenant") == tenant,
                f"Expected the live {role} profile in the same tenant")
    request("/me", role="ingest", expected_error=403)
    require(request("/stations") == [], "Tenant already has stations")
    require(query("SELECT ts FROM onfenergy.samples LIMIT 1") == [], "TDengine already has readings")
    site = request("/stations", {"name": "Synthetic acceptance", "zone": "UTC", "powerKw": 500, "capacityKwh": 2000})
    station = int(site["id"])
    path = f"/stations/{station}"

    def wait_for_archive(device_id, expected):
        sql = ("SELECT CAST(ts AS BIGINT) FROM onfenergy.samples WHERE "
               f"tenant_id={tenant} AND station_id={station} AND device_id={device_id} ORDER BY ts")
        deadline = time.monotonic() + 30
        # The adapter can serialize BIGINT either as decimal text or as a number.
        while [str(row[0]) for row in query(sql)] != [str(row["ts"]) for row in expected]:
            require(time.monotonic() < deadline, f"TDengine did not confirm all {len(expected)} archived rows")
            time.sleep(1)

    device = request(path + "/devices", {"code": "SIM-01", "name": "Synthetic meter", "kind": "ESS"})
    route = path + "/telemetry"
    require(request(route, rows, role="ingest") == {"accepted": 2, "duplicates": 0}, "First ingest failed")
    require(request(route, rows, role="ingest") == {"accepted": 0, "duplicates": 2}, "Replay failed")
    require(request(route + "/latest")[0]["ts"] == rows[-1]["ts"], "Incorrect latest timestamp")
    wait_for_archive(int(device["id"]), rows)
    require(request(route + "?deviceCode=SIM-01") == rows, "Archived history does not match submitted data")
    print("PASS  SIM-01 live ingest, replay, latest, TDengine rows and HTTP history.")
    verify_settlement(request, path, wait_for_archive)
    counts = query("SELECT COUNT(*) FROM onfenergy.samples")
    require(len(counts) == 1 and str(counts[0][0]) == "100", "Expected exactly 100 archived readings")
    print("PASS  100 archived readings verified. Synthetic data retained for inspection.")


if __name__ == "__main__":
    try:
        main()
    except HTTPError as error:
        raise SystemExit(f"HTTP {error.code}. Check service and database credentials.") from None
    except CheckFailed as error:
        raise SystemExit(f"Check failed: {error}") from None
    except KeyError as error:
        if re.fullmatch(r"ONF_[A-Z_]+", str(error.args[0])):
            raise SystemExit(f"Missing environment variable {error.args[0]}. See docs/deploy.md.") from None
        raise SystemExit("Unexpected API response. Check service versions and docs/deploy.md.") from None
    except (ValueError, OSError, IndexError, TypeError, ImportError, AttributeError, InvalidOperation) as error:
        raise SystemExit(f"Check failed ({type(error).__name__}). Check local services and docs/deploy.md.") from None
