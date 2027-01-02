// Emberdeep's server: advances the hold four ticks a second, runs the dwarves' minds between ticks,
// and serves the client. The client only draws and sends the overseer's words and marks.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fresh, tick, wealth, stockOf, dayOf, hourOf, isNight, markRect, placeSite, chronicle, GOAL, W, H, NEEDS, VALUE, RECIPES, MIGRANTS, SURFACE, HOUR, bondsOf, guildRoleOf, locksOfDwarf, unstableTilesSnapshot, floodTilesSnapshot, maxRoofStress } from './world.mjs'
import { createMind, live, hear, awaken, sentences, rewrite, applyHabits, rollbackHabits, probeTinkerHealth, barter, resolveDilemma, codingStreamOf, liveCoderStatusOf, subscribeCodingStream, triggerLiveCoding, resolveMentorPair, mentorPartnerSummary, mentorSession, setupShowcaseHold } from './hold.mjs'
import { URGENT } from '../routines/scheduler.mjs'
import { founders } from './routine.mjs'
import { lifeOf } from './dwarves.mjs'

const root = import.meta.dirname
const saveDir = join(root, '.save')
const file = process.env.EMBERDEEP_SAVE || join(saveDir, 'hold.json')
mkdirSync(saveDir, { recursive: true })
const port = Number(process.env.PORT || 4174)

function loadHold() {
  const seed = Number(process.env.EMBERDEEP_SEED || 7)
  if (!existsSync(file) || process.env.EMBERDEEP_NEW) return fresh(seed)
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    if (parsed && Array.isArray(parsed.dwarves) && Array.isArray(parsed.tiles)) return parsed
    console.warn('Emberdeep · save file missing expected fields, starting a fresh hold.')
    return fresh(seed)
  } catch (err) {
    console.warn('Emberdeep · corrupted save file, falling back to fresh hold:', err?.message || err)
    return fresh(seed)
  }
}

let s = loadHold()
let mind = createMind()
// The hold waits for the overseer: it opens paused, and it pauses itself when nobody has looked for a while,
// so a game is never lost to an unattended clock.
let paused = true,
  speed = 1,
  busy = false,
  seenAt = 0
const SPEEDS = process.env.EMBERDEEP_DEV ? [1, 2, 4, 16, 48] : [1, 2, 4]
awaken(s, mind)

function save() {
  writeFileSync(file + '.tmp', JSON.stringify(s))
  renameSync(file + '.tmp', file)
}
async function step() {
  if (!paused && Date.now() - seenAt > 10000) paused = true
  if (busy || paused || s.end) return
  busy = true
  try {
    for (let k = 0; k < speed && !s.end; k++) {
      tick(s)
      await live(s, mind)
      notice(s)
      if (s.t % 360 === 90) save()
    }
  } catch (error) {
    console.error('Emberdeep · ' + (error.stack ?? error))
  } finally {
    busy = false
  }
}
const timer = setInterval(step, 250)

