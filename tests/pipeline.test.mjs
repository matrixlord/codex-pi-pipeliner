import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { fork, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const plugin = new URL('../plugins/pi-pipeliner/', import.meta.url)

function submit(prompt, fields = {}) {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('hooks/submit.mjs', plugin))], {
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
  assert.equal(JSON.parse(submit('pipe')).continue, false)
  assert.equal(JSON.parse(submit('pipe test')).continue, false)
})

async function panel(t, mode, args = 'example') {
  const dir = mkdtempSync(join(tmpdir(), 'pi-panel-'))
  const pidFile = join(dir, 'child')
  const fake = fileURLToPath(new URL('pi.mjs', import.meta.url))
  if (mode !== 'no-pi') {
    writeFileSync(join(dir, 'pi'), '#!/bin/sh\nexec "$NODE" "$FAKE" "$@"\n', { mode: 0o700 })
  }
  const worker = fork(new URL('worker.mjs', plugin), [], {
    env: { PATH: dir, NODE: process.execPath, FAKE: fake, TEST_MODE: mode, TEST_PID: pidFile }
  })
  t.after(() => {
    worker.kill()
    rmSync(dir, { recursive: true, force: true })
  })
  const ready = once(worker, 'message', { signal: AbortSignal.timeout(3000) })
  worker.send(args)
  const [message] = await ready
  assert.equal(message.error, undefined)
  worker.disconnect()
  const url = new URL(message.url)
  const headers = { Authorization: 'Bearer ' + url.hash.slice(1) }
  const call = (path, body) => fetch(url.origin + '/' + path, {
    headers, method: path === 'state' ? 'GET' : 'POST', body: JSON.stringify(body)
  })
  async function wait(predicate) {
    for (let n = 0; n < 500; n++) {
      const state = await (await call('state')).json()
      if (predicate(state)) return state
      await delay(20)
    }
    assert.fail('Timed out waiting for ' + mode)
  }
  return { url, headers, call, wait, pidFile }
}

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
  assert.deepEqual(JSON.parse(result.messages[0]), replies.map(r => ({ ...r, type: 'extension_ui_response' })))
})

for (const [mode, pattern] of [
  ['no-pi', /Could not start pi/], ['missing', /no \/pipe/], ['early', /exit code 7/],
  ['bad', /Invalid pi RPC/], ['failure', /Parse failed/], ['rpc-error', /rejected/]
]) {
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
  const result = await wait(s => s.ended)
  assert.equal(result.status, 'Completed')
  assert.deepEqual(result.messages, ['Report'])
})
