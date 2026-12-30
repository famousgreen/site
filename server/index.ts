import 'dotenv/config'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createBooking, ensurePolling, ensureWebhook, health, processWebhook } from './core.js'
import { createShopHandler } from './shop.js'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { createServer as createViteServer } from 'vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist')
const port = Number(process.env.PORT ?? 4173)
const shopStorePath = path.resolve(process.env.SHOP_STORE_PATH || path.join(root, '.shop-data.local/shop.json'))

const readBody = async (request: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = []
  let size = 0

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > 16_384) return '{'.repeat(16_385)
    chunks.push(buffer)
  }

  return Buffer.concat(chunks).toString('utf8')
}

const sendJson = (response: ServerResponse, status: number, body: object) => {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  response.end(JSON.stringify(body))
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
}

const sendFile = (response: ServerResponse, filePath: string, status = 200) => {
  const extension = path.extname(filePath)
  response.writeHead(status, { 'Content-Type': contentTypes[extension] ?? 'application/octet-stream' })
  const stream = createReadStream(filePath)
  stream.on('error', () => {
    if (!response.headersSent) sendJson(response, 404, { error: 'Not found' })
    else response.destroy()
  })
  stream.pipe(response)
}

const sendNotFound = (response: ServerResponse) => {
  const notFoundPage = path.join(dist, '404.html')
  sendFile(response, notFoundPage, 404)
}

const serveStatic = async (request: IncomingMessage, response: ServerResponse) => {
  let requestPath: string
  let search = ''
  try {
    const url = new URL(request.url ?? '/', 'http://localhost')
    requestPath = decodeURIComponent(url.pathname)
    search = url.search
  } catch {
    sendJson(response, 400, { error: 'Bad request' })
    return
  }
  if (requestPath.includes('\0')) {
    sendJson(response, 400, { error: 'Bad request' })
    return
  }
  if (requestPath !== '/' && requestPath.endsWith('/')) {
    response.writeHead(301, { Location: `${requestPath.slice(0, -1)}${search}` })
    response.end()
    return
  }

  const candidate = path.resolve(dist, `.${requestPath}`)
  if (!candidate.startsWith(`${dist}${path.sep}`) && candidate !== dist) {
    sendNotFound(response)
    return
  }

  try {
    const fileStat = await stat(candidate)
    const filePath = fileStat.isDirectory() ? path.join(candidate, 'index.html') : candidate
    if (fileStat.isDirectory()) await stat(filePath)
    sendFile(response, filePath)
  } catch {
    sendNotFound(response)
  }
}

const start = async () => {
  for (const publicDirectory of [dist, path.join(root, 'public')]) {
    if (shopStorePath === publicDirectory || shopStorePath.startsWith(`${publicDirectory}${path.sep}`)) {
      throw new Error('SHOP_STORE_PATH must be outside public and build output directories')
    }
  }
  const isProduction = process.env.NODE_ENV === 'production'
  const vite = isProduction
    ? null
    : await createViteServer({
      root,
      appType: 'spa',
      server: {
        middlewareMode: true,
        ws: process.env.NODE_ENV === 'test' ? false : undefined,
        fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.shop-data.local/**', shopStorePath, `${shopStorePath}.*.tmp`] },
      },
    })
  const shop = createShopHandler({ storePath: shopStorePath, runReminderJobs: true })

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
    const shopPath = pathname.replace(/\/$/, '')
    if (shopPath === '/adminsssss' || shopPath === '/adminsssss/index.html') {
      response.setHeader('X-Robots-Tag', 'noindex, nofollow')
      response.setHeader('Cache-Control', 'no-store')
    }
    if (await shop(request, response)) return

    if (request.method === 'POST' && pathname === '/api/booking') {
      const result = await createBooking(await readBody(request), { ip: request.socket.remoteAddress ?? null })
      sendJson(response, result.status, result.body)
      return
    }

    if (request.method === 'POST' && pathname === '/api/telegram/webhook') {
      const secret = String(request.headers['x-telegram-bot-api-secret-token'] ?? '')
      const result = await processWebhook(secret, await readBody(request))
      sendJson(response, result.status, result.body)
      return
    }

    if (request.method === 'GET' && pathname === '/api/health') {
      const result = await health()
      sendJson(response, result.status, result.body)
      return
    }

    if (vite) {
      if (shopPath === '/fleurs' || shopPath === '/adminsssss') request.url = `${shopPath}/index.html`
      vite.middlewares(request, response, () => sendJson(response, 404, { error: 'Not found' }))
      return
    }

    await serveStatic(request, response)
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(() => {
      if (response.headersSent) {
        response.destroy()
        return
      }
      sendJson(response, 400, { error: 'Bad request' })
    })
  })

  server.listen(port, '0.0.0.0', () => {
    console.log(`Portfolio server listening on http://localhost:${port}`)
    void ensureWebhook()
    if (ensurePolling()) console.log('Telegram callback polling started (local fallback)')
  })
}

await start()
