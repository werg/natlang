// Republic of Tiny Machines — the browser side. Polls /state at 10 Hz, draws the bench at 60 fps, and sends
// the First Hand's actions to /act. Nothing here decides anything for a machine; it shows recorded state.
import { createScene } from './scene.js'
import { makeCrazing } from './figures.js'
import * as ui from './instruments.js'

const $ = (id) => document.getElementById(id)
const REACH = 12
const TAP_LONG = 0.28 // seconds: a held tap longer than this is a dash

const prefersReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const saved = JSON.parse(localStorage.getItem('tiny-ui') || '{}')

const store = {
  state: null,
  recv: 0,
  prev: null,
  accel: {},
  lastAsk: {},
  history: {},
  events: new Map(),
  signals: new Map(),
  selected: 'pip',
  listener: 'pip',
  hover: null,
  speaking: false,
  pointing: [],
  pattern: '',
  by: 'sound',
  hc: !!saved.hc,
  reduced: saved.reduced ?? prefersReduced,
  glass: { signal: null, listener: null, needle: null, follow: true, span: null },
  book: { body: null, n: null, diff: true, loaded: null },
  crazing: makeCrazing(11),
  sincePoll() {
    if (!this.state || this.state.paused) return 0
    return Math.min(0.35, (performance.now() - this.recv) / 1000) * this.state.speed
  },
  tNow() { return this.state ? this.state.t + this.sincePoll() : 0 },
  allSignals() { return [...this.signals.values()] },
  signalById(id) { return this.signals.get(id) },
  eventList() { return [...this.events.values()] },
  eventsBetween(a, b) { return this.eventList().filter((e) => e.t >= a && e.t <= b) },
}
window.__tiny = store // for debugging in the console

const scene = createScene($('bench'), store)

