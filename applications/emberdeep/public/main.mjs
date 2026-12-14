// The overseer's interface. It polls the hold, draws it, and sends words, marks and sites to the server.
// Everything on screen is either the game's goal and clock, the clan, the tools, or something the overseer
// asked to see. Events surface as brief toasts; the important ones pause the hold with a callout.
import { createScene } from '/scene.mjs'
import { ICON, GOOD } from '/icons.mjs'

const $ = (id) => document.getElementById(id)
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const first = (name) => String(name ?? '').split(' ')[0]
const pad = (n) => String(n).padStart(2, '0')
const scene = createScene($('view'))
addEventListener('resize', () => scene.resize())
scene.resize()

let state = null,
  map = null,
  version = -1,
  selected = null,
  detail = null,
  tool = 'look',
  cursor = null,
  dragging = null,
  started = false,
  intro = false,
  notebookTab = 'habits',
  speakTo = null,
  pendingOrder = null,
  lastWealth = null,
  checkReach = 0

const store = {
  get: (k, d) => {
    try {
      return JSON.parse(localStorage.getItem('emberdeep:' + k)) ?? d
    } catch {
      return d
    }
  },
  set: (k, v) => localStorage.setItem('emberdeep:' + k, JSON.stringify(v)),
}

async function api(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})
  return r.json()
}
const clock = (body) => api('/api/clock', body).then((c) => state && Object.assign(state, c, { _clock: true }) && renderTime(state))

// --- polling and the frame loop -------------------------------------------------------------------------
async function poll() {
  try {
    const s = await api('/api/state?v=' + version)
    if (s.map) ((version = s.version), (map = s.map))
    const mapArrived = !!s.map
    const fresh = !state || state.seed !== s.seed
    state = s
    scene.update(s)
    if (fresh) onNewHold(s)
    render(s)
    if (mapArrived && checkReach) {
      const r = checkReach
      checkReach = 0
      if (r.rect && !r.tunnelled) tunnelTo(r)
      else if (scene.cutoff > 0) toast(`${scene.cutoff} marked tiles can’t be reached yet. Drag a tunnel to them from open floor.`, 'danger', 'feedback')
    }
  } catch (e) {
    console.error(e)
  }
  setTimeout(poll, 200)
}
poll()
setInterval(() => selected && loadDetail(selected), 1500)

let last = performance.now()
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000)
  last = now
  keys()
  scene.frame(dt)
  labels()
  requestAnimationFrame(loop)
}
requestAnimationFrame(loop)

// --- words for what dwarves do and feel -----------------------------------------------------------------
const MADE = { meal: 'Cooking a meal', ingot: 'Smelting an ingot', block: 'Dressing a stone block', jewel: 'Cutting a jewel' }
/** [icon, headline, detail] for what a dwarf is doing, in plain words. */
function activity(d) {
  if (d.dead) return ['idle', 'Fallen', '']
  if (d.writing) return ['write', 'Rewriting their habits', 'Writing new code, then checking it']
  if (d.doing === 'ponder') return ['ponder', 'Thinking it over', d.pondering ?? '']
  const walking = !d.working
  switch (d.doing) {
    case 'confused':
      return ['confused', 'Confused', 'Their code went wrong a moment ago']
    case 'dig':
      return ['dig', walking ? 'Off to dig' : 'Digging', '']
    case 'haul':
      return ['haul', d.carrying ? `Hauling ${d.carrying} to the stockpile` : 'Fetching something to haul', '']
    case 'harvest':
      return ['harvest', walking ? 'Off to pick mushrooms' : 'Picking mushrooms', '']
    case 'chop':
      return ['chop', walking ? 'Off to fell a tree' : 'Felling a tree', '']
    case 'build':
      return ['build', walking ? 'Off to build' : 'Building', '']
    case 'craft':
      return ['craft', walking ? 'Off to a workshop' : MADE[d.recipe] ?? 'At a workshop', '']
    case 'eat':
      return ['eat', 'Eating', '']
    case 'sleep':
      return ['sleep', walking ? 'Off to sleep' : 'Asleep', '']
    case 'fight':
      return ['fight', 'Fighting a crawler', '']
    case 'flee':
      return ['flee', 'Running for the hall', '']
    case 'wander':
      return ['wander', 'Wandering', 'Nothing in their habits says what to do']
    default:
      return ['idle', 'Idle', 'Nothing in their habits says what to do']
  }
}
const NEED_COLOR = { hunger: '#ffb347', rest: '#8fb0ff', health: '#ff5a46', mood: '#8fe3a8' }
function needWords(d) {
  const h = d.hunger < 4 ? ['Well fed', 'ok'] : d.hunger < 7 ? ['Peckish', 'ok'] : d.hunger < 9 ? ['Hungry', 'warn'] : ['Starving', 'bad']
  const r = d.rest < 5 ? ['Rested', 'ok'] : d.rest < 8 ? ['Tired', 'warn'] : ['Exhausted', 'bad']
  const he = d.health >= 9 ? ['Unhurt', 'ok'] : d.health >= 6 ? ['Bruised', 'warn'] : d.health >= 3 ? ['Wounded', 'bad'] : ['Near death', 'bad']
  const m = d.mood >= 6 ? ['Content', 'ok'] : d.mood >= 4 ? ['Glum', 'warn'] : ['Miserable', 'bad']
  return { hunger: h, rest: r, health: he, mood: m }
}
/** The most pressing need, with how pressing it is from 0 to 1. */
function urgent(d) {
  const list = [
    ['hunger', d.hunger / 10],
    ['rest', d.rest / 10],
    ['health', ((10 - d.health) / 10) * 1.3],
    ['mood', ((10 - d.mood) / 10) * 0.85],
  ]
  return list.sort((a, b) => b[1] - a[1])[0]
}

