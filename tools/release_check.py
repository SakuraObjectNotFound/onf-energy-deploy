#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 object not found
# SPDX-License-Identifier: MIT

"""只读检查工作区或完整 Git 索引，不打印命中的原文。"""

import argparse
import ipaddress
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
SKIP = {".git", ".idea", ".vscode", ".venv", ".gradle", "__pycache__", "output",
        "node_modules", "target", "dist", "build", "coverage", ".vite"}
PRIVATE_FILES = {".npmrc", ".netrc", ".pypirc", "id_rsa", "id_ed25519",
                 "id_ecdsa", "credentials.json", "denylist.txt", "private-terms.txt"}
PRIVATE_SUFFIXES = {".pem", ".key", ".crt", ".cer", ".p12", ".pfx", ".jks",
                    ".keystore", ".der", ".kdbx", ".sqlite", ".sqlite3", ".db"}
PUBLIC_HOSTS = {
    "www.w3.org", "www.apache.org", "maven.apache.org", "maven.org",
    "repo.maven.apache.org", "repo1.maven.org", "plugins.gradle.org",
    "services.gradle.org", "docs.gradle.org", "docs.oracle.com", "openjdk.org",
    "spring.io", "docs.spring.io", "start.spring.io", "repo.spring.io",
    "docs.docker.com", "hub.docker.com", "www.postgresql.org", "redis.io", "dev.mysql.com",
    "docs.tdengine.com", "docs.taosdata.com", "mosquitto.org", "mqtt.org", "docs.emqx.com",
    "www.modbus.org", "app.onfenergy.invalid", "docs.openremote.io", "openems.github.io", "doc.ruoyi.vip",
    "developer.android.com", "schemas.android.com", "ant.design", "element-plus.org", "thingsboard.io", "grafana.com",
    "registry.npmjs.org", "registry.npmmirror.com", "registry.yarnpkg.com", "www.npmjs.com", "npmjs.com",
    "nodejs.org", "vite.dev", "vuejs.org", "react.dev", "www.typescriptlang.org",
    "developer.mozilla.org", "opensource.org", "spdx.org", "www.gnu.org",
    "github.com", "raw.githubusercontent.com", "opencollective.com", "tidelift.com",
    "example.org", "example.com", "example.net", "host.docker.internal",
    "gateway.docker.internal", "0.0.0.0", "::", "::1",
}
PRIVATE_IP = re.compile(
    r"(?<![\w.])(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01])|169\.254)"
    r"(?:\.\d{1,3}){2,3}(?!\w|\.\d)|(?<![\w:])(?:f[cd]\w{2}|fe[89ab]\w):[a-f0-9:]+", re.I
)
LOCAL_PATH = re.compile(r"(?i)(?:\b[a-z]:[\\/]+(?:users|documents and settings)[\\/]+"
                        r"|/(?:users|home)/(?!app/|node/|runner/)|\b[d-z]:\\+)[^/\\\s]+")
URL = re.compile(r"""(?i)\b(?:https?|wss?|mqtts?|ftps?|amqps?|rediss?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?)://[^\s'"`<>()]+""")
KEY = r"(?:password|passwd|pwd|secret|token|api[-_]?key|access[-_]?key)"
ASSIGN = re.compile(
    rf"""(?ix)(?<!\{{)\b[\w.-]*{KEY}["']?\s*[:=]\s*"""
    r"""(?:"([^"\r\n]*)"|'([^'\r\n]*)'|(\$\{[^}\r\n]*\}|[^\s,;#"'<>]+))"""
)
TOKEN = re.compile(r"-----BEGIN (?:[\w ]+ )?PRIVATE KEY-----|"
                   r"\b(?:AKIA[A-Z0-9]{16}|gh[pousr]_[\w]{30,}|github_pat_[\w]{40,}|"
                   r"sk-[\w-]{32,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}|Bearer\s+[\w.-]{20,})\b")
PLACEHOLDER = re.compile(
    r"(?i)(?:\$[a-z_]\w*|<[^>]+>|\*+|changeme|change[-_]me|replace[-_]me|"
    r"(?:local|dev|demo|example|test|sample|onfenergy)(?:[-_](?:only|dev|local|password|secret|example|demo))*|"
    r"postgres|redis|true|false|null|none)"
)


