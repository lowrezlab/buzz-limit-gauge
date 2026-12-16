"""Read Gemini quota from the signed-in Antigravity CLI."""

from datetime import datetime
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import time


WINDOWS = {"gemini-5h": 300, "gemini-weekly": 10080}


def reset_timestamp(value):
    if not isinstance(value, str):
        return None
    try:
        date = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if date.tzinfo is not None:
            return int(date.timestamp())
    except (ValueError, OverflowError, OSError):
        pass
    return None


def quota_windows(result):
    command = result.get("command") if isinstance(result, dict) else None
    if not isinstance(command, dict) or command.get("name") != "usage":
        return []
    data = command.get("data")
    groups = data.get("groups") if isinstance(data, dict) else None
    if not isinstance(groups, list):
        return []
    windows = {}
    for group in groups:
        buckets = group.get("buckets") if isinstance(group, dict) else None
        if not isinstance(buckets, list):
            continue
        for bucket in buckets:
            if not isinstance(bucket, dict):
                continue
            key = bucket.get("id")
            remaining = bucket.get("remaining_fraction")
            if not isinstance(key, str) or key not in WINDOWS:
                continue
            if type(remaining) not in (int, float) or not 0 <= remaining <= 1 or not math.isfinite(remaining):
                continue
            windows[key] = {
                "id": key,
                "remaining": remaining * 100,
                "minutes": WINDOWS[key],
                "resetsAt": reset_timestamp(bucket.get("reset_time")),
            }
    return [windows[key] for key in WINDOWS if key in windows]


def main():
    local = Path.home() / ".local/bin/agy"
    executable = str(local) if os.access(local, os.X_OK) else shutil.which("agy")
    if not executable:
        print('{"status":"cli-missing"}')
        return
    try:
        result = subprocess.run(
            [executable, "usage", "--json"],
            cwd="/",
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=4.5,
            check=True,
        )
        windows = quota_windows(json.loads(result.stdout))
    except (OSError, ValueError, subprocess.SubprocessError):
        windows = []
    if windows:
        print(json.dumps({"status": "ok", "checkedAt": int(time.time()), "windows": windows}))
    else:
        print('{"status":"unavailable"}')


if __name__ == "__main__":
    main()
