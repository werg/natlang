// The overseer's interface. It polls the hold, draws it, and sends words, marks and sites to the server.
// Everything on screen is either the game's goal and clock, the clan, the tools, or something the overseer
// asked to see. Events surface as brief toasts; the important ones pause the hold with a callout.
import { createScene } from '/scene.mjs'
import { ICON, GOOD } from '/icons.mjs'
import { createAudio } from '/audio.mjs'

const $ = (id) => document.getElementById(id)
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const first = (name) => String(name ?? '').split(' ')[0]
const pad = (n) => String(n).padStart(2, '0')
const audio = createAudio()
const scene = createScene($('view'), { onSound: (kind) => audio.play(kind) })
addEventListener('resize', () => scene.resize())
scene.resize()
addEventListener('pointerdown', () => audio.unlock(), { once: true })
addEventListener('keydown', () => audio.unlock(), { once: true })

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
  checkReach = 0,
  forgeEditing = false,
  forgeDraft = '',
  forgeReport = null,
  forgeBusy = false,
  mentorBusy = false,
  lastSirenAt = 0,
  merchantOpen = false,
  merchantBusy = false,
  merchantReply = null,
  dilemmaOpenId = null,
  dilemmaMinimizedId = null,
  dilemmaBusy = false,
  observatoryOpen = false,
  liveStreamEvents = [],
  seenCodeEventIds = new Set(),
  flashCodeEventIds = new Map(),
  activeCamPreset = null,
  followActiveCoder = false,
  lastTrackedCoderId = null,
  focusedDiffVersion = null,
  showcaseBusy = false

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

let lastApiToastAt = 0
async function api(path, body, { silent = false } = {}) {
  let r
  try {
    r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})
  } catch (err) {
    if (!silent && Date.now() - lastApiToastAt > 4000) {
      lastApiToastAt = Date.now()
      toast('Connection to Emberdeep hiccuped. Retrying…', 'danger', 'feedback')
    }
    throw err
  }
  let data = null
  try {
    data = await r.json()
  } catch {
    data = null
  }
  if (!r.ok) {
    const msg = data?.error || data?.problems?.[0] || `Request failed (${r.status})`
    if (!silent && Date.now() - lastApiToastAt > 1500) {
      lastApiToastAt = Date.now()
      toast(esc(msg), 'danger', 'feedback')
    }
    throw new Error(msg)
  }
  return data
}
const clock = (body) => api('/api/clock', body).then((c) => state && Object.assign(state, c, { _clock: true }) && renderTime(state)).catch(() => {})

