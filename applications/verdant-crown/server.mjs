// HTTP Server for Verdant Crown: Living Diplomacy & Hex Kingdoms (port 4179).
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createGameSession } from './advisors.mjs'

const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)))
const PUBLIC_DIR = join(__dirname, 'public')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 512 * 1024) throw Error('Request body too large.')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  try {
    return JSON.parse(raw)
  } catch {
    throw Error('Invalid JSON request body.')
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

export function createVerdantServer({ seed = 2026 } = {}) {
  const session = createGameSession({ seed })
  let turnBusy = false
  const activeSseClients = new Set()

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const pathname = url.pathname

      if (req.method === 'GET' && pathname === '/api/health') {
        const info = await session.health()
        return sendJson(res, 200, info)
      }

      if (req.method === 'GET' && pathname === '/api/state') {
        return sendJson(res, 200, session.getPublicState())
      }

      if (req.method === 'GET' && pathname === '/api/coding-stream') {
        const accept = String(req.headers.accept || '')
        const wantsSse = accept.includes('text/event-stream') || url.searchParams.get('stream') === '1'
        if (!wantsSse) {
          return sendJson(res, 200, session.getCodingStreamSnapshot())
        }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        })
        const sendEvent = (eventName, payload) => {
          if (res.writableEnded || res.destroyed) return
          res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`)
        }
        sendEvent('snapshot', session.getCodingStreamSnapshot())
        const unsub = session.subscribeCodingStream((payload) => sendEvent('coding', payload))
        const heartbeat = setInterval(() => {
          if (res.writableEnded || res.destroyed) return
          res.write(': keepalive\n\n')
        }, 15000)
        heartbeat.unref?.()
        const cleanup = () => {
          clearInterval(heartbeat)
          unsub()
          activeSseClients.delete(cleanup)
          if (!res.writableEnded) res.end()
        }
        activeSseClients.add(cleanup)
        req.on('close', cleanup)
        return
      }

      if (req.method === 'POST' && pathname === '/api/coding-trigger') {
        const body = await readJsonBody(req)
        const kingdomId = body.kingdomId || 'aurelia'
        const reason = String(body.reason || 'Live Game-Theoretic & Winter Logistics Review').slice(0, 140)
        const triggerKind = body.triggerKind || 'rival_cp_surge'
        const result = await session.triggerLiveCoding(kingdomId, reason, { triggerKind }, { force: true })
        return sendJson(res, 200, {
          ok: Boolean(result?.ok),
          skipped: Boolean(result?.skipped),
          kingdomId,
          version: result?.rev?.version || null,
          note: result?.rev?.note || null,
          problems: result?.problems || [],
          coding: session.getCodingStreamSnapshot(),
          state: session.getPublicState(),
        })
      }

      if (req.method === 'POST' && pathname === '/api/turn') {
        if (turnBusy) return sendJson(res, 409, { ok: false, error: 'Season resolution already in progress.' })
        turnBusy = true
        try {
          const body = await readJsonBody(req)
          const result = await session.advanceSeason({
            runPlayerVizier: body.runPlayerVizier,
          })
          return sendJson(res, result.ok ? 200 : 400, result)
        } finally {
          turnBusy = false
        }
      }

      if (req.method === 'POST' && pathname === '/api/action') {
        const body = await readJsonBody(req)
        if (body.type === 'auto_vizier') {
          const r = session.setAutoVizier(body.enabled)
          return sendJson(res, 200, { ...r, state: session.getPublicState() })
        }
        const result = session.applyManualAction(body)
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (req.method === 'POST' && pathname === '/api/auction') {
        const body = await readJsonBody(req)
        const result = session.applyManualAction({
          type: 'bid_auction',
          auctionId: body.auctionId,
          goldBid: body.goldBid,
        })
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (req.method === 'POST' && pathname === '/api/congress') {
        const body = await readJsonBody(req)
        const result = session.applyManualAction({
          type: 'vote_congress',
          voteChoice: body.voteChoice ?? body.choice,
          influenceWeight: body.influenceWeight,
        })
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (req.method === 'POST' && pathname === '/api/secret-pact') {
        const body = await readJsonBody(req)
        const result = session.applyManualAction({
          type: 'secret_pact',
          rivalId: body.rivalId,
          targetId: body.targetId,
        })
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (req.method === 'POST' && pathname === '/api/directive') {
        const body = await readJsonBody(req)
        const result = await session.forgeDirective({
          directive: body.directive,
          preview: body.preview !== undefined ? Boolean(body.preview) : true,
        })
        return sendJson(res, result.ok ? 200 : 422, { ...result, state: session.getPublicState() })
      }

      if (req.method === 'POST' && pathname === '/api/diplomacy') {
        const body = await readJsonBody(req)
        const result = await session.sendDiplomacy({
          rivalId: body.rivalId,
          message: body.message,
        })
        return sendJson(res, 200, result)
      }

      if (req.method === 'POST' && pathname === '/api/emissary') {
        const body = await readJsonBody(req)
        if (body.action === 'trigger') {
          const result = await session.triggerEmissary(body.rivalId, body.reason)
          return sendJson(res, result.ok ? 200 : 400, result)
        }
        const result = session.respondEmissary(body.choice)
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (req.method === 'POST' && pathname === '/api/doctrine') {
        const body = await readJsonBody(req)
        const result = await session.updateDoctrine({
          action: body.action || 'enact',
          code: body.code ?? null,
          note: body.note || '',
        })
        return sendJson(res, result.ok ? 200 : 422, result)
      }

      if (req.method === 'POST' && pathname === '/api/rollback') {
        const body = await readJsonBody(req)
        const result = session.rollbackDoctrine(body.version)
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (req.method === 'POST' && pathname === '/api/new') {
        const body = await readJsonBody(req)
        const result = session.resetGame({ seed: body.seed })
        return sendJson(res, 200, result)
      }

      // Static assets
      if (req.method === 'GET' || req.method === 'HEAD') {
        const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
        const abs = resolve(PUBLIC_DIR, rel)
        if (!abs.startsWith(PUBLIC_DIR)) {
          res.writeHead(403)
          return res.end('Forbidden')
        }
        try {
          const data = await readFile(abs)
          const ext = extname(abs).toLowerCase()
          res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' })
          if (req.method === 'HEAD') return res.end()
          return res.end(data)
        } catch {
          res.writeHead(404)
          return res.end('Not found')
        }
      }

      sendJson(res, 404, { ok: false, error: 'Route not found.' })
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err?.message || String(err) })
    }
  })

  server.on('close', () => {
    for (const cleanup of [...activeSseClients]) cleanup()
  })

  return { server, session }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (isMain) {
  const port = Number(process.env.PORT) || 4179
  const { server, session } = createVerdantServer()
  server.listen(port, '0.0.0.0', () => {
    console.log(`Verdant Crown listening on http://localhost:${port}`)
  })
  const shutdown = async () => {
    await session.close()
    server.close(() => process.exit(0))
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