// ------------------------------------------------------------------ talking to the server
async function act(a) {
  try {
    const r = await fetch('/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) })
    const j = await r.json()
    if (j.error) toast(j.error)
    poll(true)
    return j
  } catch (e) {
    toast('The bench did not answer: ' + e.message)
  }
}

let polling = null, seenN = 0
async function poll(now = false) {
  if (now) {
    clearTimeout(polling)
  }
  try {
    const r = await fetch('/state', { cache: 'no-store' })
    apply(await r.json())
    $('link').textContent = ''
  } catch (e) {
    $('link').textContent = 'Lost the bench (' + e.message + '); retrying…'
  }
  clearTimeout(polling)
  polling = setTimeout(poll, 100)
}

function reset() {
  store.events.clear()
  store.signals.clear()
  store.history = {}
  store.accel = {}
  store.lastAsk = {}
  store.glass = { ...store.glass, signal: null, listener: null, needle: null, span: null }
  store.book = { body: null, n: null, diff: true, loaded: null }
  seenN = 0
  ui.resetPanels()
  ui.clearEditionCache()
  captionsDone.clear()
  for (const el of bubbleEls.values()) el.remove()
  bubbleEls.clear()
}

function apply(st) {
  const prev = store.state
  if (prev && st.t < prev.t - 0.5) reset()
  if (prev && st.t > prev.t) {
    for (const b of st.bodies) {
      const p = prev.bodies.find((x) => x.id === b.id)
      if (p) store.accel[b.id] = (b.v - p.v) / (st.t - prev.t)
    }
  }
  store.state = st
  store.recv = performance.now()
  for (const b of st.bodies) {
    const h = (store.history[b.id] ??= [])
    if (!h.length || h.at(-1).t < st.t) h.push({ t: st.t, x: b.x, v: b.v, thinking: b.thinking?.kind ?? null })
    while (h.length && h[0].t < st.t - 240) h.shift()
    if (b.command?.ask) store.lastAsk[b.id] = { question: b.command.ask, t: st.t }
  }
  for (const s of st.signals) store.signals.set(s.id, s)
  const fresh = []
  for (const e of st.events) if (!store.events.has(e.n)) { store.events.set(e.n, e); if (e.n > seenN) fresh.push(e) }
  if (store.events.size > 3000) for (const n of [...store.events.keys()].slice(0, 500)) store.events.delete(n)
  seenN = Math.max(seenN, ...st.events.map((e) => e.n), 0)
  // Announce only what just happened; a first load or a restart does not replay old news.
  for (const e of fresh) if (e.t >= st.t - 2) announce(e)
  if (!st.bodies.some((b) => b.id === store.selected)) store.selected = st.bodies.find((b) => b.kind === 'carrier')?.id ?? null
  renderPanels()
}

// ------------------------------------------------------------------ captions, toasts and speech
const captionsDone = new Set()
function caption(html, cls = '') {
  const box = $('captions')
  const el = document.createElement('div')
  el.className = 'caption ' + cls
  el.innerHTML = html
  box.append(el)
  while (box.children.length > 4) box.firstChild.remove()
  setTimeout(() => el.remove(), 6500)
}
function toast(text, ok = false) {
  const box = $('toast')
  const el = document.createElement('div')
  if (ok) el.className = 'ok'
  el.textContent = text
  box.append(el)
  while (box.children.length > 3) box.firstChild.remove()
  setTimeout(() => el.remove(), 4500)
}
const P = (p) => `<span class="pat">${p.replaceAll('.', '·').replaceAll('-', '–')}</span>`
function announce(e) {
  const st = store.state
  const N = (id) => ui.nameOf(st, id)
  if (e.kind === 'signal') caption(`${N(e.body)} ${ui.verb(e.body, e.by)} ‘${P(e.pattern)}’${e.by === 'light' ? ' with its lamp' : ''}`)
  else if (e.kind === 'refused' && e.body === 'hand') toast(e.reason)
  else if (e.kind === 'bump') caption(`${N(e.bodies[0])} and ${N(e.bodies[1])} bumped`, 'lost')
  else if (e.kind === 'spill') caption(`${N(e.body)} spilled a drop (${e.why})`, 'lost')
  else if (e.kind === 'build') toast(`Built a ${e.what}.`, true)
  else if (e.kind === 'tie') toast(`Tied the ${e.object === 'silk' ? 'red silk' : 'brass ring'} to ${N(e.to)}.`, true)
  else if (e.kind === 'arrive') caption(`${N(e.body)} arrived from under the ledger`)
  else if (e.kind === 'install') caption(`${N(e.body)} installed edition ${e.edition}`)
  if (e.kind === 'say') $('sr-speech').textContent = `${N(e.from)} to ${N(e.to)}: ${e.text}`
}
/** One caption per signal once every listener's pulses have arrived: what each one recognized. */
function heardCaptions(t) {
  const st = store.state
  for (const s of store.signals.values()) {
    if (captionsDone.has(s.id)) continue
    const ls = Object.entries(s.listeners ?? {}).filter(([id]) => id !== 'hand')
    const end = Math.max(0, ...ls.flatMap(([, l]) => l.arrivals.map((a) => a.at + a.dur)))
    if (t < end) continue
    captionsDone.add(s.id)
    if (t - end > 3 || !ls.length) continue
    const parts = ls.map(([id, l]) => {
      const lost = l.arrivals.filter((a) => a.lost).length
      return `${ui.nameOf(st, id)} ${l.recognized ? `‘${P(l.recognized)}’` : 'nothing'}${lost ? ` (${lost} lost)` : ''}`
    })
    const bad = ls.some(([, l]) => l.recognized !== s.pattern)
    caption(`heard: ${parts.join(' · ')}`, bad ? 'lost' : '')
  }
}

const bubbleEls = new Map()
function bubbles(t) {
  const st = store.state
  const layer = $('bubbles')
  const live = new Set()
  const stack = {}
  const lines = st.speech.filter((l) => t - l.t < 6 && l.t <= t + 0.2)
  for (const l of lines.slice().reverse()) {
    const key = `${l.t}|${l.from}|${l.text}`
    live.add(key)
    let el = bubbleEls.get(key)
    if (!el) {
      el = document.createElement('div')
      el.className = 'bubble' + (l.from === 'hand' ? ' hand' : '')
      const point = l.pointing?.length ? ` · pointing at ${l.pointing.map((p) => pointName(p)).join(', ')}` : ''
      el.innerHTML = `<span class="who"></span><span class="txt"></span>`
      el.querySelector('.who').textContent = `${l.from === 'hand' ? 'You' : ui.nameOf(st, l.from)} → ${ui.nameOf(st, l.to)}${point}`
      el.querySelector('.txt').textContent = l.text
      layer.append(el)
      bubbleEls.set(key, el)
    }
    const a = scene.anchor(l.from)
    if (!a) { el.style.opacity = 0; continue }
    const lift = stack[l.from] ?? 0
    el.style.left = Math.max(130, Math.min(layer.clientWidth - 130, a.x)) + 'px'
    el.style.top = a.y - lift + 'px'
    stack[l.from] = lift + el.offsetHeight + 6
    const age = t - l.t
    el.style.opacity = age > 4.5 ? Math.max(0, (6 - age) / 1.5) : 1
  }
  for (const [key, el] of bubbleEls) if (!live.has(key)) { el.remove(); bubbleEls.delete(key) }
}

// ------------------------------------------------------------------ panels
let lastPanels = 0
function renderPanels() {
  const st = store.state
  $('lane').hidden = st.model
  $('clock').textContent = clock(st.t)
  $('pause').textContent = st.paused ? 'Resume' : 'Pause'
  $('pause').setAttribute('aria-pressed', String(st.paused))
  if (document.activeElement !== $('speed')) $('speed').value = String(st.speed)
  const hand = st.bodies.find((b) => b.kind === 'hand')
  $('holding').textContent = hand?.holding ? `holding the ${hand.holding}` : 'holding nothing'
  ui.ribbons(store)
  ui.cast(store, select)
  ui.why(store)
  ui.book(store)
  ui.glass(store, pickSignal)
  ui.journal(store)
  lastPanels = performance.now()
}
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`

function select(id) {
  const b = store.state?.bodies.find((x) => x.id === id)
  if (!b || b.kind !== 'carrier') return
  store.selected = id
  store.listener = id
  if (store.speaking) $('speak-to').value = id
  if (store.book.body !== id) store.book = { ...store.book, body: null, n: null, loaded: null }
  renderPanels()
}
function pickSignal(id) {
  store.glass.signal = id
  store.glass.listener = null
  store.glass.needle = null
  store.glass.follow = false
  const f = $('glass-follow')
  if (f) f.checked = false
  ui.resetPanels()
  renderPanels()
  $('glass').scrollIntoView({ block: 'nearest', behavior: store.reduced ? 'auto' : 'smooth' })
}

// ------------------------------------------------------------------ the First Hand
const held = new Set()
function driveFromKeys() {
  const slow = held.has('Shift')
  const v = (held.has('R') ? 1 : 0) - (held.has('L') ? 1 : 0)
  act({ kind: 'drive', v: v * (slow ? 10 : 30) })
}
function handBody() { return store.state?.bodies.find((b) => b.kind === 'hand') }
function take() {
  const hand = handBody()
  if (!hand) return
  if (hand.holding) return toast(`The Hand already holds the ${hand.holding}. Put it down first (Q).`)
  const near = store.state.objects.filter((o) => !o.heldBy && !o.tiedTo).map((o) => ({ o, d: Math.abs(o.x - hand.x) })).filter((x) => x.d <= REACH).sort((a, b) => a.d - b.d)[0]
  if (!near) return toast('Nothing within the Hand’s reach (12 mm). Drive up to it.')
  act({ kind: 'take', name: near.o.name })
}
function tie() {
  const hand = handBody()
  const obj = { 'red silk': 'silk', 'brass ring': 'ring' }[hand?.holding]
  if (!obj) return toast('Hold the red silk or the brass ring to tie it on.')
  const target = store.state.bodies.find((b) => b.id === store.selected)
  if (!target) return toast('Select the machine to tie it to (click it, or press 1, 2, 3).')
  const gap = Math.abs(target.x - hand.x)
  if (gap > REACH + target.width / 2) return toast(`Drive up to ${target.name} first: it is ${gap.toFixed(0)} mm away.`)
  act({ kind: 'tie', object: obj, target: target.id })
}
function openBuild(open = $('build-menu').hidden) {
  $('build-menu').hidden = !open
  $('build').setAttribute('aria-expanded', String(open))
  if (open) $('build-menu').querySelector('button').focus()
}
function build(what) {
  openBuild(false)
  act({ kind: 'build', what })
}

// ------------------------------------------------------------------ speaking and pointing
const PLACES = { well: 'the well', bed: 'the root bed', ruler: 'the ruler', notch: 'the notch' }
function pointName(id) {
  const st = store.state
  return PLACES[id] ?? st?.bodies.find((b) => b.id === id)?.name ?? st?.objects.find((o) => o.id === id)?.name ?? id
}
function openSpeak() {
  const st = store.state
  if (!st) return
  const carriers = st.bodies.filter((b) => b.kind === 'carrier')
  $('speak-to').innerHTML = carriers.map((b) => `<option value="${b.id}">${b.name}</option>`).join('')
  $('speak-to').value = carriers.some((b) => b.id === store.listener) ? store.listener : carriers[0]?.id
  const options = [...carriers.map((b) => [b.id, b.name]), ...st.objects.filter((o) => !o.heldBy).map((o) => [o.id, o.name]), ...Object.entries(PLACES).filter(([id]) => id !== 'notch' || st.notch)]
  $('point-add').innerHTML = '<option value="">choose…</option>' + options.map(([id, n]) => `<option value="${id}">${n}</option>`).join('')
  store.speaking = true
  store.pointing = []
  chips()
  $('speak').hidden = false
  $('speak-words').focus()
}
function closeSpeak() {
  store.speaking = false
  store.pointing = []
  $('speak').hidden = true
  $('bench').focus()
}
function togglePoint(id) {
  if (store.pointing.includes(id)) store.pointing = store.pointing.filter((p) => p !== id)
  else if (store.pointing.length < 6) store.pointing.push(id)
  chips()
}
function chips() {
  $('chips').innerHTML = store.pointing.length
    ? store.pointing.map((id) => `<span class="chip">${pointName(id)}<button type="button" data-id="${id}" aria-label="Stop pointing at ${pointName(id)}">×</button></span>`).join('')
    : '<span class="muted small">nothing</span>'
  $('chips').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => togglePoint(b.dataset.id)))
}
$('speak').addEventListener('submit', (e) => {
  e.preventDefault()
  const words = $('speak-words').value.trim()
  if (!words) return toast('Type what to say first.')
  const to = $('speak-to').value
  act({ kind: 'say', to, words, pointing: store.pointing })
  store.listener = to
  $('speak-words').value = ''
  closeSpeak()
})
$('speak-cancel').addEventListener('click', closeSpeak)
$('speak-to').addEventListener('change', (e) => { store.listener = e.target.value })
$('point-add').addEventListener('change', (e) => { if (e.target.value) togglePoint(e.target.value); e.target.value = '' })

// ------------------------------------------------------------------ the signal tapper
let tapStart = null
function tapDown() {
  if (tapStart != null) return
  tapStart = performance.now()
  $('pad').classList.add('down')
}
function tapUp() {
  if (tapStart == null) return
  const dur = (performance.now() - tapStart) / 1000
  tapStart = null
  $('pad').classList.remove('down')
  addPulse(dur > TAP_LONG ? '-' : '.')
}
function addPulse(c) {
  if (store.pattern.length >= 6) return toast('A signal is at most six pulses.')
  store.pattern += c
  showPattern()
}
function showPattern() {
  $('pattern').textContent = store.pattern.replaceAll('.', '·').replaceAll('-', '–') || ' '
}
function sendSignal() {
  if (!store.pattern) return toast('Tap a pattern first: hold Space, or use · and –.')
  act({ kind: 'signal', pattern: store.pattern, by: store.by })
  store.pattern = ''
  showPattern()
}
function toggleBy() {
  store.by = store.by === 'sound' ? 'light' : 'sound'
  $('by').textContent = store.by === 'sound' ? 'by sound' : 'by lamp'
  $('by').setAttribute('aria-pressed', String(store.by === 'light'))
}

// ------------------------------------------------------------------ toggles
function setHC(on) {
  store.hc = on
  document.body.classList.toggle('hc', on)
  $('hc').setAttribute('aria-pressed', String(on))
  persist()
  ui.resetPanels()
  if (store.state) renderPanels()
}
function setRM(on) {
  store.reduced = on
  $('rm').setAttribute('aria-pressed', String(on))
  persist()
}
const persist = () => localStorage.setItem('tiny-ui', JSON.stringify({ hc: store.hc, reduced: store.reduced }))
function help(open = $('help').hidden) {
  $('help').hidden = !open
  $('help-btn').setAttribute('aria-expanded', String(open))
  if (open) $('help-close').focus()
}

// ------------------------------------------------------------------ wiring
$('pause').addEventListener('click', () => act({ kind: 'pause', paused: !store.state?.paused }))
$('speed').addEventListener('change', (e) => act({ kind: 'speed', x: Number(e.target.value) }))
$('restart').addEventListener('click', () => { reset(); act({ kind: 'restart', seed: Number($('seed').value) || 1 }) })
$('hc').addEventListener('click', () => setHC(!store.hc))
$('rm').addEventListener('click', () => setRM(!store.reduced))
$('help-btn').addEventListener('click', () => help())
$('help-close').addEventListener('click', () => help(false))
$('take').addEventListener('click', take)
$('put').addEventListener('click', () => act({ kind: 'putDown' }))
$('tie').addEventListener('click', tie)
$('build').addEventListener('click', () => openBuild())
$('build-menu').addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) return
  if (b.dataset.build) build(b.dataset.build)
  else openBuild(false)
})
$('speak-btn').addEventListener('click', openSpeak)
$('dot').addEventListener('click', () => addPulse('.'))
$('dash').addEventListener('click', () => addPulse('-'))
$('clear').addEventListener('click', () => { store.pattern = store.pattern.slice(0, -1); showPattern() })
$('by').addEventListener('click', toggleBy)
$('send').addEventListener('click', sendSignal)
$('journal-mine').addEventListener('change', () => ui.journal(store))
// The tap pad: hold the pointer for a long pulse; a keyboard press on it adds a short one.
$('pad').addEventListener('pointerdown', (e) => { e.preventDefault(); $('pad').setPointerCapture(e.pointerId); tapDown() })
$('pad').addEventListener('pointerup', tapUp)
$('pad').addEventListener('pointercancel', tapUp)
$('pad').addEventListener('click', (e) => { if (e.detail === 0) addPulse('.') })
// Drive buttons: hold to drive; a keyboard press nudges.
for (const [id, dir] of [['left', 'L'], ['right', 'R']]) {
  const b = $(id)
  b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); held.add(dir); driveFromKeys() })
  const up = () => { if (held.delete(dir)) driveFromKeys() }
  b.addEventListener('pointerup', up)
  b.addEventListener('pointercancel', up)
  b.addEventListener('click', (e) => {
    if (e.detail !== 0) return
    held.add(dir)
    driveFromKeys()
    setTimeout(() => { held.delete(dir); driveFromKeys() }, 500)
  })
}
// A mouse click must not leave focus on a button, or Space would press it again instead of tapping.
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('button')
  if (b && e.detail > 0 && !b.closest('#speak')) b.blur()
})

const typing = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key === 'Escape') {
    if (store.speaking) closeSpeak()
    if (!$('build-menu').hidden) openBuild(false)
    if (!$('help').hidden) help(false)
    return
  }
  if (typing(document.activeElement)) return
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (!$('build-menu').hidden && (k === 'n' || k === 'w')) return e.preventDefault(), build(k === 'n' ? 'notch' : 'wick')
  if (k === 'ArrowLeft' || k === 'a' || k === 'ArrowRight' || k === 'd') {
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
  const map = {
    e: take, q: () => act({ kind: 'putDown' }), t: tie, b: () => openBuild(), Enter: () => openSpeak(),
    g: sendSignal, l: toggleBy, Backspace: () => { store.pattern = store.pattern.slice(0, -1); showPattern() },
    p: () => act({ kind: 'pause', paused: !store.state?.paused }),
    '+': () => stepSpeed(1), '=': () => stepSpeed(1), '-': () => stepSpeed(-1),
    h: () => setHC(!store.hc), m: () => setRM(!store.reduced), '?': () => help(),
    '1': () => selectNth(0), '2': () => selectNth(1), '3': () => selectNth(2), '4': () => selectNth(3),
  }
  if (k === 'Enter' && document.activeElement?.tagName === 'BUTTON') return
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
function stepSpeed(d) {
  const steps = [0.5, 1, 2, 4]
  const i = Math.max(0, Math.min(3, steps.indexOf(store.state?.speed ?? 1) + d))
  act({ kind: 'speed', x: steps[i] })
}
function selectNth(i) {
  const c = store.state?.bodies.filter((b) => b.kind === 'carrier')[i]
  if (c) select(c.id)
}

// Canvas: click to select a listener; while speaking, clicks point.
const canvas = $('bench')
const at = (e) => {
  const r = canvas.getBoundingClientRect()
  return scene.hit(e.clientX - r.left, e.clientY - r.top)
}
canvas.addEventListener('mousemove', (e) => {
  const h = at(e)
  store.hover = h && (store.speaking ? h.kind !== 'signal' : h.kind === 'body' || h.kind === 'signal') ? h : null
  canvas.style.cursor = store.hover ? 'pointer' : 'default'
})
canvas.addEventListener('mouseleave', () => { store.hover = null })
canvas.addEventListener('click', (e) => {
  const h = at(e)
  if (!h) return
  if (store.speaking && h.kind !== 'signal') {
    togglePoint(h.id)
    $('speak-words').focus()
    return
  }
  if (h.kind === 'body') select(h.id)
  else if (h.kind === 'signal') pickSignal(h.id)
})

// ------------------------------------------------------------------ the frame loop
function loop() {
  scene.frame()
  if (store.state) {
    const t = store.tNow()
    bubbles(t)
    heardCaptions(t)
    // keep the thinking clocks and the Glass's live strip moving between polls
    if (performance.now() - lastPanels > 400) renderPanels()
  }
  requestAnimationFrame(loop)
}
const sr = document.createElement('div')
sr.id = 'sr-speech'
sr.className = 'sr'
sr.setAttribute('aria-live', 'polite')
document.body.append(sr)
addEventListener('resize', () => scene.resize())
setHC(store.hc)
setRM(store.reduced)
scene.resize()
showPattern()
poll()
requestAnimationFrame(loop)
