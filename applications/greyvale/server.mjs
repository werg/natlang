import { absorb } from './replies.mjs'
import { startKnowledge, closeKnowledge } from './knowledge.mjs'
import { openMemory } from './memory.mjs'
import { synthesize, closeSpeech } from './speech.mjs'
import { advance, field, council, atYard, authorize, envision, outlook } from './adventure.mjs'
import { initialize } from './life.mjs'
import { createServer } from 'node:http'
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, extname } from 'node:path'
import { embody, fresh, view, chat, seal, rehearse } from './world.mjs'
import { createLife } from './living.mjs'
import { createMinds, frontierTier, localTier, attend, priorityOf, PLAYER, SUGGEST } from './minds.mjs'
import { residents } from './actors.mjs'
import { sight } from './public/valley.mjs'

const root = import.meta.dirname,
  save = join(root, '.save'),
  file = process.env.GREYVALE_SAVE || join(save, 'river.json')
mkdirSync(save, { recursive: true })
const port = Number(process.env.PORT || 4173)
const origin = 'http://127.0.0.1:' + port
console.log('Public knowledge · ' + (await startKnowledge()))
// One scheduler for every model request: the commander's own conversations first, then the people
// in sight, then suggestions, then the story elsewhere, then everyone else when a slot is spare.
const minds = createMinds({ tiers: { frontier: frontierTier(), local: localTier } })
let state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fresh()
const memories = openMemory(file + '.memory.sqlite')
memories.restore(state)
embody(state)
initialize(state)
// The commander's thoughts in flight, by who answers: 'animus', 'mira' or a person's id.
const thoughts = new Map()
let lastWalk = 0,
  busy = false,
  suggesting = null
// Everyone in the valley lives in one live state: their programs run while the clock runs.
const live = (s) =>
  createLife(s, {
    think: (o, input) =>
      minds.run('judgment', input, { tier: o.frontier ? 'frontier' : 'local', priority: priorityOf(s, o), owner: o.id }),
    log: console.error,
  })
