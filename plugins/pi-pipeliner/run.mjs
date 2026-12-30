import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { protocol } from './protocol.mjs'

export function createRun(args) {
  const rpc = protocol(args, send, close)
  const { state } = rpc
  let child
  let stopped = false
  let shutdown
  let force

  function send(record) {
    child.stdin.write(JSON.stringify(record) + '\n')
  }

  function signalGroup(signal) {
    try {
      process.kill(-child.pid, signal)
      return true
    } catch (e) {
      if (e.code !== 'ESRCH') rpc.error(e.message)
      return false
    }
  }

  function terminate() {
    if (force || state.ended) return
    state.status = 'Stopping'
    state.dialog = null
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
    if (state.ended || stopped || shutdown || force) return false
    stopped = true
    if (child?.pid) terminate()
    else rpc.finish(true)
    return true
  }

  function start() {
    if (child || state.ended) return
    state.started = Date.now()
    state.status = 'Running'
    child = spawn('pi', ['--mode', 'rpc'], { detached: true })
    child.once('error', e => rpc.error('Could not start pi. ' + e.message))
    child.stdin.on('error', () => {})
    child.stderr.setEncoding('utf8').on('data', text => {
      if (!stopped) rpc.keep(text)
    })
    createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', line => {
      if (force || shutdown) return
      try {
        rpc.receive(JSON.parse(line))
      } catch (e) {
        rpc.error('Invalid pi RPC output. ' + e.message)
        terminate()
      }
    })
    child.once('close', (code, signal) => {
      clearTimeout(shutdown)
      if (state.ended || (force && signalGroup(0))) return
      clearTimeout(force)
      if (child.pid && !stopped && !force && (!shutdown || code !== 0)) {
        rpc.error('pi stopped (' + (signal ?? 'exit code ' + code) + ')')
      }
      rpc.finish(stopped)
    })
    child.once('spawn', () => send({ id: 'commands', type: 'get_commands' }))
  }

  return { state, start, stop, answer: reply => !force && !shutdown && rpc.answer(reply) }
}
