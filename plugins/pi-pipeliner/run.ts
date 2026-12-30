import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { piCommand, taskkill } from './platform.ts'
import { protocol } from './protocol.ts'

import type { PiRequest, Reply } from './records.ts'

function sameProject(project: string) {
  try {
    return realpathSync.native('.') === project
  } catch {
    return false
  }
}

export function createRun(args: string) {
  let attempt = createAttempt(args, false)

  function decide(approve: boolean) {
    const { state } = attempt
    if (state.status !== 'Awaiting approval' || !state.project) return false
    if (approve && sameProject(state.project)) {
      attempt = createAttempt(args, true)
      attempt.start()
    } else {
      if (approve) state.messages.push('The project folder changed. Run the command again in the correct folder.')
      state.status = approve ? 'Failed' : 'Stopped'
      state.ended = Date.now()
      delete state.project
    }
    return true
  }

  return {
    get state() { return attempt.state },
    start: () => attempt.start(),
    stop: () => attempt.stop(),
    answer: (reply: Reply) => attempt.answer(reply),
    decide
  }
}

function createAttempt(args: string, approve: boolean) {
  const rpc = protocol(args, send, close, approve)
  const { state } = rpc
  let child: ChildProcessWithoutNullStreams
  let stopped = false
  let disconnected: NodeJS.Timeout | undefined
  let shutdown: NodeJS.Timeout | undefined
  let force: NodeJS.Timeout | undefined

  function send(record: PiRequest) {
    child.stdin.write(JSON.stringify(record) + '\n')
  }

  function signalGroup(signal: NodeJS.Signals | 0) {
    if (!child.pid) return false
    try {
      process.kill(-child.pid, signal)
      return true
    } catch (e) {
      if (!(e instanceof Error && 'code' in e && e.code === 'ESRCH')) {
        rpc.error(e instanceof Error ? e.message : String(e))
      }
      return false
    }
  }

  function terminate() {
    if (state.status === 'Stopping' || state.ended) return
    state.status = 'Stopping'
    state.dialog = null
    if (process.platform === 'win32') {
      if (child.pid && child.exitCode === null && !child.signalCode) {
        try {
          execFileSync(...taskkill(child.pid))
        } catch (error) {
          rpc.error(error instanceof Error ? error.message : String(error))
          child.kill()
        }
      }
      child.stdout.destroy()
      child.stderr.destroy()
      return
    }
    signalGroup('SIGTERM')
    force = setTimeout(() => {
      force = undefined
      signalGroup('SIGKILL')
      child.stdout.destroy()
      child.stderr.destroy()
      if (child.exitCode !== null || child.signalCode) rpc.finish(stopped)
    }, 3000)
  }

  function close() {
    state.status = 'Finishing'
    child.stdin.end()
    state.dialog = null
    shutdown = setTimeout(terminate, 5000)
  }

  function stop() {
    if (state.ended || shutdown || state.status === 'Stopping') return false
    stopped = true
    if (child?.pid) terminate()
    else rpc.finish(true)
    return true
  }

  function lostConnection() {
    if (state.status !== 'Running' || disconnected) return
    disconnected = setTimeout(() => {
      if (state.status !== 'Running') return
      rpc.error('pi closed the RPC connection before the pipeline finished.')
      terminate()
    }, 250)
  }

  function receive(line: string) {
    if (state.status !== 'Running') return
    try {
      rpc.receive(JSON.parse(line))
    } catch (e) {
      rpc.error('Invalid pi RPC output. ' + (e instanceof Error ? e.message : String(e)))
      terminate()
    }
  }

  function start() {
    if (child || state.ended) return
    state.started = Date.now()
    state.status = 'Running'
    child = spawn(...piCommand(process.platform, approve))
    child.once('error', e => rpc.error('Could not start pi. ' + e.message))
    child.stdin.on('error', lostConnection)
    child.stdout.on('error', lostConnection)
    child.stderr.on('error', error => rpc.keep(error.message))
    child.stderr.setEncoding('utf8').on('data', text => {
      if (!stopped) rpc.keep(text)
    })
    let pending = ''
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      let start = 0
      for (let end = text.indexOf('\n'); end !== -1; end = text.indexOf('\n', start)) {
        receive(pending + text.slice(start, end))
        pending = ''
        start = end + 1
      }
      pending += text.slice(start)
    })
    child.stdout.once('end', () => {
      if (pending) receive(pending)
      lostConnection()
    })
    child.once('close', (code, signal) => {
      clearTimeout(disconnected)
      clearTimeout(shutdown)
      if (state.ended || (force && signalGroup(0))) return
      clearTimeout(force)
      if (child.pid && state.status !== 'Stopping' && (!shutdown || code !== 0)) {
        rpc.error('pi stopped (' + (signal ?? 'exit code ' + code) + ')')
      }
      rpc.finish(stopped)
    })
    child.once('spawn', () => send({ id: 'commands', type: 'get_commands' }))
  }

  function answer(reply: Reply) {
    return state.status === 'Running' && !shutdown && rpc.answer(reply)
  }

  return { state, start, stop, answer }
}
