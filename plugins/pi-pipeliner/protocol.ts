import type { Answer, PanelState, PiDialog, PiRecord, PiRequest, Reply } from './records.ts'

const dialogs = new Set(['confirm', 'select', 'input', 'editor'])

export function protocol(args: string, send: (record: PiRequest) => void, close: () => void, approve: boolean) {
  const name = args.replace(/^--debug\s+/, '').split(/\s/)[0] ?? ''
  const state: PanelState = {
    name, status: 'Waiting', messages: [], info: '', widgets: Object.create(null),
    started: null, ended: null, dialog: null
  }
  const questions: PiDialog[] = []
  let failed = false
  let prompted = false
  let rejectedProject: string | undefined

  function trustRejected(message: string) {
    return message === `Pipelines run only in trusted projects. To trust ${process.cwd()}, start pi there, run /trust and restart pi.`
  }

  function keep(message?: string) {
    for (const text of [state.info, message]) {
      if (text?.trim()) state.messages.push(text.trim())
    }
    state.info = ''
  }

  function error(message: string) {
    failed = true
    keep('Error: ' + message)
  }

  function finish(stopped: boolean) {
    keep()
    if (rejectedProject && !stopped && !failed && state.status === 'Finishing') {
      state.status = 'Awaiting approval'
      state.project = rejectedProject
    } else {
      state.ended = Date.now()
      state.status = stopped ? 'Stopped' : failed || rejectedProject ? 'Failed' : 'Completed'
    }
    state.widgets = {}
    state.dialog = null
    questions.length = 0
  }

  function remove(question: PiDialog) {
    const index = questions.indexOf(question)
    if (index < 0) return
    questions.splice(index, 1)
    state.dialog = questions[0] ?? null
  }

  function answer(reply: Reply) {
    const question = state.dialog
    if (!question || reply.id !== question.id) return false
    let answer: Answer
    if ('cancelled' in reply && reply.cancelled === true) answer = { cancelled: true }
    else if (question.method === 'confirm' && 'confirmed' in reply && typeof reply.confirmed === 'boolean') {
      answer = { confirmed: reply.confirmed }
    } else if (question.method !== 'confirm' && 'value' in reply && typeof reply.value === 'string'
      && (question.method !== 'select' || question.options.includes(reply.value))) {
      answer = { value: reply.value }
    } else return false
    remove(question)
    send({ type: 'extension_ui_response', id: question.id, ...answer })
    return true
  }

  function receive(record: PiRecord) {
    if (record.type === 'response') {
      if (!record.success) error(record.error)
      else if (record.id === 'commands' && !prompted) {
        const pipe = record.data.commands.find(command => command.name === 'pipe')
        if (pipe?.source === 'extension') {
          prompted = true
          send({ id: 'pipe', type: 'prompt', message: '/pipe ' + args })
          return
        }
        error('pi has no /pipe extension command. Install pi-pipeliner.')
      } else if (record.id !== 'pipe' || !prompted) return
      close()
      return
    }
    if (record.type === 'extension_error') error(record.error)
    if (record.type !== 'extension_ui_request') return
    if (record.method === 'notify') {
      if (record.notifyType === 'error') {
        if (!approve && prompted && trustRejected(record.message)) rejectedProject = process.cwd()
        else error(record.message)
      } else if (record.notifyType === 'warning') keep('Warning: ' + record.message)
      else state.info = record.message
    } else if (record.method === 'setWidget') {
      if (record.widgetLines) state.widgets[record.widgetKey] = record.widgetLines
      else delete state.widgets[record.widgetKey]
    } else if (dialogs.has(record.method)) {
      questions.push(record)
      state.dialog = questions[0] ?? null
      if (record.timeout && record.timeout > 0) setTimeout(remove, record.timeout, record).unref()
    }
  }

  return { state, keep, error, finish, answer, receive }
}