// --- HUD --------------------------------------------------------------------------------------------------
const START = 6 * 15
function render(s) {
  if (!started) return
  renderTime(s)
  renderGoal(s)
  renderParty(s)
  renderTools(s)
  renderCard(s)
  readLog(s)
  noticeThinking(s)
  renderHint(s)
  renderEnd(s)
  if (!$('chronicle').classList.contains('hidden')) renderChronicle(s)
  if (!$('orders').classList.contains('hidden')) renderOrders(s)
}
function renderTime(s) {
  const left = s.goal.days - s.day
  $('day-n').textContent = 'Day ' + Math.min(s.day, s.goal.days)
  $('day-of').textContent = left <= 0 ? 'the last day' : `of ${s.goal.days}`
  $('clock').classList.toggle('late', left <= 3 && left > 0)
  $('clock').classList.toggle('last', left <= 0 && !s.end)
  const minutes = Math.floor(((s.t % 15) / 15) * 60)
  $('hour').textContent = `${pad(s.hour)}:${pad(minutes)} · ${s.night ? 'night' : s.hour < 8 ? 'morning' : s.hour < 17 ? 'day' : 'evening'}`
  const frac = ((s.t % 360) / 360) * 100
  $('dial').classList.toggle('night', s.night)
  $('dial').innerHTML = `<svg class="arc" viewBox="0 0 38 38"><circle cx="19" cy="19" r="17" fill="none" stroke="${s.night ? '#9fb4ff' : '#ffb347'}" stroke-width="2" stroke-dasharray="${(frac / 100) * 106.8} 200" stroke-linecap="round" opacity=".85"/></svg>${s.night ? ICON.moon : ICON.sun}`
  $('pause').innerHTML = s.paused ? ICON.play : ICON.pause
  $('pause').classList.toggle('on', s.paused)
  $('pause').title = s.paused ? 'Resume (Space)' : 'Pause (Space)'
  document.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('on', !s.paused && Number(b.dataset.speed) === s.speed))
  $('paused-tag').classList.toggle('hidden', !started || !s.paused || !!s.end || !$('moment').classList.contains('hidden'))
}
function renderGoal(s) {
  $('wealth').textContent = s.wealth
  if (lastWealth != null && s.wealth > lastWealth) {
    $('wealth').classList.remove('bump')
    void $('wealth').offsetWidth
    $('wealth').classList.add('bump')
  }
  lastWealth = s.wealth
  $('goal-of').textContent = `/ ${s.goal.wealth}`
  const pct = Math.min(100, (100 * s.wealth) / s.goal.wealth)
  $('goal-fill').style.width = pct + '%'
  // Pace: where the hold should be by now to reach the goal on time (wealth grows faster later on).
  const span = s.goal.days * 360 - START
  const f = Math.max(0, Math.min(1, (s.t - START) / span))
  const expected = s.goal.wealth * f ** 1.6
  $('goal-pace').style.left = f * 100 + '%'
  $('goal-pace').title = 'Where the hold should be by now'
  const pace = $('pace')
  if (s.end) ((pace.textContent = s.end.won ? 'Goal reached' : 'Goal missed'), (pace.className = s.end.won ? 'ahead' : 'far'))
  else if (s.day < 2) ((pace.textContent = ''), (pace.className = ''))
  else if (s.wealth >= expected) ((pace.textContent = 'On pace'), (pace.className = 'ahead'))
  else if (s.wealth >= expected * 0.6) ((pace.textContent = 'Behind pace'), (pace.className = 'behind'))
  else ((pace.textContent = 'Far behind'), (pace.className = 'far'))
  if (!$('goal-bar').querySelector('.tick'))
    for (const m of s.migrants) $('goal-bar').insertAdjacentHTML('beforeend', `<i class="tick" style="left:${(100 * m) / s.goal.wealth}%" title="A newcomer arrives at ${m} wealth"></i>`)
  // Goods: food and wood always, the rest once the hold has any or a site needs it.
  const st = s.stock
  const wanted = new Set()
  for (const site of s.stations.filter((x) => !x.built)) for (const k of Object.keys(s.costs[site.kind])) wanted.add(k)
  const goods = [
    ['food', st.meal + st.mushroom, `Food: ${st.meal} meals and ${st.mushroom} mushrooms`, true],
    ['wood', st.wood, 'Wood: for beds, kitchens, meals and ingots', true],
    ['stone', st.stone, 'Stone: builds workshops; a mason dresses it into blocks (4)', wanted.has('stone')],
    ['ore', st.ore, 'Ore: worth nothing until a forge smelts it with wood into ingots (12)', false],
    ['gem', st.gem, 'Gems: worth nothing until a mason cuts them into jewels (30)', false],
    ['ingot', st.ingot, 'Ingots (12 each): they also arm dwarves against crawlers', false],
    ['block', st.block, 'Stone blocks (4 each)', false],
    ['jewel', st.jewel, 'Jewels (30 each)', false],
  ]
  const alive = s.dwarves.filter((d) => !d.dead).length
  $('goods').innerHTML = goods
    .filter(([, n, , always]) => always || n > 0)
    .map(([k, n, title]) => {
      const low = (k === 'food' && n < alive * 2) || (k === 'wood' && n < 2) || (k === 'stone' && wanted.has('stone') && n < 3)
      return `<span class="chip ${n === 0 ? 'zero' : ''} ${low ? 'low' : ''}" title="${esc(title)}">${GOOD[k]}${n}</span>`
    })
    .join('')
}

// --- the clan ---------------------------------------------------------------------------------------------
/** A small painted face: hat and tunic in the dwarf's colour, beard in theirs. */
function portrait(d) {
  return `<svg class="face" viewBox="0 0 52 52" aria-hidden="true">
    <ellipse cx="26" cy="54" rx="21" ry="15" fill="${d.color}"/>
    <path d="M10 50c3-8 9-11 16-11s13 3 16 11" fill="#000" opacity=".18"/>
    <circle cx="26" cy="27" r="9.5" fill="#e0ad86"/>
    <path d="M15.5 29c0 10 4.5 18 10.5 18s10.5-8 10.5-18c-2.5 3-6 4-10.5 4s-8-1-10.5-4z" fill="${d.beard}"/>
    <path d="M21 33.5c1.6 1.2 3.2 1.6 5 1.6s3.4-.4 5-1.6" stroke="#000" stroke-opacity=".25" stroke-width="1.2" fill="none"/>
    <circle cx="22.3" cy="26.5" r="1.3" fill="#2a1a10"/><circle cx="29.7" cy="26.5" r="1.3" fill="#2a1a10"/>
    <ellipse cx="26" cy="30" rx="2.8" ry="2.4" fill="#cf8a66"/>
    <path d="M14 22.5C17 13 21.5 5 27 3c2.5 5.5 6.5 12 11 19.5z" fill="${d.color}"/>
    <path d="M14 22.5C17 13 21.5 5 27 3c2.5 5.5 6.5 12 11 19.5z" fill="#000" opacity=".42"/>
    <rect x="12.5" y="20.5" width="27" height="4.5" rx="2.25" fill="${d.color}"/><rect x="12.5" y="20.5" width="27" height="4.5" rx="2.25" fill="#000" opacity=".25"/>
  </svg>`
}
const QUIET = new Set(['idle', 'wander'])
function ring(d) {
  if (d.dead) return ''
  const [need, u] = urgent(d)
  if (u < 0.55) return ''
  const len = Math.min(1, u) * 188.5
  return `<svg class="ring" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="none" stroke="rgba(0,0,0,.5)" stroke-width="3"/><circle cx="32" cy="32" r="30" fill="none" stroke="${NEED_COLOR[need]}" stroke-width="3" stroke-dasharray="${len} 400" stroke-linecap="round"/></svg>${u >= 0.75 ? `<span class="need" style="color:${NEED_COLOR[need]}" title="${needWords(d)[need][0]}">${ICON[need]}</span>` : ''}`
}
const whoEls = new Map()
function renderParty(s) {
  for (const d of s.dwarves) {
    let el = whoEls.get(d.id)
    if (!el) {
      el = document.createElement('button')
      el.className = 'who'
      el.dataset.id = d.id
      el.style.setProperty('--c', d.color)
      el.innerHTML = `<span class="disc">${portrait(d)}<span class="ring-slot"></span><span class="act-slot"></span></span><span class="nm">${esc(first(d.name))}</span>`
      $('party').append(el)
      whoEls.set(d.id, el)
    }
    const [icon, what] = activity(d)
    const cls = d.writing || d.doing === 'ponder' ? 'think' : ['fight', 'flee', 'confused'].includes(d.doing) ? 'alarm' : ''
    el.classList.toggle('sel', d.id === selected)
    el.classList.toggle('dead', !!d.dead)
    el.title = `${d.name} · ${what}`
    slot(el.querySelector('.ring-slot'), ring(d))
    slot(el.querySelector('.act-slot'), d.dead || QUIET.has(icon) ? '' : `<span class="act ${cls}">${ICON[icon]}</span>`)
  }
  for (const [id, el] of whoEls) if (!s.dwarves.some((d) => d.id === id)) (el.remove(), whoEls.delete(id))
}
/** Replace an element's content only when it changed, so pointers and hovers are not disturbed. */
function slot(el, html) {
  if (el._html !== html) ((el.innerHTML = html), (el._html = html))
}
$('party').addEventListener('click', (e) => {
  const b = e.target.closest('.who')
  if (b) choose(b.dataset.id, true)
})
function choose(id, focus = true) {
  const d = state?.dwarves.find((x) => x.id === id)
  if (!d || d.dead) return
  if (selected !== id) detail = null
  selected = id
  scene.select(id)
  if (focus) scene.follow(id)
  $('notebook').classList.add('hidden')
  loadDetail(id)
  render(state)
}
function deselect() {
  selected = null
  detail = null
  scene.select(null)
  scene.follow(null)
  $('card').classList.add('hidden')
  $('card')._for = null
  $('notebook').classList.add('hidden')
  if (state) renderParty(state)
}
async function loadDetail(id) {
  const d = await api('/api/dwarf/' + id)
  if (selected !== id || !d) return
  const key = JSON.stringify(d)
  if (detail?._key === key) return
  detail = { ...d, _key: key }
  if (state) renderCard(state)
  if (!$('notebook').classList.contains('hidden')) renderNotebook()
}

