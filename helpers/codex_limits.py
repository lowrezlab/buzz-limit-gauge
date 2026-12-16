"""Read quota windows through the signed-in Codex app server."""

import json
import math
import os
from pathlib import Path
import selectors
import shutil
import subprocess
import time


def read_quota(executable):
    deadline = time.monotonic() + 3.5
    with subprocess.Popen(
        [executable, "app-server"],
        cwd="/",
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    ) as server, selectors.DefaultSelector() as reader:
        reader.register(server.stdout, selectors.EVENT_READ)
        pending = b""

        def send(message):
            server.stdin.write(json.dumps(message).encode("utf-8") + b"\n")
            server.stdin.flush()

        def reply(request_id):
            nonlocal pending
            while time.monotonic() < deadline:
                while b"\n" in pending:
                    line, pending = pending.split(b"\n", 1)
                    message = json.loads(line)
                    if isinstance(message, dict) and message.get("id") == request_id:
                        return message.get("result")
                if not reader.select(max(0, deadline - time.monotonic())):
                    return None
                chunk = os.read(server.stdout.fileno(), 65536)
                if not chunk or len(pending) + len(chunk) > 262144:
                    return None
                pending += chunk
            return None

        try:
            send({
                "id": 1,
                "method": "initialize",
                "params": {"clientInfo": {"name": "buzz_usage_remaining", "version": "0.1.0"}},
            })
            if reply(1) is None:
                return None
            send({"method": "initialized"})
            send({"id": 2, "method": "account/rateLimits/read"})
            return reply(2)
        finally:
            if server.poll() is None:
                server.kill()


def quota_windows(result):
    if not isinstance(result, dict):
        return []
    limits = result.get("rateLimits")
    by_id = result.get("rateLimitsByLimitId")
    if isinstance(by_id, dict) and isinstance(by_id.get("codex"), dict):
        limits = by_id["codex"]
    if not isinstance(limits, dict):
        return []

    windows = []
    for key in ("primary", "secondary"):
        window = limits.get(key)
        if not isinstance(window, dict):
            continue
        used = window.get("usedPercent")
        if type(used) not in (float, int) or not math.isfinite(used) or not 0 <= used <= 100:
            continue
        duration = window.get("windowDurationMins")
        reset = window.get("resetsAt")
        windows.append({
            "id": key,
            "remaining": 100 - used,
            "minutes": duration if type(duration) is int and duration > 0 else None,
            "resetsAt": reset if type(reset) is int and 0 < reset < 253402300800 else None,
        })
    return windows


def main():
    local = Path.home() / ".local/bin/codex"
    executable = str(local) if os.access(local, os.X_OK) else shutil.which("codex")
    if not executable:
        print('{"status":"cli-missing"}')
        return
    try:
        windows = quota_windows(read_quota(executable))
    except (OSError, ValueError):
        windows = []
    if windows:
        print(json.dumps({"status": "ok", "checkedAt": int(time.time()), "windows": windows}))
    else:
        print('{"status":"unavailable"}')


if __name__ == "__main__":
    main()
