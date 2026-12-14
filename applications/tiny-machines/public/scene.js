// The diorama: one canvas, a side view of the bench at axle height. Static wood, wall and ruler are painted once
// per size into an offscreen layer; bodies, water, signals and light are drawn every frame from the latest state,
// with positions extrapolated from each body's speed between the 10 Hz polls.
import { body as drawBody, object as drawObject, height, makeCrazing } from './figures.js'

const ROAD = { from: -70, to: 310 }
const RULER = { from: 0, to: 240 }
const SOUND_SPEED = 400
const HEARING = 350
const SIGHT = 150
const TAU = Math.PI * 2
const FIG = 1.28 // drawn size of a carrier relative to its body
const POT = 1.45 // the seedling's pot and plant, drawn large: it is the reason for everything

function seeded(seed) {
  let s = seed >>> 0 || 1
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)
}

export function createScene(canvas, store) {
  const ctx = canvas.getContext('2d')
  const crazing = makeCrazing(11)
  let W = 0, H = 0, dpr = 1, k = 1, M = 16, roadY = 0
  let layer = null, overlay = null, builtFor = ''
  const disp = {}
  const screens = {}, tags = {} // last drawn positions, kept across polls
  let hits = []
  const P = (id) => disp[id]?.x ?? store.state?.bodies.find((b) => b.id === id)?.x ?? 0
  let last = performance.now()
  const motes = Array.from({ length: 70 }, (_, i) => {
    const r = seeded(i + 3)
    return { x: r(), y: r(), s: 0.4 + r() * 1.4, p: r() * TAU, vx: (r() - 0.5) * 0.004, vy: (r() - 0.3) * 0.003 }
  })

  const sx = (x) => M + (x - ROAD.from) * k
  const wx = (px) => (px - M) / k + ROAD.from
  const geom = () => ({
    road: roadY,
    lane: roadY,
    rulerTop: roadY - 5 * k,
    rulerFront: roadY + 3 * k,
    rulerFace: roadY + 6.5 * k,
    bankTop: roadY - 9 * k,
    bankFront: roadY + 12 * k,
    rail: roadY + 9.5 * k,
    things: roadY + 2 * k,
    back: roadY - 7 * k,
    floor: roadY + 10 * k,
    drawer: roadY + 12 * k,
    horizon: Math.min(roadY - 60 * k, H * 0.42),
  })

  // Full bleed: the whole road spans the width; the road sits low so the bench recedes behind it and a
  // drawer front closes the frame below, leaving the crack under the ruler a dark sliver.
  function resize() {
    W = Math.max(480, window.innerWidth)
    H = Math.max(360, window.innerHeight)
    canvas.style.width = W + 'px'
    canvas.style.height = H + 'px'
    dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.round(W * dpr)
    canvas.height = Math.round(H * dpr)
    M = Math.max(12, W * 0.01)
    k = (W - 2 * M) / (ROAD.to - ROAD.from)
    roadY = Math.round(Math.min(H * 0.76, H - 30 * k))
    builtFor = ''
  }

  // ------------------------------------------------------------------ static layer
  function paintStatic(hc) {
    layer = document.createElement('canvas')
    layer.width = canvas.width
    layer.height = canvas.height
    const c = layer.getContext('2d')
    c.scale(dpr, dpr)
    const g = geom()
    const r = seeded(42)
    if (hc) {
      c.fillStyle = '#000'
      c.fillRect(0, 0, W, H)
      c.fillStyle = '#3a3a3a'
      for (const [a, b] of [[ROAD.from, RULER.from], [RULER.to, ROAD.to]]) {
        c.fillRect(sx(a) - M, g.bankTop, sx(b) - sx(a) + M, H - g.bankTop)
        c.fillStyle = '#fff'
        c.fillRect(sx(a) - M, g.bankTop, sx(b) - sx(a) + M, 2)
        c.fillStyle = '#3a3a3a'
      }
      c.fillStyle = '#fff'
      c.fillRect(sx(0), g.rulerTop, sx(240) - sx(0), g.rulerFace - g.rulerTop)
      c.fillStyle = '#000'
      ticks(c, g, true)
      c.fillStyle = '#ffd21a'
      c.fillRect(sx(ROAD.from) - M, g.rail - 0.5 * k, W, 1 * k)
      paintOverlay(true)
      return
    }
    // The wall and the window light: late afternoon from the right.
    const hz = g.horizon
    const wall = c.createRadialGradient(W * 0.9, -H * 0.05, 10, W * 0.78, H * 0.12, W * 0.95)
    wall.addColorStop(0, '#ffe6b0')
    wall.addColorStop(0.2, '#e9ac62')
    wall.addColorStop(0.55, '#7d4b27')
    wall.addColorStop(1, '#2a1810')
    c.fillStyle = wall
    c.fillRect(0, 0, W, hz + 4)
    c.save()
    c.filter = `blur(${Math.max(6, 3 * k)}px)`
    // the window: a bright pane with mullions, far out of focus
    const wx0 = W * 0.74, wy1 = hz * 0.86
    c.fillStyle = 'rgba(255,246,214,.75)'
    c.fillRect(wx0, -20, W * 0.3, wy1 + 20)
    c.fillStyle = 'rgba(120,72,36,.55)'
    c.fillRect(wx0 + W * 0.115, -20, W * 0.012, wy1 + 20)
    c.fillRect(wx0, wy1 * 0.48, W * 0.3, W * 0.01)
    c.fillStyle = 'rgba(90,52,26,.7)'
    c.fillRect(wx0 - W * 0.02, wy1, W * 0.32, W * 0.018)
    // the pea vine climbing the window
    c.strokeStyle = 'rgba(70,110,40,.8)'
    c.lineWidth = 2.4 * k
    c.beginPath()
    c.moveTo(W * 0.95, wy1)
    c.bezierCurveTo(W * 0.88, hz * 0.6, W * 0.99, hz * 0.3, W * 0.9, -10)
    c.stroke()
    c.fillStyle = 'rgba(95,140,55,.75)'
    for (let i = 0; i < 12; i++) {
      c.beginPath()
      c.ellipse(W * (0.86 + r() * 0.13), hz * (0.04 + r() * 0.8), 5 * k, 3 * k, r() * 3, 0, TAU)
      c.fill()
    }
    // a shelf of jars and tools in the dim left of the room
    c.fillStyle = 'rgba(30,16,8,.55)'
    c.fillRect(0, hz * 0.34, W * 0.42, 3 * k)
    for (const [fx, w, h] of [[0.04, 16, 24], [0.11, 11, 30], [0.2, 20, 18], [0.3, 12, 26]]) {
      c.fillStyle = `rgba(${90 + fx * 200},${60 + fx * 90},30,.3)`
      c.beginPath()
      c.roundRect(W * fx, hz * 0.34 - h * k, w * k, h * k, [w * k * 0.3, w * k * 0.3, 2, 2])
      c.fill()
    }
    c.restore()
    // The far bench recedes out of focus toward the wall.
    const far = c.createLinearGradient(0, hz, 0, g.bankTop)
    far.addColorStop(0, '#5a361b')
    far.addColorStop(0.35, '#8a5a30')
    far.addColorStop(1, '#c08a50')
    c.fillStyle = far
    c.fillRect(0, hz, W, g.bankTop - hz + 2)
    c.save()
    c.filter = `blur(${Math.max(2, 1 * k)}px)`
    grain(c, 0, hz, W, g.bankTop - hz, r, 'rgba(90,50,20,.25)', 30)
    c.restore()
    // the far edge of the bench melts into the wall's shadow
    const seam = c.createLinearGradient(0, hz - 30 * k, 0, hz + 24 * k)
    seam.addColorStop(0, 'rgba(60,34,16,0)')
    seam.addColorStop(0.55, 'rgba(70,40,18,.75)')
    seam.addColorStop(1, 'rgba(90,56,28,0)')
    c.fillStyle = seam
    c.fillRect(0, hz - 30 * k, W, 54 * k)
    // things standing on the far bench, blurred by distance: a thimble, a big gear, a jar of screws,
    // a pocket watch, a pencil in a cup
    c.save()
    c.filter = `blur(${Math.max(4, 1.8 * k)}px)`
    const bt = hz + (g.bankTop - hz) * 0.42
    const thing = (x, w, h, col) => { c.fillStyle = col; c.fillRect(x - (w * k) / 2, bt - h * k, w * k, h * k) }
    // thimble
    c.fillStyle = 'rgba(190,170,140,.7)'
    c.beginPath()
    c.moveTo(W * 0.035, bt)
    c.lineTo(W * 0.04, bt - 16 * k)
    c.quadraticCurveTo(W * 0.035 + 9 * k, bt - 22 * k, W * 0.035 + 18 * k, bt - 16 * k)
    c.lineTo(W * 0.035 + 19 * k, bt)
    c.fill()
    // a big gear, leaning
    c.fillStyle = 'rgba(50,30,14,.7)'
    const gx = W * 0.2, gy = bt - 30 * k
    c.beginPath()
    c.arc(gx, gy, 30 * k, 0, TAU)
    c.fill()
    for (let i = 0; i < 14; i++) {
      const aa = (i / 14) * TAU
      c.save()
      c.translate(gx + Math.cos(aa) * 31 * k, gy + Math.sin(aa) * 31 * k)
      c.rotate(aa)
      c.fillRect(-2 * k, -3 * k, 6 * k, 6 * k)
      c.restore()
    }
    c.fillStyle = 'rgba(200,150,80,.25)'
    c.beginPath()
    c.arc(gx, gy, 9 * k, 0, TAU)
    c.fill()
    // jar of screws
    for (let i = 0; i < 18; i++) {
      c.fillStyle = `rgba(${150 + r() * 60},${110 + r() * 50},60,.5)`
      c.fillRect(W * 0.44 - 12 * k + r() * 22 * k, bt - r() * 16 * k - 2 * k, 3 * k, 1.2 * k)
    }
    // pocket watch on its side
    c.fillStyle = 'rgba(214,176,96,.55)'
    c.beginPath()
    c.ellipse(W * 0.6, bt - 3 * k, 22 * k, 5 * k, 0, 0, TAU)
    c.fill()
    c.fillStyle = 'rgba(250,240,220,.35)'
    c.beginPath()
    c.ellipse(W * 0.6, bt - 4 * k, 17 * k, 3.6 * k, 0, 0, TAU)
    c.fill()
    // pencil in a cup
    thing(W * 0.7, 14, 22, 'rgba(60,40,24,.6)')
    c.save()
    c.translate(W * 0.7, bt - 20 * k)
    c.rotate(-0.12)
    c.fillStyle = 'rgba(40,70,140,.55)'
    c.fillRect(-1.6 * k, -50 * k, 3.2 * k, 50 * k)
    c.restore()
    // bokeh: dust and brass catching the sun
    for (let i = 0; i < 30; i++) {
      const x = W * (0.42 + r() * 0.58), y = r() * (bt - 10)
      const rad = (3 + r() * 9) * k * 0.6
      c.fillStyle = `rgba(255,${200 + Math.floor(r() * 40)},${130 + Math.floor(r() * 60)},${0.1 + r() * 0.22})`
      c.beginPath()
      c.arc(x, y, rad, 0, TAU)
      c.fill()
    }
    c.restore()
    // The near bench surface sharpens toward the road.
    const near = c.createLinearGradient(0, g.bankTop - 14 * k, 0, g.bankTop)
    near.addColorStop(0, 'rgba(160,105,55,0)')
    near.addColorStop(1, 'rgba(170,115,62,.9)')
    c.fillStyle = near
    c.fillRect(0, g.bankTop - 14 * k, W, 14 * k)
    // The drawer crack under the ruler: a dark sliver, then the drawer front below it.
    const gap = c.createLinearGradient(0, g.bankTop, 0, g.drawer)
    gap.addColorStop(0, '#1a0f08')
    gap.addColorStop(1, '#0b0604')
    c.fillStyle = gap
    c.fillRect(sx(0), g.bankTop, sx(240) - sx(0), g.drawer - g.bankTop)
    // the far lip of the crack, just behind the ruler, in shade
    const lip = c.createLinearGradient(0, g.bankTop, 0, g.rulerTop)
    lip.addColorStop(0, '#7a4f2a')
    lip.addColorStop(1, '#2a180c')
    c.fillStyle = lip
    c.fillRect(sx(0), g.bankTop, sx(240) - sx(0), g.rulerTop - g.bankTop)
    // the drawer's floor, deep in the crack, catching a little light
    const fl = c.createLinearGradient(0, g.floor - 3 * k, 0, g.drawer)
    fl.addColorStop(0, 'rgba(90,60,35,0)')
    fl.addColorStop(1, 'rgba(110,74,42,.7)')
    c.fillStyle = fl
    c.fillRect(sx(0), g.floor - 3 * k, sx(240) - sx(0), g.drawer - g.floor + 3 * k)
    // the drawer front: darker maple, slightly out of focus, with a brass pull
    c.save()
    const df = c.createLinearGradient(0, g.drawer, 0, H)
    df.addColorStop(0, '#6e4322')
    df.addColorStop(0.06, '#8a5a30')
    df.addColorStop(1, '#3c2312')
    c.fillStyle = df
    c.fillRect(sx(0), g.drawer, sx(240) - sx(0), H - g.drawer)
    c.fillStyle = 'rgba(255,225,170,.35)'
    c.fillRect(sx(0), g.drawer, sx(240) - sx(0), 1.2)
    grain(c, sx(0), g.drawer + 2, sx(240) - sx(0), H - g.drawer, r, 'rgba(50,25,10,.22)', 14)
    c.filter = `blur(${Math.max(1.5, 0.6 * k)}px)`
    const px = sx(120), py = g.drawer + Math.min(10 * k, (H - g.drawer) * 0.45)
    const pull = c.createLinearGradient(0, py - 2 * k, 0, py + 2 * k)
    pull.addColorStop(0, '#fff0b8')
    pull.addColorStop(0.5, '#b98d3e')
    pull.addColorStop(1, '#4a3410')
    c.fillStyle = pull
    c.beginPath()
    c.roundRect(px - 16 * k, py - 1.8 * k, 32 * k, 3.6 * k, 1.8 * k)
    c.fill()
    c.restore()
    // The two banks: maple, grain along the top, end grain on the front face.
    for (const [a, b] of [[ROAD.from - M / k, RULER.from], [RULER.to, ROAD.to + M / k]]) {
      const x0 = sx(a), x1 = sx(b)
      const top = c.createLinearGradient(0, g.bankTop, 0, g.bankFront)
      top.addColorStop(0, '#9d6a37')
      top.addColorStop(0.5, '#c89458')
      top.addColorStop(1, '#e2b277')
      c.fillStyle = top
      c.fillRect(x0, g.bankTop, x1 - x0, g.bankFront - g.bankTop)
      grain(c, x0, g.bankTop, x1 - x0, g.bankFront - g.bankTop, r, 'rgba(110,62,25,.28)', 40)
      const face = c.createLinearGradient(0, g.bankFront, 0, H)
      face.addColorStop(0, '#a46a33')
      face.addColorStop(0.08, '#7a4b22')
      face.addColorStop(1, '#3a2212')
      c.fillStyle = face
      c.fillRect(x0, g.bankFront, x1 - x0, H - g.bankFront)
      c.save()
      c.beginPath()
      c.rect(x0, g.bankFront, x1 - x0, H - g.bankFront)
      c.clip()
      c.strokeStyle = 'rgba(40,20,8,.25)'
      c.lineWidth = 1
      const cx = (x0 + x1) / 2 + (r() - 0.5) * 40, cy = H + 60 * k
      for (let rad = 8 * k; rad < 120 * k; rad += (1.2 + r() * 1.8) * k) {
        c.beginPath()
        c.arc(cx, cy, rad, 0, TAU)
        c.stroke()
      }
      c.restore()
      // rubbed bevel catching the light
      c.fillStyle = 'rgba(255,225,170,.55)'
      c.fillRect(x0, g.bankFront - 1, x1 - x0, 1.6)
      // inner edge of the crack
      const edge = a < 0 ? x1 : x0
      const sh = c.createLinearGradient(edge, 0, edge + (a < 0 ? 6 * k : -6 * k), 0)
      sh.addColorStop(0, 'rgba(0,0,0,.45)')
      sh.addColorStop(1, 'rgba(0,0,0,0)')
      c.fillStyle = sh
      c.fillRect(Math.min(edge, edge + (a < 0 ? 6 * k : -6 * k)), g.bankFront, 6 * k, H - g.bankFront)
    }
    // The ruler: boxwood, a brass strip at the back, millimetre ticks at the front, numbers on its face.
    const x0 = sx(RULER.from - 4), x1 = sx(RULER.to + 4)
    const rs = c.createLinearGradient(0, g.rulerTop, 0, g.rulerFront)
    rs.addColorStop(0, '#c89c5c')
    rs.addColorStop(1, '#f1d7a0')
    c.fillStyle = rs
    c.fillRect(x0, g.rulerTop, x1 - x0, g.rulerFront - g.rulerTop)
    grain(c, x0, g.rulerTop, x1 - x0, g.rulerFront - g.rulerTop, r, 'rgba(140,90,40,.25)', 18)
    c.fillStyle = '#b99042'
    c.fillRect(x0, g.rulerTop, x1 - x0, 1.2 * k)
    const rf = c.createLinearGradient(0, g.rulerFront, 0, g.rulerFace)
    rf.addColorStop(0, '#e6c588')
    rf.addColorStop(1, '#a87a40')
    c.fillStyle = rf
    c.fillRect(x0, g.rulerFront, x1 - x0, g.rulerFace - g.rulerFront)
    c.fillStyle = 'rgba(255,240,200,.7)'
    c.fillRect(x0, g.rulerFront, x1 - x0, 1)
    c.fillStyle = '#2b1a0c'
    ticks(c, g, false)
    // the ruler's shadow falls into the crack
    const rsh = c.createLinearGradient(0, g.rulerFace, 0, g.rulerFace + 16 * k)
    rsh.addColorStop(0, 'rgba(0,0,0,.6)')
    rsh.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = rsh
    c.fillRect(sx(0), g.rulerFace, sx(240) - sx(0), 16 * k)
    // The brass rail the First Hand rides beside the road.
    const rail = c.createLinearGradient(0, g.rail - 0.6 * k, 0, g.rail + 0.6 * k)
    rail.addColorStop(0, '#fff0b8')
    rail.addColorStop(0.5, '#c69c48')
    rail.addColorStop(1, '#5e4416')
    c.fillStyle = rail
    c.fillRect(0, g.rail - 0.6 * k, W, 1.2 * k)
    paintOverlay(false)
  }

  function ticks(c, g, hc) {
    for (let mm = 0; mm <= 240; mm++) {
      const len = mm % 10 === 0 ? 2.6 : mm % 5 === 0 ? 1.7 : 1
      c.fillRect(sx(mm) - 0.4, g.rulerFront - len * k, mm % 10 === 0 ? 1.1 : 0.7, len * k)
    }
    c.font = `${Math.max(9, 2.6 * k)}px ${getComputedStyle(document.body).getPropertyValue('--serif') || 'serif'}`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillStyle = hc ? '#000' : '#2b1a0c'
    for (let cm = 0; cm <= 24; cm++) c.fillText(String(cm), sx(cm * 10), (g.rulerFront + g.rulerFace) / 2 + 0.3 * k)
  }

  function grain(c, x, y, w, h, r, color, n) {
    c.save()
    c.beginPath()
    c.rect(x, y, w, h)
    c.clip()
    c.strokeStyle = color
    for (let i = 0; i < n; i++) {
      const yy = y + r() * h
      c.lineWidth = 0.4 + r() * 0.9
      c.beginPath()
      c.moveTo(x, yy)
      const amp = r() * 2.5, f = 0.004 + r() * 0.01, ph = r() * 6
      for (let xx = x; xx <= x + w; xx += 12) c.lineTo(xx, yy + Math.sin(xx * f + ph) * amp)
      c.stroke()
    }
    c.restore()
  }

  // Vignette and a blurred brass screw head right in front of the lens: the macro look.
  function paintOverlay(hc) {
    overlay = document.createElement('canvas')
    overlay.width = canvas.width
    overlay.height = canvas.height
    if (hc) return
    const c = overlay.getContext('2d')
    c.scale(dpr, dpr)
    const v = c.createRadialGradient(W * 0.55, H * 0.45, Math.min(W, H) * 0.35, W * 0.5, H * 0.5, W * 0.72)
    v.addColorStop(0, 'rgba(0,0,0,0)')
    v.addColorStop(1, 'rgba(10,5,2,.62)')
    c.fillStyle = v
    c.fillRect(0, 0, W, H)
    c.save()
    c.filter = `blur(${Math.max(6, 3 * k)}px)`
    c.fillStyle = 'rgba(120,88,40,.85)'
    c.beginPath()
    c.ellipse(W * 0.035, H + 6 * k, 30 * k, 16 * k, 0, 0, TAU)
    c.fill()
    c.fillStyle = 'rgba(40,24,10,.8)'
    c.fillRect(W * 0.035 - 22 * k, H - 4 * k, 44 * k, 3 * k)
    c.restore()
  }

  // ------------------------------------------------------------------ per frame
  function frame() {
    const now = performance.now()
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    const st = store.state
    const hc = store.hc
    const motion = !store.reduced && !hc
    const key = `${W}x${H}@${dpr}:${hc}`
    if (key !== builtFor) {
      paintStatic(hc)
      builtFor = key
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(layer, 0, 0)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    hits = []
    placedTags.length = 0
    if (!st) {
      drawText('Waiting for the bench…', W / 2, H / 2, 16, '#f4ead8', 'center')
      return
    }
    const t = store.tNow()
    const g = geom()
    // Positions, extrapolated by speed and eased.
    const since = store.sincePoll()
    for (const b of st.bodies) {
      const d = (disp[b.id] ??= { x: b.x, tilt: 0, turn: 0 })
      const pred = Math.max(ROAD.from, Math.min(ROAD.to, b.x + b.v * since))
      if (Math.abs(pred - d.x) > 25) d.x = pred
      else d.x += (pred - d.x) * Math.min(1, dt * 14)
      const acc = store.accel[b.id] ?? 0
      const target = Math.max(-0.14, Math.min(0.14, -acc * (b.face || 1) * 0.003))
      d.tilt += (target - d.tilt) * Math.min(1, dt * 6)
      if (b.thinking) d.turn += dt * (b.thinking.kind === 'author' ? 9 : 5)
    }
    for (const id of Object.keys(disp)) if (!st.bodies.some((b) => b.id === id)) delete disp[id]

    if (motion) light(g, t)
    well(g, st, t, hc, motion)
    bed(g, st, hc)
    if (st.notch) notch(g, st.notch, hc)
    if (st.wick) wick(g, st, t, hc, motion)
    hits.push({ kind: 'place', id: 'ruler', label: 'the ruler', x0: sx(0), x1: sx(240), y0: g.rulerTop, y1: g.rulerFace })
    hits.push({ kind: 'bench', id: 'bench', label: '', x0: 0, x1: W, y0: g.bankTop - 12 * k, y1: Math.min(H, g.drawer + 18 * k) })
    beads(g, st, t, hc, motion)

    // Objects lying about.
    for (const o of st.objects) {
      if (o.heldBy || o.tiedTo) continue
      const x = sx(o.x), y = g.things
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(k, k)
      drawObject(ctx, o.name, { hc })
      ctx.restore()
      hits.push({ kind: 'object', id: o.id, label: o.name, x0: x - 5 * k, x1: x + 5 * k, y0: y - 7 * k, y1: y + 2 * k })
    }

    // Bodies: those pulled into the notch stand behind, then the road, then the Hand in front.
    const order = [...st.bodies].sort((a, b) => (b.pulled - a.pulled) || ((a.kind === 'hand') - (b.kind === 'hand')))
    for (const b of order) {
      const x = sx(P(b.id))
      const ground = b.kind === 'hand' ? g.rail - 0.6 * k : b.pulled ? g.rulerTop - 2 * k : g.lane
      // Figures are drawn a little larger than their bodies so their silhouettes read; positions stay exact.
      const scale = b.kind === 'hand' ? 1.4 : b.pulled ? 1.1 : FIG
      const kk = k * scale
      if (!hc) shadow(x, ground, kk, b.kind === 'hand' ? 0.7 : 1)
      if (store.focus === b.id) spotlight(x, ground, kk, b, hc)
      const face = b.face || 1
      const d = disp[b.id]
      ctx.save()
      ctx.translate(x, ground)
      ctx.scale(kk * face, kk)
      if (b.pulled && !hc) ctx.globalAlpha = 0.9
      const holding = b.holding
      drawBody(ctx, b, {
        lit: face, hc, motion, time: t, v: b.v, tilt: motion ? d.tilt : 0, crazing,
        thinking: !!b.thinking, keyTurn: d.turn, keyScale: b.thinking ? 1.8 : 1,
        turn: (r) => (face * P(b.id)) / r,
      }, holding)
      ctx.restore()
      if (holding && b.kind !== 'hand') {
        ctx.save()
        ctx.translate(x, ground - (height(b) + 1) * kk)
        ctx.scale(kk * 0.7, kk * 0.7)
        drawObject(ctx, holding, { hc })
        ctx.restore()
      }
      const top = ground - height(b) * kk
      b._screen = screens[b.id] = { x, top, ground }
      hits.push({ kind: 'body', id: b.id, label: b.name, x0: x - (b.width / 2 + 4) * kk, x1: x + (b.width / 2 + 4) * kk, y0: top - 3 * k, y1: ground + 2 * k })
    }
    signals(g, st, t, hc, motion)
    effects(g, st, t, hc, motion)
    // Name tags after everything so they stay legible; a speaking machine's bubble carries its name instead.
    for (const b of st.bodies) {
      const sc = b._screen
      if (!sc || store.speakingNow?.has(b.id) || store.titled) continue
      if (b.kind === 'hand') { if (store.youTag) chip('you', sc.x, sc.top - 3 * k, Math.max(12, Math.min(15, 3.4 * k)), hc).draw() }
      else nameTag(b, sc, t, hc)
    }
    filament(g, st, t, hc, motion)
    threads(g, st, t, hc, motion)
    if (motion) dust(dt, g)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(overlay, 0, 0)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (store.hover && store.hover.kind !== 'bench') {
      const h = store.hover
      const cx = (h.x0 + h.x1) / 2, cy = (h.y0 + h.y1) / 2
      ctx.strokeStyle = hc ? '#ffd21a' : store.speaking ? 'rgba(150,225,255,.9)' : 'rgba(255,236,190,.75)'
      ctx.lineWidth = 1.4
      ctx.setLineDash([3, 4])
      ctx.beginPath()
      ctx.ellipse(cx, cy, (h.x1 - h.x0) / 2 + 5, (h.y1 - h.y0) / 2 + 5, 0, 0, TAU)
      ctx.stroke()
      ctx.setLineDash([])
      if (h.kind !== 'body') paperLabel(h.label, cx, h.y0 - 14, hc)
    }
    if (store.hover?.kind === 'bench' && !store.speaking) {
      // where the Hand would go
      const x = store.hover.px
      ctx.fillStyle = hc ? '#ffd21a' : 'rgba(255,236,190,.55)'
      ctx.beginPath()
      ctx.ellipse(x, g.rail, 4 * k * 0.6, 1.2 * k * 0.6, 0, 0, TAU)
      ctx.fill()
    }
    if (st.handTarget != null) {
      const x = sx(st.handTarget)
      ctx.strokeStyle = hc ? '#ffd21a' : 'rgba(255,236,190,.8)'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.ellipse(x, g.rail, 3.2 * k, 1 * k, 0, 0, TAU)
      ctx.stroke()
    }
  }

  function drawText(text, x, y, size, color, align = 'left', backed = false, strong = false, italic = false) {
    ctx.font = `${italic ? 'italic ' : ''}${strong ? '600 ' : ''}${Math.round(size)}px "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif`
    ctx.textAlign = align
    ctx.textBaseline = 'middle'
    if (align === 'center') {
      const half = ctx.measureText(text).width / 2 + 6
      x = Math.max(half, Math.min(W - half, x))
    }
    if (backed) {
      const w = ctx.measureText(text).width
      const x0 = align === 'center' ? x - w / 2 : x
      ctx.fillStyle = store.hc ? '#000' : 'rgba(20,12,6,.58)'
      ctx.fillRect(x0 - 4, y - size * 0.62, w + 8, size * 1.24)
    }
    ctx.fillStyle = color
    ctx.fillText(text, x, y)
  }

  function shadow(x, ground, kk, f) {
    const gr = ctx.createRadialGradient(x - 7 * kk, ground, 0, x - 7 * kk, ground, 13 * kk * f)
    gr.addColorStop(0, 'rgba(25,12,4,.45)')
    gr.addColorStop(1, 'rgba(25,12,4,0)')
    ctx.save()
    ctx.translate(x - 7 * kk, ground)
    ctx.scale(1, 0.16)
    ctx.translate(-(x - 7 * kk), -ground)
    ctx.fillStyle = gr
    ctx.beginPath()
    ctx.arc(x - 7 * kk, ground, 13 * kk * f, 0, TAU)
    ctx.fill()
    ctx.restore()
  }

  function spotlight(x, ground, kk, b, hc) {
    if (hc) {
      ctx.strokeStyle = '#ffd21a'
      ctx.lineWidth = 2
      ctx.strokeRect(x - (b.width / 2 + 3) * kk, ground - (height(b) + 2) * kk, (b.width + 6) * kk, (height(b) + 3) * kk)
      return
    }
    const gr = ctx.createRadialGradient(x, ground - 10 * kk, 2, x, ground - 10 * kk, 22 * kk)
    gr.addColorStop(0, 'rgba(255,230,170,.28)')
    gr.addColorStop(1, 'rgba(255,230,170,0)')
    ctx.fillStyle = gr
    ctx.fillRect(x - 24 * kk, ground - 34 * kk, 48 * kk, 36 * kk)
    ctx.fillStyle = 'rgba(255,225,150,.9)'
    ctx.beginPath()
    ctx.moveTo(x - 2.2 * kk, ground + 2.2 * kk)
    ctx.lineTo(x + 2.2 * kk, ground + 2.2 * kk)
    ctx.lineTo(x, ground + 0.6 * kk)
    ctx.fill()
  }

  function light(g, t) {
    // a slow shaft of window light from the upper right
    ctx.save()
    const gr = ctx.createLinearGradient(W, 0, W * 0.45, H)
    gr.addColorStop(0, 'rgba(255,215,140,.16)')
    gr.addColorStop(1, 'rgba(255,215,140,0)')
    ctx.fillStyle = gr
    ctx.beginPath()
    ctx.moveTo(W * 0.78, 0)
    ctx.lineTo(W, 0)
    ctx.lineTo(W * 0.62, g.bankTop)
    ctx.lineTo(W * 0.3, g.bankTop)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }

  function well(g, st, t, hc, motion) {
    const w = st.well
    const x = sx(w.x), base = g.back, wd = 15 * k, ht = 25 * k
    // the cold pipe above, beaded with condensation
    const py = base - ht - 16 * k
    ctx.fillStyle = hc ? '#888' : (() => {
      const gr = ctx.createLinearGradient(0, py - 2.4 * k, 0, py + 2.4 * k)
      gr.addColorStop(0, '#e4b48a')
      gr.addColorStop(0.5, '#a0623a')
      gr.addColorStop(1, '#4a2614')
      return gr
    })()
    ctx.fillRect(0, py - 2.4 * k, x + 16 * k, 4.8 * k)
    ctx.beginPath()
    ctx.ellipse(x + 16 * k, py, 1.2 * k, 2.4 * k, 0, 0, TAU)
    ctx.fill()
    if (!hc) {
      ctx.fillStyle = 'rgba(220,240,250,.55)'
      for (let i = 0; i < 9; i++) {
        ctx.beginPath()
        ctx.arc(x - 20 * k + i * 4.1 * k, py + 2.2 * k, 0.45 * k, 0, TAU)
        ctx.fill()
      }
    }
    // the forming and falling drop
    const phase = Math.max(0, Math.min(1, 1 - (w.next - t) / w.every))
    const surface = base - 1.5 * k - (ht - 3 * k) * Math.min(1, w.drops / w.capacity)
    if (phase < 0.86 || !motion) {
      const r = (0.5 + phase * 1.1) * k
      ctx.beginPath()
      ctx.ellipse(x, py + 2.4 * k + r * 0.9, r * 0.85, r, 0, 0, TAU)
      ctx.fillStyle = hc ? '#33d6ff' : 'rgba(170,220,235,.9)'
      ctx.fill()
    } else {
      const f = (phase - 0.86) / 0.14
      const y = py + 3 * k + (surface - py - 3 * k) * f * f
      ctx.beginPath()
      ctx.ellipse(x, y, 1.1 * k, 1.5 * k, 0, 0, TAU)
      ctx.fillStyle = hc ? '#33d6ff' : 'rgba(170,220,235,.95)'
      ctx.fill()
    }
    // the jar: a glass well with its water
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(x - wd / 2, base - ht)
    ctx.lineTo(x - wd / 2 + k, base)
    ctx.lineTo(x + wd / 2 - k, base)
    ctx.lineTo(x + wd / 2, base - ht)
    ctx.closePath()
    ctx.fillStyle = hc ? '#000' : 'rgba(255,240,210,.14)'
    ctx.fill()
    ctx.save()
    ctx.clip()
    ctx.fillStyle = hc ? '#33d6ff' : 'rgba(100,175,200,.72)'
    ctx.fillRect(x - wd, surface, wd * 2, base - surface)
    if (!hc) {
      ctx.fillStyle = 'rgba(235,250,255,.8)'
      ctx.fillRect(x - wd, surface, wd * 2, 0.6 * k)
    }
    ctx.restore()
    ctx.lineWidth = hc ? 2 : 1.3
    ctx.strokeStyle = hc ? '#fff' : 'rgba(255,240,210,.85)'
    ctx.stroke()
    if (!hc) {
      ctx.strokeStyle = 'rgba(255,255,255,.5)'
      ctx.beginPath()
      ctx.moveTo(x + wd / 2 - 2 * k, base - ht + 2 * k)
      ctx.lineTo(x + wd / 2 - 2.6 * k, base - 2 * k)
      ctx.stroke()
    }
    ctx.restore()
    ctx.fillStyle = hc ? '#ffd21a' : '#b08a3e'
    ctx.fillRect(x - wd / 2 - 0.6 * k, base - ht - 1.2 * k, wd + 1.2 * k, 1.2 * k)
    hits.push({ kind: 'place', id: 'well', label: 'the well', x0: x - wd / 2, x1: x + wd / 2, y0: py - 3 * k, y1: base })
  }

  function bed(g, st, hc) {
    const bd = st.bed
    { const k = kq() // the pot is drawn at its own, larger scale
    const x = sx(bd.x), base = g.back, ht = 19 * k, top = base - ht
    const m = bd.moisture, [lo, hi] = bd.band
    const wet = Math.max(0, Math.min(1, m / (hi + 4)))
    // terracotta pot, darker where wet
    ctx.beginPath()
    ctx.moveTo(x - 15 * k, top)
    ctx.lineTo(x - 12 * k, base)
    ctx.lineTo(x + 12 * k, base)
    ctx.lineTo(x + 15 * k, top)
    ctx.closePath()
    if (hc) ctx.fillStyle = '#c05a20'
    else {
      const gr = ctx.createLinearGradient(x - 15 * k, 0, x + 15 * k, 0)
      const l = 1 - wet * 0.35
      gr.addColorStop(0, `rgb(${Math.round(120 * l)},${Math.round(58 * l)},${Math.round(34 * l)})`)
      gr.addColorStop(0.7, `rgb(${Math.round(196 * l)},${Math.round(104 * l)},${Math.round(62 * l)})`)
      gr.addColorStop(1, `rgb(${Math.round(232 * l)},${Math.round(150 * l)},${Math.round(100 * l)})`)
      ctx.fillStyle = gr
    }
    ctx.fill()
    ctx.fillStyle = hc ? '#e07a40' : '#b86a42'
    ctx.fillRect(x - 16 * k, top - 2.2 * k, 32 * k, 3 * k)
    // soil: darker with moisture; glossy when flooded
    const dry = [176, 140, 98], damp = [58, 36, 22]
    const col = dry.map((c, i) => Math.round(c + (damp[i] - c) * wet))
    ctx.beginPath()
    ctx.ellipse(x, top - 2.2 * k, 14.6 * k, 3.2 * k, 0, Math.PI, TAU)
    ctx.fillStyle = hc ? (m < lo ? '#b08040' : m > hi ? '#3366ff' : '#553311') : `rgb(${col.join(',')})`
    ctx.fill()
    if (m > hi && !hc) {
      ctx.fillStyle = 'rgba(150,210,230,.7)'
      ctx.beginPath()
      ctx.ellipse(x, top - 2.6 * k, 10 * k, 0.9 * k, 0, 0, TAU)
      ctx.fill()
    }
    // the pea seedling: wilts below the band, stands in it, yellows above it
    const perkP = store.perk ? Math.max(0, 1 - (performance.now() - store.perk) / 1100) : 0
    const droop = Math.max(0, (m < lo ? (lo - m) / lo : 0) - perkP * 0.25)
    const sick = m > hi ? Math.min(1, (m - hi) / 6) : 0
    const stem = hc ? '#5fd35f' : `rgb(${Math.round(80 + 90 * sick)},${Math.round(130 + 20 * sick)},${Math.round(50 - 10 * sick)})`
    const sy = top - 3.4 * k
    const bounce = store.reduced ? 0 : perkP * Math.sin(perkP * 14) * 2.2 * k
    const story = st.story ?? {}
    const grow = 0.72 + 0.42 * Math.min(1, (story.delivered ?? 0) / (story.goal || 12))
    const tipX = x + (2 + 16 * droop) * k, tipY = sy - (38 * grow - 26 * droop) * k - bounce
    ctx.strokeStyle = stem
    ctx.lineWidth = Math.max(1.5, 0.9 * k)
    ctx.beginPath()
    ctx.moveTo(x - 1 * k, sy)
    ctx.quadraticCurveTo(x - 3 * k, sy - 22 * k, tipX, tipY)
    ctx.stroke()
    const leaf = (lx, ly, ang, s) => {
      ctx.save()
      ctx.translate(lx, ly)
      ctx.rotate(ang + droop * 1.2)
      ctx.beginPath()
      ctx.ellipse(s * 3.8 * k, 0, 4 * k, 1.9 * k, 0, 0, TAU)
      ctx.fillStyle = stem
      ctx.fill()
      ctx.restore()
    }
    leaf(x - 2 * k, sy - 14 * k, -0.4, 1)
    leaf(x - 2 * k, sy - 15 * k, 0.4, -1)
    leaf(tipX, tipY, -0.2, 1)
    if (grow > 0.9) leaf(x - 2.5 * k, sy - 26 * grow * k, -0.6, 1), leaf(x - 2.5 * k, sy - 27 * grow * k, 0.5, -1)
    // at the goal a pea flower opens at the tip
    if ((story.delivered ?? 0) >= (story.goal || 12)) {
      ctx.save()
      ctx.translate(tipX + 1.5 * k, tipY - 1 * k)
      for (const [a, c] of [[-0.5, hc ? '#fff' : '#f7e9f2'], [0.6, hc ? '#fff' : '#efd3e6'], [0, hc ? '#ff66cc' : '#d98bb8']]) {
        ctx.save()
        ctx.rotate(a)
        ctx.beginPath()
        ctx.ellipse(0, -2.2 * k, 1.9 * k, 2.6 * k, 0, 0, TAU)
        ctx.fillStyle = c
        ctx.fill()
        ctx.restore()
      }
      ctx.restore()
    }
    // tendril
    ctx.lineWidth = Math.max(1, 0.35 * k)
    ctx.beginPath()
    ctx.moveTo(tipX, tipY)
    ctx.quadraticCurveTo(tipX - 4 * k, tipY - 6 * k + droop * 10 * k, tipX - 1 * k, tipY - 8 * k + droop * 12 * k)
    ctx.stroke()
    // a little brass hygrometer stuck in the soil: the band and the needle
    const gx = x + 9 * k, gy = top - 11 * k, gr = 4.2 * k
    ctx.strokeStyle = hc ? '#fff' : '#3b2a14'
    ctx.lineWidth = Math.max(1, 0.4 * k)
    ctx.beginPath()
    ctx.moveTo(gx, gy)
    ctx.lineTo(gx, top - 2 * k)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(gx, gy, gr, 0, TAU)
    ctx.fillStyle = hc ? '#000' : '#f3e6c6'
    ctx.fill()
    ctx.lineWidth = Math.max(1, 0.5 * k)
    ctx.strokeStyle = hc ? '#ffd21a' : '#b08a3e'
    ctx.stroke()
    const full = 24
    const ang = (v) => Math.PI * 0.8 + (Math.min(full, v) / full) * Math.PI * 1.4
    ctx.beginPath()
    ctx.arc(gx, gy, gr * 0.72, ang(lo), ang(hi))
    ctx.strokeStyle = hc ? '#5fd35f' : 'rgba(80,140,50,.9)'
    ctx.lineWidth = Math.max(1.5, 0.8 * k)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(gx, gy)
    ctx.lineTo(gx + Math.cos(ang(m)) * gr * 0.85, gy + Math.sin(ang(m)) * gr * 0.85)
    ctx.strokeStyle = m < lo || m > hi ? (hc ? '#ff3030' : '#b3261e') : hc ? '#fff' : '#2b1a0c'
    ctx.lineWidth = Math.max(1, 0.35 * k)
    ctx.stroke()
    hits.push({ kind: 'place', id: 'bed', label: 'the seedling', x0: x - 16 * k, x1: x + 16 * k, y0: tipY - 6 * k, y1: base })
      }
  }
  const kq = () => k * POT

  function notch(g, n, hc) {
    const x0 = sx(n.from), x1 = sx(n.to), y = g.rulerTop
    const planks = [[0, 0], [0.33, -1.4], [0.66, 0]]
    for (const [f, dy] of planks) {
      const a = x0 + (x1 - x0) * f
      ctx.fillStyle = hc ? '#c8a060' : '#b98a4f'
      ctx.fillRect(a - 2 * k, y - 3.2 * k + dy * k, (x1 - x0) / 3 + 4 * k, 3.2 * k)
      ctx.strokeStyle = hc ? '#fff' : 'rgba(70,40,15,.7)'
      ctx.lineWidth = 1
      ctx.strokeRect(a - 2 * k, y - 3.2 * k + dy * k, (x1 - x0) / 3 + 4 * k, 3.2 * k)
    }
    ctx.fillStyle = hc ? '#ffd21a' : '#c69c48'
    for (const x of [x0, x1]) ctx.fillRect(x - 1, g.rulerFront, 2, g.rulerFace - g.rulerFront + 2 * k)
    ctx.fillRect(x0, g.rulerFace + 1.6 * k, x1 - x0, 0.5 * k)
    hits.push({ kind: 'place', id: 'notch', label: 'the notch', x0, x1, y0: y - 5 * k, y1: y })
  }

  function wick(g, st, t, hc, motion) {
    const a = { x: sx(st.well.x + 6), y: g.back - 4 * k }
    const b = { x: sx(st.bed.x - 12), y: g.back - 6 * k }
    const under = g.rulerFace + 1.5 * k
    ctx.strokeStyle = hc ? '#fff' : 'rgba(205,215,220,.95)'
    ctx.lineWidth = Math.max(1.2, 0.5 * k)
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.quadraticCurveTo(sx(-8), under + 8 * k, sx(0), under)
    ctx.quadraticCurveTo(sx(120), under + 6 * k, sx(240), under)
    ctx.quadraticCurveTo(sx(258), under + 8 * k, b.x, b.y)
    ctx.stroke()
    if (!motion) return
    const f = Math.max(0, Math.min(1, 1 - (st.wick.next - t) / st.wick.every))
    const xw = st.well.x + 6 + (st.bed.x - 12 - st.well.x - 6) * f
    const y = xw < 0 ? a.y + (under - a.y) * Math.min(1, (xw - st.well.x - 6) / (0 - st.well.x - 6)) : xw > 240 ? under + (b.y - under) * ((xw - 240) / (st.bed.x - 12 - 240)) : under + Math.sin((xw / 240) * Math.PI) * 3 * k
    ctx.beginPath()
    ctx.ellipse(sx(xw), y + 0.6 * k, 1.1 * k, 1.3 * k, 0, 0, TAU)
    ctx.fillStyle = hc ? '#33d6ff' : 'rgba(150,215,235,.95)'
    ctx.fill()
  }

  function beads(g, st, t, hc, motion) {
    for (const s of st.ledger.spilled) {
      if (s.onBed) continue
      const overGap = s.x > RULER.from && s.x < RULER.to
      const land = overGap ? g.floor : g.things + 1 * k
      const fall = motion ? Math.max(0, Math.min(1, (t - s.t) / 0.7)) : 1
      const y0 = g.lane - 8 * k
      const y = y0 + (land - y0) * fall * fall
      const x = sx(s.x) + ((s.x * 7.3) % 5) * k * 0.4
      ctx.beginPath()
      ctx.ellipse(x, y - 0.8 * k, (fall >= 1 ? 1.3 : 0.9) * k, (fall >= 1 ? 0.8 : 1.2) * k, 0, 0, TAU)
      ctx.fillStyle = hc ? '#33d6ff' : 'rgba(140,200,220,.9)'
      ctx.fill()
      if (!hc) {
        ctx.fillStyle = 'rgba(255,255,255,.85)'
        ctx.beginPath()
        ctx.arc(x + 0.4 * k, y - 1.2 * k, 0.3 * k, 0, TAU)
        ctx.fill()
      }
    }
  }

  function signals(g, st, t, hc, motion) {
    for (const s of store.allSignals()) {
      const end = s.until + 1.2
      if (t < s.t0 - 0.05 || t > end + HEARING / SOUND_SPEED) continue
      const from = st.bodies.find((b) => b.id === s.from)
      const ex = sx(from ? P(from.id) : s.x)
      const ey = (from?._screen?.ground ?? g.lane) - 9 * k
      const face = from?.face || 1
      for (const p of s.pulses) {
        const start = s.t0 + p.start
        if (s.kind === 'sound') {
          if (!motion) continue
          const r = (t - start) * SOUND_SPEED
          if (r < 0 || r > HEARING) continue
          const a = (1 - r / HEARING) * 0.85
          ctx.strokeStyle = `rgba(255,236,190,${a})`
          ctx.lineWidth = p.c === '-' ? 3 : 1.5
          ctx.beginPath()
          ctx.ellipse(ex, g.lane, r * k, r * k * 0.07 + 1, 0, 0, TAU)
          ctx.stroke()
          ctx.strokeStyle = `rgba(255,236,190,${a * 0.35})`
          ctx.beginPath()
          ctx.arc(ex, ey, r * k * 0.5, Math.PI * 1.05, Math.PI * 1.95)
          ctx.stroke()
          // a long pulse leaves a band: draw its trailing edge too
          if (p.c === '-') {
            const r2 = (t - start - p.dur) * SOUND_SPEED
            if (r2 > 0) {
              ctx.strokeStyle = `rgba(255,236,190,${a * 0.6})`
              ctx.lineWidth = 1
              ctx.beginPath()
              ctx.ellipse(ex, g.lane, r2 * k, r2 * k * 0.07 + 1, 0, 0, TAU)
              ctx.stroke()
            }
          }
        } else if (t >= start && t <= start + p.dur) {
          // a lamp flash: a cone of light in the direction the sender faces
          ctx.save()
          const len = SIGHT * 1.4 * k
          const gr = ctx.createLinearGradient(ex, 0, ex + face * len, 0)
          gr.addColorStop(0, hc ? 'rgba(255,255,0,.8)' : 'rgba(255,235,160,.55)')
          gr.addColorStop(1, 'rgba(255,235,160,0)')
          ctx.fillStyle = gr
          ctx.beginPath()
          ctx.moveTo(ex + face * 4 * k, ey)
          ctx.lineTo(ex + face * len, ey - 14 * k)
          ctx.lineTo(ex + face * len, ey + 10 * k)
          ctx.closePath()
          ctx.fill()
          ctx.beginPath()
          ctx.arc(ex + face * 6 * k, ey, 3.2 * k, 0, TAU)
          ctx.fillStyle = hc ? '#ff0' : 'rgba(255,245,200,.95)'
          ctx.fill()
          ctx.restore()
        }
        // the emitter itself: a spark while a pulse sounds
        if (s.kind === 'sound' && t >= start && t <= start + p.dur) {
          ctx.beginPath()
          ctx.arc(ex, ey, (p.c === '-' ? 2.4 : 1.6) * k, 0, TAU)
          ctx.fillStyle = hc ? '#ff0' : 'rgba(255,245,210,.9)'
          ctx.fill()
        }
      }
      // The pattern itself, pencilled on a slip above the emitter while it plays.
      if (t <= s.until + 1.2) chip((s.kind === 'light' ? '☼ ' : '♪ ') + s.pattern.replaceAll('.', '·').replaceAll('-', '–'), ex, ey - (from?.kind === 'hand' ? 26 : 16) * k, 15, hc, { italic: false }).draw()
      // What arrives at each listener: a bright ring if heard, a grey cross if lost.
      for (const [id, l] of Object.entries(s.listeners ?? {})) {
        const lb = st.bodies.find((b) => b.id === id)
        if (!lb?._screen) continue
        for (const a of l.arrivals) {
          if (t < a.at || t > a.at + a.dur + 0.15) continue
          const x = lb._screen.x, y = lb._screen.top - 1 * k
          if (a.lost) {
            ctx.strokeStyle = hc ? '#ff3030' : 'rgba(180,170,160,.85)'
            ctx.lineWidth = 1.5
            ctx.beginPath()
            ctx.moveTo(x - 2 * k, y - 2 * k)
            ctx.lineTo(x + 2 * k, y + 2 * k)
            ctx.moveTo(x + 2 * k, y - 2 * k)
            ctx.lineTo(x - 2 * k, y + 2 * k)
            ctx.stroke()
          } else {
            ctx.strokeStyle = hc ? '#ff0' : 'rgba(255,240,180,.95)'
            ctx.lineWidth = 2
            ctx.beginPath()
            ctx.arc(x, y, (a.dur > 0.3 ? 3.2 : 2.2) * k, 0, TAU)
            ctx.stroke()
          }
        }
      }
      hits.push({ kind: 'signal', id: s.id, label: `${s.pattern} from ${from?.name ?? s.from}`, x0: ex - 30 * k, x1: ex + 30 * k, y0: ey - 20 * k, y1: g.lane + 6 * k, weak: true })
    }
  }

  function filament(g, st, t, hc, motion) {
    const to = store.listener && st.bodies.find((b) => b.id === store.listener)
    const hand = st.bodies.find((b) => b.kind === 'hand')
    if (!to?._screen || !hand?._screen || to.id === hand.id) return
    const a = { x: hand._screen.x - 1.2 * k, y: hand._screen.top - 1 * k }
    const b = { x: to._screen.x, y: to._screen.top + 2 * k }
    const mx = (a.x + b.x) / 2, my = Math.max(a.y, b.y) + 14 * k
    ctx.strokeStyle = hc ? '#ffd21a' : 'rgba(255,232,170,.55)'
    ctx.lineWidth = hc ? 2 : 0.9
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.quadraticCurveTo(mx, my, b.x, b.y)
    ctx.stroke()
    if (motion) {
      const f = (t * 0.6) % 1
      const qx = (1 - f) ** 2 * a.x + 2 * (1 - f) * f * mx + f * f * b.x
      const qy = (1 - f) ** 2 * a.y + 2 * (1 - f) * f * my + f * f * b.y
      ctx.beginPath()
      ctx.arc(qx, qy, 1.8, 0, TAU)
      ctx.fillStyle = 'rgba(255,248,220,.95)'
      ctx.fill()
    }
  }

  // While the player talks, a fine thread runs from the Hand's lamp to each thing it points at.
  function threads(g, st, t, hc, motion) {
    if (!store.speaking) return
    const hand = st.bodies.find((b) => b.kind === 'hand')
    if (!hand?._screen) return
    const a = { x: hand._screen.x + (hand.face || 1) * 1.5 * k, y: hand._screen.top - 0.5 * k }
    for (const id of store.pointing) {
      const h = hits.find((x) => x.id === id && x.kind !== 'signal' && x.kind !== 'bench')
      if (!h) continue
      const b = { x: (h.x0 + h.x1) / 2, y: (h.y0 + h.y1) / 2 }
      const mx = (a.x + b.x) / 2, my = Math.min(a.y, b.y) - 18 * k
      ctx.strokeStyle = hc ? '#0ff' : 'rgba(170,232,255,.85)'
      ctx.lineWidth = hc ? 2 : 1
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.quadraticCurveTo(mx, my, b.x, b.y)
      ctx.stroke()
      ctx.setLineDash([3, 3])
      ctx.beginPath()
      ctx.ellipse(b.x, b.y, (h.x1 - h.x0) / 2 + 4, (h.y1 - h.y0) / 2 + 4, 0, 0, TAU)
      ctx.stroke()
      ctx.setLineDash([])
      if (motion) {
        const f = (t * 0.8 + id.length * 0.13) % 1
        ctx.beginPath()
        ctx.arc((1 - f) ** 2 * a.x + 2 * (1 - f) * f * mx + f * f * b.x, (1 - f) ** 2 * a.y + 2 * (1 - f) * f * my + f * f * b.y, 1.6, 0, TAU)
        ctx.fillStyle = 'rgba(230,250,255,.95)'
        ctx.fill()
      }
    }
  }

  const SERIF = '"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif'
  function chip(text, x, y, size, hc, { italic = true, ink = '#3a2a18', paper = 'rgba(247,238,218,.94)', extra = 0 } = {}) {
    ctx.font = `${italic ? 'italic ' : ''}${Math.round(size)}px ${SERIF}`
    const w = ctx.measureText(text).width + 12 + extra, h = size + 7
    const x0 = Math.max(4, Math.min(W - w - 4, x - w / 2))
    return { x0, y0: y - h, w, h, draw() {
      ctx.save()
      if (!hc) { ctx.shadowColor = 'rgba(30,15,5,.35)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1 }
      ctx.fillStyle = hc ? '#000' : paper
      ctx.beginPath()
      ctx.roundRect(this.x0, this.y0, w, h, 3)
      ctx.fill()
      ctx.restore()
      if (hc) { ctx.strokeStyle = '#ffd21a'; ctx.lineWidth = 1; ctx.strokeRect(this.x0 + 0.5, this.y0 + 0.5, w - 1, h - 1) }
      ctx.font = `${italic ? 'italic ' : ''}${Math.round(size)}px ${SERIF}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = hc ? '#fff' : ink
      ctx.fillText(text, this.x0 + 6 + extra, this.y0 + h / 2 + 0.5)
    } }
  }
  function paperLabel(text, x, y, hc) {
    chip(text, x, y, 13, hc).draw()
  }

  // A small paper tag above each machine: its name; three dots while it thinks; a turning gear while it
  // rewrites its own code. Tags that would touch are staggered.
  const placedTags = []
  function nameTag(b, sc, t, hc) {
    const size = Math.max(12, Math.min(15, 3.4 * k))
    const author = b.thinking?.kind === 'author'
    const c = chip(b.name + (b.thinking ? '      ' : ''), sc.x, sc.top - 5 * k, size, hc, { extra: author ? size : 0 })
    for (const p of placedTags) if (c.x0 < p.x0 + p.w + 3 && p.x0 < c.x0 + c.w + 3 && c.y0 < p.y0 + p.h && p.y0 < c.y0 + c.h) c.y0 = p.y0 - c.h - 3
    placedTags.push(c)
    // a thread from the tag down to the machine
    ctx.strokeStyle = hc ? '#ffd21a' : 'rgba(250,240,220,.45)'
    ctx.lineWidth = 0.8
    ctx.beginPath()
    ctx.moveTo(sc.x, c.y0 + c.h)
    ctx.lineTo(sc.x, sc.top - 1.5 * k)
    ctx.stroke()
    c.draw()
    if (b.thinking) {
      ctx.font = `italic ${Math.round(size)}px ${SERIF}`
      const nameW = ctx.measureText(b.name).width
      const x = c.x0 + 6 + (author ? size : 0) + nameW + 7
      for (let i = 0; i < 3; i++) {
        const a = store.reduced ? 0.8 : 0.3 + 0.7 * Math.max(0, Math.sin(t * 4 - i * 0.9))
        ctx.fillStyle = hc ? `rgba(255,210,26,${a})` : `rgba(120,80,30,${a})`
        ctx.beginPath()
        ctx.arc(x + i * 5, c.y0 + c.h / 2 + 2, 1.5, 0, TAU)
        ctx.fill()
      }
    }
    if (author) gear(c.x0 + 4 + size * 0.45, c.y0 + c.h / 2, size * 0.42, store.reduced ? 0 : t * 2.4, hc, 1)
    tags[b.id] = c
  }

  function gear(x, y, r, a, hc, alpha) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(a)
    ctx.globalAlpha = alpha
    ctx.fillStyle = hc ? '#ffd21a' : '#b8913f'
    ctx.beginPath()
    const teeth = 8
    for (let i = 0; i < teeth * 2; i++) {
      const rr = i % 2 ? r * 0.72 : r
      const a0 = (i / (teeth * 2)) * TAU
      ctx.lineTo(Math.cos(a0) * rr, Math.sin(a0) * rr)
    }
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = hc ? '#000' : 'rgba(60,40,12,.8)'
    ctx.lineWidth = 0.8
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(0, 0, r * 0.3, 0, TAU)
    ctx.fillStyle = hc ? '#000' : '#5e4416'
    ctx.fill()
    ctx.restore()
  }

  // Payoff beats drawn in the world: a glow when a machine learns, a gear that spins up when it rewrites its
  // code, a splash and a perk of the seedling when a drop arrives.
  function effects(g, st, t, hc, motion) {
    const now = performance.now()
    store.fx = (store.fx ?? []).filter((f) => now - f.t0 < f.dur)
    for (const f of store.fx) {
      const p = (now - f.t0) / f.dur
      const fade = p < 0.15 ? p / 0.15 : 1 - Math.max(0, (p - 0.6) / 0.4)
      if (f.kind === 'glow' || f.kind === 'gear') {
        const b = st.bodies.find((x) => x.id === f.id)
        const sc = b?._screen
        if (!sc) continue
        const cx = sc.x, cy = (sc.top + sc.ground) / 2
        const R = 26 * k * (motion ? 0.9 + 0.1 * Math.sin(p * 9) : 1)
        const gr = ctx.createRadialGradient(cx, cy, 2, cx, cy, R)
        gr.addColorStop(0, hc ? `rgba(255,230,0,${0.5 * fade})` : `rgba(255,226,150,${0.55 * fade})`)
        gr.addColorStop(1, 'rgba(255,226,150,0)')
        ctx.fillStyle = gr
        ctx.beginPath()
        ctx.arc(cx, cy, R, 0, TAU)
        ctx.fill()
        if (f.kind === 'gear') {
          // two brass gears spin up out of the machine's back, where its winding key is
          const face = b.face || 1
          const gx = cx - face * 13 * k, y = cy - 4 * k - (motion ? p * 4 * k : 0)
          gear(gx, y, 5.5 * k * (0.6 + 0.4 * Math.min(1, p * 3)), motion ? p * 9 : 0, hc, fade)
          gear(gx - face * 7.5 * k, y + 4 * k, 3.4 * k * (0.6 + 0.4 * Math.min(1, p * 3)), motion ? -p * 15 + 0.3 : 0, hc, fade)
          const cx2 = gx
          if (motion) for (let i = 0; i < 8; i++) {
            const a = (i / 8) * TAU + p
            const d = 9 * k + p * 10 * k
            ctx.fillStyle = `rgba(255,240,190,${fade * 0.9})`
            ctx.beginPath()
            ctx.arc(cx2 + Math.cos(a) * d, y + Math.sin(a) * d * 0.6, 1.4, 0, TAU)
            ctx.fill()
          }
        }
      } else if (f.kind === 'splash') {
        const x = sx(st.bed.x), y = g.back - 21.5 * k * POT
        if (motion) for (let i = 0; i < 6; i++) {
          const a = Math.PI * (1.15 + (i / 5) * 0.7)
          const d = p * 7 * k
          ctx.fillStyle = hc ? '#33d6ff' : `rgba(170,225,240,${1 - p})`
          ctx.beginPath()
          ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d + p * p * 8 * k, 1.1 * k * (1 - p * 0.5), 0, TAU)
          ctx.fill()
        }
        ctx.strokeStyle = hc ? '#33d6ff' : `rgba(200,240,255,${0.8 * (1 - p)})`
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.ellipse(x, y + 0.5 * k, (3 + p * 10) * k, (0.8 + p * 2) * k, 0, 0, TAU)
        ctx.stroke()
      }
    }
  }

  function dust(dt, g) {
    for (const m of motes) {
      m.x += m.vx * dt * 6
      m.y += m.vy * dt * 6 + Math.sin(m.p + last / 1700) * 0.0003
      if (m.x < 0) m.x += 1
      if (m.x > 1) m.x -= 1
      if (m.y < 0) m.y += 0.8
      if (m.y > 0.8) m.y -= 0.8
      const x = m.x * W, y = m.y * g.bankTop
      // brighter inside the window shaft
      const inShaft = x > W * 0.35 + (y / g.bankTop) * -W * 0.05 && x > W * (0.78 - 0.48 * (y / g.bankTop)) - 60
      const a = (inShaft ? 0.55 : 0.18) * (0.6 + 0.4 * Math.sin(m.p + last / 600))
      ctx.fillStyle = `rgba(255,236,200,${a})`
      ctx.beginPath()
      ctx.arc(x, y, m.s, 0, TAU)
      ctx.fill()
    }
  }

  /** The topmost thing under a point in CSS pixels. */
  function hit(px, py) {
    const inside = hits.filter((h) => px >= h.x0 && px <= h.x1 && py >= h.y0 && py <= h.y1)
    const rank = { body: 0, object: 1, place: 2, signal: 3, bench: 4 }
    inside.sort((a, b) => rank[a.kind] - rank[b.kind])
    return inside[0] ?? null
  }

  /** Screen position above a body for speech bubbles. */
  const anchor = (id) => {
    const b = store.state?.bodies.find((x) => x.id === id)
    const sc = b && screens[id]
    return sc ? { x: sc.x, y: sc.top - 4 * k, top: sc.top, ground: sc.ground, half: (b.width / 2) * k, tag: tags[id] } : null
  }
  /** Where a thing is on screen (CSS pixels), for hints and cards. */
  const where = (id) => {
    const h = hits.find((x) => x.id === id && x.kind !== 'signal')
    return h ? { x: (h.x0 + h.x1) / 2, y: h.y0, x0: h.x0, x1: h.x1, y0: h.y0, y1: h.y1 } : null
  }

  return { frame, resize, hit, anchor, where, toWorld: wx, toScreen: sx, get k() { return k }, get W() { return W }, get H() { return H } }
}