// --- milestones and the hold's story -------------------------------------------------------------------
// Presentation only: the server notices firsts and thresholds and writes them into the chronicle, and keeps a
// tally for the end card. Nothing here changes the rules.
const FIRSTS = {
  ore: 'The first ore comes out of the rock.',
  stone: 'The first stone is dug. Masons and smiths can use it.',
  block: 'The first stone block is dressed at the bench.',
  ingot: 'The first ingot cools on the anvil.',
  jewel: 'The first jewel is cut. The clan has never been richer.',
  meal: 'The first hot meal leaves the kitchen.',
  ale: 'The first foaming keg of Mushroom Ale is tapped at the tavern!',
  runegear: 'The first Masterwork Runic Gear gleams from the Enchanter!',
  relic: 'An Ancient Relic has been unearthed from the deep crystal!',
}
const THRESHOLDS = [100, 250, 400]
const floorCount = (s) => {
  let n = 0
  for (let i = 0; i < W * SURFACE; i++) if (s.tiles[i] === 'floor' || s.tiles[i] === 'moss') n++
  return n
}
function notice(s) {
  const n = (s.notes ??= { firsts: {}, wealth: 0, marked: 0, serial: s.serial, made: {}, baseFloor: floorCount(s) })
  for (const it of s.items) {
    const k = Number(it.id.slice(1))
    if (k <= n.serial) continue
    n.made[it.kind] = (n.made[it.kind] ?? 0) + 1
    if (FIRSTS[it.kind] && !n.firsts[it.kind]) {
      n.firsts[it.kind] = s.t
      chronicle(s, FIRSTS[it.kind], 'milestone')
    }
  }
  n.serial = s.serial
  const w = wealth(s)
  for (const at of THRESHOLDS) if (n.wealth < at && w >= at) chronicle(s, `Wealth passes ${at}.`, 'milestone')
  n.wealth = Math.max(n.wealth, w)
  const marked = s.marks.reduce((a, b) => a + b, 0)
  if (n.marked > 0 && marked === 0) chronicle(s, 'Every marked rock is dug out.', 'milestone')
  n.marked = marked
}
function story(s) {
  const n = s.notes ?? { made: {}, baseFloor: floorCount(s) }
  const count = (kind) => s.log.filter((l) => l.kind === kind).length
  return {
    day: Math.min(dayOf(s.t), GOAL.days),
    wealth: wealth(s),
    dwarves: s.dwarves.map((d) => ({ name: d.name, dead: d.dead, revisions: d.history.filter((h) => !h.failed).length, color: d.color, beard: d.beard })),
    dug: Math.max(0, floorCount(s) - n.baseFloor),
    made: n.made,
    built: s.stations.filter((st) => st.built).length,
    slain: count('fight'),
    rewrites: s.dwarves.reduce((a, d) => a + d.history.filter((h) => !h.failed).length, 0),
    spoken: count('overseer'),
    moments: s.log.filter((l) => ['milestone', 'build', 'arrival', 'death', 'routine', 'danger'].includes(l.kind)).slice(-7),
  }
}