// --- the focused card -------------------------------------------------------------------------------------
function renderCard(s) {
  const d = s.dwarves.find((x) => x.id === selected)
  if (!d || !$('notebook').classList.contains('hidden')) return $('card').classList.add('hidden')
  if (d.dead) return deselect()
  const [icon, what, more] = activity(d)
  const needs = needWords(d)
  const lastRev = detail?.history?.filter((h) => !h.failed).at(-1)
  const rules = detail?.habits ? detail.habits.split('\n').filter((l) => /^\s*if\s*\(/.test(l)).length : 0
  const mind = !detail
    ? ''
    : d.writing
      ? `<span class="writing-tag">${ICON.write} Rewriting their habits now…</span>`
      : detail.habits
        ? `Lives by <b>${rules || 'a few'} habit${rules === 1 ? '' : 's'}</b> of their own${d.revisions > 1 ? `, rewritten ${d.revisions - 1}×` : ''}.${lastRev?.note ? ` Latest: <q>${esc(short(lastRev.note, 110))}</q>` : ''}`
        : s.offline
          ? 'Follows the founders’ routine. With no model running, they write no habits of their own.'
          : 'Still writing their first habits.'
  const orders = d.orders.length ? `<ul class="orders">${d.orders.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>` : ''
  const card = $('card')
  card.classList.remove('hidden')
  if (card._for !== d.id) {
    card._for = d.id
    card.innerHTML = `<button class="x" data-close="card" title="Close (Esc)">${ICON.close}</button>
    <div class="card-head"><div class="disc" style="--c:${d.color}">${portrait(d)}</div><div><h2>${esc(d.name)}</h2><div class="trait">${esc(cap(d.trait))}</div></div></div>
    <div class="now"></div><div class="needs"></div><div class="mind"></div>
    <div class="card-actions">
      <button class="btn primary" data-act="talk" ${s.offline ? 'disabled title="No model is running, so words go unheard"' : ''}>${ICON.speak} Talk</button>
      <button class="btn" data-act="notebook">${ICON.book} Notebook</button>
    </div>`
  }
  card.querySelector('.now').classList.toggle('think', icon === 'ponder' || icon === 'write')
  slot(card.querySelector('.now'), `${ICON[icon]}<div>${esc(what)}${more ? `<small>${esc(more)}</small>` : ''}</div>`)
  slot(card.querySelector('.needs'), ['hunger', 'rest', 'health', 'mood'].map((k) => `<div class="${needs[k][1]}">${ICON[k]}${needs[k][0]}</div>`).join(''))
  slot(card.querySelector('.mind'), `${mind}${orders ? `<div style="margin-top:8px">Your orders to them:</div>${orders}` : ''}`)
}
const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : '')
$('card').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act],[data-close]')
  if (!b) return
  if (b.dataset.close) return deselect()
  if (b.dataset.act === 'talk') openSpeak(selected)
  if (b.dataset.act === 'notebook') openNotebook('habits')
})

