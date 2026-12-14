// Republic of Tiny Machines: the browser side. Polls /state, draws the table from above every frame, and sends the
// Gardener's building and words to /act. Nothing here decides anything for a machine: it shows what the world and
// the machines' own records hold.
const $ = (id) => document.getElementById(id)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const canvas = $('table')
const g = canvas.getContext('2d')

let st = null // the latest state
let before = null // the one before, for smooth motion
let gotAt = 0
let tool = 'look'
let selected = null
let hover = null
let drag = null
let detail = null
let panelTab = 'mind'
let shownVersion = null
const fit = { scale: 1, ox: 0, oy: 0, dpr: 1 }
let staticKey = ''
let woodLayer = null

// ------------------------------------------------------------------ talking to the server
async function act(a) {
  try {
    const r = await fetch('/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) })
    const j = await r.json()
    if (j.reason || j.error) notice(esc(j.reason ?? j.error), 'warn')
    poll(true)
    return j
  } catch (e) {
    notice('The table did not answer.')
  }
}
let timer = null
async function poll(now = false) {
  clearTimeout(timer)
  try {
    const r = await fetch('/state', { cache: 'no-store' })
    const next = await r.json()
    if (st && next.t < st.t - 1) seenEvent = 0 // a new garden
    before = st
    st = next
    gotAt = performance.now()
    onState()
  } catch {}
  timer = setTimeout(poll, now ? 150 : 150)
}
async function pollMachine() {
  if (!selected) return
  try {
    const r = await fetch('/machine/' + selected, { cache: 'no-store' })
    if (r.ok) { detail = await r.json(); renderPanel() }
  } catch {}
}
setInterval(pollMachine, 1000)

// ------------------------------------------------------------------ geometry
const W = () => st.w * st.cell
const H = () => st.h * st.cell
const colRow = (i) => [i % st.w, Math.floor(i / st.w)]
const centre = (i) => { const [c, r] = colRow(i); return [(c + 0.5) * st.cell, (r + 0.5) * st.cell] }
const px = (x, y) => [fit.ox + x * fit.scale, fit.oy + y * fit.scale]
const mm = (X, Y) => [(X - fit.ox) / fit.scale, (Y - fit.oy) / fit.scale]
function cellAt(x, y) {
  const c = Math.floor(x / st.cell), r = Math.floor(y / st.cell)
  return c >= 0 && r >= 0 && c < st.w && r < st.h ? r * st.w + c : null
}
function resize() {
  fit.dpr = devicePixelRatio || 1
  canvas.width = innerWidth * fit.dpr
  canvas.height = innerHeight * fit.dpr
  staticKey = ''
}
addEventListener('resize', resize)
resize()
function layout() {
  const panel = selected ? Math.min(400, innerWidth * 0.4) + 32 : 0
  const availW = innerWidth - 80 - panel, availH = innerHeight - 56 - 96
  fit.scale = Math.min(availW / W(), availH / H())
  fit.ox = 40 + (availW - W() * fit.scale) / 2
  fit.oy = 56 + (availH - H() * fit.scale) / 2
}

// ------------------------------------------------------------------ the table: wood and cracks, drawn once
function rand(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
function drawStatic() {
  const key = `${canvas.width}x${canvas.height}|${fit.scale}|${st.cracks.join(',')}|${st.w}x${st.h}`
  if (key === staticKey) return
  staticKey = key
  woodLayer = document.createElement('canvas')
  woodLayer.width = canvas.width
  woodLayer.height = canvas.height
  const c = woodLayer.getContext('2d')
  c.scale(fit.dpr, fit.dpr)
  // the dark room around the table
  const room = c.createRadialGradient(innerWidth / 2, innerHeight / 2, 100, innerWidth / 2, innerHeight / 2, Math.max(innerWidth, innerHeight) * 0.75)
  room.addColorStop(0, '#3a2818')
  room.addColorStop(1, '#140d07')
  c.fillStyle = room
  c.fillRect(0, 0, innerWidth, innerHeight)
  const [x0, y0] = px(0, 0), [x1, y1] = px(W(), H())
  const pad = 14 * fit.scale
  // the table's edge and its shadow
  c.save()
  c.shadowColor = 'rgba(0,0,0,0.6)'
  c.shadowBlur = 40
  c.shadowOffsetY = 14
  c.fillStyle = '#6e4626'
  roundRect(c, x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad, 10)
  c.fill()
  c.restore()
  // the top: warm planks with grain
  const top = c.createLinearGradient(x0, y0, x1, y1)
  top.addColorStop(0, '#c08a55')
  top.addColorStop(0.5, '#b37b47')
  top.addColorStop(1, '#a36d3d')
  c.fillStyle = top
  roundRect(c, x0 - pad * 0.6, y0 - pad * 0.6, x1 - x0 + 1.2 * pad, y1 - y0 + 1.2 * pad, 7)
  c.fill()
  c.save()
  roundRect(c, x0 - pad * 0.6, y0 - pad * 0.6, x1 - x0 + 1.2 * pad, y1 - y0 + 1.2 * pad, 7)
  c.clip()
  const r = rand(7)
  const plank = 2.5 * st.cell * fit.scale
  for (let y = y0 - pad; y < y1 + pad; y += plank) {
    c.fillStyle = `rgba(${r() < 0.5 ? '255,230,190' : '70,40,15'},${0.04 + r() * 0.05})`
    c.fillRect(x0 - pad, y, x1 - x0 + 2 * pad, plank)
    c.strokeStyle = 'rgba(60,32,12,0.35)'
    c.lineWidth = 1
    c.beginPath(); c.moveTo(x0 - pad, y); c.lineTo(x1 + pad, y); c.stroke()
    for (let k = 0; k < 14; k++) {
      const gy = y + r() * plank
      c.strokeStyle = `rgba(80,45,18,${0.05 + r() * 0.12})`
      c.lineWidth = 0.6 + r() * 1.2
      c.beginPath()
      let gx = x0 - pad
      c.moveTo(gx, gy)
      let yy = gy
      while (gx < x1 + pad) { gx += 30 + r() * 60; yy += (r() - 0.5) * 3; c.lineTo(gx, yy) }
      c.stroke()
    }
    // a knot now and then
    if (r() < 0.6) {
      const kx = x0 + r() * (x1 - x0), ky = y + plank * (0.3 + r() * 0.4)
      c.fillStyle = 'rgba(70,38,14,0.25)'
      c.beginPath(); c.ellipse(kx, ky, 9 + r() * 8, 4 + r() * 3, 0, 0, 7); c.fill()
    }
  }
  // soft light from the window
  const light = c.createRadialGradient(x0 + (x1 - x0) * 0.3, y0 + (y1 - y0) * 0.2, 0, x0 + (x1 - x0) * 0.3, y0 + (y1 - y0) * 0.2, (x1 - x0) * 0.9)
  light.addColorStop(0, 'rgba(255,240,200,0.18)')
  light.addColorStop(1, 'rgba(40,20,5,0.22)')
  c.fillStyle = light
  c.fillRect(x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad)
  // cracks: dark jagged gaps through the cells, joined to their neighbours
  const cracks = new Set(st.cracks)
  const rc = rand(3)
  const jag = (ax, ay, bx, by, w) => {
    const n = 6
    const nx = -(by - ay), ny = bx - ax, len = Math.hypot(nx, ny) || 1
    const pts = []
    for (let i = 0; i <= n; i++) {
      const f = i / n, o = (rc() - 0.5) * w * 0.6
      pts.push([ax + (bx - ax) * f + (nx / len) * o, ay + (by - ay) * f + (ny / len) * o])
    }
    return pts
  }
  const crackPaths = []
  for (const i of cracks) {
    const [c0, r0] = colRow(i)
    for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
      const j = (r0 + dr) * st.w + (c0 + dc)
      if (c0 + dc < 0 || c0 + dc >= st.w || !cracks.has(j)) continue
      crackPaths.push([centre(i), centre(j)])
    }
    // the crack runs off the table at its edge
    if (r0 === 0) crackPaths.push([[centre(i)[0], -10], centre(i)])
    if (r0 === st.h - 1) crackPaths.push([centre(i), [centre(i)[0], H() + 10]])
  }
  for (const [w, colour] of [[19, 'rgba(255,220,170,0.25)'], [16, '#2a170b'], [9, '#120904']]) {
    c.strokeStyle = colour
    c.lineWidth = w * fit.scale
    c.lineCap = 'round'
    c.lineJoin = 'round'
    for (const [[ax, ay], [bx, by]] of crackPaths) {
      const rr = rand(Math.round(ax * 7 + by * 13))
      const pts = []
      for (let k = 0; k <= 6; k++) {
        const f = k / 6, nx = -(by - ay), ny = bx - ax, L = Math.hypot(nx, ny) || 1, o = k === 0 || k === 6 ? 0 : (rr() - 0.5) * 9
        pts.push(px(ax + (bx - ax) * f + (nx / L) * o, ay + (by - ay) * f + (ny / L) * o))
      }
      c.beginPath()
      c.moveTo(...pts[0])
      for (const p of pts.slice(1)) c.lineTo(...p)
      c.stroke()
    }
  }
  void jag
  c.restore()
}
function roundRect(c, x, y, w, h, r) {
  c.beginPath()
  c.moveTo(x + r, y)
  c.arcTo(x + w, y, x + w, y + h, r)
  c.arcTo(x + w, y + h, x, y + h, r)
  c.arcTo(x, y + h, x, y, r)
  c.arcTo(x, y, x + w, y, r)
  c.closePath()
}

// ------------------------------------------------------------------ track, places, machines
const isCrack = (i) => st.cracks.includes(i)
function isCorner(i) {
  const ns = st.edges.filter(([a, b]) => a === i || b === i).map(([a, b]) => (a === i ? b : a))
  return ns.length === 2 && Math.abs(ns[0] - ns[1]) !== 2 && Math.abs(ns[0] - ns[1]) !== 2 * st.w
}
function drawTrack() {
  const s = fit.scale
  const degree = {}
  for (const [a, b] of st.edges) { degree[a] = (degree[a] ?? 0) + 1; degree[b] = (degree[b] ?? 0) + 1 }
  // wide track: sleepers, then brass rails
  for (const [a, b] of st.edges) {
    if (isCrack(a) || isCrack(b)) continue
    const [ax, ay] = centre(a), [bx, by] = centre(b)
    const dx = Math.sign(bx - ax), dy = Math.sign(by - ay)
    g.fillStyle = '#6b4526'
    for (let k = 0; k <= 5; k++) {
      const f = k / 5
      const [x, y] = px(ax + (bx - ax) * f, ay + (by - ay) * f)
      g.save(); g.translate(x, y); g.rotate(Math.atan2(dy, dx))
      g.fillRect(-1.5 * s, -8 * s, 3 * s, 16 * s)
      g.restore()
    }
    for (const off of [-5, 5]) {
      const [x0, y0] = px(ax - dy * off, ay + dx * off), [x1, y1] = px(bx - dy * off, by + dx * off)
      g.strokeStyle = 'rgba(40,22,8,0.5)'; g.lineWidth = 2.6 * s
      g.beginPath(); g.moveTo(x0 + s * 0.6, y0 + s * 0.8); g.lineTo(x1 + s * 0.6, y1 + s * 0.8); g.stroke()
      g.strokeStyle = '#c9a24a'; g.lineWidth = 1.7 * s
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke()
    }
  }
  // bridges: pale sticks across the gap
  for (const [a, b] of st.edges) {
    if (!(isCrack(a) || isCrack(b))) continue
    const [ax, ay] = centre(a), [bx, by] = centre(b)
    const [x0, y0] = px(ax, ay), [x1, y1] = px(bx, by)
    const ang = Math.atan2(y1 - y0, x1 - x0), len = Math.hypot(x1 - x0, y1 - y0)
    g.save(); g.translate(x0, y0); g.rotate(ang)
    g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 8 * s; g.shadowOffsetY = 3 * s
    g.fillStyle = '#ead6a6'
    roundRect(g, -6 * s, -6 * s, len + 12 * s, 12 * s, 6 * s); g.fill()
    g.shadowColor = 'transparent'
    g.strokeStyle = '#b8955c'; g.lineWidth = 0.8 * s; g.stroke()
    g.strokeStyle = 'rgba(150,110,60,0.35)'; g.lineWidth = 0.5 * s
    for (const o of [-2.5, 0.5, 3]) { g.beginPath(); g.moveTo(-3 * s, o * s); g.lineTo(len + 3 * s, o * s + 0.4 * s); g.stroke() }
    g.restore()
  }
  // junction plates, bends and ends
  for (const [k, d] of Object.entries(degree)) {
    const i = Number(k)
    if (isCrack(i)) continue
    const [x, y] = px(...centre(i))
    if (d >= 3) {
      g.fillStyle = '#a8843a'; g.beginPath(); g.arc(x, y, 9 * s, 0, 7); g.fill()
      g.strokeStyle = '#e2c27a'; g.lineWidth = 1 * s; g.beginPath(); g.arc(x, y, 7 * s, 0, 7); g.stroke()
      g.fillStyle = '#6b4526'; g.beginPath(); g.arc(x, y, 1.6 * s, 0, 7); g.fill()
    } else if (d === 1 || isCorner(i)) {
      // an end or a bend: a small plate where the rails turn
      g.fillStyle = '#6b4526'; g.beginPath(); g.arc(x, y, 7 * s, 0, 7); g.fill()
      g.strokeStyle = '#c9a24a'; g.lineWidth = 1.7 * s; g.beginPath(); g.arc(x, y, 5 * s, 0, 7); g.stroke()
    }
  }
}

const FLOWER = ['#e86f8a', '#f2c14e', '#7aa6e8', '#f4f1ea', '#c37ae8']
function drawPlaces(now) {
  const s = fit.scale
  for (const p of st.places) {
    const [x, y] = px(...centre(p.cell))
    g.save()
    g.translate(x, y)
    if (p.kind === 'well') {
      g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 8 * s; g.shadowOffsetY = 3 * s
      const ring = g.createRadialGradient(-4 * s, -4 * s, 2 * s, 0, 0, 15 * s)
      ring.addColorStop(0, '#f2f2ee'); ring.addColorStop(1, '#8c8f93')
      g.fillStyle = ring; g.beginPath(); g.arc(0, 0, 15 * s, 0, 7); g.fill()
      g.shadowColor = 'transparent'
      // knurls
      g.strokeStyle = 'rgba(80,80,85,0.5)'; g.lineWidth = 0.6 * s
      for (let k = 0; k < 28; k++) { const a = (k / 28) * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a) * 12.5 * s, Math.sin(a) * 12.5 * s); g.lineTo(Math.cos(a) * 14.8 * s, Math.sin(a) * 14.8 * s); g.stroke() }
      g.fillStyle = '#4a4d52'; g.beginPath(); g.arc(0, 0, 12 * s, 0, 7); g.fill()
      const f = Math.sqrt(Math.max(0, p.drops) / p.capacity)
      const water = g.createRadialGradient(-2 * s, -3 * s, 1, 0, 0, 11.5 * s)
      water.addColorStop(0, '#9fd3f0'); water.addColorStop(1, '#2c6f9c')
      g.fillStyle = water; g.beginPath(); g.arc(0, 0, 11.5 * s * Math.max(0.12, f), 0, 7); g.fill()
      g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 0.8 * s
      g.beginPath(); g.arc(0, 0, 11.5 * s * Math.max(0.12, f) * (0.55 + 0.1 * Math.sin(now / 700)), -2.4, -1.1); g.stroke()
    } else if (p.kind === 'pot') {
      g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 9 * s; g.shadowOffsetY = 4 * s
      g.fillStyle = '#b85f37'; g.beginPath(); g.arc(0, 0, 16 * s, 0, 7); g.fill()
      g.shadowColor = 'transparent'
      g.strokeStyle = '#d98a5f'; g.lineWidth = 1.6 * s; g.beginPath(); g.arc(0, 0, 15 * s, 0, 7); g.stroke()
      const wet = Math.min(1, p.moisture / st.potCapacity)
      const soil = `rgb(${Math.round(150 - 85 * wet)},${Math.round(110 - 65 * wet)},${Math.round(72 - 45 * wet)})`
      g.fillStyle = soil; g.beginPath(); g.arc(0, 0, 12.5 * s, 0, 7); g.fill()
      // speckles of soil
      const rr = rand(p.cell)
      g.fillStyle = 'rgba(0,0,0,0.15)'
      for (let k = 0; k < 14; k++) { const a = rr() * 7, d = rr() * 11; g.fillRect(Math.cos(a) * d * s, Math.sin(a) * d * s, 0.8 * s, 0.8 * s) }
      drawPlant(p, s, now)
      // a thin moisture arc around the rim
      g.strokeStyle = 'rgba(120,190,240,0.9)'; g.lineWidth = 1.8 * s; g.lineCap = 'round'
      g.beginPath(); g.arc(0, 0, 18.5 * s, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * wet); g.stroke()
    } else if (p.kind === 'shed') {
      g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 10 * s; g.shadowOffsetY = 4 * s
      g.fillStyle = '#7d5634'; roundRect(g, -16 * s, -14 * s, 32 * s, 28 * s, 2 * s); g.fill()
      g.shadowColor = 'transparent'
      g.fillStyle = '#946a42'; g.beginPath(); g.moveTo(-16 * s, -14 * s); g.lineTo(16 * s, -14 * s); g.lineTo(16 * s, 0); g.lineTo(-16 * s, 0); g.fill()
      g.strokeStyle = 'rgba(40,20,5,0.5)'; g.lineWidth = 0.7 * s
      for (let k = -12; k <= 12; k += 4) { g.beginPath(); g.moveTo(k * s, -14 * s); g.lineTo(k * s, 14 * s); g.stroke() }
      g.strokeStyle = '#4a2f18'; g.lineWidth = 1.6 * s; g.beginPath(); g.moveTo(-16 * s, 0); g.lineTo(16 * s, 0); g.stroke()
    }
    g.restore()
    if (hover?.place === p.id || (p.kind === 'pot' && p.moisture === 0 && p.dryFor > 8)) {
      const [lx, ly] = px(centre(p.cell)[0], centre(p.cell)[1] + 22)
      label(p.kind === 'pot' && p.moisture === 0 ? `${p.id} · dry` : p.id, lx, ly, p.kind === 'pot' && p.moisture === 0 ? '#8a2f1a' : null)
    }
  }
}
function drawPlant(p, s, now) {
  const wilt = p.moisture === 0 && p.dryFor > 10
  const leaf = wilt ? '#a09040' : '#5f9a3a'
  const leaf2 = wilt ? '#8a7a35' : '#4c8430'
  const sway = Math.sin(now / 1300 + p.cell) * 0.06
  g.save(); g.rotate(sway)
  if (p.stage === 0) { g.fillStyle = '#e7c36b'; g.beginPath(); g.ellipse(0, 0, 2.2 * s, 1.5 * s, 0.4, 0, 7); g.fill(); g.restore(); return }
  const leaves = [2, 4, 6, 7][Math.min(3, p.stage - 1)]
  const len = [5, 7.5, 9.5, 10.5][Math.min(3, p.stage - 1)]
  for (let k = 0; k < leaves; k++) {
    const a = (k / leaves) * Math.PI * 2 + p.cell
    g.save(); g.rotate(a)
    g.fillStyle = k % 2 ? leaf : leaf2
    g.beginPath(); g.ellipse(len * 0.55 * s, 0, len * 0.55 * s, len * 0.24 * s, 0, 0, 7); g.fill()
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 0.4 * s; g.beginPath(); g.moveTo(1 * s, 0); g.lineTo(len * s, 0); g.stroke()
    g.restore()
  }
  if (p.stage >= 4) {
    const colour = FLOWER[p.cell % FLOWER.length]
    for (let k = 0; k < 5; k++) { g.save(); g.rotate((k / 5) * Math.PI * 2); g.fillStyle = colour; g.beginPath(); g.ellipse(3 * s, 0, 3 * s, 1.9 * s, 0, 0, 7); g.fill(); g.restore() }
    g.fillStyle = '#f2c14e'; g.beginPath(); g.arc(0, 0, 1.6 * s, 0, 7); g.fill()
  } else if (p.stage === 3) { g.fillStyle = '#7fae52'; g.beginPath(); g.arc(0, 0, 2.2 * s, 0, 7); g.fill() }
  g.restore()
}

