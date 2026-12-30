# Codex Pi Pipeliner

Run [Pipeliner](https://github.com/matrixlord/pi-pipeliner) workflows from Codex desktop. Type `pipe` and watch each step and its elapsed time beside your chat.

## Install

Install [pi](https://pi.dev) and [Pipeliner](https://github.com/matrixlord/pi-pipeliner#install). Enable the built-in browser in Codex desktop. Linux also needs `xdg-open`.

```bash
codex plugin marketplace add https://github.com/matrixlord/codex-pi-pipeliner.git
codex plugin add pi-pipeliner@codex-pi-pipeliner
```

In Codex CLI, open `/hooks` and trust the plugin’s `UserPromptSubmit` hook. Until you do, Codex can send your command to the model.

Or in Codex desktop, open **Settings → Hooks** and approve the plugin’s `UserPromptSubmit` hook.

If the plugin is already installed, this is the only step left. [Hook approval is mandatory.](https://learn.chatgpt.com/docs/hooks)

## Use

Open a local Codex chat in a project you trust in pi. Type `pipe` without a slash.

```text
pipe [--debug] <pipeline-name> [your text]
```

`pipe feature Add a dark mode switch` runs `.pi/pipelines/feature.json` from [Pipeliner’s quick start](https://github.com/matrixlord/pi-pipeliner#quick-start).

Keep chatting while the pipeline runs. Answer questions and read the final report in the panel. Press **Stop** to cancel. Closing the panel leaves the pipeline running.

## How it works

The hook stops the turn before Codex calls the model. When the panel opens, the plugin starts pi locally in [RPC mode](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md) and sends it `/pipe` with your arguments. Steps use your pi settings, extensions and models. The report stays out of the chat.

Keep the panel URL private. It grants control of that run.

## Development

```bash
npm ci
npm test
```

The panel uses the undocumented `browserUrl` parameter.
