import test, { type TestContext } from 'node:test'
import { Script } from 'node:vm'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { fork, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

import { panelCommand, piCommand, taskkill } from '../plugins/pi-pipeliner/platform.ts'
import type { PanelReady, PanelState } from '../plugins/pi-pipeliner/records.ts'

const plugin = new URL('../plugins/pi-pipeliner/', import.meta.url)
const windows = process.platform === 'win32'
const hook: { command: string; commandWindows: string } = JSON.parse(readFileSync(new URL('hooks/hooks.json', plugin), 'utf8')).hooks.UserPromptSubmit[0].hooks[0]

function submit(prompt: string, fields = {}, env = process.env) {
  const result = spawnSync(windows ? hook.commandWindows : hook.command, {
    shell: true, env: { ...env, PLUGIN_ROOT: fileURLToPath(plugin) },
    input: JSON.stringify({ prompt, ...fields }), encoding: 'utf8'
  })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}

test('intercepts only pipe commands in the main chat', () => {
  for (const text of ['pipeline test', 'explain pipe', 'Pipe name', 'pipe-test']) {
    assert.equal(submit(text), '')
  }
  assert.equal(submit('pipe a', { agent_id: 'sub' }), '')
  const usage = JSON.parse(submit('pipe'))
  assert.equal(usage.continue, false)
  assert.match(usage.systemMessage, /Usage: pipe .*<pipeline>/)
  assert.equal(JSON.parse(submit('pipe test')).continue, false)
})

test('a failed desktop launch keeps the private panel URL out of errors', { skip: process.platform !== 'linux' }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-open-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'xdg-open'), '#!/bin/sh\nexit 1\n', { mode: 0o700 })
  const output = JSON.parse(submit('pipe example', {
    cwd: dir, session_id: '00000000-0000-0000-0000-000000000001'
  }, { ...process.env, PATH: dir + ':' + process.env.PATH }))
  assert.equal(output.continue, false)
  assert.match(output.systemMessage, /xdg-open/)
  assert.doesNotMatch(output.systemMessage, /browserUrl|[a-f0-9]{64}/)
})

async function panel(t: TestContext, mode: string, args = 'example', cwd = process.cwd()) {
  const dir = mkdtempSync(join(tmpdir(), 'pi-panel-'))
  const pidFile = join(dir, 'child')
  const fake = fileURLToPath(new URL('pi.ts', import.meta.url))
  if (windows && mode !== 'no-pi') {
    writeFileSync(join(dir, 'pi.cmd'), '@echo off\r\n"%NODE%" "%FAKE%" %*\r\n')
  } else if (mode !== 'no-pi') {
    writeFileSync(join(dir, 'pi'), '#!/bin/sh\nexec "$NODE" "$FAKE" "$@"\n', { mode: 0o700 })
  }
  const worker = fork(new URL('worker.ts', plugin), [], {
    cwd,
    env: {
      SystemRoot: process.env.SystemRoot, PATHEXT: '.EXE;.CMD', PATH: dir,
      NODE: process.execPath, FAKE: fake, TEST_MODE: mode, TEST_PID: pidFile
    }
  })
  t.after(() => {
    worker.kill()
    rmSync(dir, { recursive: true, force: true })
  })
  const ready = once(worker, 'message', { signal: AbortSignal.timeout(3000) })
  worker.send(args)
  const message: PanelReady = (await ready)[0]
  if ('error' in message) assert.fail(message.error)
  worker.disconnect()
  const url = new URL(message.url)
  const headers = { Authorization: 'Bearer ' + url.hash.slice(1) }
  const call = (path: string, body?: object) => fetch(url.origin + '/' + path, {
    headers, method: path === 'state' ? 'GET' : 'POST', body: JSON.stringify(body)
  })
  async function wait(predicate: (state: PanelState) => unknown) {
    for (let n = 0; n < 500; n++) {
      const state: PanelState = await (await call('state')).json()
      if (predicate(state)) return state
      await delay(20)
    }
    assert.fail('Timed out waiting for ' + mode)
  }
  return { url, headers, call, wait, pidFile, worker }
}

test('serves the TypeScript panel as browser JavaScript', async t => {
  const { url } = await panel(t, 'empty')
  const page = await (await fetch(url)).text()
  assert.match(page, /src="\/panel\.js"/)
  const script = await fetch(url.origin + '/panel.js')
  assert.match(script.headers.get('content-type') ?? '', /^text\/javascript/)
  const source = await script.text()
  assert.match(source, /connect\(\)/)
  assert.doesNotThrow(() => new Script(source))
})

