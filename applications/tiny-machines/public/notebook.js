// The notebook: one inspect view per machine, closed by default. It keeps the game's depth (the machine's
// own code and how it changed, what it decided and how sure it was, what it learned and from whom, what it
// heard) in plain words. Everything shown is a recorded input, output, source or effect; a machine's own
// explanations are marked as its account. A page re-renders only when the records it shows change, so
// scrolling and focus survive the 10 Hz poll.
import { body as drawBody } from './figures.js'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
export const glyphs = (p) => String(p ?? '').replaceAll('.', '·').replaceAll('-', '–')
const pat = (p) => `<span class="pat">${esc(glyphs(p))}</span>`
export const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const ACCOUNT = '<span class="account-tag" title="The machine\'s own words or choice, as it gave them">its account</span>'

export const ROLES = {
  pip: 'brass, three wheels and a tilting tray; carries water and would rather arrive without a ripple than early',
  nacre: 'porcelain calipers and precise joints; carries water and questions any measurement nobody explained',
  tack: 'magnetic feet and a good sense of vibration; a newcomer from under the ledger',
}
export const THINKING = {
  heed: 'deciding what to do', interpret: 'working out what a signal meant', understand: 'taking in what it was told',
  lesson: 'writing down what it learned', author: 'rewriting its own code', teach: 'deciding what to pass on', say: 'finding words',
}

/** A lesson as one sentence in the machine's own terms: "when …, …". */
export function lessonText(l, max = Infinity) {
  const trim = (x) => String(x ?? '').trim().replace(/[.\s]+$/, '')
  const then = trim(l.then)
  const text = `when ${trim(l.when).replace(/^when\s+/i, '')}, ${/^I\b/.test(then) ? then : then.charAt(0).toLowerCase() + then.slice(1)}`
  return text.length > max ? text.slice(0, max - 1).replace(/[\s,;:]+\S*$/, '') + '…' : text
}
export const sentence = (x, max = Infinity) => {
  const t = String(x ?? '').trim().replace(/[.\s]+$/, '')
  if (t.length > max) return t.slice(0, max - 1).replace(/[\s,;:]+\S*$/, '') + '…'
  return /[…?!]$/.test(t) ? t : t + '.'
}

/** A person's name as the player reads it: the First Hand is "you". */
export function who(st, id) {
  if (id === 'hand' || id === 'the First Hand' || id === 'First Hand') return 'you'
  if (id === 'founders') return 'its makers'
  return st?.bodies.find((b) => b.id === id)?.name ?? id
}
const Who = (st, id) => { const w = who(st, id); return w === 'you' ? 'You' : w }

/** Plain words for a controller's command. */
export function doing(c) {
  if (!c) return 'nothing yet'
  const parts = []
  if (c.fill) parts.push('fill its cup at the well')
  else if (c.pour) parts.push('pour into the seedling’s pot')
  else if (c.brake) parts.push('hold still')
  else if (c.drive) parts.push(`drive toward the ${c.drive > 0 ? 'seedling' : 'well'}${Math.abs(c.drive) < 14 ? ', slowly' : ''}`)
  else if ('drive' in c) parts.push('stop')
  if (c.signal) parts.push(`${c.by === 'light' ? 'flash' : 'click'} ‘${glyphs(c.signal)}’`)
  if (c.pullIn) parts.push('pull into the passing notch')
  if (c.ask) parts.push(`ask itself: “${c.ask}”`)
  return parts.join(', then ') || 'hold still'
}
const where = (b) => ({ 'left bank': 'by the well', 'right bank': 'by the seedling', ruler: 'on the ruler', notch: 'in the passing notch' })[b.on] ?? b.on

/** How a version came to be, in a phrase. */
export function origin(st, e) {
  if (e.rollback) return `back to the earlier code after version ${e.rollback} broke`
  if (e.from === 'founders') return 'the code it was built with'
  if (e.copied) return `a copy of ${who(st, e.from)}’s method`
  if (e.from === st?.bodies.find((b) => b.id === e.author)?.name) return 'written on its own'
  return `written after ${who(st, e.from)} taught it`
}

