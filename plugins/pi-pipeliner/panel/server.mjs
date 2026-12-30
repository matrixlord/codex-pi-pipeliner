import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'

const files = new Map([
  ['/', 'index.html', 'text/html'],
  ['/panel.js', 'panel.js', 'text/javascript'],
  ['/panel.css', 'panel.css', 'text/css']
].map(([path, file, mime]) => [path, { mime, content: readFileSync(new URL(file, import.meta.url)) }]))

export async function openPanel(run) {
  const token = randomBytes(32).toString('hex')
  let lastSeen = Date.now()
  const server = createServer({ requestTimeout: 10000 }, async (request, response) => {
    const reply = (code, body = '', mime = 'text/plain') => {
      response.writeHead(code, {
        'Content-Type': mime + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
      })
      response.end(body)
    }
    const { headers, url, method } = request
    if (headers.host !== host || (headers.origin && headers.origin !== origin)) return reply(403)
    const file = files.get(url)
    if (file && method === 'GET') return reply(200, file.content, file.mime)
    if (headers.authorization !== 'Bearer ' + token) return reply(403)
    try {
      if (method === 'POST' && url === '/start') run.start()
      else if (method === 'POST' && url === '/stop') {
        if (!run.stop()) return reply(409)
      } else if (method === 'POST' && url === '/answer') {
        let body = ''
        request.setEncoding('utf8')
        for await (const chunk of request) {
          body += chunk
          if (body.length > 1024 * 1024) return reply(413)
        }
        if (!run.answer(JSON.parse(body))) return reply(409)
      } else if (method !== 'GET' || url !== '/state') return reply(404)
      lastSeen = Date.now()
      reply(200, JSON.stringify(run.state), 'application/json')
    } catch {
      reply(400)
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = '127.0.0.1:' + server.address().port
  const origin = 'http://' + host
  const expiry = setInterval(() => {
    if (!run.state.started && Date.now() - lastSeen > 120000 ||
        run.state.ended && Date.now() - Math.max(lastSeen, run.state.ended) > 3600000) {
      clearInterval(expiry)
      server.close()
    }
  }, 30000)
  return origin + '/#' + token
}
