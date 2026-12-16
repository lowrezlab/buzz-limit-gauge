"""Read subscription quota through Claude Code's experimental SDK control stream."""

from datetime import datetime
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time


def control_line(request_id, subtype, **options):
    return json.dumps({
        "type": "control_request",
        "request_id": request_id,
        "request": {"subtype": subtype, **options},
    }) + "\n"


def reset_timestamp(value):
    if isinstance(value, str):
        try:
            date = datetime.fromisoformat(value.replace("Z", "+00:00"))
            if date.tzinfo is not None:
                return int(date.timestamp())
        except (ValueError, OverflowError, OSError):
            pass
    return None


def quota_windows(usage):
    limits = usage.get("rate_limits")
    if not usage.get("rate_limits_available") or not isinstance(limits, dict):
        return []
    # A response without the current limits list can be a cached answer after a refusal.
    entries = limits.get("limits")
    if not isinstance(entries, list):
        return []

    windows = {}

    def add(key, minutes, entry, field, label=None):
        if not isinstance(entry, dict):
            return
        used = entry.get(f"{field}_precise", entry.get(field))
        if type(used) not in (int, float) or not 0 <= used <= 100:
            return
        window = {
            "id": key,
            "remaining": 100 - used,
            "minutes": minutes,
            "resetsAt": reset_timestamp(entry.get("resets_at")),
        }
        if label:
            window["label"] = label
        windows[key] = window

    add("five_hour", 300, limits.get("five_hour"), "utilization")
    add("seven_day", 10080, limits.get("seven_day"), "utilization")

    def add_model(name, entry, field):
        if isinstance(name, str) and name.strip():
            name = name.strip()
            add(f"model:{name.casefold()}", 10080, entry, field, f"{name} weekly limit")

    models = limits.get("model_scoped")
    if isinstance(models, list):
        for model in models:
            if isinstance(model, dict):
                add_model(model.get("display_name"), model, "utilization")
    if not isinstance(models, list):
        for entry in entries:
            if not isinstance(entry, dict) or entry.get("kind") != "weekly_scoped":
                continue
            scope = entry.get("scope")
            model = scope.get("model") if isinstance(scope, dict) else None
            if isinstance(model, dict):
                add_model(model.get("display_name"), entry, "percent")
    return list(windows.values())


def read_quota(executable):
    env = {key: os.environ[key] for key in ("HOME", "USER", "LOGNAME", "PATH", "TMPDIR", "LANG")
           if key in os.environ}
    env["CLAUDE_CODE_ENTRYPOINT"] = "sdk-cli"
    with tempfile.TemporaryDirectory(prefix="buzz-claude-usage-") as cwd:
        # Send control messages only. Claude Code manages the existing login.
        result = subprocess.run(
            [executable, "--print", "--input-format", "stream-json", "--output-format",
             "stream-json", "--verbose", "--no-session-persistence", "--setting-sources",
             "", "--settings", '{"remoteControlAtStartup":false}', "--strict-mcp-config",
             "--tools", ""],
            cwd=cwd,
            env=env,
            input=control_line("init", "initialize") + control_line("quota", "get_usage", skip_behaviors=True),
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            encoding="utf-8",
            timeout=4.5,
            check=True,
        )
    for line in result.stdout.splitlines():
        message = json.loads(line)
        if not isinstance(message, dict) or message.get("type") != "control_response":
            continue
        response = message.get("response")
        if not isinstance(response, dict) or response.get("request_id") != "quota":
            continue
        usage = response.get("response")
        if response.get("subtype") == "success" and isinstance(usage, dict):
            return quota_windows(usage)
    return []


def main():
    local = Path.home() / ".local/bin/claude"
    executable = str(local) if os.access(local, os.X_OK) else shutil.which("claude")
    if not executable:
        print('{"status":"cli-missing"}')
        return
    try:
        windows = read_quota(executable)
    except (OSError, ValueError, subprocess.SubprocessError):
        windows = []
    if windows:
        print(json.dumps({"status": "ok", "checkedAt": int(time.time()), "windows": windows}))
    else:
        print('{"status":"unavailable"}')


if __name__ == "__main__":
    main()
