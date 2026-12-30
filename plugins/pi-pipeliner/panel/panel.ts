import type { Answer, PanelState, PiDialog, Reply } from '../records.ts'

function element(id: string) {
  const node = document.getElementById(id)
  if (!node) throw new Error('Missing element ' + id)
  return node
}

const token = location.hash.slice(1)
const form = element('question') as HTMLFormElement
const stopButton = element('stop') as HTMLButtonElement
let dialogId: string | undefined

function show(id: string, text: string) {
  const node = element(id)
  node.hidden = !text
  if (node.textContent !== text) node.textContent = text
}

async function request(path: string, body?: object): Promise<PanelState> {
  const response = await fetch('/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token },
    body: JSON.stringify(body)
  })
  if (!response.ok) throw new Error('Request failed (' + response.status + ')')
  return response.json()
}

async function act(...[action, data]: ['stop'] | ['answer', Reply]) {
  try {
    await request(action, data ?? {})
    show('issue', '')
  } catch (error) {
    show('issue', error instanceof Error ? error.message : String(error))
  }
}

function question(dialog: PiDialog | null) {
  if (dialogId === dialog?.id) return
  dialogId = dialog?.id
  form.replaceChildren()
  form.hidden = !dialog
  if (!dialog) return
  const { id, title, method } = dialog
  const message = method === 'confirm' ? dialog.message : undefined
  const label = document.createElement('label')
  label.textContent = [title, message].filter(Boolean).join('\n')
  form.append(label)
  function button(text: string, reply: () => Answer) {
    const node = document.createElement('button')
    node.type = 'button'
    node.textContent = text
    node.onclick = () => act('answer', { id, ...reply() })
    form.append(node)
  }
  form.onsubmit = event => event.preventDefault()
  if (method === 'confirm') {
    button('Yes', () => ({ confirmed: true }))
    button('No', () => ({ confirmed: false }))
  } else {
    let field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    if (method === 'select') {
      field = document.createElement('select')
      for (const option of dialog.options) field.add(new Option(option, option))
    } else {
      field = document.createElement(method === 'editor' ? 'textarea' : 'input')
      if (method === 'input') field.placeholder = dialog.placeholder ?? ''
      else field.value = dialog.prefill ?? ''
    }
    field.id = 'reply'
    label.htmlFor = field.id
    form.append(field)
    button('Submit', () => ({ value: field.value }))
    form.onsubmit = event => {
      event.preventDefault()
      act('answer', { id, value: field.value })
    }
    field.focus()
  }
  button('Cancel', () => ({ cancelled: true }))
}

function render(state: PanelState) {
  const seconds = Math.max(0, Math.floor(((state.ended ?? Date.now()) - (state.started ?? Date.now())) / 1000))
  const elapsed = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  show('elapsed', elapsed.map(n => String(n).padStart(2, '0')).join(':'))
  show('name', state.name)
  document.title = state.name + ' · ' + state.status
  element('status').dataset.state = state.status
  show('status', state.dialog ? 'Waiting for input' : state.status)
  stopButton.hidden = !!state.ended
  stopButton.disabled = state.status === 'Stopping'
  show('widgets', Object.values(state.widgets).flat().join('\n'))
  show('steps', state.info)
  show('report', state.messages.join('\n\n'))
  question(state.dialog)
}

stopButton.onclick = () => act('stop')

async function connect() {
  let started = false
  let offline = false
  for (;;) {
    try {
      const state = started ? await request('state') : await request('start', {})
      started = true
      if (offline) show('issue', '')
      offline = false
      render(state)
      if (state.ended) return
    } catch {
      offline = true
      show('issue', 'Cannot reach the pipeline. Retrying…')
    }
    await new Promise(resolve => setTimeout(resolve, offline ? 2000 : 350))
  }
}

connect()
