// High-DPI Living Hex Continent Canvas Renderer for Verdant Crown.
// Zero external dependencies: dynamic 4-season palettes (Spring/Summer/Autumn/Winter),
// ambient seasonal weather particles (petals, sunbeams, autumn leaves, winter snowstorms),
// frosted mountain peaks & frozen Winter passes, drifting translucent cloud shadows,
// ornate golden World Wonder silhouettes on cities, animated siege trebuchet fire-arcs,
// glowing Ancient Ruins, gliding Trade Caravans, diplomatic treaty ribbons, and Crown Lens.

const COLS = 14
const ROWS = 10
const SQRT3 = Math.sqrt(3)

// Odd-r neighbor deltas ordered by hex edge index 0..5 (E, SE, SW, W, NW, NE)
const EDGE_DELTAS_EVEN = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
]
const EDGE_DELTAS_ODD = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
]

const HERALDRY = {
  aurelia: { crest: '♛', primary: '#24b47e', secondary: '#115e43', rim: '#f7d98b', ink: '#fefce8' },
  ironhold: { crest: '⚒', primary: '#dc4c4c', secondary: '#7f1d1d', rim: '#e2e8f0', ink: '#fff1f2' },
  azure: { crest: '⚓', primary: '#3b82f6', secondary: '#1d4ed8', rim: '#fde047', ink: '#eff6ff' },
  sylvan: { crest: '❦', primary: '#a855f7', secondary: '#581c87', rim: '#e9d5ff', ink: '#faf5ff' },
  neutral: { crest: '⚑', primary: '#968b72', secondary: '#4b4538', rim: '#f5ebd2', ink: '#fefce8' },
}

function edgeNeighbor(q, r, edgeIdx) {
  const deltas = (r & 1) === 1 ? EDGE_DELTAS_ODD : EDGE_DELTAS_EVEN
  const [dq, dr] = deltas[edgeIdx]
  return { q: q + dq, r: r + dr }
}

function hexVertex(cx, cy, radius, idx) {
  const ang = (Math.PI / 180) * (60 * (idx % 6) - 30)
  return { x: cx + radius * Math.cos(ang), y: cy + radius * Math.sin(ang) }
}

function offsetToCube(q, r) {
  const x = q - ((r - (r & 1)) >> 1)
  const z = r
  const y = -x - z
  return { x, y, z }
}

export function hexDistClient(q1, r1, q2, r2) {
  const a = offsetToCube(q1, r1)
  const b = offsetToCube(q2, r2)
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z))
}

const SEASON_PALETTES = {
  Spring: {
    water: ['#165470', '#0c3047'],
    plains: ['#529659', '#316a3e'],
    forest: ['#296441', '#163d28'],
    hills: ['#7d8254', '#4e5235'],
    mountain: ['#6a7684', '#39434d'],
    ruins: ['#387061', '#1e433c'],
    treeDark: '#123220',
    treeLight: '#307b4e',
    snowCap: '#e2e8f0',
  },
  Summer: {
    water: ['#1a5c7a', '#0e364d'],
    plains: ['#6b9c4d', '#406a34'],
    forest: ['#2e6a3c', '#184224'],
    hills: ['#8e8554', '#5c5534'],
    mountain: ['#747b84', '#424952'],
    ruins: ['#3f745d', '#22473b'],
    treeDark: '#16391f',
    treeLight: '#3c8549',
    snowCap: '#dbe4ee',
  },
  Autumn: {
    water: ['#174a63', '#0c2a3c'],
    plains: ['#8e894c', '#5e5832'],
    forest: ['#784b29', '#452816'],
    hills: ['#94784d', '#5d492e'],
    mountain: ['#757178', '#444148'],
    ruins: ['#58644f', '#323c31'],
    treeDark: '#4d2712',
    treeLight: '#c96a24',
    snowCap: '#e7e5e4',
  },
  Winter: {
    water: ['#143e59', '#0a2235'],
    plains: ['#587a7f', '#39545a'],
    forest: ['#2d4f54', '#1a3238'],
    hills: ['#758896', '#4a5c69'],
    mountain: ['#8292a3', '#495866'],
    ruins: ['#40656b', '#254047'],
    treeDark: '#1a353b',
    treeLight: '#688c94',
    snowCap: '#f8fafc',
  },
}

export class HexMapRenderer {
  constructor(canvas, { onHover, onClick } = {}) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.onHover = onHover || (() => {})
    this.onClick = onClick || (() => {})

    this.state = null
    this.tileGrid = new Map()
    this.crownLens = false
    this.selectedHex = null
    this.hoverHex = null
    this.reachableSet = new Set()

    this.hexSize = 36
    this.originX = 60
    this.originY = 60
    this.dpr = 1
    this.animEpoch = performance.now()
    this.prevArmyCoords = new Map()
    this.armyTracks = new Map()
    this.particles = []
    this.floatingTexts = []
    this.shockwaves = []
    this.shake = { time: 0, duration: 0.36, intensity: 0 }
    this.weather = this._initWeather(58)
    this.clouds = this._initClouds(6)