const PALETTE = [
  ['#c9a24a', '#7a5a1c'], ['#ece6da', '#8f97a1'], ['#c26a3d', '#7a3a1c'], ['#3f8a86', '#1f4f4c'], ['#b8463a', '#6e2219'],
  ['#6f8f3a', '#3d5320'], ['#5d6b80', '#323b49'], ['#8a4f7d', '#4e2a46'],
]
function colours(id) {
  if (id === 'pip') return PALETTE[0]
  if (id === 'nacre') return PALETTE[1]
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return PALETTE[2 + (h % (PALETTE.length - 2))]
}
/** A body's place now, between the last two states. */
function placeOf(b) {
  const p = before?.bodies.find((x) => x.id === b.id)
  if (!p || !st || st.paused) return [b.x, b.y]
  const f = Math.min(1, (performance.now() - gotAt) / 150)
  if (Math.hypot(b.x - p.x, b.y - p.y) > 30) return [b.x, b.y]
  return [p.x + (b.x - p.x) * f, p.y + (b.y - p.y) * f]
}
function drawMachines(now) {
  const s = fit.scale
  for (const b of st.bodies) {
    const [mx, my] = placeOf(b)
    const [x, y] = px(mx, my)
    const [body, trim] = colours(b.id)
    const ang = Math.atan2(b.hy, b.hx)
    g.save()
    g.translate(x, y)
    if (selected === b.id || hover?.body === b.id) {
      g.strokeStyle = selected === b.id ? 'rgba(255,236,170,0.95)' : 'rgba(255,236,170,0.55)'
      g.lineWidth = 1.6 * s
      g.setLineDash([3 * s, 2.5 * s])
      g.lineDashOffset = -now / 60
      g.beginPath(); g.arc(0, 0, 13.5 * s, 0, 7); g.stroke()
      g.setLineDash([])
    }
    g.rotate(ang)
    g.scale(1.25, 1.25)
    g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 6 * s; g.shadowOffsetY = 2.5 * s
    // wheels
    g.fillStyle = '#2a2420'
    for (const side of [-1, 1]) { roundRect(g, -5.5 * s, side * 6.2 * s - 1.6 * s, 11 * s, 3.2 * s, 1.4 * s); g.fill() }
    // body
    g.fillStyle = body
    roundRect(g, -8 * s, -5.6 * s, 16 * s, 11.2 * s, 4.2 * s); g.fill()
    g.shadowColor = 'transparent'
    g.strokeStyle = trim; g.lineWidth = 0.9 * s; g.stroke()
    // a lamp in front
    g.fillStyle = b.thinking ? '#ffe9a0' : '#f6efe0'
    g.beginPath(); g.arc(6.4 * s, 0, 1.5 * s, 0, 7); g.fill()
    // the cup, seen from above: water by how full it is
    g.fillStyle = '#e8e4dc'; g.beginPath(); g.arc(-1.8 * s, 0, 4.2 * s, 0, 7); g.fill()
    g.strokeStyle = '#9aa0a6'; g.lineWidth = 0.6 * s; g.stroke()
    if (b.drops > 0) {
      g.fillStyle = '#3d8cc4'
      g.beginPath(); g.arc(-1.8 * s, 0, 3.6 * s * Math.sqrt(b.drops / b.capacity), 0, 7); g.fill()
    }
    g.restore()
    // thinking: three dots turning above
    if (b.thinking) {
      for (let k = 0; k < 3; k++) {
        const a = now / 400 + (k * Math.PI * 2) / 3
        g.fillStyle = b.thinking.kind === 'rewrite' ? 'rgba(255,214,120,0.95)' : 'rgba(255,248,230,0.9)'
        g.beginPath(); g.arc(x + Math.cos(a) * 4 * s, y - 15 * s + Math.sin(a) * 1.6 * s, 1.3 * s, 0, 7); g.fill()
      }
    }
    label(b.name, x, y + 16 * s, null, b.version > 1 ? `v${b.version}` : null)
  }
}
function label(text, x, y, colour = null, small = null) {
  g.font = `600 ${Math.max(10, 11 * Math.min(1.2, fit.scale / 1.6))}px ${getComputedStyle(document.body).getPropertyValue('--serif') || 'Georgia'}`
  const w = g.measureText(text).width + (small ? g.measureText(small).width * 0.85 + 6 : 0)
  g.fillStyle = 'rgba(246,238,221,0.88)'
  roundRect(g, x - w / 2 - 5, y - 1, w + 10, 15, 7); g.fill()
  g.fillStyle = colour ?? '#2b2118'
  g.textAlign = 'left'; g.textBaseline = 'top'
  g.fillText(text, x - w / 2, y + 1)
  if (small) { g.fillStyle = '#8a6a26'; g.font = `600 9px ${'system-ui'}`; g.fillText(small, x - w / 2 + g.measureText(text).width + 14, y + 3) }
}