// --- the notebook: what a dwarf wrote and decided ----------------------------------------------------------
function highlight(code) {
  return esc(code)
    .replace(/(\/\/[^\n]*)/g, '<span class="c">$1</span>')
    .replace(/('[^'\n]*'|&quot;[^\n]*?&quot;|`[^`]*`)/g, '<span class="s">$1</span>')
    .replace(/\b(const|let|if|else|return|for|of|await|async|function|true|false|null|new)\b/g, '<span class="k">$1</span>')
    .replace(/\b(\d+(\.\d+)?)\b/g, '<span class="n">$1</span>')
    .replace(/\bctx\.(\w+)/g, 'ctx.<span class="f">$1</span>')
}
function openNotebook(tab) {
  if (!selected) return
  notebookTab = tab ?? notebookTab
  $('card').classList.add('hidden')
  $('notebook').classList.remove('hidden')
  renderNotebook()
}
function renderNotebook() {
  const d = detail
  const live = state?.dwarves.find((x) => x.id === selected)
  if (!d || !live) return
  const revs = d.history.slice().reverse()
  const tabs = [
    ['habits', 'Habits'],
    ['choices', 'Choices', d.thoughts.length],
    ['rewrites', 'Rewrites', revs.length],
    ['day', 'Their day'],
  ]
  let body = ''
  if (notebookTab === 'habits') {
    body = d.habits
      ? `<p class="lead">These lines are ${esc(first(d.name))}’s own. They run first, every time ${esc(first(d.name))} is free to choose a job. When none of them applies, the founders’ routine below decides.</p><pre class="code">${highlight(d.habits)}</pre>`
      : `<p class="lead">${esc(first(d.name))} has no habits of their own yet${state.offline ? ' (no model is running to write them)' : d.writing ? '. They are writing them now' : ''}. The founders’ routine decides everything.</p>`
    body += `<details><summary>The founders’ routine (shared by every dwarf)</summary><pre class="code">${highlight(d.routine.split("// the founders' routine\n").at(-1))}</pre></details>`
    if (d.orders.length) body += `<h4>Orders they carry</h4><ul class="report">${d.orders.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>`
    if (d.lastError) body += `<div class="err">Last trouble: ${esc(d.lastError.text)}</div>`
  } else if (notebookTab === 'choices') {
    body = `<p class="lead">When their code cannot settle something, it asks a question with a short list of answers. The model weighs each answer; the bars show how likely it found each one.</p>`
    body += d.thoughts.length
      ? d.thoughts
          .slice()
          .reverse()
          .map((t) => {
            const probs = t.probabilities ? t.options.map((o) => ({ o, p: t.probabilities[o] ?? 0 })) : t.options.map((o) => ({ o, p: o === t.value ? 1 : 0 }))
            return `<div class="choice"><div class="q">${esc(t.question)}${t.probabilities ? '' : '<small>(no model: first answer taken)</small>'}</div>${probs
              .map(({ o, p }) => `<div class="prob ${o === t.value ? 'chosen' : ''}"><span>${esc(o)}</span><div class="bar"><i style="width:${Math.max(2, p * 100)}%"></i></div><span>${Math.round(p * 100)}%</span></div>`)
              .join('')}</div>`
          })
          .join('')
      : '<p class="empty">No questions yet. Their code has settled everything by itself so far.</p>'
  } else if (notebookTab === 'rewrites') {
    const why = { order: 'after your order', review: 'after a bad day', arrival: 'on arrival', 'first routine': 'their first habits' }
    body = `<p class="lead">Each rewrite is checked before it takes over: it must type-check and get through five rehearsal holds (starving, a crawler at night, nothing to do, a working day, exhausted with no bed).</p>`
    body += revs.length
      ? revs
          .map((h) =>
            h.failed
              ? `<div class="rev failed"><div class="when">Day ${h.day} · ${esc(why[h.reason] ?? h.reason ?? '')} · did not pass its checks</div><div class="note">${esc(h.problems?.[0] ?? '')}</div></div>`
              : `<div class="rev"><div class="when">Day ${h.day} · ${esc(why[h.reason] ?? h.reason ?? '')}${h.attempts > 1 ? ` · fixed ${h.attempts - 1}× before passing` : ''}</div><div class="note">“${esc(h.note || '…')}”</div>${h.habits ? `<details><summary>The habits they wrote</summary><pre class="code">${highlight(h.habits)}</pre></details>` : ''}${h.before ? `<details><summary>The habits before</summary><pre class="code">${highlight(h.before)}</pre></details>` : ''}</div>`,
          )
          .join('')
      : '<p class="empty">No rewrites yet.</p>'
  } else {
    body = `<h4>Today so far</h4><ul class="report">${d.report.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`
    if (d.yesterday.length) body += `<h4>Yesterday</h4><ul class="report">${d.yesterday.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`
    body += `<h4>Skills</h4><p class="lead">${Object.entries(d.skills)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} <b>${v.toFixed(1)}</b>`)
      .join(' · ')}</p>`
  }
  const html = `<button class="x" data-close="notebook" title="Close (Esc)">${ICON.close}</button>
    <div class="nb-head"><button class="back" data-act="back">‹ ${esc(first(d.name))}’s card</button>
    <h2>${ICON.book}${esc(first(d.name))}’s notebook</h2><p>${esc(cap(d.trait))}</p>
    <div class="tabs">${tabs.map(([k, label, n]) => `<button data-tab="${k}" class="${k === notebookTab ? 'on' : ''}">${label}${n ? `<span class="n">${n}</span>` : ''}</button>`).join('')}</div></div>
    <div class="nb-body">${body}</div>`
  const nb = $('notebook')
  if (nb._html === html) return
  const scroll = nb.querySelector('.nb-body')?.scrollTop ?? 0
  const open = [...nb.querySelectorAll('details')].map((x) => x.open)
  nb.innerHTML = html
  nb._html = html
  nb.querySelectorAll('details').forEach((x, i) => (x.open = !!open[i]))
  if (nb._tab === notebookTab) nb.querySelector('.nb-body').scrollTop = scroll
  nb._tab = notebookTab
}
$('notebook').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab],[data-act],[data-close]')
  if (!b) return
  if (b.dataset.tab) ((notebookTab = b.dataset.tab), renderNotebook())
  if (b.dataset.act === 'back') ($('notebook').classList.add('hidden'), renderCard(state))
  if (b.dataset.close) deselect()
})

// --- labels over dwarves and sites ----------------------------------------------------------------------
const labelEls = new Map()
const siteEls = new Map()
function labels() {
  if (!state || !started) return
  const live = new Set()
  const placed = []
  const heads = scene.heads().sort((a, b) => b.y - a.y)
  for (const { d, x, far } of heads) {
    let { y } = heads.find((h) => h.d === d)
    // Keep tags of dwarves standing close together from covering each other.
    for (let k = 0; k < 6 && placed.some((p) => Math.abs(p.x - x) < 74 && Math.abs(p.y - y) < 21); k++) y -= 21
    placed.push({ x, y })
    live.add(d.id)
    let el = labelEls.get(d.id)
    if (!el) {
      el = document.createElement('div')
      el.className = 'label'
      $('labels').append(el)
      labelEls.set(d.id, el)
    }
    const [icon] = activity(d)
    const think = d.writing || d.doing === 'ponder'
    const sel = d.id === selected
    const html =
      (d.said ? `<div class="bubble">${esc(d.said)}</div>` : sel && d.doing === 'ponder' && d.pondering ? `<div class="ponder">${esc(short(d.pondering, 70))}</div>` : '') +
      `<div class="tag ${think ? 'think' : ''} ${['fight', 'flee', 'confused'].includes(d.doing) ? 'alarm' : ''}"><i style="background:${d.color};color:${d.color}"></i><span>${esc(first(d.name))}</span>${QUIET.has(icon) ? '' : ICON[icon]}</div>`
    if (el._html !== html) ((el.innerHTML = html), (el._html = html))
    el.classList.toggle('sel', sel)
    el.classList.toggle('far', far > 46 && !sel)
    // A tag that would sit under the dock or the HUD is hidden rather than drawn behind it.
    el.classList.toggle('hidden', y > innerHeight - 96 || y < 100)
    el.style.left = x + 'px'
    el.style.top = y + 'px'
  }
  for (const [id, el] of labelEls) if (!live.has(id)) (el.remove(), labelEls.delete(id))
  // Unbuilt sites say what they wait for.
  const liveS = new Set()
  for (const st of state.stations) {
    if (st.built) continue
    const p = scene.project(st.x, 1.25, st.y)
    if (!p) continue
    liveS.add(st.id)
    let el = siteEls.get(st.id)
    if (!el) {
      el = document.createElement('div')
      el.className = 'site-tag'
      $('labels').append(el)
      siteEls.set(st.id, el)
    }
    const short = shortfall(st.kind)
    const html = `${NAMES[st.kind]} · ${short.length ? 'needs ' + short.map(([k, n]) => `${n} ${k}`).join(', ') : 'ready'}`
    let y = p.y
    for (let k = 0; k < 4 && placed.some((q) => Math.abs(q.x - p.x) < 120 && Math.abs(q.y - y) < 20); k++) y -= 20
    placed.push({ x: p.x, y })
    if (el._html !== html) ((el.innerHTML = html), (el._html = html))
    el.classList.toggle('short', short.length > 0)
    el.style.left = p.x + 'px'
    el.style.top = y + 'px'
    el.style.opacity = p.far > 55 ? 0 : 1
  }
  for (const [id, el] of siteEls) if (!liveS.has(id)) (el.remove(), siteEls.delete(id))
}
const short = (t, n) => (t && t.length > n ? t.slice(0, n - 1) + '…' : t)

// --- tools ------------------------------------------------------------------------------------------------
const NAMES = { bed: 'Bed', kitchen: 'Kitchen', forge: 'Forge', mason: 'Mason’s bench' }
const TOOLS = [
  { id: 'look', key: 'Q', label: 'Select', title: 'Select', text: 'Click a dwarf to follow them and open their card. Click the floor to set a spot your words can call “the marked spot”. Drag to move the view.' },
  { id: 'dig', key: 'G', label: 'Dig', title: 'Dig', text: 'Drag across rock to mark it for digging; shift-drag to unmark. Dwarves dig it out and haul what falls: stone, ore from the orange and blue veins, gems from the violet.' },
  { sep: true },
  { id: 'mason', key: 'M', label: 'Mason', title: 'Mason’s bench', text: 'Dresses stone into blocks worth 4 and cuts gems into jewels worth 30.' },
  { id: 'forge', key: 'F', label: 'Forge', title: 'Forge', text: 'Smelts ore and wood into ingots worth 12. Ingots in the stockpile also arm the dwarves against crawlers.' },
  { id: 'kitchen', key: 'K', label: 'Kitchen', title: 'Kitchen', text: 'Cooks a mushroom and wood into two meals. Meals fill a dwarf better than raw mushrooms.' },
  { id: 'bed', key: 'B', label: 'Bed', title: 'Bed', text: 'Dwarves sleep faster in a bed and wake in a better mood.' },
]
const BUILD = ['bed', 'kitchen', 'forge', 'mason']
/** What the stockpile lacks for a station, as [kind, missing] pairs. */
function shortfall(kind) {
  if (!state) return []
  return Object.entries(state.costs[kind]).flatMap(([k, n]) => (state.stock[k] >= n ? [] : [[k, n - state.stock[k]]]))
}
function renderTools(s) {
  const html = TOOLS.map((t) => {
    if (t.sep) return '<span class="tool-sep"></span>'
    const cost = BUILD.includes(t.id) ? Object.entries(s.costs[t.id]) : null
    const lack = cost && shortfall(t.id).length
    return `<button class="tool ${t.id === tool ? 'on' : ''} ${lack ? 'short' : ''} ${cost ? 'priced' : ''}" data-tool="${t.id}">${ICON[t.id]}<span class="lbl">${t.label}</span>${cost ? `<span class="cost">${cost.map(([k, n]) => `<span>${n}${GOOD[k]}</span>`).join('')}</span>` : ''}</button>`
  }).join('')
  if ($('tools')._html !== html) (($('tools').innerHTML = html), ($('tools')._html = html))
}
function setTool(t) {
  tool = t
  scene.setTool(t)
  $('view').style.cursor = t === 'look' ? 'default' : 'crosshair'
  if (state) renderTools(state)
}
$('tools').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tool]')
  if (b) setTool(b.dataset.tool === tool && tool !== 'look' ? 'look' : b.dataset.tool)
})
$('tools').addEventListener('pointerover', (e) => {
  const b = e.target.closest('[data-tool]')
  if (!b || !state) return
  const t = TOOLS.find((x) => x.id === b.dataset.tool)
  let need = ''
  if (BUILD.includes(t.id)) {
    const cost = Object.entries(state.costs[t.id])
    const lack = shortfall(t.id)
    need = `<div class="need ${lack.length ? 'short' : ''}">Costs ${cost.map(([k, n]) => `${n} ${k}`).join(' and ')} · ${lack.length ? `the stockpile lacks ${lack.map(([k, n]) => `${n} ${k}`).join(' and ')}; it is built once they arrive` : 'you have enough'}</div>`
  }
  const r = b.getBoundingClientRect()
  const tip = $('tool-tip')
  tip.innerHTML = `<b>${t.title} <kbd>${t.key}</kbd></b>${t.text}${need}`
  tip.style.left = Math.max(146, Math.min(innerWidth - 146, r.left + r.width / 2)) + 'px'
  tip.classList.remove('hidden')
})
$('tools').addEventListener('pointerleave', () => $('tool-tip').classList.add('hidden'))

// --- pointer on the hold -------------------------------------------------------------------------------
const canvas = $('view')
const DIGGABLE = new Set(['rock', 'copper', 'iron', 'gem'])
const tileAt = (x, y) => (map && x != null ? map.tiles[y * state.W + x] : null)
let downAt = null
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return
  const p = scene.pick(e)
  downAt = { x: e.clientX, y: e.clientY }
  if (tool === 'dig' && p.tile != null) dragging = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, off: e.shiftKey }
})
canvas.addEventListener('pointermove', (e) => {
  const p = scene.pick(e)
  if (tool === 'look' && downAt && e.buttons & 1 && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) scene.follow(null)
  const t = tileAt(p.x, p.y)
  scene.hover(p.tile, tool === 'dig' ? DIGGABLE.has(t) || !!dragging : tool === 'look')
  if (BUILD.includes(tool)) {
    const floor = t === 'floor' || t === 'moss'
    scene.preview(tool, p.x, p.y, !floor ? 'bad' : shortfall(tool).length ? 'short' : 'ok')
  }
  const dc = $('drag-count')
  if (dragging && p.tile != null) {
    dragging.x1 = p.x
    dragging.y1 = p.y
    scene.drag(dragging)
    const n = countRect(dragging)
    dc.innerHTML = dragging.off ? `Unmark ${n.all}` : n.all ? `Dig ${n.all}${n.ore ? ` · ${n.ore} ore` : ''}${n.gem ? ` · ${n.gem} gem` : ''}` : 'No rock here'
    dc.style.left = e.clientX + 'px'
    dc.style.top = e.clientY + 'px'
    dc.classList.remove('hidden')
  } else dc.classList.add('hidden')
})
/** When marked rock can't be reached, mark a one-tile tunnel to it from the nearest open floor a dwarf can reach. */
const OPEN = new Set(['floor', 'moss', 'grass', 'stump', 'crack'])
async function tunnelTo({ rect }) {
  const W = state.W
  const [x0, x1, y0, y1] = [Math.min(rect.x0, rect.x1), Math.max(rect.x0, rect.x1), Math.min(rect.y0, rect.y1), Math.max(rect.y0, rect.y1)]
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (scene.reached(y * W + x)) return
  let best = null
  for (let i = 0; i < map.tiles.length; i++) {
    if (!scene.reached(i) || !OPEN.has(map.tiles[i]) || i / W >= 34) continue
    const x = i % W,
      y = (i / W) | 0
    const d = Math.max(x0 - x, 0, x - x1) + Math.max(y0 - y, 0, y - y1)
    if (!best || d < best.d) best = { x, y, d }
  }
  if (!best) return
  const tx = Math.max(x0, Math.min(x1, best.x)),
    ty = Math.max(y0, Math.min(y1, best.y))
  const a = await api('/api/dig', { x0: best.x, y0: best.y, x1: best.x, y1: ty })
  const b = await api('/api/dig', { x0: best.x, y0: ty, x1: tx, y1: ty })
  const n = (a.marked ?? 0) + (b.marked ?? 0)
  if (n) toast(`Nobody could reach that rock, so a ${n}-tile tunnel to it is marked too.`, 'dig', 'feedback')
  checkReach = { tunnelled: true }
}
function countRect(r) {
  const n = { all: 0, ore: 0, gem: 0 }
  for (let y = Math.min(r.y0, r.y1); y <= Math.max(r.y0, r.y1); y++)
    for (let x = Math.min(r.x0, r.x1); x <= Math.max(r.x0, r.x1); x++) {
      const i = y * state.W + x
      const t = map.tiles[i]
      if (!DIGGABLE.has(t) || !!map.marks[i] !== !!r.off) continue
      n.all++
      if (map.seen[i] && (t === 'copper' || t === 'iron')) n.ore++
      if (map.seen[i] && t === 'gem') n.gem++
    }
  return n
}
canvas.addEventListener('pointerup', async (e) => {
  if (e.button !== 0) return
  const moved = downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5
  downAt = null
  const p = scene.pick(e)
  if (dragging) {
    const r = dragging
    dragging = null
    scene.drag(null)
    $('drag-count').classList.add('hidden')
    const out = await api('/api/dig', { ...r, on: !r.off })
    if (out.marked && !r.off) checkReach = { rect: r }
    if (out.marked) {
      scene.burst((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, r.off ? '#7fd8ff' : '#ffa030', 24)
      toast(r.off ? `${out.marked} tiles unmarked.` : `${out.marked} tiles marked for digging.`, 'dig', 'feedback')
    }
    return
  }
  if (moved) return
  if (BUILD.includes(tool) && p.tile != null) {
    const out = await api('/api/site', { kind: tool, x: p.x, y: p.y })
    if (out.error) return toast(out.error, 'danger', 'feedback')
    scene.burst(out.x, out.y, '#7fd8ff', 40)
    const lack = shortfall(tool)
    toast(`${NAMES[tool]} placed. ${lack.length ? `It waits for ${lack.map(([k, n]) => `${n} more ${k}`).join(' and ')}.` : 'A dwarf will build it soon.'}`, tool, 'feedback')
    if (!e.shiftKey) setTool('look')
    return
  }
  if (tool === 'look') {
    if (p.dwarf) return choose(p.dwarf, true)
    if (p.tile != null) {
      cursor = [p.x, p.y]
      scene.cursor(cursor)
    }
  }
})
canvas.addEventListener('pointerleave', () => (scene.hover(null), scene.preview(null)))
canvas.addEventListener('contextmenu', (e) => e.preventDefault())

// --- speaking ---------------------------------------------------------------------------------------------
const SAY_HOLD = ['Dig a room east of the great hall', 'Build a forge by the stockpile', 'Everyone, cut gems before anything else', 'Dig toward the iron vein', 'Everyone, keep the larder full']
const SAY_ONE = ['keep three meals in stock', 'what are you doing?', 'haul stone before you dig', 'cut every gem you find', 'smelt ore whenever the forge is free', 'how was your day?']
let hintTimer = null,
  hintN = 0
function openSpeak(to) {
  if (!state) return
  if (state.offline) return toast('No model is running here, so the dwarves cannot hear you. The tools still work.', 'speak', 'feedback')
  speakTo = to ?? null
  $('speak').classList.remove('hidden')
  renderSpeakTo()
  $('words').focus()
  rotateHint()
  clearInterval(hintTimer)
  hintTimer = setInterval(rotateHint, 4200)
}
function closeSpeak() {
  $('speak').classList.add('hidden')
  clearInterval(hintTimer)
  $('words').blur()
}
function renderSpeakTo() {
  const alive = state.dwarves.filter((d) => !d.dead)
  $('speak-to').innerHTML =
    `<span class="lbl">To</span><button type="button" class="to ${speakTo ? '' : 'on'}" data-to="">The whole hold</button>` +
    alive.map((d) => `<button type="button" class="to ${speakTo === d.id ? 'on' : ''}" data-to="${d.id}"><i style="background:${d.color}"></i>${esc(first(d.name))}</button>`).join('')
  const who = alive.find((d) => d.id === speakTo)
  $('words').placeholder = who ? `Say something to ${first(who.name)}…` : 'Say something to the hold…'
}
function rotateHint() {
  const list = speakTo ? SAY_ONE : SAY_HOLD
  const line = list[hintN++ % list.length]
  const el = $('speak-hint')
  el.style.opacity = 0
  setTimeout(() => ((el.innerHTML = `Try <q>${esc(line)}</q> · Esc to close`), (el.style.opacity = 1)), 250)
}
$('speak-to').addEventListener('click', (e) => {
  const b = e.target.closest('[data-to]')
  if (!b) return
  speakTo = b.dataset.to || null
  renderSpeakTo()
  rotateHint()
  $('words').focus()
})
$('speak-btn').onclick = () => ($('speak').classList.contains('hidden') ? openSpeak(selected) : closeSpeak())
function reply(html, busy = false) {
  const r = $('speak-reply')
  r.classList.remove('hidden')
  r.classList.toggle('busy', busy)
  r.innerHTML = `${busy ? ICON.ponder : ICON.speak}<div>${html}</div>`
}
$('speak').addEventListener('submit', async (e) => {
  e.preventDefault()
  const text = $('words').value.trim()
  if (!text) return
  $('words').value = ''
  const who = state.dwarves.find((d) => d.id === speakTo)
  reply(`${who ? esc(first(who.name)) + ' is' : 'The hold is'} listening…`, true)
  try {
    const out = await api('/api/words', { text, cursor, to: speakTo })
    if (out.kind === 'order') {
      const all = /whole hold/.test(out.text)
      const ids = all ? state.dwarves.filter((d) => !d.dead).map((d) => d.id) : state.dwarves.filter((d) => out.text.startsWith(d.name)).map((d) => d.id)
      pendingOrder = { ids, at: state.t, words: text }
      reply(`${esc(out.text)}<div class="follow">${all ? 'Every dwarf is' : esc(first(state.dwarves.find((d) => d.id === ids[0])?.name)) + ' is'} rewriting their habits to follow it. Watch for the new code.</div>`)
    } else if (out.kind === 'question') {
      const [name, ...rest] = out.text.split(': ')
      reply(`<b>${esc(name)}</b>: ${esc(rest.join(': '))}`)
    } else if (out.error) {
      // A failed model call is said in the game's words; the detail goes to the console for whoever is debugging.
      console.warn('Emberdeep · words:', out.error)
      reply(`${who ? esc(first(who.name)) : 'The hold'} didn’t catch that. Try again, or say it more simply.`)
    } else reply(esc(out.text ?? ''))
    if (out.at) (scene.focus(out.at[0], out.at[1]), scene.burst(out.at[0], out.at[1], '#ffa030', 30))
  } catch (err) {
    console.warn('Emberdeep · words:', err)
    reply('The words were lost on the way. Try again.')
  }
})

// --- events: toasts, moments, dawn --------------------------------------------------------------------
const seenLog = new Set()
const logKey = (l) => l.t + ':' + l.text
let taught = {}
// The world's log calls a mason's bench "mason"; the interface says it in full.
const told = (text) => text.replace(/\b(built|raised|placed) a mason\b/g, '$1 a mason’s bench')
function toast(html, icon = 'star', kind = '', onclick = null) {
  const box = $('toasts')
  const el = document.createElement('div')
  el.className = 'toast ' + kind
  el.innerHTML = (ICON[icon] ?? GOOD[icon] ?? ICON.star) + `<span>${html}</span>`
  if (onclick) el.onclick = onclick
  box.prepend(el)
  while (box.children.length > 3) box.lastChild.remove()
  setTimeout(() => el.classList.add('out'), kind === 'milestone' ? 6500 : 4800)
  setTimeout(() => el.remove(), kind === 'milestone' ? 7200 : 5500)
}
function readLog(s) {
  for (const l of s.log) {
    const key = logKey(l)
    if (seenLog.has(key)) continue
    seenLog.add(key)
    event(l, s)
  }
}
function event(l, s) {
  const routine = l.text.match(/^(.*) takes up a new routine: “(.*)”$/)
  if (l.kind === 'routine' && routine) {
    const d = s.dwarves.find((x) => x.name === routine[1])
    const ordered = pendingOrder?.ids.includes(d?.id)
    if (ordered) {
      pendingOrder.ids = pendingOrder.ids.filter((x) => x !== d.id)
      if (!$('speak').classList.contains('hidden')) reply(`New habits for <b>${esc(first(d.name))}</b>: <q>${esc(short(routine[2], 160))}</q><div class="follow"><a href="#" data-nb="${d.id}" style="color:var(--ember)">Read the code they wrote</a></div>`)
    }
    if (!taught.routine && d) {
      teach('routine')
      return moment({
        kicker: [ICON.write, 'A dwarf rewrote their own code'],
        title: `${first(d.name)} has new habits`,
        quote: short(routine[2], 150),
        text: `${first(d.name)} ${ordered ? 'took your order and' : ''} wrote new lines of TypeScript that now decide what they do. Before taking over, the code had to type-check and survive five rehearsals in invented holds.`,
        actions: [['Read the habits', () => (choose(d.id, true), openNotebook('habits'))], ['Carry on', null, true]],
      })
    }
    return toast(`New habits for <b>${esc(first(routine[1]))}</b>: <q>${esc(short(routine[2], 90))}</q>`, 'write', 'routine', () => d && (choose(d.id, true), openNotebook('rewrites')))
  }
  switch (l.kind) {
    case 'milestone':
      return toast(esc(told(l.text)), 'star', 'milestone')
    case 'build':
      return toast(esc(told(l.text)), 'build', 'milestone')
    case 'find':
      return toast(esc(told(l.text)), 'dig')
    case 'craft':
      return toast(esc(told(l.text)), 'jewel', 'milestone')
    case 'fight':
      return toast(esc(told(l.text)), 'fight')
    case 'plan':
      return toast(esc(told(l.text)), 'orders', '', () => openDrawer('orders'))
    case 'dawn':
      return dawn(s)
    case 'danger':
      if (taught['danger' + s.day]) return toast(esc(told(l.text)), 'danger', 'danger')
      teach('danger' + s.day)
      return moment({
        kind: 'danger',
        kicker: [ICON.danger, 'Night falls'],
        title: 'Crawlers in the hold',
        text: 'Something has crawled out of the crack in the north. Each dwarf fights or flees as their habits say. Ingots in the stockpile arm them; wounded dwarves heal in their sleep.',
        actions: [['Carry on', null, true]],
      })
    case 'death':
      return moment({ kind: 'danger', kicker: [ICON.danger, 'A loss'], title: esc(told(l.text)), text: 'The clan grieves. The others go on.', actions: [['Carry on', null, true]] })
    case 'arrival': {
      if (l.t <= START + 1) return
      const [, name = l.text, trait = ''] = l.text.match(/^(.*?), (.*), arrives from the surface\.$/) ?? []
      return moment({
        kicker: [ICON.star, 'A newcomer'],
        title: `${esc(name)} arrives`,
        text: `${esc(first(name))} is ${esc(trait)}. The hold’s wealth drew them in from the surface.${s.offline ? '' : ' They will write their first habits from their nature.'}`,
        actions: [['Carry on', null, true]],
      })
    }
  }
}
/** The first time a dwarf's code asks the model a question, say what is going on. */
function noticeThinking(s) {
  if (taught.ponder) return
  const d = s.dwarves.find((x) => !x.dead && x.doing === 'ponder' && x.pondering)
  if (!d) return
  teach('ponder')
  toast(`${esc(first(d.name))}’s code asked a question: <q>${esc(short(d.pondering, 60))}</q> The model is weighing the answers. Click to see the odds.`, 'ponder', 'routine', () => (choose(d.id, true), openNotebook('choices')))
}
function teach(k) {
  taught[k] = true
  if (state) store.set('taught:' + state.seed, taught)
}
let resumeAfter = false
function moment({ kind = '', kicker, title, quote, text, actions }) {
  if (!state || state.end) return
  if (!$('moment').classList.contains('hidden')) return toast(title, 'star')
  resumeAfter = !state.paused
  if (!state.paused) clock({ paused: true })
  $('moment').className = kind
  $('dawn').classList.add('hidden')
  $('moment-body').innerHTML = `<div class="kicker">${kicker[0]}${kicker[1]}</div><h2>${title}</h2>${quote ? `<blockquote>“${esc(quote)}”</blockquote>` : ''}<p>${text}</p>`
  $('moment-actions').innerHTML = ''
  for (const [label, fn, primary] of actions) {
    const b = document.createElement('button')
    b.className = 'btn' + (primary ? ' primary' : '')
    b.textContent = label
    b.onclick = () => {
      $('moment').classList.add('hidden')
      if (resumeAfter) clock({ paused: false })
      fn?.()
    }
    $('moment-actions').append(b)
  }
  $('moment-actions').lastChild.focus()
}
function dawn(s) {
  const left = s.goal.days - s.day + 1
  const el = $('dawn')
  el.className = left <= 3 ? 'late' : ''
  el.innerHTML = `<div class="d">Day ${s.day}</div><div class="s">${left <= 1 ? 'The last day' : `${left} days left`} · ${s.wealth} of ${s.goal.wealth} wealth</div>`
  void el.offsetWidth
  el.classList.remove('hidden')
  clearTimeout(el._t)
  el._t = setTimeout(() => el.classList.add('hidden'), 3700)
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-nb]')
  if (!a) return
  e.preventDefault()
  closeSpeak()
  choose(a.dataset.nb, true)
  openNotebook('habits')
})

// --- first-minute hints ---------------------------------------------------------------------------------
// After the first steps, one standing hint returns whenever the hold runs out of rock to dig for a while.
let idleSince = 0
function outOfWork(s) {
  const living = s.dwarves.filter((d) => !d.dead)
  const quiet = living.filter((d) => QUIET.has(d.doing)).length
  const now = performance.now()
  if (s.paused || s.marked > 0 || quiet * 2 < living.length) return ((idleSince = 0), false)
  idleSince ||= now
  return now - idleSince > 6000
}
function hints(s) {
  const idle = outOfWork(s)
  return [
    { done: !idle, at: () => document.querySelector('[data-tool="dig"]'), html: `<b>Your dwarves have run out of work.</b> Mark more rock <kbd>G</kbd>. The veins are where the wealth is.` },
    { done: s.did.dig, at: () => document.querySelector('[data-tool="dig"]'), html: `<span class="step">1</span><b>Dig for treasure.</b> Press <kbd>G</kbd> and drag across rock. Glinting veins hold ore and gems.${s.paused ? ' Time starts when you do.' : ''}` },
    { done: s.did.mason, at: () => document.querySelector('[data-tool="mason"]'), html: `<span class="step">2</span>Place a <b>mason’s bench</b> on open floor <kbd>M</kbd>. It turns gems into jewels worth 30.` },
    { done: s.did.forge, at: () => document.querySelector('[data-tool="forge"]'), html: `<span class="step">3</span>Place a <b>forge</b> <kbd>F</kbd>. Ore and wood become ingots worth 12.` },
    { done: s.did.speak || s.offline, at: () => $('speak-btn'), html: `<span class="step">4</span><b>Tell your dwarves what you need.</b> Click one and Talk, or press <kbd>Enter</kbd>. They rewrite their own habits to follow you.` },
  ]
}
function renderHint(s) {
  const el = $('hint')
  const next = store.get('hints-off', false) || s.end ? null : hints(s).find((h) => !h.done)
  if (intro && s.did.dig) {
    intro = false
    if (s.paused) (clock({ paused: false }), toast('Time runs. The dwarves set to work.', 'dig', 'feedback'))
  }
  const busy = ['speak', 'moment', 'notebook', 'chronicle', 'orders', 'help'].some((id) => !$(id).classList.contains('hidden'))
  if (!next || busy) return el.classList.add('hidden')
  if ($('hint-text')._html !== next.html) (($('hint-text').innerHTML = next.html), ($('hint-text')._html = next.html))
  el.classList.remove('hidden')
  const anchor = next.at()?.getBoundingClientRect()
  if (anchor) {
    const w = el.offsetWidth
    const cx = anchor.left + anchor.width / 2
    const left = Math.max(16 + w / 2, Math.min(innerWidth - 16 - w / 2, cx))
    el.style.left = left + 'px'
    el.style.setProperty('--arrow', w / 2 + (cx - left) + 'px')
  }
}
$('hint-skip').onclick = () => (store.set('hints-off', true), $('hint').classList.add('hidden'))

// --- drawers: chronicle, orders, help -----------------------------------------------------------------
function openDrawer(id) {
  const el = $(id)
  const open = el.classList.contains('hidden')
  for (const x of ['chronicle', 'orders']) $(x).classList.add('hidden')
  if (open) el.classList.remove('hidden')
  if (id === 'chronicle') renderChronicle(state)
  if (id === 'orders') renderOrders(state)
}
function renderChronicle(s) {
  let day = null
  const html = s.log
    .filter((l) => l.kind !== 'dawn')
    .slice()
    .reverse()
    .map((l) => {
      const head = l.day !== day ? `<div class="day">Day ${l.day}</div>` : ''
      day = l.day
      return head + `<div class="ev ${l.kind}"><span class="h">${pad(l.hour)}:00</span><span>${esc(told(l.text))}</span></div>`
    })
    .join('')
  const el = $('chronicle-list')
  if (el._html !== html) ((el.innerHTML = html), (el._html = html))
}
const WORK = {
  dig: ['dig', 'Dig', 'marked rock'],
  haul: ['haul', 'Haul', 'loose goods to the stockpile'],
  harvest: ['harvest', 'Harvest', 'ripe mushrooms on the moss'],
  craft: ['craft', 'Craft', 'at kitchens, forges and benches'],
  build: ['build', 'Build', 'placed sites, once materials are in'],
  chop: ['chop', 'Chop', 'trees on the surface, for wood'],
}
function renderOrders(s) {
  const everyone = s.orders
  const personal = s.dwarves.filter((d) => !d.dead && d.orders.length)
  const html = `<h2>The hold’s plan</h2><button class="x" data-close="orders">${ICON.close}</button>
    <p class="sub">A free dwarf works down this list, unless one of their own habits comes first. Each dawn the steward reorders it from what the hold needs.</p>
    <ol class="prio">${s.plan.priorities.map((p) => `<li>${ICON[WORK[p]?.[0] ?? 'idle']}<div><b>${WORK[p]?.[1] ?? p}</b> <span>${WORK[p]?.[2] ?? ''}</span></div></li>`).join('')}</ol>
    ${s.plan.note ? `<div class="steward-note">The steward: “${esc(s.plan.note)}”</div>` : ''}
    <h3>Your standing orders</h3>
    ${everyone.length || personal.length ? '' : `<p class="muted">None yet. ${s.offline ? 'With no model running, spoken orders go unheard.' : 'Speak to give one, such as “Everyone, cut gems before anything else”. The dwarves fold it into their habits.'}</p>`}
    ${everyone.map((o) => `<p class="muted"><b style="color:var(--text)">Everyone:</b> ${esc(o)}</p>`).join('')}
    ${personal.map((d) => d.orders.map((o) => `<p class="muted"><b style="color:var(--text)">${esc(first(d.name))}:</b> ${esc(o)}</p>`).join('')).join('')}`
  const el = $('orders')
  if (el._html !== html) ((el.innerHTML = html), (el._html = html))
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-close]')
  if (b && ['chronicle', 'orders', 'help'].includes(b.dataset.close)) $(b.dataset.close).classList.add('hidden')
})
$('open-chronicle').innerHTML = ICON.chronicle + '<span>Chronicle</span>'
$('open-orders').innerHTML = ICON.orders + '<span>Plan</span>'
$('open-help').innerHTML = ICON.help
$('open-chronicle').onclick = () => openDrawer('chronicle')
$('open-orders').onclick = () => openDrawer('orders')
$('open-help').onclick = () => $('help').classList.toggle('hidden')
$('speak-btn').querySelector('.ic-wrap').innerHTML = ICON.speak
$('help').innerHTML = `<h2>Controls</h2><button class="x" data-close="help">${ICON.close}</button><table>
  <tr><td>Move the view</td><td>Drag, or W A S D / arrow keys</td></tr>
  <tr><td>Turn and zoom</td><td>Right-drag, mouse wheel</td></tr>
  <tr><td>Select a dwarf</td><td>Click them or their portrait · Tab for the next</td></tr>
  <tr><td>Speak</td><td>Enter, or Talk on a dwarf’s card</td></tr>
  <tr><td>Dig</td><td>G, then drag over rock · shift-drag unmarks</td></tr>
  <tr><td>Build</td><td>M mason · F forge · K kitchen · B bed · shift-click to place several</td></tr>
  <tr><td>Pause · speed</td><td>Space · 1 2 3</td></tr>
  <tr><td>Plan · chronicle · notebook</td><td>O · L · N</td></tr>
  <tr><td>Back out</td><td>Esc</td></tr></table>`

// --- title and end ----------------------------------------------------------------------------------------
function onNewHold(s) {
  taught = store.get('taught:' + s.seed, {})
  seenLog.clear()
  for (const l of s.log) seenLog.add(logKey(l))
  lastWealth = null
  for (const el of whoEls.values()) el.remove()
  whoEls.clear()
  $('goal-bar').querySelectorAll('.tick').forEach((t) => t.remove())
  // A finished hold opens on its end card; any other opens on the title.
  if (!started && s.end) (($('title').classList.add('hidden')), begin(false))
  else if (!started) titleScreen(s)
}
function titleScreen(s) {
  if (!s.paused) clock({ paused: true })
  const actions = $('title-actions')
  actions.innerHTML = ''
  const button = (label, primary, fn) => {
    const b = document.createElement('button')
    b.className = 'btn' + (primary ? ' primary' : '')
    b.textContent = label
    b.onclick = fn
    actions.append(b)
    return b
  }
  const inProgress = !s.end && s.t > START + 30
  if (inProgress) {
    button(`Continue · day ${s.day}, ${s.wealth} wealth`, true, () => begin(false))
    const again = button('New hold', false, () => (again.dataset.sure ? newHold() : ((again.dataset.sure = 1), (again.textContent = 'Abandon this hold?'))))
  } else if (s.end) button('Found a new hold', true, newHold)
  else button('Begin', true, () => begin(true))
  $('title-note').textContent = s.offline ? 'No model is running here: the dwarves keep the habits they have, and spoken words go unheard.' : ''
  actions.querySelector('.primary')?.focus()
}
async function newHold() {
  document.body.classList.remove('screen-open')
  await api('/api/new', {})
  version = -1
  state = null
  map = null
  selected = null
  started = false
  $('end').classList.add('hidden')
  $('title').classList.remove('hidden')
  $('title-actions').innerHTML = '<div class="loading">Lighting the lanterns…</div>'
  $('hud').classList.add('hidden')
  $('dock').classList.add('hidden')
  deselect()
}
function begin(fresh) {
  started = true
  $('title').classList.add('hidden')
  $('hud').classList.remove('hidden')
  $('dock').classList.remove('hidden')
  $('speak-btn').classList.toggle('mute', !!state.offline)
  $('speak-btn').title = state.offline ? 'No model is running, so words go unheard' : 'Speak to the hold or a dwarf (Enter)'
  intro = fresh && !state.did.dig && !store.get('hints-off', false)
  if (!intro) clock({ paused: false })
  render(state)
}
let endShown = null
$('tale').onclick = () => ($('tale').classList.add('hidden'), newHold())
function renderEnd(s) {
  if (!s.end) return void ((endShown = null), $('tale').classList.add('hidden'))
  if (endShown === s.seed) return
  endShown = s.seed
  const st = s.story
  const fell = st.dwarves.every((d) => d.dead)
  $('end').classList.toggle('lost', !s.end.won)
  const m = st.made ?? {}
  $('end-inner').innerHTML = `<div class="verdict">${s.end.won ? 'The Hold Prospers' : fell ? 'The Hold Falls Silent' : 'The Clan Moves On'}</div>
    <p class="verdict-sub">${esc(s.end.text)}</p>
    <div class="tally">
      <div><b>${st.wealth}</b><span>wealth of ${s.goal.wealth}</span></div>
      <div><b>${st.day}</b><span>days</span></div>
      <div><b>${st.dug}</b><span>tiles dug</span></div>
      <div><b>${st.built}</b><span>workshops & beds</span></div>
      <div><b>${m.jewel ?? 0}</b><span>jewels cut</span></div>
      <div><b>${m.ingot ?? 0}</b><span>ingots smelted</span></div>
      <div><b>${st.rewrites}</b><span>habits rewritten</span></div>
      <div><b>${st.slain}</b><span>crawlers slain</span></div>
    </div>
    <div class="clan">${st.dwarves.map((d) => `<div class="${d.dead ? 'gone' : ''}"><span class="disc" style="--c:${d.color}">${portrait(d)}</span><b>${esc(first(d.name))}</b>${d.dead ? 'fallen' : d.revisions ? `${d.revisions} rewrite${d.revisions === 1 ? '' : 's'}` : 'kept the old ways'}</div>`).join('')}</div>
    ${st.moments.length ? `<div class="moments">${st.moments.slice(-6).map((l) => `<div><span>Day ${l.day}</span><span>${esc(told(l.text))}</span></div>`).join('')}</div>` : ''}
    <div class="end-actions"><button class="btn primary" id="end-new">Found a new hold</button><button class="btn" id="end-look">Look around</button></div>`
  $('end').classList.remove('hidden')
  document.body.classList.add('screen-open')
  $('end-new').onclick = newHold
  $('end-look').onclick = () => ($('end').classList.add('hidden'), document.body.classList.remove('screen-open'), $('tale').classList.remove('hidden'))
  closeSpeak()
  $('hint').classList.add('hidden')
}

// --- clock and keys ---------------------------------------------------------------------------------------
$('pause').onclick = () => clock({ paused: !state?.paused })
document.querySelectorAll('[data-speed]').forEach((b) => (b.onclick = () => clock({ speed: Number(b.dataset.speed), paused: false })))
const held = new Set()
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') {
    if (e.key === 'Escape') closeSpeak()
    return
  }
  if (!started) return
  const k = e.key.toLowerCase()
  held.add(k)
  if (e.key === ' ') (e.preventDefault(), clock({ paused: !state?.paused }))
  else if (['1', '2', '3'].includes(e.key)) clock({ speed: [1, 2, 4][Number(e.key) - 1], paused: false })
  else if (k === 'q') setTool('look')
  else if (k === 'g') setTool('dig')
  else if (k === 'm') setTool('mason')
  else if (k === 'f') setTool('forge')
  else if (k === 'k') setTool('kitchen')
  else if (k === 'b') setTool('bed')
  else if (k === 'l') openDrawer('chronicle')
  else if (k === 'o') openDrawer('orders')
  else if (k === 'n') selected && ($('notebook').classList.contains('hidden') ? openNotebook() : ($('notebook').classList.add('hidden'), renderCard(state)))
  else if (e.key === '?' || k === 'h') $('help').classList.toggle('hidden')
  else if (e.key === 'Tab') {
    e.preventDefault()
    const alive = state.dwarves.filter((d) => !d.dead)
    const i = alive.findIndex((d) => d.id === selected)
    choose(alive[(i + 1) % alive.length].id, true)
  } else if (e.key === 'Enter') (e.preventDefault(), openSpeak(selected))
  else if (e.key === 'Escape') {
    if (!$('moment').classList.contains('hidden')) return $('moment-actions').lastChild.click()
    if (!$('help').classList.contains('hidden')) return $('help').classList.add('hidden')
    if (tool !== 'look') return setTool('look')
    if (!$('chronicle').classList.contains('hidden') || !$('orders').classList.contains('hidden')) return ($('chronicle').classList.add('hidden'), $('orders').classList.add('hidden'))
    if (!$('notebook').classList.contains('hidden')) return ($('notebook').classList.add('hidden'), renderCard(state))
    deselect()
  }
})
addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()))
addEventListener('blur', () => held.clear())
document.addEventListener('pointerdown', (e) => {
  // A click on the hold closes the speaking panel unless it is mid-reply.
  if (!$('speak').classList.contains('hidden') && e.target === canvas) closeSpeak()
})
function keys() {
  const k = 0.5
  if (held.has('a') || held.has('arrowleft')) scene.pan(-k, 0)
  if (held.has('d') || held.has('arrowright')) scene.pan(k, 0)
  if (held.has('w') || held.has('arrowup')) scene.pan(0, k)
  if (held.has('s') || held.has('arrowdown')) scene.pan(0, -k)
}
setTool('look')
