// High-DPI Cyber-Colosseum Canvas 2D Renderer + Procedural Web Audio SFX Engine.
// Zero external dependencies. Supports persistent scorch decals, shattered pillar debris,
// Blink Dash afterimage ghosts, Cloak predator shimmer, Phase Reflector prism arcs,
// Warp Portal vortex rings, Sweeping Plasma Beams, Overtime Storm ring, Energy Conduits
// + Chain-Lightning arcs, Proximity Mines, Auto-Turrets, Tactical Kill Heatmap,
// Live Bot Speech Micro-Barks, and 0.35x Slow-Motion Dramatic Zoom on Final Kills.

const W = 960
const H = 600
const MAX_PARTICLES = 320
const MAX_BEAMS = 32
const MAX_RINGS = 48
const MAX_FLOATERS = 36
const MAX_GHOSTS = 40
const MAX_LIGHTNINGS = 16

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function compactInPlace(arr, fxDt) {
  let write = 0
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i]
    item.life -= fxDt
    if (item.life > 0) {
      if (write !== i) arr[write] = item
      write++
    }
  }
  arr.length = write
}

const THEME_PALETTES = {
  cyber: { core: '#0d1a33', mid: '#070d1e', edge: '#030610', grid: 'rgba(56, 189, 248, 0.068)', rail: 'rgba(56, 189, 248, 0.28)' },
  crimson: { core: '#260c19', mid: '#120710', edge: '#070308', grid: 'rgba(251, 55, 105, 0.075)', rail: 'rgba(251, 55, 105, 0.32)' },
  volt: { core: '#0b2234', mid: '#061321', edge: '#020810', grid: 'rgba(56, 224, 248, 0.085)', rail: 'rgba(103, 232, 249, 0.34)' },
  void: { core: '#190f33', mid: '#0b071d', edge: '#04030c', grid: 'rgba(168, 85, 247, 0.08)', rail: 'rgba(168, 85, 247, 0.34)' },
  solar: { core: '#27190a', mid: '#130c06', edge: '#080502', grid: 'rgba(245, 158, 11, 0.072)', rail: 'rgba(251, 191, 36, 0.3)' },
}

const SFX_PREF_KEY = 'circuit-arena:sfx'

export class SoundEngine {
  constructor() {
    this.enabled = true
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(SFX_PREF_KEY) : null
      if (saved !== null) this.enabled = saved !== '0' && saved !== 'false'
    } catch {}
    this.ctx = null
    if (typeof window !== 'undefined') {
      const unlock = () => {
        if (this.enabled) this._ensure()
      }
      window.addEventListener('pointerdown', unlock, { passive: true })
      window.addEventListener('keydown', unlock, { passive: true })
    }
  }

  toggle() {
    this.enabled = !this.enabled
    try {
      localStorage.setItem(SFX_PREF_KEY, this.enabled ? '1' : '0')
    } catch {}
    if (this.enabled) {
      this._ensure()
      this.play('hotswap')
    } else if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {})
    }
    return this.enabled
  }

  _ensure() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || window.webkitAudioContext
      if (AC) this.ctx = new AC()
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {})
    }
  }

  play(kind) {
    if (!this.enabled) return
    this._ensure()
    if (!this.ctx) return
    const ctx = this.ctx
    const now = ctx.currentTime

    const tone = (type, f0, f1, dur, gainPeak = 0.08, delay = 0) => {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(f0, now + delay)
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, f1), now + delay + dur)
      g.gain.setValueAtTime(0.0001, now + delay)
      g.gain.linearRampToValueAtTime(gainPeak, now + delay + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur)
      osc.connect(g)
      g.connect(ctx.destination)
      osc.start(now + delay)
      osc.stop(now + delay + dur + 0.02)
    }

    switch (kind) {
      case 'plasma':
        tone('sawtooth', 760, 260, 0.075, 0.03)
        break
      case 'scatter':
        tone('triangle', 220, 65, 0.11, 0.05)
        break
      case 'rail':
        tone('sawtooth', 1420, 280, 0.16, 0.048)
        tone('sine', 440, 120, 0.14, 0.032)
        break
      case 'dash':
        tone('sine', 380, 1180, 0.14, 0.042)
        break
      case 'shield':
        tone('sine', 240, 520, 0.24, 0.048)
        tone('triangle', 360, 480, 0.22, 0.028, 0.03)
        break
      case 'heal':
        tone('sine', 520, 780, 0.16, 0.042)
        tone('sine', 780, 1040, 0.16, 0.038, 0.07)
        break
      case 'emp':
        tone('sawtooth', 980, 140, 0.28, 0.055)
        tone('square', 640, 180, 0.22, 0.028, 0.02)
        break
      case 'cloak':
        tone('sine', 680, 190, 0.24, 0.045)
        tone('triangle', 920, 320, 0.18, 0.025, 0.04)
        break
      case 'reflect':
        tone('triangle', 880, 1760, 0.14, 0.055)
        tone('sine', 1320, 2100, 0.11, 0.04, 0.03)
        break
      case 'ricochet':
        tone('triangle', 1280, 2240, 0.12, 0.055)
        tone('sine', 1880, 960, 0.15, 0.04, 0.025)
        break
      case 'crossfire':
        tone('triangle', 587, 880, 0.11, 0.045)
        tone('sine', 880, 1320, 0.13, 0.04, 0.04)
        break
      case 'mine_drop':
        tone('triangle', 320, 520, 0.1, 0.04)
        break
      case 'mine_blast':
        tone('sawtooth', 260, 48, 0.34, 0.095)
        tone('square', 720, 140, 0.22, 0.04, 0.02)
        break
      case 'turret_deploy':
        tone('square', 280, 620, 0.12, 0.035)
        tone('triangle', 540, 820, 0.12, 0.035, 0.07)
        break
      case 'portal_warp':
        tone('sine', 260, 1280, 0.2, 0.055)
        tone('sine', 1280, 420, 0.18, 0.04, 0.08)
        break
      case 'chain_lightning':
        tone('sawtooth', 1600, 240, 0.24, 0.075)
        tone('square', 1120, 180, 0.2, 0.045, 0.05)
        tone('sawtooth', 1420, 310, 0.18, 0.05, 0.1)
        break
      case 'pillar_shatter':
        tone('sawtooth', 180, 42, 0.28, 0.08)
        break
      case 'explosion':
        tone('sawtooth', 140, 32, 0.38, 0.105)
        tone('triangle', 95, 28, 0.42, 0.085, 0.02)
        break
      case 'final_kill':
        tone('sawtooth', 160, 26, 0.68, 0.13)
        tone('sine', 440, 110, 0.55, 0.07, 0.04)
        break
      case 'hotswap':
        tone('triangle', 523, 659, 0.1, 0.048, 0)
        tone('triangle', 659, 784, 0.1, 0.048, 0.07)
        tone('triangle', 784, 1046, 0.16, 0.052, 0.14)
        break
      case 'win':
        tone('triangle', 440, 554, 0.14, 0.055, 0)
        tone('triangle', 554, 659, 0.14, 0.055, 0.11)
        tone('triangle', 659, 880, 0.28, 0.065, 0.22)
        break
      default:
        break
    }
  }
}

export class ArenaRenderer {
  constructor(canvas, { sound, onSelectBot } = {}) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.sound = sound
    this.onSelectBot = onSelectBot
    this.showOverlay = true
    this.showHeatmap = false
    this.selectedBotId = null
    this.hoveredBotId = null

    this.snapshot = null
    this.lastSnapAt = performance.now()
    this.lastRoundKey = ''
    this.lastTick = -1
    this.currentTheme = 'cyber'
    this.smoothBots = new Map()
    // Pre-allocated fixed-size particle pool (zero GC spikes over long multi-round runs)
    this.particlePool = Array.from({ length: MAX_PARTICLES }, () => ({
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      color: '#ffffff',
      life: 0,
      maxLife: 1,
      size: 2,
    }))
    this.particleCount = 0
    this.beams = []
    this.rings = []
    this.floaters = []
    this.barks = []
    this.ghosts = []
    this.lightnings = []
    this.ricochetTrails = []
    this.crossfireFlashes = []
    this.scorches = []
    this.debris = []
    this.trails = new Map()
    this.banner = null // { kind: 'round'|'ko', title, sub, accent, accent2, life, maxLife }
    this.shake = 0
    this.time = 0
    this.finalKillCam = null // { x, y, timer, duration, killerName, victimName }

