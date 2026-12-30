import { createInterface } from 'node:readline'
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

import type { PiRecord, PiRequest, Reply } from '../plugins/pi-pipeliner/records.ts'

const emit = (record: PiRecord) => process.stdout.write(JSON.stringify(record) + '\n')
const notify = (message: string, notifyType: 'info' | 'warning' | 'error' = 'info') =>
  emit({ type: 'extension_ui_request', method: 'notify', message, notifyType })
const mode = process.env.TEST_MODE
const replies: Reply[] = []
const done = () => emit({ type: 'response', success: true, id: 'pipe' })

const args = process.argv.slice(2).join(' ')
const approved = args === '--mode rpc --approve'
if (args !== '--mode rpc' && !(approved && (mode === 'trust' || mode === 'denied'))) process.exit(2)

for await (const line of createInterface({ input: process.stdin })) {
  const request: PiRequest = JSON.parse(line)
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
    if ((mode === 'trust' && !approved) || mode === 'denied' || mode === 'wrong-project') {
      const project = mode === 'wrong-project' ? process.cwd() + '-other' : process.cwd()
      notify(`Pipelines run only in trusted projects. To trust ${project}, start pi there, run /trust and restart pi.`, 'error')
      done()
    } else if (mode === 'unicode') {
      notify('alpha\u2028beta\u2029gamma')
      done()
    } else if (mode === 'disconnect') {
      process.stdout.end()
      setTimeout(() => process.exit(0), 6000)
    } else if (mode === 'hang') {
      notify('Report')
      done()
      setInterval(() => {}, 1000)
    } else if (mode === 'timeout') {
      emit({ type: 'extension_ui_request', method: 'input', id: 'expired', title: 'First', timeout: 100 })
      emit({ type: 'extension_ui_request', method: 'confirm', id: 'next', title: 'Second', message: 'Continue?' })
    } else if (mode === 'dialogs') {
      const type = 'extension_ui_request'
      emit({ type, method: 'select', id: 'select', title: 'select', options: ['A', 'B'] })
      emit({ type, method: 'confirm', id: 'confirm', title: 'confirm', message: 'Continue?' })
      emit({ type, method: 'input', id: 'input', title: 'input', placeholder: 'Type here' })
      emit({ type, method: 'editor', id: 'editor', title: 'editor', prefill: 'Draft' })
    } else if (mode === 'hold') {
      if (!process.env.TEST_PID) throw new Error('Missing test PID file')
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'])
      writeFileSync(process.env.TEST_PID, String(child.pid))
      emit({ type: 'extension_ui_request', method: 'setWidget', widgetKey: 'run', widgetLines: ['Running'] })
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
