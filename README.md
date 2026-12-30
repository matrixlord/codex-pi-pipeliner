# Codex Pi Pipeliner

A Codex desktop plugin that runs [Pipeliner](https://github.com/matrixlord/pi-pipeliner) pipelines. Pipeliner is the [pi](https://pi.dev) extension that runs multi-step LLM workflows. Type `pipe` in Codex and watch the running steps and their elapsed time beside your chat.

To write pipelines, see the [Pipeliner documentation](https://github.com/matrixlord/pi-pipeliner#readme).

## Install

Install [pi](https://pi.dev) and [Pipeliner](https://github.com/matrixlord/pi-pipeliner) first. Make sure Codex can find `node` (22.19+ on Node 22, or Node 24+) and `pi` on PATH. Enable the built-in browser in Codex desktop. On Linux, install `xdg-open`.

```bash
codex plugin marketplace add https://github.com/matrixlord/codex-pi-pipeliner.git
codex plugin add pi-pipeliner@codex-pi-pipeliner
```

Open `/hooks` in Codex CLI. Review and trust the plugin’s `UserPromptSubmit` hook. Repeat after updates if Codex requests review. Until trusted, Codex skips the hook and can send your command to the model.

## Use

```text
pipe [--debug] <pipeline-name> [your text]
```

Start a local desktop chat in the project folder that holds your `.pi/pipelines/`. Trust the project in pi. Type `pipe` without a slash, for example `pipe devback Fix login`.

The pipeline runs in the background, so you can keep talking to Codex. Answer questions in the panel. Press **Stop** to cancel that run. Closing the panel leaves the pipeline running.

When the pipeline ends, the panel shows Pipeliner’s report. The plugin keeps the report out of the conversation. Pipeline steps can use tokens through pi.

## How it works

The trusted hook stops the turn before Codex calls the model and opens a panel in the chat’s built-in browser. The panel uses the desktop app’s `browserUrl` deep-link parameter, which is undocumented. Keep the localhost URL private. It grants control of that run.

When the panel connects, the plugin starts your own `pi` in [RPC mode](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md) with your settings, extensions and models. It checks for Pipeliner’s `/pipe` command before sending it your arguments.

The panel shows pi’s progress, warnings, errors and report. It also reports if pi fails to start, the extension is missing or pi exits early. The local server expires after about an hour of inactivity following completion.

## Development

```bash
npm ci
npm test
```

The version lives in [plugin.json](plugins/pi-pipeliner/plugin.json). Git tags use the same version with a `v` prefix.

Tested the panel on macOS with pi 1.12.0 and installation with Codex CLI 0.180.0-alpha.5.1. Automated tests passed on macOS and Linux. The desktop panel remains untested on Windows and Linux.
