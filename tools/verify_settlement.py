# SPDX-FileCopyrightText: 2026 object not found
# SPDX-License-Identifier: MIT

"""由 verify_live.py 在隔离环境中调用，分时段复算结算金额并检查历史记录。"""
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP

STEP_MS = 900_000
SLOTS = 96
DEVICE = "SIM-02"


class CheckFailed(Exception):
    """A diagnostic that does not include raw HTTP responses or credentials."""


def require(condition, message):
    if not condition:
        raise CheckFailed(message)


def decimal(value):
    return Decimal(str(value))


def money(energy, price):
    return (energy * decimal(price)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def verify_bill(plan, invoice, preview):
    """每 15 分钟单独计算计划和偏差金额。两项分别舍入到分，再求和。"""
    points, meters, lines = plan["points"], invoice["meters"], preview["lines"]
    require(len(points) == len(meters) == len(lines) == SLOTS, "Expected 96 settlement intervals")
    require(preview["origin"] == invoice["origin"], "Device metering provenance changed")
    net = adjustment = total = Decimal(0)
    for slot, (point, meter, line) in enumerate(zip(points, meters, lines), 1):
        planned = decimal(point["powerKw"]) / 4
        actual = decimal(meter["actualKw"]) / 4
        difference = actual - planned
        fee = money(difference, meter["deviationPrice"])
        amount = money(planned, point["price"]) + fee
        require(point["slot"] == meter["slot"] == line["slot"] == slot and
                line["actualKw"] == meter["actualKw"] and line["deviationPrice"] == meter["deviationPrice"] and
                decimal(line["actualKwh"]) == actual and decimal(line["deviationKwh"]) == difference and
                decimal(line["adjustment"]) == fee and decimal(line["amount"]) == amount,
                f"Settlement mismatch at slot {slot}")
        net += difference
        adjustment += fee
        total += amount
    require(decimal(preview["deviationKwh"]) == net and decimal(preview["adjustment"]) == adjustment and
            decimal(preview["amount"]) == total, "Settlement totals differ from the independent calculation")
    return total


def verify_events(request, station, samples):
    path = station + "/incidents"

    def events():
        rows = [event for event in request(path, role="inspector") if event["deviceCode"] == DEVICE]
        require(len(rows) == 3 and all(e["rule"] == "HIGH_TEMP" for e in rows), "Expected three temperature events")
        return {row["openedMs"]: row for row in rows}

    start, last = samples[0]["ts"], samples[-1]["ts"]
    history = events()
    require(set(history) == {start - STEP_MS, start + 3 * STEP_MS, last}, "Incorrect event times")
    late, brief, active = (history[t] for t in sorted(history))
    require(brief["historical"] is False and brief["recoveredMs"] == start + 4 * STEP_MS,
            "Within-batch temperature recovery missing")
    require(late["historical"] is True and late["recoveredMs"] is None and late["detectedThroughMs"] == last,
            "Late evidence must retain the detection cutoff without inventing a recovery")
    require(active["historical"] is False and active["recoveredMs"] is None and active["ackMs"] is None,
            "Expected an unacknowledged active event")

    ack = path + f"/{int(active['id'])}/ack"
    note = {"note": "Synthetic inspection"}
    request(ack, note, role="viewer", expected_error=403)
    request(ack, note, role="inspector")
    request(ack, note, role="inspector", expected_error=409)
    confirmed = events()[last]
    require(confirmed["ackBy"] == "inspector" and confirmed["note"] == note["note"]
            and confirmed["ackMs"] is not None and confirmed["recoveredMs"] is None,
            "Inspector acknowledgement must not resolve an alarm")
    return confirmed


def verify_settlement(request, station, wait_for_archive):
    device = request(station + "/devices", {"name": "Time series", "code": DEVICE, "kind": "ESS"})
    date = datetime.now(timezone.utc).date() - timedelta(days=2)
    day = f"{station}/market/{date}"
    start = request(day)["startMs"]
    end = start + SLOTS * STEP_MS
    draft = request(day + "/demo")
    saved = request(day + "/versions", dict(draft, baseVersion=0))
    plan = saved["plan"]
    require(saved["meta"]["version"] == 1 and len(plan["points"]) == SLOTS, "Expected a new 96-point plan")
    samples = [
        {"deviceCode": DEVICE, "powerKw": float(decimal(point["powerKw"]) * Decimal("0.96")),
         "ts": start + i * STEP_MS, "temperatureC": 55 if i in (3, 95) else 26, "soc": 60}
        for i, point in enumerate(plan["points"])
    ]
    route = station + "/telemetry"

    def upload(rows, count):
        require(request(route, rows, role="ingest") == {"accepted": count, "duplicates": len(rows) - count},
                "Unexpected accepted/duplicate counts on the second device")

    upload(samples[::-1], SLOTS)
    upload(samples, 0)
    request(route, [dict(samples[0], temperatureC=27)], role="ingest", expected_error=409)
    late = dict(samples[0], ts=start - STEP_MS, temperatureC=60)
    upload([late], 1)
    latest = [s for s in request(route + "/latest") if s["deviceCode"] == DEVICE]
    require(len(latest) == 1 and latest[0]["ts"] == samples[-1]["ts"], "Late point replaced the latest sample")
    confirmed = verify_events(request, station, samples)
    recovery = dict(samples[-1], ts=end, temperatureC=26)
    upload([recovery], 1)
    resolved = [e for e in request(station + "/incidents", role="inspector") if e["id"] == confirmed["id"]]
    require(resolved == [dict(confirmed, recoveredMs=end)], "Recovery did not preserve the inspection record")
    print("PASS  Reverse ingest, replay, conflict, active and late events, inspector acknowledgement and recovery.")

    expected = [late, *samples, recovery]
    wait_for_archive(int(device["id"]), expected)
    query = route + "?deviceCode=" + DEVICE
    history = request(query + "&limit=200")
    require(len(history) == len(expected) and
            all(all(row.get(k) == v for k, v in sample.items()) for row, sample in zip(history, expected)),
            "Archived history differs from the 98 submitted samples")
    actual = request(query + f"&from={start}&to={end}&limit=200")
    require(actual == history[1:-1], "Delivery day must include 96 samples and exclude the surrounding readings")

    version = day + "/versions/1"
    request(version + "/confirm", {})
    meters = [{"slot": i + 1, "actualKw": row["powerKw"], "deviationPrice": 1.25 if i >= 65 else -0.12}
              for i, row in enumerate(actual)]
    invoice = {"meters": meters, "origin": {"kind": "DEVICE", "deviceCode": DEVICE,
                                           "powerEdited": False, "priceEdited": False}}
    request(version + "/preview", dict(invoice, meters=meters[:-1]), expected_error=400)
    preview = request(version + "/preview", invoice)
    total = verify_bill(plan, invoice, preview)
    settled = request(version + "/settle", invoice)
    require(settled["settlement"] == preview and settled["meta"]["settledAt"] is not None,
            "Final bill differs from the preview")
    require(request(version + "/settle", invoice) == settled and request(version) == settled,
            "Settlement replay or readback changed the recorded version")
    print(f"PASS  {date} UTC, 95 slots rejected, 96 lines checked, CNY {total:.2f}, repeat settlement unchanged.")


if __name__ == "__main__":
    raise SystemExit("Run tools/verify_live.py --isolated-empty-databases against an empty local sandbox.")
