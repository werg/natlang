// The overseer's interface: polls the hold, draws it, and sends words, marks and sites to the server.
import { createScene, ITEM_COLORS } from '/scene.mjs'

const $ = (id) => document.getElementById(id)
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const scene = createScene($('view'))
addEventListener('resize', () => scene.resize())
scene.resize()

let state = null,
  version = -1,
  selected = null,
  tool = 'look',
  cursor = null,
  dragging = null,
  inspected = null

async function api(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})
  return r.json()
}

// --- polling --------------------------------------------------------------------------------------------
async function poll() {
  try {
    const s = await api('/api/state?v=' + version)
    if (s.map) version = s.version
    state = s
    scene.update(s)
    render(s)
    $('loading').classList.add('gone')
  } catch (e) {
    $('heard').textContent = 'The hold is out of reach: ' + e.message
  }
  setTimeout(poll, 200)
}
poll()
setInterval(() => selected && inspect(selected), 1500)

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

// --- top bar, roster, chronicle -------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, '0')
function render(s) {
  $('when').textContent = `Day ${s.day} · ${pad(s.hour)}:${pad(Math.floor(((s.t % 15) / 15) * 60))}`
  $('sky').classList.toggle('night', s.night)
  $('wealth').textContent = s.wealth
  $('goal').textContent = `/ ${s.goal.wealth} by day ${s.goal.days}`
  $('wealth-bar').style.width = Math.min(100, (100 * s.wealth) / s.goal.wealth) + '%'
  $('stock').innerHTML = Object.entries(s.stock)
    .map(([k, n]) => `<span class="chip" title="${k}"><i style="background:${ITEM_COLORS[k]};box-shadow:0 0 6px ${ITEM_COLORS[k]}"></i>${k} <b>${n}</b></span>`)
    .join('')
  $('pause').textContent = s.paused ? '▶' : '❚❚'
  document.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('on', Number(b.dataset.speed) === s.speed))
  $('plan').innerHTML = s.plan.priorities.map((p) => `<span class="pill">${p}</span>`).join('') + (s.plan.note ? `<em>${esc(s.plan.note)}</em>` : '') + (s.offline ? '<em>· no model: routines keep their code</em>' : '')
  const meter = (v, color, invert) => `<div class="meter"><i style="width:${(invert ? 10 - v : v) * 10}%;background:${color}"></i></div>`
  $('roster').innerHTML = s.dwarves
    .map((d) => {
      const doing = d.writing ? ['write', 'writing code'] : d.doing === 'ponder' ? ['ponder', 'pondering'] : [d.doing, d.doing]
      return `<div class="card ${d.id === selected ? 'sel' : ''} ${d.dead ? 'dead' : ''}" data-id="${d.id}">
        <div class="name"><span class="dot" style="color:${d.color};background:${d.color}"></span>${esc(d.name)}</div>
        <div class="doing ${doing[0]}">${d.dead ? 'fallen' : doing[1]}</div>
        <div class="trait">${esc(d.trait)}</div>
        <div class="meters">${meter(d.hunger, '#e0a060', true)}${meter(d.rest, '#7fa8ff', true)}${meter(d.health, '#ff6a5a')}${meter(d.mood, '#79e0a6')}</div>
        <div class="meter-labels"><span>food</span><span>rest</span><span>health</span><span>mood</span></div>
      </div>`
    })
    .join('')
  $('chronicle').innerHTML = s.log
    .slice(-12)
    .map((l) => `<div class="${l.kind}"><span class="when">D${l.day} ${pad(l.hour)}h</span>${esc(l.text)}</div>`)
    .join('')
  if (s.end) {
    $('end').classList.remove('hidden')
    $('end-title').textContent = s.end.won ? 'The Hold Prospers' : 'The Hold Falls Quiet'
    $('end-text').textContent = s.end.text
  } else $('end').classList.add('hidden')
}
$('roster').addEventListener('click', (e) => {
  const card = e.target.closest('.card')
  if (!card) return
  choose(card.dataset.id, true)
})
function choose(id, focus) {
  selected = id
  scene.select(id)
  const d = state?.dwarves.find((x) => x.id === id)
  if (focus && d) scene.focus(d.x, d.y)
  inspect(id)
}

