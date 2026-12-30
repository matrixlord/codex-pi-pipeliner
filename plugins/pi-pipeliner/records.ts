export type PiDialog = {
  type: 'extension_ui_request'
  id: string
  title: string
  timeout?: number
} & (
  | { method: 'confirm'; message: string }
  | { method: 'select'; options: string[] }
  | { method: 'input'; placeholder?: string }
  | { method: 'editor'; prefill?: string }
)

export type Answer = { confirmed: boolean } | { value: string } | { cancelled: true }
export type Reply = { id: string } & Answer

export type PiRequest =
  | { type: 'get_commands'; id: 'commands' }
  | { type: 'prompt'; id: 'pipe'; message: string }
  | ({ type: 'extension_ui_response' } & Reply)

type PiCommand = { name: string; source: 'extension' | 'prompt' | 'skill' }

export type PiRecord =
  | { type: 'response'; id: string; success: false; error: string }
  | { type: 'response'; id: 'commands'; success: true; data: { commands: PiCommand[] } }
  | { type: 'response'; id: 'pipe'; success: true }
  | { type: 'extension_error'; error: string }
  | { type: 'extension_ui_request'; method: 'notify'; message: string; notifyType?: 'info' | 'warning' | 'error' }
  | { type: 'extension_ui_request'; method: 'setWidget'; widgetKey: string; widgetLines?: string[] }
  | PiDialog

export type PanelState = {
  name: string
  status: 'Waiting' | 'Awaiting approval' | 'Running' | 'Finishing' | 'Stopping' | 'Stopped' | 'Failed' | 'Completed'
  project?: string
  messages: string[]
  info: string
  widgets: Record<string, string[]>
  started: number | null
  ended: number | null
  dialog: PiDialog | null
}

export type PanelReady = { url: string } | { error: string }
