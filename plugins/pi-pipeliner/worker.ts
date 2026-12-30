import { openPanel } from './panel/server.ts'
import { createRun } from './run.ts'
import type { PanelReady } from './records.ts'

process.once('message', async args => {
  if (typeof args !== 'string' || !process.send) throw new Error('Missing hook arguments')
  const run = createRun(args)
  try {
    const { url, close } = await openPanel(run)
    function shutdown() {
      close()
      run.stop()
    }
    process.once('SIGTERM', shutdown)
    process.once('SIGINT', shutdown)
    process.send({ url } satisfies PanelReady)
  } catch (error) {
    process.send({ error: error instanceof Error ? error.message : String(error) } satisfies PanelReady)
  }
})