// --- labels ---------------------------------------------------------------------------------------------
const labelEls = new Map()
function labels() {
  const live = new Set()
  for (const { d, x, y, far } of scene.heads()) {
    live.add(d.id)
    let el = labelEls.get(d.id)
    if (!el) {
      el = document.createElement('div')
      el.className = 'label'
      $('labels').append(el)
      labelEls.set(d.id, el)
    }
    const glyph = d.writing ? '<span class="glyph ponder">✎ rewriting</span>' : d.doing === 'ponder' ? `<span class="glyph ponder" title="${esc(d.pondering)}">? ${esc(short(d.pondering, 34))}</span>` : d.doing === 'sleep' && d.working ? '<span class="glyph">z z</span>' : d.doing === 'confused' ? '<span class="glyph" style="color:#ff5a4a;border-color:#ff5a4a">!</span>' : ''
    const html = (d.said ? `<div class="bubble">${esc(d.said)}</div><br>` : '') + (glyph ? glyph + '<br>' : '') + `<span class="who">${esc(d.name.split(' ')[0])}</span>`
    if (el._html !== html) ((el.innerHTML = html), (el._html = html))
    el.style.left = x + 'px'
    el.style.top = y + 'px'
    el.style.opacity = far > 70 ? 0.5 : 1
  }
  for (const [id, el] of labelEls) if (!live.has(id)) (el.remove(), labelEls.delete(id))
}
const short = (t, n) => (t && t.length > n ? t.slice(0, n - 1) + '…' : t)

