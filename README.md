# Codex Pi Pipeliner

Run [Pipeliner](https://github.com/matrixlord/pi-pipeliner) workflows from Codex desktop. Type `pipe` and watch each step and its elapsed time beside your chat.

## Install

Install [pi](https://pi.dev) and [Pipeliner](https://github.com/matrixlord/pi-pipeliner#install). Enable the built-in browser in Codex desktop. Linux also needs `xdg-open`.

```bash
codex plugin marketplace add https://github.com/matrixlord/codex-pi-pipeliner.git
codex plugin add pi-pipeliner@codex-pi-pipeliner
```

Before using `pipe`, approve the hook in **either** Codex CLI **or** Codex desktop. Until then, Codex may send your `pipe` command to the model as a regular prompt.

### Codex CLI

1. Run `codex` in a terminal.
2. At the Codex prompt, type `/hooks` and press **Enter**.
3. Select **UserPromptSubmit** and press **Enter**.
4. Highlight the hook whose **Source** shows `pi-pipeliner@codex-pi-pipeliner`. Review the command and press `t` to trust it.

### Or use Codex desktop

1. Open **Settings → Hooks**.
2. Under **From Plugins**, select **pi-pipeliner**.
3. Under **UserPromptSubmit**, find **Hook 1**. If **Trust** appears, review the hook and click **Trust**.
4. Make sure the **Hook 1** switch is on (blue). If it’s already blue, you’re done.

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
