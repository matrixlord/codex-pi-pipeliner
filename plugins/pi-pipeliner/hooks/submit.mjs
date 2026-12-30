import { fork, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { panelCommand } from '../platform.mjs'

async function launch(event, args) {
  const thread = event.session_id
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(thread)) {
    throw new Error('Missing Codex thread ID')
  }
  const worker = fork(new URL('../worker.mjs', import.meta.url), [], {
    cwd: event.cwd,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    execArgv: []
  })
  try {
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Panel startup timed out')), 5000)
      worker.once('error', reject)
      worker.once('exit', () => {
        clearTimeout(timer)
        reject(new Error('Panel exited during startup'))
      })
      worker.once('message', message => {
        clearTimeout(timer)
        if (message.error) reject(new Error(message.error))
        else resolve(message.url)
      })
      worker.send(args, error => { if (error) reject(error) })
    })
    const link = new URL('codex://threads/' + thread)
    link.searchParams.set('browserUrl', url)
    const [file, params, options] = panelCommand(link.href)
    await promisify(execFile)(file, params, { ...options, timeout: 5000 })
    if (worker.connected) worker.disconnect()
    worker.unref()
  } catch (error) {
    if (worker.pid) worker.kill()
    throw error
  }
}

async function submit() {
  let input = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) input += chunk
  const event = JSON.parse(input)
  if (event.agent_id || !/^pipe(?:\s|$)/.test(event.prompt)) return
  const args = event.prompt.slice(4).trim()
  const output = { continue: false }
  try {
    if (!args || args === '--debug') throw new Error('Usage: pipe [--debug] <pipeline> [text]')
    await launch(event, args)
  } catch (error) {
    output.systemMessage = 'Pi Pipeliner: ' + error.message
  }
  console.log(JSON.stringify(output))
}

await submit()