// --- inspector ------------------------------------------------------------------------------------------
function highlight(code) {
  return esc(code)
    .replace(/(\/\/[^\n]*)/g, '<span class="c">$1</span>')
    .replace(/('[^'\n]*'|&quot;[^\n]*?&quot;|`[^`]*`)/g, '<span class="s">$1</span>')
    .replace(/\b(const|let|if|else|return|for|of|await|async|function|true|false|null|new)\b/g, '<span class="k">$1</span>')
    .replace(/\b(\d+(\.\d+)?)\b/g, '<span class="n">$1</span>')
    .replace(/\bctx\.(\w+)/g, 'ctx.<span class="f">$1</span>')
}
async function inspect(id) {
  const d = await api('/api/dwarf/' + id)
  if (!d || selected !== id) return
  const key = JSON.stringify(d)
  if (inspected === key) return
  inspected = key
  $('inspector').classList.remove('hidden')
  const skills = Object.entries(d.skills).map(([k, v]) => `<span>${k} <b>${v.toFixed(1)}</b></span>`).join('')
  const history = d.history
    .slice()
    .reverse()
    .map((h) => (h.failed ? `<div class="note failed"><div class="when">Day ${h.day} · ${esc(h.reason ?? '')} · rewrite failed its checks</div>${esc(h.problems?.[0] ?? '')}</div>` : `<div class="note"><div class="when">Day ${h.day} · ${esc(h.reason ?? '')}${h.attempts ? ` · fixed ${h.attempts}× after its checks` : ''}</div>“${esc(h.note)}”${h.before ? `<details><summary class="fold">habits before</summary><pre class="code">${highlight(h.before)}</pre></details>` : ''}</div>`))
    .join('')
  const thoughts = d.thoughts
    .slice()
    .reverse()
    .map((t) => {
      const probs = t.probabilities ? t.options.map((o) => ({ o, p: t.probabilities[o] ?? 0 })) : t.options.map((o) => ({ o, p: o === t.value ? 1 : 0 }))
      return `<div class="thought"><div class="q">${esc(t.question)}</div>${probs.map(({ o, p }) => `<div class="prob ${o === t.value ? 'chosen' : ''}"><span style="width:110px">${esc(o)}</span><div class="meter"><i style="width:${p * 100}%;background:${o === t.value ? '#ff9a3c' : '#5a5048'}"></i></div><span>${Math.round(p * 100)}%</span></div>`).join('')}</div>`
    })
    .join('')
  $('inspect').innerHTML = `<h2>${esc(d.name)}</h2><div class="trait">${esc(d.trait)}</div>
    <div class="skills">${skills}</div>
    ${d.writing ? '<h3 class="writing">Rewriting their routine…</h3>' : ''}
    <h3>Habits ${d.habits ? '' : '<span style="color:#a89c86;text-transform:none;letter-spacing:0">(none yet: the founders’ routine decides)</span>'}</h3>
    ${d.habits ? `<pre class="code">${highlight(d.habits)}</pre>` : ''}
    <details><summary class="fold">then the founders’ routine</summary><pre class="code">${highlight(d.routine.split("// the founders' routine\n").at(-1))}</pre></details>
    ${d.lastError ? `<div class="error">Last trouble: ${esc(d.lastError.text)}</div>` : ''}
    ${d.orders.length ? `<h3>Standing orders</h3><ul class="orders">${d.orders.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>` : ''}
    ${thoughts ? `<h3>Recent judgments</h3>${thoughts}` : ''}
    ${history ? `<h3>Revisions</h3>${history}` : ''}
    <h3>Today</h3><ul class="report">${d.report.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    ${d.yesterday.length ? `<h3>Yesterday</h3><ul class="report">${d.yesterday.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}`
}
$('close-inspector').onclick = () => {
  selected = null
  inspected = null
  scene.select(null)
  $('inspector').classList.add('hidden')
}

// --- tools and pointer ----------------------------------------------------------------------------------
function setTool(t) {
  tool = t
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t))
  scene.setTool(t)
}
$('tools').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tool]')
  if (b) setTool(b.dataset.tool)
})
const canvas = $('view')
let downAt = null
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return
  const p = scene.pick(e)
  downAt = { x: e.clientX, y: e.clientY }
  if (tool === 'dig' && p.tile != null) dragging = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, off: e.shiftKey }
})
canvas.addEventListener('pointermove', (e) => {
  const p = scene.pick(e)
  scene.hover(p.tile)
  if (dragging && p.tile != null) {
    dragging.x1 = p.x
    dragging.y1 = p.y
    scene.drag(dragging)
  }
})
canvas.addEventListener('pointerup', async (e) => {
  if (e.button !== 0) return
  const moved = downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5
  const p = scene.pick(e)
  if (dragging) {
    const r = dragging
    dragging = null
    scene.drag(null)
    const out = await api('/api/dig', { ...r, on: !r.off })
    say(`${out.marked} tiles ${r.off ? 'unmarked' : 'marked for digging'}.`)
    return
  }
  if (moved) return
  if (['bed', 'kitchen', 'forge', 'mason'].includes(tool) && p.tile != null) {
    const out = await api('/api/site', { kind: tool, x: p.x, y: p.y })
    say(out.error ?? `A ${tool} site is marked.`)
    return
  }
  if (tool === 'look') {
    if (p.dwarf) return choose(p.dwarf, false)
    if (p.tile != null) {
      cursor = [p.x, p.y]
      scene.cursor(cursor)
      say('Spot marked. Words can refer to “the marked spot”.')
    }
  }
})
canvas.addEventListener('contextmenu', (e) => e.preventDefault())

// --- words ----------------------------------------------------------------------------------------------
function say(text, busy = false) {
  $('heard').textContent = text
  $('heard').classList.toggle('busy', busy)
}
$('speak').addEventListener('submit', async (e) => {
  e.preventDefault()
  const text = $('words').value.trim()
  if (!text) return
  $('words').value = ''
  say('The hold listens…', true)
  try {
    const out = await api('/api/words', { text, cursor })
    say(out.text ?? out.error ?? '')
    if (out.at) scene.focus(out.at[0], out.at[1])
  } catch (err) {
    say('The words were lost: ' + err.message)
  }
})

// --- clock and keys -------------------------------------------------------------------------------------
$('pause').onclick = () => api('/api/clock', { paused: !state?.paused })
document.querySelectorAll('[data-speed]').forEach((b) => (b.onclick = () => api('/api/clock', { speed: Number(b.dataset.speed) })))
$('again').onclick = () => api('/api/new', {}).then(() => (version = -1))
const held = new Set()
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return
  held.add(e.key.toLowerCase())
  if (e.key === ' ') (e.preventDefault(), api('/api/clock', { paused: !state?.paused }))
  if (e.key === 'q') setTool('look')
  if (e.key === 'g') setTool('dig')
  if (e.key === 'Escape') (setTool('look'), $('close-inspector').onclick())
  if (e.key === 'Enter') $('words').focus()
})
addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()))
addEventListener('blur', () => held.clear())
function keys() {
  const k = 0.5
  if (held.has('a') || held.has('arrowleft')) scene.pan(-k, 0)
  if (held.has('d') && !held.has('shift')) scene.pan(k, 0)
  if (held.has('arrowright')) scene.pan(k, 0)
  if (held.has('w') || held.has('arrowup')) scene.pan(0, k)
  if (held.has('s') || held.has('arrowdown')) scene.pan(0, -k)
}
setTool('look')
