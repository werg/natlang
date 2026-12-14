// Republic of Tiny Machines: the browser side. Polls /state at 10 Hz, draws the bench every frame, and sends
// the First Hand's actions to /act. Nothing here decides anything for a machine: it shows recorded state and
// tells the story of the chapter (title, hints, beats, payoffs, the end card) from it.
import { createScene } from './scene.js'
import { makeCrazing } from './figures.js'
import { renderBook, resetBook, clearEditionCache, who, clock, glyphs, lessonText, sentence } from './notebook.js'

const $ = (id) => document.getElementById(id)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const REACH = 12
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/[\s,;:]+\S*$/, '') + '…' : s)
const TAP_LONG = 0.28 // seconds: a held tap longer than this is a dash
const SPEEDS = [1, 2, 4]

const prefersReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const saved = JSON.parse(localStorage.getItem('tiny-ui') || '{}')

const store = {
  state: null, recv: 0, accel: {}, history: {}, events: new Map(), signals: new Map(),
  hover: null, speaking: false, listener: null, pointing: [], focus: null, speakingNow: new Set(),
  pattern: '', by: 'sound', hc: !!saved.hc, reduced: saved.reduced ?? prefersReduced,
  glass: { signal: null, listener: null, needle: null, span: null },
  book: { id: null, tab: 'now', n: null, diff: true, loaded: null },
  crazing: makeCrazing(11), fx: [], perk: 0, youTag: true,
  sincePoll() {
    if (!this.state || this.state.paused) return 0
    return Math.min(0.35, (performance.now() - this.recv) / 1000) * this.state.speed
  },
  tNow() { return this.state ? this.state.t + this.sincePoll() : 0 },
  allSignals() { return [...this.signals.values()] },
  eventList() { return [...this.events.values()] },
  eventsBetween(a, b) { return this.eventList().filter((e) => e.t >= a && e.t <= b) },
}
window.__tiny = store // for the console

const scene = createScene($('bench'), store)
window.__scene = scene

// What the player has done and seen this chapter: drives the hints and beats. Reset with the chapter.
let progress = freshProgress()
function freshProgress() {
  return { opened: false, spoke: new Set(), met: false, metAt: null, rewrites: 0, rewriteAt: null, inspected: false,
    tackAt: null, beats: new Set(), dismissed: new Set(), endShown: null, firstLessonAt: null, startedAt: null, handMoved: false, firstSpokeAt: null }
}

