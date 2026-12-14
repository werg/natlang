// The instruments beside the diorama: ledger ribbons, the machines' roll, "Why did you do that?", the pattern
// book, the Listening Glass and the journal. Each panel re-renders only when the records it shows change, so
// focus and scrolling survive the 10 Hz poll. Everything shown is a recorded input, output, source or effect;
// a machine's own explanations are labelled as its account.
import { body as drawBody } from './figures.js'

const $ = (id) => document.getElementById(id)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const pat = (p) => `<span class="pat">${esc(String(p ?? '').replaceAll('.', '·').replaceAll('-', '–'))}</span>`
const sec = (t) => `${Number(t).toFixed(1)} s`
const ACCOUNT = '<span class="account-tag" title="The machine\'s own explanation, as it gave it">its account</span>'

export function names(st) {
  const n = { hand: 'First Hand', founders: 'the founders' }
  for (const b of st?.bodies ?? []) n[b.id] = b.kind === 'hand' ? 'First Hand' : b.name
  return n
}
export const nameOf = (st, id) => names(st)[id] ?? id
const objName = (st, id) => st.objects.find((o) => o.id === id)?.name ?? { scraps: 'three wood scraps', thread: 'spool of thread', silk: 'red silk', ring: 'brass ring' }[id] ?? id
export const verb = (from, kind) => (kind === 'light' ? 'flashed' : from === 'hand' ? 'tapped' : 'clicked')

export function describeEvent(st, e) {
  const N = (id) => esc(nameOf(st, id))
  switch (e.kind) {
    case 'install': return `${N(e.body)} installed edition ${e.edition}: <q>${esc(e.summary)}</q>`
    case 'say': return `${N(e.from)} to ${N(e.to)}: <q>${esc(e.text)}</q>`
    case 'signal': return `${N(e.body)} ${verb(e.body, e.by)} ${pat(e.pattern)} by ${e.by === 'light' ? 'lamp' : 'sound'}`
    case 'bump': return `${N(e.bodies?.[0])} and ${N(e.bodies?.[1])} bumped at ${e.speed} mm/s`
    case 'spill': return `${N(e.body)} spilled a drop ${e.onBed ? 'onto the bed' : `at ${e.x} mm`} (${esc(e.why)})`
    case 'refused': return `Refused ${N(e.body)}: ${esc(e.what)}. ${esc(e.reason)}`
    case 'controller-failed': return `${N(e.body)}'s edition ${e.edition} failed: ${esc(e.message)}`
    case 'draft': return `${N(e.body)}'s draft ${e.attempt ?? ''} did not pass: ${esc([].concat(e.problems ?? []).join('; '))}`
    case 'thought-failed': return `${N(e.body)} could not think about ${esc(e.about)}: ${esc(e.message)}`
    case 'pull-in': return `${N(e.body)} pulled into the notch`
    case 'take': return `${N(e.body)} took the ${esc(objName(st, e.object))}`
    case 'put-down': return `${N(e.body)} put down the ${esc(objName(st, e.object))}`
    case 'tie': return `The ${esc(objName(st, e.object))} was tied to ${N(e.to)}`
    case 'build': return `The First Hand built a ${esc(e.what)} at ${e.at} mm`
    case 'arrive': return `${N(e.body)} arrived`
    default: return `${esc(e.kind)} ${esc(JSON.stringify(Object.fromEntries(Object.entries(e).filter(([k]) => !['n', 't', 'kind'].includes(k)))))}`
  }
}

/** Plain words for a controller's command. */
export function describeCommand(c) {
  if (!c) return 'nothing yet'
  const parts = []
  if (c.brake) parts.push('brake')
  else if (c.drive) parts.push(`drive ${c.drive > 0 ? 'right' : 'left'} at ${Math.abs(c.drive)} mm/s`)
  else if ('drive' in c) parts.push('stop')
  if (c.fill) parts.push('fill at the well')
  if (c.pour) parts.push('pour into the bed')
  if (c.signal) parts.push(`signal ${c.signal.replaceAll('.', '·').replaceAll('-', '–')} by ${c.by === 'light' ? 'lamp' : 'sound'}`)
  if (c.pullIn) parts.push('pull into the notch')
  if (c.take) parts.push(`take the ${c.take}`)
  if (c.putDown) parts.push('put down what it holds')
  if (c.ask) parts.push(`ask its mind: “${c.ask}”`)
  return parts.join(', ') || 'hold'
}

