// Hand-drawn silhouettes of the citizens, the First Hand and the loose objects. Every function draws in
// millimetres in a local frame: origin on the ground under the body's centre, +x toward where it faces, -y up.
// The caller translates there and scales by (px per mm × face, px per mm). `lit` is +1 when the window light
// (from the right of the bench) falls on the local +x side, -1 otherwise.

const TAU = Math.PI * 2

function brass(ctx, x0, y0, x1, y1, lit, hc) {
  if (hc) return '#ffd21a'
  const g = ctx.createLinearGradient(lit > 0 ? x0 : x1, y1, lit > 0 ? x1 : x0, y0)
  g.addColorStop(0, '#5e4416')
  g.addColorStop(0.45, '#a77d31')
  g.addColorStop(0.8, '#e2bf6a')
  g.addColorStop(1, '#fff0b8')
  return g
}
function porcelain(ctx, x0, y0, x1, y1, lit, hc) {
  if (hc) return '#ffffff'
  const g = ctx.createLinearGradient(lit > 0 ? x0 : x1, y0, lit > 0 ? x1 : x0, y1)
  g.addColorStop(0, '#a89f90')
  g.addColorStop(0.5, '#e9e2d3')
  g.addColorStop(1, '#fffaf0')
  return g
}
function steel(ctx, x0, y0, x1, y1, lit, hc) {
  if (hc) return '#4aa8ff'
  const g = ctx.createLinearGradient(lit > 0 ? x0 : x1, y1, lit > 0 ? x1 : x0, y0)
  g.addColorStop(0, '#1b222c')
  g.addColorStop(0.55, '#46566b')
  g.addColorStop(1, '#a9bccf')
  return g
}
const outline = (ctx, hc, w = 0.25) => {
  ctx.lineWidth = hc ? 0.5 : w
  ctx.strokeStyle = hc ? '#000' : 'rgba(30,18,8,.75)'
  ctx.stroke()
}
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** A spoked wheel; `turn` is the rolled angle. */
export function wheel(ctx, x, y, r, turn, o, style = 'brass') {
  ctx.save()
  ctx.translate(x, y)
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, TAU)
  ctx.fillStyle = o.hc ? '#000' : style === 'porcelain' ? '#d9d1c2' : style === 'dark' ? '#3b2a14' : '#6b4f1e'
  ctx.fill()
  outline(ctx, o.hc, 0.3)
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.78, 0, TAU)
  ctx.fillStyle = o.hc ? '#000' : style === 'porcelain' ? '#2a3f66' : '#2a1d0c'
  ctx.fill()
  ctx.rotate(turn)
  ctx.strokeStyle = o.hc ? '#fff' : style === 'porcelain' ? '#efe8da' : '#d4ae5c'
  ctx.lineWidth = o.hc ? 0.45 : 0.32
  const spokes = style === 'porcelain' ? 3 : 5
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * TAU
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(Math.cos(a) * r * 0.78, Math.sin(a) * r * 0.78)
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.22, 0, TAU)
  ctx.fillStyle = o.hc ? '#fff' : '#f0d58f'
  ctx.fill()
  ctx.restore()
}

