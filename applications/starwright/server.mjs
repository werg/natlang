// HTTP API & static bridge console server for Starwright: ISV Meridian (default port 4177).
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createBridge } from './bridge.mjs'

const PUBLIC_DIR = resolve(fileURLToPath(new URL('./public', import.meta.url)))

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 256 * 1024) throw Error('Request body too large.')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  return JSON.parse(raw)
}

export function createStarwrightServer({ seed = 2077, offline, autoTick = true, startPaused = autoTick, idleAutoPauseMs = 15000 } = {}) {
  const bridge = createBridge({ seed, ...(offline !== undefined ? { offline } : {}) })
  let waitingForClient = Boolean(startPaused)
  let seenAt = waitingForClient ? 0 : Date.now()
  if (waitingForClient) bridge.setPaused(true)

  function noteClientSeen() {
    seenAt = Date.now()
    if (waitingForClient) {
      waitingForClient = false
      bridge.setPaused(false)
    }
  }

  let timer = null
  let tickBusy = false
  if (autoTick) {
    timer = setInterval(async () => {
      if (!bridge.state.paused && idleAutoPauseMs > 0 && seenAt > 0 && Date.now() - seenAt > idleAutoPauseMs) {
        bridge.setPaused(true)
      }
      if (tickBusy || bridge.state.paused || bridge.state.status !== 'active') return
      tickBusy = true
      try {
        const steps = bridge.state.speed || 1
        for (let i = 0; i < steps; i++) {
          if (bridge.state.paused || bridge.state.status !== 'active') break
          await bridge.tickOnce()
        }
      } catch (err) {
        console.error('starwright tick error:', err?.message || err)
      } finally {
        tickBusy = false
      }
    }, 250)
    timer.unref?.()
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const path = url.pathname
      const method = req.method || 'GET'

      // --- API routes ---
      if (method === 'GET' && path === '/api/health') {
        return sendJson(res, 200, await bridge.health())
      }
      if (method === 'GET' && path === '/api/state') {
        noteClientSeen()
        await bridge.ensureSeedRehearsals()
        return sendJson(res, 200, bridge.snapshot())
      }
      if (method === 'GET' && path === '/api/coding-stream') {
        noteClientSeen()
        await bridge.ensureSeedRehearsals()
        const wantsSse =
          url.searchParams.get('stream') === '1' ||
          String(req.headers.accept || '').includes('text/event-stream')
        if (wantsSse) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          })
          const push = (evName, payload) => {
            if (!res.writableEnded) res.write(`event: ${evName}\ndata: ${JSON.stringify(payload)}\n\n`)
          }
          push('snapshot', bridge.getCodingStream())
          const unsub = bridge.subscribeCodingStream((item) => {
            push('code', { event: item, codingStream: bridge.getCodingStream() })
          })
          const hb = setInterval(() => {
            if (!res.writableEnded) res.write(': ping\n\n')
          }, 15000)
          req.on('close', () => {
            clearInterval(hb)
            unsub()
          })
          return
        }
        return sendJson(res, 200, bridge.getCodingStream())
      }
      if (method === 'POST' && path === '/api/showcase') {
        waitingForClient = false
        seenAt = Date.now()
        await bridge.startCrisisShowcase()
        return sendJson(res, 200, { ok: true, state: bridge.snapshot() })
      }
      if (method === 'POST' && path === '/api/coding-stream/trigger') {
        const body = await readJsonBody(req).catch(() => ({}))
        const officerId = body.officerId || 'kael'
        const reason = body.reason || 'Manual live control-loop synthesis trigger'
        const result = await bridge.triggerLiveCoding(
          officerId,
          reason,
          { triggerType: body.triggerType || 'hull_spike', directive: body.directive || reason },
          { force: Boolean(body.force ?? true) },
        )
        return sendJson(res, result?.ok === false ? 400 : 200, { ...result, codingStream: bridge.getCodingStream(), state: bridge.snapshot() })
      }
      if (method === 'POST' && path === '/api/order') {
        const body = await readJsonBody(req)
        const result = await bridge.issueOrder(body.command ?? body.order ?? '', { officerId: body.officerId || null })
        return sendJson(res, result.ok ? 200 : 400, { ...result, state: bridge.snapshot() })
      }
      if (method === 'POST' && path === '/api/hail') {
        const body = await readJsonBody(req)
        const result = await bridge.sendHail(body.message ?? '')
        return sendJson(res, result.ok ? 200 : 400, { ...result, state: bridge.snapshot() })
      }
      if (method === 'POST' && path === '/api/jump') {
        const body = await readJsonBody(req).catch(() => ({}))
        const result = await bridge.jump({ nodeId: body.nodeId || null, force: Boolean(body.force) })
        return sendJson(res, result.ok ? 200 : 400, { ...result, state: bridge.snapshot() })
      }
      if (method === 'POST' && path === '/api/debate/resolve') {
        const body = await readJsonBody(req)
        const result = bridge.resolveDebate(body.choice)
        return sendJson(res, result.ok ? 200 : 400, { ...result, state: bridge.snapshot() })
      }
      if (method === 'POST' && path === '/api/tactical') {
        const body = await readJsonBody(req)
        const result = bridge.executeTactical(body.action, body.fromSystem || body.system, body.toSystem)
        return sendJson(res, result.ok ? 200 : 400, { ...result, state: bridge.snapshot() })
      }
      if (method === 'POST' && path === '/api/upgrade') {
        const body = await readJsonBody(req)
        const result = bridge.upgrade(body.kind)
        return sendJson(res, result.ok ? 200 : 400, { ...result, state: bridge.snapshot() })
      }
      if (method === 'POST' && path === '/api/pause') {
        waitingForClient = false
        seenAt = Date.now()
        const body = await readJsonBody(req).catch(() => ({}))
        const paused = bridge.setPaused(body.paused)
        return sendJson(res, 200, { ok: true, paused, state: bridge.snapshot() })
      }
      if (method === 'POST' && path === '/api/speed') {
        const body = await readJsonBody(req)
        const speed = bridge.setSpeed(body.speed)
        return sendJson(res, 200, { ok: true, speed, state: bridge.snapshot() })
      }
      if (method === 'POST' && path === '/api/new') {
        const body = await readJsonBody(req).catch(() => ({}))
        const newSeed = Number.isFinite(Number(body.seed)) ? Number(body.seed) : undefined
        bridge.reset(newSeed)
        await bridge.ensureSeedRehearsals()
        return sendJson(res, 200, { ok: true, state: bridge.snapshot() })
      }

      const offMatch = path.match(/^\/api\/officer\/([a-z]+)(?:\/(code|rollback))?$/)
      if (offMatch) {
        const [, officerId, action] = offMatch
        if (method === 'GET' && !action) {
          await bridge.ensureSeedRehearsals()
          const detail = bridge.getOfficerDetail(officerId)
          if (!detail) return sendJson(res, 404, { ok: false, error: `Unknown officer: ${officerId}` })
          return sendJson(res, 200, { ok: true, officer: detail })
        }
        if (method === 'POST' && action === 'code') {
          const body = await readJsonBody(req)
          const result = await bridge.submitOfficerCode(officerId, {
            code: body.code,
            evolve: Boolean(body.evolve),
            note: body.note || '',
          })
          return sendJson(res, result.ok ? 200 : 400, { ...result, officer: bridge.getOfficerDetail(officerId), state: bridge.snapshot() })
        }
        if (method === 'POST' && action === 'rollback') {
          const body = await readJsonBody(req).catch(() => ({}))
          const result = bridge.rollbackOfficer(officerId, body.version)
          return sendJson(res, result.ok ? 200 : 400, { ...result, officer: bridge.getOfficerDetail(officerId), state: bridge.snapshot() })
        }
      }

      // --- Static frontend files ---
      if (method === 'GET') {
        const rel = path === '/' ? 'index.html' : path.replace(/^\/+/, '')
        const abs = resolve(join(PUBLIC_DIR, rel))
        if (!abs.startsWith(PUBLIC_DIR)) {
          res.writeHead(403)
          return res.end('Forbidden')
        }
        try {
          const buf = await readFile(abs)
          res.writeHead(200, { 'Content-Type': MIME[extname(abs)] || 'application/octet-stream' })
          return res.end(buf)
        } catch {
          res.writeHead(404)
          return res.end('Not found')
        }
      }

      sendJson(res, 404, { ok: false, error: `Route not found: ${method} ${path}` })
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err?.message || String(err) })
    }
  })

  return {
    server,
    bridge,
    async close() {
      if (timer) clearInterval(timer)
      await new Promise((r) => server.close(r))
      await bridge.close()
    },
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const port = Number(process.env.PORT || 4177)
  const host = process.env.HOST || '127.0.0.1'
  const { server, bridge } = createStarwrightServer()
  server.listen(port, host, async () => {
    const h = await bridge.health()
    console.log(`Starwright: ISV Meridian bridge online at http://${host}:${port} (Tinker mode: ${h.tinker?.mode || 'offline'})`)
  })
}