let life = live(state)
// The clock runs while a page that wants it running has been heard from recently.
const clock = { running: false, seen: 0, last: performance.now(), stepping: false }
const ticking = setInterval(async () => {
  const now = performance.now(),
    seconds = Math.min(0.5, (now - clock.last) / 1000)
  clock.last = now
  if (clock.stopped || clock.stepping || state.end || !clock.running || now - clock.seen > 8000) return
  clock.stepping = true
  try {
    await life.advance(seconds)
    attend(state, minds)
    suggest()
  } catch (error) {
    console.error('Greyvale · clock · ' + error.message)
  } finally {
    clock.stepping = false
  }
}, 100)
const saving = setInterval(() => saveState(), 5000)
function saveState() {
  life.save()
  state.rev = (state.rev ?? 0) + 1
  memories.publish(state, (snapshot) => {
    writeFileSync(file + '.tmp', JSON.stringify(snapshot), { mode: 0o600 })
    renameSync(file + '.tmp', file)
  })
}
function think(who, label, run, extra = {}) {
  const thought = { label, ...extra }
  thoughts.set(who, thought)
  run().then(
    (answer) => (thought.answer = answer),
    (error) => (thought.error = error),
  )
}
// Suggestions are the frontier model's own idea of what to try next, regenerated when the scene
// changes. They wait behind everything the commander or the people in sight are doing.
const sceneKey = (s) => [s.player.at, s.player.inside, s.t, s.journey.journal.length, council(s)].join('|')
function suggest() {
  const s = state,
    seen = sceneKey(s)
  if (suggesting || s.end || s.journey.suggestedFor === seen) return
  const world = { ...outlook(s), council: council(s) }
  const recent = s.journey.journal.slice(-6).map((l) => l.who + ': ' + l.text)
  const request = minds.run('suggest', { world, recent }, { tier: 'frontier', priority: SUGGEST })
  suggesting = request
  const finish = (result) => {
    if (suggesting !== request) return
    suggesting = null
    if (sceneKey(state) !== seen) return
    state.journey.suggestions = (result?.suggestions ?? []).slice(0, 4)
    state.journey.suggestedFor = seen
  }
  request.then(finish, () => finish(null))
}
const assets = {
  '/': 'adventure.html',
  '/papers.mjs': 'papers.mjs',
  '/bonds.mjs': 'bonds.mjs',
  '/adventure.css': 'adventure.css',
  '/chart.mjs': 'chart.mjs',
  '/journey.mjs': 'journey.mjs',
  '/scenery.mjs': 'scenery.mjs',
  '/paths.mjs': 'paths.mjs',
  '/valley.mjs': 'valley.mjs',
  '/mira.webp': 'mira.webp',
}
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
}
function asset(url) {
  if (['/three.module.min.js', '/three.core.min.js'].includes(url))
    return join(root, 'node_modules/three/build', url.slice(1))
  if (Object.hasOwn(assets, url)) return join(root, 'public', assets[url])
  if (/^\/icons\/[a-z0-9-]+\.svg$/.test(url)) return join(root, 'node_modules/lucide-static', url)
  const font = url.match(/^\/(cinzel|lora|inter)-(400|500|600|700)\.woff2$/)
  if (font)
    return join(
      root,
      'node_modules/@fontsource',
      font[1],
      'files',
      font[1] + '-latin-' + font[2] + '-normal.woff2',
    )
}
// The commander's view: their own observation plus what the people in sight are doing.
function outside() {
  const s = state,
    p = s.player,
    f = field(s)
  const people = f.people.map((b) => {
    const a = residents(s).find((x) => x.id === b.id)
    const line = a && p.heard.filter((v) => v.speaker === a.name && v.understood).at(-1)
    return {
      ...b,
      thinking: !!(a?.thinking || thoughts.has(b.id)),
      doing: a?.doing?.kind ?? null,
      said: line ? { text: line.text, tone: line.tone ?? 'plain', clock: line.clock ?? 0 } : null,
      claiming: a?.doing?.kind === 'claim' ? a.doing.for : null,
    }
  })
  const own = [...thoughts].find(([, t]) => !t.job)
  return {
    ...f,
    people,
    thinking: own?.[1].label,
    asking: [...thoughts].filter(([, t]) => t.job).map(([who]) => who),
    suggesting: !!suggesting,
    suggestions:
      s.journey.suggestedFor === sceneKey(s)
        ? (s.journey.suggestions ?? []).filter((c) =>
            c.mode === 'say'
              ? f.people.some((b) => b.id === c.to)
              : c.mode === 'mira'
                ? f.council
                : c.mode === 'animus',
          )
        : [],
    guide: guide(s),
  }
}
// The opening steps, then the open game.
function guide(s) {
  const j = s.journey,
    steps = [
      [
        () => j.hasWalked || s.player.at !== 'keep',
        'Walk with WASD or click the ground. Mira is beside you.',
      ],
      [() => s.chat.length, 'Choose Counsel with Mira at Greykeep to ask what the valley needs.'],
      [
        () => j.journal.some((l) => l.who === 'Animus'),
        'Ask your Animus to fetch a book at the Listening Arch.',
      ],
      [() => j.lights.length, 'Find a lantern stone and kindle it.'],
      [() => s.t > 2 || s.player.claim, 'At the bridge, claim the bell before the hour ends.'],
    ]
  const step = steps.findIndex(([done]) => !done())
  if (step < 0) return null
  return { text: steps[step][1], step: step + 1, total: steps.length }
}
function askAnimus(next, words, phase) {
  const snapshot = memories.attach(structuredClone(next))
  think(
    'animus',
    'Animus',
    () =>
      envision(
        snapshot,
        words,
        (input) => minds.run(phase, input, { tier: 'frontier', priority: PLAYER }),
        phase,
      ),
    { generation: next.journey.generation },
  )
}
async function journey(input, words) {
  clock.running = !!input.running && !state.end
  clock.seen = performance.now()
  // A quiet poll collects the scene without acting.
  if (
    input.poll &&
    !input.dx &&
    !input.dz &&
    !input.cancel &&
    !input.action &&
    !input.destination &&
    !words &&
    !input.petition &&
    !state.journey.plan.length &&
    ![...thoughts.values()].some((t) => 'answer' in t || t.error)
  )
    return outside()
  const next = state,
    j = next.journey
  const replies = absorb(next, thoughts)
  if (input.petition) {
    authorize(next, 'chat')
    if (replies.waiting('mira')) throw Error('Mira is still thinking.')
    const petition = input.petition
    const draft = memories.attach(structuredClone(next))
    think('mira', 'Mira', async () => {
      await chat(draft, petition, (room) =>
        minds.run('counsel', room, { tier: 'frontier', priority: PLAYER }),
      )
      return { chat: draft.chat, draft: draft.draft }
    })
  } else if (words) {
    if (replies.waiting('animus')) throw Error('The Animus is still thinking.')
    j.generation = (j.generation ?? 0) + 1
    j.plan = []
    delete next.player.walk
    j.journal.push({ who: 'Private', text: words })
    askAnimus(next, words, 'plan')
  } else {
    const now = performance.now()
    const manual = input.action || input.dx || input.dz || input.destination || input.cancel
    const action = manual ? input.action : j.plan[0]
    const pending = ['say', 'pledge', 'release', 'seminar'].includes(action?.op) && replies.waiting(action.id)
    if (pending && manual) throw Error('Wait for their reply first.')
    const job =
      !pending &&
      (await advance(next, {
        ...input,
        seconds: Math.min((now - lastWalk) / 1000, Math.max(0, Number(input.seconds) || 0)),
      }))
    lastWalk = now
    if (job?.phase === 'arrive') askAnimus(next, job.words, job.phase)
    else if (job) {
      const person = residents(next).find((a) => a.id === job.id)
      think(
        job.id,
        job.input.name,
        () =>
          minds.run('converse', job.input, {
            tier: person?.frontier ? 'frontier' : 'local',
            priority: PLAYER,
          }),
        { job },
      )
    }
  }
  replies.published()
  attend(state, minds)
  suggest()
  return outside()
}
// What one person in sight weighed recently: each question, the options and how likely each was.
function why(id) {
  const a = residents(state).find((x) => x.id === id)
  const p = state.player
  if (!a || a.inside !== p.inside || !sight(p, a, state.t, state.weather)) return null
  return { name: a.name, thoughts: (a.thoughts ?? []).slice().reverse() }
}
const server = createServer(async (req, res) => {
  const send = (v, code = 200) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(v))
  }
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  )
  if (req.headers.host !== origin.slice(7)) return send({}, 403)
  if (req.method === 'GET') {
    const rawUrl = typeof req.url === 'string' ? req.url : ''
    if (!rawUrl.startsWith('/') || rawUrl.startsWith('//') || rawUrl.includes('\0')) {
      return send({ error: 'Malformed request URL.' }, 400)
    }
    let parsedUrl
    try {
      parsedUrl = new URL(rawUrl, origin)
    } catch {
      return send({ error: 'Malformed request URL.' }, 400)
    }
    const pathname = parsedUrl.pathname
    try {
      if (/^\/voice\/\d+$/.test(pathname)) {
        const line = state.player.heard.find((v) => v.audio?.id === Number(pathname.slice(7)))
        if (!line?.understood) return send({}, 404)
        const audio = await synthesize(line)
        if (!audio.length) return send({ error: 'Install the local voices.' }, 503)
        res.writeHead(200, { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' })
        return res.end(audio)
      }
      if (pathname === '/field') return send(outside())
      if (pathname.startsWith('/why/')) {
        let targetId
        try {
          targetId = decodeURIComponent(pathname.slice(5))
        } catch {
          return send({ error: 'Malformed request URL.' }, 400)
        }
        if (!targetId || targetId.includes('/') || targetId.includes('\0')) {
          return send({ error: 'Malformed request URL.' }, 400)
        }
        const found = why(targetId)
        return found ? send(found) : send({ error: 'They are out of sight.' }, 404)
      }
      if (pathname === '/roll') {
        if (!atYard(state)) return send({ error: 'Read the roll at the parade yard.' }, 403)
        const { local, books, workshops, chronicle, gold, food, levy } = view(state)
        return send({ local, books, workshops, chronicle, gold, food, levy })
      }
      const path = asset(pathname)
      if (!path || !existsSync(path)) return send({}, 404)
      res.setHeader('Content-Type', mime[extname(path)])
      return res.end(readFileSync(path))
    } catch (e) {
      console.error('Greyvale · GET · ' + (e instanceof Error ? e.message : String(e)))
      return send({ error: 'Malformed request.' }, 400)
    }
  }
  if (
    req.method !== 'POST' ||
    req.url !== '/play' ||
    req.headers.origin !== origin ||
    req.headers['content-type'] !== 'application/json'
  )
    return send({}, 403)
  let locked = false
  try {
    let raw = ''
    for await (const part of req) raw += part
    const { rev, action, message, setting } = JSON.parse(raw)
    if (action === 'journey') {
      if (busy) return send({ error: 'Refresh the scene.', world: outside() }, 409)
      busy = locked = true
      return send(await journey(setting ?? {}, message))
    }
    authorize(state, action)
    if (busy) return send({ error: 'Look again in a moment.', world: outside() }, 409)
    if (action === 'rehearse') {
      const [id, scenario] = setting.split(':')
      return send(await rehearse(state, id, scenario))
    }
    if (thoughts.has('mira') && action !== 'new') throw Error('Let the ink dry first.')
    busy = locked = true
    switch (action) {
      case 'seal':
        seal(state)
        break
      case 'discard':
        state.draft = null
        break
      case 'new':
        await life.close()
        state = memories.attach(fresh())
        life = live(state)
        suggesting = null
        thoughts.clear()
        break
      default:
        throw Error('Unknown action')
    }
    saveState()
    attend(state, minds)
    send(outside())
  } catch (e) {
    console.error(e.message)
    send(
      {
        world: outside(),
        error: e.message.startsWith('codex-cli-failed')
          ? 'Astra is unavailable. Check your Codex sign-in.'
          : e.message.slice(0, 240),
      },
      422,
    )
  } finally {
    if (locked) busy = false
  }
})
server.listen(port, '127.0.0.1', () => console.log('Greyvale · ' + origin))
let stopping
async function stop() {
  if (stopping) return
  stopping = true
  clock.stopped = true
  clearInterval(ticking)
  clearInterval(saving)
  server.close()
  // Let a clock step under way finish before anything it uses is closed.
  for (let n = 0; clock.stepping && n < 100; n++) await new Promise((resolve) => setTimeout(resolve, 20))
  saveState()
  await life.close()
  closeSpeech()
  closeKnowledge()
  await minds.close()
  memories.close()
  process.exit(0)
}
for (const event of ['SIGINT', 'SIGTERM']) process.once(event, stop)