test('a late Stop does not leave a request error over a completed report', async t => {
  const { url, call, wait } = await panel(t, 'empty')
  await call('start')
  await wait(s => s.ended)
  const source = await (await fetch(url.origin + '/panel.js')).text()
  const nodes = new Map<string, { dataset: object; textContent?: string; onclick?: () => Promise<void> }>()
  const document = {
    getElementById(id: string) {
      if (!nodes.has(id)) nodes.set(id, { dataset: {} })
      return nodes.get(id)
    }
  }
  await new Script(source).runInNewContext({
    document, location: url, fetch: (path: string, init: RequestInit) => fetch(url.origin + path, init)
  })
  const stop = nodes.get('stop')?.onclick
  assert.ok(stop)
  await stop()
  assert.equal(nodes.get('status')?.textContent, 'Completed')
  assert.equal(nodes.get('issue')?.textContent, '')
})

test('requires a run-specific token and rejects other origins', async t => {
  const { url, headers, call } = await panel(t, 'empty')
  assert.equal(url.hostname, '127.0.0.1')
  assert.equal((await fetch(url)).status, 200)
  assert.equal((await fetch(url.origin + '/state')).status, 403)
  assert.equal((await fetch(url.origin + '/start', {
    method: 'POST', headers: { ...headers, Origin: 'https://example.org' }
  })).status, 403)
  assert.equal((await (await call('state')).json()).status, 'Waiting')
})

test('preserves long reports and arguments, coalesces info and never restarts on reload', async t => {
  const args = '--debug demo "$x" \n' + 'Δ'.repeat(50000)
  const { call, wait } = await panel(t, 'ok', args)
  await call('start')
  const result = await wait(s => s.ended)
  assert.equal(result.name, 'demo')
  assert.equal(result.status, 'Completed')
  assert.deepEqual(result.messages, ['Warning: Keep', '/pipe ' + args])
  assert.deepEqual(await (await call('start')).json(), result)
})

test('trust retries only the rejected run once, preserving its arguments and project', async t => {
  const args = '--debug react "text"\nmore'
  const { call, wait, url, headers } = await panel(t, 'trust', args)
  assert.equal((await call('trust')).status, 409)
  await call('start')
  const pending = await wait(s => s.status === 'Awaiting approval')
  assert.equal(pending.project, process.cwd())
  assert.equal(pending.ended, null)
  assert.deepEqual(await (await call('start')).json(), pending)
  assert.equal((await fetch(url.origin + '/trust', { method: 'POST' })).status, 403)
  assert.equal((await fetch(url.origin + '/trust', {
    method: 'POST', headers: { ...headers, Origin: 'https://example.org' }
  })).status, 403)
  assert.equal((await call('answer', { id: 'trust', confirmed: true })).status, 409)
  const replies = await Promise.all([call('trust'), call('trust')])
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 409])
  assert.equal((await call('cancel')).status, 409)
  const result = await wait(s => s.ended)
  assert.equal(result.status, 'Completed')
  assert.equal(result.project, undefined)
  assert.deepEqual(result.messages, ['Warning: Keep', '/pipe ' + args])
  assert.equal((await call('trust')).status, 409)
})

test('Cancel leaves the project unapproved even after reload', async t => {
  const { call, wait } = await panel(t, 'trust')
  await call('start')
  await wait(s => s.status === 'Awaiting approval')
  assert.equal((await call('cancel')).status, 200)
  const result = await wait(s => s.ended)
  assert.equal(result.status, 'Stopped')
  assert.equal(result.project, undefined)
  assert.equal((await call('trust')).status, 409)
  assert.deepEqual(await (await call('start')).json(), result)
})

test('approval cannot follow a renamed project', { skip: windows }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'pi project-'))
  t.after(() => {
    rmSync(dir, { recursive: true, force: true })
    rmSync(dir + '-moved', { recursive: true, force: true })
  })
  const { call, wait } = await panel(t, 'trust', 'example', dir)
  await call('start')
  await wait(s => s.status === 'Awaiting approval')
  renameSync(dir, dir + '-moved')
  await call('trust')
  const result = await wait(s => s.ended)
  assert.equal(result.status, 'Failed')
  assert.match(result.messages.join(' '), /folder changed/)
})

test('a second trust rejection fails without another prompt', async t => {
  const { call, wait } = await panel(t, 'denied')
  await call('start')
  await wait(s => s.status === 'Awaiting approval')
  await call('trust')
  const result = await wait(s => s.ended)
  assert.equal(result.status, 'Failed')
  assert.match(result.messages.join(' '), /trusted projects/)
  assert.equal((await call('trust')).status, 409)
})

test('keeps Unicode line and paragraph separators inside a single pi report', async t => {
  const { call, wait } = await panel(t, 'unicode')
  await call('start')
  const result = await wait(s => s.ended)
  assert.equal(result.status, 'Completed')
  assert.deepEqual(result.messages, ['alpha\u2028beta\u2029gamma'])
})

test('reports a lost RPC connection even if pi stays alive', async t => {
  const { call, wait } = await panel(t, 'disconnect')
  await call('start')
  const result = await wait(s => s.ended)
  assert.equal(result.status, 'Failed')
  assert.match(result.messages.join(' '), /closed.*RPC/i)
})