function drawBuilding() {
  if (tool === 'look' || !hover?.cell && hover?.cell !== 0) return
  const s = fit.scale
  // faint squares while building
  g.strokeStyle = 'rgba(255,240,210,0.10)'
  g.lineWidth = 1
  for (let c = 0; c <= st.w; c++) { const [x0, y0] = px(c * st.cell, 0), [, y1] = px(c * st.cell, H()); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0, y1); g.stroke() }
  for (let r = 0; r <= st.h; r++) { const [x0, y0] = px(0, r * st.cell), [x1] = px(W(), r * st.cell); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y0); g.stroke() }
  const [c, r] = colRow(hover.cell)
  const [x, y] = px(c * st.cell, r * st.cell)
  g.fillStyle = tool === 'remove' ? 'rgba(200,60,40,0.18)' : 'rgba(255,240,200,0.16)'
  g.fillRect(x, y, st.cell * s, st.cell * s)
  if (drag?.path.length > 1) {
    g.strokeStyle = 'rgba(255,236,170,0.85)'; g.lineWidth = 3 * s; g.lineCap = 'round'; g.lineJoin = 'round'
    g.setLineDash([5 * s, 4 * s])
    g.beginPath()
    drag.path.forEach((i, k) => { const [qx, qy] = px(...centre(i)); k ? g.lineTo(qx, qy) : g.moveTo(qx, qy) })
    g.stroke()
    g.setLineDash([])
  }
}