let memo = {}
const changed = (key, value) => {
  const s = typeof value === 'string' ? value : JSON.stringify(value)
  if (memo[key] === s) return false
  memo[key] = s
  return true
}
export const resetPanels = () => (memo = {})

// ------------------------------------------------------------------------------------------ ribbons
export function ribbons(store) {
  const st = store.state
  const L = st.ledger, bed = st.bed
  const w = L.waitingBy
  const [lo, hi] = bed.band
  const full = Math.max(24, bed.moisture + 2)
  const svc = `<span>Delivered <b>${L.delivered}</b>${L.byWick ? ` (wick ${L.byWick})` : ''}</span>
    <span>Spilled <b>${L.spills}</b></span><span>Bumps <b>${L.bumps}</b></span>
    <span title="Seconds carriers spent stopped, by where they stood">Waiting: left <b>${w['left bank'].toFixed(0)} s</b> · ruler <b>${w.ruler.toFixed(0)} s</b> · right <b>${w['right bank'].toFixed(0)} s</b></span>
    <span title="Moisture of the root bed against its healthy band ${lo}–${hi}">Bed <b>${bed.moisture}</b> <span class="meter" role="img" aria-label="Bed moisture ${bed.moisture}, healthy band ${lo} to ${hi}"><span class="band" style="left:${(lo / full) * 100}%;width:${((hi - lo) / full) * 100}%"></span><span class="needle" style="left:calc(${(Math.min(full, bed.moisture) / full) * 100}% - 1px)"></span></span> ${lo}–${hi}</span>`
  if (changed('svc', svc)) $('service').innerHTML = svc
  const pairs = new Map()
  for (const l of st.lessons) {
    const key = `${nameOf(st, l.from)} → ${nameOf(st, l.to)}`
    pairs.set(key, (pairs.get(key) ?? 0) + 1)
  }
  const copies = Object.entries(st.minds).flatMap(([id, m]) => m.editions.filter((e) => e.copied).map((e) => `${nameOf(st, id)} copied ${nameOf(st, e.from)}'s method`))
  const tr = pairs.size || copies.length
    ? `<span>Lessons <b>${st.lessons.length}</b></span>${[...pairs].map(([k, n]) => `<span class="lesson-chip">${esc(k)}${n > 1 ? ` ×${n}` : ''}</span>`).join('')}${copies.map((c) => `<span class="lesson-chip">${esc(c)}</span>`).join('')}`
    : '<span class="muted">No lesson has passed between anyone yet.</span>'
  if (changed('tr', tr)) $('transfer').innerHTML = tr
}

// ------------------------------------------------------------------------------------------ cast
let castGen = 0
export function cast(store, onSelect) {
  const st = store.state
  const carriers = st.bodies.filter((b) => b.kind === 'carrier')
  const sig = carriers.map((b) => b.id).join()
  const nav = $('cast')
  if (changed('cast', sig)) {
    castGen++
    nav.innerHTML = carriers.map((b, i) => `<button class="who-btn" data-id="${b.id}" aria-pressed="false" title="Select ${esc(b.name)} (${i + 1})">
      <canvas width="88" height="72" aria-hidden="true"></canvas><span><span class="nm">${esc(b.name)}</span><span class="st"></span></span></button>`).join('')
    nav.querySelectorAll('button').forEach((btn) => btn.addEventListener('click', () => onSelect(btn.dataset.id)))
  }
  for (const b of carriers) {
    const btn = nav.querySelector(`[data-id="${b.id}"]`)
    if (!btn) continue
    btn.setAttribute('aria-pressed', String(store.selected === b.id))
    const status = `${b.on} · ${b.drops}/${b.capacity}${b.marks.length ? ' · ' + b.marks.join(', ') : ''}${b.thinking ? ' · thinking: ' + b.thinking.kind : ''}`
    const s = btn.querySelector('.st')
    if (s.textContent !== status) s.textContent = status
    const key = `p:${castGen}:${b.id}:${b.drops}:${b.marks}:${store.hc}:${!!b.thinking}`
    if (changed(key + '_', key)) {
      const c = btn.querySelector('canvas').getContext('2d')
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.clearRect(0, 0, 88, 72)
      c.translate(44, 66)
      c.scale(2.6, 2.6)
      drawBody(c, { ...b, v: 0 }, { lit: 1, hc: store.hc, motion: false, time: 0, v: 0, tilt: 0, crazing: store.crazing, thinking: !!b.thinking, keyTurn: 0.8, turn: () => 0 })
    }
  }
}