// ------------------------------------------------------------------ talking to the server
let legacy = false // an older server without the click-to-move action: steer from here
let steerTo = null
async function act(a) {
  try {
    const r = await fetch('/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) })
    const j = await r.json()
    if (j.error && a.kind === 'goto' && /Unknown action/.test(j.error)) { legacy = true; steerTo = a.x; return j }
    if (j.error) note('hand', j.error, 'warn')
    poll(true)
    return j
  } catch (e) {
    beat('The bench did not answer.', e.message)
  }
}
function go(x) {
  store.youTag = false
  progress.handMoved = true
  if (legacy) steerTo = x
  else act({ kind: 'goto', x })
}
setInterval(() => {
  if (!legacy || steerTo == null || !store.state) return
  const hand = handBody()
  const dx = steerTo - hand.x
  if (Math.abs(dx) < 0.8) { steerTo = null; act({ kind: 'drive', v: 0 }) } else act({ kind: 'drive', v: Math.sign(dx) * Math.min(30, Math.max(4, Math.sqrt(90 * Math.abs(dx)))) })
}, 120)

let polling = null, seenN = 0, lost = false
async function poll(now = false) {
  if (now) clearTimeout(polling)
  try {
    const r = await fetch('/state', { cache: 'no-store' })
    apply(await r.json())
    if (lost) { lost = false; beat('The bench is back.') }
  } catch (e) {
    if (!lost) { lost = true; beat('Lost the bench; trying again…') }
  }
  clearTimeout(polling)
  polling = setTimeout(poll, 100)
}

function reset() {
  store.events.clear()
  store.signals.clear()
  store.history = {}
  store.accel = {}
  store.fx = []
  store.glass = { signal: null, listener: null, needle: null, span: null }
  seenN = 0
  seenLessons.clear()
  delivered = null
  clearEditionCache()
  resetBook()
  closeTalk()
  closeBook()
  for (const el of bubbleEls.values()) el.remove()
  bubbleEls.clear()
  $('notes').replaceChildren()
  progress = freshProgress()
  store.youTag = true
  $('end').hidden = true
}

// The view as an older server sends it lacks the chapter; derive the little that is needed.
function storyOf(st) {
  return st.story ?? { goal: 12, started: !st.paused || st.t > 0, outcome: null, delivered: st.ledger.delivered, byWick: st.ledger.byWick, carried: {} }
}

const seenLessons = new Set()
let delivered = null
function apply(st) {
  const prev = store.state
  if (prev && st.t < prev.t - 0.5) reset()
  if (prev && st.t > prev.t) for (const b of st.bodies) {
    const p = prev.bodies.find((x) => x.id === b.id)
    if (p) store.accel[b.id] = (b.v - p.v) / (st.t - prev.t)
  }
  st.story = storyOf(st)
  store.state = st
  store.recv = performance.now()
  for (const b of st.bodies) {
    const h = (store.history[b.id] ??= [])
    if (!h.length || h.at(-1).t < st.t) h.push({ t: st.t, x: b.x, v: b.v, thinking: b.thinking?.kind ?? null })
    while (h.length && h[0].t < st.t - 240) h.shift()
  }
  for (const s of st.signals) store.signals.set(s.id, s)
  const first = !prev
  const fresh = []
  for (const e of st.events) if (!store.events.has(e.n)) { store.events.set(e.n, e); if (e.n > seenN) fresh.push(e) }
  if (store.events.size > 3000) for (const n of [...store.events.keys()].slice(0, 500)) store.events.delete(n)
  seenN = Math.max(seenN, ...st.events.map((e) => e.n), 0)
  // Announce only what just happened: a first load or a restart does not replay old news.
  for (const e of fresh) if (!first && e.t >= st.t - 3) announce(e)
  for (const l of st.lessons) {
    const key = `${l.t}|${l.to}|${l.from}`
    if (seenLessons.has(key)) continue
    seenLessons.add(key)
    if (!first) learned(l)
  }
  const d = st.story.delivered
  if (delivered != null && d > delivered) arrived(d - delivered)
  delivered = d
  hud()
  story()
  if (!$('book').hidden) renderBook(store, $('book'), { onClose: closeBook })
}

// ------------------------------------------------------------------ payoffs: notes anchored in the world
function note(id, html, cls = '', ms = 5200) {
  const el = document.createElement('div')
  el.className = 'note ' + cls
  el.innerHTML = html
  el.dataset.id = id
  el.dataset.until = performance.now() + ms
  $('notes').append(el)
  const mine = [...$('notes').children].filter((n) => n.dataset.id === id)
  if (mine.length > 2) mine[0].remove()
  return el
}
function learned(l) {
  const st = store.state
  const from = who(st, l.from)
  store.fx.push({ kind: 'glow', id: l.to, t0: performance.now(), dur: 2600 })
  progress.firstLessonAt ??= st.t
  const words = lessonText(l, 150)
  note(l.to, `<b>${esc(who(st, l.to))} learned</b> from ${esc(from)}: <span class="say">${esc(words)}</span>`, '', 7500)
}
function announce(e) {
  const st = store.state
  const N = (id) => esc(who(st, id))
  if (e.kind === 'install' && e.edition > 1) {
    progress.rewrites++
    progress.rewriteAt ??= st.t
    store.fx.push({ kind: 'gear', id: e.body, t0: performance.now(), dur: 2800 })
    note(e.body, `<b>${N(e.body)} rewrote its own code</b> (version ${e.edition})${e.summary ? `: <span class="say">${esc(clip(e.summary, 140))}</span>` : ''}`, 'rewrite', 7500)
  } else if (e.kind === 'controller-failed') note(e.body, `<b>${N(e.body)}’s new code broke.</b> It went back to the version before.`, 'warn', 6000)
  else if (e.kind === 'refused' && e.body === 'hand') note('hand', esc(e.reason.replace(/^Drive up/, 'Move up')), 'warn', 3600)
  else if (e.kind === 'tie') note('hand', `Tied the ${esc(e.object === 'silk' ? 'red silk' : 'brass ring')} onto ${N(e.to)}.`, '', 3600)
  else if (e.kind === 'build') note('hand', e.what === 'notch' ? 'Built a passing notch in the ruler.' : 'Built a wick: water now creeps along the thread to the seedling.', '', 5000)
  else if (e.kind === 'arrive') {
    progress.tackAt = st.t
    beat(`A stranger arrives: ${N(e.body)}.`, 'Nobody taught it anything.', 6500)
  }
  if (e.kind === 'say') $('sr-speech').textContent = `${who(st, e.from)} to ${who(st, e.to)}: ${e.text}`
}
function arrived(n) {
  store.fx.push({ kind: 'splash', t0: performance.now(), dur: 900 })
  store.perk = performance.now()
  const s = store.state.story
  if (s.delivered >= s.goal / 2 && s.delivered - n < s.goal / 2) beat('Halfway there.', 'The seedling lifts its leaves.', 4500)
  popTally = s.delivered
}

// ------------------------------------------------------------------ story beats: one caption at a time
let beatTimer = null
function beat(text, small = '', ms = 5200) {
  const el = $('beat')
  el.innerHTML = `${esc(text)}${small ? `<small>${esc(small)}</small>` : ''}`
  el.classList.remove('gone')
  clearTimeout(beatTimer)
  beatTimer = setTimeout(() => el.classList.add('gone'), ms)
}
const once = (key, f) => { if (!progress.beats.has(key)) { progress.beats.add(key); f() } }

function story() {
  const st = store.state
  const s = st.story
  const carriers = st.bodies.filter((b) => b.kind === 'carrier')
  if (s.started && !st.paused) progress.startedAt ??= st.t
  if (progress.startedAt != null && st.t - progress.startedAt < 8) once('open', () => beat('Pip carries water to the seedling. Nacre heads back to the well for more.', '', 6000))
  // The meeting: two carriers stopped face to face on the ruler.
  const [a, b] = [carriers.find((x) => x.id === 'pip'), carriers.find((x) => x.id === 'nacre')]
  if (!progress.met && a && b && a.on === 'ruler' && b.on === 'ruler' && Math.abs(a.x - b.x) < 45 && Math.abs(a.v) < 3 && Math.abs(b.v) < 3) {
    progress.met = true
    progress.metAt = st.t
    once('meet', () => beat('They meet on the ruler. There is room for one.', 'Neither knows who should go first.', 6500))
  }
  if (st.bed.moisture <= 1 && s.started && !s.outcome) once('dry', () => beat('The soil is drying out.', 'The seedling needs a drop every twenty seconds.', 5500))
  if (s.outcome && progress.endShown !== `${s.outcome}@${s.at}`) {
    progress.endShown = `${s.outcome}@${s.at}`
    endCard()
  }
}

// ------------------------------------------------------------------ hints: one at a time, gone once done
function currentHint() {
  const st = store.state
  if (!st || !$('title').hidden || !$('end').hidden || !$('menu').hidden || !$('help').hidden) return null
  const s = st.story
  if (s.outcome) return null
  const t = st.t
  const carriers = st.bodies.filter((b) => b.kind === 'carrier')
  const lessonsTo = (id) => st.lessons.filter((l) => l.to === id).length + (st.minds[id]?.lessons?.length ?? 0)
  if (!s.started) return { text: 'Start the clock to let the machines work.', at: 'pause' }
  if (!$('book').hidden) return null
  const stuck = carriers.find((c) => c.on === 'ruler' && Math.abs(c.v) < 3) ?? carriers[0]
  if (!progress.opened && (progress.met || t - (progress.startedAt ?? 0) > 16) && stuck) return { text: `Click ${stuck.name} to talk to it.`, at: stuck.id }
  if (store.speaking) return progress.spoke.size ? null : { text: 'While you type, click Nacre or a cup to point at it.', at: 'talk' }
  const first = carriers.find((c) => c.id === progress.firstListener)
  if (first && t - progress.firstSpokeAt < 9 && !lessonsTo(first.id)) return { text: `${first.name} is thinking it over. Its key turns while it thinks.`, at: first.id }
  const founders = carriers.filter((c) => c.id === 'pip' || c.id === 'nacre')
  const untaught = founders.find((c) => !progress.spoke.has(c.id) && !lessonsTo(c.id))
  if (progress.spoke.size && untaught && founders.some((c) => lessonsTo(c.id) || progress.spoke.has(c.id))) return { text: `${untaught.name} needs to know too.`, at: untaught.id }
  const writing = carriers.find((c) => c.thinking?.kind === 'author')
  if (!progress.rewrites && writing) return { text: `${writing.name} is rewriting its own code from what it learned.`, at: writing.id }
  if (progress.rewrites && !progress.inspected && t - progress.rewriteAt < 25) {
    const c = carriers.find((x) => (st.minds[x.id]?.editions?.length ?? 0) > 1) ?? carriers[0]
    return { text: `Double-click ${c.name} to read the code it wrote.`, at: c.id }
  }
  const tack = carriers.find((c) => c.id === 'tack')
  if (tack && progress.tackAt != null && t - progress.tackAt > 6 && t - progress.tackAt < 22 && !lessonsTo('tack')) return { text: 'Will they teach Tack? You could, too.', at: 'tack' }
  return null
}
let hintKey = ''
function placeHint(flow) {
  const h = currentHint()
  const el = $('hint')
  if (!h) { el.hidden = true; hintKey = ''; $('pause').classList.remove('beckon'); return }
  const key = h.text
  if (key !== hintKey) { el.querySelector('.hint-text').textContent = h.text; hintKey = key; el.hidden = false }
  $('pause').classList.toggle('beckon', h.at === 'pause')
  let target
  if (h.at === 'pause') { const r = $('pause').getBoundingClientRect(); target = { x: r.left + r.width / 2, y: r.bottom + 4, below: true } }
  else if (h.at === 'talk') { const r = $('talk').getBoundingClientRect(); target = { x: r.left + r.width / 2, y: r.top - 6, card: true } }
  else { const a = scene.anchor(h.at); if (!a) { el.hidden = true; return } target = { x: a.x, y: a.top - 30 } }
  const w = el.offsetWidth, hh = el.offsetHeight
  let x, y
  if (target.below) { x = target.x - w + 30; y = target.y + 48 }
  else if (target.card) { x = target.x - w / 2; y = target.y - hh - 8 }
  else { x = target.x - w / 2 + 40; y = target.y - hh - 70 }
  x = Math.max(12, Math.min(innerWidth - w - 12, x))
  y = Math.max(78, Math.min(innerHeight - hh - 12, y))
  // above whatever the world is already saying there
  for (let i = 0, o; i < 12 && flow && (o = flow.overlaps({ x, y, w, h: hh })); i++) y = o.y - hh - 26
  y = Math.max(78, y)
  el.style.left = x + 'px'
  el.style.top = y + 'px'
  const path = el.querySelector('path')
  if (target.card) { path.setAttribute('d', ''); return }
  const sx = target.below ? w - 40 : Math.max(16, Math.min(w - 16, target.x - x)), sy = target.below ? 0 : hh
  const ex = target.x - x, ey = target.y - y
  // no arrow through other notes: the hint then simply sits above what it means
  let crosses = false
  for (let i = 1; i < 12 && flow && !crosses; i++) {
    const f = i / 12, px = x + sx + (ex - sx) * f, py = y + sy + (ey - sy) * f
    crosses = !!flow.overlaps({ x: px - 1, y: py - 1, w: 2, h: 2 })
  }
  if (crosses) { path.setAttribute('d', ''); return }
  const mx = (sx + ex) / 2 + (target.below ? -30 : 30), my = (sy + ey) / 2
  path.setAttribute('d', `M${sx},${sy + (target.below ? -2 : 4)} Q${mx},${my} ${ex},${ey}`)
}

// ------------------------------------------------------------------ the HUD: objective tag and clock plaque
let popTally = null
function hud() {
  const st = store.state
  const s = st.story
  const goal = s.goal ?? 12
  const n = s.delivered
  const sig = `${n}/${goal}/${s.outcome}`
  if ($('tally').dataset.sig !== sig) {
    $('tally').dataset.sig = sig
    const drop = '<svg viewBox="0 0 13 17" aria-hidden="true"><path d="M6.5 1.2C5 4.6 1.6 7.6 1.6 11a4.9 4.9 0 0 0 9.8 0c0-3.4-3.4-6.4-4.9-9.8z"/></svg>'
    $('tally').innerHTML = Array.from({ length: goal }, (_, i) => `<span class="d${i < n ? ' full' : ''}${popTally && i === Math.min(n, goal) - 1 ? ' pop' : ''}">${drop}</span>`).join('') + `<span class="count">${Math.min(n, goal)} of ${goal}</span>`
    $('tally').setAttribute('aria-label', `${n} of ${goal} drops delivered to the seedling`)
    $('goal-text').textContent = s.outcome === 'won' ? 'The seedling is drinking' : s.outcome === 'lost' ? 'The seedling dried out' : 'Get water to the seedling'
    $('goal').classList.toggle('done', s.outcome === 'won')
    popTally = null
  }
  const pb = $('pause')
  pb.setAttribute('aria-pressed', String(st.paused))
  pb.title = st.paused ? 'Start the clock (P)' : 'Stop the clock (P)'
  pb.querySelector('.sr').textContent = st.paused ? 'Start the clock' : 'Stop the clock'
  for (const b of document.querySelectorAll('[data-speed]')) b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === st.speed))
  $('lane').hidden = st.model
  $('title-lane').hidden = st.model
}