export function describeEvent(st, e) {
  const N = (id) => esc(Who(st, id))
  const obj = { scraps: 'three wood scraps', thread: 'spool of thread', silk: 'red silk', ring: 'brass ring' }
  switch (e.kind) {
    case 'install': return e.edition === 1 ? `${N(e.body)} started with its makers’ code` : `${N(e.body)} rewrote its own code: version ${e.edition}, <q>${esc(e.summary)}</q>`
    case 'say': return `${N(e.from)} to ${esc(who(st, e.to))}: <q>${esc(e.text)}</q>`
    case 'signal': return `${N(e.body)} ${e.by === 'light' ? 'flashed' : e.body === 'hand' ? 'tapped' : 'clicked'} ${pat(e.pattern)}`
    case 'bump': return `${N(e.bodies?.[0])} and ${esc(who(st, e.bodies?.[1]))} bumped into each other`
    case 'spill': return `${N(e.body)} spilled a drop${e.onBed ? ' onto the seedling' : ''}`
    case 'refused': return `${N(e.body)} could not ${esc(e.what)}: ${esc(e.reason)}`
    case 'controller-failed': return `${N(e.body)}’s version ${e.edition} broke: ${esc(e.message)}`
    case 'draft': return e.problems?.length ? `${N(e.body)}’s draft of new code did not pass its rehearsal: ${esc([].concat(e.problems).slice(0, 2).join(' '))}` : `${N(e.body)}’s new code passed its rehearsal`
    case 'thought-failed': return `${N(e.body)} lost its train of thought (${esc(e.message)})`
    case 'pull-in': return `${N(e.body)} pulled into the passing notch`
    case 'take': return `${N(e.body)} picked up the ${esc(obj[e.object] ?? e.object)}`
    case 'put-down': return `${N(e.body)} put down the ${esc(obj[e.object] ?? e.object)}`
    case 'tie': return `The ${esc(obj[e.object] ?? e.object)} was tied onto ${esc(who(st, e.to))}`
    case 'build': return `You built a ${e.what === 'notch' ? 'passing notch' : 'wick'}`
    case 'arrive': return `${N(e.body)} arrived from under the ledger`
    default: return esc(e.kind)
  }
}
const involves = (e, id) => e.body === id || e.from === id || e.to === id || (e.bodies ?? []).includes(id)

// ------------------------------------------------------------------------------------------ the book
const TABS = [['now', 'Now'], ['code', 'Its code'], ['knows', 'What it knows'], ['heard', 'What it heard'], ['diary', 'Diary']]
let memo = {}
const changed = (key, value) => {
  const s = typeof value === 'string' ? value : JSON.stringify(value)
  if (memo[key] === s) return false
  memo[key] = s
  return true
}
export const resetBook = () => (memo = {})

