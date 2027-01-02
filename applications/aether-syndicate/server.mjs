// HTTP Server for Aether Syndicate: Living Clockwork Metropolis (PORT || 4181).
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMetropolisSession } from './agents.mjs'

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

export function createAetherServer({ seed = 2026, autoTick = false, idlePauseMs = 15_000 } = {}) {
  const session = createMetropolisSession({ seed })
  session.setPaused(true)
  let stepBusy = false
  let lastTickAt = Date.now()
  let timer = null
  let seenAt = 0
  let clientConnected = false
  let manuallyPaused = false
  let idleAutoPaused = false
  const sseClients = new Set()

  function touchClient({ autoResume = true } = {}) {
    seenAt = Date.now()
    const snap = session.getPublicState()
    if (!clientConnected) {
      clientConnected = true
      if (autoResume && !manuallyPaused && !snap.winner) {
        session.setPaused(false)
        idleAutoPaused = false
      }
    } else if (idleAutoPaused && autoResume && !manuallyPaused && !snap.winner) {
      session.setPaused(false)
      idleAutoPaused = false
    }
  }

  function checkIdlePause() {
    if (!seenAt) {
      if (!session.getPublicState().paused) session.setPaused(true)
      return true
    }
    if (sseClients.size === 0 && Date.now() - seenAt > idlePauseMs) {
      if (!session.getPublicState().paused) {
        session.setPaused(true)
        idleAutoPaused = true
      }
      return true
    }
    return false
  }

  function withPresence(statePayload) {
    return { ...statePayload, seenAt, idleAutoPaused }
  }

  if (autoTick) {
    timer = setInterval(async () => {
      if (stepBusy) return
      checkIdlePause()
      const snap = session.getPublicState()
      if (snap.paused || snap.winner) return
      const intervalMs = Math.max(700, Math.round(3800 / (snap.speed || 1)))
      if (Date.now() - lastTickAt < intervalMs) return
      stepBusy = true
      try {
        await session.stepShift()
        lastTickAt = Date.now()
      } catch (err) {
        console.error('autoTick error:', err?.message || err)
      } finally {
        stepBusy = false
      }
    }, 450)
    timer.unref?.()
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const pathname = url.pathname

      if (req.method === 'GET' && pathname === '/api/health') {
        const info = await session.health()
        return sendJson(res, 200, { ...info, seenAt, idleAutoPaused })
      }

      if (req.method === 'GET' && pathname === '/api/state') {
        touchClient({ autoResume: true })
        return sendJson(res, 200, withPresence(session.getPublicState()))
      }

      if (req.method === 'GET' && pathname === '/api/coding-stream') {
        touchClient({ autoResume: false })
        const wantsSse =
          url.searchParams.get('sse') === '1' ||
          String(req.headers.accept || '').toLowerCase().includes('text/event-stream')
        if (wantsSse) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store',
            Connection: 'keep-alive',
          })
          res.write(`event: snapshot\ndata: ${JSON.stringify(session.getCodingStream())}\n\n`)
          const unsubscribe = session.subscribeCodingStream((ev) => {
            if (!res.writableEnded && !res.destroyed) {
              res.write(`event: coding\ndata: ${JSON.stringify({ ...ev, knowledge: session.knowledgeLedger.snapshot(16) })}\n\n`)
            }
          })
          const heartbeat = setInterval(() => {
            seenAt = Date.now()
            if (!res.writableEnded && !res.destroyed) res.write(`: heartbeat\n\n`)
          }, 5000)
          heartbeat.unref?.()
          const cleanup = () => {
            clearInterval(heartbeat)
            unsubscribe()
            sseClients.delete(cleanup)
            if (!res.writableEnded) res.end()
          }
          sseClients.add(cleanup)
          req.on('close', cleanup)
          return
        }
        return sendJson(res, 200, session.getCodingStream())
      }

      if (req.method === 'POST' && pathname === '/api/showcase') {
        touchClient({ autoResume: true })
        manuallyPaused = false
        const out = await session.runShowcase()
        return sendJson(res, 200, { ...out, state: withPresence(out.state) })
      }

      if (req.method === 'POST' && pathname === '/api/coding-trigger') {
        const body = await readJsonBody(req)
        const guildId = String(body.guildId || 'meridian')
        const reason = String(body.reason || 'manual_quant_refresh')
        const out = await session.triggerLiveCoding(guildId, reason, body.context || {}, { force: true })
        return sendJson(res, out?.ok === false && !out.skipped ? 422 : 200, {
          ...out,
          codingStream: session.getCodingStream(),
          state: session.getPublicState(),
        })
      }

      if (req.method === 'POST' && pathname === '/api/pause') {
        touchClient({ autoResume: false })
        const body = await readJsonBody(req)
        const out = session.setPaused(body.paused)
        manuallyPaused = out.paused
        if (!out.paused) idleAutoPaused = false
        return sendJson(res, 200, { ...out, state: withPresence(session.getPublicState()) })
      }

      if (req.method === 'POST' && pathname === '/api/speed') {
        const body = await readJsonBody(req)
        const out = session.setSpeed(body.speed)
        return sendJson(res, 200, { ...out, state: session.getPublicState() })
      }

      if (req.method === 'POST' && pathname === '/api/step') {
        if (stepBusy) return sendJson(res, 409, { ok: false, error: 'Shift resolution already in progress.' })
        stepBusy = true
        try {
          const result = await session.stepShift()
          lastTickAt = Date.now()
          return sendJson(res, 200, result)
        } finally {
          stepBusy = false
        }
      }

      if (req.method === 'POST' && pathname === '/api/order') {
        const body = await readJsonBody(req)
        const result = await session.submitStandingOrder({
          order: body.order ?? body.directive,
          apply: body.apply !== undefined ? Boolean(body.apply) : true,
        })
        return sendJson(res, result.ok ? 200 : 422, result)
      }

      if (req.method === 'POST' && pathname === '/api/parley') {
        const body = await readJsonBody(req)
        const result = await session.parleyWithGuild({
          rivalId: body.rivalId,
          message: body.message,
        })
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (req.method === 'POST' && pathname === '/api/code') {
        const body = await readJsonBody(req)
        const result = await session.updateCode({
          code: body.code ?? null,
          note: body.note ?? '',
          enactProposal: Boolean(body.enactProposal),
        })
        return sendJson(res, result.ok ? 200 : 422, result)
      }

      if (req.method === 'POST' && pathname === '/api/rollback') {
        const body = await readJsonBody(req)
        const result = session.rollbackCode(body.version)
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (req.method === 'POST' && pathname === '/api/new') {
        const body = await readJsonBody(req)
        const result = session.resetCity({ seed: body.seed })
        lastTickAt = Date.now()
        return sendJson(res, 200, result)
      }

      // Static assets from public/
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

  async function shutdown() {
    for (const cleanup of [...sseClients]) cleanup()
    if (timer) clearInterval(timer)
    await session.close()
  }

  return {
    server,
    session,
    shutdown,
    checkIdlePause,
    setSeenAtForTest: (ts) => {
      seenAt = ts
    },
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (isMain) {
  const port = Number(process.env.PORT) || 4181
  const { server, shutdown } = createAetherServer({ autoTick: true })
  server.listen(port, '0.0.0.0', () => {
    console.log(`Aether Syndicate: Living Clockwork Metropolis listening on http://localhost:${port}`)
  })
  const stop = async () => {
    await shutdown()
    server.close(() => process.exit(0))
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}