// --- polling and the frame loop -------------------------------------------------------------------------
async function poll() {
  try {
    const s = await api('/api/state?v=' + version, undefined, { silent: true })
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
  updatePopups()
  renderMinimap()
  requestAnimationFrame(loop)
}
requestAnimationFrame(loop)

// --- words for what dwarves do and feel -----------------------------------------------------------------
const MADE = { meal: 'Cooking a meal', ale: 'Brewing mushroom ale', ingot: 'Smelting an ingot', block: 'Dressing a stone block', jewel: 'Cutting a jewel', runegear: 'Enchanting runic gear', bolt: 'Loading ballista bolts' }
/** [icon, headline, detail] for what a dwarf is doing, in plain words. */
function activity(d) {
  if (d.dead) return ['idle', 'Fallen', '']
  if (d.liveCoding) return ['gear', 'Live-coding new habits', d.liveCodingReason ? `Triggered by ${d.liveCodingReason.replace(/_/g, ' ')}` : 'Synthesizing concurrency & logistics code']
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
  renderCamBar(s)
  renderObservatoryPill(s)
  renderObservatoryStrip(s)
  renderTinkerPill(s)
  renderGoal(s)
  renderParty(s)
  renderTools(s)
  renderCard(s)
  renderEventBanners(s)
  readLog(s)
  spawnPopups(s)
  spawnBondIcons(s)
  noticeThinking(s)
  syncActiveCoderCamera(s)
  renderHint(s)
  renderEnd(s)
  if (!$('chronicle').classList.contains('hidden')) renderChronicle(s)
  if (!$('orders').classList.contains('hidden')) renderOrders(s)
  if (!$('tinker-drawer').classList.contains('hidden')) renderTinkerDrawer(s)
  if (merchantOpen) renderMerchantModal(s)
  if (s.dilemma && dilemmaOpenId !== s.dilemma.id && dilemmaMinimizedId !== s.dilemma.id && !s.end) openDilemmaModal(s)
  else if (!s.dilemma && !$('dilemma-modal').classList.contains('hidden')) $('dilemma-modal').classList.add('hidden')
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
    ['wood', st.wood, 'Wood: for beds, kitchens, meals, taverns and ingots', true],
    ['stone', st.stone, 'Stone: builds workshops; a mason dresses it into blocks (4)', wanted.has('stone')],
    ['ore', st.ore, 'Ore: worth nothing until a forge smelts it with wood into ingots (12)', false],
    ['gem', st.gem, 'Gems: cut into jewels (30) or enchanted into runic gear (55)', false],
    ['ale', st.ale ?? 0, 'Mushroom Ale (6 each): boosts dwarf mood, speed and friendships', false],
    ['ingot', st.ingot, 'Ingots (12 each): arm dwarves against crawlers and feed the Enchanter', false],
    ['block', st.block, 'Stone blocks (4 each)', false],
    ['jewel', st.jewel, 'Jewels (30 each)', false],
    ['runegear', st.runegear ?? 0, 'Masterwork Runic Gear (55 each): buffs all dwarves’ fighting & mining!', false],
    ['relic', st.relic ?? 0, 'Ancient Relics (60 each once hauled to the Great Hall!)', false],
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
  if (selected !== id) {
    detail = null
    forgeEditing = false
    forgeReport = null
  }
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
  forgeEditing = false
  forgeReport = null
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
  if (!$('notebook').classList.contains('hidden') && !forgeEditing) renderNotebook()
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
    <div class="card-head"><div class="disc" style="--c:${d.color}">${portrait(d)}</div><div><h2>${esc(d.name)}</h2><div class="guild-row"></div><div class="trait">${esc(cap(d.trait))}</div></div></div>
    <div class="now"></div><div class="needs"></div><div class="bonds-box"></div><div class="mind"></div>
    <div class="card-actions">
      <button class="btn primary" data-act="talk" ${s.offline ? 'disabled title="No model is running, so words go unheard"' : ''}>${ICON.speak} Talk</button>
      <button class="btn" data-act="notebook">${ICON.code} Code Forge</button>
    </div>`
  }
  const guild = d.guild ?? detail?.guild
  const lineage = d.lineage ?? detail?.lineage
  const mentorPartner = d.mentorPartner ?? detail?.mentorPartner
  const guildHtml =
    (guild ? `<span class="guild-pill">${ICON.guild} ${esc(guild.title)}</span>` : '') +
    (lineage ? `<span class="lineage-pill" title="Mentored by ${esc(lineage.masterName)} · Patterns: ${esc((lineage.patterns ?? []).join(', ') || 'guild craft')}">${ICON.mentor} Gen ${lineage.generation} · ${esc(first(lineage.masterName))}</span>` : '') +
    (d.aleBuff ? `<span class="ale-pill">${ICON.tavern} Ale Cheer</span>` : '')
  slot(card.querySelector('.guild-row'), guildHtml)
  card.querySelector('.now').classList.toggle('think', icon === 'ponder' || icon === 'write')
  slot(card.querySelector('.now'), `${ICON[icon]}<div>${esc(what)}${more ? `<small>${esc(more)}</small>` : ''}</div>`)
  slot(card.querySelector('.needs'), ['hunger', 'rest', 'health', 'mood'].map((k) => `<div class="${needs[k][1]}">${ICON[k]}${needs[k][0]}</div>`).join(''))
  const bondsList = detail?.bonds ?? []
  const topSkills = detail?.skills ? Object.entries(detail.skills).sort((a, b) => b[1] - a[1]).slice(0, 3) : []
  const mentorBtnHtml = mentorPartner
    ? `<button type="button" class="btn mentor-btn" data-act="mentor" ${mentorBusy ? 'disabled' : ''} title="Hold a Tavern Mentorship Session (Bond +${mentorPartner.bond}): distill ${esc(first(mentorPartner.masterName))}’s verified habits into ${esc(first(mentorPartner.apprenticeName))}">${ICON.mentor} ${mentorBusy ? 'Mentoring…' : mentorPartner.role === 'master' ? `Mentor Apprentice (${esc(first(mentorPartner.apprenticeName))})` : `Mentor from ${esc(first(mentorPartner.masterName))}`}</button>`
    : ''
  const bondsHtml =
    `<div class="sec-head"><span>Social Bonds &amp; Guild Tree</span></div>` +
    (bondsList.length
      ? `<div class="bond-rows">${bondsList
          .slice(0, 3)
          .map((b) => {
            const pos = b.score >= 0
            const cls = b.status === 'ally' || b.status === 'friend' ? 'pos' : b.status === 'rival' || b.status === 'feud' ? 'neg' : 'neu'
            const pct = Math.min(100, Math.abs(b.score) * 10)
            return `<div class="bond-row ${cls}" title="${esc(b.lastReason || b.status)}"><span class="bn">${pos ? ICON.heart : ICON.spark} ${esc(first(b.with))}</span><span class="bbar"><i style="width:${Math.max(8, pct)}%"></i></span><span class="bst">${esc(b.status)}</span></div>`
          })
          .join('')}</div>`
      : '<div class="bond-empty">Still getting to know the clan.</div>') +
    mentorBtnHtml +
    (topSkills.length
      ? `<div class="guild-bars">${topSkills
          .map(([k, v]) => `<div class="gbar"><span>${esc(k)}</span><div><i style="width:${Math.min(100, v * 10)}%"></i></div><b>${v.toFixed(1)}</b></div>`)
          .join('')}</div>`
      : '')
  slot(card.querySelector('.bonds-box'), bondsHtml)
  slot(card.querySelector('.mind'), `${mind}${orders ? `<div style="margin-top:8px">Your orders to them:</div>${orders}` : ''}`)
}
const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : '')
async function runMentorship(dwarfId) {
  if (!dwarfId || mentorBusy) return
  mentorBusy = true
  if (state) renderCard(state)
  try {
    const out = await api(`/api/dwarf/${dwarfId}/mentor`, {})
    if (out.ok) {
      audio.play('mentor')
      toast(`<b>Guild Mentorship:</b> ${esc(first(out.master))} mentored ${esc(first(out.apprentice))} (Gen ${out.generation})!`, 'mentor', 'milestone')
      await loadDetail(dwarfId)
    } else {
      audio.play('rival')
      toast(out.error || 'Mentorship session could not start.', 'danger')
    }
  } finally {
    mentorBusy = false
    if (state) renderCard(state)
  }
}
$('card').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act],[data-close]')
  if (!b) return
  if (b.dataset.close) return deselect()
  if (b.dataset.act === 'talk') openSpeak(selected)
  if (b.dataset.act === 'notebook') openNotebook('habits')
  if (b.dataset.act === 'mentor') runMentorship(selected)
})

// --- the notebook: what a dwarf wrote and decided ----------------------------------------------------------
// Single-pass TypeScript tokenizer: never corrupts comments/strings and vividly highlights Emberdeep's
// distributed runtime APIs (ctx.locks, ctx.logistics, ctx.flow, ctx.board).
const TS_TOK = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)|\b(ctx)\.(locks|logistics|flow|board)\.(\w+)|\b(ctx)\.(\w+)|\b(const|let|var|if|else|return|for|of|in|while|await|async|function|try|catch|throw|new|typeof|true|false|null|undefined|break|continue)\b|\b(\d+(?:\.\d+)?)\b/g
function highlight(code) {
  const src = String(code ?? '')
  let out = ''
  let pos = 0
  TS_TOK.lastIndex = 0
  let m
  while ((m = TS_TOK.exec(src))) {
    if (m.index > pos) out += esc(src.slice(pos, m.index))
    if (m[1]) out += `<span class="c">${esc(m[1])}</span>`
    else if (m[2]) out += `<span class="s">${esc(m[2])}</span>`
    else if (m[3]) out += `<span class="ctx">${m[3]}</span>.<span class="api">${m[4]}</span>.<span class="fn">${esc(m[5])}</span>`
    else if (m[6]) out += `<span class="ctx">${m[6]}</span>.<span class="f">${esc(m[7])}</span>`
    else if (m[8]) out += `<span class="k">${m[8]}</span>`
    else if (m[9]) out += `<span class="n">${m[9]}</span>`
    pos = TS_TOK.lastIndex
  }
  if (pos < src.length) out += esc(src.slice(pos))
  return out
}
function highlightLines(code) {
  const lines = String(code ?? '').split('\n')
  return `<pre class="code code-lined">${lines
    .map((line, i) => `<span class="cl"><i class="ln">${i + 1}</i><span class="lc">${highlight(line) || ' '}</span></span>`)
    .join('')}</pre>`
}
function renderDiff(diff) {
  if (!Array.isArray(diff) || !diff.length) return ''
  const changed = diff.some((x) => x.kind !== 'same')
  if (!changed) return ''
  return `<div class="diff-box">${diff
    .map(
      (l) =>
        `<div class="diff-line ${l.kind}"><span class="dg">${l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span><span class="dc">${highlight(l.line) || ' '}</span></div>`,
    )
    .join('')}</div>`
}
function renderRehearsalBadges(rehearsal) {
  const results = rehearsal?.results
  if (!Array.isArray(results) || !results.length) return ''
  return `<div class="rehearsal-badges">${results
    .map(
      (r) =>
        `<span class="rbadge ${r.ok ? '' : 'fail'} ${r.isOrder ? 'order' : ''}" title="${esc(r.ok ? `Passed · chose ${r.chosen ?? 'job'}` : r.problem || 'Failed')}">${r.ok ? '✓' : '✕'} ${esc(r.label)}</span>`,
    )
    .join('')}</div>`
}
function normalizeProbs(probabilities, options = null, chosen = null) {
  if (Array.isArray(probabilities)) {
    return probabilities.map((item) => ({ o: String(item.value), p: Number(item.probability ?? 0) })).sort((a, b) => b.p - a.p)
  }
  if (probabilities && typeof probabilities === 'object') {
    const keys = options ?? Object.keys(probabilities)
    return keys.map((o) => ({ o, p: Number(probabilities[o] ?? 0) })).sort((a, b) => b.p - a.p)
  }
  return (options ?? []).map((o) => ({ o, p: o === chosen ? 1 : 0 }))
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
  const latestAccepted = d.history.filter((h) => !h.failed).at(-1)
  const tabs = [
    ['habits', 'Code Forge'],
    ['choices', 'Tinker Choices', d.thoughts.length],
    ['rewrites', 'Rewrites', revs.length],
    ['day', 'Day & Signals'],
  ]
  let body = ''
  if (notebookTab === 'habits') {
    const canRollback = d.history.filter((h) => !h.failed).length > 0 && Boolean(d.habits)
    body += `<div class="forge-bar">
      <button type="button" class="btn primary" data-forge="evolve" ${state.offline || live.writing || forgeBusy ? 'disabled' : ''}>${ICON.brain} ${live.writing ? 'Tinker Evolving…' : 'Evolve via Tinker'}</button>
      <button type="button" class="btn" data-forge="toggle-edit">${ICON.code} ${forgeEditing ? 'Cancel Edit' : 'Edit Habits'}</button>
      <button type="button" class="btn" data-forge="rollback" ${!canRollback || forgeBusy ? 'disabled' : ''}>${ICON.rollback} Rollback</button>
    </div>`
    if (!state.offline && !forgeEditing) {
      body += `<form class="forge-prompt" data-forge-form="1"><input id="forge-directive" placeholder="Optional order for Tinker Architect (e.g. cut jewels first, load ballistas)…" maxlength="240" /><button type="submit" class="btn" ${live.writing ? 'disabled' : ''}>Send</button></form>`
    }
    if (forgeEditing) {
      body += `<p class="lead">Edit ${esc(first(d.name))}’s TypeScript habits directly. Test against all 5 invariant holds + active order rehearsal before committing.</p>
        <textarea id="forge-textarea" class="forge-editor" spellcheck="false">${esc(forgeDraft)}</textarea>
        <div class="forge-bar" style="margin-top:8px">
          <button type="button" class="btn" data-forge="rehearse" ${forgeBusy ? 'disabled' : ''}>${ICON.check} Test / Rehearse</button>
          <button type="button" class="btn primary" data-forge="apply" ${forgeBusy ? 'disabled' : ''}>${ICON.write} Apply Habits</button>
        </div>`
    } else {
      body += d.habits
        ? `<p class="lead"><b>${esc(first(d.name))}’s active habits</b> (v${d.version || 1}). Run before the founders’ routine every time ${esc(first(d.name))} is free.</p>${highlightLines(d.habits)}`
        : `<p class="lead">${esc(first(d.name))} has no custom habits yet${state.offline ? ' (offline mode)' : d.writing ? ' — Tinker Architect is writing them now…' : ''}. The founders’ routine decides everything.</p>`
    }
    if (forgeReport) {
      body += `<div class="forge-status ${forgeReport.ok ? 'ok' : 'bad'}">${forgeReport.ok ? 'All rehearsal scenarios passed!' : esc(forgeReport.problems?.[0] || 'Check failed.')}</div>`
      body += renderRehearsalBadges(forgeReport.rehearsal)
      body += renderDiff(forgeReport.diff)
    } else if (!forgeEditing) {
      if (d.rehearsal?.results?.length) {
        body += `<h4>Rehearsal Verification${d.rehearsal.orderVerified ? ' · Order Verified' : ''}</h4>`
        body += renderRehearsalBadges(d.rehearsal)
      }
      if (latestAccepted?.diff?.some((x) => x.kind !== 'same')) {
        body += `<h4>Latest Rewrite Diff</h4>${renderDiff(latestAccepted.diff)}`
      }
    }
    body += `<details><summary>The founders’ routine (fallback after habits)</summary>${highlightLines(d.routine.split("// the founders' routine\n").at(-1))}</details>`
    if (d.orders.length) body += `<h4>Standing Orders</h4><ul class="report">${d.orders.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>`
    if (d.lastError) body += `<div class="err">Last trouble: ${esc(d.lastError.text)}</div>`
  } else if (notebookTab === 'choices') {
    body = `<p class="lead">When habits call <code>ctx.decide(...)</code>, <b>Tinker Fast</b> scores every option via <code>/v1/natlang/score</code> and returns real probability distributions.</p>`
    body += d.thoughts.length
      ? d.thoughts
          .slice()
          .reverse()
          .map((t) => {
            const probs = normalizeProbs(t.probabilities, t.options, t.value)
            return `<div class="choice"><div class="q">${esc(t.question)}<small>${t.probabilities ? 'Tinker scored' : 'fallback'}</small></div>${probs
              .map(({ o, p }) => `<div class="prob ${o === t.value ? 'chosen' : ''}"><span>${esc(o)}</span><div class="bar"><i style="width:${Math.max(2, p * 100)}%"></i></div><span>${Math.round(p * 100)}%</span></div>`)
              .join('')}</div>`
          })
          .join('')
      : '<p class="empty">No judgment calls yet. Their habits have settled every choice deterministically so far.</p>'
  } else if (notebookTab === 'rewrites') {
    const why = { order: 'after your order', review: 'morning review', arrival: 'on arrival', 'first routine': 'first habits', forge: 'Code Forge edit', evolve: 'Tinker evolve', rollback: 'rollback', mentorship: 'Tavern Mentorship', showcase: 'Autonomous Showcase' }
    body = `<p class="lead">Every rewrite is type-checked and rehearsed across 5 invariant holds plus any active order scenario before taking over.</p>`
    body += revs.length
      ? revs
          .map((h) => {
            const vTag = h.version ? `v${h.version} · ` : ''
            const isFocus = focusedDiffVersion != null && h.version === focusedDiffVersion
            if (h.failed) {
              return `<div class="rev failed ${isFocus ? 'focused-diff' : ''}" data-rev-v="${h.version ?? ''}"><div class="when">${vTag}Day ${h.day} · ${esc(why[h.reason] ?? h.reason ?? '')} · rejected</div><div class="note">${esc(h.problems?.[0] ?? '')}</div>${renderRehearsalBadges(h.rehearsal)}${renderDiff(h.diff)}</div>`
            }
            return `<div class="rev ${isFocus ? 'focused-diff' : ''}" data-rev-v="${h.version ?? ''}"><div class="rev-head"><div class="when">${vTag}Day ${h.day} · ${esc(why[h.reason] ?? h.reason ?? '')}${h.attempts > 1 ? ` · repaired ${h.attempts - 1}×` : ''}</div>${h.version ? `<button type="button" class="rev-restore" data-restore="${h.version}">Restore v${h.version}</button>` : ''}</div><div class="note">“${esc(h.note || '…')}”</div>${renderRehearsalBadges(h.rehearsal)}${renderDiff(h.diff)}${h.habits ? `<details><summary>Full habits</summary>${highlightLines(h.habits)}</details>` : ''}</div>`
          })
          .join('')
      : '<p class="empty">No rewrites yet.</p>'
  } else {
    body = `<h4>Today so far</h4><ul class="report">${d.report.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`
    if (d.yesterday.length) body += `<h4>Yesterday</h4><ul class="report">${d.yesterday.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`
    body += `<h4>Guild Mastery Tree${d.guild ? ` · ${esc(d.guild.title)}` : ''}</h4><div class="guild-bars">${Object.entries(d.skills)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `<div class="gbar"><span>${esc(k)}</span><div><i style="width:${Math.min(100, v * 10)}%"></i></div><b>${v.toFixed(1)}</b></div>`)
      .join('')}</div>`
    body += `<h4>Social Bonds Web</h4>`
    body += d.bonds?.length
      ? `<div class="bond-rows">${d.bonds
          .map((b) => {
            const cls = b.score >= 1.5 ? 'pos' : b.score <= -1.5 ? 'neg' : 'neu'
            return `<div class="bond-row ${cls}"><span class="bn">${b.score >= 0 ? ICON.heart : ICON.spark} ${esc(b.with)}</span><span class="bbar"><i style="width:${Math.max(6, Math.min(100, Math.abs(b.score) * 10))}%"></i></span><span class="bst">${b.score > 0 ? '+' : ''}${b.score.toFixed(1)} · ${esc(b.status)}</span></div>${b.lastReason ? `<div class="bond-why">${esc(b.lastReason)}</div>` : ''}`
          })
          .join('')}</div>`
      : '<p class="empty">No bonds formed yet.</p>'
    body += `<h4>Hold Signals (<code>ctx.rally</code>)</h4>`
    body += d.signals?.length
      ? d.signals
          .slice()
          .reverse()
          .map((sig) => `<div class="signal-item"><b>${esc(first(sig.from))}:</b> ${esc(sig.msg)}</div>`)
          .join('')
      : '<p class="empty">No rally signals broadcast recently.</p>'
  }
  const html = `<button class="x" data-close="notebook" title="Close (Esc)">${ICON.close}</button>
    <div class="nb-head"><button class="back" data-act="back">‹ ${esc(first(d.name))}’s card</button>
    <h2>${ICON.code}${esc(first(d.name))}’s Code Forge</h2><p>${esc(cap(d.trait))}</p>
    <div class="tabs">${tabs.map(([k, label, n]) => `<button data-tab="${k}" class="${k === notebookTab ? 'on' : ''}">${label}${n ? `<span class="n">${n}</span>` : ''}</button>`).join('')}</div></div>
    <div class="nb-body">${body}</div>`
  const nb = $('notebook')
  if (nb._html === html && !forgeEditing) return
  const scroll = nb.querySelector('.nb-body')?.scrollTop ?? 0
  const open = [...nb.querySelectorAll('details')].map((x) => x.open)
  nb.innerHTML = html
  nb._html = html
  nb.querySelectorAll('details').forEach((x, i) => (x.open = !!open[i]))
  if (nb._tab === notebookTab) nb.querySelector('.nb-body').scrollTop = scroll
  nb._tab = notebookTab
}
$('notebook').addEventListener('submit', async (e) => {
  if (!e.target.matches('[data-forge-form]')) return
  e.preventDefault()
  const inp = $('forge-directive')
  const prompt = inp?.value.trim() ?? ''
  if (!selected) return
  forgeBusy = true
  renderNotebook()
  const out = await api(`/api/dwarf/${selected}/evolve`, { prompt })
  forgeBusy = false
  if (out.ok) {
    toast(`Tinker Architect is evolving ${esc(first(detail?.name))}’s habits…`, 'brain', 'routine')
    audio.play('ui')
  } else toast(out.error || 'Could not start evolution.', 'danger')
  loadDetail(selected)
})
$('notebook').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-tab],[data-act],[data-close],[data-forge],[data-restore]')
  if (!b) return
  if (b.dataset.tab) ((notebookTab = b.dataset.tab), (forgeEditing = false), renderNotebook())
  if (b.dataset.act === 'back') ((forgeEditing = false), $('notebook').classList.add('hidden'), renderCard(state))
  if (b.dataset.close) deselect()
  if (b.dataset.restore && selected) {
    const out = await api(`/api/dwarf/${selected}/rollback`, { version: Number(b.dataset.restore) })
    if (out.ok) {
      toast(`Restored ${esc(first(detail?.name))} to v${b.dataset.restore}.`, 'rollback', 'routine')
      audio.play('ui')
      forgeReport = null
      await loadDetail(selected)
      renderNotebook()
    } else toast(out.error || 'Rollback failed.', 'danger')
  }
  if (b.dataset.forge && selected) {
    const act = b.dataset.forge
    if (act === 'toggle-edit') {
      forgeEditing = !forgeEditing
      if (forgeEditing) ((forgeDraft = detail?.habits ?? ''), (forgeReport = null))
      renderNotebook()
    } else if (act === 'rehearse' || act === 'apply') {
      const ta = $('forge-textarea')
      forgeDraft = ta ? ta.value : forgeDraft
      forgeBusy = true
      renderNotebook()
      const out = await api(`/api/dwarf/${selected}/code`, {
        habits: forgeDraft,
        dryRun: act === 'rehearse',
        note: 'Forged by the overseer.',
      })
      forgeBusy = false
      forgeReport = out
      if (act === 'apply' && out.ok) {
        forgeEditing = false
        toast(`Applied new habits for ${esc(first(detail?.name))}!`, 'write', 'routine')
        audio.play('anvil')
        await loadDetail(selected)
      } else {
        audio.play(out.ok ? 'ui' : 'hiss')
      }
      renderNotebook()
    } else if (act === 'evolve') {
      const prompt = $('forge-directive')?.value.trim() ?? ''
      forgeBusy = true
      renderNotebook()
      const out = await api(`/api/dwarf/${selected}/evolve`, { prompt })
      forgeBusy = false
      if (out.ok) {
        toast(`Tinker Architect is evolving ${esc(first(detail?.name))}’s habits…`, 'brain', 'routine')
        audio.play('ui')
      } else toast(out.error || 'Tinker is offline.', 'danger')
      loadDetail(selected)
    } else if (act === 'rollback') {
      const out = await api(`/api/dwarf/${selected}/rollback`, {})
      if (out.ok) {
        forgeEditing = false
        forgeReport = null
        toast(`${esc(first(detail?.name))} rolled back their habits.`, 'rollback', 'routine')
        audio.play('ui')
        await loadDetail(selected)
        renderNotebook()
      } else toast(out.error || 'Nothing to roll back.', 'danger')
    }
  }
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
    const think = d.writing || d.liveCoding || d.doing === 'ponder'
    const sel = d.id === selected
    const lockPip = d.lockKeys?.length ? `<span class="lock-pip" title="${esc(d.lockKeys.join(', '))}">${ICON.lock}${d.lockKeys.length > 1 ? d.lockKeys.length : ''}</span>` : ''
    const prog =
      d.working && d.progress != null && d.progress > 0 && d.progress < 1
        ? `<svg class="prog-ring" viewBox="0 0 20 20"><circle class="bg" cx="10" cy="10" r="7.5"/><circle class="fg" cx="10" cy="10" r="7.5" stroke-dasharray="47.1" stroke-dashoffset="${(1 - d.progress) * 47.1}"/></svg>`
        : ''
    const html =
      (d.said ? `<div class="bubble">${esc(d.said)}</div>` : sel && d.doing === 'ponder' && d.pondering ? `<div class="ponder">${esc(short(d.pondering, 70))}</div>` : '') +
      `<div class="tag ${d.liveCoding ? 'live-code' : think ? 'think' : ''} ${['fight', 'flee', 'confused'].includes(d.doing) ? 'alarm' : ''}"><i style="background:${d.color};color:${d.color}"></i><span>${esc(first(d.name))}</span>${lockPip}${prog || (QUIET.has(icon) ? '' : ICON[icon])}</div>`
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
const NAMES = { bed: 'Bed', kitchen: 'Kitchen', forge: 'Forge', mason: 'Mason’s bench', brazier: 'Brazier beacon', ballista: 'Runic ballista', tavern: 'Tavern brewery', enchanter: 'Rune enchanter', pillar: 'Support pillar' }
const TOOLS = [
  { id: 'look', key: 'Q', label: 'Select', title: 'Select', text: 'Click a dwarf to follow them and open their card. Click the caravan to barter. Click the floor to set a spot your words can call “the marked spot”.' },
  { id: 'dig', key: 'G', label: 'Dig', title: 'Dig', text: 'Drag across rock to mark it for digging; shift-drag to unmark. Glinting veins hold ore, gems and buried Ancient Relics (+60 wealth).' },
  { sep: true },
  { id: 'mason', key: 'M', label: 'Mason', title: 'Mason’s bench', text: 'Dresses stone into blocks worth 4 and cuts gems into jewels worth 30.' },
  { id: 'forge', key: 'F', label: 'Forge', title: 'Forge', text: 'Smelts ore and wood into ingots worth 12. Ingots in the stockpile also arm the dwarves against crawlers.' },
  { id: 'kitchen', key: 'K', label: 'Kitchen', title: 'Kitchen', text: 'Cooks a mushroom and wood into two meals. Meals fill a dwarf better than raw mushrooms.' },
  { id: 'tavern', key: 'P', label: 'Tavern', title: 'Tavern / Brewery', text: 'Brews Mushroom Ale (boosts mood & work speed) and hosts Master-Apprentice Tavern Mentorship sessions for bonded allies.' },
  { id: 'enchanter', key: 'E', label: 'Enchanter', title: 'Rune Enchanter', text: 'Turns 1 ingot + 1 gem into Masterwork Runic Gear (+55 wealth) that buffs fighting & mining across the whole hold!' },
  { id: 'pillar', key: 'U', label: 'Pillar', title: 'Support Pillar', text: 'Reinforces unstable cavern roofs within 4.5 tiles to prevent cave-ins and drains nearby flooded aquifer tunnels.' },
  { id: 'bed', key: 'B', label: 'Bed', title: 'Bed', text: 'Dwarves sleep faster in a bed and wake in a better mood.' },
  { id: 'brazier', key: 'R', label: 'Brazier', title: 'Brazier beacon', text: 'Illuminates dark tunnels, drains nearby floods, and boosts nearby dwarves’ work speed (+25%) and mood.' },
  { id: 'ballista', key: 'T', label: 'Ballista', title: 'Runic ballista turret', text: 'Automated defense turret that fires runic bolts at night raiders within 9 tiles. Reload with wood.' },
]
const BUILD = ['bed', 'kitchen', 'forge', 'mason', 'tavern', 'enchanter', 'pillar', 'brazier', 'ballista']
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
const DIGGABLE = new Set(['rock', 'copper', 'iron', 'gem', 'relic'])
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
  if (tool === 'look' && downAt && e.buttons & 1 && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) clearCameraPreset()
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
    if (p.merchant && state?.merchant) return openMerchantModal(state)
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
const SAY_HOLD = ['Dig a room east of the great hall', 'Build a runic ballista north of the great hall', 'Everyone, cut gems into jewels before anything else', 'Build a brazier beacon by the stockpile', 'Everyone, haul ancient relics immediately']
const SAY_ONE = ['keep three meals in stock', 'always cut gems into jewels first', 'haul ancient relics and rally when danger nears', 'smelt ore into ingots whenever the forge is free', 'guard the north breach and fight threats', 'load the ballista turrets with bolts']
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
$('speak-quick')?.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-quick]')
  if (!chip) return
  $('words').value = chip.dataset.quick
  $('speak').requestSubmit()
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
      if (/Ancient Relic/i.test(l.text)) {
        scene.shake(0.32)
        audio.play('relic_secured')
      }
      return toast(esc(told(l.text)), 'star', 'milestone')
    case 'signal':
      return toast(esc(told(l.text)), 'signal', 'routine')
    case 'merchant':
      return toast(esc(told(l.text)), 'merchant', 'milestone', () => state?.merchant && openMerchantModal(state))
    case 'dilemma':
      return toast(esc(told(l.text)), 'dilemma', 'routine', () => state?.dilemma && openDilemmaModal(state))
    case 'bond':
      return toast(esc(told(l.text)), 'heart', 'routine')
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

// --- drawers: chronicle, orders, tinker brain, help ---------------------------------------------------
function openDrawer(id) {
  const el = $(id)
  const open = el.classList.contains('hidden')
  for (const x of ['chronicle', 'orders', 'tinker-drawer']) $(x).classList.add('hidden')
  if (open) {
    // Keep left-side panels mutually exclusive so drawers never collide with the Observatory.
    if (observatoryOpen) {
      observatoryOpen = false
      $('observatory-strip').classList.add('hidden')
      if (state) renderObservatoryPill(state)
    }
    el.classList.remove('hidden')
  }
  if (id === 'chronicle') renderChronicle(state)
  if (id === 'orders') renderOrders(state)
  if (id === 'tinker-drawer') renderTinkerDrawer(state)
}
function renderTinkerPill(s) {
  const pill = $('tinker-pill')
  const tk = s.tinker
  if (!tk || tk.offline) {
    pill.className = 'tinker-pill off'
    slot(pill, `<i class="tinker-dot"></i><span>Offline</span>`)
    return
  }
  const busy = tk.inFlight > 0
  pill.className = 'tinker-pill' + (busy ? ' busy' : '')
  const avg = tk.fast?.avgMs || tk.architectTier?.avgMs || 0
  slot(pill, `<i class="tinker-dot"></i><span>Tinker${busy ? ` (${tk.inFlight})` : avg ? ` · ${avg}ms` : ''}</span>`)
}

// --- Cinematic Camera Presets (Great Hall, Deep Breach, Follow Active Coder) ---------------------------
function clearCameraPreset() {
  activeCamPreset = null
  followActiveCoder = false
  lastTrackedCoderId = null
  scene.follow(null)
  if (state) renderCamBar(state)
}

function findActiveCoder(s) {
  if (!s) return null
  const alive = s.dwarves.filter((d) => !d.dead)
  if (!alive.length) return null
  const active = alive.find((d) => d.liveCoding || d.writing)
  if (active) return active
  const events = s.codingStream?.length ? s.codingStream : liveStreamEvents
  for (const ev of events) {
    const d = alive.find((x) => x.id === ev.dwarfId)
    if (d) return d
  }
  return alive.slice().sort((a, b) => (b.revisions ?? 0) - (a.revisions ?? 0))[0]
}

function syncActiveCoderCamera(s) {
  if (!followActiveCoder || !s) return
  const target = findActiveCoder(s)
  if (!target) return
  if (lastTrackedCoderId !== target.id || scene.following !== target.id) {
    lastTrackedCoderId = target.id
    scene.select(target.id)
    scene.follow(target.id)
  }
}

function setCameraPreset(preset) {
  if (!state) return
  if (preset === 'hall') {
    followActiveCoder = false
    activeCamPreset = 'hall'
    scene.flyTo(28, 26, { distance: 24, elevation: 0.78, azimuth: 0 })
    audio.play('ui')
  } else if (preset === 'breach') {
    followActiveCoder = false
    activeCamPreset = 'breach'
    scene.flyTo(28, 5, { distance: 22, elevation: 0.72, azimuth: 0 })
    audio.play('ui')
  } else if (preset === 'coder') {
    if (followActiveCoder) {
      clearCameraPreset()
      audio.play('ui')
      return
    }
    followActiveCoder = true
    activeCamPreset = 'coder'
    lastTrackedCoderId = null
    const target = findActiveCoder(state)
    if (target) {
      lastTrackedCoderId = target.id
      scene.select(target.id)
      scene.follow(target.id)
      toast(`Following ${esc(first(target.name))}${target.liveCoding || target.writing ? ' (live-coding now)' : ' (latest coder)'}`, 'gear', 'routine')
    }
    audio.play('ui')
  }
  renderCamBar(state)
}

function renderCamBar(s) {
  const bar = $('cam-bar')
  if (!bar) return
  bar.classList.toggle('hidden', !started || !!s.end)
  if (!started || s.end) return
  const activeCount = s.activeCoders ?? 0
  const hallBtn = bar.querySelector('[data-cam="hall"]')
  const breachBtn = bar.querySelector('[data-cam="breach"]')
  const coderBtn = bar.querySelector('[data-cam="coder"]')
  if (hallBtn) {
    hallBtn.classList.toggle('on', activeCamPreset === 'hall')
    slot(hallBtn, `${ICON.hall}<span>Great Hall</span>`)
  }
  if (breachBtn) {
    breachBtn.classList.toggle('on', activeCamPreset === 'breach')
    slot(breachBtn, `${ICON.breach}<span>Deep Breach</span>`)
  }
  if (coderBtn) {
    coderBtn.classList.toggle('on', followActiveCoder)
    coderBtn.classList.toggle('coding', activeCount > 0)
    slot(coderBtn, `${ICON.gear}<span>${followActiveCoder ? 'Following Coder' : 'Follow Active Coder'}${activeCount > 0 ? ` (${activeCount})` : ''}</span>`)
  }
}

$('cam-bar')?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-cam]')
  if (b) setCameraPreset(b.dataset.cam)
})

// --- Logistics & Live Coding Observatory strip ----------------------------------------------------------
function toggleObservatory(force) {
  observatoryOpen = typeof force === 'boolean' ? force : !observatoryOpen
  store.set('observatory-open', observatoryOpen)
  if (observatoryOpen) {
    for (const x of ['chronicle', 'orders', 'tinker-drawer']) $(x).classList.add('hidden')
  }
  $('observatory-strip').classList.toggle('hidden', !started || !observatoryOpen)
  if (state) {
    renderObservatoryPill(state)
    renderObservatoryStrip(state)
  }
}

function ingestCodingEvents(events = []) {
  const now = performance.now()
  for (const ev of events) {
    if (!seenCodeEventIds.has(ev.id)) {
      seenCodeEventIds.add(ev.id)
      if (ev.kind === 'swap' || ev.kind === 'reject') flashCodeEventIds.set(ev.id, now + 3200)
    }
  }
  for (const [id, until] of flashCodeEventIds) if (until < now) flashCodeEventIds.delete(id)
}

function connectCodingStream() {
  if (typeof EventSource === 'undefined') return
  try {
    const es = new EventSource('/api/coding-stream')
    es.addEventListener('snapshot', (e) => {
      try {
        const data = JSON.parse(e.data)
        liveStreamEvents = data.events ?? []
        ingestCodingEvents(liveStreamEvents)
        if (state && observatoryOpen) renderObservatoryStrip(state)
      } catch {}
    })
    es.addEventListener('code', (e) => {
      try {
        const ev = JSON.parse(e.data)
        liveStreamEvents = [ev, ...liveStreamEvents.filter((x) => x.id !== ev.id)].slice(0, 24)
        ingestCodingEvents([ev])
        if (state && observatoryOpen) renderObservatoryStrip(state)
      } catch {}
    })
  } catch {}
}
connectCodingStream()

function formatPayload(p) {
  if (p == null) return ''
  if (typeof p === 'string' || typeof p === 'number' || typeof p === 'boolean') return String(p)
  try {
    return Object.entries(p)
      .slice(0, 4)
      .map(([k, v]) => `${k}:${typeof v === 'object' ? JSON.stringify(v) : v}`)
      .join(' ')
  } catch {
    return String(p)
  }
}

function renderObservatoryPill(s) {
  const btn = $('toggle-observatory')
  if (!btn) return
  const locks = s.locks?.length ?? 0
  const coders = s.activeCoders ?? 0
  const hasFlash = flashCodeEventIds.size > 0
  btn.className = 'obs-pill' + (observatoryOpen ? ' on' : '') + (coders > 0 || hasFlash ? ' coding' : '')
  slot(
    btn,
    `${coders > 0 ? ICON.gear : ICON.lock}<span>Logistics${coders > 0 ? ` · ${coders} coding` : locks > 0 ? ` · ${locks}` : ''}</span>`,
  )
}

function renderSparkline(s) {
  const raw = s.telemetry ?? []
  const pts = raw.length >= 2
    ? raw
    : [
        { wealth: Math.max(0, s.wealth - 4), starvation: Math.round((s.bottleneck?.starvationRate ?? 0) * 100), instability: Math.round((s.maxRoofStress ?? 0) * 100) },
        { wealth: s.wealth, starvation: Math.round((s.bottleneck?.starvationRate ?? 0) * 100), instability: Math.round((s.maxRoofStress ?? 0) * 100) },
      ]
  const w = 280, h = 54, padX = 4, padY = 5
  const maxW = Math.max(40, s.goal?.wealth ?? 400, ...pts.map((p) => p.wealth))
  const toX = (i) => padX + (i / Math.max(1, pts.length - 1)) * (w - padX * 2)
  const toYW = (v) => h - padY - (Math.min(maxW, Math.max(0, v)) / maxW) * (h - padY * 2)
  const toYP = (v) => h - padY - (Math.min(100, Math.max(0, v)) / 100) * (h - padY * 2)
  const wealthLine = pts.map((p, i) => `${toX(i).toFixed(1)},${toYW(p.wealth).toFixed(1)}`).join(' ')
  const wealthArea = `${toX(0).toFixed(1)},${(h - padY).toFixed(1)} ${wealthLine} ${toX(pts.length - 1).toFixed(1)},${(h - padY).toFixed(1)}`
  const bnLine = pts.map((p, i) => `${toX(i).toFixed(1)},${toYP(p.starvation ?? 0).toFixed(1)}`).join(' ')
  const stressLine = pts.map((p, i) => `${toX(i).toFixed(1)},${toYP(p.instability ?? 0).toFixed(1)}`).join(' ')
  const stressPct = Math.round((s.maxRoofStress ?? 0) * 100)
  const floodN = s.floodTiles?.length ?? 0
  return `<div class="sparkline-card">
    <svg viewBox="0 0 ${w} ${h}" class="sparkline-svg" aria-label="Hold wealth and bottleneck telemetry">
      <defs>
        <linearGradient id="wlFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#f2c56b" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#f2c56b" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      <line x1="0" y1="${(h / 2).toFixed(1)}" x2="${w}" y2="${(h / 2).toFixed(1)}" stroke="rgba(255,255,255,0.06)" stroke-dasharray="3 3"/>
      <polygon points="${wealthArea}" fill="url(#wlFill)"/>
      <polyline points="${wealthLine}" fill="none" stroke="#f2c56b" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <polyline points="${bnLine}" fill="none" stroke="#ff7a45" stroke-width="1.4" stroke-dasharray="3 2" stroke-linecap="round" stroke-linejoin="round"/>
      ${stressPct > 0 ? `<polyline points="${stressLine}" fill="none" stroke="#ff4228" stroke-width="1.2" opacity="0.85"/>` : ''}
    </svg>
    <div class="spark-legend">
      <span class="sl-w"><i></i>Wealth <b>${s.wealth}</b></span>
      <span class="sl-b"><i></i>Starve <b>${Math.round((s.bottleneck?.starvationRate ?? 0) * 100)}%</b></span>
      <span class="sl-h ${stressPct >= 55 || floodN > 0 ? 'warn' : ''}">Roof <b>${stressPct}%</b>${floodN ? ` · ${floodN}w` : ''}</span>
    </div>
  </div>`
}

function renderObservatoryStrip(s) {
  const el = $('observatory-strip')
  if (!el) return
  el.classList.toggle('hidden', !started || !observatoryOpen)
  if (!started || !observatoryOpen) return

  const events = s.codingStream?.length ? s.codingStream : liveStreamEvents
  ingestCodingEvents(events)
  const bn = s.bottleneck
  const locks = s.locks ?? []
  const board = s.board ?? []
  const lineages = s.lineages ?? []
  const knowledge = s.knowledge ?? { count: 0, entries: [] }
  const now = performance.now()

  const bnHtml = bn
    ? `<div class="obs-bn ${bn.missingInput ? 'starved' : 'ok'}">
        <div class="bn-top">
          <span class="bn-recipe">${ICON.logistics} <b>${esc(bn.recipe)}</b> <small>@ ${esc(bn.station)}</small></span>
          <span class="bn-rate">+${bn.projectedWealthPerTick}/tick · Q:${bn.stationQueueDepth}</span>
        </div>
        <div class="bn-sub">
          ${bn.missingInput ? `<span class="bn-miss">Starved: <b>${esc(bn.missingInput)}</b></span>` : `<span class="bn-ok">Inputs stocked</span>`}
          <span class="bn-bar"><i style="width:${Math.round((bn.starvationRate ?? 0) * 100)}%"></i></span>
        </div>
      </div>`
    : ''

  const locksHtml = locks.length
    ? `<div class="lock-chips">${locks
        .slice(0, 8)
        .map(
          (l) =>
            `<span class="lock-chip" title="${esc(l.ownerName)} · expires in ${l.ttlRemaining}t">${ICON.lock}<b>${esc(l.key)}</b><small>${esc(first(l.ownerName))} · ${l.ttlRemaining}t</small></span>`,
        )
        .join('')}</div>`
    : `<div class="obs-empty">No active mutex locks (ctx.locks.acquire)</div>`

  const boardHtml = board.length
    ? `<div class="board-list">${board
        .slice(0, 5)
        .map(
          (b) =>
            `<div class="board-row"><span class="b-ch">[${esc(b.channel)}]</span><span class="b-from" style="color:${b.color || '#9beeff'}">${esc(first(b.from))}</span><span class="b-pay">${esc(formatPayload(b.payload))}</span></div>`,
        )
        .join('')}</div>`
    : `<div class="obs-empty">Hold blackboard quiet (ctx.board.post)</div>`

  const lineageHtml = lineages.length
    ? `<div class="lineage-list">${lineages
        .slice(-4)
        .reverse()
        .map(
          (l) =>
            `<div class="lineage-row"><span class="lin-gen">G${l.generation}</span><span style="color:${l.masterColor || '#f2c56b'}">${esc(first(l.masterName))}</span><span class="lin-arr">→</span><span style="color:${l.apprenticeColor || '#8cf6ff'}">${esc(first(l.apprenticeName))}</span><span class="lin-pats">${esc((l.patterns ?? []).slice(0, 2).join(', ') || 'guild craft')}</span></div>`,
        )
        .join('')}</div>`
    : `<div class="obs-empty">Bond dwarves (≥ +4) to distill Guild Code Lineages</div>`

  const streamHtml = events.length
    ? `<div class="code-stream">${events
        .slice(0, 6)
        .map((ev) => {
          const flashing = (flashCodeEventIds.get(ev.id) ?? 0) > now
          const diffPreview = (ev.diff ?? [])
            .slice(0, 4)
            .map(
              (d) =>
                `<div class="cs-diff ${d.kind}"><span class="dg">${d.kind === 'add' ? '+' : '−'}</span><span class="dc">${highlight(d.line) || ' '}</span></div>`,
            )
            .join('')
          const badge =
            ev.kind === 'start'
              ? `<span class="cs-badge coding">${ICON.gear} CODING</span>`
              : ev.kind === 'swap'
                ? `<span class="cs-badge swap">+${ev.added ?? 0}/-${ev.removed ?? 0} v${ev.version ?? ''}</span>`
                : `<span class="cs-badge rej">REJECTED</span>`
          return `<div class="cs-item ${ev.kind} ${flashing ? 'diff-flash' : ''}" role="button" tabindex="0" data-obs-dwarf="${esc(ev.dwarfId)}" data-obs-version="${ev.version ?? ''}" data-obs-kind="${esc(ev.kind)}" title="Focus 3D camera on ${esc(first(ev.dwarfName))} & open syntax-highlighted Code Diff">
            <div class="cs-head"><span class="cs-who" style="color:${ev.color || '#7ef6ff'}">${esc(first(ev.dwarfName))}</span><span class="cs-trig">${esc(String(ev.trigger || '').replace(/_/g, ' '))}</span>${badge}</div>
            ${ev.note ? `<div class="cs-note">“${esc(ev.note)}”</div>` : ev.detail ? `<div class="cs-note">${esc(ev.detail)}</div>` : ev.problems?.length ? `<div class="cs-err">${esc(ev.problems[0])}</div>` : ''}
            ${diffPreview ? `<div class="cs-diffs">${diffPreview}</div>` : ''}
            <div class="cs-cta">Focus camera &amp; inspect diff →</div>
          </div>`
        })
        .join('')}</div>`
    : `<div class="obs-empty">Autonomous live-coding triggers stand watch (collisions, starvation, hazards, idle, wounds).</div>`

  const playbookHtml = knowledge.entries?.length
    ? `<div class="playbook-list">${knowledge.entries
        .slice(0, 6)
        .map(
          (k) => `<div class="pb-row ${k.outcome === 'rejected' ? 'pitfall' : 'verified'}">
            <div class="pb-head">
              <span class="pb-cat">${esc(k.category)}</span>
              <span class="pb-who">${esc((k.authors || []).slice(0, 2).join(', ') || 'Hold')}</span>
              ${k.observations > 1 ? `<span class="pb-cnt">×${k.observations}</span>` : ''}
            </div>
            <div class="pb-rule">${esc(k.rule)}</div>
            ${k.evidence ? `<div class="pb-ev">${esc(k.evidence)}</div>` : ''}
          </div>`,
        )
        .join('')}</div>`
    : `<div class="obs-empty">Dawn debriefs, raids, and verified rehearsals build the Hold Playbook.</div>`

  const html = `<div class="obs-head">
      <div class="obs-title">${ICON.gear} <span>Logistics &amp; Live Coding</span></div>
      <button type="button" class="x" id="close-observatory" title="Hide (C)">${ICON.close}</button>
    </div>
    <div class="obs-sec"><div class="obs-lbl">Hold Wealth &amp; Bottleneck Telemetry</div>${renderSparkline(s)}</div>
    <div class="obs-sec"><div class="obs-lbl">Hold Playbook <span>${knowledge.count || 0}</span></div>${playbookHtml}</div>
    <div class="obs-sec"><div class="obs-lbl">Supply-Chain Bottleneck</div>${bnHtml}</div>
    <div class="obs-sec"><div class="obs-lbl">Guild Code Lineages <span>${lineages.length}</span></div>${lineageHtml}</div>
    <div class="obs-sec"><div class="obs-lbl">Active Mutex Locks <span>${locks.length}</span></div>${locksHtml}</div>
    <div class="obs-sec"><div class="obs-lbl">Hold Blackboard <span>${board.length}</span></div>${boardHtml}</div>
    <div class="obs-sec"><div class="obs-lbl">Live Coding Stream <span>${s.activeCoders ? `${s.activeCoders} active` : events.length}</span></div>${streamHtml}</div>`

  if (el._html !== html) ((el.innerHTML = html), (el._html = html))
}
function renderTinkerDrawer(s) {
  const el = $('tinker-drawer')
  const tk = s.tinker
  if (!tk) return
  const fast = tk.fast ?? {}
  const arch = tk.architectTier ?? {}
  const events = (tk.recent ?? []).slice(0, 14)
  const html = `<h2>${ICON.brain} Tinker Brain</h2><button class="x" data-close="tinker-drawer">${ICON.close}</button>
    <p class="sub">${tk.offline ? 'Running offline (EMBERDEEP_MODEL=off).' : 'Every in-game decision and habit rewrite runs live on Thinking Machines Tinker API.'}</p>
    <div class="tinker-grid">
      <div class="tier-card"><div class="tk">Fast · Scored Decisions</div><div class="tm">${esc(fast.model || 'tinker-fast')}</div><div class="ts">${fast.calls ?? 0} calls · ${fast.avgMs ?? 0}ms avg · ${fast.scored ? 'logprob scored' : fast.mode || 'direct'}</div></div>
      <div class="tier-card"><div class="tk">Architect · Code &amp; Plan</div><div class="tm">${esc(arch.model || 'tinker-architect')}</div><div class="ts">${arch.calls ?? 0} calls · ${arch.avgMs ?? 0}ms avg · ${tk.inFlight ?? 0} in flight</div></div>
    </div>
    <h3>Recent Tinker Calls</h3>
    ${events.length ? events.map((ev) => {
      const isArch = ev.tier === 'architect' || ev.tier === 'frontier' || ['charter', 'steward', 'mark'].includes(ev.type)
      let probsHtml = ''
      if (ev.probabilities) {
        const entries = normalizeProbs(ev.probabilities).slice(0, 4)
        probsHtml = entries
          .map(({ o, p }) => `<div class="prob ${o === ev.value ? 'chosen' : ''}"><span>${esc(o)}</span><div class="bar"><i style="width:${Math.max(2, p * 100)}%"></i></div><span>${Math.round(p * 100)}%</span></div>`)
          .join('')
      }
      return `<div class="tinker-ev"><div class="row"><span>${esc(ev.type)}${ev.dwarf ? ` · ${esc(first(ev.dwarf))}` : ''}</span><span class="pill ${!ev.ok ? 'fail' : isArch ? 'arch' : ''}">${ev.ok ? `${ev.ms}ms` : 'err'}</span></div><div class="meta">${ev.value ? `→ ${esc(ev.value)}` : ev.orderVerified ? 'Order Verified ✓' : ev.error ? esc(ev.error) : ''}</div>${probsHtml}</div>`
    }).join('') : '<p class="empty">Waiting for the first Tinker inference call…</p>'}`
  if (el._html !== html) ((el.innerHTML = html), (el._html = html))
}

// --- visiting merchant caravan & emergent dilemma modals -----------------------------------------------
function renderEventBanners(s) {
  const sb = $('siren-banner')
  const unst = s.unstableTiles ?? []
  const fl = s.floodTiles ?? []
  const maxS = s.maxRoofStress ?? 0
  if (sb) {
    if (maxS >= 0.55 || fl.length > 0) {
      sb.classList.remove('hidden')
      const crit = maxS >= 0.78
      sb.classList.toggle('critical', crit)
      const label =
        maxS >= 0.55
          ? `<b>ROOF STRESS ${Math.round(maxS * 100)}%</b> · ${unst.length} unstable${fl.length ? ` · ${fl.length} flooded` : ''}`
          : `<b>AQUIFER FLOOD</b> · ${fl.length} tile${fl.length === 1 ? '' : 's'} slowed`
      const target = maxS >= 0.55 && unst.length ? unst[0] : fl[0]
      slot(
        sb,
        `<button type="button" class="siren-focus" data-siren-x="${target?.[0] ?? 28}" data-siren-y="${target?.[1] ?? 26}">${maxS >= 0.55 ? ICON.siren : ICON.flood} <span>${label}</span></button>` +
          `<button type="button" class="siren-act" data-siren-pillar="${target?.[0] ?? 28},${target?.[1] ?? 26}">${ICON.pillar} Place Pillar</button>`,
      )
      if (crit && performance.now() - lastSirenAt > 12000) {
        lastSirenAt = performance.now()
        audio.play('siren')
      }
    } else {
      sb.classList.add('hidden')
    }
  }
  const mb = $('merchant-banner')
  if (s.merchant) {
    mb.classList.remove('hidden')
    slot(mb, `${ICON.merchant} <span><b>${esc(s.merchant.name)}</b> at the Gate · ${s.merchant.hoursLeft}h left</span> <em class="cta">Barter</em>`)
  } else {
    mb.classList.add('hidden')
    if (merchantOpen) closeMerchantModal()
  }
  const db = $('dilemma-banner')
  if (s.dilemma) {
    db.classList.remove('hidden')
    slot(db, `${ICON.dilemma} <span><b>${esc(s.dilemma.kicker)}:</b> ${esc(s.dilemma.title)}</span> <em class="cta">Decide</em>`)
  } else {
    db.classList.add('hidden')
  }
}
$('merchant-banner').onclick = () => state?.merchant && openMerchantModal(state)
$('dilemma-banner').onclick = () => state?.dilemma && openDilemmaModal(state)
$('siren-banner')?.addEventListener('click', async (e) => {
  const pil = e.target.closest('[data-siren-pillar]')
  if (pil) {
    const [x, y] = pil.dataset.sirenPillar.split(',').map(Number)
    scene.focus(x, y)
    const out = await api('/api/site', { kind: 'pillar', x, y })
    if (out.error) return toast(out.error, 'danger', 'feedback')
    scene.burst(out.x, out.y, '#ffe27a', 36)
    audio.play('pillar')
    toast('Support Pillar placed to reinforce the cavern roof & drain floods!', 'pillar', 'milestone')
    return
  }
  const foc = e.target.closest('[data-siren-x]')
  if (foc) scene.focus(Number(foc.dataset.sirenX), Number(foc.dataset.sirenY))
})

function openMerchantModal(s) {
  if (!s?.merchant) return
  merchantOpen = true
  merchantReply = null
  scene.focus(s.merchant.x, s.merchant.y)
  $('merchant-modal').classList.remove('hidden')
  renderMerchantModal(s)
  audio.play('barter')
}
function closeMerchantModal() {
  merchantOpen = false
  $('merchant-modal').classList.add('hidden')
}
function renderMerchantModal(s) {
  const m = s?.merchant
  if (!m) return closeMerchantModal()
  const st = s.stock ?? {}
  const canAfford = (give) => Object.entries(give ?? {}).every(([k, n]) => (st[k] ?? 0) >= n)
  const stockChips = ['stone', 'wood', 'mushroom', 'ore', 'gem', 'block', 'meal', 'ale', 'ingot', 'jewel', 'runegear', 'relic']
    .filter((k) => (st[k] ?? 0) > 0)
    .map((k) => `<span class="chip">${GOOD[k] ?? ''}${st[k]} <small>${k}</small></span>`)
    .join('')
  const offersHtml = (m.offers ?? [])
    .map((o) => {
      const ok = canAfford(o.give)
      return `<button type="button" class="caravan-offer ${ok ? '' : 'unaffordable'}" data-offer-id="${esc(o.id)}" ${!ok || merchantBusy ? 'disabled' : ''}>
        <div class="co-title">${esc(o.label)}</div>
        <div class="co-desc">${esc(o.desc)}</div>
      </button>`
    })
    .join('')
  const histHtml = (m.history ?? [])
    .slice()
    .reverse()
    .slice(0, 3)
    .map((h) => `<div class="barter-hist ${h.accepted ? 'ok' : 'no'}">“${esc(h.reply)}”</div>`)
    .join('')
  const html = `<button class="x" data-close-modal="merchant">${ICON.close}</button>
    <div class="modal-kicker">${ICON.merchant} Visiting Caravan · ${m.hoursLeft}h until departure</div>
    <h2>${esc(m.name)}</h2>
    <div class="modal-sub">${esc(m.title)}</div>
    <blockquote class="caravan-quote">“${esc(m.greeting)}”</blockquote>
    <div class="caravan-stock"><span>Your Stockpile:</span> ${stockChips || '<span class="muted">Empty</span>'}</div>
    <h4>Quick Caravan Deals</h4>
    <div class="caravan-offers">${offersHtml}</div>
    <h4>Haggle in Plain English ${s.offline ? '(Offline Parser)' : '(Tinker Merchant Agent)'}</h4>
    <form class="barter-form" id="barter-form">
      <input id="barter-input" placeholder="e.g. Trade 2 blocks and 2 mushrooms for 5 wood and 1 gem…" maxlength="240" ${merchantBusy ? 'disabled' : ''} />
      <button type="submit" class="btn primary" ${merchantBusy ? 'disabled' : ''}>${merchantBusy ? 'Haggling…' : 'Propose'}</button>
    </form>
    ${merchantReply ? `<div class="barter-reply ${merchantReply.accepted ? 'ok' : 'no'}">${esc(merchantReply.reply || merchantReply.error || '')}</div>` : ''}
    ${histHtml ? `<div class="barter-history">${histHtml}</div>` : ''}`
  const card = $('merchant-card')
  if (card._html !== html && document.activeElement?.id !== 'barter-input') {
    card.innerHTML = html
    card._html = html
  }
}
$('merchant-card').addEventListener('click', async (e) => {
  const close = e.target.closest('[data-close-modal="merchant"]')
  if (close) return closeMerchantModal()
  const offerBtn = e.target.closest('[data-offer-id]')
  if (!offerBtn || merchantBusy) return
  merchantBusy = true
  renderMerchantModal(state)
  const out = await api('/api/merchant/barter', { offerId: offerBtn.dataset.offerId })
  merchantBusy = false
  merchantReply = out
  if (out.ok && out.accepted) {
    audio.play('barter')
    toast(`Bartered with ${esc(state?.merchant?.name || 'the caravan')}!`, 'merchant', 'milestone')
  } else audio.play('rival')
  $('merchant-card')._html = null
  renderMerchantModal(state)
})
$('merchant-card').addEventListener('submit', async (e) => {
  if (e.target.id !== 'barter-form') return
  e.preventDefault()
  const inp = $('barter-input')
  const offer = inp?.value.trim() ?? ''
  if (!offer || merchantBusy) return
  merchantBusy = true
  $('merchant-card')._html = null
  renderMerchantModal(state)
  const out = await api('/api/merchant/barter', { offer })
  merchantBusy = false
  merchantReply = out
  if (out.ok && out.accepted) {
    audio.play('barter')
    toast(`Deal struck with ${esc(state?.merchant?.name || 'the caravan')}!`, 'merchant', 'milestone')
  } else audio.play('rival')
  $('merchant-card')._html = null
  renderMerchantModal(state)
})

function openDilemmaModal(s) {
  const dil = s?.dilemma
  if (!dil) return
  dilemmaOpenId = dil.id
  dilemmaMinimizedId = null
  resumeAfter = !s.paused
  if (!s.paused) clock({ paused: true })
  $('dilemma-modal').classList.remove('hidden')
  renderDilemmaModal(dil)
  audio.play('dilemma')
}
function renderDilemmaModal(dil) {
  const card = $('dilemma-card')
  card.innerHTML = `<div class="modal-kicker dilemma-k">${ICON.dilemma} ${esc(dil.kicker)} · Day ${dil.day} · Tinker Event Director</div>
    <h2>${esc(dil.title)}</h2>
    <p class="dilemma-desc">${esc(dil.description)}</p>
    <div class="dilemma-options">${dil.options
      .map(
        (o, idx) => `<button type="button" class="dilemma-opt" data-dil-opt="${idx}" ${dilemmaBusy ? 'disabled' : ''}>
          <div class="do-label">${esc(o.label)}</div>
          <div class="do-hint">${esc(o.hint)}</div>
        </button>`,
      )
      .join('')}</div>
    <div class="dilemma-foot"><button type="button" class="btn" data-dil-min="1">Inspect Hold First</button></div>`
}
$('dilemma-card').addEventListener('click', async (e) => {
  if (e.target.closest('[data-dil-min]')) {
    dilemmaMinimizedId = state?.dilemma?.id ?? null
    $('dilemma-modal').classList.add('hidden')
    return
  }
  const opt = e.target.closest('[data-dil-opt]')
  if (!opt || dilemmaBusy) return
  dilemmaBusy = true
  const out = await api('/api/dilemma/resolve', { optionIndex: Number(opt.dataset.dilOpt) })
  dilemmaBusy = false
  if (out.ok) {
    $('dilemma-modal').classList.add('hidden')
    dilemmaOpenId = null
    dilemmaMinimizedId = null
    audio.play('dilemma')
    toast(`<b>${esc(out.title)}:</b> ${esc(out.summary)}`, 'dilemma', 'milestone')
    if (resumeAfter) clock({ paused: false })
  } else {
    toast(out.error || 'Could not resolve dilemma.', 'danger')
  }
})

// --- floating 3D popups & bond icons --------------------------------------------------------------------
const seenPopups = new Set()
const seenBondIcons = new Set()
const activePopups = []
function spawnBondIcons(s) {
  for (const ev of s.bondEvents ?? []) {
    if (seenBondIcons.has(ev.id)) continue
    seenBondIcons.add(ev.id)
    const el = document.createElement('div')
    el.className = 'popup bond-icon ' + (ev.kind === 'heart' ? 'heart' : 'spark')
    el.innerHTML = ev.kind === 'heart' ? `${ICON.heart}<span>+</span>` : `${ICON.spark}<span>!</span>`
    $('popups').append(el)
    activePopups.push({ el, x: ev.x, y: ev.y, born: performance.now() })
    setTimeout(() => el.remove(), 1700)
  }
  if (seenBondIcons.size > 150) seenBondIcons.clear()
}
function spawnPopups(s) {
  for (const p of s.popups ?? []) {
    if (seenPopups.has(p.id)) continue
    seenPopups.add(p.id)
    const el = document.createElement('div')
    el.className = 'popup ' + (p.kind || 'info')
    el.textContent = p.text
    $('popups').append(el)
    activePopups.push({ el, x: p.x, y: p.y, born: performance.now() })
    setTimeout(() => el.remove(), 1700)
  }
  if (seenPopups.size > 150) seenPopups.clear()
}
function updatePopups() {
  const now = performance.now()
  for (let i = activePopups.length - 1; i >= 0; i--) {
    const p = activePopups[i]
    if (now - p.born > 1700) {
      activePopups.splice(i, 1)
      continue
    }
    const scr = scene.project(p.x, 1.15, p.y)
    if (!scr) {
      p.el.style.opacity = '0'
      continue
    }
    p.el.style.left = scr.x + 'px'
    p.el.style.top = scr.y + 'px'
  }
}

// --- tactical minimap -----------------------------------------------------------------------------------
const miniCanvas = $('minimap')
const miniCtx = miniCanvas?.getContext('2d')
let miniDrag = false
function panFromMini(e) {
  if (!state || !miniCanvas) return
  clearCameraPreset()
  const r = miniCanvas.getBoundingClientRect()
  const fx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
  const fy = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))
  scene.focus(fx * state.W, fy * state.H)
}
miniCanvas?.addEventListener('pointerdown', (e) => {
  miniDrag = true
  panFromMini(e)
})
addEventListener('pointermove', (e) => miniDrag && panFromMini(e))
addEventListener('pointerup', () => (miniDrag = false))
function renderMinimap() {
  if (!started || !state || !map || !miniCtx) return
  const W = state.W, H = state.H
  const cw = miniCanvas.width, ch = miniCanvas.height
  const sx = cw / W, sy = ch / H
  miniCtx.fillStyle = '#070607'
  miniCtx.fillRect(0, 0, cw, ch)
  const { tiles, seen, marks } = map
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      const t = tiles[i]
      let c = '#121015'
      if (!seen[i]) {
        if (t === 'copper') c = '#4a2b16'
        else if (t === 'iron') c = '#253145'
        else if (t === 'gem') c = '#432052'
        else if (t === 'relic') c = '#755a18'
      } else {
        if (t === 'floor') c = '#4b4137'
        else if (t === 'moss') c = '#20523c'
        else if (t === 'water') c = '#174d68'
        else if (t === 'magma') c = '#ff5216'
        else if (t === 'grass' || t === 'stump') c = '#2d4b26'
        else if (t === 'tree') c = '#1c3b19'
        else if (t === 'crack') c = '#ff3c14'
        else if (t === 'copper') c = '#c46c2a'
        else if (t === 'iron') c = '#708eb8'
        else if (t === 'gem') c = '#cc55ff'
        else if (t === 'relic') c = '#ffd848'
        else if (t === 'bedrock') c = '#0b090c'
        else c = '#29231f'
      }
      miniCtx.fillStyle = c
      miniCtx.fillRect(x * sx, y * sy, Math.ceil(sx), Math.ceil(sy))
      if (marks[i]) {
        miniCtx.fillStyle = 'rgba(255, 170, 60, 0.7)'
        miniCtx.fillRect(x * sx, y * sy, Math.ceil(sx), Math.ceil(sy))
      }
    }
  }
  // Unstable cavern ceiling stress (amber) & flooded aquifer tiles (cyan)
  for (const [ux, uy, st] of state.unstableTiles ?? []) {
    miniCtx.fillStyle = st >= 0.75 ? 'rgba(255, 72, 24, 0.72)' : 'rgba(255, 174, 48, 0.55)'
    miniCtx.fillRect(ux * sx, uy * sy, Math.ceil(sx), Math.ceil(sy))
  }
  for (const [fx, fy] of state.floodTiles ?? []) {
    miniCtx.fillStyle = 'rgba(72, 232, 255, 0.65)'
    miniCtx.fillRect(fx * sx, fy * sy, Math.ceil(sx), Math.ceil(sy))
  }
  // Stations (braziers glow warm, ballistas cyan, taverns amber, enchanters violet, pillars gold-white)
  for (const st of state.stations) {
    miniCtx.fillStyle =
      st.kind === 'brazier'
        ? '#ff9d3b'
        : st.kind === 'ballista'
          ? '#6ff8ff'
          : st.kind === 'tavern'
            ? '#ffb84d'
            : st.kind === 'enchanter'
              ? '#cc66ff'
              : st.kind === 'pillar'
                ? '#fff0a8'
                : st.built
                  ? '#d9c28a'
                  : 'rgba(127,216,255,0.5)'
    miniCtx.fillRect(st.x * sx - 1, st.y * sy - 1, 4, 4)
  }
  // Visiting merchant caravan pulses gold at the entrance
  if (state.merchant) {
    miniCtx.fillStyle = '#ffe066'
    miniCtx.beginPath()
    miniCtx.arc((state.merchant.x + 0.5) * sx, (state.merchant.y + 0.5) * sy, 4.2, 0, Math.PI * 2)
    miniCtx.fill()
  }
  // Loose relics pulse gold
  for (const [, kind, x, y, held] of state.items) {
    if (kind !== 'relic' || held) continue
    miniCtx.fillStyle = '#ffe468'
    miniCtx.beginPath()
    miniCtx.arc((x + 0.5) * sx, (y + 0.5) * sy, 3.2, 0, Math.PI * 2)
    miniCtx.fill()
  }
  // Dwarves
  for (const d of state.dwarves) {
    if (d.dead) continue
    miniCtx.fillStyle = d.id === selected ? '#ffffff' : d.color
    miniCtx.beginPath()
    miniCtx.arc((d.x + 0.5) * sx, (d.y + 0.5) * sy, d.id === selected ? 3.4 : 2.6, 0, Math.PI * 2)
    miniCtx.fill()
  }
  // Enemies flash
  const alertEl = $('mini-alert')
  if (state.crawlers.length) {
    const pulse = Math.sin(performance.now() * 0.012) > 0
    for (const c of state.crawlers) {
      miniCtx.fillStyle = c.kind === 'stalker' ? '#ffaa28' : c.kind === 'skitterer' ? '#d45eff' : '#ff3a28'
      miniCtx.beginPath()
      miniCtx.arc((c.x + 0.5) * sx, (c.y + 0.5) * sy, pulse ? 3.8 : 2.6, 0, Math.PI * 2)
      miniCtx.fill()
    }
    if (alertEl) alertEl.textContent = `${state.crawlers.length} THREAT${state.crawlers.length > 1 ? 'S' : ''}`
  } else if (alertEl) alertEl.textContent = ''
  // Camera viewport box
  const cam = scene.cameraBox()
  miniCtx.strokeStyle = 'rgba(255, 224, 150, 0.7)'
  miniCtx.lineWidth = 1.2
  const bw = cam.span * sx, bh = cam.span * 0.72 * sy
  miniCtx.strokeRect(cam.x * sx - bw / 2, cam.y * sy - bh / 2, bw, bh)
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
  if (b && ['chronicle', 'orders', 'tinker-drawer', 'help'].includes(b.dataset.close)) $(b.dataset.close).classList.add('hidden')
})
$('open-chronicle').innerHTML = ICON.chronicle + '<span>Chronicle</span>'
$('open-orders').innerHTML = ICON.orders + '<span>Plan</span>'
$('open-help').innerHTML = ICON.help
function renderAudioBtn() {
  const on = audio.isEnabled()
  $('toggle-audio').innerHTML = on ? ICON.soundOn : ICON.soundOff
  $('toggle-audio').classList.toggle('on', on)
}
renderAudioBtn()
$('toggle-audio').onclick = () => (audio.toggle(), renderAudioBtn(), audio.play('ui'))
async function inspectCodingEvent(dwarfId, versionNum = null, kind = 'swap') {
  if (!dwarfId || !state) return
  const d = state.dwarves.find((x) => x.id === dwarfId && !x.dead)
  if (!d) return
  followActiveCoder = false
  activeCamPreset = null
  focusedDiffVersion = versionNum ? Number(versionNum) : null
  choose(d.id, true)
  audio.play('ui')
  await loadDetail(d.id)
  if (selected !== d.id) return
  const hasRevs = Boolean(detail?.history?.length)
  openNotebook(kind === 'start' && !hasRevs ? 'habits' : hasRevs ? 'rewrites' : 'habits')
  renderCamBar(state)
  requestAnimationFrame(() => {
    const el = focusedDiffVersion ? $('notebook').querySelector(`[data-rev-v="${focusedDiffVersion}"]`) : $('notebook').querySelector('.diff-box')
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  })
}

$('toggle-observatory').onclick = () => (toggleObservatory(), audio.play('ui'))
$('observatory-strip').addEventListener('click', (e) => {
  if (e.target.closest('#close-observatory')) return toggleObservatory(false)
  const item = e.target.closest('[data-obs-dwarf]')
  if (item) inspectCodingEvent(item.dataset.obsDwarf, item.dataset.obsVersion || null, item.dataset.obsKind || 'swap')
})
$('observatory-strip').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return
  const item = e.target.closest('[data-obs-dwarf]')
  if (!item) return
  e.preventDefault()
  inspectCodingEvent(item.dataset.obsDwarf, item.dataset.obsVersion || null, item.dataset.obsKind || 'swap')
})
$('pause-resume')?.addEventListener('click', () => clock({ paused: false }))
$('pause-showcase')?.addEventListener('click', () => startShowcase())
$('tinker-pill').onclick = () => openDrawer('tinker-drawer')
$('open-chronicle').onclick = () => openDrawer('chronicle')
$('open-orders').onclick = () => openDrawer('orders')
$('open-help').onclick = () => $('help').classList.toggle('hidden')
$('speak-btn').querySelector('.ic-wrap').innerHTML = ICON.speak
$('help').innerHTML = `<h2>Controls</h2><button class="x" data-close="help">${ICON.close}</button><table>
  <tr><td>Move the view</td><td>Drag, W A S D / arrows, or click the minimap</td></tr>
  <tr><td>Turn and zoom</td><td>Right-drag, mouse wheel</td></tr>
  <tr><td>Cinematic cameras</td><td>Shift+1 Great Hall · Shift+2 Deep Breach · Shift+3 Follow Coder</td></tr>
  <tr><td>Select a dwarf</td><td>Click them or their portrait · Tab for the next</td></tr>
  <tr><td>Speak</td><td>Enter, or Talk on a dwarf’s card</td></tr>
  <tr><td>Dig</td><td>G, then drag over rock · shift-drag unmarks</td></tr>
  <tr><td>Build</td><td>M mason · F forge · K kitchen · P tavern · E enchanter · U pillar · B bed · R brazier · T ballista</td></tr>
  <tr><td>Pause · speed</td><td>Space · 1 2 3</td></tr>
  <tr><td>Plan · chronicle · Tinker · Logistics</td><td>O · L · I · C · V (audio) · N (Code Forge)</td></tr>
  <tr><td>Back out</td><td>Esc</td></tr></table>`

async function startShowcase() {
  if (showcaseBusy) return
  showcaseBusy = true
  try {
    document.body.classList.remove('screen-open')
    const out = await api('/api/showcase', { seed: 42, speed: 2 })
    version = -1
    const s = await api('/api/state?v=-1')
    if (s.map) ((version = s.version), (map = s.map))
    state = s
    scene.update(s)
    onNewHold(s)
    started = true
    intro = false
    observatoryOpen = true
    store.set('observatory-open', true)
    $('title').classList.add('hidden')
    $('end').classList.add('hidden')
    $('hud').classList.remove('hidden')
    $('dock').classList.remove('hidden')
    $('minimap-wrap').classList.remove('hidden')
    $('observatory-strip').classList.remove('hidden')
    for (const x of ['chronicle', 'orders', 'tinker-drawer', 'help']) $(x).classList.add('hidden')
    $('speak-btn').classList.toggle('mute', !!state.offline)
    deselect()
    followActiveCoder = true
    activeCamPreset = 'coder'
    lastTrackedCoderId = null
    if (out.focusDwarfId) {
      lastTrackedCoderId = out.focusDwarfId
      scene.select(out.focusDwarfId)
      scene.follow(out.focusDwarfId)
    } else {
      scene.flyTo(28, 26, { distance: 24, elevation: 0.78, azimuth: 0 })
    }
    render(state)
    audio.play('mentor')
    toast('<b>Autonomous Hold Showcase</b> active — click any Observatory event to inspect its live Code Diff!', 'showcase', 'milestone')
  } catch (e) {
    console.error(e)
    toast('Could not launch autonomous showcase.', 'danger')
  } finally {
    showcaseBusy = false
  }
}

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
  const button = (label, cls, fn, html = false) => {
    const b = document.createElement('button')
    b.className = 'btn' + (cls ? ' ' + cls : '')
    if (html) b.innerHTML = label
    else b.textContent = label
    b.onclick = fn
    actions.append(b)
    return b
  }
  const inProgress = !s.end && s.t > START + 30
  if (inProgress) {
    button(`Continue · day ${s.day}, ${s.wealth} wealth`, 'primary', () => begin(false))
    const again = button('New hold', '', () => (again.dataset.sure ? newHold() : ((again.dataset.sure = 1), (again.textContent = 'Abandon this hold?'))))
  } else if (s.end) button('Found a new hold', 'primary', newHold)
  else button('Begin', 'primary', () => begin(true))
  button(`${ICON.showcase}<span>Watch Autonomous Hold (Live Coding ON)</span>`, 'showcase-btn', () => startShowcase(), true)
  $('title-note').textContent = s.offline ? 'Offline mode (EMBERDEEP_MODEL=off): autonomous habits & showcase still run cleanly; live Tinker synthesis activates when a model is online.' : ''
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
  $('minimap-wrap').classList.add('hidden')
  $('observatory-strip').classList.add('hidden')
  deselect()
}
function begin(fresh) {
  started = true
  observatoryOpen = store.get('observatory-open', true)
  $('title').classList.add('hidden')
  $('hud').classList.remove('hidden')
  $('dock').classList.remove('hidden')
  $('minimap-wrap').classList.remove('hidden')
  $('observatory-strip').classList.toggle('hidden', !observatoryOpen)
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
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') {
    if (e.key === 'Escape') {
      if (e.target.tagName === 'INPUT' && !$('speak').classList.contains('hidden')) closeSpeak()
      else e.target.blur()
    }
    return
  }
  if (!started) return
  const k = e.key.toLowerCase()
  held.add(k)
  if (e.key === ' ') (e.preventDefault(), clock({ paused: !state?.paused }))
  else if (e.shiftKey && e.code === 'Digit1') (e.preventDefault(), setCameraPreset('hall'))
  else if (e.shiftKey && e.code === 'Digit2') (e.preventDefault(), setCameraPreset('breach'))
  else if (e.shiftKey && e.code === 'Digit3') (e.preventDefault(), setCameraPreset('coder'))
  else if (['1', '2', '3'].includes(e.key)) clock({ speed: [1, 2, 4][Number(e.key) - 1], paused: false })
  else if (k === 'q') setTool('look')
  else if (k === 'g') setTool('dig')
  else if (k === 'm') setTool('mason')
  else if (k === 'f') setTool('forge')
  else if (k === 'k') setTool('kitchen')
  else if (k === 'p') setTool('tavern')
  else if (k === 'e') setTool('enchanter')
  else if (k === 'u') setTool('pillar')
  else if (k === 'b') setTool('bed')
  else if (k === 'r') setTool('brazier')
  else if (k === 't') setTool('ballista')
  else if (k === 'l') openDrawer('chronicle')
  else if (k === 'o') openDrawer('orders')
  else if (k === 'i') openDrawer('tinker-drawer')
  else if (k === 'c') toggleObservatory()
  else if (k === 'v') (audio.toggle(), renderAudioBtn())
  else if (k === 'n') selected && ($('notebook').classList.contains('hidden') ? openNotebook() : ($('notebook').classList.add('hidden'), renderCard(state)))
  else if (e.key === '?' || k === 'h') $('help').classList.toggle('hidden')
  else if (e.key === 'Tab') {
    e.preventDefault()
    const alive = state.dwarves.filter((d) => !d.dead)
    const i = alive.findIndex((d) => d.id === selected)
    choose(alive[(i + 1) % alive.length].id, true)
  } else if (e.key === 'Enter') (e.preventDefault(), openSpeak(selected))
  else if (e.key === 'Escape') {
    if (merchantOpen) return closeMerchantModal()
    if (!$('dilemma-modal').classList.contains('hidden')) {
      dilemmaMinimizedId = state?.dilemma?.id ?? null
      return $('dilemma-modal').classList.add('hidden')
    }
    if (!$('moment').classList.contains('hidden')) return $('moment-actions').lastChild.click()
    if (!$('help').classList.contains('hidden')) return $('help').classList.add('hidden')
    if (tool !== 'look') return setTool('look')
    if (!$('chronicle').classList.contains('hidden') || !$('orders').classList.contains('hidden') || !$('tinker-drawer').classList.contains('hidden'))
      return ($('chronicle').classList.add('hidden'), $('orders').classList.add('hidden'), $('tinker-drawer').classList.add('hidden'))
    if (!$('notebook').classList.contains('hidden')) return ((forgeEditing = false), $('notebook').classList.add('hidden'), renderCard(state))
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
  const panX = (held.has('d') || held.has('arrowright') ? k : 0) - (held.has('a') || held.has('arrowleft') ? k : 0)
  const panZ = (held.has('w') || held.has('arrowup') ? k : 0) - (held.has('s') || held.has('arrowdown') ? k : 0)
  if (panX || panZ) {
    if (activeCamPreset || followActiveCoder) clearCameraPreset()
    scene.pan(panX, panZ)
  }
}
addEventListener('pagehide', () => scene.dispose())
setTool('look')