// ------------------------------------------------------------------------------------------ why
export function why(store) {
  const st = store.state
  const id = store.selected
  const b = st.bodies.find((x) => x.id === id)
  const m = st.minds[id]
  const el = $('why-body')
  if (!b || !m) {
    if (changed('why', 'none')) el.innerHTML = '<p class="empty">Select a machine (click it, or press 1, 2 or 3) to see why it does what it does.</p>'
    return
  }
  const calls = st.calls.filter((c) => c.mind === id).slice(-6).reverse()
  const fails = st.failures.filter((f) => f.body === id).slice(-3).reverse()
  const ask = m.asked && (!m.lastChoice || m.asked.t > m.lastChoice.at) ? m.asked : store.lastAsk[id]
  const data = { b: { on: b.on, v: Math.round(b.v), d: b.drops, c: b.command, th: b.thinking, ed: b.edition?.n, marks: b.marks }, m, calls, fails, ask, w: Math.round(st.ledger.waiting[id] ?? 0), t: Math.floor(store.tNow()), model: st.model }
  if (!changed('why', data)) return
  const t = store.tNow()
  const moving = Math.abs(b.v) < 0.5 ? 'standing' : `moving ${b.v > 0 ? 'right' : 'left'} at ${Math.abs(b.v).toFixed(0)} mm/s`
  const plan = m.plan ? `${esc(m.plan.act)} until ${sec(m.plan.until)} <span class="muted">(${m.plan.until > t ? 'in force' : 'over'})</span>` : '<span class="muted">none</span>'
  const understood = Object.entries(m.understood ?? {})
  el.innerHTML = `
    <h3>${esc(b.name)} now</h3>
    <dl class="kv">
      <dt>Where</dt><dd>${esc(b.on)}, ${moving}, ${b.drops}/${b.capacity} drops${b.marks.length ? `, wearing ${esc(b.marks.join(', '))}` : ''}</dd>
      <dt>Its code says</dt><dd>${esc(describeCommand(b.command))} <span class="muted">(edition ${b.edition?.n ?? '–'})</span></dd>
      <dt>Thinking</dt><dd>${b.thinking ? `<b>${esc(b.thinking.kind)}</b> for ${sec(Math.max(0, t - b.thinking.since))}` : '<span class="muted">no</span>'}${m.queued ? ` · ${m.queued} waiting in its mailbox` : ''}</dd>
      <dt>Plan</dt><dd>${plan}</dd>
      <dt>Stopped so far</dt><dd>${sec(st.ledger.waiting[id] ?? 0)}</dd>
    </dl>
    <h3>The last time it chose</h3>
    ${m.lastChoice && !(m.asked && m.asked.t > m.lastChoice.at) ? `<p>Asked <q>${esc(m.lastChoice.question)}</q> at ${sec(m.lastChoice.at)}, it chose <b class="account">${esc(m.lastChoice.choice)}</b>${ACCOUNT}</p>`
      : ask ? `<p>Its code asked its mind <q>${esc(ask.question)}</q> at ${sec(ask.t)}. ${st.model ? 'No answer recorded yet.' : '<span class="muted">No model is running, so the question stays unanswered; its code holds it safe meanwhile.</span>'}</p>`
      : '<p class="empty">It has not had to choose yet.</p>'}
    ${understood.length ? `<h3>What it took signals to mean</h3><ul class="calls">${understood.map(([p, u]) => `<li>${pat(p)} → <span class="account">${esc(u.meaning)}</span>${ACCOUNT} <span class="meta">from ${esc(nameOf(st, u.from) ?? 'unseen sender')}, ${sec(u.at)}</span></li>`).join('')}</ul>` : ''}
    <h3>Its last model calls</h3>
    ${calls.length ? `<ul class="calls">${calls.map((c) => `<li><span class="meta">${sec(c.t)} · ${esc(c.kind)} · ${esc(c.tier)} · ${c.ms} ms</span><br><span class="account">${esc(answerText(c.answer))}</span>${ACCOUNT}</li>`).join('')}</ul>`
      : `<p class="empty">${st.model ? 'None yet.' : 'None: no model is running (mechanical lane).'}</p>`}
    ${fails.length ? `<h3>Failures</h3><ul class="calls">${fails.map((f) => `<li><span class="meta">${sec(f.t)} · edition ${f.edition}</span><br>${esc(f.message)}</li>`).join('')}</ul>` : ''}`
}