/** A glass cup with a visible water level, and a bead trembling at the rim when it is full and moving. */
export function cup(ctx, x, y, w, h, drops, capacity, o) {
  const top = y - h
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(x - w / 2, top)
  ctx.lineTo(x - w / 2 + 0.7, y)
  ctx.lineTo(x + w / 2 - 0.7, y)
  ctx.lineTo(x + w / 2, top)
  ctx.closePath()
  ctx.fillStyle = o.hc ? '#000' : 'rgba(255,236,190,.16)'
  ctx.fill()
  if (drops > 0 && capacity) {
    const f = Math.min(1, drops / capacity)
    const wy = y - 0.4 - (h - 0.9) * f
    ctx.save()
    ctx.clip()
    ctx.fillStyle = o.hc ? '#33d6ff' : 'rgba(110,190,210,.85)'
    ctx.fillRect(x - w, wy, w * 2, y - wy)
    if (!o.hc) {
      ctx.fillStyle = 'rgba(235,250,255,.85)'
      ctx.fillRect(x - w, wy, w * 2, 0.35)
    }
    ctx.restore()
  }
  ctx.lineWidth = o.hc ? 0.5 : 0.3
  ctx.strokeStyle = o.hc ? '#fff' : 'rgba(255,245,215,.9)'
  ctx.stroke()
  if (!o.hc) {
    ctx.beginPath()
    ctx.moveTo(x + w / 2 - 1.1 * o.lit, top + 0.8)
    ctx.lineTo(x + w / 2 - 1.3 * o.lit, y - 0.8)
    ctx.strokeStyle = 'rgba(255,255,255,.55)'
    ctx.lineWidth = 0.35
    ctx.stroke()
  }
  // Tick marks for six drops on the glass.
  ctx.strokeStyle = o.hc ? '#fff' : 'rgba(255,240,200,.55)'
  ctx.lineWidth = 0.15
  for (let i = 1; i < (capacity || 6); i++) {
    const ty = y - 0.4 - ((h - 0.9) * i) / (capacity || 6)
    ctx.beginPath()
    ctx.moveTo(x - w / 2 + 0.5, ty)
    ctx.lineTo(x - w / 2 + 1.3, ty)
    ctx.stroke()
  }
  if (capacity && drops >= capacity && Math.abs(o.v) > 1) {
    const wob = o.motion ? Math.sin(o.time * 18) * 0.25 : 0
    ctx.beginPath()
    ctx.ellipse(x + w / 2 - 0.6, top - 0.3 + wob, 0.75, 0.6, 0, 0, TAU)
    ctx.fillStyle = o.hc ? '#33d6ff' : 'rgba(160,215,230,.95)'
    ctx.fill()
  }
  ctx.restore()
}

/** The winding key on a machine's back. It turns while the machine's mind is thinking. */
export function key(ctx, x, y, o) {
  const a = o.thinking ? o.keyTurn : 0.35
  const s = Math.cos(a)
  ctx.save()
  ctx.translate(x, y)
  if (o.keyScale) ctx.scale(o.keyScale, o.keyScale) // a thinking machine's key is drawn larger, so its turning reads
  ctx.fillStyle = o.hc ? '#ffd21a' : '#c69c48'
  ctx.fillRect(-2.2, -0.35, 2.2, 0.7)
  const bow = (dir) => {
    ctx.beginPath()
    ctx.ellipse(-2.6, dir * 1.35 * Math.abs(s), 0.9, 1.45 * Math.abs(s) + 0.12, 0, 0, TAU)
    ctx.fillStyle = o.hc ? '#ffd21a' : s * dir > 0 ? '#f1d184' : '#9a7430'
    ctx.fill()
    outline(ctx, o.hc, 0.18)
  }
  bow(1)
  bow(-1)
  ctx.beginPath()
  ctx.arc(-2.6, 0, 0.5, 0, TAU)
  ctx.fillStyle = o.hc ? '#000' : '#5e4416'
  ctx.fill()
  ctx.restore()
}

function lamp(ctx, x, y, r, o) {
  if (!o.hc) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 4)
    g.addColorStop(0, 'rgba(255,214,130,.55)')
    g.addColorStop(1, 'rgba(255,214,130,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r * 4, 0, TAU)
    ctx.fill()
  }
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
  ctx.fillStyle = o.hc ? '#fff' : '#ffd98a'
  ctx.fill()
  ctx.lineWidth = 0.35
  ctx.strokeStyle = o.hc ? '#000' : '#6b4f1e'
  ctx.stroke()
  if (!o.hc) {
    ctx.beginPath()
    ctx.arc(x + r * 0.35, y - r * 0.35, r * 0.3, 0, TAU)
    ctx.fillStyle = '#fffbe8'
    ctx.fill()
  }
}