// ------------------------------------------------------------------ speech bubbles and the shared placer
const bubbleEls = new Map()
const life = (text) => Math.min(12, 3.2 + text.length * 0.055)
function bubbles(t) {
  const st = store.state
  const live = new Map()
  // The latest line of each speaker, while it lasts.
  for (const l of st.speech) {
    if (l.t > t + 0.2 || t - l.t > life(l.text)) continue
    live.set(l.from, l)
  }
  store.speakingNow = new Set(live.keys())
  const keep = new Set()
  for (const l of live.values()) {
    const key = `${l.t}|${l.from}|${l.text}`
    keep.add(key)
    let el = bubbleEls.get(key)
    if (!el) {
      el = document.createElement('div')
      el.className = 'bubble enter' + (l.from === 'hand' ? ' hand' : '')
      const text = l.text.length > 220 ? l.text.slice(0, 217).replace(/\s+\S*$/, '') + '…' : l.text
      const to = l.to && l.to !== 'hand' && l.from !== 'hand' ? ` <span class="to">to ${esc(who(st, l.to))}</span>` : l.from === 'hand' ? ` <span class="to">to ${esc(who(st, l.to))}</span>` : ''
      el.innerHTML = `<span class="who">${esc(l.from === 'hand' ? 'You' : who(st, l.from))}${to}</span><span class="txt"></span>`
      el.querySelector('.txt').textContent = text
      $('bubbles').append(el)
      bubbleEls.set(key, el)
    }
    el.dataset.from = l.from
    const age = t - l.t, left = life(l.text) - age
    el.style.opacity = left < 1 ? Math.max(0, left) : 1
  }
  for (const [key, el] of bubbleEls) if (!keep.has(key)) { el.remove(); bubbleEls.delete(key) }
}