const answerText = (a) => typeof a === 'string' ? a : a?.summary ? `wrote an edition: “${a.summary}”` : JSON.stringify(a)

// ------------------------------------------------------------------------------------------ pattern book
const editionCache = new Map()
async function edition(id, n) {
  const key = `${id}/${n}`
  if (!editionCache.has(key)) editionCache.set(key, fetch(`/edition/${id}/${n}`).then((r) => r.json()))
  return editionCache.get(key)
}
export const clearEditionCache = () => editionCache.clear()

/** Line diff by longest common subsequence: [{op:'same'|'add'|'del', line}]. */
export function diffLines(a, b) {
  const A = a.split('\n'), B = b.split('\n')
  const n = A.length, m = B.length
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (A[i] === B[j]) out.push({ op: 'same', line: A[i++] }), j++
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ op: 'del', line: A[i++] })
    else out.push({ op: 'add', line: B[j++] })
  }
  while (i < n) out.push({ op: 'del', line: A[i++] })
  while (j < m) out.push({ op: 'add', line: B[j++] })
  return out
}

export function book(store) {
  const st = store.state
  const id = store.selected
  const m = st.minds[id]
  const el = $('book-body')
  if (!m) {
    if (changed('book', 'none')) el.innerHTML = '<p class="empty">Select a machine to open its pattern book.</p>'
    return
  }
  const view = store.book
  const open = view.body === id ? view.n : null
  if (!changed('book', { id, e: m.editions, c: m.conventions, l: m.lessons, open, diff: view.diff, src: view.loaded?.key })) return
  const N = (x) => esc(nameOf(st, x))
  el.innerHTML = `
    <h3>${esc(nameOf(st, id))}'s editions</h3>
    <ol class="editions" aria-label="Editions">${m.editions.slice().reverse().map((e) => `<li><button data-n="${e.n}" aria-pressed="${open === e.n}" aria-controls="book-source">
      <span class="n">ed. ${e.n}</span><span class="sum">${esc(e.summary)}</span>
      <span class="by">${sec(e.at)} · ${e.from === 'founders' ? 'from the founders' : `taught by ${N(e.from)}`}${e.copied ? '<span class="tag">copied</span>' : ''}${e.rollback ? `<span class="tag">after ed. ${e.rollback} failed</span>` : ''}</span></button></li>`).join('')}</ol>
    <div id="book-source">${open ? sourceView(store, id, open) : '<p class="empty small">Open an edition to read the code it runs.</p>'}</div>
    <h3>Conventions</h3>
    ${m.conventions.length ? `<table class="conv"><thead><tr><th>pattern</th><th>meaning</th><th>from</th></tr></thead><tbody>${m.conventions.map((c) => `<tr><td>${pat(c.pattern)}</td><td>${esc(c.meaning)}</td><td>${N(c.from)}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">No conventions yet.</p>'}
    <h3>Lessons</h3>
    ${m.lessons.length ? `<ol class="lessons">${m.lessons.map((l) => `<li>When ${esc(l.when)}, ${esc(l.then)}${l.signal ? ` (signal ${pat(l.signal)}${l.meaning ? `: ${esc(l.meaning)}` : ''})` : ''}. <span class="muted">From ${N(l.from)}: <q>${esc(l.words)}</q></span></li>`).join('')}</ol>` : '<p class="empty">No lessons yet.</p>'}`
  el.querySelectorAll('.editions button').forEach((btn) => btn.addEventListener('click', () => openEdition(store, id, Number(btn.dataset.n))))
  const pre = el.querySelector('.source'), first = pre?.querySelector('.add, .del')
  if (first) pre.scrollTop = Math.max(0, first.offsetTop - pre.offsetTop - 40)
  const t = el.querySelector('#diff-toggle')
  if (t) t.addEventListener('change', () => { store.book.diff = t.checked; book(store) })
}

function sourceView(store, id, n) {
  const l = store.book.loaded
  if (!l || l.key !== `${id}/${n}`) return '<p class="empty small">Opening…</p>'
  if (l.error) return `<p class="empty">${esc(l.error)}</p>`
  const e = l.edition
  const head = `<p class="small">Edition ${n}: <span class="account">${esc(e.summary)}</span>${e.from === 'founders' ? '' : ACCOUNT}
    ${e.lesson ? `<br><span class="muted">From the lesson:</span> when ${esc(e.lesson.when)}, ${esc(e.lesson.then)}` : ''}
    ${l.prev ? `<br><label class="muted"><input type="checkbox" id="diff-toggle" ${store.book.diff ? 'checked' : ''}> show changes from edition ${n - 1}</label>` : ''}</p>`
  const lines = l.prev && store.book.diff ? diffLines(l.prev.source ?? '', e.source ?? '') : (e.source ?? '').split('\n').map((line) => ({ op: 'same', line }))
  return `${head}<pre class="source" tabindex="0" aria-label="Source of edition ${n}">${lines.map((x) => `<span class="ln ${x.op}">${esc(x.line) || ' '}</span>`).join('')}</pre>`
}

export async function openEdition(store, id, n) {
  store.book = { ...store.book, body: id, n, loaded: null }
  book(store)
  try {
    const [e, prev] = await Promise.all([edition(id, n), n > 1 ? edition(id, n - 1) : null])
    if (e.error) throw Error(e.error)
    store.book.loaded = { key: `${id}/${n}`, edition: e, prev: prev && !prev.error ? prev : null }
  } catch (err) {
    store.book.loaded = { key: `${id}/${n}`, error: `Could not open edition ${n}: ${err.message}` }
  }
  book(store)
}

// ------------------------------------------------------------------------------------------ listening glass
const SVGNS = 'http://www.w3.org/2000/svg'
const NEXT = 6 // seconds of "what it did next"

export function glass(store, onPick) {
  const st = store.state
  const el = $('glass-body')
  const list = store.allSignals().slice().reverse().slice(0, 14)
  const g = store.glass
  if (g.follow && list[0] && g.signal !== list[0].id) {
    g.signal = list[0].id
    g.listener = null
  }
  const s = list.find((x) => x.id === g.signal) ?? store.signalById(g.signal)
  if (!el.querySelector('.glass-shell')) {
    el.innerHTML = `<div class="glass-shell">
      <label class="muted small"><input type="checkbox" id="glass-follow" ${g.follow ? 'checked' : ''}> follow the newest signal</label>
      <ul class="signal-list" id="glass-signals" aria-label="Recent signals"></ul>
      <ul class="listener-list" id="glass-listeners" aria-label="Listeners"></ul>
      <svg class="glass-svg" id="glass-svg" viewBox="0 0 900 262" tabindex="0" role="img" aria-label="Four strips: sent, arrived, recognized, what the listener did next. Drag or use the arrow keys to move the needle."></svg>
      <p class="glass-note" id="glass-note"></p></div>`
    $('glass-follow').addEventListener('change', (e) => { g.follow = e.target.checked; glass(store, onPick) })
    const svg = $('glass-svg')
    const needleAt = (ev) => {
      const r = svg.getBoundingClientRect()
      const x = ((ev.clientX - r.left) / r.width) * 900
      if (g.span) g.needle = Math.max(g.span[0], Math.min(g.span[1], g.span[0] + ((x - 160) / 730) * (g.span[1] - g.span[0])))
      drawGlass(store)
    }
    svg.addEventListener('pointerdown', (ev) => { svg.setPointerCapture(ev.pointerId); needleAt(ev) })
    svg.addEventListener('pointermove', (ev) => { if (ev.buttons) needleAt(ev) })
    svg.addEventListener('keydown', (ev) => {
      if (!g.span || !['ArrowLeft', 'ArrowRight'].includes(ev.key)) return
      ev.preventDefault()
      ev.stopPropagation()
      g.needle = Math.max(g.span[0], Math.min(g.span[1], (g.needle ?? g.span[0]) + (ev.key === 'ArrowRight' ? 0.05 : -0.05) * (ev.shiftKey ? 10 : 1)))
      drawGlass(store)
    })
  }
  const sigList = list.map((x) => `${x.id}:${x.id === g.signal}`).join()
  if (changed('glass-list', sigList)) {
    $('glass-signals').innerHTML = list.length
      ? list.map((x) => `<li><button data-id="${x.id}" aria-pressed="${x.id === g.signal}">${esc(nameOf(st, x.from))} ${pat(x.pattern)} <span class="muted">${x.kind === 'light' ? 'lamp' : 'sound'} · ${sec(x.t0)}</span></button></li>`).join('')
      : '<li class="empty">No signal yet. Hold Space to tap one, or wait for a machine to signal.</li>'
    $('glass-signals').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => onPick(b.dataset.id)))
  }
  if (!s) {
    if (changed('glass-l', '')) $('glass-listeners').innerHTML = ''
    $('glass-svg').replaceChildren()
    $('glass-svg').setAttribute('hidden', '')
    $('glass-note').textContent = ''
    g.span = null
    return
  }
  $('glass-svg').removeAttribute('hidden')
  const ids = Object.keys(s.listeners ?? {}).sort((a, b) => (a === 'hand') - (b === 'hand'))
  if (!g.listener || !ids.includes(g.listener)) g.listener = ids.includes(store.selected) ? store.selected : ids[0]
  const t = store.tNow()
  const lis = ids.map((id) => {
    const l = s.listeners[id]
    const done = l.arrivals.length && t >= Math.max(...l.arrivals.map((a) => a.at + a.dur))
    return `${id}:${done ? l.recognized : '?'}:${id === g.listener}`
  }).join()
  if (changed('glass-l', lis)) {
    $('glass-listeners').innerHTML = ids.map((id) => {
      const l = s.listeners[id]
      const end = Math.max(...l.arrivals.map((a) => a.at + a.dur))
      const heard = t < end ? '<span class="muted">listening…</span>' : l.recognized ? `heard ${pat(l.recognized)}` : '<span class="muted">heard nothing</span>'
      return `<li><button data-id="${id}" aria-pressed="${id === g.listener}">${esc(nameOf(st, id))} ${heard}</button></li>`
    }).join('')
    $('glass-listeners').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { g.listener = b.dataset.id; glass(store, onPick); drawGlass(store) }))
  }
  drawGlass(store)
}