    this._bindEvents()
    this._loop = this._loop.bind(this)
    requestAnimationFrame(this._loop)
  }

  _initWeather(count) {
    const arr = []
    for (let i = 0; i < count; i++) {
      arr.push({
        x: Math.random(),
        y: Math.random(),
        vx: 0.014 + Math.random() * 0.024,
        vy: 0.018 + Math.random() * 0.03,
        phase: Math.random() * Math.PI * 2,
        size: 1.8 + Math.random() * 3.1,
        spin: (Math.random() - 0.5) * 3.2,
        tint: Math.random(),
      })
    }
    return arr
  }

  _initClouds(count) {
    const arr = []
    for (let i = 0; i < count; i++) {
      arr.push({
        x: Math.random() * 1.4 - 0.2,
        y: 0.08 + (i / count) * 0.82 + (Math.random() - 0.5) * 0.08,
        rx: 72 + Math.random() * 78,
        ry: 28 + Math.random() * 24,
        speed: 0.0055 + Math.random() * 0.006,
        alpha: 0.08 + Math.random() * 0.07,
      })
    }
    return arr
  }

  setState(state, { triggerAnimations = false } = {}) {
    const now = performance.now()
    const prevState = this.state
    this.state = state

    // Rebuild fast coordinate lookup for coastal foam & illuminated realm borders
    this.tileGrid.clear()
    for (const h of state?.hexes || []) {
      this.tileGrid.set(`${h.q},${h.r}`, h)
    }

    // Track smooth eased march interpolation for every army that changed coordinates
    const marchByArmy = new Map()
    for (const a of state?.animations || []) {
      if (a.kind === 'march' && a.armyId) marchByArmy.set(a.armyId, a)
    }

    const nextCoords = new Map()
    for (const army of state?.armies || []) {
      nextCoords.set(army.id, { q: army.q, r: army.r })
      const marchAnim = triggerAnimations ? marchByArmy.get(army.id) : null
      const prev = this.prevArmyCoords.get(army.id)
      if (marchAnim && (marchAnim.fromQ !== army.q || marchAnim.fromR !== army.r)) {
        this.armyTracks.set(army.id, {
          fromQ: marchAnim.fromQ,
          fromR: marchAnim.fromR,
          toQ: army.q,
          toR: army.r,
          start: now,
          dur: 720,
        })
      } else if (prevState && prev && (prev.q !== army.q || prev.r !== army.r)) {
        this.armyTracks.set(army.id, {
          fromQ: prev.q,
          fromR: prev.r,
          toQ: army.q,
          toR: army.r,
          start: now,
          dur: 680,
        })
      }
    }
    this.prevArmyCoords = nextCoords

    if (triggerAnimations && state?.animations?.length) {
      this.animEpoch = now
      this._spawnParticles(state.animations)
    }
    if (prevState && state) {
      const prevA = prevState.kingdoms?.aurelia
      const curA = state.kingdoms?.aurelia
      const cap = (state.cities || []).find((c) => c.isCapital && c.ownerId === 'aurelia')
      if (prevA && curA && cap) {
        const pt = this.hexToPixel(cap.q, cap.r)
        const dCp = (curA.crownPoints || 0) - (prevA.crownPoints || 0)
        const dGold = (curA.gold || 0) - (prevA.gold || 0)
        if (dCp > 0) this.spawnFloatingText(pt.x, pt.y - 22, `+${dCp} CP`, '#fde047')
        if (dGold >= 12) this.spawnFloatingText(pt.x + 18, pt.y - 8, `+${dGold} Gold`, '#fbbf24')
      }
      const prevDecreeCount = (prevState.congress?.history || []).length
      const curDecrees = state.congress?.history || []
      if (curDecrees.length > prevDecreeCount) {
        const latest = curDecrees[0]
        this.triggerGoldenShockwave(7, 5, latest?.title ? `⚖ ${latest.title}` : '⚖ Congress Decree!')
      }
    }
    this._recomputeReachable()
  }

  spawnFloatingText(x, y, text, color = '#fde68a') {
    this.floatingTexts.push({ x, y, text, color, life: 1.45, maxLife: 1.45, vy: -26 })
  }

  triggerGoldenShockwave(q = 7, r = 5, label = '') {
    const pt = this.hexToPixel(q, r)
    this.shockwaves.push({ x: pt.x, y: pt.y, radius: 14, maxRadius: this.hexSize * 5.2, life: 1.15, maxLife: 1.15, color: '#fde047' })
    this.shake = { time: 0.34, duration: 0.34, intensity: 4.5 }
    if (label) this.spawnFloatingText(pt.x, pt.y - 24, label, '#fef08a')
    for (let i = 0; i < 24; i++) {
      const ang = (Math.PI * 2 * i) / 24
      const spd = 48 + Math.random() * 72
      this.particles.push({
        x: pt.x,
        y: pt.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 1.1,
        color: i % 2 === 0 ? '#fef08a' : '#f59e0b',
        size: 2.5 + Math.random() * 2.4,
      })
    }
  }

  setCrownLens(flag) {
    this.crownLens = Boolean(flag)
  }

  setSelectedHex(coord) {
    this.selectedHex = coord
    this._recomputeReachable()
  }

  _recomputeReachable() {
    this.reachableSet.clear()
    if (!this.state || !this.selectedHex) return
    const army = this.state.armies.find(
      (a) => a.q === this.selectedHex.q && a.r === this.selectedHex.r && a.ownerId === 'aurelia' && a.movesLeft > 0,
    )
    if (!army) return
    for (const h of this.state.hexes) {
      if (!h.passable) continue
      const d = hexDistClient(army.q, army.r, h.q, h.r)
      if (d >= 1 && d <= army.movesLeft) {
        const friendly = this.state.armies.find((a) => a.q === h.q && a.r === h.r && a.ownerId === 'aurelia')
        if (!friendly) this.reachableSet.add(`${h.q},${h.r}`)
      }
    }
  }

  _spawnParticles(animations) {
    for (const anim of animations) {
      if (['battle', 'capture', 'relic', 'wonder', 'research', 'sway', 'attrition'].includes(anim.kind)) {
        const pt = this.hexToPixel(anim.q, anim.r)
        if (anim.kind === 'battle' || anim.kind === 'capture') {
          this.shake = { time: 0.36, duration: 0.36, intensity: anim.kind === 'capture' ? 6.5 : 5.0 }
          const dmg = anim.damage || anim.hpLoss || (anim.kind === 'battle' ? 18 : 25)
          this.spawnFloatingText(pt.x, pt.y - 16, `-${dmg} HP`, '#ff7b54')
          if (anim.kind === 'capture') {
            this.spawnFloatingText(pt.x, pt.y - 34, '+CP CAPTURE!', '#fde047')
          }
          // Steel clash sparks
          for (let s = 0; s < 10; s++) {
            const ang = Math.random() * Math.PI * 2
            const spd = 60 + Math.random() * 90
            this.particles.push({
              x: pt.x,
              y: pt.y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              life: 0.72,
              color: s % 2 === 0 ? '#fffbeb' : '#fb923c',
              size: 1.8 + Math.random() * 2.2,
              spark: true,
            })
          }
        } else if (anim.kind === 'wonder') {
          this.triggerGoldenShockwave(anim.q, anim.r, `★ ${anim.label || 'WONDER!'} +CP`)
        } else if (anim.kind === 'relic') {
          this.spawnFloatingText(pt.x, pt.y - 18, '+CP RELIC', '#5eead4')
        } else if (anim.kind === 'research') {
          this.spawnFloatingText(pt.x, pt.y - 18, '+CP TECH', '#34d399')
        } else if (anim.kind === 'attrition') {
          this.spawnFloatingText(pt.x, pt.y - 14, '-HP FROST', '#93c5fd')
        }
        const count = anim.kind === 'wonder' ? 30 : anim.kind === 'relic' ? 22 : 18
        const color =
          anim.kind === 'wonder'
            ? '#fde68a'
            : anim.kind === 'relic'
              ? '#5eead4'
              : anim.kind === 'research'
                ? '#34d399'
                : anim.kind === 'sway'
                  ? '#c084fc'
                  : anim.kind === 'attrition'
                    ? '#93c5fd'
                    : anim.kind === 'capture'
                      ? '#f7d98b'
                      : '#ff7b54'
        for (let i = 0; i < count; i++) {
          const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4
          const spd = (anim.kind === 'wonder' ? 36 : 26) + Math.random() * 68
          this.particles.push({
            x: pt.x,
            y: pt.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - (anim.kind === 'wonder' ? 18 : 0),
            life: 1,
            color,
            size: 2.2 + Math.random() * 2.8,
          })
        }
      }
    }
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.canvas.width = Math.round(rect.width * this.dpr)
    this.canvas.height = Math.round(rect.height * this.dpr)

    const padX = Math.max(20, Math.min(34, rect.width * 0.032))
    const padTop = 52
    const padBottom = 86
    const availW = Math.max(240, rect.width - padX * 2)
    const availH = Math.max(200, rect.height - padTop - padBottom)
    const sizeByW = availW / (SQRT3 * (COLS + 0.5))
    const sizeByH = availH / (1.5 * (ROWS - 1) + 2)
    this.hexSize = Math.max(17, Math.min(sizeByW, sizeByH))

    const totalW = SQRT3 * this.hexSize * (COLS + 0.5)
    const totalH = this.hexSize * (1.5 * (ROWS - 1) + 2)
    this.originX = (rect.width - totalW) / 2 + (SQRT3 * this.hexSize) / 2
    this.originY = padTop + (availH - totalH) / 2 + this.hexSize
  }

  hexToPixel(q, r) {
    const x = this.originX + SQRT3 * this.hexSize * (q + 0.5 * (r & 1))
    const y = this.originY + 1.5 * this.hexSize * r
    return { x, y }
  }

  pixelToHex(px, py) {
    let best = null
    let bestDist = Infinity
    for (let r = 0; r < ROWS; r++) {
      for (let q = 0; q < COLS; q++) {
        const c = this.hexToPixel(q, r)
        const d = Math.hypot(px - c.x, py - c.y)
        if (d < this.hexSize * 0.96 && d < bestDist) {
          bestDist = d
          best = { q, r }
        }
      }
    }
    return best
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.resize())
    this.canvas.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect()
      const hit = this.pixelToHex(e.clientX - rect.left, e.clientY - rect.top)
      this.hoverHex = hit
      this.onHover(hit, e.clientX - rect.left, e.clientY - rect.top)
    })
    this.canvas.addEventListener('mouseleave', () => {
      this.hoverHex = null
      this.onHover(null, 0, 0)
    })
    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect()
      const hit = this.pixelToHex(e.clientX - rect.left, e.clientY - rect.top)
      if (hit) this.onClick(hit)
    })
  }

  _hexPath(ctx, cx, cy, radius) {
    ctx.beginPath()
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 180) * (60 * i - 30)
      const vx = cx + radius * Math.cos(ang)
      const vy = cy + radius * Math.sin(ang)
      if (i === 0) ctx.moveTo(vx, vy)
      else ctx.lineTo(vx, vy)
    }
    ctx.closePath()
  }

  _loop(now) {
    requestAnimationFrame(this._loop)
    if (!this.state) return
    if (this.canvas.width === 0) this.resize()
    this._render(now)
  }

  _render(now) {
    const ctx = this.ctx
    const w = this.canvas.width / this.dpr
    const h = this.canvas.height / this.dpr
    const t = now * 0.001
    const animAge = (now - this.animEpoch) / 1000
    const seasonName = this.state.seasonName || this.state.event?.seasonName || 'Spring'
    const pal = SEASON_PALETTES[seasonName] || SEASON_PALETTES.Spring

    ctx.save()
    ctx.scale(this.dpr, this.dpr)
    ctx.clearRect(0, 0, w, h)
    if (this.shake.time > 0) {
      this.shake.time = Math.max(0, this.shake.time - 0.016)
      const damp = this.shake.time / Math.max(0.01, this.shake.duration)
      const mag = this.shake.intensity * damp * damp
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2)
    }

    // Subtle seasonal ocean backdrop tint
    if (seasonName === 'Winter') {
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.72)
      bg.addColorStop(0, 'rgba(28, 72, 92, 0.35)')
      bg.addColorStop(1, 'rgba(8, 22, 34, 0.55)')
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, w, h)
    } else if (seasonName === 'Autumn') {
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.72)
      bg.addColorStop(0, 'rgba(92, 58, 24, 0.16)')
      bg.addColorStop(1, 'rgba(10, 20, 22, 0.3)')
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, w, h)
    }

    // Subtle nautical compass grid lines
    ctx.strokeStyle = seasonName === 'Winter' ? 'rgba(186, 230, 253, 0.055)' : 'rgba(230, 191, 100, 0.045)'
    ctx.lineWidth = 1
    for (let gx = 40; gx < w; gx += 90) {
      ctx.beginPath()
      ctx.moveTo(gx, 0)
      ctx.lineTo(gx, h)
      ctx.stroke()
    }
    for (let gy = 40; gy < h; gy += 90) {
      ctx.beginPath()
      ctx.moveTo(0, gy)
      ctx.lineTo(w, gy)
      ctx.stroke()
    }

    // Subtle cartographic compass rose watermark in lower-right sea
    this._drawCompassRose(ctx, w - 58, h - 56, 28, seasonName)

    const meta = this.state.meta
    const size = this.hexSize

    // 1. Draw all hex terrain tiles with seasonal palette
    for (const tile of this.state.hexes) {
      const { x, y } = this.hexToPixel(tile.q, tile.r)
      this._drawTerrainTile(ctx, tile, x, y, size, t, meta, seasonName, pal)
    }

    // 1b. Coastal Foam Shimmer along water-to-land shorelines
    this._drawCoastalFoam(ctx, size, t, seasonName)

    // 1c. Crisp Illuminated Biome & Realm Frontier Borders
    this._drawIlluminatedBorders(ctx, size, t, meta, seasonName)

    // 2. Drifting translucent cloud shadows across the continent
    this._drawCloudShadows(ctx, w, h, t, seasonName)

    // 3. Reachable movement highlights & selection/hover outlines
    for (const key of this.reachableSet) {
      const [q, r] = key.split(',').map(Number)
      const { x, y } = this.hexToPixel(q, r)
      this._hexPath(ctx, x, y, size * 0.92)
      ctx.fillStyle = `rgba(52, 211, 153, ${0.18 + 0.08 * Math.sin(t * 5)})`
      ctx.fill()
      ctx.strokeStyle = '#6ee7b7'
      ctx.lineWidth = 2
      ctx.stroke()
    }

    if (this.hoverHex) {
      const { x, y } = this.hexToPixel(this.hoverHex.q, this.hoverHex.r)
      this._hexPath(ctx, x, y, size * 0.95)
      ctx.strokeStyle = 'rgba(255, 245, 210, 0.65)'
      ctx.lineWidth = 1.8
      ctx.stroke()
    }

    if (this.selectedHex) {
      const { x, y } = this.hexToPixel(this.selectedHex.q, this.selectedHex.r)
      this._hexPath(ctx, x, y, size * 0.97)
      ctx.strokeStyle = '#f7d98b'
      ctx.lineWidth = 2.8
      ctx.stroke()
    }

    // 4. Diplomatic Treaty Arcs between Capitals
    this._drawTreatyArcs(ctx, t)

    // 5. Trade Caravans
    this._drawCaravans(ctx, t)

    // 6. Cities, Fortifications & Ornate Golden World Wonders
    for (const city of this.state.cities) {
      const { x, y } = this.hexToPixel(city.q, city.r)
      this._drawCity(ctx, city, x, y, size, t, meta, seasonName)
    }

    // 7. Armies (with smooth eased march interpolation + subtle stride arc & trail)
    for (const army of this.state.armies) {
      const dest = this.hexToPixel(army.q, army.r)
      let x = dest.x
      let y = dest.y
      const track = this.armyTracks.get(army.id)
      if (track) {
        const p = Math.min(1, (now - track.start) / track.dur)
        if (p >= 1) {
          this.armyTracks.delete(army.id)
        } else {
          const from = this.hexToPixel(track.fromQ, track.fromR)
          // Smooth cubic ease-out + gentle marching hop
          const ease = 1 - Math.pow(1 - p, 3)
          x = from.x + (dest.x - from.x) * ease
          y = from.y + (dest.y - from.y) * ease - Math.sin(p * Math.PI) * size * 0.16

          // Fading march trail behind moving banner
          const color = meta[army.ownerId]?.color || '#f7d98b'
          ctx.save()
          ctx.strokeStyle = color
          ctx.globalAlpha = (1 - p) * 0.55
          ctx.lineWidth = 2.2
          ctx.setLineDash([4, 4])
          ctx.beginPath()
          ctx.moveTo(from.x, from.y)
          ctx.lineTo(x, y)
          ctx.stroke()
          ctx.setLineDash([])
          ctx.restore()
        }
      }
      this._drawArmy(ctx, army, x, y, size, t, meta)
    }

    // 8. Animated Siege Trebuchet Arcs & Battle / Wonder / Relic / Attrition Shockwaves
    if (animAge < 1.45 && this.state.animations?.length) {
      this._drawActionEffects(ctx, animAge, size, t)
    }

    // Golden Wonder & Congress Shockwave Rings
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i]
      sw.life -= 0.016
      if (sw.life <= 0) {
        this.shockwaves.splice(i, 1)
        continue
      }
      const p = 1 - sw.life / sw.maxLife
      const rad = sw.radius + (sw.maxRadius - sw.radius) * (1 - Math.pow(1 - p, 2))
      ctx.save()
      ctx.strokeStyle = sw.color || '#fde047'
      ctx.globalAlpha = (1 - p) * 0.85
      ctx.lineWidth = 4.5 * (1 - p) + 1
      ctx.beginPath()
      ctx.arc(sw.x, sw.y, rad, 0, Math.PI * 2)
      ctx.stroke()
      ctx.globalAlpha = (1 - p) * 0.25
      ctx.lineWidth = 10 * (1 - p)
      ctx.beginPath()
      ctx.arc(sw.x, sw.y, rad * 0.88, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    // Burst & clash spark particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i]
      const prevX = pt.x
      const prevY = pt.y
      pt.x += pt.vx * 0.016
      pt.y += pt.vy * 0.016
      pt.vx *= 0.95
      pt.vy *= 0.95
      pt.life -= 0.02
      if (pt.life <= 0) {
        this.particles.splice(i, 1)
        continue
      }
      ctx.globalAlpha = Math.min(1, pt.life)
      if (pt.spark) {
        ctx.strokeStyle = pt.color
        ctx.lineWidth = 1.8
        ctx.beginPath()
        ctx.moveTo(prevX, prevY)
        ctx.lineTo(pt.x, pt.y)
        ctx.stroke()
      } else {
        ctx.fillStyle = pt.color
        ctx.beginPath()
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.globalAlpha = 1

    // Floating +CP / -HP / +Gold combat & wonder popups
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i]
      ft.life -= 0.016
      ft.y += ft.vy * 0.016
      ft.vy *= 0.96
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1)
        continue
      }
      const alpha = Math.min(1, ft.life / (ft.maxLife * 0.45))
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.font = '800 12px "Trebuchet MS", sans-serif'
      ctx.textAlign = 'center'
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(7, 16, 13, 0.9)'
      ctx.strokeText(ft.text, ft.x, ft.y)
      ctx.fillStyle = ft.color
      ctx.fillText(ft.text, ft.x, ft.y)
      ctx.restore()
    }

    // 9. Living Seasonal Weather Layer (petals, sunbeams, autumn leaves, snowstorm)
    this._drawSeasonalWeather(ctx, w, h, t, seasonName)

    // 10. Crown Lens Overlay: Live Tinker Decision Confidence Pills above Capitals
    if (this.crownLens) {
      this._drawCrownLensOverlay(ctx, t)
    }

    ctx.restore()
  }

  _drawTerrainTile(ctx, tile, x, y, size, t, meta, seasonName, pal) {
    const r = size * 0.985
    this._hexPath(ctx, x, y, r)

    const pair = pal[tile.biome] || pal.plains
    const grad = ctx.createLinearGradient(x - r * 0.6, y - r * 0.8, x + r * 0.7, y + r * 0.9)
    grad.addColorStop(0, pair[0])
    grad.addColorStop(1, pair[1])
    ctx.fillStyle = grad
    ctx.fill()

    // Kingdom territory tint & border
    if (tile.ownerId && meta[tile.ownerId]) {
      ctx.fillStyle = meta[tile.ownerId].color + (this.crownLens ? '44' : '22')
      ctx.fill()
      ctx.strokeStyle = meta[tile.ownerId].color + (this.crownLens ? 'dd' : '88')
      ctx.lineWidth = this.crownLens ? 2.1 : 1.15
      ctx.stroke()
    } else {
      ctx.strokeStyle =
        tile.biome === 'water'
          ? 'rgba(120, 195, 230, 0.14)'
          : seasonName === 'Winter'
            ? 'rgba(226, 232, 240, 0.22)'
            : 'rgba(240, 224, 178, 0.16)'
      ctx.lineWidth = 1
      ctx.stroke()
    }

    // Stylized biome details
    if (tile.biome === 'water') {
      const wave = Math.sin(t * 2.2 + tile.q * 0.8 + tile.r * 1.1) * 3
      ctx.strokeStyle = seasonName === 'Winter' ? 'rgba(203, 236, 255, 0.3)' : 'rgba(147, 220, 255, 0.24)'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(x - size * 0.32 + wave, y - size * 0.1)
      ctx.quadraticCurveTo(x + wave, y - size * 0.2, x + size * 0.32 + wave, y - size * 0.1)
      ctx.moveTo(x - size * 0.25 - wave * 0.7, y + size * 0.2)
      ctx.quadraticCurveTo(x - wave * 0.7, y + size * 0.12, x + size * 0.25 - wave * 0.7, y + size * 0.2)
      ctx.stroke()
    } else if (tile.biome === 'plains' && !tile.cityId) {
      if (seasonName === 'Spring' && tile.variant % 2 === 0) {
        // Spring blossoms
        ctx.fillStyle = 'rgba(252, 231, 243, 0.65)'
        ctx.beginPath()
        ctx.arc(x - 6, y + 3, 1.8, 0, Math.PI * 2)
        ctx.arc(x + 7, y - 4, 1.6, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = 'rgba(253, 224, 71, 0.65)'
        ctx.beginPath()
        ctx.arc(x + 1, y + 7, 1.5, 0, Math.PI * 2)
        ctx.fill()
      } else if (seasonName === 'Winter' && tile.variant % 3 === 0) {
        // Light snow drift
        ctx.fillStyle = 'rgba(241, 245, 249, 0.28)'
        ctx.beginPath()
        ctx.ellipse(x, y + 4, size * 0.32, size * 0.12, 0, 0, Math.PI * 2)
        ctx.fill()
      } else if (tile.variant % 3 === 0) {
        // Golden wheatland tufts
        ctx.strokeStyle = seasonName === 'Autumn' ? 'rgba(245, 184, 65, 0.65)' : 'rgba(235, 204, 118, 0.48)'
        ctx.lineWidth = 1.2
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath()
          ctx.moveTo(x + i * 5, y + 6)
          ctx.lineTo(x + i * 5 + 2, y - 2)
          ctx.stroke()
        }
      }
    } else if (tile.biome === 'forest' && !tile.cityId) {
      const trees = [
        [-0.25, -0.1, 0.24],
        [0.22, -0.05, 0.22],
        [0, 0.2, 0.26],
      ]
      for (let ti = 0; ti < trees.length; ti++) {
        const [dx, dy, s] = trees[ti]
        const tx = x + dx * size
        const ty = y + dy * size
        const tr = s * size
        ctx.fillStyle = pal.treeDark
        ctx.beginPath()
        ctx.moveTo(tx, ty - tr)
        ctx.lineTo(tx - tr * 0.85, ty + tr * 0.65)
        ctx.lineTo(tx + tr * 0.85, ty + tr * 0.65)
        ctx.closePath()
        ctx.fill()
        ctx.fillStyle = seasonName === 'Autumn' && ti === 1 ? '#dc5426' : pal.treeLight
        ctx.beginPath()
        ctx.moveTo(tx, ty - tr)
        ctx.lineTo(tx - tr * 0.6, ty + tr * 0.35)
        ctx.lineTo(tx + tr * 0.25, ty + tr * 0.35)
        ctx.closePath()
        ctx.fill()
        if (seasonName === 'Winter') {
          ctx.fillStyle = 'rgba(248, 250, 252, 0.78)'
          ctx.beginPath()
          ctx.moveTo(tx, ty - tr)
          ctx.lineTo(tx - tr * 0.35, ty - tr * 0.28)
          ctx.lineTo(tx + tr * 0.32, ty - tr * 0.3)
          ctx.closePath()
          ctx.fill()
        }
      }
    } else if (tile.biome === 'hills' && !tile.cityId) {
      ctx.fillStyle = seasonName === 'Winter' ? 'rgba(226, 232, 240, 0.36)' : 'rgba(182, 174, 128, 0.36)'
      ctx.beginPath()
      ctx.arc(x - size * 0.16, y + size * 0.22, size * 0.32, Math.PI, 0)
      ctx.fill()
      ctx.fillStyle = seasonName === 'Winter' ? 'rgba(191, 219, 254, 0.32)' : 'rgba(145, 138, 96, 0.45)'
      ctx.beginPath()
      ctx.arc(x + size * 0.18, y + size * 0.26, size * 0.28, Math.PI, 0)
      ctx.fill()
    } else if (tile.biome === 'mountain') {
      const peaks = [
        [-0.14, 0.02, 0.48],
        [0.18, 0.1, 0.38],
      ]
      for (const [dx, dy, hPeak] of peaks) {
        const px = x + dx * size
        const py = y + dy * size
        const ph = hPeak * size
        ctx.fillStyle = seasonName === 'Winter' ? '#516273' : '#475569'
        ctx.beginPath()
        ctx.moveTo(px, py - ph)
        ctx.lineTo(px - ph * 0.9, py + ph * 0.72)
        ctx.lineTo(px + ph * 0.9, py + ph * 0.72)
        ctx.closePath()
        ctx.fill()
        // Snow cap (heavier and shimmering in Winter!)
        const capDepth = seasonName === 'Winter' ? 0.04 : 0.26
        ctx.fillStyle = pal.snowCap
        ctx.beginPath()
        ctx.moveTo(px, py - ph)
        ctx.lineTo(px - ph * (seasonName === 'Winter' ? 0.54 : 0.36), py - ph * capDepth)
        ctx.lineTo(px, py - ph * (capDepth - 0.12))
        ctx.lineTo(px + ph * (seasonName === 'Winter' ? 0.52 : 0.34), py - ph * (capDepth + 0.02))
        ctx.closePath()
        ctx.fill()
      }
    } else if (tile.biome === 'ruins') {
      const pulse = 0.65 + 0.35 * Math.sin(t * 3 + tile.q)
      if (tile.hasRelic) {
        ctx.strokeStyle = `rgba(94, 234, 212, ${0.45 + 0.35 * pulse})`
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(x, y, size * (0.42 + 0.05 * pulse), t % (Math.PI * 2), t % (Math.PI * 2) + Math.PI * 1.4)
        ctx.stroke()
      }
      ctx.fillStyle = tile.hasRelic ? '#d9f99d' : '#7a948c'
      ctx.beginPath()
      ctx.moveTo(x, y - size * 0.34)
      ctx.lineTo(x - size * 0.14, y + size * 0.18)
      ctx.lineTo(x + size * 0.14, y + size * 0.18)
      ctx.closePath()
      ctx.fill()
      if (tile.hasRelic) {
        ctx.fillStyle = `rgba(110, 231, 183, ${0.8 * pulse})`
        ctx.beginPath()
        ctx.arc(x, y - size * 0.42, size * 0.09, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    // Winter Frozen Mountain Pass crystalline ice overlay!
    if (tile.frozenPass) {
      this._hexPath(ctx, x, y, r * 0.94)
      ctx.fillStyle = 'rgba(186, 230, 253, 0.34)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)'
      ctx.lineWidth = 1.6
      ctx.stroke()
      ctx.fillStyle = '#e0f2fe'
      ctx.font = `700 ${Math.max(10, Math.round(size * 0.34))}px sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('❄', x, y - size * 0.06)
    }
  }

  _drawCloudShadows(ctx, w, h, t, seasonName) {
    ctx.save()
    for (const c of this.clouds) {
      const cx = (((c.x + t * c.speed) % 1.45) - 0.22) * w
      const cy = c.y * h + Math.sin(t * 0.3 + c.rx) * 6
      const alpha = seasonName === 'Summer' ? c.alpha * 0.72 : seasonName === 'Winter' ? c.alpha * 1.15 : c.alpha
      ctx.fillStyle = seasonName === 'Winter' ? `rgba(180, 215, 235, ${alpha * 0.75})` : `rgba(5, 16, 19, ${alpha})`
      ctx.beginPath()
      ctx.ellipse(cx, cy, c.rx, c.ry, 0, 0, Math.PI * 2)
      ctx.ellipse(cx - c.rx * 0.45, cy + c.ry * 0.16, c.rx * 0.62, c.ry * 0.75, 0, 0, Math.PI * 2)
      ctx.ellipse(cx + c.rx * 0.42, cy - c.ry * 0.12, c.rx * 0.58, c.ry * 0.7, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  _drawSeasonalWeather(ctx, w, h, t, seasonName) {
    ctx.save()
    if (seasonName === 'Summer') {
      // Sweeping translucent diagonal golden sunbeams
      for (let i = 0; i < 3; i++) {
        const sx = ((t * 14 + i * (w * 0.38)) % (w + 260)) - 130
        const beam = ctx.createLinearGradient(sx, 0, sx + 140, h)
        beam.addColorStop(0, 'rgba(254, 240, 138, 0.085)')
        beam.addColorStop(0.5, 'rgba(253, 224, 71, 0.04)')
        beam.addColorStop(1, 'rgba(253, 224, 71, 0)')
        ctx.fillStyle = beam
        ctx.beginPath()
        ctx.moveTo(sx, 0)
        ctx.lineTo(sx + 110, 0)
        ctx.lineTo(sx - 60, h)
        ctx.lineTo(sx - 170, h)
        ctx.closePath()
        ctx.fill()
      }
    } else if (seasonName === 'Winter') {
      // Subtle frosty corner vignette
      const frost = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.36, w * 0.5, h * 0.5, Math.max(w, h) * 0.68)
      frost.addColorStop(0, 'rgba(224, 242, 254, 0)')
      frost.addColorStop(1, 'rgba(186, 230, 253, 0.16)')
      ctx.fillStyle = frost
      ctx.fillRect(0, 0, w, h)
    }

    for (const p of this.weather) {
      const speedMult = seasonName === 'Winter' ? 1.55 : seasonName === 'Autumn' ? 1.15 : seasonName === 'Summer' ? 0.55 : 0.85
      p.x = (p.x + p.vx * 0.016 * speedMult) % 1.04
      p.y = (p.y + p.vy * 0.016 * speedMult) % 1.04
      const px = (p.x - 0.02) * w + Math.sin(t * 1.8 + p.phase) * (seasonName === 'Winter' ? 12 : 16)
      const py = (p.y - 0.02) * h

      if (seasonName === 'Spring') {
        // Drifting pink-white petals
        ctx.save()
        ctx.translate(px, py)
        ctx.rotate(t * p.spin + p.phase)
        ctx.fillStyle = p.tint > 0.3 ? 'rgba(251, 207, 232, 0.68)' : 'rgba(254, 249, 195, 0.65)'
        ctx.beginPath()
        ctx.ellipse(0, 0, p.size * 1.15, p.size * 0.55, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      } else if (seasonName === 'Summer') {
        // Shimmering golden pollen motes
        const glow = 0.28 + 0.35 * Math.sin(t * 3.2 + p.phase)
        ctx.fillStyle = `rgba(254, 240, 138, ${glow})`
        ctx.beginPath()
        ctx.arc(px, py, p.size * 0.72, 0, Math.PI * 2)
        ctx.fill()
      } else if (seasonName === 'Autumn') {
        // Tumbling amber/crimson autumn leaves
        ctx.save()
        ctx.translate(px, py)
        ctx.rotate(t * p.spin * 1.4 + p.phase)
        ctx.fillStyle =
          p.tint < 0.4 ? 'rgba(245, 158, 11, 0.78)' : p.tint < 0.75 ? 'rgba(234, 88, 12, 0.76)' : 'rgba(220, 38, 38, 0.7)'
        ctx.beginPath()
        ctx.ellipse(0, 0, p.size * 1.35, p.size * 0.6, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      } else {
        // Winter snowstorm flakes
        ctx.fillStyle = `rgba(241, 245, 249, ${0.42 + p.tint * 0.45})`
        ctx.beginPath()
        ctx.arc(px, py, p.size * 0.78, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.restore()
  }

  _drawWonderSilhouette(ctx, wonderId, x, y, size, t) {
    const pulse = 0.7 + 0.3 * Math.sin(t * 2.8)
    ctx.save()

    // Golden radiance halo
    const aura = ctx.createRadialGradient(x, y - size * 0.25, 2, x, y - size * 0.25, size * 0.85)
    aura.addColorStop(0, `rgba(253, 224, 130, ${0.42 * pulse})`)
    aura.addColorStop(1, 'rgba(253, 224, 130, 0)')
    ctx.fillStyle = aura
    ctx.beginPath()
    ctx.arc(x, y - size * 0.25, size * 0.85, 0, Math.PI * 2)
    ctx.fill()

    ctx.strokeStyle = '#fef08a'
    ctx.fillStyle = '#f5c542'
    ctx.lineWidth = 1.5

    if (wonderId === 'sunspire_observatory') {
      // Celestial Sun Dome + rotating brass rings
      const dy = y - size * 0.36
      ctx.beginPath()
      ctx.arc(x, dy, size * 0.26, Math.PI, 0)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.strokeStyle = `rgba(254, 249, 195, ${0.85 * pulse})`
      ctx.beginPath()
      ctx.ellipse(x, dy - size * 0.14, size * 0.32, size * 0.1, t * 0.9, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = '#fef9c3'
      ctx.beginPath()
      ctx.arc(x, dy - size * 0.28, size * 0.08, 0, Math.PI * 2)
      ctx.fill()
    } else if (wonderId === 'ironclad_citadel') {
      // Towering Triple-Bastion Golden Citadel Crown
      const base = y - size * 0.18
      ctx.fillStyle = '#334155'
      ctx.fillRect(x - size * 0.32, base - size * 0.22, size * 0.64, size * 0.26)
      ctx.strokeStyle = '#f7d98b'
      ctx.strokeRect(x - size * 0.32, base - size * 0.22, size * 0.64, size * 0.26)
      // Central tall spire + flanking turrets
      const spires = [
        [-0.24, 0.36, 0.12],
        [0, 0.52, 0.16],
        [0.24, 0.36, 0.12],
      ]
      for (const [dx, sh, sw] of spires) {
        ctx.fillStyle = '#e6bf64'
        ctx.beginPath()
        ctx.moveTo(x + dx * size, base - sh * size)
        ctx.lineTo(x + (dx - sw * 0.6) * size, base - size * 0.18)
        ctx.lineTo(x + (dx + sw * 0.6) * size, base - size * 0.18)
        ctx.closePath()
        ctx.fill()
      }
    } else if (wonderId === 'grand_bazaar') {
      // Ornate Multi-Domed Golden Bazaar Pavilion
      const base = y - size * 0.16
      const domes = [
        [-0.22, 0.16],
        [0, 0.24],
        [0.22, 0.16],
      ]
      for (const [dx, rad] of domes) {
        ctx.fillStyle = '#f3ce75'
        ctx.beginPath()
        ctx.arc(x + dx * size, base - size * 0.12, rad * size, Math.PI, 0)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
      }
      ctx.fillStyle = '#34d399'
      ctx.fillRect(x - size * 0.3, base - size * 0.12, size * 0.6, size * 0.1)
    }
    ctx.restore()
  }

  _drawCompassRose(ctx, cx, cy, rad, seasonName) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.strokeStyle = seasonName === 'Winter' ? 'rgba(186, 230, 253, 0.16)' : 'rgba(230, 191, 100, 0.16)'
    ctx.fillStyle = seasonName === 'Winter' ? 'rgba(186, 230, 253, 0.12)' : 'rgba(230, 191, 100, 0.12)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(0, 0, rad * 0.72, 0, Math.PI * 2)
    ctx.stroke()
    for (let i = 0; i < 4; i++) {
      ctx.save()
      ctx.rotate((Math.PI / 2) * i)
      ctx.beginPath()
      ctx.moveTo(0, -rad)
      ctx.lineTo(rad * 0.2, 0)
      ctx.lineTo(0, rad * 0.14)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(0, -rad)
      ctx.lineTo(-rad * 0.2, 0)
      ctx.lineTo(0, rad * 0.14)
      ctx.closePath()
      ctx.stroke()
      ctx.restore()
    }
    ctx.restore()
  }

  _drawCoastalFoam(ctx, size, t, seasonName) {
    const r = size * 0.985
    ctx.save()
    ctx.lineCap = 'round'
    for (const tile of this.state.hexes) {
      if (tile.biome !== 'water') continue
      const { x, y } = this.hexToPixel(tile.q, tile.r)
      for (let e = 0; e < 6; e++) {
        const nb = edgeNeighbor(tile.q, tile.r, e)
        const nTile = this.tileGrid.get(`${nb.q},${nb.r}`)
        if (!nTile || nTile.biome === 'water') continue

        const pA = hexVertex(x, y, r, e)
        const pB = hexVertex(x, y, r, e + 1)
        const mx = (pA.x + pB.x) / 2
        const my = (pA.y + pB.y) / 2
        // Unit vector pointing inward toward water center
        const dx = x - mx
        const dy = y - my
        const len = Math.hypot(dx, dy) || 1
        const nx = dx / len
        const ny = dy / len

        const wave = Math.sin(t * 2.5 + tile.q * 0.85 + tile.r * 1.2 + e * 0.9)
        const surfDepth = size * (0.11 + 0.035 * wave)
        const foamAlpha = 0.34 + 0.22 * (0.5 + 0.5 * wave)

        // Translucent turquoise coastal shallows band
        ctx.strokeStyle = seasonName === 'Winter' ? 'rgba(186, 230, 253, 0.22)' : 'rgba(103, 232, 249, 0.24)'
        ctx.lineWidth = Math.max(3, size * 0.13)
        ctx.beginPath()
        ctx.moveTo(pA.x + nx * size * 0.05, pA.y + ny * size * 0.05)
        ctx.lineTo(pB.x + nx * size * 0.05, pB.y + ny * size * 0.05)
        ctx.stroke()

        // Animated undulating white sea-foam shimmer crest
        ctx.strokeStyle = `rgba(240, 253, 255, ${foamAlpha.toFixed(3)})`
        ctx.lineWidth = Math.max(1.2, size * 0.045)
        ctx.beginPath()
        ctx.moveTo(pA.x + nx * surfDepth * 0.65, pA.y + ny * surfDepth * 0.65)
        ctx.quadraticCurveTo(
          mx + nx * surfDepth * 1.25,
          my + ny * surfDepth * 1.25,
          pB.x + nx * surfDepth * 0.65,
          pB.y + ny * surfDepth * 0.65,
        )
        ctx.stroke()
      }
    }
    ctx.restore()
  }

  _drawIlluminatedBorders(ctx, size, t, meta, seasonName) {
    const r = size * 0.985
    const rInner = size * 0.935
    ctx.save()
    ctx.lineCap = 'round'

    // Pass A: Crisp sunlit upper-left bevel + biome-transition illumination on land hexes
    for (const tile of this.state.hexes) {
      if (tile.biome === 'water') continue
      const { x, y } = this.hexToPixel(tile.q, tile.r)
      for (let e = 0; e < 6; e++) {
        const nb = edgeNeighbor(tile.q, tile.r, e)
        const nTile = this.tileGrid.get(`${nb.q},${nb.r}`)
        const pA = hexVertex(x, y, r, e)
        const pB = hexVertex(x, y, r, e + 1)

        // Subtle illuminated relief bevel along sunlit edges (W/NW/NE: 3, 4, 5) vs carved shadow (E/SE/SW: 0, 1, 2)
        if (!nTile || nTile.biome !== tile.biome) {
          const isSunlit = e >= 3
          if (nTile?.biome === 'water' || !nTile) {
            // Crisp painted shoreline parchment rim
            ctx.strokeStyle = seasonName === 'Winter' ? 'rgba(226, 232, 240, 0.5)' : 'rgba(245, 226, 174, 0.48)'
            ctx.lineWidth = 1.65
          } else {
            ctx.strokeStyle = isSunlit
              ? seasonName === 'Winter'
                ? 'rgba(241, 245, 249, 0.28)'
                : 'rgba(255, 246, 212, 0.26)'
              : 'rgba(5, 14, 12, 0.3)'
            ctx.lineWidth = 1.15
          }
          ctx.beginPath()
          ctx.moveTo(pA.x, pA.y)
          ctx.lineTo(pB.x, pB.y)
          ctx.stroke()
        }
      }
    }

    // Pass B: Luminous outer realm frontier borders (only on edges bordering a different owner)
    const shimmer = 0.78 + 0.22 * Math.sin(t * 2.2)
    for (const tile of this.state.hexes) {
      if (!tile.ownerId || !meta[tile.ownerId]) continue
      const color = meta[tile.ownerId].color
      const { x, y } = this.hexToPixel(tile.q, tile.r)
      for (let e = 0; e < 6; e++) {
        const nb = edgeNeighbor(tile.q, tile.r, e)
        const nTile = this.tileGrid.get(`${nb.q},${nb.r}`)
        if (nTile && nTile.ownerId === tile.ownerId) continue

        const pA = hexVertex(x, y, rInner, e)
        const pB = hexVertex(x, y, rInner, e + 1)

        // Outer luminous halo
        ctx.strokeStyle = color + (this.crownLens ? '78' : '44')
        ctx.lineWidth = this.crownLens ? 5.2 : 3.6
        ctx.beginPath()
        ctx.moveTo(pA.x, pA.y)
        ctx.lineTo(pB.x, pB.y)
        ctx.stroke()

        // Crisp inner painted frontier line
        ctx.strokeStyle = color
        ctx.globalAlpha = this.crownLens ? 0.96 : 0.72 * shimmer
        ctx.lineWidth = this.crownLens ? 2.4 : 1.75
        ctx.beginPath()
        ctx.moveTo(pA.x, pA.y)
        ctx.lineTo(pB.x, pB.y)
        ctx.stroke()
        ctx.globalAlpha = 1
      }
    }
    ctx.restore()
  }

  _drawCoatOfArmsShield(ctx, cx, cy, rad, ownerId, { glyph = null, isMercenary = false } = {}) {
    const h = HERALDRY[ownerId] || HERALDRY.neutral
    const w = rad * 1.72
    const topY = cy - rad * 0.92
    const midY = cy + rad * 0.14
    const botY = cy + rad * 1.08

    const shieldPath = () => {
      ctx.beginPath()
      ctx.moveTo(cx - w * 0.46, topY)
      ctx.lineTo(cx + w * 0.46, topY)
      ctx.quadraticCurveTo(cx + w * 0.54, topY, cx + w * 0.54, topY + rad * 0.3)
      ctx.lineTo(cx + w * 0.5, midY)
      ctx.quadraticCurveTo(cx + w * 0.36, botY - rad * 0.22, cx, botY)
      ctx.quadraticCurveTo(cx - w * 0.36, botY - rad * 0.22, cx - w * 0.5, midY)
      ctx.lineTo(cx - w * 0.54, topY + rad * 0.3)
      ctx.quadraticCurveTo(cx - w * 0.54, topY, cx - w * 0.46, topY)
      ctx.closePath()
    }

    ctx.save()
    // Elevated shield drop shadow
    ctx.fillStyle = 'rgba(3, 10, 8, 0.52)'
    ctx.beginPath()
    ctx.ellipse(cx + 1.5, botY + 1.2, w * 0.42, rad * 0.22, 0, 0, Math.PI * 2)
    ctx.fill()

    // Base heraldic fill
    shieldPath()
    ctx.fillStyle = h.primary
    ctx.fill()

    // Split right-half deeper heraldic field + upper metallic gloss
    ctx.save()
    shieldPath()
    ctx.clip()
    ctx.fillStyle = h.secondary
    ctx.fillRect(cx, topY, w * 0.6, rad * 2.2)
    const sheen = ctx.createLinearGradient(cx, topY, cx, botY)
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.28)')
    sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.03)')
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0.24)')
    ctx.fillStyle = sheen
    ctx.fillRect(cx - w * 0.6, topY, w * 1.2, rad * 2.2)
    ctx.restore()

    // Rim outline (gilded gold for mercenaries or Aurelia)
    shieldPath()
    ctx.strokeStyle = isMercenary ? '#fde047' : h.rim
    ctx.lineWidth = isMercenary ? 2.1 : 1.5
    ctx.stroke()

    // Crisp high-contrast heraldic crest or unit emblem
    const sym = glyph || h.crest
    ctx.fillStyle = 'rgba(6, 15, 12, 0.55)'
    ctx.font = `800 ${Math.max(8, Math.round(rad * 1.05))}px sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(sym, cx + 0.7, cy + 1.2)
    ctx.fillStyle = h.ink
    ctx.fillText(sym, cx, cy + 0.3)
    ctx.restore()
  }

  _drawCity(ctx, city, x, y, size, t, meta, seasonName) {
    const color = city.ownerId ? meta[city.ownerId]?.color || '#e6bf64' : '#d6cbb0'
    const isCap = city.isCapital
    const hasCitadel = city.buildings.includes('citadel')

    // Elevated directional cast drop shadow (deeper & wider for Citadels, Capitals & Wonders)
    const elevScale = city.wonder ? 1.22 : hasCitadel ? 1.14 : isCap ? 1.06 : 0.92
    ctx.save()
    ctx.fillStyle = 'rgba(2, 10, 8, 0.42)'
    ctx.beginPath()
    ctx.ellipse(x + size * 0.12 * elevScale, y + size * 0.26, size * 0.52 * elevScale, size * 0.23 * elevScale, 0.14, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)'
    ctx.beginPath()
    ctx.ellipse(x + size * 0.04, y + size * 0.22, size * 0.42 * elevScale, size * 0.18 * elevScale, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // Citadel outer stone bastion ring or Free City laurel ring
    if (hasCitadel || isCap || city.wonder) {
      ctx.strokeStyle = city.wonder ? '#fef08a' : hasCitadel ? '#f7d98b' : color
      ctx.lineWidth = city.wonder ? 2.8 : hasCitadel ? 2.5 : 1.5
      ctx.beginPath()
      ctx.arc(x, y, size * (city.wonder ? 0.5 : hasCitadel ? 0.46 : 0.43), 0, Math.PI * 2)
      ctx.stroke()

      // Stone Citadel flanking turrets & elevated ramparts
      if (hasCitadel) {
        ctx.fillStyle = seasonName === 'Winter' ? '#cbd5e1' : '#d6ccb4'
        ctx.strokeStyle = '#1e293b'
        ctx.lineWidth = 1
        const tw = size * 0.14
        const th = size * 0.28
        for (const sx of [-1, 1]) {
          const tx = x + sx * size * 0.34 - tw / 2
          const ty = y - size * 0.1
          ctx.fillRect(tx, ty, tw, th)
          ctx.strokeRect(tx, ty, tw, th)
          // Battlement cap
          ctx.fillStyle = '#f7d98b'
          ctx.fillRect(tx - 1, ty - 2.5, tw + 2, 2.5)
          ctx.fillStyle = seasonName === 'Winter' ? '#cbd5e1' : '#d6ccb4'
        }
      }
    } else if (!city.ownerId) {
      ctx.setLineDash([3, 3])
      ctx.strokeStyle = 'rgba(245, 235, 210, 0.55)'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.arc(x, y, size * 0.42, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
    }

    // Castle keep walls with sunlit left face & shaded right face for 3D elevation
    const w = size * (isCap ? 0.56 : 0.44)
    const h = size * (isCap ? 0.42 : 0.34)
    ctx.fillStyle = seasonName === 'Winter' ? '#e2e8f0' : '#efe5cf'
    ctx.fillRect(x - w / 2, y - h / 2 + 2, w * 0.52, h * 0.72)
    ctx.fillStyle = seasonName === 'Winter' ? '#b8c7d9' : '#c9bca0'
    ctx.fillRect(x, y - h / 2 + 2, w * 0.5, h * 0.72)
    ctx.strokeStyle = 'rgba(15, 23, 20, 0.65)'
    ctx.lineWidth = 1
    ctx.strokeRect(x - w / 2, y - h / 2 + 2, w, h * 0.72)

    // Pitched royal roof
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(x, y - h * 0.96)
    ctx.lineTo(x - w * 0.56, y - h * 0.26)
    ctx.lineTo(x + w * 0.56, y - h * 0.26)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 248, 220, 0.4)'
    ctx.lineWidth = 0.9
    ctx.stroke()

    // Ornate World Wonder silhouette rising above the city!
    if (city.wonder) {
      this._drawWonderSilhouette(ctx, city.wonder, x, y, size, t)
    } else if (isCap) {
      // Animated pennant flag on capitals
      const wave = Math.sin(t * 4.5 + x) * 2.5
      ctx.strokeStyle = '#f7d98b'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.moveTo(x, y - h * 0.95)
      ctx.lineTo(x, y - h * 1.45)
      ctx.stroke()
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.moveTo(x, y - h * 1.45)
      ctx.lineTo(x + 11, y - h * 1.32 + wave * 0.5)
      ctx.lineTo(x, y - h * 1.18)
      ctx.closePath()
      ctx.fill()
    }

    // Building pips
    if (city.buildings.length > 0) {
      const startX = x - ((city.buildings.length - 1) * 7) / 2
      city.buildings.forEach((b, idx) => {
        ctx.fillStyle =
          b === 'citadel' ? '#f7d98b' : b === 'embassy' ? '#c084fc' : b === 'foundry' ? '#94a3b8' : '#86efac'
        ctx.beginPath()
        ctx.arc(startX + idx * 7, y + size * 0.27, 2.7, 0, Math.PI * 2)
        ctx.fill()
      })
    }

    // City name banner with miniature Faction Coat-of-Arms badge on the left
    const label = (city.wonder ? '★ ' : '') + city.name
    ctx.font = `700 ${Math.max(9.5, Math.round(size * 0.275))}px Georgia, serif`
    const tw = ctx.measureText(label).width
    const badgePad = 15
    const boxW = tw + badgePad + 9
    const bx = x - boxW / 2
    const by = y + size * 0.37
    ctx.fillStyle = 'rgba(8, 20, 17, 0.92)'
    ctx.fillRect(bx, by, boxW, 15)
    ctx.strokeStyle = city.wonder ? '#fde047' : color
    ctx.lineWidth = city.wonder ? 1.5 : 1.1
    ctx.strokeRect(bx, by, boxW, 15)

    // Miniature heraldic shield medallion affixed to left edge of banner
    this._drawCoatOfArmsShield(ctx, bx + 7, by + 7.5, 6.8, city.ownerId || 'neutral')

    ctx.fillStyle = city.wonder ? '#fef08a' : '#f5ebd2'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, bx + badgePad + 2, by + 8)

    // HP bar if damaged
    if (city.hp < city.maxHp) {
      const ratio = Math.max(0, city.hp / city.maxHp)
      ctx.fillStyle = '#1f2937'
      ctx.fillRect(x - 16, y - size * 0.66, 32, 4)
      ctx.fillStyle = ratio > 0.5 ? '#34d399' : '#f87171'
      ctx.fillRect(x - 16, y - size * 0.66, 32 * ratio, 4)
    }
  }

  _drawArmy(ctx, army, x, y, size, t, meta) {
    const isPlayer = army.ownerId === 'aurelia'
    const hasCity = this.state.cities.some((c) => c.q === army.q && c.r === army.r)
    const ox = hasCity ? x + size * 0.36 : x
    const oy = hasCity ? y - size * 0.24 : y
    const rad = size * 0.34

    // Exposed Winter Attrition warning halo on Aurelia armies when Winter is <= 1 season away
    const wf = this.state?.analytics?.winterForecast
    if (isPlayer && wf && wf.seasonsUntilWinter <= 1 && (wf.exposedArmies || []).includes(army.id)) {
      const frostPulse = 0.5 + 0.5 * Math.sin(t * 5.2)
      ctx.strokeStyle = `rgba(147, 197, 253, ${0.55 + 0.4 * frostPulse})`
      ctx.lineWidth = 2.4
      ctx.setLineDash([4, 3])
      ctx.beginPath()
      ctx.arc(ox, oy, rad + 6.5, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
    }

    // Movement ready pulse ring for player armies
    if (isPlayer && army.movesLeft > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 4)
      ctx.strokeStyle = `rgba(110, 231, 183, ${0.5 + 0.4 * pulse})`
      ctx.lineWidth = 2.1
      ctx.beginPath()
      ctx.arc(ox, oy, rad + 4, 0, Math.PI * 2)
      ctx.stroke()
    }

    // Crisp Heraldic Coat-of-Arms Heater Shield Badge with unit emblem
    const glyph =
      army.kind === 'knight' ? '♞' : army.kind === 'warden' ? '⛨' : army.kind === 'mercenary' ? '⚔' : '⚑'
    this._drawCoatOfArmsShield(ctx, ox, oy, rad, army.ownerId, {
      glyph,
      isMercenary: army.kind === 'mercenary',
    })

    // High-contrast Strength badge pill
    const sx = ox + rad * 0.78
    const sy = oy + rad * 0.74
    ctx.fillStyle = 'rgba(7, 18, 15, 0.95)'
    ctx.beginPath()
    ctx.arc(sx, sy, 8.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#f7d98b'
    ctx.lineWidth = 1.2
    ctx.stroke()
    ctx.fillStyle = '#fef3c7'
    ctx.font = '800 9.2px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(army.strength), sx, sy + 0.4)
  }

  _drawActionEffects(ctx, animAge, size, t) {
    for (const anim of this.state.animations) {
      // Animated Siege Trebuchet Arcs during city battles!
      if (anim.kind === 'battle' && anim.isSiege && anim.fromQ !== undefined && anim.fromR !== undefined) {
        const p0 = this.hexToPixel(anim.fromQ, anim.fromR)
        const p2 = this.hexToPixel(anim.q, anim.r)
        const mx = (p0.x + p2.x) / 2
        const my = Math.min(p0.y, p2.y) - size * 1.85
        const prog = Math.min(1, animAge / 0.85)
        const fade = Math.max(0, 1 - Math.max(0, animAge - 0.75) / 0.65)

        ctx.save()
        // Dotted parabolic trajectory arc
        ctx.strokeStyle = anim.hasSiegecraft ? `rgba(251, 146, 60, ${0.75 * fade})` : `rgba(247, 217, 139, ${0.65 * fade})`
        ctx.lineWidth = anim.hasSiegecraft ? 2.4 : 1.8
        ctx.setLineDash([5, 4])
        ctx.beginPath()
        ctx.moveTo(p0.x, p0.y)
        ctx.quadraticCurveTo(mx, my, p2.x, p2.y)
        ctx.stroke()
        ctx.setLineDash([])

        // Soaring trebuchet fireball boulder along Bezier curve
        if (prog < 1) {
          const inv = 1 - prog
          const bx = inv * inv * p0.x + 2 * inv * prog * mx + prog * prog * p2.x
          const by = inv * inv * p0.y + 2 * inv * prog * my + prog * prog * p2.y
          const rad = anim.hasSiegecraft ? 6.5 : 4.8
          const glow = ctx.createRadialGradient(bx, by, 1, bx, by, rad * 2.4)
          glow.addColorStop(0, '#fef08a')
          glow.addColorStop(0.45, '#f97316')
          glow.addColorStop(1, 'rgba(239, 68, 68, 0)')
          ctx.fillStyle = glow
          ctx.beginPath()
          ctx.arc(bx, by, rad * 2.4, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = '#431407'
          ctx.beginPath()
          ctx.arc(bx, by, rad * 0.65, 0, Math.PI * 2)
          ctx.fill()
        } else {
          // Impact fireball ring on city walls
          const ip = Math.min(1, (animAge - 0.85) / 0.55)
          ctx.strokeStyle = `rgba(251, 146, 60, ${1 - ip})`
          ctx.lineWidth = 3.5 * (1 - ip)
          ctx.beginPath()
          ctx.arc(p2.x, p2.y, size * (0.2 + ip * 0.9), 0, Math.PI * 2)
          ctx.stroke()
        }
        ctx.restore()
      }

      if (['battle', 'relic', 'capture', 'wonder', 'research', 'sway', 'attrition'].includes(anim.kind)) {
        const pt = this.hexToPixel(anim.q, anim.r)
        const p = Math.min(1, animAge / 1.15)
        ctx.beginPath()
        ctx.arc(pt.x, pt.y, size * (0.25 + p * (anim.kind === 'wonder' ? 1.45 : 0.95)), 0, Math.PI * 2)
        ctx.strokeStyle =
          anim.kind === 'wonder'
            ? `rgba(253, 224, 71, ${1 - p})`
            : anim.kind === 'relic'
              ? `rgba(94, 234, 212, ${1 - p})`
              : anim.kind === 'research'
                ? `rgba(52, 211, 153, ${1 - p})`
                : anim.kind === 'sway'
                  ? `rgba(192, 132, 252, ${1 - p})`
                  : anim.kind === 'attrition'
                    ? `rgba(147, 197, 253, ${1 - p})`
                    : anim.kind === 'capture'
                      ? `rgba(247, 217, 139, ${1 - p})`
                      : `rgba(255, 110, 75, ${1 - p})`
        ctx.lineWidth = (anim.kind === 'wonder' ? 4 : 3) * (1 - p)
        ctx.stroke()

        if (anim.kind === 'attrition') {
          ctx.fillStyle = `rgba(224, 242, 254, ${1 - p})`
          ctx.font = '700 11px sans-serif'
          ctx.textAlign = 'center'
          ctx.fillText(`-${anim.loss || 4}❄`, pt.x, pt.y - size * 0.45 - p * 18)
        }
      }
    }
  }

  _drawTreatyArcs(ctx, t) {
    const capByKingdom = {}
    for (const c of this.state.cities) {
      if (c.isCapital && c.ownerId) capByKingdom[c.ownerId] = this.hexToPixel(c.q, c.r)
    }
    for (const tr of this.state.treaties) {
      if (tr.kind === 'none') continue
      const p1 = capByKingdom[tr.a]
      const p2 = capByKingdom[tr.b]
      if (!p1 || !p2) continue

      const mx = (p1.x + p2.x) / 2
      const my = (p1.y + p2.y) / 2 - 36
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(p1.x, p1.y)
      ctx.quadraticCurveTo(mx, my, p2.x, p2.y)

      if (tr.kind === 'war') {
        ctx.strokeStyle = `rgba(239, 68, 68, ${this.crownLens ? 0.85 : 0.48})`
        ctx.setLineDash([7, 6])
        ctx.lineDashOffset = -t * 28
        ctx.lineWidth = this.crownLens ? 2.6 : 1.7
      } else if (tr.kind === 'alliance') {
        ctx.strokeStyle = `rgba(52, 211, 153, ${this.crownLens ? 0.9 : 0.45})`
        ctx.lineWidth = this.crownLens ? 3.2 : 2.0
      } else if (tr.kind === 'trade_pact') {
        ctx.strokeStyle = `rgba(247, 217, 139, ${this.crownLens ? 0.85 : 0.42})`
        ctx.setLineDash([4, 4])
        ctx.lineDashOffset = -t * 16
        ctx.lineWidth = this.crownLens ? 2.5 : 1.6
      } else {
        ctx.strokeStyle = `rgba(147, 197, 253, ${this.crownLens ? 0.65 : 0.25})`
        ctx.lineWidth = 1.4
      }
      ctx.stroke()
      ctx.restore()
    }
  }

  _drawCaravans(ctx, t) {
    const recent = (this.state.caravans || []).slice(-5)
    for (let i = 0; i < recent.length; i++) {
      const car = recent[i]
      const p1 = this.hexToPixel(car.fromQ, car.fromR)
      const p2 = this.hexToPixel(car.toQ, car.toR)
      if (this.crownLens) {
        ctx.save()
        ctx.strokeStyle = 'rgba(247, 217, 139, 0.38)'
        ctx.lineWidth = 1.4
        ctx.beginPath()
        ctx.moveTo(p1.x, p1.y)
        ctx.lineTo(p2.x, p2.y)
        ctx.stroke()
        ctx.restore()
      }
      const prog = (t * 0.26 + i * 0.31) % 1
      const cx = p1.x + (p2.x - p1.x) * prog
      const cy = p1.y + (p2.y - p1.y) * prog
      ctx.fillStyle = '#f7d98b'
      ctx.beginPath()
      ctx.arc(cx, cy, 4.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#13261f'
      ctx.lineWidth = 1.2
      ctx.stroke()
    }
  }

  _drawCrownLensOverlay(ctx, t) {
    const latestByKingdom = {}
    for (const d of this.state.decisions || []) {
      if (!latestByKingdom[d.kingdomId]) latestByKingdom[d.kingdomId] = d
    }

    // Glowing Violet Secret Back-Channel Pact arcs & pincer indicators (for player's own or scouted pacts!)
    const capByKingdom = {}
    for (const c of this.state.cities) {
      if (c.isCapital && c.ownerId) capByKingdom[c.ownerId] = this.hexToPixel(c.q, c.r)
    }
    const secretPacts = this.state.secretPacts || []
    for (let i = 0; i < secretPacts.length; i++) {
      const pact = secretPacts[i]
      const [aId, bId] = pact.parties || []
      const p1 = capByKingdom[aId]
      const p2 = capByKingdom[bId]
      const pTarget = capByKingdom[pact.targetId]
      if (!p1 || !p2) continue

      const pulse = 0.65 + 0.35 * Math.sin(t * 3.6 + i)
      const mx = (p1.x + p2.x) / 2
      const my = (p1.y + p2.y) / 2 - 54

      ctx.save()
      ctx.shadowColor = 'rgba(192, 132, 252, 0.95)'
      ctx.shadowBlur = 14
      // Outer glowing violet arc between conspirators
      ctx.strokeStyle = `rgba(168, 85, 247, ${0.42 + 0.35 * pulse})`
      ctx.lineWidth = 4.6
      ctx.beginPath()
      ctx.moveTo(p1.x, p1.y)
      ctx.quadraticCurveTo(mx, my, p2.x, p2.y)
      ctx.stroke()

      // Animated dashed lavender inner thread
      ctx.strokeStyle = `rgba(233, 213, 255, ${0.75 + 0.25 * pulse})`
      ctx.lineWidth = 1.9
      ctx.setLineDash([6, 5])
      ctx.lineDashOffset = -t * 24
      ctx.beginPath()
      ctx.moveTo(p1.x, p1.y)
      ctx.quadraticCurveTo(mx, my, p2.x, p2.y)
      ctx.stroke()

      // Dashed violet pincer vector pointing at target capital
      if (pTarget) {
        const crestX = (p1.x + 2 * mx + p2.x) / 4
        const crestY = (p1.y + 2 * my + p2.y) / 4
        ctx.strokeStyle = `rgba(216, 180, 254, ${0.55 + 0.25 * pulse})`
        ctx.lineWidth = 1.6
        ctx.setLineDash([3, 4])
        ctx.lineDashOffset = -t * 18
        ctx.beginPath()
        ctx.moveTo(crestX, crestY)
        ctx.lineTo(pTarget.x, pTarget.y)
        ctx.stroke()
        ctx.setLineDash([])

        // Pulsing violet target reticle around target capital
        ctx.strokeStyle = `rgba(192, 132, 252, ${0.65 + 0.3 * pulse})`
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(pTarget.x, pTarget.y, this.hexSize * (0.64 + 0.06 * pulse), 0, Math.PI * 2)
        ctx.stroke()
      }

      // Floating Violet Secret Pact medallion pill at arc crest
      ctx.setLineDash([])
      ctx.shadowBlur = 10
      const crestX = (p1.x + 2 * mx + p2.x) / 4
      const crestY = (p1.y + 2 * my + p2.y) / 4 - 4
      const targetName = this.state.meta?.[pact.targetId]?.name?.split(' ')[0] || pact.targetId
      const pillText = pact.discoveredByIntel
        ? `👁 UNCOVERED PLOT → ${targetName}`
        : `🗝 SECRET PACT → ${targetName}`
      ctx.font = '700 10px sans-serif'
      const tw = ctx.measureText(pillText).width
      ctx.fillStyle = 'rgba(34, 15, 58, 0.94)'
      ctx.fillRect(crestX - tw / 2 - 8, crestY - 9, tw + 16, 18)
      ctx.strokeStyle = '#d8b4fe'
      ctx.lineWidth = 1.5
      ctx.strokeRect(crestX - tw / 2 - 8, crestY - 9, tw + 16, 18)
      ctx.fillStyle = '#f3e8ff'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(pillText, crestX, crestY)
      ctx.restore()
    }

    // Highlight passes about to freeze when Winter is approaching (Autumn/Winter)
    const wf = this.state?.analytics?.winterForecast
    if (wf && wf.seasonsUntilWinter <= 1) {
      for (const pass of wf.frozenPasses || []) {
        const { x, y } = this.hexToPixel(pass.q, pass.r)
        ctx.save()
        ctx.strokeStyle = pass.currentlyFrozen ? 'rgba(186, 230, 253, 0.9)' : 'rgba(147, 197, 253, 0.65)'
        ctx.lineWidth = 2
        ctx.setLineDash([3, 3])
        this._hexPath(ctx, x, y, this.hexSize * 0.86)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.fillStyle = '#e0f2fe'
        ctx.font = '700 10px sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText(pass.currentlyFrozen ? '❄ FROZEN' : '❄ FREEZE NEXT', x, y - this.hexSize * 0.55)
        ctx.restore()
      }
    }

    for (const c of this.state.cities) {
      if (!c.isCapital || !c.ownerId) continue
      const dec = latestByKingdom[c.ownerId]
      const loop = this.state.codingLoops?.[c.ownerId]
      if (!dec && !loop) continue
      const { x, y } = this.hexToPixel(c.q, c.r)
      const verTag = loop ? `v${loop.version}` : ''
      let text = ''
      if (loop?.active) {
        text = `⚒ ${loop.stage === 'verifying' ? 'verifying' : 'coding'} ${verTag}...`
      } else if (dec) {
        const topProb = dec.probabilities?.find((p) => p.value === dec.chosen)?.probability
        const pct = topProb ? `${Math.round(topProb * 100)}%` : 'decided'
        text = `✦ ${dec.chosen.replace(/_/g, ' ')} (${pct})${verTag ? ' · ' + verTag : ''}`
      } else {
        text = `⚒ Doctrine ${verTag}`
      }
      ctx.font = '700 10.5px sans-serif'
      const tw = ctx.measureText(text).width
      const bx = x - tw / 2 - 7
      const by = y - this.hexSize * 1.18 - Math.sin(t * 2.5) * 2
      ctx.fillStyle = loop?.active ? 'rgba(30, 48, 28, 0.95)' : 'rgba(9, 24, 20, 0.92)'
      ctx.fillRect(bx, by, tw + 14, 18)
      ctx.strokeStyle = loop?.active ? '#fde047' : this.state.meta[c.ownerId]?.color || '#f7d98b'
      ctx.lineWidth = loop?.active ? 1.8 : 1.4
      ctx.strokeRect(bx, by, tw + 14, 18)
      ctx.fillStyle = loop?.active ? '#fef08a' : '#f5ebd2'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(text, x, by + 9)
    }
  }
}