/** Lay out the talk card, notes and bubbles above their speakers without overlapping one another. */
function layout() {
  const placed = []
  const W = innerWidth
  const overlaps = (r) => placed.find((p) => r.x < p.x + p.w + 6 && p.x < r.x + r.w + 6 && r.y < p.y + p.h + 6 && p.y < r.y + r.h + 6)
  const put = (el, ax, bottom, { tail = false, center = true } = {}) => {
    const w = el.offsetWidth, h = el.offsetHeight
    const r = { x: Math.max(10, Math.min(W - w - 10, center ? ax - w / 2 : ax)), y: bottom - h, w, h }
    for (let i = 0, o; i < 12 && (o = overlaps(r)); i++) r.y = o.y - h - 8
    r.y = Math.max(70, r.y)
    placed.push(r)
    el.style.left = r.x + 'px'
    el.style.top = r.y + 'px'
    el.style.transform = 'none'
    if (tail) el.style.setProperty('--tail', Math.max(14, Math.min(w - 14, ax - r.x)) + 'px')
    return r
  }
  const tagTop = (id) => {
    const a = scene.anchor(id)
    if (!a) return null
    const tag = a.tag
    return { x: a.x, y: Math.min(a.top - 6, tag && !store.speakingNow.has(id) ? tag.y0 - 4 : a.top - 6) }
  }
  // Name tags drawn in the scene are obstacles too.
  for (const b of store.state?.bodies ?? []) {
    const tag = !store.speakingNow.has(b.id) && scene.anchor(b.id)?.tag
    if (tag) placed.push({ x: tag.x0, y: tag.y0, w: tag.w, h: tag.h })
  }
  // The Hand's own things first: they sit low.
  const hand = scene.anchor('hand')
  if (hand && !$('tapper').hidden) put($('tapper'), hand.x, hand.top - 46)
  if (hand && !$('ring').hidden) { const w = $('ring').offsetWidth; put($('ring'), hand.x, hand.top - 10) ; void w }
  if (store.speaking && store.listener) {
    const a = tagTop(store.listener)
    if (a) put($('talk'), a.x, a.y - 14, { tail: true })
  }
  const now = performance.now()
  for (const el of $('notes').children) {
    if (now > Number(el.dataset.until) && !el.classList.contains('gone')) { el.classList.add('gone'); setTimeout(() => el.remove(), 700) }
    const a = el.dataset.id === 'hand' ? (hand && { x: hand.x, y: hand.top - 12 }) : tagTop(el.dataset.id)
    if (a) put(el, a.x, a.y - 8)
  }
  for (const el of bubbleEls.values()) {
    const a = el.dataset.from === 'hand' ? (hand && { x: hand.x, y: hand.top - 12 }) : tagTop(el.dataset.from)
    if (a) put(el, a.x, a.y - 10, { tail: true })
    else el.style.opacity = 0
  }
  return { placed, overlaps }
}

