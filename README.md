# Codex Pi Pipeliner

A Codex desktop plugin that runs [Pipeliner](https://github.com/matrixlord/pi-pipeliner) pipelines. Pipeliner is the [pi](https://pi.dev) extension that runs multi-step LLM workflows. Type `pipe <pipeline-name>` in Codex and watch the running steps and their elapsed time beside your chat.

To write pipelines, see the [Pipeliner documentation](https://github.com/matrixlord/pi-pipeliner#readme).

## Install

Install [pi](https://pi.dev) and [Pipeliner](https://github.com/matrixlord/pi-pipeliner#install). Enable the built-in browser in Codex desktop. Linux also needs `xdg-open`.

In Codex desktop, open **Plugins → Add → Add a marketplace**. Enter `matrixlord/codex-pi-pipeliner` in **Source**, click **Add marketplace**, then install **pi-pipeliner**.

Or, if you have Codex CLI, run these commands in a terminal.

```bash
codex plugin marketplace add https://github.com/matrixlord/codex-pi-pipeliner.git
codex plugin add pi-pipeliner@codex-pi-pipeliner
```

Before using `pipe`, approve the hook in **either** Codex CLI **or** Codex desktop. Until then, Codex may send your `pipe` command to the model as a regular prompt. Review the hook again if Codex asks after an update.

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

Open a local Codex desktop chat in your project folder. Type `pipe` followed by the pipeline name, without a slash.

```text
pipe [--debug] <pipeline-name> [your text]
```

`pipe feature Add a dark mode switch` runs `.pi/pipelines/feature.json` from [Pipeliner’s quick start](https://github.com/matrixlord/pi-pipeliner#quick-start).

If Pipeliner reports that the project is untrusted, open pi in that folder, run `/trust` and restart pi.

The pipeline runs in the background, so you can keep talking to Codex. Answer questions and read the final report in the panel. Press **Stop** to cancel. Closing the panel leaves the pipeline running.

## How it works

The trusted hook stops the Codex turn before the model runs and opens the panel beside your chat. Launching the pipeline uses no Codex model tokens. The report stays out of the chat.

When the panel connects, the plugin starts your own `pi` in [RPC mode](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md) with your settings, extensions and models. It checks for Pipeliner’s `/pipe` command before sending your arguments. Pipeline steps can use tokens through pi.

The panel shows warnings and errors from pi, including errors about missing step types. The plugin reports if pi fails to start, Pipeliner is missing or pi stops before the pipeline ends.

Keep the panel URL private. It grants control of that run. Once the run ends, the local server shuts down after about an hour of inactivity.

## Development

```bash
npm ci
npm test
```
