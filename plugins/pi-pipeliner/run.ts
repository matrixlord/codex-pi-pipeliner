import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { piCommand, taskkill } from './platform.ts'
import { protocol } from './protocol.ts'

import type { PiRequest, Reply } from './records.ts'

export function createRun(args: string) {
  const rpc = protocol(args, send, close)
  const { state } = rpc
  let child: ChildProcessWithoutNullStreams
  let stopped = false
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
      signalGroup('SIGKILL')
      child.stdout.destroy()
      child.stderr.destroy()
      if (child.exitCode !== null || child.signalCode) rpc.finish(stopped)
    }, 3000)
  }

  function close() {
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

  function start() {
    if (child || state.ended) return
    state.started = Date.now()
    state.status = 'Running'
    child = spawn(...piCommand())
    child.once('error', e => rpc.error('Could not start pi. ' + e.message))
    child.stdin.on('error', () => {})
    child.stderr.setEncoding('utf8').on('data', text => {
      if (!stopped) rpc.keep(text)
    })
    createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', line => {
      if (state.status === 'Stopping' || shutdown) return
      try {
        rpc.receive(JSON.parse(line))
      } catch (e) {
        rpc.error('Invalid pi RPC output. ' + (e instanceof Error ? e.message : String(e)))
        terminate()
      }
    })
    child.once('close', (code, signal) => {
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