// ------------------------------------------------------------------ talking and pointing
const PLACES = { well: 'the well', bed: 'the seedling', ruler: 'the ruler', notch: 'the passing notch' }
function pointName(id) {
  const st = store.state
  return PLACES[id] ?? st?.bodies.find((b) => b.id === id)?.name ?? st?.objects.find((o) => o.id === id)?.name ?? id
}
function openTalk(id) {
  const st = store.state
  const b = st?.bodies.find((x) => x.id === id && x.kind === 'carrier')
  if (!b) return
  closeTapper()
  store.speaking = true
  store.listener = id
  store.focus = id
  store.pointing = []
  progress.opened = true
  $('talk-to').innerHTML = `Talking to <b>${esc(b.name)}</b>`
  $('talk-words').placeholder = progress.spoke.size ? `Tell ${b.name} something…` : `Who should go first on the ruler?`
  chips()
  $('talk').hidden = false
  $('talk-words').focus()
}
function closeTalk() {
  if (!store.speaking) return
  store.speaking = false
  store.listener = null
  store.pointing = []
  if ($('book').hidden) store.focus = null
  $('talk').hidden = true
  $('bench').focus()
}
function togglePoint(id) {
  if (store.pointing.includes(id)) store.pointing = store.pointing.filter((p) => p !== id)
  else if (store.pointing.length < 6) store.pointing.push(id)
  chips()
  $('talk-words').focus()
}
function chips() {
  $('chips').innerHTML = store.pointing.map((id) => `<span class="chip">${esc(pointName(id))}<button type="button" data-id="${id}" aria-label="Stop pointing at ${esc(pointName(id))}">×</button></span>`).join('')
  $('chips').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => togglePoint(b.dataset.id)))
  document.querySelector('.talk-help').hidden = store.pointing.length > 1
}
$('talk').addEventListener('submit', (e) => {
  e.preventDefault()
  const words = $('talk-words').value.trim()
  if (!words) return
  const to = store.listener
  act({ kind: 'say', to, words, pointing: store.pointing })
  progress.spoke.add(to)
  progress.firstSpokeAt ??= store.state.t
  progress.firstListener ??= to
  store.youTag = false
  $('talk-words').value = ''
  closeTalk()
})
$('talk-close').addEventListener('click', closeTalk)
$('talk-inspect').addEventListener('click', () => { const id = store.listener; closeTalk(); openBook(id) })

// ------------------------------------------------------------------ the notebook
function openBook(id, tab = 'now') {
  const b = store.state?.bodies.find((x) => x.id === id && x.kind === 'carrier')
  if (!b) return
  if (store.book.id !== id) store.book = { id, tab, n: null, diff: true, loaded: null }
  else store.book.tab = tab
  store.focus = id
  progress.inspected = true
  resetBook()
  $('book').hidden = false
  document.body.classList.add('book-open')
  renderBook(store, $('book'), { onClose: closeBook })
  $('book').querySelector('[aria-selected=true]')?.focus()
}
function closeBook() {
  if ($('book').hidden) return
  $('book').hidden = true
  document.body.classList.remove('book-open')
  if (!store.speaking) store.focus = null
  $('bench').focus()
}

