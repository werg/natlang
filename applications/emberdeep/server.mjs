// Emberdeep's server: advances the hold four ticks a second, runs the dwarves' minds between ticks,
// and serves the client. The client only draws and sends the overseer's words and marks.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fresh, tick, wealth, stockOf, dayOf, hourOf, isNight, markRect, placeSite, GOAL, W, H, NEEDS } from './world.mjs'
import { createMind, live, hear, awaken, sentences } from './hold.mjs'
import { founders } from './routine.mjs'

const root = import.meta.dirname
const saveDir = join(root, '.save')
const file = process.env.EMBERDEEP_SAVE || join(saveDir, 'hold.json')
mkdirSync(saveDir, { recursive: true })
const port = Number(process.env.PORT || 4174)

let s = existsSync(file) && !process.env.EMBERDEEP_NEW ? JSON.parse(readFileSync(file, 'utf8')) : fresh(Number(process.env.EMBERDEEP_SEED || 7))
let mind = createMind()
let paused = false,
  speed = 1,
  busy = false
awaken(s, mind)

function save() {
  writeFileSync(file + '.tmp', JSON.stringify(s))
  renameSync(file + '.tmp', file)
}
async function step() {
  if (busy || paused || s.end) return
  busy = true
  try {
    for (let k = 0; k < speed; k++) {
      tick(s)
      await live(s, mind)
      if (s.t % 360 === 90) save()
    }
  } catch (error) {
    console.error('Emberdeep · ' + (error.stack ?? error))
  } finally {
    busy = false
  }
}
setInterval(step, 250)

// --- views ----------------------------------------------------------------------------------------------
const pending = () => new Set(mind.scheduler.pending().map((p) => p.key.split(':')[1]))
function view(since) {
  const thinking = pending()
  return {
    t: s.t, day: dayOf(s.t), hour: hourOf(s.t), night: isNight(s.t), paused, speed, offline: mind.offline,
    wealth: wealth(s), goal: GOAL, stock: stockOf(s), plan: s.plan, end: s.end, W, H, version: s.version,
    map: since === s.version ? null : { tiles: s.tiles, seen: s.seen, marks: s.marks },
    ripe: s.ripe.flatMap((r, i) => (r ? [i] : [])),
    stockpile: s.stockpile,
    items: s.items.map((it) => [it.id, it.kind, it.x, it.y, it.holder ? 1 : 0]),
    stations: s.stations.map(({ id, kind, x, y, built }) => ({ id, kind, x, y, built })),
    crawlers: s.crawlers.map(({ id, x, y, health }) => ({ id, x, y, health })),
    dwarves: s.dwarves.map((d) => ({
      id: d.id, name: d.name, trait: d.trait, color: d.color, beard: d.beard, x: d.x, y: d.y, dead: d.dead,
      hunger: d.hunger, rest: d.rest, mood: d.mood, health: d.health, carrying: d.carrying?.kind ?? null,
      doing: d.job ? (d.job.confused ? 'confused' : d.job.do) : d.pondering ? 'ponder' : 'idle',
      working: !!d.job && !d.job.path?.length,
      target: d.job?.tile ?? null,
      said: d.said?.text ?? null,
      pondering: d.pondering?.question ?? null,
      writing: !!d.writing, thinking: thinking.has(d.id) || !!d.writing,
      revisions: d.history.filter((h) => !h.failed).length,
    })),
    log: s.log.slice(-40),
    sounds: s.sounds.filter((x) => x.t > s.t - 8),
  }
}
function dwarfView(id) {
  const d = s.dwarves.find((x) => x.id === id)
  if (!d) return null
  return {
    id: d.id, name: d.name, trait: d.trait, skills: d.skills, orders: [...s.orders, ...d.orders].map((o) => o.text),
    routine: d.routine?.code ?? founders, habits: d.routine?.habits ?? '', founders: !d.routine, history: d.history.slice(-8), report: sentences(d.report, d),
    yesterday: d.yesterday ?? [], thoughts: d.thoughts ?? [], lastError: d.lastError ?? null, writing: !!d.writing, state: d.state,
  }
}

// --- http -----------------------------------------------------------------------------------------------
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.mjs': 'text/javascript', '.js': 'text/javascript', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }
function asset(url) {
  if (url === '/') return join(root, 'public/index.html')
  if (/^\/[a-z-]+\.(mjs|css)$/.test(url)) return join(root, 'public', url.slice(1))
  if (/^\/three\/(build|examples\/jsm)\/[\w/.-]+\.js$/.test(url) && !url.includes('..')) return join(root, 'node_modules', url.slice(1))
  const font = url.match(/^\/(cinzel|inter)-(400|600|700)\.woff2$/)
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
    if (req.method === 'GET' && url.pathname === '/api/state') return json(res, view(Number(url.searchParams.get('v'))))
    if (req.method === 'GET' && url.pathname.startsWith('/api/dwarf/')) return json(res, dwarfView(url.pathname.split('/').at(-1)))
    if (req.method === 'POST') {
      const input = await body(req)
      if (url.pathname === '/api/words') {
        const words = String(input.text ?? '').slice(0, 400).trim()
        if (!words) return json(res, { text: 'Say something.' })
        return json(res, await hear(s, words, mind, Array.isArray(input.cursor) ? input.cursor : null))
      }
      if (url.pathname === '/api/dig') {
        const { x0, y0, x1, y1, on = true } = input
        return json(res, { marked: markRect(s, x0, y0, x1, y1, on) })
      }
      if (url.pathname === '/api/site') {
        if (!NEEDS[input.kind]) return json(res, { error: 'Choose bed, kitchen, forge or mason.' }, 400)
        const st = placeSite(s, input.kind, input.x, input.y)
        return json(res, st ?? { error: 'No open floor there.' })
      }
      if (url.pathname === '/api/clock') {
        if (typeof input.paused === 'boolean') paused = input.paused
        if ([1, 2, 4].includes(input.speed)) speed = input.speed
        return json(res, { paused, speed })
      }
      if (url.pathname === '/api/new') {
        await mind.scheduler.close()
        s = fresh(Number(input.seed) || Math.floor(Math.random() * 1e6))
        mind = createMind()
        awaken(s, mind)
        return json(res, { ok: true })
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
}).listen(port, '127.0.0.1', () => console.log(`Emberdeep · http://127.0.0.1:${port} · model ${mind.offline ? 'off' : process.env.EMBERDEEP_PROFILE || 'lfm-latest-gguf'}`))

for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, async () => {
    save()
    await mind.scheduler.close().catch(() => {})
    process.exit(0)
  })