    this._bgCanvas = this._buildHexFloor('cyber')
    this._bindEvents()
    this._resize()
    window.addEventListener('resize', () => this._resize())
  }

  _resize() {
    const rect = this.canvas.getBoundingClientRect()
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr))
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr))
  }

  _canvasToArena(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect()
    return {
      x: ((clientX - rect.left) / rect.width) * W,
      y: ((clientY - rect.top) / rect.height) * H,
    }
  }

  _bindEvents() {
    this.canvas.addEventListener('mousemove', (e) => {
      if (!this.snapshot) return
      const pt = this._canvasToArena(e.clientX, e.clientY)
      let hit = null
      for (const b of this.snapshot.bots) {
        if (Math.hypot(b.x - pt.x, b.y - pt.y) <= b.radius + 12) {
          hit = b.id
          break
        }
      }
      this.hoveredBotId = hit
      this.canvas.style.cursor = hit ? 'pointer' : 'crosshair'
    })
    this.canvas.addEventListener('click', (e) => {
      if (!this.snapshot) return
      const pt = this._canvasToArena(e.clientX, e.clientY)
      for (const b of this.snapshot.bots) {
        if (Math.hypot(b.x - pt.x, b.y - pt.y) <= b.radius + 14) {
          this.selectedBotId = b.id
          this.onSelectBot?.(b.id)
          return
        }
      }
    })
  }

  _buildHexFloor(themeName = 'cyber') {
    const pal = THEME_PALETTES[themeName] || THEME_PALETTES.cyber
    const off = document.createElement('canvas')
    off.width = W
    off.height = H
    const c = off.getContext('2d')

    const grad = c.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, 560)
    grad.addColorStop(0, pal.core)
    grad.addColorStop(0.55, pal.mid)
    grad.addColorStop(1, pal.edge)
    c.fillStyle = grad
    c.fillRect(0, 0, W, H)

    const r = 28
    const dx = r * 1.5
    const dy = r * Math.sqrt(3)
    c.strokeStyle = pal.grid
    c.lineWidth = 1
    for (let col = -1; col < W / dx + 2; col++) {
      for (let row = -1; row < H / dy + 2; row++) {
        const cx = col * dx
        const cy = row * dy + (col % 2 ? dy / 2 : 0)
        c.beginPath()
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 3) * i
          const px = cx + Math.cos(a) * r
          const py = cy + Math.sin(a) * r
          if (i === 0) c.moveTo(px, py)
          else c.lineTo(px, py)
        }
        c.closePath()
        c.stroke()
      }
    }

    c.strokeStyle = 'rgba(148, 163, 184, 0.12)'
    c.setLineDash([6, 8])
    c.beginPath()
    c.moveTo(W / 2, 16)
    c.lineTo(W / 2, H - 16)
    c.stroke()
    c.setLineDash([])

    const blueGlow = c.createRadialGradient(110, H / 2, 10, 110, H / 2, 190)
    blueGlow.addColorStop(0, 'rgba(34, 211, 238, 0.14)')
    blueGlow.addColorStop(1, 'rgba(34, 211, 238, 0)')
    c.fillStyle = blueGlow
    c.fillRect(0, 0, 320, H)

    const redGlow = c.createRadialGradient(W - 110, H / 2, 10, W - 110, H / 2, 190)
    redGlow.addColorStop(0, 'rgba(251, 55, 105, 0.14)')
    redGlow.addColorStop(1, 'rgba(251, 55, 105, 0)')
    c.fillStyle = redGlow
    c.fillRect(W - 320, 0, 320, H)

    c.strokeStyle = pal.rail
    c.lineWidth = 2
    c.strokeRect(10, 10, W - 20, H - 20)

    return off
  }

  _clearMatchDecals() {
    this.particleCount = 0
    this.beams.length = 0
    this.rings.length = 0
    this.floaters.length = 0
    this.scorches.length = 0
    this.debris.length = 0
    this.ghosts.length = 0
    this.lightnings.length = 0
    this.ricochetTrails.length = 0
    this.crossfireFlashes.length = 0
    this.barks.length = 0
    this.finalKillCam = null
    this.banner = null
  }

  _showBanner({ kind, title, sub, accent, accent2, duration = 2.1 }) {
    this.banner = {
      kind,
      title,
      sub,
      accent,
      accent2: accent2 || accent,
      life: duration,
      maxLife: duration,
    }
  }

  _addScorch(x, y, radius, tint = 'rgba(15, 23, 42, 0.65)', ember = 'rgba(251, 146, 60, 0.25)') {
    this.scorches.push({ x, y, radius, tint, ember, rot: Math.random() * Math.PI * 2 })
    if (this.scorches.length > 95) this.scorches.shift()
  }

  _addPillarDebris(x, y) {
    const shards = []
    for (let i = 0; i < 11; i++) {
      const ang = (Math.PI * 2 * i) / 11 + (Math.random() - 0.5) * 0.45
      const dist = 10 + Math.random() * 28
      shards.push({
        x: x + Math.cos(ang) * dist,
        y: y + Math.sin(ang) * dist,
        w: 4 + Math.random() * 7,
        h: 3 + Math.random() * 5,
        rot: Math.random() * Math.PI,
        glow: Math.random() > 0.55,
      })
    }
    this.debris.push({ x, y, shards })
    if (this.debris.length > 16) this.debris.shift()
  }

  ingestSnapshot(snap) {
    const theme = snap.arena?.theme || 'cyber'
    if (theme !== this.currentTheme) {
      this.currentTheme = theme
      this._bgCanvas = this._buildHexFloor(theme)
    }
    const roundKey = `${snap.round}:${snap.arena?.id}`
    const isFreshRound = roundKey !== this.lastRoundKey || snap.tick < this.lastTick - 5
    if (isFreshRound) {
      this.lastRoundKey = roundKey
      this._clearMatchDecals()
      this.trails.clear()
      this.smoothBots.clear()
      if (snap.phase !== 'ended') {
        this._showBanner({
          kind: 'round',
          title: `ROUND ${snap.round} · LIVE`,
          sub: `${(snap.arena?.name || 'COLOSSEUM').toUpperCase()} · TIER ${snap.tier} ${(snap.tierName || '').toUpperCase()}`,
          accent: '#22d3ee',
          accent2: '#fb3769',
          duration: 2.35,
        })
      }
    }
    this.lastTick = snap.tick
    this.lastSnapAt = performance.now()
    this.snapshot = snap

    for (const b of snap.bots) {
      if (!this.smoothBots.has(b.id)) {
        this.smoothBots.set(b.id, { x: b.x, y: b.y, angle: b.angle })
      }
    }
    if (Array.isArray(snap.fx)) {
      for (const ev of snap.fx) this._ingestFx(ev)
    }
  }

  _spawnParticles(x, y, color, count, speed = 130, life = 0.45, size = 2.6) {
    for (let i = 0; i < count; i++) {
      let slot
      if (this.particleCount < MAX_PARTICLES) {
        slot = this.particlePool[this.particleCount++]
      } else {
        // Evict oldest-looking slot in O(1) without allocating
        slot = this.particlePool[i % MAX_PARTICLES]
      }
      const ang = Math.random() * Math.PI * 2
      const sp = (0.3 + Math.random() * 0.9) * speed
      slot.x = x
      slot.y = y
      slot.vx = Math.cos(ang) * sp
      slot.vy = Math.sin(ang) * sp
      slot.color = color
      slot.life = life
      slot.maxLife = life
      slot.size = size * (0.6 + Math.random() * 0.8)
    }
  }

  _ingestFx(ev) {
    const teamColor = ev.team === 'blue' ? '#22d3ee' : '#fb3769'
    switch (ev.kind) {
      case 'shot':
        this._spawnParticles(ev.x, ev.y, ev.ambushCrit ? '#e879f9' : ev.overcharged ? '#fbbf24' : teamColor, ev.weapon === 'scatter' ? 6 : 3, 95, 0.18, 2.2)
        if (!ev.turret) this.sound?.play(ev.weapon)
        break
      case 'hit':
        this._spawnParticles(ev.x, ev.y, ev.bankShot ? '#fde047' : ev.crit ? '#f0abfc' : ev.weapon === 'emp' ? '#a78bfa' : '#fde047', ev.crit || ev.bankShot ? 14 : 7, 130, 0.3, 2.4)
        if (ev.damage >= 16 || ev.weapon === 'rail' || ev.weapon === 'beam') {
          this._addScorch(ev.x, ev.y, ev.weapon === 'rail' ? 11 : 7, 'rgba(6, 10, 22, 0.52)', 'rgba(251, 146, 60, 0.22)')
        }
        this.floaters.push({
          x: ev.x + (Math.random() - 0.5) * 14,
          y: ev.y - 16,
          text: ev.crit ? `CRIT -${ev.damage}!` : `-${ev.damage}`,
          color: ev.bankShot ? '#fde047' : ev.piercedShield ? '#f0abfc' : ev.crit ? '#f0abfc' : '#fef08a',
          life: ev.crit || ev.bankShot ? 0.95 : 0.65,
          maxLife: ev.crit || ev.bankShot ? 0.95 : 0.65,
        })
        break
      case 'ricochet':
        this.rings.push({ x: ev.bounceX, y: ev.bounceY, r: 5, maxR: 34, color: '#fde047', life: 0.34, maxLife: 0.34, width: 3 })
        this._spawnParticles(ev.bounceX, ev.bounceY, '#fde047', 12, 165, 0.34, 2.5)
        this._spawnParticles(ev.bounceX, ev.bounceY, '#ffffff', 6, 120, 0.24, 2.0)
        this.ricochetTrails.push({
          fromX: ev.fromX,
          fromY: ev.fromY,
          bounceX: ev.bounceX,
          bounceY: ev.bounceY,
          toX: null,
          toY: null,
          hit: false,
          life: 0.72,
          maxLife: 0.72,
        })
        if (this.ricochetTrails.length > 18) this.ricochetTrails.shift()
        this.sound?.play('ricochet')
        break
      case 'bank_shot_hit':
        this.shake = Math.max(this.shake, 4.5)
        this.rings.push({ x: ev.bounceX, y: ev.bounceY, r: 8, maxR: 44, color: '#fbbf24', life: 0.45, maxLife: 0.45, width: 3.2 })
        this.rings.push({ x: ev.toX, y: ev.toY, r: 10, maxR: 54, color: '#fde047', life: 0.48, maxLife: 0.48, width: 3.4 })
        this._spawnParticles(ev.bounceX, ev.bounceY, '#fbbf24', 14, 175, 0.4, 2.6)
        this._spawnParticles(ev.toX, ev.toY, '#fde047', 16, 190, 0.42, 2.8)
        this.ricochetTrails.push({
          fromX: ev.fromX,
          fromY: ev.fromY,
          bounceX: ev.bounceX,
          bounceY: ev.bounceY,
          toX: ev.toX,
          toY: ev.toY,
          hit: true,
          life: 1.05,
          maxLife: 1.05,
        })
        if (this.ricochetTrails.length > 18) this.ricochetTrails.shift()
        this.floaters.push({ x: ev.toX, y: ev.toY - 30, text: '★ BANK SHOT +25%!', color: '#fde047', life: 1.25, maxLife: 1.25 })
        break
      case 'crossfire_break':
        this.crossfireFlashes.push({
          ax: ev.ax,
          ay: ev.ay,
          bx: ev.bx,
          by: ev.by,
          tx: ev.tx,
          ty: ev.ty,
          team: ev.team,
          angleDeg: ev.angleDeg,
          piercedShield: Boolean(ev.piercedShield),
          life: 0.65,
          maxLife: 0.65,
        })
        if (this.crossfireFlashes.length > 12) this.crossfireFlashes.shift()
        this.rings.push({ x: ev.tx, y: ev.ty, r: 12, maxR: 48, color: ev.piercedShield ? '#f0abfc' : '#34d399', life: 0.36, maxLife: 0.36, width: 3 })
        this.floaters.push({
          x: ev.tx,
          y: ev.ty - 32,
          text: ev.piercedShield ? `⚡ SHIELD PIERCE +20% (${Math.round(ev.angleDeg)}°)` : `⚡ CROSSFIRE +20% (${Math.round(ev.angleDeg)}°)`,
          color: ev.piercedShield ? '#f0abfc' : '#6ee7b7',
          life: 1.05,
          maxLife: 1.05,
        })
        this.sound?.play('crossfire')
        break
      case 'shield_block':
        this.rings.push({ x: ev.x, y: ev.y, r: 22, maxR: 34, color: '#67e8f9', life: 0.22, maxLife: 0.22, width: 2 })
        break
      case 'shield':
        this.rings.push({ x: ev.x, y: ev.y, r: 16, maxR: 54, color: teamColor, life: 0.45, maxLife: 0.45, width: 3 })
        this.floaters.push({ x: ev.x, y: ev.y - 24, text: 'SHIELD WALL', color: '#67e8f9', life: 0.9, maxLife: 0.9 })
        this.sound?.play('shield')
        break
      case 'dash': {
        this.beams.push({ x1: ev.fromX, y1: ev.fromY, x2: ev.toX, y2: ev.toY, color: teamColor, width: 9, life: 0.36, maxLife: 0.36 })
        // Spawn glowing afterimage ghost silhouettes along the dash trajectory!
        const steps = 6
        for (let i = 0; i < steps; i++) {
          const frac = i / steps
          this.ghosts.push({
            x: ev.fromX + (ev.toX - ev.fromX) * frac,
            y: ev.fromY + (ev.toY - ev.fromY) * frac,
            angle: ev.angle ?? Math.atan2(ev.toY - ev.fromY, ev.toX - ev.fromX),
            role: ev.role || 'striker',
            color: teamColor,
            life: 0.24 + frac * 0.24,
            maxLife: 0.48,
          })
        }
        this._spawnParticles(ev.fromX, ev.fromY, teamColor, 10, 90, 0.3, 2.5)
        this._spawnParticles(ev.toX, ev.toY, '#ffffff', 10, 120, 0.32, 2.5)
        this.sound?.play('dash')
        break
      }
      case 'cloak':
        this.rings.push({ x: ev.x, y: ev.y, r: 10, maxR: 48, color: '#c084fc', life: 0.42, maxLife: 0.42, width: 2.5 })
        this._spawnParticles(ev.x, ev.y, '#e879f9', 14, 110, 0.38, 2.4)
        this.floaters.push({ x: ev.x, y: ev.y - 24, text: 'PHASE CLOAK', color: '#e879f9', life: 0.9, maxLife: 0.9 })
        this.sound?.play('cloak')
        break
      case 'ambush_crit':
        this.rings.push({ x: ev.x, y: ev.y, r: 10, maxR: 58, color: '#f0abfc', life: 0.38, maxLife: 0.38, width: 3.5 })
        this.floaters.push({ x: ev.x, y: ev.y - 26, text: 'AMBUSH CRIT!', color: '#f0abfc', life: 1.0, maxLife: 1.0 })
        break
      case 'mine_drop':
        this.beams.push({ x1: ev.fromX, y1: ev.fromY, x2: ev.x, y2: ev.y, color: '#f59e0b', width: 3, life: 0.22, maxLife: 0.22 })
        this.rings.push({ x: ev.x, y: ev.y, r: 6, maxR: 28, color: '#fbbf24', life: 0.3, maxLife: 0.3, width: 2 })
        this.sound?.play('mine_drop')
        break
      case 'mine_blast':
        this.shake = Math.max(this.shake, 7)
        this._addScorch(ev.x, ev.y, 26, 'rgba(12, 8, 24, 0.72)', 'rgba(168, 85, 247, 0.38)')
        this.rings.push({ x: ev.x, y: ev.y, r: 10, maxR: ev.radius || 82, color: '#a855f7', life: 0.48, maxLife: 0.48, width: 4 })
        this._spawnParticles(ev.x, ev.y, '#c084fc', 22, 200, 0.55, 3.2)
        this._spawnParticles(ev.x, ev.y, '#fde047', 12, 160, 0.4, 2.6)
        this.floaters.push({ x: ev.x, y: ev.y - 20, text: 'MINE BLAST!', color: '#e9d5ff', life: 0.95, maxLife: 0.95 })
        this.sound?.play('mine_blast')
        break
      case 'turret_deploy':
        this.rings.push({ x: ev.x, y: ev.y, r: 8, maxR: 38, color: teamColor, life: 0.4, maxLife: 0.4, width: 2.5 })
        this.floaters.push({ x: ev.x, y: ev.y - 22, text: 'TURRET ONLINE', color: teamColor, life: 0.95, maxLife: 0.95 })
        this.sound?.play('turret_deploy')
        break
      case 'reflect_up':
        this.rings.push({ x: ev.x, y: ev.y, r: 14, maxR: 46, color: '#fde047', life: 0.36, maxLife: 0.36, width: 3 })
        this.floaters.push({ x: ev.x, y: ev.y - 24, text: 'REFLECTOR UP!', color: '#fef08a', life: 0.85, maxLife: 0.85 })
        this.sound?.play('reflect')
        break
      case 'reflect_bounce':
        this.rings.push({ x: ev.x, y: ev.y, r: 16, maxR: 52, color: '#fde047', life: 0.3, maxLife: 0.3, width: 3.5 })
        this._spawnParticles(ev.x, ev.y, '#fef08a', 12, 170, 0.3, 2.5)
        this.floaters.push({ x: ev.x, y: ev.y - 24, text: 'REFLECTED!', color: '#fef08a', life: 0.85, maxLife: 0.85 })
        this.sound?.play('reflect')
        break
      case 'portal_warp':
        this.rings.push({ x: ev.fromX, y: ev.fromY, r: 8, maxR: 56, color: ev.color || '#a855f7', life: 0.5, maxLife: 0.5, width: 3.5 })
        this.rings.push({ x: ev.toX, y: ev.toY, r: 44, maxR: 12, color: ev.color || '#a855f7', life: 0.45, maxLife: 0.45, width: 3.5 })
        this._spawnParticles(ev.fromX, ev.fromY, ev.color || '#a855f7', 16, 130, 0.42, 2.8)
        this._spawnParticles(ev.toX, ev.toY, '#ffffff', 16, 150, 0.42, 2.8)
        this.sound?.play('portal_warp')
        break
      case 'chain_lightning':
        this.shake = Math.max(this.shake, 8)
        this._addScorch(ev.x, ev.y, 24, 'rgba(6, 18, 36, 0.7)', 'rgba(56, 189, 248, 0.42)')
        this.rings.push({ x: ev.x, y: ev.y, r: 14, maxR: 130, color: '#38bdf8', life: 0.55, maxLife: 0.55, width: 3.8 })
        this._spawnParticles(ev.x, ev.y, '#7dd3fc', 26, 220, 0.58, 3.2)
        if (Array.isArray(ev.points) && ev.points.length >= 2) {
          this.lightnings.push({ points: ev.points, color: '#38bdf8', life: 0.52, maxLife: 0.52 })
        }
        this.floaters.push({ x: ev.x, y: ev.y - 26, text: `CHAIN LIGHTNING (${ev.hits})!`, color: '#7dd3fc', life: 1.2, maxLife: 1.2 })
        this.sound?.play('chain_lightning')
        break
      case 'beam_burn':
        this._addScorch(ev.x, ev.y, 12, 'rgba(28, 4, 12, 0.6)', 'rgba(251, 55, 105, 0.4)')
        this._spawnParticles(ev.x, ev.y, '#fb3769', 8, 120, 0.28, 2.4)
        break
      case 'heal':
        this.beams.push({ x1: ev.fromX, y1: ev.fromY, x2: ev.toX, y2: ev.toY, color: '#34d399', width: 6, life: 0.45, maxLife: 0.45 })
        this.rings.push({ x: ev.toX, y: ev.toY, r: 12, maxR: 42, color: '#34d399', life: 0.45, maxLife: 0.45, width: 2.5 })
        this.floaters.push({ x: ev.toX, y: ev.toY - 22, text: `+${ev.amount} HP`, color: '#6ee7b7', life: 0.85, maxLife: 0.85 })
        this.sound?.play('heal')
        break
      case 'emp':
        this.beams.push({ x1: ev.fromX, y1: ev.fromY, x2: ev.x, y2: ev.y, color: '#a78bfa', width: 5, life: 0.35, maxLife: 0.35 })
        this.rings.push({ x: ev.x, y: ev.y, r: 10, maxR: 72, color: '#a78bfa', life: 0.52, maxLife: 0.52, width: 3.5 })
        this._spawnParticles(ev.x, ev.y, '#c4b5fd', 16, 150, 0.42, 2.8)
        this.floaters.push({ x: ev.x, y: ev.y - 26, text: 'EMP SNARE!', color: '#ddd6fe', life: 0.95, maxLife: 0.95 })
        this.sound?.play('emp')
        break
      case 'pillar_hit':
        this._spawnParticles(ev.x, ev.y, '#94a3b8', 6, 100, 0.25, 2.2)
        break
      case 'pillar_shatter':
        this.shake = Math.max(this.shake, 7)
        this._addPillarDebris(ev.x, ev.y)
        this._addScorch(ev.x, ev.y, 26, 'rgba(8, 15, 32, 0.65)', 'rgba(56, 189, 248, 0.28)')
        this.rings.push({ x: ev.x, y: ev.y, r: 18, maxR: 86, color: '#38bdf8', life: 0.55, maxLife: 0.55, width: 4 })
        this._spawnParticles(ev.x, ev.y, '#38bdf8', 24, 190, 0.65, 3.6)
        this._spawnParticles(ev.x, ev.y, '#cbd5e1', 16, 150, 0.7, 3.2)
        this.floaters.push({ x: ev.x, y: ev.y - 22, text: 'COVER SHATTERED!', color: '#7dd3fc', life: 1.15, maxLife: 1.15 })
        this.sound?.play('pillar_shatter')
        break
      case 'explosion':
        this.shake = Math.max(this.shake, ev.finalKill ? 16 : 11)
        this._addScorch(ev.x, ev.y, ev.finalKill ? 38 : 28, 'rgba(4, 6, 16, 0.78)', 'rgba(251, 113, 133, 0.35)')
        this.rings.push({ x: ev.x, y: ev.y, r: 12, maxR: ev.finalKill ? 140 : 98, color: teamColor, life: ev.finalKill ? 0.95 : 0.6, maxLife: ev.finalKill ? 0.95 : 0.6, width: 5 })
        this.rings.push({ x: ev.x, y: ev.y, r: 6, maxR: 68, color: '#fef08a', life: 0.45, maxLife: 0.45, width: 3.2 })
        this._spawnParticles(ev.x, ev.y, teamColor, ev.finalKill ? 44 : 28, 230, 0.85, 4.0)
        this._spawnParticles(ev.x, ev.y, '#fde047', ev.finalKill ? 28 : 18, 185, 0.65, 3.2)
        this.floaters.push({ x: ev.x, y: ev.y - 24, text: `${ev.name} ELIMINATED!`, color: '#ffffff', life: 1.35, maxLife: 1.35 })
        const killerLabel = (ev.killerName || 'ARENA').toUpperCase()
        const victimLabel = (ev.name || 'MECH').toUpperCase()
        const killerAccent = ev.team === 'blue' ? '#fb3769' : '#22d3ee'
        this._showBanner({
          kind: 'ko',
          title: ev.finalKill
            ? `★ MATCH POINT KO · ${killerLabel} ✕ ${victimLabel} ★`
            : `KO · ${killerLabel} ✕ ${victimLabel}`,
          sub: ev.finalKill
            ? `${ev.team === 'blue' ? 'CRIMSON SQUAD' : 'BLUE SQUAD'} CLOSES THE ROUND`
            : `${ev.team === 'blue' ? 'BLUE' : 'CRIMSON'} MECH ELIMINATED`,
          accent: ev.finalKill ? '#fde047' : killerAccent,
          accent2: teamColor,
          duration: ev.finalKill ? 2.4 : 1.85,
        })
        if (ev.finalKill) {
          this.finalKillCam = {
            x: ev.x,
            y: ev.y,
            timer: 1.8,
            duration: 1.8,
            killerName: ev.killerName || 'Arena',
            victimName: ev.name || 'Mech',
          }
          this.sound?.play('final_kill')
        } else {
          this.sound?.play('explosion')
        }
        break
      case 'beacon_flip':
        this.rings.push({ x: ev.x, y: ev.y, r: 30, maxR: 150, color: teamColor, life: 0.85, maxLife: 0.85, width: 4 })
        this.floaters.push({ x: ev.x, y: ev.y - 66, text: `${ev.team === 'blue' ? 'BLUE' : 'CRIMSON'} RELAY LOCKED!`, color: teamColor, life: 1.3, maxLife: 1.3 })
        break
      case 'storm_start':
        this.shake = Math.max(this.shake, 6)
        this.floaters.push({ x: W / 2, y: 80, text: '⚠ OVERTIME STORM CLOSING!', color: '#fb7185', life: 2.0, maxLife: 2.0 })
        break
      case 'hotswap':
        this.rings.push({ x: ev.x, y: ev.y, r: 14, maxR: 68, color: '#34d399', life: 0.65, maxLife: 0.65, width: 3 })
        this._spawnParticles(ev.x, ev.y, '#34d399', 16, 130, 0.5, 2.5)
        this.floaters.push({ x: ev.x, y: ev.y - 28, text: `CODE v${ev.version} HOT-SWAP!`, color: '#6ee7b7', life: 1.25, maxLife: 1.25 })
        this.sound?.play('hotswap')
        break
      case 'bark':
        this.barks.push({
          botId: ev.botId,
          name: ev.name,
          team: ev.team,
          x: ev.x,
          y: ev.y - 34,
          text: ev.text,
          style: ev.style || 'normal',
          life: 1.85,
          maxLife: 1.85,
        })
        if (this.barks.length > 8) this.barks.shift()
        break
      case 'ping':
        this.rings.push({ x: ev.x, y: ev.y, r: 8, maxR: 48, color: teamColor, life: 0.6, maxLife: 0.6, width: 1.8 })
        break
      default:
        break
    }
  }

  render(realDt) {
    // 0.35x Slow-Motion Dramatic Zoom during match-ending final kills!
    let fxDt = realDt
    let zoom = 1
    let camX = W / 2
    let camY = H / 2
    let camAlpha = 0

    if (this.finalKillCam) {
      this.finalKillCam.timer -= realDt
      if (this.finalKillCam.timer <= 0) {
        this.finalKillCam = null
      } else {
        fxDt = realDt * 0.35
        const elapsed = this.finalKillCam.duration - this.finalKillCam.timer
        const easeIn = Math.min(1, elapsed / 0.25)
        const easeOut = Math.min(1, this.finalKillCam.timer / 0.45)
        camAlpha = Math.min(easeIn, easeOut)
        zoom = 1 + 0.38 * camAlpha
        const targetX = Math.max(W / (2 * zoom), Math.min(W - W / (2 * zoom), this.finalKillCam.x))
        const targetY = Math.max(H / (2 * zoom), Math.min(H - H / (2 * zoom), this.finalKillCam.y))
        camX = W / 2 + (targetX - W / 2) * camAlpha
        camY = H / 2 + (targetY - H / 2) * camAlpha
      }
    }

    this.time += fxDt
    const ctx = this.ctx
    const cw = this.canvas.width
    const ch = this.canvas.height

    ctx.save()
    ctx.scale(cw / W, ch / H)

    // Apply dramatic camera zoom transform
    if (zoom > 1.001) {
      ctx.translate(W / 2, H / 2)
      ctx.scale(zoom, zoom)
      ctx.translate(-camX, -camY)
    }

    if (this.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake)
      this.shake *= Math.pow(0.06, fxDt)
    } else {
      this.shake = 0
    }

    // 1. Hex floor background
    ctx.drawImage(this._bgCanvas, 0, 0)

    const snap = this.snapshot
    if (!snap) {
      ctx.restore()
      return
    }

    // 2. Persistent Laser Scorch Decals & Shattered Pillar Debris
    this._drawScorchesAndDebris(ctx)

    // 3. Optional Live Tactical Kill Heatmap Overlay
    if (this.showHeatmap && Array.isArray(snap.heatmap) && snap.heatmap.length) {
      this._drawHeatmap(ctx, snap.heatmap)
    }

    // 4. Warp Portals (tether + counter-rotating vortex rings)
    if (Array.isArray(snap.portals) && snap.portals.length) {
      this._drawPortals(ctx, snap.portals)
    }

    // 5. Overcharge Pads
    for (const pad of snap.pads) this._drawPad(ctx, pad)

    // 6. Center Relay Beacon
    this._drawBeacon(ctx, snap.beacon)

    // 7. Energy Conduits
    for (const c of snap.conduits || []) this._drawConduit(ctx, c)

    // 8. Proximity Plasma Mines
    for (const m of snap.mines || []) this._drawMine(ctx, m)

    // 9. Destructible Energy Pillars
    for (const p of snap.pillars) this._drawPillar(ctx, p)

    // 10. Auto-Turrets
    for (const t of snap.turrets || []) this._drawTurret(ctx, t)

    // 11. Silky 60fps velocity-assisted bot interpolation + thruster trails + Cloak shimmer ghosts
    const sinceSnap =
      snap.phase === 'running' && !this.finalKillCam
        ? Math.min(0.14, Math.max(0, (performance.now() - this.lastSnapAt) / 1000)) * (snap.speed || 1)
        : 0
    const posDecay = 1 - Math.exp(-20 * fxDt)
    const angDecay = 1 - Math.exp(-22 * fxDt)

    for (const b of snap.bots) {
      let sm = this.smoothBots.get(b.id)
      if (!sm) {
        sm = { x: b.x, y: b.y, angle: b.angle }
        this.smoothBots.set(b.id, sm)
      }
      const targetX = clamp(b.x + (b.vx || 0) * sinceSnap * 0.65, 22, W - 22)
      const targetY = clamp(b.y + (b.vy || 0) * sinceSnap * 0.65, 22, H - 22)
      const distJump = Math.hypot(b.x - sm.x, b.y - sm.y)
      const alpha = distJump > 95 ? 1 : posDecay
      sm.x += (targetX - sm.x) * alpha
      sm.y += (targetY - sm.y) * alpha
      let diff = b.angle - sm.angle
      while (diff > Math.PI) diff -= Math.PI * 2
      while (diff < -Math.PI) diff += Math.PI * 2
      sm.angle += diff * angDecay

      if (b.alive && Math.hypot(b.vx, b.vy) > 25) {
        let tr = this.trails.get(b.id)
        if (!tr) {
          tr = []
          this.trails.set(b.id, tr)
        }
        tr.push({ x: sm.x, y: sm.y, life: 0.28, cloaked: b.cloaked > 0 })
        if (tr.length > 14) tr.shift()

        if (b.cloaked > 0 && Math.random() < 0.32 && this.ghosts.length < MAX_GHOSTS) {
          this.ghosts.push({
            x: sm.x,
            y: sm.y,
            angle: sm.angle,
            role: b.role,
            color: '#c084fc',
            life: 0.24,
            maxLife: 0.24,
          })
        }
      }
    }

    // Draw thruster trails (in-place compaction for zero GC churn)
    for (const b of snap.bots) {
      const tr = this.trails.get(b.id)
      if (!tr || !tr.length) continue
      const col = b.team === 'blue' ? '34,211,238' : '251,55,105'
      let wIdx = 0
      for (let i = 0; i < tr.length; i++) {
        const pt = tr[i]
        pt.life -= fxDt
        if (pt.life <= 0) continue
        if (wIdx !== i) tr[wIdx] = pt
        wIdx++
        const a = (pt.life / 0.28) * (pt.cloaked ? 0.16 : 0.28)
        ctx.fillStyle = pt.cloaked ? `rgba(192,132,252,${a})` : `rgba(${col},${a})`
        ctx.beginPath()
        ctx.arc(pt.x, pt.y, 3.5 * (pt.life / 0.28), 0, Math.PI * 2)
        ctx.fill()
      }
      tr.length = wIdx
    }

    // 12. Glowing Afterimage Ghosts (Blink Dash + Cloak Shimmer)
    if (this.ghosts.length > MAX_GHOSTS) this.ghosts.splice(0, this.ghosts.length - MAX_GHOSTS)
    compactInPlace(this.ghosts, fxDt)
    for (let i = 0; i < this.ghosts.length; i++) {
      this._drawGhost(ctx, this.ghosts[i])
    }

    // 13. Tactical Overlay (intent vectors & target lock sightlines)
    if (this.showOverlay) {
      this._drawTacticalOverlay(ctx, snap)
    }

    // 13b. Live Squad Crossfire Pinch Arcs (>75° flanking geometry)
    this._drawCrossfireArcs(ctx, snap.crossfires || [], fxDt)

    // 14. Sweeping Plasma Hazard Beams
    if (snap.hazards?.beams?.length) {
      this._drawHazardBeams(ctx, snap.hazards.beams)
    }

    // 15. Additive Glow Pass: Beams, Bank-Shot Ricochet Trails, Chain Lightning, Projectiles, Rings, Particles
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'

    this._drawRicochetTrails(ctx, fxDt)

    if (this.beams.length > MAX_BEAMS) this.beams.splice(0, this.beams.length - MAX_BEAMS)
    compactInPlace(this.beams, fxDt)
    for (let i = 0; i < this.beams.length; i++) {
      const bm = this.beams[i]
      const t = bm.life / bm.maxLife
      ctx.strokeStyle = bm.color
      ctx.globalAlpha = t * 0.28
      ctx.lineWidth = bm.width * t * 2.1
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(bm.x1, bm.y1)
      ctx.lineTo(bm.x2, bm.y2)
      ctx.stroke()

      ctx.strokeStyle = bm.color
      ctx.globalAlpha = t * 0.85
      ctx.lineWidth = bm.width * t
      ctx.beginPath()
      ctx.moveTo(bm.x1, bm.y1)
      ctx.lineTo(bm.x2, bm.y2)
      ctx.stroke()

      ctx.strokeStyle = '#ffffff'
      ctx.globalAlpha = t * 0.65
      ctx.lineWidth = Math.max(1.5, bm.width * t * 0.35)
      ctx.beginPath()
      ctx.moveTo(bm.x1, bm.y1)
      ctx.lineTo(bm.x2, bm.y2)
      ctx.stroke()
    }

    // Chain-Lightning jagged arcs
    if (this.lightnings.length > MAX_LIGHTNINGS) this.lightnings.splice(0, this.lightnings.length - MAX_LIGHTNINGS)
    compactInPlace(this.lightnings, fxDt)
    for (let i = 0; i < this.lightnings.length; i++) {
      this._drawChainLightning(ctx, this.lightnings[i])
    }

    // Projectiles (60fps extrapolated + subtle additive bloom glow)
    for (const pr of snap.projectiles) this._drawProjectile(ctx, pr, sinceSnap)

    // Shockwave rings
    if (this.rings.length > MAX_RINGS) this.rings.splice(0, this.rings.length - MAX_RINGS)
    compactInPlace(this.rings, fxDt)
    for (let i = 0; i < this.rings.length; i++) {
      const rg = this.rings[i]
      const p = 1 - rg.life / rg.maxLife
      const r = rg.r + (rg.maxR - rg.r) * p
      ctx.strokeStyle = rg.color
      ctx.globalAlpha = (1 - p) * 0.85
      ctx.lineWidth = rg.width * (1 - p * 0.5)
      ctx.beginPath()
      ctx.arc(rg.x, rg.y, Math.max(1, r), 0, Math.PI * 2)
      ctx.stroke()
    }

    // Pooled Particles (O(1) swap-remove culling, zero GC allocations)
    const drag = Math.pow(0.18, fxDt)
    for (let i = this.particleCount - 1; i >= 0; i--) {
      const pt = this.particlePool[i]
      pt.life -= fxDt
      if (pt.life <= 0) {
        const last = --this.particleCount
        if (i !== last) {
          this.particlePool[i] = this.particlePool[last]
          this.particlePool[last] = pt
        }
        continue
      }
      pt.x += pt.vx * fxDt
      pt.y += pt.vy * fxDt
      pt.vx *= drag
      pt.vy *= drag
      const t = pt.life / pt.maxLife
      ctx.fillStyle = pt.color
      ctx.globalAlpha = t
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, pt.size * t, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()

    // 16. Bots (distinct silhouettes + HP + shield + cloak shimmer + reflector prism)
    for (const b of snap.bots) {
      if (b.alive) this._drawBot(ctx, b)
    }

    // 17. Shrinking Overtime Storm Ring
    if (snap.hazards?.stormActive) {
      this._drawStormRing(ctx, snap.hazards.stormCenter, snap.hazards.stormRadius)
    }

    // 18. Live Bot Speech Micro-Barks
    compactInPlace(this.barks, fxDt)
    for (let i = 0; i < this.barks.length; i++) {
      const bk = this.barks[i]
      bk.y -= 10 * fxDt
      this._drawBark(ctx, bk)
    }

    // 19. Floating damage & event callouts
    if (this.floaters.length > MAX_FLOATERS) this.floaters.splice(0, this.floaters.length - MAX_FLOATERS)
    compactInPlace(this.floaters, fxDt)
    ctx.textAlign = 'center'
    ctx.font = '700 11px ui-monospace, monospace'
    for (let i = 0; i < this.floaters.length; i++) {
      const f = this.floaters[i]
      f.y -= 26 * fxDt
      ctx.globalAlpha = Math.min(1, (f.life / f.maxLife) * 1.4)
      ctx.fillStyle = '#020617'
      ctx.fillText(f.text, f.x + 1, f.y + 1)
      ctx.fillStyle = f.color
      ctx.fillText(f.text, f.x, f.y)
    }
    ctx.globalAlpha = 1
    ctx.restore()

    // 20. Screen-space Sleek Round-Start / KO Broadcast Banner
    if (this.banner) {
      this.banner.life -= realDt
      if (this.banner.life <= 0) {
        this.banner = null
      } else {
        this._drawBroadcastBanner(ctx, cw, ch, this.banner)
      }
    }

    // 21. Screen-space Cinematic Slow-Mo Overlay (letterbox bars + badge)
    if (this.finalKillCam && camAlpha > 0.05) {
      ctx.save()
      ctx.scale(cw / W, ch / H)
      const barH = 26 * camAlpha
      ctx.fillStyle = `rgba(2, 6, 18, ${0.82 * camAlpha})`
      ctx.fillRect(0, 0, W, barH)
      ctx.fillRect(0, H - barH, W, barH)
      ctx.font = '800 11px ui-monospace, monospace'
      ctx.textAlign = 'center'
      ctx.fillStyle = `rgba(254, 240, 138, ${camAlpha})`
      ctx.fillText(
        `★ FINAL ELIMINATION · 0.35× SLOW-MO · ${this.finalKillCam.killerName.toUpperCase()} ✕ ${this.finalKillCam.victimName.toUpperCase()} ★`,
        W / 2,
        barH - 9,
      )
      ctx.restore()
    }
  }

  _drawBroadcastBanner(ctx, cw, ch, bn) {
    const elapsed = bn.maxLife - bn.life
    const enter = Math.min(1, elapsed / 0.22)
    const exit = Math.min(1, bn.life / 0.32)
    const alpha = Math.min(enter, exit)
    const slideY = (1 - enter) * -14

    ctx.save()
    ctx.scale(cw / W, ch / H)
    ctx.globalAlpha = alpha

    const cx = W / 2
    const cy = 44 + slideY
    ctx.font = '900 13px ui-monospace, monospace'
    const titleW = ctx.measureText(bn.title).width
    ctx.font = '700 9.5px ui-monospace, monospace'
    const subW = ctx.measureText(bn.sub).width
    const boxW = Math.min(540, Math.max(240, Math.max(titleW, subW) + 52))
    const boxH = 38
    const bx = cx - boxW / 2
    const by = cy

    // Angled cyber-colosseum chassis
    ctx.beginPath()
    ctx.moveTo(bx + 12, by)
    ctx.lineTo(bx + boxW - 12, by)
    ctx.lineTo(bx + boxW, by + boxH / 2)
    ctx.lineTo(bx + boxW - 12, by + boxH)
    ctx.lineTo(bx + 12, by + boxH)
    ctx.lineTo(bx, by + boxH / 2)
    ctx.closePath()
    ctx.fillStyle = 'rgba(4, 9, 24, 0.88)'
    ctx.fill()

    const grad = ctx.createLinearGradient(bx, by, bx + boxW, by)
    grad.addColorStop(0, bn.accent)
    grad.addColorStop(0.5, '#f8fafc')
    grad.addColorStop(1, bn.accent2)
    ctx.strokeStyle = grad
    ctx.lineWidth = 1.6
    ctx.stroke()

    // Crisp side accent notches
    ctx.fillStyle = bn.accent
    ctx.fillRect(bx + 14, by + 6, 3, boxH - 12)
    ctx.fillStyle = bn.accent2
    ctx.fillRect(bx + boxW - 17, by + 6, 3, boxH - 12)

    ctx.textAlign = 'center'
    ctx.font = '900 12.5px ui-monospace, monospace'
    ctx.fillStyle = bn.kind === 'ko' ? '#fef08a' : '#f8fafc'
    ctx.fillText(bn.title, cx, by + 17)

    ctx.font = '700 9px ui-monospace, monospace'
    ctx.fillStyle = '#cbd5e1'
    ctx.fillText(bn.sub, cx, by + 30)
    ctx.restore()
  }

  _drawScorchesAndDebris(ctx) {
    for (const sc of this.scorches) {
      ctx.save()
      ctx.translate(sc.x, sc.y)
      ctx.rotate(sc.rot)
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, sc.radius)
      g.addColorStop(0, sc.tint)
      g.addColorStop(0.65, sc.ember)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.ellipse(0, 0, sc.radius, sc.radius * 0.82, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    for (const d of this.debris) {
      for (const s of d.shards) {
        ctx.save()
        ctx.translate(s.x, s.y)
        ctx.rotate(s.rot)
        ctx.fillStyle = s.glow ? 'rgba(56, 189, 248, 0.32)' : 'rgba(71, 85, 105, 0.55)'
        ctx.strokeStyle = s.glow ? 'rgba(125, 211, 252, 0.55)' : 'rgba(148, 163, 184, 0.35)'
        ctx.lineWidth = 1
        ctx.fillRect(-s.w / 2, -s.h / 2, s.w, s.h)
        ctx.strokeRect(-s.w / 2, -s.h / 2, s.w, s.h)
        ctx.restore()
      }
    }
  }

  _drawHeatmap(ctx, points) {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (const pt of points) {
      const r = pt.kind === 'kill' ? 62 : pt.kind === 'conduit' || pt.kind === 'mine' ? 46 : 30
      const g = ctx.createRadialGradient(pt.x, pt.y, 2, pt.x, pt.y, r)
      if (pt.kind === 'kill') {
        g.addColorStop(0, 'rgba(244, 63, 94, 0.42)')
        g.addColorStop(0.45, 'rgba(245, 158, 11, 0.22)')
        g.addColorStop(1, 'rgba(0, 0, 0, 0)')
      } else {
        g.addColorStop(0, `rgba(251, 191, 36, ${0.18 * pt.weight})`)
        g.addColorStop(0.55, `rgba(34, 211, 238, ${0.1 * pt.weight})`)
        g.addColorStop(1, 'rgba(0, 0, 0, 0)')
      }
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  _drawPortals(ctx, portals) {
    // Draw subtle energy tether between paired portals
    const drawnPairs = new Set()
    for (const p of portals) {
      if (!drawnPairs.has(p.pairId)) {
        drawnPairs.add(p.pairId)
        ctx.save()
        ctx.strokeStyle = p.color || '#a855f7'
        ctx.globalAlpha = 0.16
        ctx.setLineDash([5, 9])
        ctx.lineWidth = 1.6
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(p.targetX, p.targetY)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.restore()
      }

      // Pulsing warp-portal vortex ring
      const col = p.color || '#a855f7'
      const pulse = 0.7 + 0.3 * Math.sin(this.time * 5.2)
      ctx.save()
      ctx.translate(p.x, p.y)

      const g = ctx.createRadialGradient(0, 0, 3, 0, 0, p.radius + 10)
      g.addColorStop(0, '#ffffff')
      g.addColorStop(0.32, col)
      g.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.globalAlpha = 0.35 * pulse
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(0, 0, p.radius + 10, 0, Math.PI * 2)
      ctx.fill()

      // Outer counter-rotating vortex ring
      ctx.globalAlpha = 0.85
      ctx.strokeStyle = col
      ctx.lineWidth = 2.4
      ctx.save()
      ctx.rotate(this.time * 2.4)
      ctx.setLineDash([10, 6])
      ctx.beginPath()
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()

      // Inner spiral ring
      ctx.save()
      ctx.rotate(-this.time * 3.6)
      ctx.strokeStyle = '#f5d0fe'
      ctx.lineWidth = 1.6
      ctx.setLineDash([6, 6])
      ctx.beginPath()
      ctx.arc(0, 0, p.radius * 0.62, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()

      ctx.setLineDash([])
      ctx.font = '800 8.5px ui-monospace, monospace'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#e9d5ff'
      ctx.fillText('◎ WARP', 0, p.radius + 12)
      ctx.restore()
    }
  }

  _drawConduit(ctx, c) {
    ctx.save()
    ctx.translate(c.x, c.y)
    if (!c.ready) {
      const frac = 1 - Math.min(1, c.cooldown / 220)
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(0, 0, c.radius, 0, Math.PI * 2)
      ctx.stroke()
      ctx.strokeStyle = '#38bdf8'
      ctx.lineWidth = 2.6
      ctx.beginPath()
      ctx.arc(0, 0, c.radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac)
      ctx.stroke()
      ctx.restore()
      return
    }

    const pulse = 0.65 + 0.35 * Math.sin(this.time * 8)
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, c.radius + 14)
    g.addColorStop(0, 'rgba(125, 211, 252, 0.65)')
    g.addColorStop(1, 'rgba(56, 189, 248, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(0, 0, c.radius + 14, 0, Math.PI * 2)
    ctx.fill()

    // Diamond Tesla Core
    ctx.fillStyle = '#082f49'
    ctx.strokeStyle = '#38bdf8'
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.moveTo(0, -c.radius)
    ctx.lineTo(c.radius * 0.85, 0)
    ctx.lineTo(0, c.radius)
    ctx.lineTo(-c.radius * 0.85, 0)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Orbiting arc sparks
    for (let i = 0; i < 2; i++) {
      const a = this.time * 4.5 + i * Math.PI
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(Math.cos(a) * (c.radius + 3), Math.sin(a) * (c.radius + 3), 2.2 * pulse, 0, Math.PI * 2)
      ctx.fill()
    }

    ctx.fillStyle = '#e0f2fe'
    ctx.font = '800 10px ui-monospace, monospace'
    ctx.textAlign = 'center'
    ctx.fillText('⚡', 0, 3.5)
    ctx.restore()
  }

  _drawMine(ctx, m) {
    const col = m.team === 'blue' ? '#22d3ee' : '#fb3769'
    const blink = Math.sin(this.time * 12) > 0
    ctx.save()
    ctx.translate(m.x, m.y)

    // Faint proximity trigger ring
    ctx.strokeStyle = col
    ctx.globalAlpha = m.armed ? 0.24 : 0.1
    ctx.setLineDash([4, 5])
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.arc(0, 0, m.triggerRadius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])

    ctx.globalAlpha = 0.95
    ctx.fillStyle = '#0f172a'
    ctx.strokeStyle = col
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(0, 0, 8, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = m.armed && blink ? '#f0abfc' : col
    ctx.beginPath()
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  _drawTurret(ctx, t) {
    const col = t.team === 'blue' ? '#22d3ee' : '#fb3769'
    ctx.save()
    ctx.translate(t.x, t.y)

    // Lifetime outer progress arc
    const ttlFrac = Math.max(0, t.ttl / (t.maxTtl || 160))
    ctx.strokeStyle = col
    ctx.globalAlpha = 0.45
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(0, 0, 15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ttlFrac)
    ctx.stroke()
    ctx.globalAlpha = 1

    // Tripod hex base
    ctx.fillStyle = '#0f172a'
    ctx.strokeStyle = col
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(0, 0, 10, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()

    // Rotating gun barrel
    ctx.save()
    ctx.rotate(t.angle || 0)
    ctx.fillStyle = '#e2e8f0'
    ctx.fillRect(3, -2.5, 12, 5)
    ctx.restore()

    // Mini HP bar
    const hpFrac = Math.max(0, t.hp / t.maxHp)
    ctx.fillStyle = 'rgba(0,0,0,0.65)'
    ctx.fillRect(-12, 14, 24, 3)
    ctx.fillStyle = col
    ctx.fillRect(-12, 14, 24 * hpFrac, 3)
    ctx.restore()
  }

  _drawHazardBeams(ctx, beams) {
    for (const bm of beams) {
      // Emitter node
      ctx.save()
      ctx.fillStyle = bm.active ? '#fb3769' : bm.warning ? '#fbbf24' : '#475569'
      ctx.beginPath()
      ctx.arc(bm.pivotX, bm.pivotY, bm.active ? 9 : 7, 0, Math.PI * 2)
      ctx.fill()

      if (bm.warning) {
        const pulse = 0.4 + 0.6 * Math.abs(Math.sin(this.time * 14))
        ctx.strokeStyle = `rgba(251, 55, 105, ${pulse * 0.7})`
        ctx.lineWidth = 2
        ctx.setLineDash([8, 6])
        ctx.beginPath()
        ctx.moveTo(bm.x1, bm.y1)
        ctx.lineTo(bm.x2, bm.y2)
        ctx.stroke()
        ctx.setLineDash([])
      } else if (bm.active) {
        ctx.globalCompositeOperation = 'lighter'
        ctx.strokeStyle = 'rgba(251, 55, 105, 0.48)'
        ctx.lineWidth = 14
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(bm.x1, bm.y1)
        ctx.lineTo(bm.x2, bm.y2)
        ctx.stroke()

        ctx.strokeStyle = '#fb3769'
        ctx.lineWidth = 6
        ctx.beginPath()
        ctx.moveTo(bm.x1, bm.y1)
        ctx.lineTo(bm.x2, bm.y2)
        ctx.stroke()

        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 2.2
        ctx.beginPath()
        ctx.moveTo(bm.x1, bm.y1)
        ctx.lineTo(bm.x2, bm.y2)
        ctx.stroke()
      }
      ctx.restore()
    }
  }

  _drawStormRing(ctx, center, radius) {
    ctx.save()
    // Dark crimson storm zone outside the safe circle using evenodd rule
    ctx.fillStyle = 'rgba(136, 19, 55, 0.24)'
    ctx.beginPath()
    ctx.rect(0, 0, W, H)
    ctx.arc(center.x, center.y, Math.max(20, radius), 0, Math.PI * 2, true)
    ctx.fill('evenodd')

    // Glowing crackling perimeter
    ctx.strokeStyle = '#fb3769'
    ctx.lineWidth = 3
    ctx.setLineDash([12, 6])
    ctx.lineDashOffset = -this.time * 40
    ctx.beginPath()
    ctx.arc(center.x, center.y, Math.max(20, radius), 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.restore()
  }

  _drawChainLightning(ctx, lg) {
    const t = lg.life / lg.maxLife
    const pts = lg.points
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]
      const b = pts[i + 1]
      const segs = 7
      const path = [{ x: a.x, y: a.y }]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const len = Math.hypot(dx, dy) || 1
      const nx = -dy / len
      const ny = dx / len
      for (let s = 1; s < segs; s++) {
        const f = s / segs
        const jitter = (Math.sin(this.time * 45 + i * 7 + s * 13) * 14) * t
        path.push({ x: a.x + dx * f + nx * jitter, y: a.y + dy * f + ny * jitter })
      }
      path.push({ x: b.x, y: b.y })

      ctx.strokeStyle = lg.color
      ctx.globalAlpha = t * 0.9
      ctx.lineWidth = 5 * t
      ctx.beginPath()
      path.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
      ctx.stroke()

      ctx.strokeStyle = '#ffffff'
      ctx.globalAlpha = t
      ctx.lineWidth = 1.8
      ctx.beginPath()
      path.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
      ctx.stroke()
    }
  }

  _drawGhost(ctx, g) {
    const t = g.life / g.maxLife
    ctx.save()
    ctx.translate(g.x, g.y)
    ctx.rotate(g.angle)
    ctx.globalAlpha = t * 0.45
    ctx.strokeStyle = g.color
    ctx.fillStyle = g.color
    ctx.lineWidth = 1.6
    ctx.beginPath()
    if (g.role === 'striker') {
      ctx.moveTo(18, 0)
      ctx.lineTo(-10, 14)
      ctx.lineTo(-6, 0)
      ctx.lineTo(-10, -14)
    } else if (g.role === 'vanguard') {
      ctx.moveTo(16, -9)
      ctx.lineTo(16, 9)
      ctx.lineTo(4, 17)
      ctx.lineTo(-14, 14)
      ctx.lineTo(-18, 0)
      ctx.lineTo(-14, -14)
      ctx.lineTo(4, -17)
    } else {
      ctx.moveTo(14, 0)
      ctx.lineTo(0, 14)
      ctx.lineTo(-14, 0)
      ctx.lineTo(0, -14)
    }
    ctx.closePath()
    ctx.globalAlpha = t * 0.16
    ctx.fill()
    ctx.globalAlpha = t * 0.55
    ctx.stroke()
    ctx.restore()
  }

  _drawBark(ctx, bk) {
    const alpha = Math.min(1, (bk.life / bk.maxLife) * 2.2)
    const accent = bk.style === 'crit' ? '#e879f9' : bk.style === 'hype' ? '#fbbf24' : bk.team === 'blue' ? '#22d3ee' : '#fb3769'
    const label = `${bk.name}: "${bk.text}"`
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.font = '700 10px Inter, sans-serif'
    const tw = ctx.measureText(label).width + 14
    const bx = Math.max(12, Math.min(W - tw - 12, bk.x - tw / 2))
    const by = Math.max(14, bk.y - 10)
    ctx.fillStyle = 'rgba(5, 9, 22, 0.92)'
    ctx.strokeStyle = accent
    ctx.lineWidth = 1.3
    ctx.beginPath()
    ctx.roundRect(bx, by, tw, 18, 6)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#f8fafc'
    ctx.textAlign = 'left'
    ctx.fillText(label, bx + 7, by + 12.5)
    ctx.restore()
  }

  _drawPad(ctx, pad) {
    const col = pad.owner === 'blue' ? '#22d3ee' : pad.owner === 'red' ? '#fb3769' : '#f59e0b'
    const pulse = 0.55 + 0.45 * Math.sin(this.time * 4.2)
    ctx.save()
    ctx.translate(pad.x, pad.y)

    const g = ctx.createRadialGradient(0, 0, 4, 0, 0, pad.radius + 10)
    g.addColorStop(0, pad.owner === 'blue' ? 'rgba(34,211,238,0.28)' : pad.owner === 'red' ? 'rgba(251,55,105,0.28)' : 'rgba(245,158,11,0.24)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(0, 0, pad.radius + 10, 0, Math.PI * 2)
    ctx.fill()

    ctx.rotate(this.time * 0.9)
    ctx.strokeStyle = col
    ctx.globalAlpha = 0.55 + pulse * 0.35
    ctx.lineWidth = 2
    ctx.setLineDash([12, 8])
    ctx.beginPath()
    ctx.arc(0, 0, pad.radius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.rotate(-this.time * 0.9)

    ctx.fillStyle = col
    ctx.globalAlpha = 0.85
    ctx.font = '800 9px ui-monospace, monospace'
    ctx.textAlign = 'center'
    ctx.fillText('⚡ OVERCHARGE', 0, 3)
    ctx.restore()
  }

  _drawBeacon(ctx, beacon) {
    const ownerCol = beacon.owner === 'blue' ? '#22d3ee' : beacon.owner === 'red' ? '#fb3769' : '#94a3b8'
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 5)
    ctx.save()
    ctx.translate(beacon.x, beacon.y)

    const g = ctx.createRadialGradient(0, 0, 8, 0, 0, beacon.radius + 22)
    g.addColorStop(
      0,
      beacon.owner === 'blue'
        ? 'rgba(34,211,238,0.26)'
        : beacon.owner === 'red'
          ? 'rgba(251,55,105,0.26)'
          : 'rgba(148,163,184,0.14)',
    )
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(0, 0, beacon.radius + 22, 0, Math.PI * 2)
    ctx.fill()

    ctx.strokeStyle = beacon.contested ? '#fbbf24' : ownerCol
    ctx.lineWidth = beacon.contested ? 3 : 2
    ctx.globalAlpha = beacon.contested ? 0.6 + pulse * 0.4 : 0.65
    ctx.beginPath()
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI / 4) * i + Math.PI / 8
      const px = Math.cos(a) * beacon.radius
      const py = Math.sin(a) * beacon.radius
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.stroke()

    const frac = Math.min(1, Math.abs(beacon.control) / 100)
    if (frac > 0.02) {
      ctx.strokeStyle = beacon.control > 0 ? '#22d3ee' : '#fb3769'
      ctx.lineWidth = 4.5
      ctx.globalAlpha = 0.95
      ctx.beginPath()
      ctx.arc(0, 0, beacon.radius - 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac)
      ctx.stroke()
    }

    ctx.fillStyle = ownerCol
    ctx.globalAlpha = 0.85
    ctx.beginPath()
    ctx.moveTo(0, -10)
    ctx.lineTo(9, 0)
    ctx.lineTo(0, 10)
    ctx.lineTo(-9, 0)
    ctx.closePath()
    ctx.fill()

    ctx.font = '800 9px ui-monospace, monospace'
    ctx.textAlign = 'center'
    ctx.fillStyle = beacon.contested ? '#fde047' : ownerCol
    ctx.fillText(beacon.contested ? 'CONTESTED' : beacon.owner ? `${beacon.owner.toUpperCase()} RELAY` : 'RELAY BEACON', 0, beacon.radius + 14)
    ctx.restore()
  }

  _drawPillar(ctx, p) {
    ctx.save()
    ctx.translate(p.x, p.y)
    if (!p.intact) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)'
      ctx.setLineDash([4, 5])
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(0, 0, p.radius * 0.78, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.restore()
      return
    }

    const hpFrac = p.hp / p.maxHp
    ctx.beginPath()
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6
      const px = Math.cos(a) * p.radius
      const py = Math.sin(a) * p.radius
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fillStyle = '#111c36'
    ctx.fill()
    ctx.strokeStyle = hpFrac > 0.5 ? '#38bdf8' : hpFrac > 0.25 ? '#fbbf24' : '#fb3769'
    ctx.lineWidth = 2.4
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(0, 0, p.radius * 0.38, 0, Math.PI * 2)
    ctx.fillStyle = hpFrac > 0.5 ? 'rgba(56, 189, 248, 0.42)' : 'rgba(251, 113, 133, 0.5)'
    ctx.fill()

    if (hpFrac < 0.72) {
      ctx.strokeStyle = '#fde047'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.moveTo(-12, -8)
      ctx.lineTo(-2, 1)
      ctx.lineTo(10, -6)
      if (hpFrac < 0.4) {
        ctx.moveTo(-4, 14)
        ctx.lineTo(3, 2)
        ctx.lineTo(13, 10)
      }
      ctx.stroke()
    }

    if (hpFrac < 0.99) {
      ctx.fillStyle = 'rgba(0,0,0,0.6)'
      ctx.fillRect(-16, p.radius + 4, 32, 3.5)
      ctx.fillStyle = hpFrac > 0.4 ? '#38bdf8' : '#fb3769'
      ctx.fillRect(-16, p.radius + 4, 32 * hpFrac, 3.5)
    }
    ctx.restore()
  }

  _drawProjectile(ctx, pr, sinceSnap = 0) {
    const col = pr.bankShot ? '#fbbf24' : pr.reflected ? '#fde047' : pr.ambushCrit ? '#e879f9' : pr.team === 'blue' ? '#22d3ee' : '#fb3769'
    const px = clamp(pr.x + (pr.vx || 0) * sinceSnap * 0.85, 10, W - 10)
    const py = clamp(pr.y + (pr.vy || 0) * sinceSnap * 0.85, 10, H - 10)
    const ang = Math.atan2(pr.vy, pr.vx)
    const isRail = pr.kind === 'rail'
    const isPlasma = pr.kind === 'plasma'
    const tailLen = pr.bankShot ? 38 : isRail ? 40 : isPlasma ? 20 : pr.kind === 'turret' ? 13 : 11
    const tx = px - Math.cos(ang) * tailLen
    const ty = py - Math.sin(ang) * tailLen

    // Bank-shot ricochet luminous bounce ribbon
    if (pr.bankShot && pr.bounceX !== null && pr.bounceY !== null) {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.22)'
      ctx.globalAlpha = 1
      ctx.lineWidth = 10.5
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(pr.bounceX, pr.bounceY)
      ctx.lineTo(px, py)
      ctx.stroke()

      ctx.strokeStyle = 'rgba(253, 224, 71, 0.65)'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(pr.bounceX, pr.bounceY)
      ctx.lineTo(px, py)
      ctx.stroke()
    }

    // Subtle outer neon bloom halo (zero shadowBlur overhead)
    ctx.strokeStyle = col
    ctx.globalAlpha = pr.bankShot || isRail ? 0.32 : isPlasma ? 0.26 : 0.18
    ctx.lineWidth = pr.bankShot ? 11.5 : isRail ? 10 : isPlasma ? 8.5 : 6.2
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(px, py)
    ctx.lineTo(tx, ty)
    ctx.stroke()

    // Crisp luminous mid-trail
    ctx.strokeStyle = pr.bankShot ? '#fde047' : isRail ? '#e0f2fe' : col
    ctx.globalAlpha = 0.94
    ctx.lineWidth = pr.bankShot ? 4.2 : pr.reflected ? 3.8 : isRail ? 3.6 : isPlasma ? 3.1 : 2.3
    ctx.beginPath()
    ctx.moveTo(px, py)
    ctx.lineTo(tx, ty)
    ctx.stroke()

    // Subtle tip bloom glow + hot white core
    ctx.fillStyle = col
    ctx.globalAlpha = 0.34
    ctx.beginPath()
    ctx.arc(px, py, pr.bankShot || isRail ? 7.2 : isPlasma ? 5.6 : 4.2, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = '#ffffff'
    ctx.globalAlpha = 1
    ctx.beginPath()
    ctx.arc(px, py, pr.bankShot || isRail || pr.reflected ? 3.3 : 2.2, 0, Math.PI * 2)
    ctx.fill()
  }

  _drawRicochetTrails(ctx, fxDt) {
    compactInPlace(this.ricochetTrails, fxDt)
    for (let i = 0; i < this.ricochetTrails.length; i++) {
      const tr = this.ricochetTrails[i]
      const t = tr.life / tr.maxLife
      const drawSeg = (x1, y1, x2, y2, boost = 1) => {
        // Wide soft golden bloom aura
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)'
        ctx.globalAlpha = t * 0.52
        ctx.lineWidth = (tr.hit ? 16 : 11) * t * boost
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()

        ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)'
        ctx.globalAlpha = t * 0.85
        ctx.lineWidth = (tr.hit ? 8.5 : 5.8) * t * boost
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()

        ctx.strokeStyle = '#fde047'
        ctx.globalAlpha = t * 0.96
        ctx.lineWidth = (tr.hit ? 4.2 : 2.8) * t * boost
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()

        ctx.strokeStyle = '#ffffff'
        ctx.globalAlpha = t * 0.88
        ctx.lineWidth = 1.4 * t
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()
      }

      drawSeg(tr.fromX, tr.fromY, tr.bounceX, tr.bounceY, 0.88)
      if (tr.toX !== null && tr.toY !== null) {
        drawSeg(tr.bounceX, tr.bounceY, tr.toX, tr.toY, 1.15)
      }

      // Radiant 4-point golden bounce flare at the reflection vertex
      const r = (tr.hit ? 14 : 9) * t
      ctx.save()
      ctx.translate(tr.bounceX, tr.bounceY)
      ctx.rotate(this.time * 4)
      ctx.fillStyle = '#fef08a'
      ctx.globalAlpha = t
      ctx.beginPath()
      ctx.moveTo(0, -r)
      ctx.lineTo(r * 0.28, -r * 0.28)
      ctx.lineTo(r, 0)
      ctx.lineTo(r * 0.28, r * 0.28)
      ctx.lineTo(0, r)
      ctx.lineTo(-r * 0.28, r * 0.28)
      ctx.lineTo(-r, 0)
      ctx.lineTo(-r * 0.28, -r * 0.28)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
    ctx.globalAlpha = 1
  }

  _drawCrossfireArcs(ctx, activeCrossfires, fxDt) {
    const drawArc = (cf, alphaScale = 1, flash = false) => {
      const a1 = Math.atan2(cf.ay - cf.ty, cf.ax - cf.tx)
      const a2 = Math.atan2(cf.by - cf.ty, cf.bx - cf.tx)
      let diff = a2 - a1
      while (diff > Math.PI) diff -= Math.PI * 2
      while (diff < -Math.PI) diff += Math.PI * 2
      const start = a1
      const end = a1 + diff
      const ccw = diff < 0
      const baseCol = cf.piercedShield || cf.targetShielded ? '#f0abfc' : cf.team === 'blue' ? '#22d3ee' : '#fb3769'
      const fillCol =
        cf.piercedShield || cf.targetShielded
          ? `rgba(240, 171, 252, ${0.15 * alphaScale})`
          : cf.team === 'blue'
            ? `rgba(34, 211, 238, ${0.14 * alphaScale})`
            : `rgba(251, 55, 105, ${0.14 * alphaScale})`
      const radius = flash ? 44 : 36

      ctx.save()
      // Translucent flanking sightline arms
      ctx.strokeStyle = baseCol
      ctx.globalAlpha = (flash ? 0.55 : 0.24) * alphaScale
      ctx.setLineDash(flash ? [] : [5, 5])
      ctx.lineWidth = flash ? 2.4 : 1.3
      ctx.beginPath()
      ctx.moveTo(cf.ax, cf.ay)
      ctx.lineTo(cf.tx, cf.ty)
      ctx.lineTo(cf.bx, cf.by)
      ctx.stroke()
      ctx.setLineDash([])

      // Glowing pinch wedge around flanked enemy
      ctx.globalAlpha = 1
      ctx.fillStyle = fillCol
      ctx.beginPath()
      ctx.moveTo(cf.tx, cf.ty)
      ctx.arc(cf.tx, cf.ty, radius, start, end, ccw)
      ctx.closePath()
      ctx.fill()

      // Outer luminous pinch arc
      ctx.strokeStyle = baseCol
      ctx.globalAlpha = (flash ? 0.98 : 0.78) * alphaScale
      ctx.lineWidth = flash ? 3.4 : 2.2
      ctx.beginPath()
      ctx.arc(cf.tx, cf.ty, radius, start, end, ccw)
      ctx.stroke()

      // Mid-angle label badge
      const midAng = start + diff * 0.5
      const lx = cf.tx + Math.cos(midAng) * (radius + 14)
      const ly = cf.ty + Math.sin(midAng) * (radius + 14)
      ctx.font = '800 8.5px ui-monospace, monospace'
      ctx.textAlign = 'center'
      ctx.fillStyle = baseCol
      ctx.fillText(
        cf.targetShielded || cf.piercedShield ? `⚡ ${Math.round(cf.angleDeg)}° PIERCE` : `⚡ ${Math.round(cf.angleDeg)}° XFIRE`,
        lx,
        ly,
      )
      ctx.restore()
    }

    for (const cf of activeCrossfires || []) {
      drawArc(cf, 0.85, false)
    }
    compactInPlace(this.crossfireFlashes, fxDt)
    for (let i = 0; i < this.crossfireFlashes.length; i++) {
      const fl = this.crossfireFlashes[i]
      drawArc(fl, fl.life / fl.maxLife, true)
    }
  }

  _drawTacticalOverlay(ctx, snap) {
    const byId = new Map(snap.bots.map((b) => [b.id, b]))
    for (const b of snap.bots) {
      if (!b.alive) continue
      const sm = this.smoothBots.get(b.id) || b
      const col = b.team === 'blue' ? 'rgba(34,211,238,0.42)' : 'rgba(251,55,105,0.38)'

      if (b.id === this.hoveredBotId || b.id === this.selectedBotId) {
        const range = b.role === 'vanguard' ? 235 : b.role === 'striker' ? 325 : 440
        ctx.save()
        ctx.strokeStyle = b.team === 'blue' ? 'rgba(34,211,238,0.28)' : 'rgba(251,55,105,0.28)'
        ctx.setLineDash([5, 6])
        ctx.lineWidth = 1.4
        ctx.beginPath()
        ctx.arc(sm.x, sm.y, range, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }

      if (b.action?.kind === 'move' || b.action?.kind === 'dash') {
        ctx.save()
        ctx.strokeStyle = col
        ctx.setLineDash([4, 5])
        ctx.lineWidth = 1.3
        ctx.beginPath()
        ctx.moveTo(sm.x, sm.y)
        ctx.lineTo(b.action.x, b.action.y)
        ctx.stroke()
        ctx.restore()
      } else if (b.action?.kind === 'firePoint') {
        ctx.save()
        ctx.strokeStyle = b.team === 'blue' ? 'rgba(34,211,238,0.58)' : 'rgba(251,55,105,0.58)'
        ctx.setLineDash([5, 3])
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(sm.x, sm.y)
        ctx.lineTo(b.action.x, b.action.y)
        ctx.stroke()
        ctx.restore()
      } else if (b.targetId && byId.has(b.targetId)) {
        const tgt = this.smoothBots.get(b.targetId) || byId.get(b.targetId)
        ctx.save()
        ctx.strokeStyle = b.action?.kind === 'heal' ? 'rgba(52,211,153,0.45)' : col
        ctx.setLineDash([3, 4])
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.moveTo(sm.x, sm.y)
        ctx.lineTo(tgt.x, tgt.y)
        ctx.stroke()
        ctx.restore()
      }

      // Kinodynamic & Ballistic Geometry Overlay (computed live inside bot's QuickJS sandbox)
      const geom = b.geomTelemetry
      if (geom) {
        // 1. Raycast Sightline Cones & Occlusion Hits
        if (Array.isArray(geom.rays)) {
          for (const ray of geom.rays) {
            const ang = Math.atan2(ray.hitY - ray.y1, ray.hitX - ray.x1)
            const rLen = Math.hypot(ray.hitX - ray.x1, ray.hitY - ray.y1)
            if (rLen > 6) {
              ctx.save()
              // Translucent sightline cone wedge
              ctx.fillStyle = ray.clear ? 'rgba(52, 211, 153, 0.065)' : 'rgba(251, 146, 60, 0.08)'
              ctx.beginPath()
              ctx.moveTo(ray.x1, ray.y1)
              ctx.arc(ray.x1, ray.y1, Math.min(rLen, 260), ang - 0.065, ang + 0.065)
              ctx.closePath()
              ctx.fill()

              // Crisp center ray
              ctx.strokeStyle = ray.clear ? 'rgba(52, 211, 153, 0.48)' : 'rgba(251, 146, 60, 0.62)'
              ctx.lineWidth = 1.2
              ctx.setLineDash(ray.clear ? [4, 4] : [2, 3])
              ctx.beginPath()
              ctx.moveTo(ray.x1, ray.y1)
              ctx.lineTo(ray.hitX, ray.hitY)
              ctx.stroke()
              ctx.setLineDash([])

              // Occlusion hit X marker
              if (!ray.clear) {
                ctx.strokeStyle = '#fb923c'
                ctx.lineWidth = 1.8
                ctx.beginPath()
                ctx.moveTo(ray.hitX - 4, ray.hitY - 4)
                ctx.lineTo(ray.hitX + 4, ray.hitY + 4)
                ctx.moveTo(ray.hitX + 4, ray.hitY - 4)
                ctx.lineTo(ray.hitX - 4, ray.hitY + 4)
                ctx.stroke()
              }
              ctx.restore()
            }
          }
        }

        // 2. Ballistic Lead Reticle & Velocity Intercept Vector
        if (geom.lead) {
          const ld = geom.lead
          const leadCol = ld.clearShot ? (b.team === 'blue' ? '#22d3ee' : '#fb3769') : '#f59e0b'
          ctx.save()
          // Enemy velocity projection line to intercept point
          if (ld.targetId && byId.has(ld.targetId)) {
            const tgt = this.smoothBots.get(ld.targetId) || byId.get(ld.targetId)
            ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)'
            ctx.setLineDash([3, 3])
            ctx.lineWidth = 1.2
            ctx.beginPath()
            ctx.moveTo(tgt.x, tgt.y)
            ctx.lineTo(ld.x, ld.y)
            ctx.stroke()
            ctx.setLineDash([])
          }

          // Reticle crosshair at predicted intercept (ld.x, ld.y)
          ctx.translate(ld.x, ld.y)
          ctx.strokeStyle = leadCol
          ctx.lineWidth = 1.5
          ctx.globalAlpha = 0.88
          ctx.beginPath()
          ctx.arc(0, 0, 8.5, 0, Math.PI * 2)
          ctx.stroke()

          // Rotating outer ticks
          ctx.save()
          ctx.rotate(this.time * 2.4)
          for (let k = 0; k < 4; k++) {
            const a = (Math.PI / 2) * k
            ctx.beginPath()
            ctx.moveTo(Math.cos(a) * 5, Math.sin(a) * 5)
            ctx.lineTo(Math.cos(a) * 12, Math.sin(a) * 12)
            ctx.stroke()
          }
          ctx.restore()

          ctx.fillStyle = '#ffffff'
          ctx.beginPath()
          ctx.arc(0, 0, 1.8, 0, Math.PI * 2)
          ctx.fill()

          ctx.font = '700 8.5px ui-monospace, monospace'
          ctx.textAlign = 'center'
          ctx.fillStyle = leadCol
          ctx.fillText(`LEAD ${ld.interceptTicks}t`, 0, -13)
          ctx.restore()
        }

        // 3. Incoming Projectile Threat Warning & Perpendicular Dodge Vector Arrow
        if (Array.isArray(geom.threats) && geom.threats.length) {
          const th = geom.threats[0]
          if (th?.dodgeVec) {
            ctx.save()
            // Threat line from incoming projectile
            ctx.strokeStyle = 'rgba(251, 113, 133, 0.5)'
            ctx.setLineDash([2, 3])
            ctx.lineWidth = 1.3
            ctx.beginPath()
            ctx.moveTo(th.x, th.y)
            ctx.lineTo(sm.x, sm.y)
            ctx.stroke()
            ctx.setLineDash([])

            // Perpendicular dodge vector arrow
            const arrowLen = 46
            const ex = sm.x + th.dodgeVec.dx * arrowLen
            const ey = sm.y + th.dodgeVec.dy * arrowLen
            const ang = Math.atan2(th.dodgeVec.dy, th.dodgeVec.dx)
            ctx.strokeStyle = '#bef264'
            ctx.fillStyle = '#bef264'
            ctx.lineWidth = 2.2
            ctx.beginPath()
            ctx.moveTo(sm.x, sm.y)
            ctx.lineTo(ex, ey)
            ctx.stroke()

            ctx.beginPath()
            ctx.moveTo(ex, ey)
            ctx.lineTo(ex - Math.cos(ang - 0.45) * 8, ey - Math.sin(ang - 0.45) * 8)
            ctx.lineTo(ex - Math.cos(ang + 0.45) * 8, ey - Math.sin(ang + 0.45) * 8)
            ctx.closePath()
            ctx.fill()

            ctx.font = '800 8.5px ui-monospace, monospace'
            ctx.textAlign = 'center'
            ctx.fillStyle = '#d9f99d'
            ctx.fillText(`DODGE ${th.etaTicks}t`, ex, ey - 7)
            ctx.restore()
          }
        }

        // 4. Shadow-Polygon Cover Spot Marker
        if (geom.cover) {
          const cv = geom.cover
          ctx.save()
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)'
          ctx.setLineDash([3, 4])
          ctx.lineWidth = 1.1
          ctx.beginPath()
          ctx.moveTo(sm.x, sm.y)
          ctx.lineTo(cv.x, cv.y)
          ctx.stroke()
          ctx.setLineDash([])
          ctx.translate(cv.x, cv.y)
          ctx.strokeStyle = '#38bdf8'
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.moveTo(0, -6)
          ctx.lineTo(6, 0)
          ctx.lineTo(0, 6)
          ctx.lineTo(-6, 0)
          ctx.closePath()
          ctx.stroke()
          ctx.restore()
        }

        // 5. Analytical Ricochet Bank-Shot Preview Trajectory
        if (geom.bankShot) {
          const bk = geom.bankShot
          const tgt = bk.targetId && byId.has(bk.targetId) ? this.smoothBots.get(bk.targetId) || byId.get(bk.targetId) : null
          ctx.save()
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)'
          ctx.setLineDash([5, 4])
          ctx.lineWidth = 1.6
          ctx.beginPath()
          ctx.moveTo(sm.x, sm.y)
          ctx.lineTo(bk.bounceX, bk.bounceY)
          if (tgt) ctx.lineTo(tgt.x, tgt.y)
          ctx.stroke()
          ctx.setLineDash([])

          ctx.translate(bk.bounceX, bk.bounceY)
          ctx.fillStyle = '#fde047'
          ctx.beginPath()
          ctx.moveTo(0, -5.5)
          ctx.lineTo(5.5, 0)
          ctx.lineTo(0, 5.5)
          ctx.lineTo(-5.5, 0)
          ctx.closePath()
          ctx.fill()
          ctx.font = '800 8.5px ui-monospace, monospace'
          ctx.textAlign = 'center'
          ctx.fillStyle = '#fde047'
          ctx.fillText('BANK +25%', 0, -9)
          ctx.restore()
        }
      }

      if (b.lastDecide && snap.tick - b.lastDecide.tick <= 85) {
        let pctText = ''
        if (Array.isArray(b.lastDecide.probabilities)) {
          const hit = b.lastDecide.probabilities.find((p) => p.value === b.lastDecide.value)
          if (hit) pctText = ` ${Math.round(hit.probability * 100)}%`
        }
        const label = `⚡ ${b.lastDecide.value}${pctText}`
        ctx.save()
        ctx.font = '700 9.5px ui-monospace, monospace'
        const tw = ctx.measureText(label).width + 10
        const bx = sm.x - tw / 2
        const by = sm.y - b.radius - 30
        ctx.fillStyle = 'rgba(5, 10, 24, 0.88)'
        ctx.strokeStyle = '#34d399'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.roundRect(bx, by, tw, 15, 4)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#6ee7b7'
        ctx.textAlign = 'center'
        ctx.fillText(label, sm.x, by + 10.5)
        ctx.restore()
      }
    }
  }

  _drawBot(ctx, b) {
    const sm = this.smoothBots.get(b.id) || b
    const mainCol = b.team === 'blue' ? '#22d3ee' : '#fb3769'
    const darkCol = b.team === 'blue' ? '#082f49' : '#4c0519'
    const isSel = b.id === this.selectedBotId || b.id === this.hoveredBotId

    ctx.save()
    ctx.translate(sm.x, sm.y)

    // Cloak predator shimmer transparency + distortion ring
    if (b.cloaked > 0) {
      const shimmer = 0.36 + 0.16 * Math.sin(this.time * 22)
      ctx.globalAlpha = shimmer
      ctx.strokeStyle = '#e879f9'
      ctx.lineWidth = 1.5
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.arc(0, 0, b.radius + 7, this.time * 5, this.time * 5 + Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
    }

    if (isSel) {
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.arc(0, 0, b.radius + 7, 0, Math.PI * 2)
      ctx.stroke()
    }

    if (b.overcharged > 0) {
      ctx.strokeStyle = '#fbbf24'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.arc(0, 0, b.radius + 5, 0, Math.PI * 2)
      ctx.stroke()
    }

    if (b.empSlowed > 0) {
      ctx.strokeStyle = '#a78bfa'
      ctx.lineWidth = 2
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.arc(0, 0, b.radius + 6, this.time * 3, this.time * 3 + Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
    }

    ctx.save()
    ctx.rotate(sm.angle)

    if (b.role === 'vanguard') {
      ctx.fillStyle = darkCol
      ctx.strokeStyle = mainCol
      ctx.lineWidth = 2.4
      ctx.beginPath()
      ctx.moveTo(16, -9)
      ctx.lineTo(16, 9)
      ctx.lineTo(4, 17)
      ctx.lineTo(-14, 14)
      ctx.lineTo(-18, 0)
      ctx.lineTo(-14, -14)
      ctx.lineTo(4, -17)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = mainCol
      ctx.fillRect(10, -6, 11, 12)
    } else if (b.role === 'striker') {
      ctx.fillStyle = darkCol
      ctx.strokeStyle = mainCol
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.moveTo(18, 0)
      ctx.lineTo(-10, 14)
      ctx.lineTo(-6, 0)
      ctx.lineTo(-10, -14)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(10, -3.5, 9, 2.5)
      ctx.fillRect(10, 1, 9, 2.5)
    } else {
      ctx.fillStyle = darkCol
      ctx.strokeStyle = mainCol
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.moveTo(14, 0)
      ctx.lineTo(0, 14)
      ctx.lineTo(-14, 0)
      ctx.lineTo(0, -14)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = mainCol
      ctx.fillRect(4, -2.5, 20, 5)
    }

    ctx.fillStyle = b.cloaked > 0 ? '#e879f9' : b.overcharged > 0 ? '#fde047' : '#ffffff'
    ctx.beginPath()
    ctx.arc(0, 0, 3.6, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // Hexagonal Shield Wall bubble
    if (b.shielded > 0) {
      ctx.strokeStyle = '#67e8f9'
      ctx.fillStyle = 'rgba(34, 211, 238, 0.16)'
      ctx.lineWidth = 2.4
      ctx.beginPath()
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i + this.time * 1.4
        const px = Math.cos(a) * (b.radius + 9)
        const py = Math.sin(a) * (b.radius + 9)
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }

    // Phase Reflector spinning gold/cyan prism arcs!
    if (b.reflecting > 0) {
      ctx.save()
      ctx.globalAlpha = 0.95
      ctx.strokeStyle = '#fde047'
      ctx.lineWidth = 3.2
      for (let k = 0; k < 3; k++) {
        const a0 = this.time * 6 + (k * Math.PI * 2) / 3
        ctx.beginPath()
        ctx.arc(0, 0, b.radius + 10, a0, a0 + 1.15)
        ctx.stroke()
      }
      ctx.restore()
    }

    // Name, Module icon & HP bar
    ctx.globalAlpha = b.cloaked > 0 ? 0.65 : 1
    const hpFrac = Math.max(0, b.hp / b.maxHp)
    const barW = 36
    ctx.fillStyle = 'rgba(2, 6, 18, 0.78)'
    ctx.fillRect(-barW / 2, b.radius + 6, barW, 4.5)
    ctx.fillStyle = hpFrac > 0.35 ? mainCol : '#facc15'
    ctx.fillRect(-barW / 2, b.radius + 6, barW * hpFrac, 4.5)

    const modBadge = b.module === 'cloak' ? ' 👻' : b.module === 'mine' ? ' 💣' : b.module === 'turret' ? ' 🔫' : b.module === 'reflect' ? ' 🪞' : ''
    ctx.font = '700 10px Inter, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = '#e2e8f0'
    ctx.fillText(`${b.name} v${b.version}${modBadge}`, 0, -b.radius - 7)
    ctx.restore()
  }
}
