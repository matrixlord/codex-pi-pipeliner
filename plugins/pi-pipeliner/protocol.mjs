const dialogs = new Set(['confirm', 'select', 'input', 'editor'])

export function protocol(args, send, close) {
  const name = args.replace(/^--debug\s+/, '').split(/\s/)[0]
  const state = {
    name, status: 'Waiting', messages: [], info: '', widgets: Object.create(null),
    started: null, ended: null, dialog: null
  }
  const questions = []
  let failed = false
  let prompted = false

  function keep(message) {
    for (const text of [state.info, message]) {
      if (text?.trim()) state.messages.push(text.trim())
    }
    state.info = ''
  }

  function error(message) {
    failed = true
    keep('Error: ' + message)
  }

  function finish(stopped) {
    keep()
    state.ended = Date.now()
    state.status = stopped ? 'Stopped' : failed ? 'Failed' : 'Completed'
    state.widgets = {}
    state.dialog = null
    questions.length = 0
  }

  function remove(question) {
    const index = questions.indexOf(question)
    if (index < 0) return
    questions.splice(index, 1)
    state.dialog = questions[0] ?? null
  }

  function answer(reply) {
    const question = state.dialog
    if (!question || reply.id !== question.id) return false
    const response = { type: 'extension_ui_response', id: question.id }
    if (reply.cancelled === true) response.cancelled = true
    else if (question.method === 'confirm' && typeof reply.confirmed === 'boolean') {
      response.confirmed = reply.confirmed
    } else if (question.method !== 'confirm' && typeof reply.value === 'string'
      && (question.method !== 'select' || question.options.includes(reply.value))) {
      response.value = reply.value
    } else return false
    remove(question)
    send(response)
    return true
  }

  function receive(record) {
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
      if (record.notifyType === 'error') error(record.message)
      else if (record.notifyType === 'warning') keep('Warning: ' + record.message)
      else state.info = record.message
    } else if (record.method === 'setWidget') {
      if (record.widgetLines) state.widgets[record.widgetKey] = record.widgetLines
      else delete state.widgets[record.widgetKey]
    } else if (dialogs.has(record.method)) {
      questions.push(record)
      state.dialog = questions[0]
      if (record.timeout > 0) setTimeout(remove, record.timeout, record).unref()
    }
  }

  return { state, keep, error, finish, answer, receive }
}