// ------------------------------------------------------------------ the First Hand
const handBody = () => store.state?.bodies.find((b) => b.kind === 'hand')
const nearObjects = (hand) => store.state.objects.filter((o) => !o.heldBy && !o.tiedTo && Math.abs(o.x - hand.x) <= REACH).sort((a, b) => Math.abs(a.x - hand.x) - Math.abs(b.x - hand.x))
const tieTarget = (hand) => store.state.bodies.filter((b) => b.kind === 'carrier' && Math.abs(b.x - hand.x) <= REACH + b.width / 2).sort((a, b) => Math.abs(a.x - hand.x) - Math.abs(b.x - hand.x))[0]
let ringOpen = false
function ringItems() {
  const st = store.state
  const hand = handBody()
  if (!st || !hand) return []
  const items = []
  const held = hand.holding
  const SHORT = { 'red silk': 'the silk', 'brass ring': 'the ring', 'three wood scraps': 'the wood scraps', 'spool of thread': 'the thread' }
  // Things in reach are offered once the player has taken hold of the Hand, not on the first look at the bench.
  if (!held && (progress.handMoved || ringOpen)) for (const o of nearObjects(hand).slice(0, 2)) items.push({ key: 'take:' + o.id, ic: '✋', label: `Take ${SHORT[o.name] ?? o.name}`, kbd: 'E', run: () => act({ kind: 'take', name: o.name }) })
  if (held) {
    const obj = { 'red silk': 'silk', 'brass ring': 'ring' }[held]
    const t = obj && tieTarget(hand)
    if (t) items.push({ key: 'tie:' + t.id, ic: '➰', label: `Tie it onto ${t.name}`, kbd: 'T', run: () => act({ kind: 'tie', object: obj, target: t.id }) })
    if (held === 'three wood scraps' && hand.x >= 30 && hand.x <= 210) items.push({ key: 'notch', ic: '⚒', label: 'Build a passing notch here', kbd: 'B', run: () => act({ kind: 'build', what: 'notch' }) })
    if (held === 'spool of thread') items.push({ key: 'wick', ic: '⚒', label: 'Build a wick to the seedling', kbd: 'B', run: () => act({ kind: 'build', what: 'wick' }) })
    items.push({ key: 'put', ic: '↓', label: 'Put it down', kbd: 'Q', run: () => act({ kind: 'putDown' }) })
  }
  if (ringOpen) items.push({ key: 'signal', ic: '♪', label: 'Tap a signal', kbd: 'Space', run: () => openTapper() })
  return items
}
function renderRing() {
  const items = $('tapper').hidden ? ringItems() : []
  const el = $('ring')
  const sig = items.map((i) => i.key).join()
  if (el.dataset.sig !== sig) {
    el.dataset.sig = sig
    el.innerHTML = items.map((i, n) => `<button data-n="${n}" title="${esc(i.label)} (${i.kbd})"><span class="ic" aria-hidden="true">${i.ic}</span>${esc(i.label)}</button>`).join('')
    el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { const it = ringItems()[Number(b.dataset.n)]; it?.run() }))
  }
  el.hidden = !items.length || !store.state || !$('end').hidden
}
function runRing(prefix) {
  const it = ringItems().find((i) => i.key.startsWith(prefix))
  if (it) return it.run()
  const hand = handBody()
  if (prefix === 'take') note('hand', hand?.holding ? `Your Hand already holds the ${hand.holding}.` : 'Nothing is within reach. Move your Hand next to it.', 'warn', 3000)
  else if (prefix === 'tie') note('hand', hand?.holding === 'red silk' || hand?.holding === 'brass ring' ? 'Move your Hand up to a machine to tie it on.' : 'Hold the red silk or the brass ring to tie it on.', 'warn', 3000)
  else if (prefix === 'notch' || prefix === 'wick') note('hand', hand?.holding === 'three wood scraps' ? 'Build the notch on the ruler, away from its ends.' : 'Carry the wood scraps (a notch) or the thread (a wick) to build.', 'warn', 3400)
  else if (prefix === 'put') note('hand', 'Your Hand holds nothing.', 'warn', 2400)
}

// ------------------------------------------------------------------ the signal tapper
let tapStart = null
function openTapper() {
  ringOpen = false
  $('tapper').hidden = false
  renderRing()
}
function closeTapper() {
  $('tapper').hidden = true
  store.pattern = ''
  showPattern()
}
function tapDown() {
  if (tapStart != null) return
  if ($('tapper').hidden) openTapper()
  tapStart = performance.now()
  $('pad').classList.add('down')
}
function tapUp() {
  if (tapStart == null) return
  const dur = (performance.now() - tapStart) / 1000
  tapStart = null
  $('pad').classList.remove('down')
  if (store.pattern.length >= 6) return note('hand', 'A signal is at most six pulses.', 'warn', 2400)
  store.pattern += dur > TAP_LONG ? '-' : '.'
  showPattern()
}
const showPattern = () => { $('pattern').textContent = glyphs(store.pattern) || ' ' }
function sendSignal() {
  if (!store.pattern) return note('hand', 'Tap a pattern first: hold the button or Space, short or long.', 'warn', 3000)
  act({ kind: 'signal', pattern: store.pattern, by: store.by })
  closeTapper()
}
function toggleBy() {
  store.by = store.by === 'sound' ? 'light' : 'sound'
  $('by').textContent = store.by === 'sound' ? 'by sound' : 'by lamp'
  $('by').setAttribute('aria-pressed', String(store.by === 'light'))
}
$('pad').addEventListener('pointerdown', (e) => { e.preventDefault(); $('pad').setPointerCapture(e.pointerId); tapDown() })
$('pad').addEventListener('pointerup', tapUp)
$('pad').addEventListener('pointercancel', tapUp)
$('pad').addEventListener('click', (e) => { if (e.detail === 0) { store.pattern += '.'; showPattern() } })
$('undo').addEventListener('click', () => { store.pattern = store.pattern.slice(0, -1); showPattern() })
$('by').addEventListener('click', toggleBy)
$('send').addEventListener('click', sendSignal)

// ------------------------------------------------------------------ title, end card, settings
document.body.classList.add('titled')
store.titled = true
function begin() {
  document.body.classList.remove('titled')
  store.titled = false
  const c = $('title')
  c.classList.add('leaving')
  setTimeout(() => { c.hidden = true; c.classList.remove('leaving') }, 500)
  $('bench').focus()
}
$('begin').addEventListener('click', begin)

