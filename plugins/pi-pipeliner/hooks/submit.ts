import { fork, execFile, type ForkOptions } from 'node:child_process'
import { promisify } from 'node:util'
import { panelCommand } from '../platform.ts'
import type { PanelReady } from '../records.ts'

type Submission = {
  prompt: string
  agent_id?: string
  session_id: string
  cwd: string
}

async function launch(event: Submission, args: string) {
  const thread = event.session_id
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(thread)) {
    throw new Error('Missing Codex thread ID')
  }
  const options: ForkOptions & { windowsHide: boolean } = {
    cwd: event.cwd,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    execArgv: []
  }
  const worker = fork(new URL('../worker.ts', import.meta.url), [], options)
  try {
    const url = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Panel startup timed out')), 5000)
      worker.once('error', reject)
      worker.once('exit', () => {
        clearTimeout(timer)
        reject(new Error('Panel exited during startup'))
      })
      worker.once('message', (message: PanelReady) => {
        clearTimeout(timer)
        if ('error' in message) reject(new Error(message.error))
        else resolve(message.url)
      })
      worker.send(args, error => { if (error) reject(error) })
    })
    const link = new URL('codex://threads/' + thread)
    link.searchParams.set('browserUrl', url)
    const [file, params, launchOptions] = panelCommand(link.href)
    try {
      await promisify(execFile)(file, params, { ...launchOptions, timeout: 5000 })
    } catch {
      throw new Error('Could not open the panel with ' + file + '. Check the Codex desktop installation.')
    }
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
  const event: Submission = JSON.parse(input)
  if (event.agent_id || !/^pipe(?:\s|$)/.test(event.prompt)) return
  const args = event.prompt.slice(4).trim()
  const output: { continue: false; systemMessage?: string } = { continue: false }
  try {
    if (!args || args === '--debug') throw new Error('Usage: pipe [--debug] <pipeline> [text]')
    await launch(event, args)
  } catch (error) {
    output.systemMessage = 'Pi Pipeliner: ' + (error instanceof Error ? error.message : String(error))
  }
  console.log(JSON.stringify(output))
}

await submit()