// ------------------------------------------------------------------ speech and thought bubbles
const bubbleEls = new Map()
function bubbles() {
  const keep = new Set()
  const t = st.t
  const life = (text) => 5 + text.length * 0.06
  const latest = new Map()
  for (const l of st.speech) if (t - l.t < life(l.text) && l.t <= t + 0.5) latest.set(l.from, l)
  const put = (key, cls, html, x, y) => {
    keep.add(key)
    let el = bubbleEls.get(key)
    if (!el) { el = document.createElement('div'); el.className = 'bubble ' + cls; el.innerHTML = html; $('bubbles').append(el); bubbleEls.set(key, el) }
    el.style.left = x + 'px'
    el.style.top = y + 'px'
    return el
  }
  for (const [from, l] of latest) {
    const key = `say|${l.t}|${from}`
    if (from === 'hand') {
      put(key, 'gardener', `<span class="who">You${l.to ? ` to ${esc(nameOf(l.to))}` : ''}</span>${esc(l.text)}`, innerWidth / 2 - (selected ? 200 : 0), 100)
      continue
    }
    const b = st.bodies.find((x) => x.id === from)
    if (!b) continue
    const [x, y] = px(...placeOf(b))
    const el = put(key, '', `<span class="who">${esc(b.name)}${l.to && l.to !== 'hand' ? ` to ${esc(nameOf(l.to))}` : ''}</span>${esc(l.text)}`, x, y - 22 * fit.scale)
    el.style.opacity = Math.min(1, life(l.text) - (t - l.t))
  }
  for (const b of st.bodies) {
    // a thought shows for the machine you are looking at or pointing to; the rest just turn their three dots
    if (!b.thinking?.question || latest.has(b.id) || (b.id !== selected && b.id !== hover?.body)) continue
    const [x, y] = px(...placeOf(b))
    const q = b.thinking.question.length > 90 ? b.thinking.question.slice(0, 88) + '…' : b.thinking.question
    put(`think|${b.id}|${b.thinking.since}`, 'thought', b.thinking.kind === 'rewrite' ? `rewriting my program…` : esc(q), x, y - 22 * fit.scale)
  }
  for (const [k, el] of bubbleEls) if (!keep.has(k)) { el.remove(); bubbleEls.delete(k) }
}
const nameOf = (id) => (id === 'hand' ? 'you' : st.bodies.find((b) => b.id === id)?.name ?? id)