function endCard() {
  const st = store.state
  const s = st.story
  const won = s.outcome === 'won'
  const carriers = st.bodies.filter((b) => b.kind === 'carrier')
  const carried = Object.entries(s.carried ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
  const byMachines = carried.reduce((n, [, k]) => n + k, 0)
  const split = carried.length ? carried.map(([id, n]) => `${who(st, id)} carried ${n}`).join(', ') : 'the machines carried none'
  const via = `${split}${s.byWick ? `; ${s.byWick} came along your wick` : ''}`
  const learnedLines = carriers.map((c) => {
    const ls = st.lessons.filter((l) => l.to === c.id)
    const eds = (st.minds[c.id]?.editions ?? []).filter((e) => e.n > 1 && !e.rollback)
    if (!ls.length && !eds.length) return `<li><b>${esc(c.name)}</b>: nobody taught it anything${c.id === 'tack' ? ', and it never had a lesson to rewrite its code from' : ''}.</li>`
    const firstFrom = [...new Set(ls.map((l) => who(st, l.from)))]
    const l = ls[0]
    const rewrite = eds.length ? ` It rewrote its own code${eds.length > 1 ? ` ${eds.length} times` : ''}: <i>${esc(sentence(eds.at(-1).summary, 120))}</i>` : ls.length ? ' It has not rewritten its code yet.' : ''
    return `<li><b>${esc(c.name)}</b> learned from ${esc(firstFrom.join(' and '))}${l ? `: <i>${esc(sentence(lessonText(l, 110)))}</i>` : '.'}${rewrite}</li>`
  }).join('')
  const founders = st.founders
  $('end').querySelector('.end-card').innerHTML = `
    <p class="kicker">Chapter one · The Right of Way</p>
    <h2>${won ? 'The seedling is drinking' : 'The seedling dried out'}</h2>
    <p class="lead">${won ? `${s.delivered} drops reached the seedling in ${clock(s.at)}.${s.byWick && !byMachines ? ' Your wick did all of it: the machines never got a cup across.' : ''}` : `Its soil stayed dry for a full minute. ${s.delivered} ${s.delivered === 1 ? 'drop' : 'drops'} arrived in ${clock(s.at)}.`}</p>
    <div class="compare">
      <div><b>${s.delivered}</b><span>drops this time (${esc(via)})</span></div>
      <div><b>${founders ?? '–'}</b><span>the two founders alone, with nobody teaching and no wick</span></div>
    </div>
    <h3>Who learned what</h3>
    <ul>${learnedLines}</ul>
    ${won ? '' : '<p class="muted">The carriers need to agree who goes first on the ruler, or the water needs another way across.</p>'}
    <div class="actions"><button class="primary" data-again>${won ? 'Play again' : 'Try again'}</button><button class="quiet" data-watch>Keep watching</button></div>`
  $('end').hidden = false
  closeTalk()
  closeBook()
  $('end').querySelector('[data-again]').addEventListener('click', restart)
  $('end').querySelector('[data-watch]').addEventListener('click', () => { $('end').hidden = true; act({ kind: 'pause', paused: false }) })
  $('end').querySelector('[data-again]').focus()
}
function restart() {
  reset()
  act({ kind: 'restart', seed: Number($('seed').value) || 1 })
  menu(false)
}
function menu(open = $('menu').hidden) {
  $('menu').hidden = !open
  $('menu-btn').setAttribute('aria-expanded', String(open))
  if (open) { $('help').hidden = true; $('menu').querySelector('button').focus() }
}
function help(open = $('help').hidden) {
  $('help').hidden = !open
  if (open) { $('menu').hidden = true; $('help-close').focus() }
}
function setHC(on) {
  store.hc = on
  document.body.classList.toggle('hc', on)
  $('hc').setAttribute('aria-checked', String(on))
  persist()
  resetBook()
}
function setRM(on) {
  store.reduced = on
  document.body.classList.toggle('rm', on)
  $('rm').setAttribute('aria-checked', String(on))
  persist()
}
const persist = () => localStorage.setItem('tiny-ui', JSON.stringify({ hc: store.hc, reduced: store.reduced }))
const togglePause = () => act({ kind: 'pause', paused: !store.state?.paused })
function stepSpeed(d) {
  const i = Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(store.state?.speed ?? 1) + d))
  act({ kind: 'speed', x: SPEEDS[i] })
}
$('pause').addEventListener('click', togglePause)
document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => act({ kind: 'speed', x: Number(b.dataset.speed) })))
$('menu-btn').addEventListener('click', () => menu())
$('hc').addEventListener('click', () => setHC(!store.hc))
$('rm').addEventListener('click', () => setRM(!store.reduced))
$('keys-btn').addEventListener('click', () => help(true))
$('help-close').addEventListener('click', () => help(false))
$('restart').addEventListener('click', restart)

