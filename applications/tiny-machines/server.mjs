// Cloudlift: Skyward Rescue — HTTP server exposing the NatLang Pilot Harness,
// Custom Mission Forge, Autonomous Pilot Proposals, Squad Memory + Tinker APIs + static assets.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { decided } from '../routines/tiers.mjs'
import { manifest, missions, pilots, sites } from './public/flight.js'
import { createWingHarness, mindFns, PILOT_IDS, pilotIndexOf } from './doctrine.mjs'

const file = (path) => readFileSync(new URL(path, import.meta.url))
const MAX_BODY = 128 * 1024

class BadRequest extends Error {}

const defaultHarness = createWingHarness()

function validateState(state) {
  if (!state || typeof state !== 'object') throw new BadRequest('Invalid state')
  if (!Number.isInteger(state.turn) || state.turn < 1) throw new BadRequest('Invalid turn')
  if (!Array.isArray(state.islands) || (state.islands.length !== sites.length && state.islands.length !== 4)) {
    throw new BadRequest('Invalid islands')
  }
  const validMission = state.endless || state.custom ? Boolean(state.mission?.beds) : Boolean(missions[state.level])
  if (!validMission) throw new BadRequest('Invalid mission')
  for (let i = 0; i < state.islands.length; i++) {
    const a = state.islands[i]
    if (!a || a.name !== sites[i] || !Number.isInteger(a.end) || !Number.isInteger(a.left) || a.left < 0) {
      throw new BadRequest('Invalid manifest')
    }
  }
}

/** Backward-compatible /dispatch helper for 2- or 3-pilot single-route suggestion. */
export async function suggest({ state, pilot, partner } = {}, harness = defaultHarness) {
  if (process.env.TINY_MODEL === 'off') return { manual: true }
  const maxIslands = Array.isArray(state?.islands) ? state.islands.length : sites.length
  const validPartner =
    partner === null || (Number.isInteger(partner) && partner >= 0 && partner < maxIslands)
  if (![0, 1, 2].includes(pilot) || !validPartner) throw new BadRequest('Invalid manifest')
  validateState(state)

  const choices = manifest(state, pilot, partner)
  if (!choices.length) return { target: null }
  const options = choices.map((a) => a.name)
  if (options.length === 1) return { target: sites.indexOf(options[0]) }

  const radio =
    partner === null
      ? 'You have first pick.'
      : `${pilots[pilot === 0 ? 1 : 0]} is going to ${sites[partner]}.`
  const tier = await harness.getFastTier()
  if (!tier) return { manual: true }
  const { value, probabilities } = await decided(tier, mindFns.dispatch.among(options), [
    pilots[pilot],
    radio,
    choices.map((c) => ({
      name: c.name,
      free: c.free,
      load: c.load,
      flights: c.flights,
      vip: c.vip,
      relic: c.relic,
      relicSafe: c.relicSafe,
      fuelDrop: c.fuelDrop,
      gust: c.gust,
      lightning: c.lightning,
      cyclone: c.cyclone,
      thermal: c.thermal,
      shielded: c.shielded,
      fuelCost: c.fuelCost,
    })),
  ])
  if (!options.includes(value)) throw Error('No matching route')
  return { target: sites.indexOf(value), probabilities }
}

const assets = { '/': 'public/index.html' }
for (const n of ['app.js', 'flight.js', 'sky.js', 'style.css']) assets['/' + n] = 'public/' + n
for (const n of ['module', 'core'])
  assets['/three.' + n + '.min.js'] = 'node_modules/three/build/three.' + n + '.min.js'
for (const n of ['nunito', 'fredoka'])
  assets['/' + n + '.woff2'] = 'node_modules/@fontsource-variable/' + n + '/files/' + n + '-latin-wght-normal.woff2'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
}

async function readJson(req) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > MAX_BODY) throw new BadRequest('Payload too large')
  }
  if (!body.trim()) return {}
  try {
    return JSON.parse(body)
  } catch {
    throw new BadRequest('Invalid JSON')
  }
}

