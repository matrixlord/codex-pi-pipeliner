# Codex Pi Pipeliner

Run [pi pipelines](https://github.com/matrixlord/pi-pipeliner) beside a local Codex chat on macOS.

## Install

Enable the built-in browser in Codex desktop. Put Node.js and [pi](https://pi.dev) on PATH. Install pi-pipeliner in pi and trust the project in pi.

```sh
codex plugin marketplace add https://github.com/matrixlord/codex-pi-pipeliner.git
codex plugin add pi-pipeliner@codex-pi-pipeliner
```

Open `/hooks` in Codex CLI. Review and trust the plugin’s `UserPromptSubmit` hook. Until trusted, Codex skips the hook and can send your command to the model.

## Run

In a new desktop chat in the project containing `.pi/pipelines/`, type:

```text
pipe [--debug] <pipeline-name> [your text]
```

For example, `pipe devback Fix login`. Start with lowercase `pipe` and no slash. The trusted hook stops the Codex turn before the model runs. Pipeline steps use your local pi settings and may consume model tokens.

The first panel connection starts pi in the project directory. Follow steps, answer questions, or press **Stop** while you keep chatting. The report stays in the panel. Codex does not receive it automatically.

Closing the panel leaves the run active. Keep its localhost URL private. Anyone with local access and the URL can view and control that run. Completed runs expire after about an hour of inactivity.

## Test

```sh
node --test tests/pipeline.test.mjs
```