// ------------------------------------------------------------------ notices from the world's events
let seenEvent = 0
function notice(html, cls = '') {
  const el = document.createElement('div')
  el.className = 'notice ' + cls
  el.innerHTML = html
  $('notices').append(el)
  while ($('notices').children.length > 4) $('notices').firstChild.remove()
  setTimeout(() => el.classList.add('gone'), 6500)
  setTimeout(() => el.remove(), 7500)
}
function announce(e) {
  const N = (id) => `<b>${esc(nameOf(id))}</b>`
  if (e.kind === 'rewrote') notice(`${N(e.body)} rewrote its program: <i>${esc(e.summary)}</i>`)
  else if (e.kind === 'rewriting') notice(`${N(e.body)} is rewriting its program…`)
  else if (e.kind === 'rewrite-failed') notice(`${N(e.body)} tried to rewrite its program, but it would not work.`)
  else if (e.kind === 'program-failed') notice(`${N(e.body)}’s program stumbled: <i>${esc(e.message.slice(0, 90))}</i>`, 'warn')
  else if (e.kind === 'arrive') notice(`A new machine rolled out of the shed.`)
  else if (e.kind === 'named') notice(`The newcomer calls itself ${N(e.body)}.`)
  else if (e.kind === 'flower') notice(`${esc(e.place)} flowered. You have a new seed.`)
  else if (e.kind === 'wilt') notice(`${esc(e.place)} is wilting.`, 'warn')
  else if (e.kind === 'bump') notice(`${N(e.bodies[0])} and ${N(e.bodies[1])} bumped into each other.`)
}