// --- views ----------------------------------------------------------------------------------------------
const pending = () => new Set(mind.scheduler.pending().map((p) => p.key.split(':')[1]))
function view(since) {
  const thinking = pending()
  const obs = codingStreamOf(s, 18)
  return {
    t: s.t, day: dayOf(s.t), hour: hourOf(s.t), night: isNight(s.t), paused, speed, offline: mind.offline,
    wealth: wealth(s), goal: GOAL, stock: stockOf(s), plan: s.plan, end: s.end, W, H, version: s.version,
    seed: s.seed, costs: NEEDS, values: VALUE, recipes: RECIPES, migrants: MIGRANTS, did: s.did ?? {},
    marked: s.marks.reduce((a, b) => a + b, 0), orders: s.orders.map((o) => o.text),
    story: s.end ? story(s) : null,
    map: since === s.version ? null : { tiles: s.tiles, seen: s.seen, marks: s.marks },
    ripe: s.ripe.flatMap((r, i) => (r ? [i] : [])),
    stockpile: s.stockpile,
    items: s.items.map((it) => [it.id, it.kind, it.x, it.y, it.holder ? 1 : 0]),
    stations: s.stations.map(({ id, kind, x, y, built, ammo }) => ({ id, kind, x, y, built, ammo: ammo ?? null })),
    crawlers: s.crawlers.map(({ id, kind, x, y, health, maxHealth }) => ({ id, kind: kind ?? 'crawler', x, y, health, maxHealth: maxHealth ?? 6 })),
    signals: (s.signals ?? []).filter((sig) => s.t - sig.t <= 120),
    bolts: (s.bolts ?? []).filter((b) => s.t - b.t <= 8),
    popups: (s.popups ?? []).filter((p) => s.t - p.t <= 10),
    bondEvents: (s.bondEvents ?? []).filter((e) => s.t - e.t <= 12),
    locks: obs.locks,
    bottleneck: obs.bottleneck,
    bottlenecks: obs.bottlenecks,
    board: obs.board,
    codingStream: obs.events,
    activeCoders: obs.activeCoders,
    lineages: obs.lineages,
    telemetry: obs.telemetry,
    knowledge: obs.knowledge,
    unstableTiles: unstableTilesSnapshot(s),
    floodTiles: floodTilesSnapshot(s),
    steamVents: (s.steamVents ?? []).filter((v) => v.until > s.t),
    maxRoofStress: maxRoofStress(s),
    caveIns: s.caveIns ?? 0,
    merchant: s.merchant?.active
      ? {
          id: s.merchant.id,
          name: s.merchant.name,
          title: s.merchant.title,
          day: s.merchant.day,
          greeting: s.merchant.greeting,
          wares: s.merchant.wares,
          offers: s.merchant.offers,
          x: s.merchant.x,
          y: s.merchant.y,
          hoursLeft: Math.max(0, Math.ceil((s.merchant.departAt - s.t) / HOUR)),
          history: (s.merchant.history ?? []).slice(-6),
        }
      : null,
    dilemma: s.dilemma ?? null,
    scrolls: (s.scrolls ?? []).slice(-6),
    tinker: mind.telemetry ? mind.telemetry() : null,
    dwarves: s.dwarves.map((d) => {
      const lc = liveCoderStatusOf(s, d.id)
      const lockKeys = locksOfDwarf(s, d.id)
      return {
        id: d.id, name: d.name, trait: d.trait, color: d.color, beard: d.beard, x: d.x, y: d.y, dead: d.dead,
        orders: d.orders.map((o) => o.text), recipe: d.job?.recipe ?? null,
        hunger: d.hunger, rest: d.rest, mood: d.mood, health: d.health, carrying: d.carrying?.kind ?? null,
        aleBuff: Boolean(d.aleUntil && s.t < d.aleUntil),
        guild: guildRoleOf(d),
        doing: d.job ? (d.job.confused ? 'confused' : d.job.do) : d.pondering ? 'ponder' : 'idle',
        working: !!d.job && !d.job.path?.length,
        progress: d.job && !d.job.path?.length && d.job.maxWork ? Math.min(1, d.job.work / d.job.maxWork) : null,
        path: d.job?.path?.length ? d.job.path.slice(0, 10).map((i) => [i % W, (i / W) | 0]) : null,
        target: d.job?.tile ?? null,
        said: d.said?.text ?? null,
        pondering: d.pondering?.question ?? null,
        writing: !!d.writing,
        liveCoding: Boolean(lc.active),
        liveCodingStage: lc.stage,
        liveCodingReason: lc.lastReason,
        liveCodingCount: lc.acceptedSyntheses,
        lockKeys,
        lineage: d.lineage ?? null,
        mentorPartner: mentorPartnerSummary(s, d),
        thinking: thinking.has(d.id) || !!d.writing || !!lc.active,
        revisions: d.history.filter((h) => !h.failed).length,
      }
    }),
    log: s.log.slice(-80),
    sounds: s.sounds.filter((x) => x.t > s.t - 8),
  }
}
function dwarfView(id) {
  const d = s.dwarves.find((x) => x.id === id)
  if (!d) return null
  const acceptedRevs = d.history.filter((h) => !h.failed)
  const latestRehearsal = acceptedRevs.at(-1)?.rehearsal ?? d.history.at(-1)?.rehearsal ?? null
  return {
    id: d.id, name: d.name, trait: d.trait, skills: d.skills, orders: [...s.orders, ...d.orders].map((o) => o.text),
    routine: d.routine?.code ?? founders, habits: d.routine?.habits ?? '', founders: !d.routine,
    version: d.routine?.version ?? acceptedRevs.at(-1)?.version ?? 0,
    history: d.history.slice(-14), rehearsal: latestRehearsal,
    report: sentences(d.report, d),
    yesterday: d.yesterday ?? [], thoughts: d.thoughts ?? [], lastError: d.lastError ?? null, writing: !!d.writing, state: d.state,
    signals: (s.signals ?? []).filter((sig) => s.t - sig.t <= 180).slice(-8),
    bonds: bondsOf(s, d),
    guild: guildRoleOf(d),
    lineage: d.lineage ?? null,
    mentorPartner: mentorPartnerSummary(s, d),
  }
}

