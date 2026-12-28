# SPDX-FileCopyrightText: 2026 object not found
# SPDX-License-Identifier: MIT

"""将采集收据导出副本分段，或校验后恢复到新文件。工具不连接数据库。"""
import argparse
import hashlib
from itertools import islice
import json
from pathlib import Path
import re
import tempfile


def receipts(lines, tenant):
    last = 0
    for line in lines:
        row = json.loads(line)
        if (not isinstance(row, list) or len(row) != 7
                or any(type(row[n]) is not int or row[n] <= 0 for n in (0, 1, 2, 6))
                or row[0] <= last or row[1] != tenant or row[4] != "TELEMETRY_INGEST"
                or not isinstance(row[3], str) or not isinstance(row[5], str)
                or not re.fullmatch(r"accepted=\d+, duplicates=\d+", row[5])):
            raise ValueError("Unexpected receipt, ordering, tenant or action")
        last = row[0]
        yield row


def encode(rows):
    return b"".join((json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n").encode()
                    for row in rows)


def descriptor(rows, data):
    return dict(first=rows[0][0], last=rows[-1][0], count=len(rows), sha256=hashlib.sha256(data).hexdigest())


def pack(source, folder, tenant, size=500):
    if tenant < 1 or not 1 <= size <= 5000:
        raise ValueError("Invalid tenant or segment size")
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    segments = []
    with source.open("rb") as stream:
        items = receipts(stream, tenant)
        while rows := list(islice(items, size)):
            data = encode(rows)
            (folder / f"{len(segments):06}.jsonl").write_bytes(data)
            segments.append(descriptor(rows, data))
    if not segments:
        raise ValueError("Empty source")
    manifest = dict(version=1, tenant=tenant, segments=segments)
    raw = json.dumps(manifest, indent=2).encode()
    (folder / "manifest.json").write_bytes(raw)
    return hashlib.sha256(raw).hexdigest()


def restore(folder, destination, digest):
    raw = (folder / "manifest.json").read_bytes()
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("Manifest checksum mismatch")
    manifest = json.loads(raw)
    if manifest["version"] != 1 or not manifest["segments"]:
        raise ValueError("Invalid manifest")
    count = last = 0
    # 所有分段的内容与顺序都通过校验后，再创建恢复文件。
    with tempfile.TemporaryFile(dir=destination.parent) as verified:
        for i, expected in enumerate(manifest["segments"]):
            data = (folder / f"{i:06}.jsonl").read_bytes()
            rows = list(receipts(data.splitlines(), manifest["tenant"]))
            if not rows or rows[0][0] <= last or descriptor(rows, data) != expected:
                raise ValueError("Segment integrity check failed")
            last = rows[-1][0]
            count += len(rows)
            verified.write(data)
        verified.seek(0)
        with destination.open("xb") as output:
            while block := verified.read(65536):
                output.write(block)
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    archive = actions.add_parser("pack", help="按主键顺序分段，打印清单摘要")
    archive.add_argument("source", type=Path, help="按主键升序导出的 JSONL 文件")
    archive.add_argument("folder", type=Path, help="待创建的分段目录")
    archive.add_argument("--tenant", type=int, required=True, help="导出记录所属租户编号")
    verify = actions.add_parser("restore", help="校验清单和分段，输出恢复行数")
    verify.add_argument("folder", type=Path, help="含 manifest.json 和全部分段的目录")
    verify.add_argument("output", type=Path, help="新建的 JSONL 文件，不能覆盖已有文件")
    verify.add_argument("--sha256", required=True, help="pack 输出并单独保存的清单摘要")
    args = parser.parse_args()
    if args.action == "pack":
        print(pack(args.source, args.folder, args.tenant))
    else:
        print(restore(args.folder, args.output, args.sha256), "receipts verified")


if __name__ == "__main__":
    main()
