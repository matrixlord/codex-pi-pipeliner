import { openPanel } from './panel/server.mjs'
import { createRun } from './run.mjs'

process.once('message', async args => {
  const run = createRun(args)
  try {
    const url = await openPanel(run)
    process.send({ url })
  } catch (error) {
    process.send({ error: error.message })
  }
})