function drawGlass(store) {
  const st = store.state
  const g = store.glass
  const s = store.signalById(g.signal)
  const svg = $('glass-svg')
  if (!s || !svg) return
  const l = s.listeners?.[g.listener]
  const t = store.tNow()
  const sentEnd = s.t0 + Math.max(...s.pulses.map((p) => p.start + p.dur))
  const heardEnd = l?.arrivals.length ? Math.max(...l.arrivals.map((a) => a.at + a.dur)) : sentEnd
  const t0 = s.t0 - 0.25, t1 = Math.max(sentEnd, heardEnd) + NEXT
  g.span = [t0, t1]
  const X = (tt) => 160 + ((tt - t0) / (t1 - t0)) * 730
  const hc = store.hc
  const ink = hc ? '#000' : '#3a2818', faint = hc ? '#555' : '#a8916c', brassC = hc ? '#000' : '#8a6420'
  const evs = store.eventsBetween(heardEnd - 0.5, t1).filter((e) => involves(e, g.listener))
  const sig = JSON.stringify([s.id, g.listener, g.needle, hc, Math.min(t, t1).toFixed(1), evs.map((e) => e.n)])
  if (svg.dataset.sig === sig) return
  svg.dataset.sig = sig
  const parts = []
  const text = (x, y, str, opt = '') => parts.push(`<text x="${x}" y="${y}" ${opt}>${esc(str)}</text>`)
  const rows = [
    { y: 34, label: `Sent · ${nameOf(st, s.from)}`, sub: s.kind === 'light' ? 'lamp' : 'sound' },
    { y: 86, label: `At ${nameOf(st, g.listener)}`, sub: l ? delayText(s, l, st) : '' },
    { y: 138, label: 'Recognized', sub: 'short ·  long –' },
    { y: 190, label: `Then ${nameOf(st, g.listener)}…`, sub: 'speed, thoughts, acts' },
  ]
  parts.push(`<rect x="0" y="0" width="900" height="262" fill="${hc ? '#fff' : '#f3e9d2'}"/>`)
  // time axis
  for (let tt = Math.ceil(t0 * 2) / 2; tt <= t1; tt += 0.5) {
    const major = Math.abs(tt - Math.round(tt)) < 1e-6
    parts.push(`<line x1="${X(tt)}" x2="${X(tt)}" y1="16" y2="${major ? 248 : 22}" stroke="${faint}" stroke-width="${major ? 0.5 : 0.8}" ${major ? 'stroke-dasharray="1 4"' : ''}/>`)
    if (major) text(X(tt), 12, `${tt.toFixed(0)} s`, `font-size="10" fill="${faint}" text-anchor="middle" font-family="ui-monospace,monospace"`)
  }
  for (const r of rows) {
    parts.push(`<line x1="160" x2="890" y1="${r.y + 30}" y2="${r.y + 30}" stroke="${faint}" stroke-width="1"/>`)
    text(8, r.y + 14, r.label, `font-size="14" fill="${ink}" font-family="Iowan Old Style,Palatino,Georgia,serif" font-style="italic"`)
    text(8, r.y + 30, r.sub, `font-size="10.5" fill="${faint}" font-family="system-ui,sans-serif"`)
  }
  // 1. sent pulses
  for (const p of s.pulses) parts.push(`<rect x="${X(s.t0 + p.start)}" y="44" width="${Math.max(2, X(s.t0 + p.start + p.dur) - X(s.t0 + p.start))}" height="18" rx="3" fill="${brassC}"/>`)
  if (l) {
    // 2. arrivals; lost ones hollow and grey
    for (const a of l.arrivals) {
      const x = X(a.at), w = Math.max(2, X(a.at + a.dur) - x)
      if (t < a.at) parts.push(`<rect x="${x}" y="96" width="${w}" height="18" rx="3" fill="none" stroke="${faint}" stroke-dasharray="2 2"/>`)
      else if (a.lost) parts.push(`<rect x="${x}" y="96" width="${w}" height="18" rx="3" fill="none" stroke="${hc ? '#c00' : '#9a8a78'}" stroke-width="1.5" stroke-dasharray="4 3"/><text x="${x + w / 2}" y="${126}" font-size="10" fill="${hc ? '#c00' : '#9a5a40'}" text-anchor="middle">lost</text>`)
      else parts.push(`<rect x="${x}" y="96" width="${w}" height="18" rx="3" fill="${hc ? '#0050c0' : '#3d7f95'}"/>`)
    }
    // 3. recognized pattern, under the arrivals that made it
    const done = t >= heardEnd
    if (done) {
      l.arrivals.filter((a) => !a.lost).forEach((a) => {
        const c = a.dur > 0.3 ? '–' : '·'
        text((X(a.at) + X(a.at + a.dur)) / 2, 162, c, `font-size="26" font-weight="700" fill="${ink}" text-anchor="middle" font-family="ui-monospace,monospace"`)
      })
      const u = st.minds[g.listener]?.understood?.[l.recognized]
      const gloss = u && u.at >= s.t0 ? `its gloss: “${u.meaning}”` : ''
      text(X(heardEnd) + 14, 152, l.recognized ? `“${l.recognized.replaceAll('.', '·').replaceAll('-', '–')}”` : 'nothing recognized', `font-size="15" fill="${ink}" font-family="ui-monospace,monospace"`)
      if (gloss) text(X(heardEnd) + 14, 166, gloss, `font-size="13" fill="${hc ? '#000' : '#6b5a48'}" font-style="italic" font-family="Iowan Old Style,Palatino,Georgia,serif"`)
    } else text(170, 158, 'listening…', `font-size="12" fill="${faint}" font-style="italic"`)
    // 4. what it did next: speed trace, thinking spans, events
    const hist = store.history[g.listener] ?? []
    const pts = hist.filter((h) => h.t >= t0 && h.t <= Math.min(t, t1))
    const Y = (v) => 220 - (v / 30) * 18
    parts.push(`<line x1="160" x2="890" y1="${Y(0)}" y2="${Y(0)}" stroke="${faint}" stroke-dasharray="2 3"/>`)
    if (pts.length > 1) parts.push(`<polyline fill="none" stroke="${hc ? '#000' : '#7a4a1a'}" stroke-width="1.6" points="${pts.map((h) => `${X(h.t).toFixed(1)},${Y(h.v).toFixed(1)}`).join(' ')}"/>`)
    text(894, Y(0) - 20, '+30 mm/s', `font-size="9" fill="${faint}" text-anchor="end"`)
    let span = null
    const spans = []
    for (const h of pts) {
      if (h.thinking && !span) span = { kind: h.thinking, a: h.t, b: h.t }
      else if (h.thinking && span) span.b = h.t
      else if (!h.thinking && span) spans.push(span), (span = null)
    }
    if (span) spans.push(span)
    for (const sp of spans) {
      parts.push(`<rect x="${X(sp.a)}" y="196" width="${Math.max(3, X(sp.b) - X(sp.a))}" height="5" fill="${hc ? '#c08000' : '#d79a3a'}"/>`)
      text(X(sp.a), 194, `thinking: ${sp.kind}`, `font-size="9.5" fill="${hc ? '#000' : '#8a5a12'}"`)
    }
    evs.forEach((e, i) => {
      const x = X(e.t)
      parts.push(`<line x1="${x}" x2="${x}" y1="200" y2="242" stroke="${hc ? '#000' : '#b3261e'}" stroke-width="1.5"/>`)
      text(x + 3, 236 - (i % 2) * 10, short(st, e, g.listener), `font-size="10.5" fill="${hc ? '#000' : '#5a1a10'}"`)
    })
  }
  if (g.needle != null && g.needle >= t0 && g.needle <= t1) {
    const x = X(g.needle)
    parts.push(`<line x1="${x}" x2="${x}" y1="16" y2="250" stroke="${hc ? '#c00' : '#b3261e'}" stroke-width="1.2"/><rect x="${x - 34}" y="250" width="68" height="12" fill="${hc ? '#000' : '#b3261e'}"/>`)
    text(x, 259, `${g.needle.toFixed(2)} s`, `font-size="10" fill="#fff" text-anchor="middle" font-family="ui-monospace,monospace"`)
  }
  if (t < t1 && t > t0) parts.push(`<rect x="${X(t)}" y="16" width="${890 - X(t)}" height="232" fill="${hc ? 'rgba(0,0,0,.06)' : 'rgba(120,90,50,.08)'}"/>`)
  svg.innerHTML = parts.join('')
  $('glass-note').innerHTML = glassSentence(store, s, l, evs, t >= heardEnd)
}