export function renderBook(store, el, { onClose }) {
  const st = store.state
  const id = store.book.id
  const b = st?.bodies.find((x) => x.id === id)
  if (!b) { el.hidden = true; return }
  const tab = store.book.tab
  if (changed('shell', `${id}:${tab}:${store.hc}`)) {
    el.innerHTML = `<div class="page">
      <header class="page-head"><canvas width="132" height="108" aria-hidden="true"></canvas>
        <div><h2>${esc(b.name)}</h2><p class="role">${esc(ROLES[id] ?? 'a carrier')}</p></div>
        <button class="icon" data-close title="Close (Esc)" aria-label="Close the notebook">×</button></header>
      <nav class="ribbons" role="tablist">${TABS.map(([k, label]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${label}</button>`).join('')}</nav>
      <div class="leaf" role="tabpanel" tabindex="0"></div></div>`
    el.querySelector('[data-close]').addEventListener('click', onClose)
    el.querySelectorAll('[data-tab]').forEach((t) => t.addEventListener('click', () => { store.book.tab = t.dataset.tab; renderBook(store, el, { onClose }) }))
    const c = el.querySelector('canvas').getContext('2d')
    c.translate(66, 102)
    c.scale(4.4, 4.4)
    drawBody(c, { ...b, v: 0 }, { lit: 1, hc: store.hc, motion: false, time: 0, v: 0, tilt: 0, crazing: store.crazing, thinking: false, keyTurn: 0.8, turn: () => 0 })
    for (const k of Object.keys(memo)) if (k !== 'shell') delete memo[k]
  }
  const leaf = el.querySelector('.leaf')
  ;({ now: pageNow, code: pageCode, knows: pageKnows, heard: pageHeard, diary: pageDiary })[tab](store, b, leaf)
}

// ------------------------------------------------------------------------------------------ Now
function odds(call) {
  const options = call.options ?? []
  let probs = call.probabilities
  if (Array.isArray(probs)) probs = Object.fromEntries(probs.map((p, i) => [p.option ?? p.value ?? options[i], p.p ?? p.probability ?? p]))
  if (!probs || typeof probs !== 'object') return ''
  const rows = Object.entries(probs).filter(([, p]) => Number.isFinite(p)).sort((a, b) => b[1] - a[1]).slice(0, 6)
  if (!rows.length) return ''
  return `<div class="odds">${rows.map(([o, p]) => `<span class="${o === call.answer ? 'chosen' : ''}">${esc(o)}</span><span class="bar"><i style="width:${Math.round(p * 100)}%"></i></span><span class="p">${Math.round(p * 100)}%</span>`).join('')}</div>`
}
const DECIDED = { heed: 'Asked itself', interpret: 'Heard a signal', understand: 'Was told' }
function pageNow(store, b, el) {
  const st = store.state
  const m = st.minds[b.id] ?? {}
  const t = st.t
  const decisions = st.calls.filter((c) => c.mind === b.id && DECIDED[c.kind]).slice(-4).reverse()
  const said = st.speech.filter((l) => l.from === b.id).slice(-3).reverse()
  const fails = st.failures.filter((f) => f.body === b.id).slice(-2).reverse()
  const data = { c: b.command, th: b.thinking?.kind, on: b.on, d: b.drops, marks: b.marks, decisions, said, fails, plan: m.plan, ts: b.thinking ? Math.floor(t - b.thinking.since) : 0, q: m.queued, model: st.model }
  if (!changed('now', data)) return
  const carrying = b.capacity ? `carrying ${b.drops} of ${b.capacity} drops` : ''
  const marks = b.marks.length ? `, wearing the ${b.marks.join(' and the ')}` : ''
  el.innerHTML = `
    <h3>Right now</h3>
    <p>${esc(b.name)} is ${where(b)}, ${carrying}${esc(marks)}.</p>
    <p>Its code says: <b>${esc(doing(b.command))}</b>.</p>
    ${b.thinking ? `<p>It is ${THINKING[b.thinking.kind] ?? 'thinking'} <span class="muted">(${Math.max(0, Math.round(t - b.thinking.since))} s so far)</span>.</p>` : ''}
    ${m.plan && m.plan.until > t ? `<p class="muted">It has decided to ${esc(m.plan.act)} for another ${Math.ceil(m.plan.until - t)} s.</p>` : ''}
    ${!st.model ? '<p class="muted">Its mind is asleep in this build (no model): it follows its code but cannot decide or answer.</p>' : ''}
    <h3>What it decided</h3>
    ${decisions.length ? `<ul class="plain">${decisions.map((c) => `<li><span class="faint">${clock(c.t)}</span> ${DECIDED[c.kind]}${c.question ? ` <q>${esc(String(c.question).slice(0, 140))}</q>` : ''}:
      it chose <b class="account">${esc(typeof c.answer === 'string' ? c.answer : JSON.stringify(c.answer))}</b>${ACCOUNT}${odds(c)}</li>`).join('')}</ul>`
      : '<p class="empty">It has not had to choose anything yet.</p>'}
    <h3>What it said</h3>
    ${said.length ? `<ul class="plain">${said.map((l) => `<li><span class="faint">${clock(l.t)}</span> to ${esc(who(st, l.to))}: <q class="account">${esc(l.text)}</q></li>`).join('')}</ul>` : '<p class="empty">Nothing yet.</p>'}
    ${fails.length ? `<h3>When its code broke</h3><ul class="plain">${fails.map((f) => `<li><span class="faint">${clock(f.t)}</span> version ${f.edition}: ${esc(f.message)}</li>`).join('')}</ul>` : ''}`
}

// ------------------------------------------------------------------------------------------ Its code
const editionCache = new Map()
function edition(id, n) {
  const key = `${id}/${n}`
  if (!editionCache.has(key)) editionCache.set(key, fetch(`/edition/${id}/${n}`).then((r) => r.json()).catch((e) => ({ error: e.message })))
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

function pageCode(store, b, el) {
  const st = store.state
  const list = st.minds[b.id]?.editions ?? []
  const view = store.book
  const open = view.n && view.n <= list.length ? view.n : list.at(-1)?.n
  const loaded = view.loaded?.key === `${b.id}/${open}` ? view.loaded : null
  if (!changed('code', { e: list, open, diff: view.diff, l: loaded?.key, err: loaded?.error })) return
  if (open && !loaded) load(store, b.id, open, () => pageCode(store, b, el))
  const e = list.find((x) => x.n === open)
  let source = '<p class="empty">Opening…</p>'
  if (loaded?.error) source = `<p class="empty">${esc(loaded.error)}</p>`
  else if (loaded) {
    const lines = loaded.prev && view.diff ? diffLines(loaded.prev.source ?? '', loaded.edition.source ?? '') : (loaded.edition.source ?? '').split('\n').map((line) => ({ op: 'same', line }))
    const lesson = loaded.edition.lesson
    source = `${lesson ? `<p class="muted">From the lesson: ${esc(lessonText(lesson))}.</p>` : ''}
      ${loaded.prev ? `<label class="toggle"><input type="checkbox" data-diff ${view.diff ? 'checked' : ''}> mark what changed from version ${open - 1}</label>` : ''}
      <pre class="source" tabindex="0" aria-label="${esc(b.name)}’s code, version ${open}">${lines.map((x) => `<span class="ln ${x.op}">${esc(x.line) || ' '}</span>`).join('')}</pre>`
  }
  el.innerHTML = `
    <p class="muted">${esc(b.name)} runs this code ten times a second. It is TypeScript that ${esc(b.name)} writes itself when it learns something; nobody else can change it.</p>
    <h3>Versions</h3>
    <ol class="versions">${list.slice().reverse().map((x) => `<li><button data-n="${x.n}" aria-pressed="${x.n === open}"><span class="n">${x.n}</span>
      <span class="sum">${esc(x.from === 'founders' ? 'drive between the well and the seedling; stop for anyone in the way, back up and try again' : x.rollback ? 'the earlier code, back again' : x.summary)}</span><span class="by">${esc(origin(st, { ...x, author: b.id }))} · ${clock(x.at)}</span></button></li>`).join('')}</ol>
    ${e ? `<h3>${esc(b.name)}’s own code, version ${open}${e.from !== 'founders' && !e.rollback ? `, ${esc(origin(st, { ...e, author: b.id }))}` : ''}</h3>${source}` : ''}`
  el.querySelectorAll('[data-n]').forEach((btn) => btn.addEventListener('click', () => { store.book.n = Number(btn.dataset.n); pageCode(store, b, el) }))
  el.querySelector('[data-diff]')?.addEventListener('change', (ev) => { store.book.diff = ev.target.checked; pageCode(store, b, el) })
  const pre = el.querySelector('.source'), first = pre?.querySelector('.add, .del')
  if (first) pre.scrollTop = Math.max(0, first.offsetTop - pre.offsetTop - 40)
}
async function load(store, id, n, then) {
  const key = `${id}/${n}`
  if (store.book.loading === key) return
  store.book.loading = key
  const [e, prev] = await Promise.all([edition(id, n), n > 1 ? edition(id, n - 1) : null])
  store.book.loading = null
  store.book.loaded = e.error ? { key, error: `Could not open version ${n}: ${e.error}` } : { key, edition: e, prev: prev && !prev.error ? prev : null }
  then()
}

// ------------------------------------------------------------------------------------------ What it knows
function pageKnows(store, b, el) {
  const st = store.state
  const m = st.minds[b.id] ?? {}
  const understood = Object.entries(m.understood ?? {})
  if (!changed('knows', { l: m.lessons, c: m.conventions, u: understood })) return
  el.innerHTML = `
    <h3>Lessons</h3>
    ${m.lessons?.length ? `<ul class="plain">${m.lessons.map((l) => `<li>${esc(Who(st, l.from))} said <q>${esc(l.words)}</q><br>
      It wrote down: <span class="account">${esc(lessonText(l))}</span>${l.signal ? ` (the signal ${pat(l.signal)}${l.meaning ? ` means “${esc(l.meaning)}”` : ''})` : ''}${ACCOUNT}</li>`).join('')}</ul>`
      : `<p class="empty">Nobody has taught ${esc(b.name)} anything yet.</p>`}
    <h3>Signals it knows</h3>
    ${m.conventions?.length ? `<table class="known"><thead><tr><th>signal</th><th>means</th><th>learned from</th></tr></thead><tbody>${m.conventions.map((c) => `<tr><td>${pat(c.pattern)}</td><td>${esc(c.meaning)}</td><td>${esc(who(st, c.from))}</td></tr>`).join('')}</tbody></table>`
      : '<p class="empty">None yet. A signal means nothing until someone agrees what it means.</p>'}
    ${understood.length ? `<h3>Signals it heard and what it took them to mean</h3><ul class="plain">${understood.map(([p, u]) => `<li>${pat(p)} <span class="account">${u.meaning === 'unknown' ? 'it did not know' : `“${esc(u.meaning)}”`}</span>${ACCOUNT} <span class="faint">from ${esc(u.from ? who(st, u.from) : 'someone it could not see')}, ${clock(u.at)}</span></li>`).join('')}</ul>` : ''}`
}

// ------------------------------------------------------------------------------------------ What it heard: the Listening Glass
const NEXT = 6
function pageHeard(store, b, el) {
  const st = store.state
  const list = store.allSignals().filter((s) => s.from === b.id || s.listeners?.[b.id]).slice(-10).reverse()
  const g = store.glass
  if (!list.some((s) => s.id === g.signal)) g.signal = list[0]?.id ?? null
  const s = list.find((x) => x.id === g.signal)
  const listener = s ? (s.from === b.id ? (g.listener && s.listeners[g.listener] ? g.listener : Object.keys(s.listeners).find((x) => x !== 'hand') ?? 'hand') : b.id) : null
  g.listener = listener
  const t = store.tNow()
  if (changed('heard', { ids: list.map((x) => x.id), sel: g.signal, l: listener, needle: g.needle, t: s ? Math.min(Math.floor(t * 4), Math.ceil((s.until + 8) * 4)) : 0, hc: store.hc })) {
    el.innerHTML = `
      <p class="muted">The Listening Glass shows a signal four ways: what was sent, what reached the listener (sound can be lost in noise), what the listener made of it, and what it did next. Drag across it to move the needle.</p>
      ${list.length ? `<div class="glass-pick">${list.map((x) => `<button data-sig="${x.id}" aria-pressed="${x.id === g.signal}">${esc(Who(st, x.from))} ${pat(x.pattern)} <span class="faint">${clock(x.t0)}</span></button>`).join('')}</div>` : `<p class="empty">${esc(b.name)} has not sent or heard any signal yet. Signals are short clicks (·) and long ones (–).</p>`}
      ${s && s.from === b.id ? `<div class="glass-pick">${Object.keys(s.listeners).map((id) => `<button data-lis="${id}" aria-pressed="${id === listener}">heard by ${esc(who(st, id))}</button>`).join('')}</div>` : ''}
      ${s ? `<svg class="glass-svg" viewBox="0 0 600 278" tabindex="0" role="img" aria-label="Sent, arrived, made out, then: four strips"></svg><p class="glass-note"></p>` : ''}`
    el.querySelectorAll('[data-sig]').forEach((x) => x.addEventListener('click', () => { g.signal = x.dataset.sig; g.needle = null; memo.heard = null; pageHeard(store, b, el) }))
    el.querySelectorAll('[data-lis]').forEach((x) => x.addEventListener('click', () => { g.listener = x.dataset.lis; memo.heard = null; pageHeard(store, b, el) }))
    const svg = el.querySelector('svg')
    if (svg) {
      const needleAt = (ev) => {
        const r = svg.getBoundingClientRect()
        const x = ((ev.clientX - r.left) / r.width) * GW
        if (g.span) g.needle = Math.max(g.span[0], Math.min(g.span[1], g.span[0] + ((x - GX0) / (GX1 - GX0)) * (g.span[1] - g.span[0])))
        drawGlass(store, svg, s, listener)
      }
      svg.addEventListener('pointerdown', (ev) => { svg.setPointerCapture(ev.pointerId); needleAt(ev) })
      svg.addEventListener('pointermove', (ev) => { if (ev.buttons) needleAt(ev) })
      svg.addEventListener('keydown', (ev) => {
        if (!g.span || !['ArrowLeft', 'ArrowRight'].includes(ev.key)) return
        ev.preventDefault()
        ev.stopPropagation()
        g.needle = Math.max(g.span[0], Math.min(g.span[1], (g.needle ?? g.span[0]) + (ev.key === 'ArrowRight' ? 0.05 : -0.05) * (ev.shiftKey ? 10 : 1)))
        drawGlass(store, svg, s, listener)
      })
      drawGlass(store, svg, s, listener)
    }
  }
}

// Four strips under one time axis, labels above each strip: sent, arrived, made out, what it did next.
const GW = 600, GH = 278, GX0 = 14, GX1 = 586
function drawGlass(store, svg, s, listenerId) {
  const st = store.state
  const g = store.glass
  const l = s.listeners?.[listenerId]
  const t = store.tNow()
  const sentEnd = s.t0 + Math.max(...s.pulses.map((p) => p.start + p.dur))
  const heardEnd = l?.arrivals.length ? Math.max(...l.arrivals.map((a) => a.at + a.dur)) : sentEnd
  const t0 = s.t0 - 0.25, t1 = Math.max(sentEnd, heardEnd) + NEXT
  g.span = [t0, t1]
  const X = (tt) => GX0 + ((tt - t0) / (t1 - t0)) * (GX1 - GX0)
  const hc = store.hc
  const ink = '#2e2116', faint = hc ? '#555' : '#a38f72', brassC = hc ? '#000' : '#8a6420'
  const evs = store.eventsBetween(heardEnd - 0.5, t1).filter((e) => involves(e, listenerId))
  const parts = []
  const text = (x, y, str, opt = '') => parts.push(`<text x="${x}" y="${y}" ${opt}>${esc(str)}</text>`)
  const serif = 'font-family="Iowan Old Style,Palatino,Georgia,serif"'
  const R = [30, 90, 150, 210] // label baselines; each strip sits just below its label
  const rows = [
    [`Sent by ${who(st, s.from)}`, s.kind === 'light' ? 'by lamp' : 'by sound'],
    [`Reached ${who(st, listenerId)}`, l ? delayText(s, l) : ''],
    ['What it made out', ''],
    ['What it did next', ''],
  ]
  for (let tt = Math.ceil(t0); tt <= t1; tt += 1) {
    parts.push(`<line x1="${X(tt)}" x2="${X(tt)}" y1="16" y2="${GH - 6}" stroke="${faint}" stroke-width="0.6" stroke-dasharray="1 4"/>`)
    text(X(tt), 11, clock(tt), `font-size="11" fill="${faint}" text-anchor="middle" font-family="ui-monospace,monospace"`)
  }
  rows.forEach(([label, sub], i) => {
    text(GX0, R[i], label, `font-size="15" fill="${ink}" font-style="italic" ${serif}`)
    if (sub) text(GX1, R[i], sub, `font-size="12.5" fill="${faint}" text-anchor="end" ${serif}`)
    parts.push(`<line x1="${GX0}" x2="${GX1}" y1="${R[i] + 32}" y2="${R[i] + 32}" stroke="${faint}" stroke-width="0.8"/>`)
  })
  const band = (i) => R[i] + 8
  for (const p of s.pulses) parts.push(`<rect x="${X(s.t0 + p.start)}" y="${band(0)}" width="${Math.max(3, X(s.t0 + p.start + p.dur) - X(s.t0 + p.start))}" height="20" rx="3" fill="${brassC}"/>`)
  if (l) {
    for (const a of l.arrivals) {
      const x = X(a.at), w = Math.max(3, X(a.at + a.dur) - x), y = band(1)
      if (t < a.at) parts.push(`<rect x="${x}" y="${y}" width="${w}" height="20" rx="3" fill="none" stroke="${faint}" stroke-dasharray="2 2"/>`)
      else if (a.lost) parts.push(`<rect x="${x}" y="${y}" width="${w}" height="20" rx="3" fill="none" stroke="${hc ? '#c00' : '#9a8a78'}" stroke-width="1.5" stroke-dasharray="4 3"/><text x="${x + w + 4}" y="${y + 15}" font-size="12" fill="${hc ? '#c00' : '#9a5a40'}" font-style="italic" ${serif}>lost</text>`)
      else parts.push(`<rect x="${x}" y="${y}" width="${w}" height="20" rx="3" fill="${hc ? '#0050c0' : '#3d7f95'}"/>`)
    }
    if (t >= heardEnd) {
      l.arrivals.filter((a) => !a.lost).forEach((a) => text((X(a.at) + X(a.at + a.dur)) / 2, band(2) + 20, a.dur > 0.3 ? '–' : '·', `font-size="28" font-weight="700" fill="${ink}" text-anchor="middle" font-family="ui-monospace,monospace"`))
      const u = st.minds[listenerId]?.understood?.[l.recognized]
      const gloss = u && u.at >= s.t0 ? (u.meaning === 'unknown' ? ' — it did not know what it meant' : ` — it took it to mean “${u.meaning}”`) : ''
      text(X(heardEnd) + 14, band(2) + 15, `${l.recognized ? `“${glyphs(l.recognized)}”` : 'nothing'}${gloss}`, `font-size="14" fill="${ink}" font-style="italic" ${serif}`)
    } else text(GX0 + 4, band(2) + 15, 'listening…', `font-size="13" fill="${faint}" font-style="italic" ${serif}`)
    const hist = (store.history[listenerId] ?? []).filter((h) => h.t >= t0 && h.t <= Math.min(t, t1))
    const base = band(3) + 14
    const Y = (v) => base - (v / 30) * 12
    parts.push(`<line x1="${GX0}" x2="${GX1}" y1="${base}" y2="${base}" stroke="${faint}" stroke-dasharray="2 3"/>`)
    if (hist.length > 1) parts.push(`<polyline fill="none" stroke="${hc ? '#000' : '#7a4a1a'}" stroke-width="1.8" points="${hist.map((h) => `${X(h.t).toFixed(1)},${Y(h.v).toFixed(1)}`).join(' ')}"/>`)
    let span = null
    const spans = []
    for (const h of hist) {
      if (h.thinking && !span) span = { kind: h.thinking, a: h.t, b: h.t }
      else if (h.thinking && span) span.b = h.t
      else if (!h.thinking && span) spans.push(span), (span = null)
    }
    if (span) spans.push(span)
    for (const sp of spans) {
      parts.push(`<rect x="${X(sp.a)}" y="${base + 20}" width="${Math.max(3, X(sp.b) - X(sp.a))}" height="5" rx="2" fill="${hc ? '#c08000' : '#d79a3a'}"/>`)
      text(X(sp.a), base + 38, THINKING[sp.kind] ?? 'thinking', `font-size="12" fill="${hc ? '#000' : '#8a5a12'}" font-style="italic" ${serif}`)
    }
    evs.slice(0, 4).forEach((e, i) => {
      const x = X(e.t)
      const label = shortEvent(st, e, listenerId)
      if (!label) return
      parts.push(`<line x1="${x}" x2="${x}" y1="${base - 14}" y2="${base + 8}" stroke="${hc ? '#000' : '#a8321f'}" stroke-width="1.5"/>`)
      text(Math.min(x + 3, GX1 - 90), base - 16 - (i % 2) * 13, label, `font-size="12" fill="${hc ? '#000' : '#5a1a10'}" ${serif}`)
    })
  }
  if (g.needle != null && g.needle >= t0 && g.needle <= t1) {
    const x = X(g.needle)
    parts.push(`<line x1="${x}" x2="${x}" y1="16" y2="${GH - 4}" stroke="#a8321f" stroke-width="1.3"/>`)
  }
  if (t < t1 && t > t0) parts.push(`<rect x="${X(t)}" y="16" width="${GX1 - X(t)}" height="${GH - 20}" fill="rgba(120,90,50,.08)"/>`)
  svg.innerHTML = parts.join('')
  const note = svg.nextElementSibling
  if (note) note.innerHTML = glassSentence(st, s, l, listenerId, t >= heardEnd)
}
function delayText(s, l) {
  const first = l.arrivals[0]
  if (!first) return ''
  const lost = l.arrivals.filter((a) => a.lost).length
  if (s.kind === 'light') return lost ? 'out of its line of sight' : 'in sight; all arrived'
  return `${(first.at - s.t0).toFixed(2)} s later; ${lost ? `${lost} of ${l.arrivals.length} lost` : 'all arrived'}`
}
function shortEvent(st, e, id) {
  switch (e.kind) {
    case 'say': return e.from === id ? `said “${e.text.slice(0, 22)}…”` : `${who(st, e.from)} spoke`
    case 'signal': return `signalled ${glyphs(e.pattern)}`
    case 'install': return `new code, version ${e.edition}`
    case 'bump': return 'bump'
    case 'spill': return 'spill'
    case 'pull-in': return 'pulled in'
    default: return ''
  }
}
function glassSentence(st, s, l, id, done) {
  let out = `${esc(Who(st, s.from))} ${s.kind === 'light' ? 'flashed' : 'clicked'} ${pat(s.pattern)} at ${clock(s.t0)}.`
  if (!l) return out
  const lost = l.arrivals.filter((a) => a.lost).length
  if (!done) return out + ` ${esc(Who(st, id))} is still listening.`
  out += ` ${esc(Who(st, id))} got ${l.arrivals.length - lost} of ${l.arrivals.length} pulses and made out ${l.recognized ? pat(l.recognized) : 'nothing'}.`
  if (l.recognized && l.recognized !== s.pattern) out += ' <b>That is not what was sent.</b>'
  return out
}

// ------------------------------------------------------------------------------------------ Diary
function pageDiary(store, b, el) {
  const st = store.state
  const list = store.eventList().filter((e) => involves(e, b.id) && e.kind !== 'draft').slice(-60)
  if (!changed('diary', `${list.at(-1)?.n}:${list.length}`)) return
  el.innerHTML = list.length
    ? `<ol class="diary">${list.slice().reverse().map((e) => `<li><span class="t">${clock(e.t)}</span><span>${describeEvent(st, e)}</span></li>`).join('')}</ol>`
    : '<p class="empty">Nothing has happened yet.</p>'
}
