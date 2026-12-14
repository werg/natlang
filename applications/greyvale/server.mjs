import { openMemory } from './memory.mjs'
import { synthesize, closeSpeech } from './speech.mjs'
import { advance, field, council, envision, respond } from './adventure.mjs'
import { initialize } from './life.mjs'
import { minds, admit, balance, spend, setRate } from './vigil.mjs'
import { createServer } from 'node:http'
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, extname } from 'node:path'
import { adventureMind, brain, model } from './mind.mjs'
import { embody, fresh, view, chat, tick, seal, rehearse } from './world.mjs'
import { ranks } from './ranks.mjs'

const root = import.meta.dirname,
  save = join(root, '.save'),
  file = process.env.GREYVALE_SAVE || join(save, 'river.json')
mkdirSync(save, { recursive: true })
const port = Number(process.env.PORT || 4173)
const origin = 'http://127.0.0.1:' + port
const counsel = brain()
const troops = await ranks()
const jobs = new Map()
let state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fresh()
const memories = openMemory(file + '.memory.sqlite')
memories.restore(state)
embody(state)
initialize(state)
const spirit = adventureMind()
let work = null,
  lastWalk = 0
let busy = false,
  consulting = false,
  epoch = 0
function display() {
  const result = view(state)
  const { blue, red } = state.vigil
  for (const a of result.local) {
    const person = state.units.find((u) => u.id === a.id)
    a.waiting = a.thinking && !jobs.has(person.pending.key)
  }
  return {
    ...result,
    busy,
    model,
    ranks: troops.label,
    vigil: { flames: balance(blue), blue: blue.rate, red: red.rate, spent: blue.spent },
  }
}
function saveState(next, bump = true) {
  next.rev = state.rev + Number(bump)
  state = memories.publish(next, (snapshot) => {
    writeFileSync(file + '.tmp', JSON.stringify(snapshot), { mode: 0o600 })
    renameSync(file + '.tmp', file)
  })
}
function schedule(accepted) {
  const live = new Set()
  for (const a of minds(state)) {
    if (!a.pending || state.end) continue
    const { key, input } = a.pending
    live.add(key)
    if (jobs.has(key) || !accepted.includes(a.id)) continue
    const job = {}
    jobs.set(key, job)
    const run = a.frontier ? counsel : troops.think
    run(a, input).then(
      (answer) => {
        job.answer = answer
      },
      (error) => {
        job.error = error
      },
    )
  }
  for (const key of jobs.keys()) if (!live.has(key)) jobs.delete(key)
}
function answers() {
  const ready = new Map()
  for (const [key, job] of jobs) {
    if (job.error) {
      jobs.delete(key)
      throw job.error
    }
    if (job.answer !== undefined) ready.set(key, job.answer)
  }
  return ready
}
const assets = {
  '/': 'adventure.html',
  '/atlas': 'index.html',
  '/adventure.css': 'adventure.css',
  '/chart.mjs': 'chart.mjs',
  '/journey.mjs': 'journey.mjs',
  '/scenery.mjs': 'scenery.mjs',
  '/paths.mjs': 'paths.mjs',
  '/game.mjs': 'game.mjs',
  '/valley.mjs': 'valley.mjs',
  '/style.css': 'style.css',
  '/vale.png': 'vale.png',
  '/mira.png': 'mira.png',
}
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.png': 'image/png',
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
function outside() {
  return { ...field(state), thinking: state.journey.pending?.label, flames: balance(state.vigil.blue) }
}
// In-flight promises live outside the save. Only committed questions can start a model call.
function dispatch() {
  const pending = state.journey.pending
  if (!pending || work) return
  const item = {}
  work = item
  const run = pending.job
    ? pending.job.frontier
      ? spirit(pending.job.input)
      : troops.reply(pending.job.input)
    : envision(state, pending.words, spirit)
  run.then(
    (v) => {
      item.answer = v
    },
    (e) => {
      item.error = e
    },
  )
}
async function journey(input, words) {
  const next = memories.attach(structuredClone(state)),
    j = next.journey
  const completed = work?.answer || work?.error
  if (completed) {
    const pending = j.pending
    delete j.pending
    if (work.error)
      j.journal.push({ who: pending.label, text: 'The thought failed. ' + work.error.message.slice(0, 160) })
    else if (pending.job) respond(next, pending.job, work.answer)
    else if (j.generation === pending.generation) {
      const { plan, code, reply } = work.answer
      Object.assign(j, { plan, code })
      j.journal.push({ who: 'Animus', text: reply })
    }
  }
  if (words) {
    if (j.pending) throw Error('Let the current thought finish first.')
    if (!spend(next.vigil.blue, 2)) throw Error('The Animus needs two Vigil flames.')
    const generation = (j.generation = (j.generation ?? 0) + 1)
    j.plan = []
    delete next.player.walk
    j.journal.push({ who: 'Private', text: words })
    j.pending = { label: 'Animus', words, generation }
  } else {
    const now = performance.now()
    if (input.action?.op === 'say' && input.action.id && j.pending) throw Error('Wait for a reply first.')
    const manual = input.action || input.cancel || input.dx || input.dz
    if (!manual && !input.tick && !completed && j.pending && !field(next).moving) {
      dispatch()
      return outside()
    }
    if (manual || !j.pending || !j.plan.length) {
      const job = await advance(next, {
        ...input,
        seconds: Math.min((now - lastWalk) / 1000, Math.max(0, Number(input.seconds) || 0)),
      })
      lastWalk = now
      if (job) j.pending = { label: job.input.name, job }
    }
  }
  if (input.tick && !next.end) {
    await tick(next, answers(), Math.max(0, 5.5 - (j.walked ?? 0)))
    j.walked = 0
  }
  const accepted = admit(next, jobs)
  saveState(next)
  if (completed) work = null
  schedule(accepted)
  dispatch()
  return outside()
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
    if (/^\/voice\/\d+$/.test(req.url)) {
      const line = state.player.heard.find((v) => v.audio?.id === Number(req.url.slice(7)))
      if (!line?.understood) return send({}, 404)
      const audio = await synthesize(line)
      if (!audio.length) return send({ error: 'Install the local voices.' }, 503)
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' })
      return res.end(audio)
    }
    if (req.url === '/field') return send(outside())
    if ((req.url === '/atlas' || req.url === '/world') && !council(state)) {
      if (req.url === '/atlas') {
        res.writeHead(302, { Location: '/' })
        return res.end()
      }
      return send({ error: 'Return to Mira at Greykeep.' }, 403)
    }
    if (req.url === '/world') return send(display())
    const path = asset(req.url)
    if (!path || !existsSync(path)) return send({}, 404)
    res.setHeader('Content-Type', mime[extname(path)])
    return res.end(readFileSync(path))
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
      if (busy || consulting || rev !== state.rev)
        return send({ error: 'Refresh the scene.', world: outside() }, 409)
      busy = locked = true
      return send(await journey(setting ?? {}, message))
    }
    if (!council(state)) return send({ error: 'Return to Mira at Greykeep.' }, 403)
    if (action === 'rehearse') {
      const [id, scenario] = setting.split(':')
      return send(await rehearse(state, id, scenario))
    }
    if (busy || rev !== state.rev)
      return send({ world: display(), error: 'The campaign changed. Refresh the atlas.' }, 409)
    let next = memories.attach(structuredClone(state))
    if (next.end && action !== 'new') throw Error('The crossing has been decided.')
    if (action === 'chat') {
      if (consulting) return send({ error: 'Mira is still writing.' }, 409)
      if (!spend(next.vigil.blue, 2))
        throw Error('Mira needs two flames. Let the Vigil replenish, then send again.')
      saveState({ ...state, vigil: next.vigil }, false)
      consulting = true
      const generation = epoch
      try {
        await chat(next, message, counsel)
        if (epoch !== generation || state.end) throw Error('This campaign ended.')
        // A conversation never replaces newer simulation state. Recheck presence on seal.
        saveState({ ...state, chat: next.chat, draft: next.draft })
        return send(display())
      } finally {
        consulting = false
      }
    }
    busy = true
    locked = true
    switch (action) {
      case 'rate': {
        const [side, n] = setting.split(':')
        if (!['blue', 'red'].includes(side)) throw Error('Select one of the keeps.')
        setRate(next.vigil[side], Number(n))
        break
      }
      case 'seal':
        seal(next)
        break
      case 'discard':
        next.draft = null
        break
      case 'tick': {
        await tick(next, answers())
        if (next.rev !== state.rev) {
          next.chat = state.chat
          next.draft = state.draft
        }
        break
      }
      case 'new':
        next = fresh()
        epoch++
        work = null
        jobs.clear()
        break
      default:
        throw Error('Unknown action')
    }
    const accepted = next.end ? [] : admit(next, jobs)
    saveState(next)
    schedule(accepted)
    send({ ...display(), busy: false })
  } catch (e) {
    console.error(e.message)
    send(
      {
        world: council(state) ? display() : outside(),
        error: e.message.includes('Astra')
          ? 'Astra is unavailable. Check your Codex connection.'
          : e.message.slice(0, 240),
      },
      422,
    )
  } finally {
    if (locked) busy = false
  }
})
server.listen(port, '127.0.0.1', () => console.log('Greyvale · ' + origin))
for (const event of ['SIGINT', 'SIGTERM'])
  process.once(event, async () => {
    server.close(() => memories.close())
    closeSpeech()
    await troops.close()
  })