// ------------------------------------------------------------------ the bench: click, drag, point
const canvas = $('bench')
const at = (e) => scene.hit(e.clientX, e.clientY)
let drag = null
canvas.addEventListener('pointermove', (e) => {
  const h = at(e)
  if (drag) {
    if (Math.abs(e.clientX - drag.x0) > 4) drag.moved = true
    if (drag.moved && performance.now() - drag.last > 70) { drag.last = performance.now(); go(scene.toWorld(e.clientX)) }
    return
  }
  store.hover = h && h.kind !== 'signal' && (store.speaking ? h.kind !== 'bench' && h.id !== 'hand' : true) ? { ...h, px: e.clientX } : null
  canvas.style.cursor = !store.hover ? 'default' : store.hover.kind === 'bench' ? 'pointer' : store.hover.id === 'hand' ? 'grab' : 'pointer'
})
canvas.addEventListener('pointerleave', () => { store.hover = null })
canvas.addEventListener('pointerdown', (e) => {
  const h = at(e)
  if (h?.id === 'hand' && !store.speaking) {
    drag = { x0: e.clientX, moved: false, last: 0 }
    canvas.setPointerCapture(e.pointerId)
  }
})
canvas.addEventListener('pointerup', (e) => {
  if (!drag) return
  const d = drag
  drag = null
  if (d.moved) go(scene.toWorld(e.clientX))
  else { ringOpen = !ringOpen; if (!ringOpen) closeTapper(); renderRing() }
})
canvas.addEventListener('click', (e) => {
  if (!$('menu').hidden) menu(false)
  if (!$('help').hidden) help(false)
  const h = at(e)
  if (!h || h.kind === 'signal' || h.id === 'hand') return
  if (store.speaking) {
    if (h.kind === 'bench') return closeTalk()
    return togglePoint(h.id)
  }
  if (h.kind === 'body') return openTalk(h.id)
  if (!$('book').hidden && h.kind === 'bench') return closeBook()
  // An object, a place or the bench itself: the Hand goes there.
  go(h.kind === 'bench' ? scene.toWorld(e.clientX) : h.kind === 'object' ? store.state.objects.find((o) => o.id === h.id)?.x ?? scene.toWorld(e.clientX) : scene.toWorld(e.clientX))
})
canvas.addEventListener('dblclick', (e) => {
  const h = at(e)
  if (h?.kind === 'body' && h.id !== 'hand') { closeTalk(); openBook(h.id, progress.rewrites ? 'code' : 'now') }
})

// ------------------------------------------------------------------ keys
const held = new Set()
function driveFromKeys() {
  const slow = held.has('Shift')
  const v = (held.has('R') ? 1 : 0) - (held.has('L') ? 1 : 0)
  store.youTag = false
  progress.handMoved = true
  steerTo = null
  act({ kind: 'drive', v: v * (slow ? 10 : 30) })
}
const typing = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
const carrierN = (i) => store.state?.bodies.filter((b) => b.kind === 'carrier')[i]
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key === 'Escape') {
    if (!$('help').hidden) return help(false)
    if (!$('menu').hidden) return menu(false)
    if (store.speaking) return closeTalk()
    if (!$('tapper').hidden) return closeTapper()
    if (!$('book').hidden) return closeBook()
    ringOpen = false
    return
  }
  if (!$('title').hidden) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); begin() } return }
  if (typing(document.activeElement)) return
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (k === 'ArrowLeft' || k === 'a' || k === 'ArrowRight' || k === 'd') {
    if (document.activeElement?.closest?.('.glass-svg')) return
    e.preventDefault()
    if (e.repeat) return
    held.add(k === 'ArrowLeft' || k === 'a' ? 'L' : 'R')
    if (e.shiftKey) held.add('Shift')
    return driveFromKeys()
  }
  if (k === ' ') {
    if (document.activeElement?.tagName === 'BUTTON' && document.activeElement.id !== 'pad') return
    e.preventDefault()
    if (!e.repeat) tapDown()
    return
  }
  if (k === 'Enter' && document.activeElement?.tagName === 'BUTTON') return
  const map = {
    e: () => runRing('take'), q: () => runRing('put'), t: () => runRing('tie'), b: () => runRing(store.state && handBody()?.holding === 'spool of thread' ? 'wick' : 'notch'),
    g: sendSignal, l: toggleBy, Backspace: () => { store.pattern = store.pattern.slice(0, -1); showPattern() },
    p: togglePause, '+': () => stepSpeed(1), '=': () => stepSpeed(1), '-': () => stepSpeed(-1),
    h: () => setHC(!store.hc), m: () => setRM(!store.reduced), '?': () => help(),
    i: () => { const id = store.listener ?? store.book.id ?? store.focus ?? 'pip'; closeTalk(); $('book').hidden ? openBook(id) : closeBook() },
    Enter: () => openTalk(store.book.id ?? store.focus ?? carrierN(0)?.id),
    '1': () => openTalk(carrierN(0)?.id), '2': () => openTalk(carrierN(1)?.id), '3': () => openTalk(carrierN(2)?.id),
  }
  if (map[k]) {
    e.preventDefault()
    map[k]()
  }
})
document.addEventListener('keyup', (e) => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (k === ' ' && tapStart != null) return e.preventDefault(), tapUp()
  if (k === 'Shift' && held.delete('Shift')) return driveFromKeys()
  if (k === 'ArrowLeft' || k === 'a') { if (held.delete('L')) driveFromKeys() }
  if (k === 'ArrowRight' || k === 'd') { if (held.delete('R')) driveFromKeys() }
})
window.addEventListener('blur', () => {
  if (held.has('L') || held.has('R')) { held.clear(); driveFromKeys() }
  if (tapStart != null) tapUp()
})
// A mouse click must not leave focus on a button, or Space would press it again instead of tapping.
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('button')
  if (b && e.detail > 0 && !b.closest('#talk') && !b.closest('#book') && !b.closest('.curtain')) b.blur()
})

// ------------------------------------------------------------------ the frame loop
let lastBook = 0
function loop() {
  scene.frame()
  if (store.state) {
    const t = store.tNow()
    bubbles(t)
    renderRing()
    placeHint(layout())
    if (!$('book').hidden && performance.now() - lastBook > 500) { lastBook = performance.now(); renderBook(store, $('book'), { onClose: closeBook }) }
  }
  requestAnimationFrame(loop)
}
addEventListener('resize', () => scene.resize())
setHC(store.hc)
setRM(store.reduced)
scene.resize()
showPattern()
poll()
requestAnimationFrame(loop)
