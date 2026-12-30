import { createInterface } from 'node:readline'
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const emit = record => process.stdout.write(JSON.stringify(record) + '\n')
const ui = (method, fields) => emit({ type: 'extension_ui_request', method, ...fields })
const notify = (message, notifyType = 'info') => ui('notify', { message, notifyType })
const mode = process.env.TEST_MODE
const replies = []
const done = () => emit({ type: 'response', success: true, id: 'pipe' })

if (process.argv.slice(2).join(' ') !== '--mode rpc') process.exit(2)

for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line)
  if (request.type === 'get_commands') {
    if (mode === 'early') process.exit(7)
    if (mode === 'bad') {
      process.stdout.write('broken\n')
      continue
    }
    const source = mode === 'missing' ? 'prompt' : 'extension'
    emit({ type: 'response', id: request.id, success: true, data: { commands: [{ name: 'pipe', source }] } })
  } else if (request.type === 'prompt') {
    if (mode === 'missing') throw Error('Must not send a prompt')
    if (mode === 'hang') {
      notify('Report')
      done()
      setInterval(() => {}, 1000)
    } else if (mode === 'timeout') {
      ui('input', { id: 'expired', title: 'First', timeout: 100 })
      ui('confirm', { id: 'next', title: 'Second' })
    } else if (mode === 'dialogs') {
      for (const method of ['select', 'confirm', 'input', 'editor']) {
        ui(method, { id: method, title: method, options: ['A', 'B'] })
      }
    } else if (mode === 'hold') {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'])
      writeFileSync(process.env.TEST_PID, String(child.pid))
      ui('setWidget', { widgetKey: 'run', widgetLines: ['Running'] })
      notify('Working')
    } else if (mode === 'failure') {
      notify('Parse failed', 'error')
      done()
    } else if (mode === 'rpc-error') {
      emit({ type: 'response', id: request.id, success: false, error: 'rejected' })
    } else if (mode === 'empty') done()
    else {
      notify('Keep', 'warning')
      notify('Obsolete')
      notify(request.message)
      done()
    }
  } else if (request.type === 'extension_ui_response') {
    if (mode === 'timeout') done()
    replies.push(request)
    if (replies.length === 4) {
      notify(JSON.stringify(replies))
      done()
    }
  }
}
