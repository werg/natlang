// HTTP Server & Live Simulation Host for Noir Ledger: The Clockwork Syndicate (port 4178).
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createHotel,
  moveDetective,
  inspectCurrentRoom,
  runForensicAction,
  plantListeningBug,
  removeListeningBug,
  launchCounterSting,
  captureReplayFrame,
  gradeAccusation,
  getPublicState,
  getRevealState,
  addAdaNote,
} from './hotel.mjs'
import {
  createMind,
  commissionCustomCase,
  stepHotelBeat,
  interrogateSuspect,
  confrontSuspect,
  orderAda,
  updateAdaCodeDirect,
  generateVerdict,
  ensureLiveCodingLoops,
  checkAndTriggerAutoCoding,
  getPublicLiveCodingState,
  getPublicKnowledgeSnapshot,
  runShowcaseInvestigation,
} from './agents.mjs'

const ROOT_DIR = fileURLToPath(new URL('.', import.meta.url))
const PUBLIC_DIR = join(ROOT_DIR, 'public')

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 256 * 1024) throw new Error('Request body too large')
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return {}
  return JSON.parse(text)
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

export function createNoirServer({
  caseId = 0,
  seed = null,
  forceOffline = false,
  autoTick = true,
  idlePauseMs = 15_000,
} = {}) {
  let hotel = createHotel({ caseId, seed })
  hotel.paused = true
  const mind = createMind({ forceOffline })
  ensureLiveCodingLoops(hotel, mind)
  let stepping = false
  let tickTimer = null
  let cachedHealth = null
  let lastHealthAt = 0
  let seenAt = 0
  let clientConnected = false
  let manuallyPaused = false
  let idleAutoPaused = false
  const sseClients = new Set()

  function touchClient({ autoResume = true } = {}) {
    seenAt = Date.now()
    if (!clientConnected) {
      clientConnected = true
      if (autoResume && !manuallyPaused && hotel.caseStatus === 'active') {
        hotel.paused = false
        idleAutoPaused = false
      }
    } else if (idleAutoPaused && autoResume && !manuallyPaused && hotel.caseStatus === 'active') {
      hotel.paused = false
      idleAutoPaused = false
    }
  }

  function buildCodingStreamPayload() {
    const live = getPublicLiveCodingState(hotel, mind)
    return {
      ok: true,
      beat: hotel.beat,
      time: getPublicState(hotel).time,
      caseStatus: hotel.caseStatus,
      ...live,
    }
  }

  function broadcastCodingStream() {
    if (!sseClients.size) return
    const payload = `event: coding\ndata: ${JSON.stringify(buildCodingStreamPayload())}\n\n`
    for (const client of [...sseClients]) {
      try {
        client.write(payload)
      } catch {
        sseClients.delete(client)
      }
    }
  }

  const sseHeartbeat = setInterval(() => {
    if (!sseClients.size) return
    seenAt = Date.now()
    for (const client of [...sseClients]) {
      try {
        client.write(': keepalive\n\n')
      } catch {
        sseClients.delete(client)
      }
    }
  }, 5000)
  sseHeartbeat.unref?.()

  async function getCachedHealth() {
    const now = Date.now()
    if (!cachedHealth || now - lastHealthAt > 12_000) {
      cachedHealth = await mind.health().catch((err) => ({ ok: false, error: String(err?.message || err) }))
      lastHealthAt = now
    }
    return cachedHealth
  }

  function buildStatePayload() {
    const liveCoding = getPublicLiveCodingState(hotel, mind)
    return {
      ...getPublicState(hotel),
      idleAutoPaused,
      seenAt,
      knowledge: getPublicKnowledgeSnapshot(hotel, mind, 16),
      liveCoding: {
        ada: liveCoding.ada,
        suspects: liveCoding.suspects,
        stream: liveCoding.stream.slice(0, 16),
      },
      telemetry: mind.telemetry.recent(24),
      tinker: cachedHealth || { mode: mind.offline ? 'offline' : 'proxy', provider: mind.offline ? 'offline' : 'tinker' },
    }
  }

  async function runBeatSafe() {
    if (stepping || hotel.caseStatus !== 'active') return null
    stepping = true
    try {
      const result = await stepHotelBeat(hotel, mind)
      if (hotel.caseStatus !== 'active' && !hotel.verdict) {
        await generateVerdict(hotel, mind)
      }
      broadcastCodingStream()
      return result
    } finally {
      stepping = false
    }
  }

  function checkIdlePause() {
    if (!seenAt) {
      hotel.paused = true
      return true
    }
    if (sseClients.size === 0 && Date.now() - seenAt > idlePauseMs) {
      if (!hotel.paused) {
        hotel.paused = true
        idleAutoPaused = true
      }
      return true
    }
    return false
  }

  function scheduleNextTick() {
    if (!autoTick) return
    if (tickTimer) clearTimeout(tickTimer)
    const intervalMs = hotel.speed >= 2 ? 2600 : 5600
    tickTimer = setTimeout(async () => {
      try {
        checkIdlePause()
        if (!hotel.paused && hotel.caseStatus === 'active' && !stepping) {
          await runBeatSafe()
        }
      } catch (err) {
        console.error('noir-ledger tick error:', err?.message || err)
      } finally {
        if (tickTimer !== null) scheduleNextTick()
      }
    }, intervalMs)
    tickTimer.unref?.()
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`)
      const path = url.pathname

      // --- API routes ---
      if (path === '/api/health' && req.method === 'GET') {
        const tinker = await getCachedHealth()
        return sendJson(res, 200, {
          ok: true,
          game: 'noir-ledger',
          beat: hotel.beat,
          time: getPublicState(hotel).time,
          paused: hotel.paused,
          idleAutoPaused,
          seenAt,
          caseStatus: hotel.caseStatus,
          blackoutActive: hotel.blackout.active,
          offline: mind.offline,
          tinker,
          telemetryCount: mind.telemetry.recent(50).length,
          knowledgeCount: mind.knowledgeLedger?.size?.() ?? 0,
        })
      }

      if (path === '/api/state' && req.method === 'GET') {
        touchClient({ autoResume: true })
        await getCachedHealth()
        return sendJson(res, 200, buildStatePayload())
      }

      if (path === '/api/coding-stream' && req.method === 'GET') {
        touchClient({ autoResume: false })
        const wantsSse =
          url.searchParams.get('sse') === '1' ||
          String(req.headers.accept || '').includes('text/event-stream')
        if (wantsSse) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          })
          res.write(`event: coding\ndata: ${JSON.stringify(buildCodingStreamPayload())}\n\n`)
          sseClients.add(res)
          req.on('close', () => {
            sseClients.delete(res)
          })
          return
        }
        return sendJson(res, 200, buildCodingStreamPayload())
      }

      if (path === '/api/showcase' && req.method === 'POST') {
        touchClient({ autoResume: true })
        manuallyPaused = false
        const showcase = await runShowcaseInvestigation(hotel, mind)
        broadcastCodingStream()
        return sendJson(res, 200, { ...showcase, state: buildStatePayload() })
      }

      if (path === '/api/move' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const moved = moveDetective(hotel, body.room)
        return sendJson(res, 200, { ok: true, moved, state: buildStatePayload() })
      }

      if (path === '/api/inspect' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const result = inspectCurrentRoom(hotel, body.clueId || null, {
          searchPassage: Boolean(body.searchPassage),
        })
        if (result.discoveredPassages?.length || result.newContradictions?.length) {
          await checkAndTriggerAutoCoding(hotel, mind, {
            allowAda: true,
            allowSuspects: false,
            awaitLiveCoding: mind.offline,
          })
          broadcastCodingStream()
        }
        return sendJson(res, 200, { ok: true, ...result, state: buildStatePayload() })
      }

      if (path === '/api/forensics' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const result = runForensicAction(hotel, {
          action: body.action,
          clueId: body.clueId || null,
          wireId: body.wireId || null,
          suspectA: body.suspectA || null,
          suspectB: body.suspectB || null,
        })
        if (result.discoveredPassages?.length || result.newContradictions?.length) {
          await checkAndTriggerAutoCoding(hotel, mind, {
            allowAda: true,
            allowSuspects: false,
            awaitLiveCoding: mind.offline,
          })
        }
        return sendJson(res, 200, { ...result, state: buildStatePayload() })
      }

      if (path === '/api/case/commission' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const wasPaused = hotel.paused
        hotel.paused = true
        try {
          const commissioned = await commissionCustomCase(mind, body.premise)
          hotel = commissioned.hotel
          ensureLiveCodingLoops(hotel, mind)
          mind.telemetry.clear()
          return sendJson(res, 200, {
            ok: true,
            validation: commissioned.validation,
            state: buildStatePayload(),
          })
        } catch (err) {
          hotel.paused = wasPaused
          throw err
        }
      }

      if (path === '/api/interrogate' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const wasPaused = hotel.paused
        hotel.paused = true
        try {
          const { record, adapted } = await interrogateSuspect(hotel, mind, {
            suspectId: body.suspectId,
            question: body.question,
            clueIds: Array.isArray(body.clueIds) ? body.clueIds : [],
          })
          return sendJson(res, 200, { ok: true, record, adapted, wasPaused, state: buildStatePayload() })
        } finally {
          if (!body.keepPaused && !wasPaused) hotel.paused = false
        }
      }

      if (path === '/api/confront' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const wasPaused = hotel.paused
        hotel.paused = true
        try {
          const { confrontation, adapted, createdClue, createdLink } = await confrontSuspect(hotel, mind, {
            suspectId: body.suspectId,
            proofType: body.proofType || 'csp_proof',
            alibiId: body.alibiId || null,
            secondSuspectId: body.secondSuspectId || null,
            secondAlibiId: body.secondAlibiId || null,
            question: body.question || '',
          })
          return sendJson(res, 200, {
            ok: true,
            confrontation,
            adapted,
            createdClue,
            createdLink,
            state: buildStatePayload(),
          })
        } finally {
          if (!body.keepPaused && !wasPaused) hotel.paused = false
        }
      }

      if (path === '/api/bug' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const targetRoom = body.room || hotel.detective.room
        const result =
          body.action === 'remove'
            ? removeListeningBug(hotel, targetRoom)
            : plantListeningBug(hotel, targetRoom, 'detective')
        captureReplayFrame(hotel)
        return sendJson(res, 200, { ...result, state: buildStatePayload() })
      }

      if (path === '/api/sting' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const result = launchCounterSting(hotel, {
          kind: body.kind || 'counterfeit_artifact',
          room: body.room || null,
          targetSuspectId: body.targetSuspectId || null,
        })
        captureReplayFrame(hotel)
        return sendJson(res, 200, { ...result, state: buildStatePayload() })
      }

      if (path === '/api/ada/order' && req.method === 'POST') {
        touchClient({ autoResume: false })
        const body = await readJsonBody(req)
        const outcome = await orderAda(hotel, mind, body.directive)
        broadcastCodingStream()
        return sendJson(res, outcome.ok ? 200 : 422, { ...outcome, state: buildStatePayload() })
      }

      if (path === '/api/ada/code' && req.method === 'POST') {
        touchClient({ autoResume: false })
        const body = await readJsonBody(req)
        const outcome = await updateAdaCodeDirect(hotel, body.code, body.note || 'Manual Detective edit')
        broadcastCodingStream()
        return sendJson(res, outcome.ok ? 200 : 422, { ...outcome, state: buildStatePayload() })
      }

      if (path === '/api/ada/rollback' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const targetVersion = body.version !== undefined ? Number(body.version) : undefined
        const rev = hotel.ada.codeStore.rollback(targetVersion)
        if (!rev) {
          return sendJson(res, 400, { ok: false, error: 'No earlier accepted Ada revision available to roll back to.' })
        }
        addAdaNote(hotel, `Rolled back investigation codebase to v${rev.version} (${rev.note}).`)
        return sendJson(res, 200, { ok: true, revision: rev, state: buildStatePayload() })
      }

      if (path === '/api/accuse' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const accusation = gradeAccusation(hotel, {
          mastermind: body.mastermind,
          accomplice: body.accomplice,
          hidingRoom: body.hidingRoom,
        })
        const verdict = await generateVerdict(hotel, mind)
        return sendJson(res, 200, {
          ok: true,
          accusation,
          verdict,
          reveal: getRevealState(hotel),
          state: buildStatePayload(),
        })
      }

      if (path === '/api/pause' && req.method === 'POST') {
        touchClient({ autoResume: false })
        const body = await readJsonBody(req)
        hotel.paused = body.paused === undefined ? !hotel.paused : Boolean(body.paused)
        manuallyPaused = hotel.paused
        if (!hotel.paused) idleAutoPaused = false
        return sendJson(res, 200, { ok: true, paused: hotel.paused, state: buildStatePayload() })
      }

      if (path === '/api/speed' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const sp = Number(body.speed)
        hotel.speed = sp >= 2 ? 2 : 1
        scheduleNextTick()
        return sendJson(res, 200, { ok: true, speed: hotel.speed, state: buildStatePayload() })
      }

      if (path === '/api/step' && req.method === 'POST') {
        const stepped = await runBeatSafe()
        return sendJson(res, 200, { ok: true, stepped, state: buildStatePayload() })
      }

      if (path === '/api/new' && req.method === 'POST') {
        touchClient({ autoResume: false })
        const body = await readJsonBody(req)
        const nextCaseId = body.caseId !== undefined ? Number(body.caseId) : (hotel.caseId + 1) % 3
        const nextSeed = body.seed !== undefined && body.seed !== '' && body.seed !== null ? Number(body.seed) : null
        hotel = createHotel({ caseId: nextCaseId, seed: nextSeed })
        hotel.paused = manuallyPaused
        ensureLiveCodingLoops(hotel, mind)
        mind.telemetry.clear()
        broadcastCodingStream()
        return sendJson(res, 200, { ok: true, state: buildStatePayload() })
      }

      if (path === '/api/reveal' && req.method === 'GET') {
        if (hotel.caseStatus === 'active') {
          return sendJson(res, 403, {
            ok: false,
            unlocked: false,
            error: 'Behind the Curtain unlocks once you submit your formal Accusation or the 04:00 AM express departs.',
          })
        }
        return sendJson(res, 200, { ok: true, ...getRevealState(hotel) })
      }

      // --- Static files ---
      if (req.method === 'GET') {
        const rel = path === '/' ? 'index.html' : path.replace(/^\/+/, '')
        const safePath = normalize(rel).replace(/^(\.\.(\/|\\|$))+/, '')
        const abs = join(PUBLIC_DIR, safePath)
        if (!abs.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: 'Forbidden' })
        try {
          const data = await readFile(abs)
          const ext = extname(abs)
          res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
            'Cache-Control': 'no-cache',
          })
          return res.end(data)
        } catch {
          return sendJson(res, 404, { error: 'Not found' })
        }
      }

      return sendJson(res, 404, { error: 'Endpoint not found' })
    } catch (error) {
      return sendJson(res, 400, { ok: false, error: error?.message || String(error) })
    }
  })

  if (autoTick) scheduleNextTick()

  return {
    server,
    getHotel: () => hotel,
    mind,
    runBeatSafe,
    checkIdlePause,
    setSeenAtForTest: (ts) => {
      seenAt = ts
    },
    async close() {
      clearInterval(sseHeartbeat)
      for (const client of [...sseClients]) {
        try {
          client.end()
        } catch {
          // ignore
        }
      }
      sseClients.clear()
      if (tickTimer) {
        clearTimeout(tickTimer)
        tickTimer = null
      }
      await mind.close()
      await new Promise((resolve) => server.close(resolve))
    },
  }
}

// Run standalone if invoked directly
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  const port = Number(process.env.PORT || 4178)
  const host = process.env.HOST || '127.0.0.1'
  const app = createNoirServer()
  app.server.listen(port, host, () => {
    console.log(`Noir Ledger: The Clockwork Syndicate listening on http://${host}:${port}`)
  })
  const shutdown = async () => {
    await app.close()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