/** Marks tied onto a body: red silk is a band with tails that stream behind; a brass ring hangs on the side. */
function marks(ctx, list, anchor, o) {
  let i = 0
  for (const m of list) {
    if (m === 'red silk') {
      const [x, y, h] = anchor.silk
      ctx.fillStyle = o.hc ? '#ff3030' : '#b3261e'
      ctx.fillRect(x - 0.9, y - h / 2, 1.8, h)
      if (!o.hc) {
        ctx.fillStyle = 'rgba(255,150,130,.5)'
        ctx.fillRect(x - 0.9 + (o.lit > 0 ? 1.2 : 0), y - h / 2, 0.5, h)
      }
      const stream = Math.min(1, Math.abs(o.v) / 24)
      const flap = o.motion ? Math.sin(o.time * 9 + i) * (0.6 + stream) : 0
      ctx.beginPath()
      ctx.moveTo(x - 0.5, y - h / 2 + 0.6)
      ctx.quadraticCurveTo(x - 3, y - h / 2 - 1 + flap, x - 4.5 - stream * 2, y - h / 2 + 1.5 + flap * 1.4)
      ctx.lineTo(x - 4 - stream * 2, y - h / 2 + 2.6 + flap * 1.2)
      ctx.quadraticCurveTo(x - 2.5, y - h / 2 + 0.6 + flap * 0.5, x - 0.5, y - h / 2 + 1.6)
      ctx.closePath()
      ctx.fillStyle = o.hc ? '#ff3030' : '#c8352a'
      ctx.fill()
      outline(ctx, o.hc, 0.15)
    } else if (m === 'brass ring') {
      const [x, y] = anchor.ring
      ctx.beginPath()
      ctx.moveTo(x, y - 2.6)
      ctx.lineTo(x, y - 1.6)
      ctx.strokeStyle = o.hc ? '#fff' : '#3b2a14'
      ctx.lineWidth = 0.2
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(x, y, 1.6, 0, TAU)
      ctx.strokeStyle = o.hc ? '#ffd21a' : '#e2bf6a'
      ctx.lineWidth = 0.6
      ctx.stroke()
    } else {
      const [x, y] = anchor.ring
      ctx.fillStyle = o.hc ? '#fff' : '#efe3cc'
      ctx.font = '2px serif'
      ctx.fillText('✦', x - 1, y + 3 + i * 2)
    }
    i++
  }
}