// --- http -----------------------------------------------------------------------------------------------
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.mjs': 'text/javascript', '.js': 'text/javascript', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }
function asset(url) {
  if (url === '/') return join(root, 'public/index.html')
  if (/^\/[a-z-]+\.(mjs|css)$/.test(url)) return join(root, 'public', url.slice(1))
  if (/^\/three\/(build|examples\/jsm)\/[\w/.-]+\.js$/.test(url) && !url.includes('..')) return join(root, 'node_modules', url.slice(1))
  const font = url.match(/^\/(cinzel|inter)-(400|500|600|700)\.woff2$/)
  if (font) return join(root, 'node_modules/@fontsource', font[1], 'files', `${font[1]}-latin-${font[2]}-normal.woff2`)
}
const body = (req) =>
  new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (c) => (data += c).length > 1e5 && req.destroy())
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {})
      } catch (e) {
        reject(e)
      }
    })
  })
const json = (res, value, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  try {
    if (req.method === 'GET' && url.pathname === '/api/health') {
      const tinker = mind.offline ? { provider: 'off', ok: true, mode: 'offline' } : await probeTinkerHealth()
      return json(res, { ok: true, game: 'emberdeep', port, offline: mind.offline, tinker, telemetry: mind.telemetry ? mind.telemetry() : null })
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      seenAt = Date.now()
      return json(res, view(Number(url.searchParams.get('v'))))
    }
    if (req.method === 'GET' && url.pathname === '/api/coding-stream') {
      seenAt = Date.now()
      const limit = Math.max(1, Math.min(48, Number(url.searchParams.get('limit')) || 24))
      if ((req.headers.accept ?? '').includes('text/event-stream')) {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        })
        res.write(`event: snapshot\ndata: ${JSON.stringify(codingStreamOf(s, limit))}\n\n`)
        const unsubscribe = subscribeCodingStream(s, (ev) => {
          res.write(`event: code\ndata: ${JSON.stringify(ev)}\n\n`)
        })
        const heartbeat = setInterval(() => {
          res.write(`event: state\ndata: ${JSON.stringify(codingStreamOf(s, limit))}\n\n`)
        }, 2500)
        req.on('close', () => {
          clearInterval(heartbeat)
          unsubscribe()
        })
        return
      }
      return json(res, { ok: true, ...codingStreamOf(s, limit) })
    }
    if (req.method === 'GET' && /^\/api\/dwarf\/[^/]+$/.test(url.pathname)) return json(res, dwarfView(url.pathname.split('/').at(-1)))
    if (req.method === 'POST') {
      const input = await body(req)
      const dwarfAction = url.pathname.match(/^\/api\/dwarf\/([^/]+)\/(code|evolve|rollback|live-code|mentor)$/)
      if (dwarfAction) {
        const [, id, act] = dwarfAction
        const d = s.dwarves.find((x) => x.id === id)
        if (!d || d.dead) return json(res, { ok: false, error: 'Dwarf not found.' }, 404)
        if (act === 'mentor') {
          const pair = resolveMentorPair(s, d.id, {
            masterId: input.masterId ?? (input.apprenticeId ? d.id : null),
            apprenticeId: input.apprenticeId ?? (input.masterId ? d.id : null),
          })
          if (!pair.ok) return json(res, { ok: false, error: pair.error }, 400)
          const out = await mentorSession(s, pair.master, pair.apprentice, mind, { auto: false })
          if (out.ok) save()
          return json(res, out, out.ok ? 200 : 400)
        }
        if (act === 'live-code') {
          if (mind.offline) return json(res, { ok: false, error: 'Tinker model is offline.' }, 400)
          const reason = String(input.reason ?? 'manual_live_code').slice(0, 64)
          const prompt = String(input.prompt ?? '').trim().slice(0, 300)
          void triggerLiveCoding(s, d, mind, reason, { detail: prompt || reason, request: prompt, force: true }).catch(() => {})
          return json(res, { ok: true, id: d.id, name: d.name, reason })
        }
        if (act === 'code') {
          const out = await applyHabits(s, d, input.habits, {
            note: input.note,
            order: input.order ?? null,
            dryRun: Boolean(input.dryRun),
          })
          return json(res, out)
        }
        if (act === 'evolve') {
          if (mind.offline) return json(res, { ok: false, error: 'Tinker model is offline.' }, 400)
          const prompt = String(input.prompt ?? '').trim().slice(0, 300)
          if (prompt) {
            d.orders = [...d.orders, { text: prompt, t: s.t }].slice(-4)
            d.unheeded = [...(d.unheeded ?? []), prompt]
          }
          d.writing = null
          const started = rewrite(s, d, mind, URGENT, prompt ? 'order' : 'evolve', prompt || null)
          return json(res, { ok: started, writing: true, id: d.id, name: d.name })
        }
        if (act === 'rollback') {
          const out = rollbackHabits(s, d, input.version ?? null)
          return json(res, out, out.ok ? 200 : 400)
        }
      }
      if (url.pathname === '/api/words') {
        let words = String(input.text ?? '').slice(0, 400).trim()
        if (!words) return json(res, { text: 'Say something.' })
        // Words said from a dwarf's card go to that dwarf unless they name someone else.
        const to = s.dwarves.find((d) => d.id === input.to && !d.dead)
        const named = s.dwarves.some((d) => !d.dead && new RegExp('\\b' + d.name.split(' ')[0] + '\\b', 'i').test(words))
        if (to && !named) words = to.name.split(' ')[0] + ', ' + words
        ;(s.did ??= {}).speak = true
        return json(res, await hear(s, words, mind, Array.isArray(input.cursor) ? input.cursor : null))
      }
      if (url.pathname === '/api/dig') {
        const { x0, y0, x1, y1, on = true } = input
        const marked = markRect(s, x0, y0, x1, y1, on)
        if (marked && on) (s.did ??= {}).dig = true
        return json(res, { marked })
      }
      if (url.pathname === '/api/site') {
        if (!NEEDS[input.kind]) return json(res, { error: 'Choose bed, kitchen, forge, mason, brazier, ballista, tavern, enchanter or pillar.' }, 400)
        const st = placeSite(s, input.kind, input.x, input.y)
        if (st) (s.did ??= {})[input.kind] = true
        return json(res, st ?? { error: 'No open floor there.' })
      }
      if (url.pathname === '/api/dilemma/resolve') {
        const out = resolveDilemma(s, input.optionIndex ?? input.choice ?? 0)
        if (out.ok) save()
        return json(res, out, out.ok ? 200 : 400)
      }
      if (url.pathname === '/api/merchant/barter') {
        const out = await barter(s, input.offer ?? '', mind, { offerId: input.offerId ?? null })
        if (out.ok && out.accepted) {
          if (out.scroll && !mind.offline) {
            for (const d of s.dwarves.filter((x) => !x.dead)) {
              d.unheeded = [...(d.unheeded ?? []), out.scroll]
              d.writing = null
              rewrite(s, d, mind, URGENT, 'order', out.scroll)
            }
          }
          save()
        }
        return json(res, out, out.ok ? 200 : 400)
      }
      if (url.pathname === '/api/clock') {
        if (typeof input.paused === 'boolean') paused = input.paused
        if (SPEEDS.includes(input.speed)) speed = input.speed
        return json(res, { paused, speed })
      }
      if (url.pathname === '/api/new') {
        await mind.scheduler.close()
        lifeOf(s)?.close()
        s = fresh(Number(input.seed) || Math.floor(Math.random() * 1e6))
        mind = createMind()
        awaken(s, mind)
        paused = true
        speed = 1
        return json(res, { ok: true })
      }
      if (url.pathname === '/api/showcase') {
        await mind.scheduler.close()
        lifeOf(s)?.close()
        s = fresh(Number(input.seed) || 42)
        mind = createMind()
        const out = await setupShowcaseHold(s, mind)
        seenAt = Date.now()
        paused = false
        speed = Number(input.speed) && SPEEDS.includes(Number(input.speed)) ? Number(input.speed) : 2
        save()
        return json(res, { ...out, seed: s.seed, paused, speed })
      }
    }
    const path = req.method === 'GET' && asset(url.pathname)
    if (path && existsSync(path)) {
      res.writeHead(200, { 'content-type': mime[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
      return res.end(readFileSync(path))
    }
    res.writeHead(404).end()
  } catch (error) {
    console.error('Emberdeep · ' + (error.stack ?? error))
    json(res, { error: error.message }, 500)
  }
}).listen(port, '127.0.0.1', () => console.log(`Emberdeep · http://127.0.0.1:${port} · backend ${mind.offline ? 'off' : 'tinker (fast + architect)'}`))

for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, async () => {
    clearInterval(timer)
    save()
    lifeOf(s)?.close()
    await mind.scheduler.close().catch(() => {})
    process.exit(0)
  })