// ------------------------------------------------------------------ the machine's notebook
function openPanel(id) {
  selected = id
  detail = null
  shownVersion = null
  $('panel').hidden = false
  staticKey = ''
  sayTo()
  pollMachine()
  renderPanel()
}
function closePanel() {
  selected = null
  $('panel').hidden = true
  staticKey = ''
  sayTo()
}
function renderPanel() {
  if (!selected || !st) return
  const b = st.bodies.find((x) => x.id === selected)
  if (!b) return closePanel()
  const d = detail?.id === selected ? detail : null
  const [body] = colours(b.id)
  const card = b.card
  const doing = { goTo: `going to ${b.toward === 'pot' ? 'the driest pot' : b.toward === 'well' ? 'the nearest well' : b.toward}`, backUp: 'backing up', pullOver: 'pulling over', fill: 'filling its cup', pour: 'pouring', wait: 'waiting' }[b.doing] ?? 'doing nothing'
  const think = b.thinking ? `<div><span class="label">${b.thinking.kind === 'rewrite' ? 'Rewriting its program, because' : 'Thinking'}</span>${esc(b.thinking.question)}</div>` : ''
  let body2 = ''
  if (panelTab === 'mind') {
    const notes = (d?.notes ?? []).slice().reverse()
    const thoughts = (d?.thoughts ?? []).filter((c) => c.kind === 'think').slice().reverse()
    body2 = `
      <div class="now"><div class="label">Now</div>${esc(b.name)} is ${esc(doing)}, carrying ${b.drops} of ${b.capacity} drops.${think}</div>
      <h3>What it remembers</h3>
      ${notes.length ? `<ul>${notes.map((n) => `<li><span class="t">${clock(n.t)}</span>${esc(n.note)}</li>`).join('')}</ul>` : '<p class="empty">Nothing yet.</p>'}
      <h3>Recent thoughts</h3>
      ${thoughts.length ? `<ul>${thoughts.map((c) => `<li><span class="t">${clock(c.t)}</span><span class="q">${esc(c.question)}</span><br><span class="a">${esc(c.answer)}</span>${odds(c)}</li>`).join('')}</ul>` : '<p class="empty">No thoughts yet.</p>'}
      ${d?.heard?.length ? `<h3>What it heard</h3><ul>${d.heard.slice().reverse().map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}`
  } else {
    const versions = (d?.programs ?? []).slice().reverse()
    const v = versions.find((p) => p.n === shownVersion) ?? versions[0]
    body2 = versions.length ? `
      ${versions.map((p) => `<div class="version${p === v ? ' on' : ''}" data-n="${p.n}"><span class="n">VERSION ${p.n} · ${clock(p.at)}</span><div>${esc(p.summary)}</div>${p.reason ? `<div class="why">because ${esc(p.reason)}</div>` : ''}</div>`).join('')}
      <h3>Version ${v.n}</h3><pre>${esc(v.source)}</pre>` : '<p class="empty">Loading…</p>'
  }
  $('panel').innerHTML = `
    <header><span class="swatch" style="background:${body}"></span><div><h2>${esc(b.name)}</h2>
      ${card ? `<div class="card-line">${esc(card.body)}; ${esc(card.idiom)}</div>` : ''}</div>
      <button class="close" aria-label="Close">×</button></header>
    <div class="tabs"><button data-tab="mind" class="${panelTab === 'mind' ? 'on' : ''}">Mind</button><button data-tab="program" class="${panelTab === 'program' ? 'on' : ''}">Program (${b.version})</button></div>
    <div class="body">${body2}</div>`
  $('panel').querySelector('.close').onclick = closePanel
  for (const t of $('panel').querySelectorAll('[data-tab]')) t.onclick = () => { panelTab = t.dataset.tab; renderPanel() }
  for (const t of $('panel').querySelectorAll('.version')) t.onclick = () => { shownVersion = Number(t.dataset.n); renderPanel() }
}
function odds(c) {
  if (!c.probabilities || !c.options?.length) return ''
  const p = c.options.map((o) => c.probabilities[o] ?? 0)
  const top = Math.max(...p)
  return `<div class="odds" title="${esc(c.options.map((o, i) => `${o}: ${Math.round(p[i] * 100)}%`).join(' · '))}">${p.map((v) => `<span class="${v === top ? 'top' : ''}" style="flex:${Math.max(0.02, v)}"></span>`).join('')}</div>`
}
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

// ------------------------------------------------------------------ input
function pointer(e) {
  const [x, y] = mm(e.clientX, e.clientY)
  const body = st.bodies.map((b) => ({ b, d: Math.hypot(placeOf(b)[0] - x, placeOf(b)[1] - y) })).filter((o) => o.d < 14).sort((a, b) => a.d - b.d)[0]?.b
  const cell = cellAt(x, y)
  const place = cell != null ? st.places.find((p) => p.cell === cell) : null
  return { x, y, cell, body: body?.id ?? null, place: place?.id ?? null }
}
canvas.addEventListener('pointermove', (e) => {
  if (!st) return
  hover = pointer(e)
  canvas.classList.toggle('hovering', tool === 'look' && !!(hover.body || hover.place))
  if (drag && hover.cell != null && hover.cell !== drag.path.at(-1)) {
    // fill in the squares between, one step at a time
    let [c, r] = colRow(drag.path.at(-1))
    const [tc, tr] = colRow(hover.cell)
    while (c !== tc || r !== tr) {
      if (c !== tc) c += Math.sign(tc - c); else r += Math.sign(tr - r)
      const i = r * st.w + c
      const back = drag.path.indexOf(i)
      if (back >= 0) drag.path.length = back + 1
      else drag.path.push(i)
    }
  }
  tip()
})
canvas.addEventListener('pointerleave', () => { hover = null; tip() })
canvas.addEventListener('pointerdown', (e) => {
  if (!st) return
  const h = pointer(e)
  if (tool === 'look') {
    if (h.body) openPanel(h.body)
    else if (!h.place) closePanel()
  } else if (tool === 'track' && h.cell != null) {
    drag = { path: [h.cell] }
    canvas.setPointerCapture(e.pointerId)
  } else if ((tool === 'pot' || tool === 'well') && h.cell != null) {
    act({ kind: 'place', what: tool, cell: colRow(h.cell) })
  } else if (tool === 'remove') {
    if (h.place) return act({ kind: 'unplace', id: h.place })
    // the nearest piece of track
    let best = null
    for (const [a, b] of st.edges) {
      const [ax, ay] = centre(a), [bx, by] = centre(b)
      const d = Math.hypot((ax + bx) / 2 - h.x, (ay + by) / 2 - h.y)
      if (d < 16 && (!best || d < best.d)) best = { a, b, d }
    }
    if (best) act({ kind: 'unlay', a: colRow(best.a), b: colRow(best.b) })
  }
})
canvas.addEventListener('pointerup', () => {
  if (drag && drag.path.length > 1) act({ kind: 'lay', path: drag.path.map(colRow) })
  drag = null
})
function tip() {
  let el = document.querySelector('.tip')
  const p = tool === 'look' && hover?.place && !hover.body ? st.places.find((x) => x.id === hover.place) : null
  if (!p) return el?.remove()
  if (!el) { el = document.createElement('div'); el.className = 'tip'; $('stage').append(el) }
  const stages = ['a seed', 'a sprout', 'leafing', 'in bud', 'in flower']
  el.innerHTML = p.kind === 'well' ? `<b>${p.id}</b> · ${p.drops} of ${p.capacity} drops` : p.kind === 'pot' ? `<b>${p.id}</b> · ${stages[p.stage]} · ${p.moisture} of ${st.potCapacity} drops${p.moisture === 0 ? ' · dry' : ''}` : '<b>The shed</b> · new machines come out of here'
  const [x, y] = px(...centre(p.cell))
  el.style.left = x + 'px'
  el.style.top = y - 12 * fit.scale + 'px'
}
function setTool(t) {
  tool = t
  for (const b of document.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === t)
  canvas.className = 'tool-' + t
}
for (const b of document.querySelectorAll('[data-tool]')) b.onclick = () => setTool(b.dataset.tool)
for (const b of document.querySelectorAll('[data-speed]')) b.onclick = () => act({ kind: 'speed', x: Number(b.dataset.speed) })
$('pause').onclick = () => act({ kind: 'pause', paused: !st.paused })
function sayTo() {
  const b = selected && st?.bodies.find((x) => x.id === selected)
  $('say-to').innerHTML = b ? `To <b>${esc(b.name)}</b>` : 'To everyone'
}
$('say').onsubmit = (e) => {
  e.preventDefault()
  const words = $('words').value.trim()
  if (!words) return
  act({ kind: 'talk', words, to: selected })
  $('words').value = ''
}
addEventListener('keydown', (e) => {
  if (e.target === $('words')) { if (e.key === 'Escape') $('words').blur(); return }
  if (e.key >= '1' && e.key <= '5') setTool(['look', 'track', 'pot', 'well', 'remove'][Number(e.key) - 1])
  else if (e.key === ' ') { e.preventDefault(); act({ kind: 'pause', paused: !st.paused }) }
  else if (e.key === 'Escape') closePanel()
  else if (e.key === 'Enter') { e.preventDefault(); $('words').focus() }
})
$('begin').onclick = () => { $('welcome').hidden = true; localStorage.setItem('tiny-welcomed', '1') }
if (localStorage.getItem('tiny-welcomed')) $('welcome').hidden = true

// ------------------------------------------------------------------ each state, each frame
function onState() {
  $('seeds').textContent = st.seeds
  $('flowers').textContent = st.flowerings
  $('machines').textContent = st.bodies.length
  $('pause').setAttribute('aria-pressed', String(st.paused))
  for (const b of document.querySelectorAll('[data-speed]')) b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === st.speed && !st.paused))
  const fresh = st.events.filter((e) => e.n > seenEvent)
  if (seenEvent) for (const e of fresh) announce(e)
  seenEvent = Math.max(seenEvent, ...st.events.map((e) => e.n), 0)
  if (selected && !detail) pollMachine()
}
function frame(now) {
  requestAnimationFrame(frame)
  if (!st) return
  layout()
  drawStatic()
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.drawImage(woodLayer, 0, 0)
  g.setTransform(fit.dpr, 0, 0, fit.dpr, 0, 0)
  drawTrack()
  drawPlaces(now)
  drawBuilding()
  drawMachines(now)
  bubbles()
  if (selected && now - (renderPanel.last ?? 0) > 500) { renderPanel.last = now; if (!document.querySelector('#panel pre:hover, #panel .body:hover')) renderPanel() }
}
poll()
requestAnimationFrame(frame)