function sendJson(res, data, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(data))
}

export function createAppServer({ harness = defaultHarness } = {}) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      const { pathname } = url

      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, await harness.health())
      }

      if (pathname === '/api/state' && req.method === 'GET') {
        return sendJson(res, {
          ok: true,
          squad: harness.getSquadSnapshot(),
          liveCoding: harness.getLiveCodingStatus(),
          knowledge: harness.getKnowledgeSnapshot(16),
          codingStream: harness.getCodingStream(24),
          telemetry: harness.telemetry.recent(24),
        })
      }

      if (pathname === '/api/squad' && req.method === 'GET') {
        return sendJson(res, harness.getSquadSnapshot())
      }

      if (pathname === '/api/coding-stream' && req.method === 'GET') {
        const wantsSse =
          url.searchParams.get('stream') === '1' ||
          String(req.headers.accept || '').includes('text/event-stream')
        if (!wantsSse) {
          return sendJson(res, harness.getCodingStream(30))
        }
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
        })
        const sendEvent = (eventName, payload) => {
          if (res.writableEnded) return
          res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`)
        }
        sendEvent('snapshot', harness.getCodingStream(30))
        const unsubscribe = harness.subscribeCodingStream((ev) => {
          sendEvent('coding', {
            event: ev,
            pilots: harness.getLiveCodingStatus().pilots,
            active: harness.getLiveCodingStatus().active,
          })
        })
        const hb = setInterval(() => {
          if (!res.writableEnded) res.write(': ping\n\n')
        }, 15000)
        req.on('close', () => {
          clearInterval(hb)
          unsubscribe()
        })
        return
      }

      if (pathname === '/api/coding/trigger' && req.method === 'POST') {
        const payload = await readJson(req)
        if (!payload?.pilot || pilotIndexOf(payload.pilot) === -1) {
          throw new BadRequest('Provide a valid pilot (pip, roo, or vex).')
        }
        const result = await harness.triggerLiveCoding({
          pilot: payload.pilot,
          reason: String(payload.reason || 'manual-aero-tune').slice(0, 64),
          context: payload.context && typeof payload.context === 'object' ? payload.context : {},
          force: payload.force !== false,
        })
        return sendJson(res, result)
      }

      if (pathname === '/api/sortie/record' && req.method === 'POST') {
        const payload = await readJson(req)
        validateState(payload.state)
        return sendJson(res, { ok: true, squad: harness.recordSortieOutcome(payload.state) })
      }

      if (pathname === '/api/plan' && req.method === 'POST') {
        const payload = await readJson(req)
        validateState(payload.state)
        const result = await harness.planWing(payload.state, {
          pinnedOrders: payload.pinnedOrders ?? null,
          withRadio: payload.withRadio !== false,
        })
        return sendJson(res, result)
      }

      if (pathname === '/api/directive' && req.method === 'POST') {
        const payload = await readJson(req)
        if (!payload?.pilot || !payload?.directive) {
          throw new BadRequest('Provide pilot and directive.')
        }
        const result = await harness.applyDirective({
          pilot: payload.pilot,
          directive: payload.directive,
          telemetryNotes: Array.isArray(payload.telemetryNotes) ? payload.telemetryNotes : [],
        })
        return sendJson(res, result)
      }

      if (pathname === '/api/mission/generate' && req.method === 'POST') {
        const payload = await readJson(req)
        if (!payload?.prompt || !String(payload.prompt).trim()) {
          throw new BadRequest('Provide a custom rescue scenario prompt.')
        }
        const result = await harness.generateCustomMission({ prompt: payload.prompt })
        return sendJson(res, result)
      }

      if (pathname === '/api/pilot/proposal' && req.method === 'POST') {
        const payload = await readJson(req)
        if (payload?.pilot && pilotIndexOf(payload.pilot) === -1) {
          throw new BadRequest(`Unknown pilot "${payload.pilot}"`)
        }
        if (payload?.state) validateState(payload.state)
        const result = await harness.proposePilotUpgrade({
          pilot: payload?.pilot ?? null,
          state: payload?.state ?? null,
        })
        return sendJson(res, result)
      }

      if (pathname === '/api/pilot/proposal/decide' && req.method === 'POST') {
        const payload = await readJson(req)
        if (!payload?.proposalId || !['approve', 'reject'].includes(payload?.decision)) {
          throw new BadRequest('Provide proposalId and decision ("approve" or "reject").')
        }
        const result = harness.decideProposal({
          proposalId: payload.proposalId,
          decision: payload.decision,
        })
        if (!result.ok) return sendJson(res, result, 404)
        return sendJson(res, result)
      }

      if (pathname === '/api/debrief' && req.method === 'POST') {
        const payload = await readJson(req)
        validateState(payload.state)
        const result = await harness.runDebrief(payload.state)
        return sendJson(res, result)
      }

      if (pathname === '/api/doctrine' && req.method === 'GET') {
        const all = await Promise.all(PILOT_IDS.map((id) => harness.getDoctrineSnapshot(id)))
        return sendJson(res, {
          pilots: all,
          squad: harness.getSquadSnapshot(),
          liveCoding: harness.getLiveCodingStatus(),
          knowledge: harness.getKnowledgeSnapshot(16),
          codingStream: harness.getCodingStream(24),
          telemetry: harness.telemetry.recent(24),
        })
      }

      const codeMatch = pathname.match(/^\/api\/doctrine\/([^/]+)\/code$/)
      if (codeMatch && req.method === 'POST') {
        const pilotId = decodeURIComponent(codeMatch[1])
        if (pilotIndexOf(pilotId) === -1) throw new BadRequest(`Unknown pilot "${pilotId}"`)
        const payload = await readJson(req)
        if (typeof payload?.code !== 'string' || !payload.code.trim()) {
          throw new BadRequest('Provide non-empty TypeScript doctrine code.')
        }
        const result = await harness.applyCode({
          pilot: pilotId,
          code: payload.code,
          note: payload.note,
          dryRun: Boolean(payload.dryRun),
        })
        return sendJson(res, result, result.ok || payload.dryRun ? 200 : 400)
      }

      if (pathname.startsWith('/api/doctrine/') && req.method === 'GET') {
        const pilotId = decodeURIComponent(pathname.slice('/api/doctrine/'.length))
        if (pilotIndexOf(pilotId) === -1) throw new BadRequest(`Unknown pilot "${pilotId}"`)
        return sendJson(res, await harness.getDoctrineSnapshot(pilotId))
      }

      if (pathname === '/api/rollback' && req.method === 'POST') {
        const payload = await readJson(req)
        if (!payload?.pilot || pilotIndexOf(payload.pilot) === -1) {
          throw new BadRequest('Provide a valid pilot to rollback.')
        }
        const rolled = harness.rollbackDoctrine(payload.pilot, payload.version)
        if (!rolled) return sendJson(res, { ok: false, error: 'Already at initial doctrine revision.' }, 409)
        return sendJson(res, { ok: true, ...rolled })
      }

      if (pathname === '/dispatch' && req.method === 'POST') {
        const payload = await readJson(req)
        return sendJson(res, await suggest(payload, harness))
      }

      const path = assets[pathname]
      if (!path) {
        res.writeHead(404).end()
        return
      }
      res.setHeader('content-type', types[extname(path)])
      res.setHeader('cache-control', 'no-cache')
      res.end(file(path))
    } catch (e) {
      const status = e instanceof BadRequest ? 400 : 503
      if (status >= 500) console.error('[cloudlift]', e?.message || e)
      sendJson(res, { ok: false, error: e?.message || 'Server error' }, status)
    }
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createAppServer()
  const port = Number(process.env.PORT || process.env.TINY_PORT || 4175)
  server.listen(port, '127.0.0.1', () => console.log(`Cloudlift: Skyward Rescue ready on http://127.0.0.1:${port}`))
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, async () => {
      server.close()
      await defaultHarness.close()
      process.exit(0)
    })
  }
}