// ---------------------------------------------------------------------------------------------------------
/** Pip: brass, three wheels, a tilting tray that keeps the cup level. */
function pip(ctx, b, o) {
  const lit = o.lit
  // the far wheel, darker, behind
  wheel(ctx, 0, -2.6, 2.6, o.turn(2.6), o, 'dark')
  // chassis: a small brass boiler on its side
  ctx.beginPath()
  ctx.moveTo(-8.5, -4.5)
  ctx.lineTo(6.5, -4.5)
  ctx.quadraticCurveTo(9.2, -4.6, 9.2, -8.2)
  ctx.quadraticCurveTo(9, -12, 5.5, -12.2)
  ctx.lineTo(-7, -12.2)
  ctx.quadraticCurveTo(-8.8, -12, -8.8, -10)
  ctx.closePath()
  ctx.fillStyle = brass(ctx, -9, -12, 9, -4.5, lit, o.hc)
  ctx.fill()
  outline(ctx, o.hc)
  if (!o.hc) {
    // rubbed handling points and rivets
    ctx.fillStyle = 'rgba(255,240,190,.35)'
    ctx.fillRect(-6, -11.6, 9, 0.6)
    ctx.fillStyle = '#5e4416'
    for (let x = -7; x <= 6; x += 2.6) {
      ctx.beginPath()
      ctx.arc(x, -5.4, 0.3, 0, TAU)
      ctx.fill()
    }
    ctx.strokeStyle = 'rgba(70,45,10,.6)'
    ctx.lineWidth = 0.2
    ctx.beginPath()
    ctx.moveTo(-3, -12)
    ctx.lineTo(-3, -4.6)
    ctx.stroke()
  }
  // tray on its pivot, tilting against acceleration
  ctx.fillStyle = o.hc ? '#fff' : '#3b2a14'
  ctx.fillRect(-1.6, -14.2, 0.8, 2.2)
  ctx.save()
  ctx.translate(-1.2, -14.2)
  ctx.rotate(o.tilt)
  ctx.fillStyle = brass(ctx, -5.5, -0.8, 5, 0, lit, o.hc)
  rrect(ctx, -5.6, -0.8, 10.6, 0.9, 0.4)
  ctx.fill()
  outline(ctx, o.hc, 0.2)
  cup(ctx, -0.6, -0.8, 6.4, 6.6, b.drops, b.capacity, o)
  ctx.restore()
  wheel(ctx, -5.8, -3.1, 3.1, o.turn(3.1), o)
  wheel(ctx, 5.8, -3.1, 3.1, o.turn(3.1), o)
  lamp(ctx, 8.6, -8.8, 1.3, o)
  key(ctx, -8.6, -8.6, o)
  marks(ctx, b.marks, { silk: [1.2, -8.3, 7.6], ring: [-5.5, -6.5] }, o)
}

/** Nacre: porcelain with crazed glaze, a monocle, long calipers that hold the cup out in front. */
function nacre(ctx, b, o) {
  const lit = o.lit
  wheel(ctx, -5, -3.5, 3.5, o.turn(3.5), o, 'porcelain')
  // body: an upright porcelain egg
  ctx.beginPath()
  ctx.ellipse(-2, -11.8, 5.6, 7.6, 0, 0, TAU)
  ctx.fillStyle = porcelain(ctx, -7.6, -19.4, 3.6, -4.2, lit, o.hc)
  ctx.fill()
  outline(ctx, o.hc)
  if (!o.hc) {
    ctx.save()
    ctx.clip()
    ctx.strokeStyle = 'rgba(70,60,50,.4)'
    ctx.lineWidth = 0.1
    for (const c of o.crazing) {
      ctx.beginPath()
      ctx.moveTo(c[0], c[1])
      for (let i = 2; i < c.length; i += 2) ctx.lineTo(c[i], c[i + 1])
      ctx.stroke()
    }
    ctx.restore()
    // blue enamel band
    ctx.fillStyle = 'rgba(42,63,102,.85)'
    ctx.fillRect(-7.6, -6.4, 11.2, 0.6)
  }
  // calipers: two graduated arms from a pivot, jaws closed on the cup
  ctx.lineCap = 'round'
  ctx.strokeStyle = o.hc ? '#ffd21a' : '#c9a24e'
  ctx.lineWidth = 0.8
  ctx.beginPath()
  ctx.moveTo(3, -11.5)
  ctx.quadraticCurveTo(8, -15.5, 12.4, -13)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(3, -11.5)
  ctx.quadraticCurveTo(7, -7.5, 12.4, -6)
  ctx.stroke()
  ctx.strokeStyle = o.hc ? '#000' : '#4a3612'
  ctx.lineWidth = 0.12
  for (let i = 0; i < 6; i++) {
    const t = 0.25 + i * 0.1
    const x = 3 + (12.4 - 3) * t, y = -11.5 - 1.5 * t - 2.4 * Math.sin(t * Math.PI)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x, y + 0.7)
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.arc(3, -11.5, 0.9, 0, TAU)
  ctx.fillStyle = o.hc ? '#ffd21a' : '#e2bf6a'
  ctx.fill()
  outline(ctx, o.hc, 0.2)
  ctx.lineCap = 'butt'
  cup(ctx, 10.1, -6.2, 5.4, 6.4, b.drops, b.capacity, o)
  // monocle
  ctx.beginPath()
  ctx.arc(0.6, -15.8, 1.6, 0, TAU)
  ctx.fillStyle = o.hc ? '#fff' : 'rgba(255,230,170,.75)'
  ctx.fill()
  ctx.lineWidth = 0.45
  ctx.strokeStyle = o.hc ? '#000' : '#b08a3e'
  ctx.stroke()
  wheel(ctx, 4.2, -3.5, 3.5, o.turn(3.5), o, 'porcelain')
  key(ctx, -7.4, -12, o)
  marks(ctx, b.marks, { silk: [-2.4, -11, 10], ring: [-4.8, -8] }, o)
}

