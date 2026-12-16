# Limit Gauge

Limit Gauge adds quota rings to the Buzz Desktop sidebar. By default, each ring shows the lowest remaining percentage across that account’s reported limits. Open a ring for the individual windows, reset times, and Buzz agents grouped by provider. Right-click a ring, or focus it and press Shift+F10, to choose a quota window for that provider.

| Gauge | Account and source |
| --- | --- |
| Codex | The signed-in Codex CLI’s account limits, read through its app server |
| Gemini | The signed-in Antigravity CLI’s Gemini quota, read through `agy usage --json` |
| Claude | The signed-in Claude Code CLI’s five-hour, weekly, and available model-specific limits, read through its experimental usage call |

The Gemini gauge reports Antigravity quota. Google AI Studio API projects and the Gemini web app have separate limits.

## Install

1. On macOS, make sure `python3` (Python 3.9 or newer) is available on your login shell’s PATH. The release candidate was tested with Buzz Desktop 1.0.20-preview.6.
2. Install and sign in to the CLI for each gauge you want to use. Buzz looks for `codex`, `agy`, and `claude` through the local environment, including `~/.local/bin`. Each CLI is optional.
3. In Buzz Desktop, import the plugin’s Git repository and ref, or add this checkout as a local folder. Review and approve the three quota-read commands in Buzz.
4. Open **Limit Gauge** in the sidebar and use **Refresh** to check your accounts. In Settings, choose a 15-, 30-, or 60-minute interval or **Manual only**.

Automatic checks default to 30 minutes while Buzz is visible. Failed checks back off separately for each account. A gauge keeps its last successful reading and timestamp for the current session when a refresh fails. If a CLI is missing or signed out, check it in a terminal and refresh in Buzz. Claude’s experimental usage call may change between CLI versions.

## Permissions and data

Buzz asks for three local command grants. Each grant runs Python in isolated mode with one fixed helper included in the manifest. The helpers launch the corresponding local CLI and return quota percentages and reset timestamps. The CLIs handle authentication and communicate with their providers. The plugin sends no model prompts, reads no credential files directly, and sends no plugin telemetry. Quota results stay in memory and refresh preferences are kept in Buzz’s local storage. Buzz labels plugins with command grants as high access.

## Build

`plugin.js` is the JavaScript source Buzz loads directly. Run `python3 build.py` after changing any helper in `helpers/`. Commit the generated `manifest.json` with the source. The generated manifest carries the command code so Git installs need only Buzz’s standard plugin files and the local Python and CLI dependencies.
