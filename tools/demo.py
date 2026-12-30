# SPDX-FileCopyrightText: 2026 object not found
# SPDX-License-Identifier: MIT

"""启动本机内存演示。默认构建前后端，按 Ctrl+C 停止，重启还原样例。"""
import argparse
from contextlib import closing
import http.client
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import time
import zipfile


CREDIT = "ONF Energy | object not found | objectnotfound6@gmail.com | MIT"
ROOT = Path(__file__).resolve().parents[2]
SERVER = ROOT / "onf-energy-server"
DEFAULT_JAR = SERVER / "target" / "onf-energy-0.1.0-SNAPSHOT.jar"
HOST = "127.0.0.1"


def port_number(value):
    if not value.isascii() or not value.isdecimal() or len(value) > 5 or not 1 <= int(value) <= 65535:
        raise argparse.ArgumentTypeError("请用 --port 或 ONF_PORT 指定 1 到 65535 之间的整数")
    return int(value)


def program(name, requirement):
    path = shutil.which(name)
    if not path:
        raise SystemExit(f"找不到 {name}。请安装 {requirement}，加入 PATH 后重新打开终端。")
    return path


def build():
    frontends = [ROOT / "onf-energy-console", ROOT / "onf-energy-app"]
    for source in [SERVER / "pom.xml", *(folder / "package-lock.json" for folder in frontends)]:
        if not source.is_file():
            raise SystemExit(f"缺少 {source}。请将 server、console 和 app 三仓与 deploy 放在同一父目录，"
                             "或用 --jar 指定预编译组合包。")
    npm = program("npm", "Node.js 24 和 npm")
    mvn = program("mvn", "Maven 3.9 和 JDK 17")
    for folder in frontends:
        print(f"正在构建 {folder.name}…", flush=True)
        subprocess.run([npm, "ci", "--ignore-scripts"], cwd=folder, check=True)
        subprocess.run([npm, "run", "build"], cwd=folder, check=True)
    print("正在运行后端测试并打包控制台和巡站页…", flush=True)
    subprocess.run([mvn, "-B", "-ntp", "clean", "package", "-Pconsole,patrol"], cwd=SERVER, check=True)


def check_jar(jar):
    if not jar.is_file():
        raise SystemExit(f"找不到组合包 {jar}。请核对 --jar 路径，或直接运行 python tools/demo.py 构建。")
    try:
        with zipfile.ZipFile(jar) as archive:
            for page, name in (("index.html", "控制台"), ("mobile/index.html", "巡站页")):
                if "BOOT-INF/classes/static/" + page not in archive.namelist():
                    raise SystemExit(f"这个 JAR 缺少{name}。请选择新版组合包或运行 python tools/demo.py 重新构建。")
    except zipfile.BadZipFile:
        raise SystemExit("组合包格式无效，请核对 JAR 的路径和下载完整性。") from None


def wait_for_demo(process, port):
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise SystemExit("演示服务未启动。请检查上方 Java 日志、Java 17 环境和端口。")
        try:
            with closing(http.client.HTTPConnection(HOST, port, timeout=1)) as client:
                client.request("GET", "/api/me", headers={"X-ONF-Energy": "1"})
                response = client.getresponse()
                if response.status == 200:
                    identity = json.loads(response.read(65536))
                    if isinstance(identity, dict) and identity.get("demo") is True:
                        return
                    raise SystemExit("该端口的 /api/me 未确认演示模式，已停止本次启动。")
        except (OSError, http.client.HTTPException, ValueError):
            pass
        time.sleep(0.3)
    raise SystemExit("60 秒内未能验证本机演示服务，请检查 Java 日志和端口配置。")


def run_duty(node, folder, args, java):
    command = [node, "serve.mjs", str(args.ai_port), str(args.port)]
    with subprocess.Popen(command, cwd=folder) as service:
        try:
            for _ in range(80):
                if service.poll() is not None:
                    raise SystemExit("值班服务启动失败，请检查 Node.js 24 和页面端口。")
                try:
                    with closing(http.client.HTTPConnection(HOST, args.ai_port, timeout=1)) as c:
                        c.request("GET", "/review-health")
                        reply = c.getresponse()
                        if reply.status == 200 and json.loads(reply.read()).get("apiPort") == args.port:
                            break
                except (OSError, ValueError):
                    pass
                time.sleep(0.2)
            else:
                raise SystemExit("无法验证本机值班服务。")
            base = f"http://127.0.0.1:{args.ai_port}/"
            print(f"AI 值班 {base}\n手机巡站 {base}mobile/\n预览器 {base}phone.html\nCtrl+C 停止", flush=True)
            while java.poll() is None and service.poll() is None:
                time.sleep(0.5)
            raise SystemExit("本机演示已停止，请检查前面的进程日志。")
        finally:
            if service.poll() is None:
                service.terminate()


def main():
    parser = argparse.ArgumentParser(description=__doc__, epilog=CREDIT)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--reuse", action="store_true", help="跳过构建，使用同级 onf-energy-server 中的组合包")
    mode.add_argument("--jar", type=Path, metavar="PATH", help="直接运行指定的可信预编译组合包")
    parser.add_argument("--port", type=port_number, default=os.getenv("ONF_PORT", "8710"),
                        help="本机端口，优先于 ONF_PORT。源码默认 8710，审核示例用 --port 8760")
    parser.add_argument("--ai", action="store_true", help="本机规则值班与巡站，需要四仓源码和 Node.js 24")
    parser.add_argument("--ai-port", type=port_number, default=8711, help="AI 页面端口，默认 8711")
    args = parser.parse_args()
    if args.ai:
        if args.jar or args.ai_port == args.port:
            parser.error("--ai 需要四仓源码和两个不同端口，不能与 --jar 同用")
        node = program("node", "Node.js 24")
        duty = Path(__file__).resolve().parents[1] / "duty"
    print(CREDIT, flush=True)
    jar = args.jar.resolve() if args.jar else DEFAULT_JAR
    java = program("java", "Java 17")
    try:
        with socket.socket() as sock:
            sock.bind((HOST, args.port))
    except OSError:
        raise SystemExit(f"本机端口 {args.port} 已被占用或不可用。可改用 --port 指定其他空闲端口。") from None

    if not args.reuse and not args.jar:
        build()
    if args.ai and not all((ROOT / ("onf-energy-" + name) / "dist" / "index.html").is_file()
                           for name in ("console", "app")):
        raise SystemExit("缺少前端构建。请去掉 --reuse 后再试。")
    check_jar(jar)
    command = [java, "-Dfile.encoding=UTF-8", "-jar", str(jar), "--spring.profiles.active=demo",
               f"--server.address={HOST}", f"--server.port={args.port}"]
    with subprocess.Popen(command, cwd=jar.parent) as process:
        try:
            wait_for_demo(process, args.port)
            if args.ai:
                run_duty(node, duty, args, process)
                return
            base = f"http://127.0.0.1:{args.port}/"
            print(f"\n控制台    {base}\n手机巡站  {base}mobile/\n按 Ctrl+C 停止。重启后演示数据还原。", flush=True)
            if process.wait():
                raise SystemExit("服务已退出，请检查上方 Java 日志。")
        finally:
            if process.poll() is None:
                process.terminate()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except subprocess.CalledProcessError as exc:
        raise SystemExit(f"构建失败。请检查上方 {Path(exc.cmd[0]).name} 输出、工具版本和依赖下载。") from None
    except OSError as exc:
        raise SystemExit(f"无法启动演示，请检查文件路径与执行权限。{exc}") from None