test('handles all dialogs, rejects stale or invalid replies', async t => {
  const { call, wait } = await panel(t, 'dialogs')
  await call('start')
  await wait(s => s.dialog)
  assert.equal((await call('answer', { id: 'select', value: 'C' })).status, 409)
  const replies = [
    { id: 'select', value: 'B' }, { id: 'confirm', confirmed: false },
    { id: 'input', cancelled: true }, { id: 'editor', value: 'x\ny' }
  ]
  for (const reply of replies) {
    await wait(s => s.dialog?.id === reply.id)
    assert.equal((await call('answer', reply)).status, 200)
    assert.equal((await call('answer', reply)).status, 409)
  }
  const result = await wait(s => s.ended)
  assert.deepEqual(JSON.parse(result.messages[0] ?? ''), replies.map(r => ({ ...r, type: 'extension_ui_response' })))
})

for (const [mode, pattern] of [
  ['no-pi', windows ? /pi stopped/ : /Could not start pi/], ['missing', /no \/pipe/], ['early', /exit code 7/],
  ['wrong-project', /trusted projects/], ['bad', /Invalid pi RPC/], ['failure', /Parse failed/], ['rpc-error', /rejected/]
] as const) {
  test('reports ' + mode, async t => {
    const { call, wait } = await panel(t, mode)
    await call('start')
    const result = await wait(s => s.ended)
    assert.equal(result.status, 'Failed')
    assert.match(result.messages.join(' '), pattern)
  })
}

test('Stop works before pi responds', async t => {
  const { call, wait } = await panel(t, 'empty')
  await call('start')
  await call('stop')
  assert.equal((await wait(s => s.ended)).status, 'Stopped')
})

test('Stop ends only its own run and subprocesses', async t => {
  const a = await panel(t, 'hold')
  const b = await panel(t, 'hold')
  try {
    await Promise.all([a.call('start'), b.call('start')])
    for (const run of [a, b]) await run.wait(s => s.info === 'Working')
    const child = Number(readFileSync(a.pidFile, 'utf8'))
    await a.call('stop')
    const result = await a.wait(s => s.ended)
    assert.equal(result.status, 'Stopped')
    assert.deepEqual(result.widgets, {})
    assert.throws(() => process.kill(child, 0), { code: 'ESRCH' })
    const other = await (await b.call('state')).json()
    assert.equal(other.status, 'Running')
    assert.deepEqual(other.widgets.run, ['Running'])
  } finally {
    await Promise.all([a, b].map(async run => {
      await run.call('stop')
      await run.wait(s => s.ended)
    }))
  }
})

test('terminating the worker cleans up the pi process tree', { skip: windows }, async t => {
  const { call, wait, pidFile, worker } = await panel(t, 'hold')
  await call('start')
  await wait(s => s.info === 'Working')
  const child = Number(readFileSync(pidFile, 'utf8'))
  const exited = once(worker, 'exit', { signal: AbortSignal.timeout(6000) })
  worker.kill()
  await exited
  assert.throws(() => process.kill(child, 0), { code: 'ESRCH' })
})

test('expires a question without consuming the next answer', async t => {
  const { call, wait } = await panel(t, 'timeout')
  await call('start')
  await wait(s => s.dialog?.id === 'next')
  assert.equal((await call('answer', { id: 'expired', value: 'late' })).status, 409)
  await call('answer', { id: 'next', confirmed: true })
  assert.equal((await wait(s => s.ended)).status, 'Completed')
})

test('keeps the report if pi hangs after acknowledging the command', async t => {
  const { call, wait } = await panel(t, 'hang')
  await call('start')
  const reported = await wait(s => s.status !== 'Running')
  assert.equal(reported.status, 'Finishing')
  const result = await wait(s => s.ended)
  assert.equal(result.status, 'Completed')
  assert.deepEqual(result.messages, ['Report'])
})

test('opens the same thread link on each desktop', () => {
  const link = 'codex://threads/123?browserUrl=http%3A%2F%2F127.0.0.1%3A1234%2F%23test'
  assert.deepEqual(panelCommand(link, 'darwin'), ['/usr/bin/open', [link]])
  assert.deepEqual(panelCommand(link, 'linux'), ['xdg-open', [link]])
  const [file, args, options] = panelCommand(link, 'win32')
  assert.match(file, /powershell\.exe$/i)
  assert.match(args.at(-1) ?? '', /Start-Process .*\$env:CODEX_PI_LINK/)
  assert.equal(options?.env?.CODEX_PI_LINK, link)
})

test('Windows uses a fixed pi command and targets one process tree', () => {
  const [file, args, options] = piCommand('win32')
  assert.match(file, /cmd\.exe$/i)
  assert.deepEqual(args, ['/d', '/s', '/c', 'pi --mode rpc'])
  assert.deepEqual(piCommand('win32', true)[1], ['/d', '/s', '/c', 'pi --mode rpc --approve'])
  assert.equal(options.env?.NoDefaultCurrentDirectoryInExePath, '1')
  const [kill, params] = taskkill(123)
  assert.match(kill, /taskkill\.exe$/i)
  assert.deepEqual(params, ['/PID', '123', '/T', '/F'])
})
