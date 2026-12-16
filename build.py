"""Generate Buzz's manifest with self-contained, fixed host commands."""

import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent
PROVIDERS = ("codex", "antigravity", "claude")
# Buzz accepts up to 16 arguments of 1024 UTF-8 bytes each.
PYTHON_LOADER = 'import sys; exec(compile("".join(sys.argv[1:]), "<quota helper>", "exec"))'


def command_args(source):
    chunks = []
    chunk = ""
    for line in source.splitlines(keepends=True):
        if len(line.encode("utf-8")) > 1024:
            raise ValueError("A helper line exceeds Buzz's argument size limit")
        if len((chunk + line).encode("utf-8")) > 1024:
            chunks.append(chunk)
            chunk = ""
        chunk += line
    chunks.append(chunk)
    args = ["-I", "-c", PYTHON_LOADER, *chunks]
    if len(args) > 16:
        raise ValueError("A helper exceeds Buzz's command argument count limit")
    return args


def build():
    commands = [
        {
            "id": f"read-{provider}-limits",
            "program": "python3",
            "args": command_args(
                (ROOT / "helpers" / f"{provider}_limits.py").read_text(encoding="utf-8")
            ),
        }
        for provider in PROVIDERS
    ]
    manifest = {
        "id": "lowrezlab.usage-remaining",
        "name": "Limit Gauge",
        "apiVersion": 1,
        "description": "Show Codex, Antigravity and Claude Code account limits and which providers your Buzz agents use.",
        "host": {"commands": commands},
    }
    (ROOT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    build()