/** Tack: blued steel, magnetic horseshoe feet that clamp and step, a tuning fork for an ear, a blunt stylus. */
function tack(ctx, b, o) {
  const lit = o.lit
  const phase = o.motion ? b.x * 0.55 : 0
  const legs = [[-4.8, 0], [4.4, Math.PI], [-2, Math.PI], [1.6, 0]]
  legs.forEach(([x, p], i) => {
    const far = i >= 2
    const lift = Math.abs(b.v) > 0.5 ? Math.max(0, Math.sin(phase + p)) * 1.4 : 0
    ctx.strokeStyle = o.hc ? '#fff' : far ? '#1b222c' : '#38455a'
    ctx.lineWidth = 0.9
    ctx.beginPath()
    ctx.moveTo(x, -6.5)
    ctx.lineTo(x + 0.4, -2.2 - lift)
    ctx.stroke()
    // horseshoe magnet foot: red with silver poles
    ctx.fillStyle = o.hc ? '#ff3030' : far ? '#6e1712' : '#c0281e'
    rrect(ctx, x - 1.4, -2.4 - lift, 3.6, 1.6, 0.7)
    ctx.fill()
    ctx.fillStyle = o.hc ? '#fff' : '#d5dde6'
    ctx.fillRect(x - 1.3, -0.95 - lift, 1.1, 0.9)
    ctx.fillRect(x + 0.9, -0.95 - lift, 1.1, 0.9)
  })
  // pannier cup on its back
  cup(ctx, -4.6, -12.6, 5.6, 6.2, b.drops, b.capacity, o)
  // body: a squat steel dome
  ctx.beginPath()
  ctx.moveTo(-8.2, -6)
  ctx.lineTo(8, -6)
  ctx.quadraticCurveTo(8.8, -12.5, 2, -13.4)
  ctx.lineTo(-5, -13.2)
  ctx.quadraticCurveTo(-8.8, -12.4, -8.2, -6)
  ctx.closePath()
  ctx.fillStyle = steel(ctx, -8.5, -13.4, 8.8, -6, lit, o.hc)
  ctx.fill()
  outline(ctx, o.hc)
  if (!o.hc) {
    ctx.strokeStyle = 'rgba(190,210,230,.35)'
    ctx.lineWidth = 0.2
    ctx.beginPath()
    ctx.moveTo(-6.5, -8)
    ctx.lineTo(6.5, -8)
    ctx.stroke()
  }
  // tuning-fork ear
  ctx.strokeStyle = o.hc ? '#fff' : '#cfd8e2'
  ctx.lineWidth = 0.55
  ctx.beginPath()
  ctx.moveTo(2.8, -13.3)
  ctx.lineTo(2.8, -16)
  ctx.moveTo(1.8, -21.5)
  ctx.lineTo(1.8, -16.6)
  ctx.quadraticCurveTo(1.8, -16, 2.8, -16)
  ctx.quadraticCurveTo(3.8, -16, 3.8, -16.6)
  ctx.lineTo(3.8, -21.5)
  ctx.stroke()
  // blunt stylus
  ctx.strokeStyle = o.hc ? '#fff' : '#2a2a2a'
  ctx.lineWidth = 0.9
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(7.6, -9)
  ctx.lineTo(10.6, -5.4)
  ctx.stroke()
  ctx.lineCap = 'butt'
  lamp(ctx, 6.6, -10.8, 1, o)
  key(ctx, -8.2, -9.6, o)
  marks(ctx, b.marks, { silk: [0.8, -9.6, 7], ring: [5, -7.5] }, o)
}