def git(*args):
    return subprocess.run(["git", "-C", str(ROOT), *args], check=True,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout


def candidates(staged):
    """Yield a relative filename and, for the index, the immutable blob ID."""
    if (ROOT / ".git").exists():
        args = ["--stage"] if staged else ["--cached", "--others", "--exclude-standard"]
        deleted = set() if staged else set(git("ls-files", "-z", "--deleted").split(b"\0"))
        for entry in git("ls-files", "-z", *args).split(b"\0"):
            if not entry:
                continue
            blob = None
            if staged:
                metadata, entry = entry.split(b"\t", 1)
                mode, oid, stage = metadata.split()
                if stage != b"0" or not mode.startswith(b"100"):
                    raise ValueError("unsupported index entry")
                blob = oid.decode("ascii")
            name = entry.decode("utf-8")
            if not staged and entry in deleted:
                # A renamed file can still be in the index. lstat keeps dangling links visible.
                try:
                    (ROOT / name).lstat()
                except FileNotFoundError:
                    continue
            yield name, blob
    elif staged:
        raise ValueError("missing Git index")
    else:
        def fail(error):
            raise error
        for directory, folders, names in os.walk(ROOT, onerror=fail):
            folders[:] = [d for d in folders if d not in SKIP]
            for name in names:
                yield (Path(directory) / name).relative_to(ROOT).as_posix(), None


def sensitive_file(path):
    name = path.name.casefold()
    env = name == ".env" or name.startswith(".env.") or name.endswith(".env")
    return (name in PRIVATE_FILES or path.suffix.casefold() in PRIVATE_SUFFIXES
            or (env and name not in {".env.example", ".env.sample", ".env.template"}))


def literal(value):
    if value:
        # Compose uses the text after '?' only as a missing-variable error.
        if re.fullmatch(r"\$\{[a-zA-Z_]\w*:?\?[^{}]*\}", value):
            return False
        variable = re.fullmatch(r"\$\{[\w.-]+(?::[-=]?([^{}]*))?\}", value)
        if variable:
            value = variable[1]
    return bool(value and not PLACEHOLDER.fullmatch(value))


def findings(line, terms, config):
    folded = line.casefold() if terms else ""
    if any(term in folded for term in terms):
        yield "private term"
    if LOCAL_PATH.search(line):
        yield "local path"
    for match in PRIVATE_IP.finditer(line):
        try:
            ip = ipaddress.ip_address(match.group())
        except ValueError:
            continue
        if ip.is_private or ip.is_link_local:
            yield "non-public IP"
    if TOKEN.search(line):
        yield "credential marker"
    for match in ASSIGN.finditer(line):
        quoted, single, plain = match.groups()
        if literal(quoted or single or (plain if config else None)):
            yield "literal credential"
    if any(literal(item) for item in re.findall(rf"<{KEY}>([^<]+)</{KEY}>", line, re.I)):
        yield "XML credential"
    for match in URL.finditer(line):
        try:
            url = urlsplit(match.group())
            host = (url.hostname or "").rstrip(".")
            if literal(url.password):
                yield "URL credential"
        except ValueError:
            yield "malformed URL"
            continue
        if not host or host in PUBLIC_HOSTS or host.endswith((".localhost", ".example", ".invalid")):
            continue
        if re.fullmatch(r"[\w-]+", host) or host.startswith("$"):
            continue  # Compose service name or environment reference
        try:
            if ipaddress.ip_address(host).is_loopback:
                continue
        except ValueError:
            pass
        yield "unreviewed external host"


def check(staged, terms):
    scanned = blocked = binary = 0
    for name, blob in candidates(staged):
        path = ROOT / name
        if any(part in SKIP for part in Path(name).parts):
            if staged:
                print("BLOCK generated or private directory in index")
                return 1
            continue
        scanned += 1
        if sensitive_file(path) or any(findings(name, terms, False)):
            print(f"BLOCK file #{scanned} (name hidden): sensitive filename or path")
            blocked += 1
            continue
        if blob:
            raw = git("cat-file", "blob", blob)
        else:
            if path.is_symlink() or ROOT not in path.resolve().parents or not path.is_file():
                raise ValueError("not a local regular file")
            raw = path.read_bytes()
        if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
            content = raw.decode("utf-16")
        elif b"\0" in raw:
            binary += 1
            continue
        else:
            content = raw.decode("utf-8-sig", errors="replace")
        config = (path.suffix.lower() in {".yml", ".yaml", ".properties", ".toml", ".ini", ".conf", ".sh"}
                  or path.name.startswith((".env", "Dockerfile")))
        reported = set()
        for number, line in enumerate(content.splitlines(), 1):
            for reason in findings(line, terms, config):
                if reason not in reported:
                    print(f"BLOCK {ascii(name)}:{number}: {reason}")
                    reported.add(reason)
        blocked += bool(reported)
    print(f"Files: {scanned}, blocked: {blocked}, binaries requiring manual review: {binary}")
    return int(bool(blocked))


def main():
    global ROOT
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--staged", action="store_true", help="检查整个 Git 暂存区，默认检查工作区")
    parser.add_argument("--denylist", type=Path, help="仓库外的 UTF-8 私有词表，每行一个短语")
    parser.add_argument("--root", type=Path, default=ROOT, help="待检查的仓库根目录，默认检查本仓")
    args = parser.parse_args()
    ROOT=args.root.resolve()
    if not ROOT.is_dir(): parser.error("repository not found")
    try:
        terms = []
        if args.denylist:
            source = args.denylist.resolve(strict=True)
            if ROOT in source.parents or not source.is_file():
                print("ERROR: keep the private list outside the repository.", file=sys.stderr)
                return 2
            terms = [s.strip().casefold() for s in source.read_text("utf-8-sig").splitlines()
                     if s.strip() and not s.lstrip().startswith("#")]
        return check(args.staged, terms)
    except (OSError, ValueError, subprocess.CalledProcessError):
        print("ERROR: scan incomplete. Check file access, list encoding, Git index and file types.", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
