// HTTP Server for Eden Protocol: Living Biosphere & Civilization Sandbox (port 4182).
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createEdenSession } from './tribes.mjs'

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

export function createEdenServer({ seed = 2026, scenarioId = 'age_of_wonders', autoStart = false, idlePauseMs = 15_000 } = {}) {
  const session = createEdenSession({ seed, scenarioId })
  // Always start paused until first player client connects so epochs don't advance unattended
  session.setPaused(true)
  let seenAt = 0
  let clientConnected = false
  let manuallyPaused = false
  let idleAutoPaused = false
  const sseClients = new Set()

  function touchClient({ autoResume = true } = {}) {
    seenAt = Date.now()
    if (!clientConnected) {
      clientConnected = true
      if (autoResume && !manuallyPaused) {
        session.setPaused(false)
        idleAutoPaused = false
      }
    } else if (idleAutoPaused && autoResume && !manuallyPaused) {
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

  function withPresence(st) {
    return { ...st, seenAt, idleAutoPaused }
  }

  const idleTimer = setInterval(() => {
    if (autoStart || clientConnected) checkIdlePause()
  }, 2000)
  idleTimer.unref?.()

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const pathname = url.pathname

      if (req.method === 'GET' && pathname === '/api/health') {
        const info = await session.health()
        return sendJson(res, 200, { ...info, seenAt, idleAutoPaused })
      }

      if (req.method === 'GET' && pathname === '/api/state') {
        touchClient({ autoResume: autoStart || true })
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
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          })
          const send = (evName, payload) => {
            if (!res.writableEnded && !res.destroyed) {
              res.write(`event: ${evName}\ndata: ${JSON.stringify(payload)}\n\n`)
            }
          }
          send('snapshot', session.getCodingStream())
          const unsub = session.subscribeCodingStream((ev) => send('coding', ev))
          const hb = setInterval(() => {
            seenAt = Date.now()
            if (!res.writableEnded && !res.destroyed) res.write(': keepalive\n\n')
          }, 5000)
          hb.unref?.()
          const cleanup = () => {
            clearInterval(hb)
            unsub()
            sseClients.delete(cleanup)
            if (!res.writableEnded) res.end()
          }
          sseClients.add(cleanup)
          req.on('close', cleanup)
          return
        }
        return sendJson(res, 200, session.getCodingStream())
      }

      if (req.method === 'POST' && pathname === '/api/scenario') {
        touchClient({ autoResume: false })
        const body = await readJsonBody(req)
        const r = session.setScenario(body.scenarioId, { reset: Boolean(body.reset) })
        return sendJson(res, r.ok ? 200 : 400, r.ok ? { ...r, state: withPresence(r.state) } : r)
      }

      if (req.method === 'POST' && pathname === '/api/ascension/dismiss') {
        touchClient({ autoResume: false })
        const r = session.dismissAscension()
        return sendJson(res, 200, { ...r, state: withPresence(r.state) })
      }

      if (req.method === 'POST' && pathname === '/api/showcase') {
        touchClient({ autoResume: true })
        manuallyPaused = false
        const r = await session.runGenesisShowcase()
        return sendJson(res, 200, { ...r, state: withPresence(r.state) })
      }

      if (req.method === 'POST' && pathname === '/api/pause') {
        touchClient({ autoResume: false })
        const body = await readJsonBody(req)
        const nextPaused = body.paused !== undefined ? Boolean(body.paused) : !session.getPublicState().paused
        const r = session.setPaused(nextPaused)
        manuallyPaused = r.paused
        if (!r.paused) idleAutoPaused = false
        return sendJson(res, 200, { ...r, state: withPresence(session.getPublicState()) })
      }

      if (req.method === 'POST' && pathname === '/api/speed') {
        const body = await readJsonBody(req)
        const r = session.setSpeed(body.speed)
        return sendJson(res, 200, { ...r, state: session.getPublicState() })
      }

      if (req.method === 'POST' && pathname === '/api/step') {
        const result = await session.stepEpoch()
        return sendJson(res, result.busy ? 409 : 200, result)
      }

      if (req.method === 'POST' && pathname === '/api/miracle') {
        const body = await readJsonBody(req)
        const result = await session.castMiracle(body)
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (req.method === 'POST' && pathname === '/api/whisper') {
        const body = await readJsonBody(req)
        const result = await session.whisperInspiration({
          tribeId: body.tribeId,
          inspiration: body.inspiration,
        })
        return sendJson(res, result.ok ? 200 : 422, result)
      }

      // /api/tribe/:id, /api/tribe/:id/code, /api/tribe/:id/rollback, /api/tribe/:id/evolve
      const tribeMatch = pathname.match(/^\/api\/tribe\/([a-z0-9_-]+)(?:\/(code|rollback|evolve))?$/i)
      if (tribeMatch) {
        const [, tribeId, sub] = tribeMatch
        if (!sub && req.method === 'GET') {
          const detail = session.getTribeDetail(tribeId)
          if (!detail) return sendJson(res, 404, { ok: false, error: `Unknown tribe "${tribeId}".` })
          return sendJson(res, 200, { ok: true, ...detail })
        }
        if (sub === 'code' && req.method === 'POST') {
          const body = await readJsonBody(req)
          const result = await session.updateTribeCode(tribeId, {
            code: body.code,
            note: body.note,
          })
          return sendJson(res, result.ok ? 200 : 422, result)
        }
        if (sub === 'rollback' && req.method === 'POST') {
          const body = await readJsonBody(req)
          const result = session.rollbackTribeCode(tribeId, body.version)
          return sendJson(res, result.ok ? 200 : 400, result)
        }
        if (sub === 'evolve' && req.method === 'POST') {
          const body = await readJsonBody(req)
          const reason = String(body.reason || 'ecological_adaptation')
          const result = await session.triggerLiveCoding(
            tribeId,
            reason,
            { trigger: reason, inspiration: body.inspiration || reason, author: 'tinker-live' },
            { force: Boolean(body.force), awaitResult: true },
          )
          return sendJson(res, result.ok ? 200 : result.skipped ? 409 : 422, {
            ...result,
            coding: session.getCodingStream(),
            state: session.getPublicState(),
          })
        }
      }

      if (req.method === 'POST' && pathname === '/api/new') {
        touchClient({ autoResume: false })
        const body = await readJsonBody(req)
        const result = session.resetPlanet({ seed: body.seed, scenarioId: body.scenarioId })
        return sendJson(res, 200, { ...result, state: withPresence(result.state) })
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
    clearInterval(idleTimer)
    for (const cleanup of [...sseClients]) cleanup()
  })

  return {
    server,
    session,
    checkIdlePause,
    setSeenAtForTest: (ts) => {
      seenAt = ts
    },
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (isMain) {
  const port = Number(process.env.PORT) || 4182
  const { server, session } = createEdenServer({ autoStart: true })
  server.listen(port, '0.0.0.0', () => {
    console.log(`Eden Protocol listening on http://localhost:${port}`)
  })
  const shutdown = async () => {
    await session.close()
    server.close(() => process.exit(0))
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