/** Any other carrier the world brings: a plain brass box on two wheels. */
function stranger(ctx, b, o) {
  rrect(ctx, -8, -12, 16, 7.5, 1.5)
  ctx.fillStyle = brass(ctx, -8, -12, 8, -4.5, o.lit, o.hc)
  ctx.fill()
  outline(ctx, o.hc)
  cup(ctx, 0, -12, 6, 6, b.drops, b.capacity, o)
  wheel(ctx, -5, -3, 3, o.turn(3), o)
  wheel(ctx, 5, -3, 3, o.turn(3), o)
  lamp(ctx, 7.6, -9, 1, o)
  key(ctx, -8, -9, o)
  marks(ctx, b.marks, { silk: [0, -8.3, 7.4], ring: [-4.5, -6.5] }, o)
}

/** The First Hand: rides the brass rail beside the road; porcelain fingertips and a swivelling lamp. */
function hand(ctx, b, o, holdingName) {
  const lit = o.lit
  wheel(ctx, -3.2, -1.8, 1.8, o.turn(1.8), o, 'dark')
  wheel(ctx, 3.2, -1.8, 1.8, o.turn(1.8), o, 'dark')
  rrect(ctx, -5, -8.6, 10, 5.4, 1.6)
  ctx.fillStyle = o.hc ? '#ffd21a' : (() => {
    const g = ctx.createLinearGradient(lit > 0 ? -5 : 5, -8.6, lit > 0 ? 5 : -5, -3.2)
    g.addColorStop(0, '#3c2c1a')
    g.addColorStop(0.6, '#7c5a2a')
    g.addColorStop(1, '#d6b06a')
    return g
  })()
  ctx.fill()
  outline(ctx, o.hc)
  // porcelain fingertips
  for (const [y, a] of [[-7.4, -0.15], [-4.9, 0.15]]) {
    ctx.save()
    ctx.translate(5.2, y)
    ctx.rotate(a)
    rrect(ctx, 0, -0.8, 3.6, 1.6, 0.8)
    ctx.fillStyle = o.hc ? '#fff' : 'rgba(250,240,225,.92)'
    ctx.fill()
    outline(ctx, o.hc, 0.15)
    ctx.restore()
  }
  // lamp on a stalk, swivelled toward the face direction
  ctx.fillStyle = o.hc ? '#fff' : '#3b2a14'
  ctx.fillRect(-1.6, -12.4, 0.7, 3.9)
  ctx.save()
  ctx.translate(-1.2, -12.6)
  ctx.beginPath()
  ctx.moveTo(-1.6, -1.2)
  ctx.lineTo(1.4, -1.6)
  ctx.lineTo(2.2, 1.4)
  ctx.lineTo(-1.6, 1)
  ctx.closePath()
  ctx.fillStyle = brass(ctx, -1.6, -1.6, 2.2, 1.4, lit, o.hc)
  ctx.fill()
  outline(ctx, o.hc, 0.2)
  lamp(ctx, 2, -0.1, 0.9, o)
  ctx.restore()
  if (holdingName) {
    ctx.save()
    ctx.translate(8.4, -4.2)
    ctx.scale(0.7, 0.7)
    object(ctx, holdingName, o)
    ctx.restore()
  }
}

const DRAW = { pip, nacre, tack }
/** Draw a body in its local frame. `o`: { lit, hc, motion, time, v, turn(r), tilt, thinking, keyTurn, crazing }. */
export function body(ctx, b, o, holdingName) {
  if (b.kind === 'hand') return hand(ctx, b, o, holdingName)
  ;(DRAW[b.id] ?? stranger)(ctx, b, o)
}