function delayText(s, l, st) {
  const first = l.arrivals[0]
  if (!first) return ''
  const lost = l.arrivals.filter((a) => a.lost).length
  if (s.kind === 'light') return lost ? 'out of its line of sight' : 'in sight · all arrived'
  return `+${(first.at - s.t0).toFixed(2)} s · ${lost ? `${lost} of ${l.arrivals.length} lost` : 'all arrived'}`
}
function involves(e, id) {
  return e.body === id || e.from === id || e.to === id || (e.bodies ?? []).includes(id)
}
function short(st, e, id) {
  const N = (x) => nameOf(st, x)
  switch (e.kind) {
    case 'say': return e.from === id ? `said “${e.text.slice(0, 24)}”` : `${N(e.from)}: “${e.text.slice(0, 22)}…”`
    case 'signal': return `signalled ${e.pattern.replaceAll('.', '·').replaceAll('-', '–')}`
    case 'install': return `installed ed. ${e.edition}`
    case 'bump': return 'bump'
    case 'spill': return 'spill'
    case 'pull-in': return 'pulled in'
    case 'refused': return `refused: ${e.what}`
    default: return e.kind
  }
}
function glassSentence(store, s, l, evs, done) {
  const st = store.state
  const who = nameOf(st, s.from)
  let out = `${esc(who)} ${verb(s.from, s.kind)} ${pat(s.pattern)} at ${sec(s.t0)}.`
  if (!l) return out
  const lname = esc(nameOf(st, store.glass.listener))
  const lost = l.arrivals.filter((a) => a.lost).length
  if (!done) return out + ` ${lname} is still listening.`
  out += ` At ${lname}, ${l.arrivals.length - lost} of ${l.arrivals.length} pulses arrived; it recognized ${l.recognized ? pat(l.recognized) : 'nothing'}.`
  if (l.recognized && l.recognized !== s.pattern) out += ' <b>That is not what was sent.</b>'
  const u = st.minds[store.glass.listener]?.understood?.[l.recognized]
  if (u && u.at >= s.t0) out += ` It took it to mean <span class="gloss">“${esc(u.meaning)}”</span>${ACCOUNT}.`
  if (evs.length) out += ` Next: ${evs.slice(0, 3).map((e) => describeEvent(st, e)).join('; ')}.`
  return out
}

// ------------------------------------------------------------------------------------------ journal
export function journal(store) {
  const st = store.state
  const mine = $('journal-mine').checked
  const list = store.eventList().filter((e) => !mine || involves(e, store.selected)).slice(-80)
  const key = `${mine}:${store.selected}:${list.at(-1)?.n}:${list.length}`
  if (!changed('journal', key)) return
  $('journal-body').innerHTML = list.slice().reverse().map((e) => `<li class="${esc(e.kind)}"><span class="t">${Number(e.t).toFixed(1)}</span><span>${describeEvent(st, e)}</span></li>`).join('') || '<li class="empty">Nothing has happened yet.</li>'
}
