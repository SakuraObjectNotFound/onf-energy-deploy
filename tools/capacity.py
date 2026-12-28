# SPDX-FileCopyrightText: 2026 object not found
# SPDX-License-Identifier: MIT

"""用 psutil 读取本机进程内存和 CPU 占比，输出 JSON。请指定各服务的实际进程 PID。"""
import argparse
import json
import math
import time


def observe(processes, seconds, interval):
    import psutil
    cpus = psutil.cpu_count()
    jobs = {name: psutil.Process(pid) for name, pid in processes.items()}
    if len(set(processes.values())) != len(jobs):
        raise ValueError("Use distinct server process IDs")
    initial = {name: job.memory_info().rss for name, job in jobs.items()}
    cpu = {name: [] for name in jobs}
    peak = initial.copy()
    for job in jobs.values():
        job.cpu_percent()
    samples = []
    started = time.monotonic()
    while (remaining := started + seconds - time.monotonic()) > 0:
        time.sleep(min(interval, remaining))
        current = {}
        for name, job in jobs.items():
            if not job.is_running():
                raise RuntimeError(f"{name} exited or restarted")
            current[name] = job.memory_info().rss
            peak[name] = max(peak[name], current[name])
            cpu[name].append(job.cpu_percent() / cpus)
        samples.append((sum(current.values()), sum(values[-1] for values in cpu.values())))
    def p95(values):
        return round(sorted(values)[math.ceil(len(values) * .95) - 1], 2)
    return {
        "durationSeconds": round(time.monotonic() - started, 2), "observations": len(samples),
        "concurrentPeakRssBytes": max(sum(initial.values()), max(x[0] for x in samples)),
        "combinedHostCpuP95": p95([x[1] for x in samples]),
        "processes": {name: {"peakRssBytes": peak[name], "rssChangeBytes": current[name] - initial[name],
                             "hostCpuP95": p95(values)} for name, values in cpu.items()}
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("java", "mysql", "tdengine", "adapter"):
        parser.add_argument("--" + name, type=int, required=name != "adapter", help=f"{name} 进程 PID")
    parser.add_argument("--seconds", type=int, default=300, help="采样总秒数，1–86400，默认 300")
    parser.add_argument("--interval", type=float, default=2, help="采样间隔秒数，至少 0.25 且不超过总时长，默认 2")
    args = parser.parse_args()
    if not 1 <= args.seconds <= 86400 or not .25 <= args.interval <= args.seconds:
        parser.error("Choose 1–86400 seconds and an interval from 0.25 seconds to the test duration")
    processes = {k: v for k, v in vars(args).items() if k not in ("seconds", "interval") and v is not None}
    print(json.dumps(observe(processes, args.seconds, args.interval), indent=2))


if __name__ == "__main__":
    main()