/** Height (mm) of each silhouette, for labels and bubbles. */
export const height = (b) => (b.kind === 'hand' ? 14 : b.id === 'tack' ? 22 : b.id === 'nacre' ? 20 : 21)

/** A loose object lying on the ground (origin at its foot). */
export function object(ctx, name, o) {
  const hc = o.hc
  if (name === 'red silk') {
    ctx.beginPath()
    ctx.moveTo(-4.5, 0)
    ctx.bezierCurveTo(-3, -2.4, -1, -0.2, 0.5, -1.6)
    ctx.bezierCurveTo(2, -3, 3.5, -0.8, 4.5, -1.2)
    ctx.lineTo(4.2, 0)
    ctx.closePath()
    ctx.fillStyle = hc ? '#ff3030' : '#b3261e'
    ctx.fill()
    if (!hc) {
      ctx.strokeStyle = 'rgba(255,170,150,.7)'
      ctx.lineWidth = 0.25
      ctx.beginPath()
      ctx.moveTo(-3.6, -0.6)
      ctx.bezierCurveTo(-2.4, -1.8, -0.8, -0.5, 0.4, -1.2)
      ctx.stroke()
    }
  } else if (name === 'brass ring') {
    ctx.beginPath()
    ctx.ellipse(0, -2.4, 2.2, 2.4, 0, 0, TAU)
    ctx.lineWidth = 0.8
    ctx.strokeStyle = hc ? '#ffd21a' : '#d8b25a'
    ctx.stroke()
    if (!hc) {
      ctx.beginPath()
      ctx.arc(0, -2.4, 2.3, -1.2, -0.2)
      ctx.strokeStyle = '#fff2c0'
      ctx.lineWidth = 0.3
      ctx.stroke()
    }
  } else if (name === 'three wood scraps') {
    const planks = [[-4.6, -1.2, 8.4], [-3.4, -2.4, 7.8], [-4.2, -3.6, 8.8]]
    for (const [x, y, w] of planks) {
      ctx.fillStyle = hc ? '#c8a060' : '#c79a5b'
      ctx.fillRect(x, y, w, 1.15)
      ctx.strokeStyle = hc ? '#000' : 'rgba(80,50,20,.7)'
      ctx.lineWidth = 0.15
      ctx.strokeRect(x, y, w, 1.15)
    }
  } else if (name === 'spool of thread') {
    ctx.fillStyle = hc ? '#c8a060' : '#9c6b35'
    ctx.fillRect(-2.6, -5.4, 5.2, 0.8)
    ctx.fillRect(-2.6, -0.8, 5.2, 0.8)
    ctx.fillStyle = hc ? '#fff' : '#efe5cf'
    ctx.fillRect(-2, -4.6, 4, 3.8)
    if (!hc) {
      ctx.strokeStyle = 'rgba(150,130,100,.6)'
      ctx.lineWidth = 0.12
      for (let y = -4.3; y < -1; y += 0.5) {
        ctx.beginPath()
        ctx.moveTo(-2, y)
        ctx.lineTo(2, y + 0.2)
        ctx.stroke()
      }
    }
  } else {
    ctx.beginPath()
    ctx.arc(0, -1.5, 1.5, 0, TAU)
    ctx.fillStyle = hc ? '#fff' : '#b9a88a'
    ctx.fill()
  }
}

/** Random crazing polylines for a porcelain glaze, fixed per page. */
export function makeCrazing(seed = 7) {
  let s = seed
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  const lines = []
  for (let i = 0; i < 16; i++) {
    let x = -7.5 + r() * 11, y = -19 + r() * 15
    const pts = [x, y]
    for (let j = 0; j < 4; j++) {
      x += (r() - 0.5) * 3
      y += (r() - 0.5) * 3
      pts.push(x, y)
    }
    lines.push(pts)
  }
  return lines
}
