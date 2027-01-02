// Chronicle Forge — High-DPI Canvas 2D Tactical Dungeon Renderer & Procedural Web Audio Synthesizer.

const GRID_W = 11
const GRID_H = 9
const TILE = 80

export class SoundEngine {
  constructor() {
    this.ctx = null
    let savedMuted = false
    try {
      savedMuted = localStorage.getItem('chronicle_audio_muted') === '1'
    } catch {
      // ignore storage errors
    }
    this.muted = savedMuted
    this.unlocked = false
  }
  unlockOnGesture() {
    if (this.muted || this.unlocked) return
    this.unlocked = true
    this.ensure()
  }
  ensure() {
    if (this.muted) return null
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext
      if (AC) this.ctx = new AC()
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {})
    return this.ctx
  }
  toggleMute() {
    this.muted = !this.muted
    try {
      localStorage.setItem('chronicle_audio_muted', this.muted ? '1' : '0')
    } catch {
      // ignore storage errors
    }
    if (!this.muted) this.ensure()
    return this.muted
  }
  play(kind) {
    const ctx = this.ensure()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = (type, f1, f2, dur, gain = 0.12, delay = 0) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = type
      o.frequency.setValueAtTime(f1, now + delay)
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), now + delay + dur)
      g.gain.setValueAtTime(gain, now + delay)
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + dur)
      o.connect(g).connect(ctx.destination)
      o.start(now + delay)
      o.stop(now + delay + dur + 0.02)
    }

    if (kind === 'bash' || kind === 'knockback') {
      osc('sawtooth', 160, 48, 0.18, 0.16)
      osc('triangle', 520, 180, 0.12, 0.1, 0.03)
    } else if (kind === 'frost_nova' || kind === 'shatter') {
      osc('sine', 1200, 2100, 0.14, 0.11)
      osc('triangle', 1680, 740, 0.22, 0.1, 0.06)
      osc('sine', 2400, 960, 0.18, 0.08, 0.11)
    } else if (kind === 'arcane_bolt' || kind === 'blink') {
      osc('sine', 420, 1180, 0.16, 0.11)
      osc('triangle', 880, 320, 0.14, 0.08, 0.05)
    } else if (kind === 'arrow' || kind === 'volley') {
      osc('triangle', 740, 260, 0.11, 0.11)
      if (kind === 'volley') {
        osc('triangle', 820, 310, 0.1, 0.09, 0.06)
        osc('triangle', 680, 240, 0.1, 0.09, 0.12)
      }
    } else if (kind === 'heal' || kind === 'shrine') {
      osc('sine', 523, 659, 0.16, 0.1)
      osc('sine', 659, 784, 0.18, 0.1, 0.09)
      osc('sine', 784, 1046, 0.24, 0.09, 0.18)
    } else if (kind === 'acid_flask') {
      osc('sawtooth', 360, 150, 0.2, 0.09)
      osc('sine', 640, 900, 0.14, 0.07, 0.06)
    } else if (kind === 'chest' || kind === 'forge') {
      osc('triangle', 440, 660, 0.14, 0.12)
      osc('triangle', 660, 880, 0.18, 0.12, 0.09)
      osc('sine', 880, 1320, 0.25, 0.11, 0.17)
    } else if (kind === 'floor_banner' || kind === 'victory') {
      osc('sawtooth', 146, 220, 0.32, 0.11)
      osc('triangle', 293, 440, 0.38, 0.1, 0.14)
    } else if (kind === 'chain_lightning') {
      osc('sawtooth', 1480, 420, 0.14, 0.12)
      osc('square', 980, 1760, 0.12, 0.08, 0.05)
      osc('sawtooth', 1320, 340, 0.16, 0.1, 0.1)
    } else if (kind === 'inferno') {
      osc('sawtooth', 140, 62, 0.34, 0.16)
      osc('triangle', 320, 110, 0.28, 0.11, 0.04)
      osc('sawtooth', 220, 80, 0.25, 0.1, 0.11)
    } else if (kind === 'ice_skid') {
      osc('sine', 1650, 880, 0.18, 0.1)
      osc('sawtooth', 190, 52, 0.16, 0.15, 0.14)
    } else if (kind === 'brittle_crystal') {
      osc('sine', 2100, 3200, 0.12, 0.11)
      osc('triangle', 1760, 920, 0.22, 0.1, 0.05)
    } else if (kind === 'chrono_shift') {
      osc('sawtooth', 110, 440, 0.42, 0.15)
      osc('sine', 880, 220, 0.48, 0.13, 0.12)
      osc('triangle', 523, 1046, 0.45, 0.12, 0.24)
    } else if (kind === 'bond_combo' || kind === 'setup_finisher') {
      osc('sine', 587, 880, 0.16, 0.11)
      osc('triangle', 880, 1174, 0.22, 0.1, 0.08)
      if (kind === 'setup_finisher') osc('sine', 1174, 1568, 0.24, 0.1, 0.15)
    } else if (kind === 'keg_blast') {
      osc('sawtooth', 120, 34, 0.4, 0.2)
      osc('square', 260, 72, 0.28, 0.13, 0.03)
      osc('triangle', 480, 110, 0.22, 0.11, 0.08)
    } else if (kind === 'prism_beam') {
      osc('sine', 1320, 2640, 0.18, 0.11)
      osc('triangle', 1760, 980, 0.24, 0.1, 0.05)
      osc('sine', 2200, 1480, 0.2, 0.09, 0.11)
    } else if (kind === 'temporal_snare') {
      osc('sawtooth', 620, 210, 0.24, 0.11)
      osc('sine', 920, 440, 0.2, 0.09, 0.06)
    } else if (kind === 'enemy_attack') {
      osc('sawtooth', 210, 75, 0.22, 0.13)
    } else {
      osc('triangle', 420, 190, 0.1, 0.09)
    }
  }
}

export class DungeonBoard {
  constructor(canvas, { onHover, onClick, sound }) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.onHover = onHover
    this.onClick = onClick
    this.sound = sound

    this.state = null
    this.selectedHeroId = 'seraphina'
    this.hoverTile = null
    this.highlights = [] // { x, y, kind: 'move' | 'target' }
    this.seenFxId = 0
    this.activeFx = []
    this.popups = []
    this.shake = 0
    this.chronoFlash = 0
    this.time = 0
    this.lastFrameTs = 0
    // Pre-allocated Elemental Particle Pool (260 pooled slots, zero GC churn)
    this.particlePool = Array.from({ length: 260 }, () => ({
      active: false,
      kind: 'spark', // 'lava' | 'frost' | 'acid' | 'keg' | 'prism' | 'heal' | 'spark'
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      gravity: 0,
      drag: 0.96,
      size: 3,
      rot: 0,
      vrot: 0,
      life: 0,
      maxLife: 1,
      color: '#ffffff',
    }))
    this.poolCursor = 0
    this.ambientTimer = 0

    this._bindInput()
    this._loop = this._loop.bind(this)
    requestAnimationFrame(this._loop)
  }

  _bindInput() {
    const toTile = (ev) => {
      const rect = this.canvas.getBoundingClientRect()
      const sx = ((ev.clientX - rect.left) / rect.width) * this.canvas.width
      const sy = ((ev.clientY - rect.top) / rect.height) * this.canvas.height
      const x = Math.floor(sx / TILE)
      const y = Math.floor(sy / TILE)
      if (x < 0 || x >= GRID_W || y < 0 || y >= GRID_H) return null
      return { x, y, clientX: ev.clientX - rect.left, clientY: ev.clientY - rect.top }
    }
    this.canvas.addEventListener('mousemove', (ev) => {
      const t = toTile(ev)
      this.hoverTile = t
      this.onHover?.(t)
    })
    this.canvas.addEventListener('mouseleave', () => {
      this.hoverTile = null
      this.onHover?.(null)
    })
    this.canvas.addEventListener('click', (ev) => {
      const t = toTile(ev)
      if (t) this.onClick?.(t)
    })
  }

  setState(nextState, { selectedHeroId, highlights = [] } = {}) {
    this.state = nextState
    if (selectedHeroId) this.selectedHeroId = selectedHeroId
    this.highlights = highlights

    // Ingest new VFX events
    for (const fx of nextState?.fx || []) {
      if (fx.id <= this.seenFxId) continue
      this.seenFxId = fx.id
      this._spawnFx(fx)
    }
  }

  _allocParticle(opts) {
    const pool = this.particlePool
    for (let i = 0; i < pool.length; i++) {
      const idx = (this.poolCursor + i) % pool.length
      if (!pool[idx].active) {
        this.poolCursor = (idx + 1) % pool.length
        Object.assign(pool[idx], opts, { active: true })
        return
      }
    }
    const slot = pool[this.poolCursor]
    this.poolCursor = (this.poolCursor + 1) % pool.length
    Object.assign(slot, opts, { active: true })
  }

  _emitElementalBurst(kind, tileX, tileY, extra = {}) {
    const cx = tileX * TILE + TILE / 2
    const cy = tileY * TILE + TILE / 2
    if (kind === 'lava') {
      for (let i = 0; i < 18; i++) {
        const ang = -Math.PI * (0.15 + Math.random() * 0.7)
        const spd = 70 + Math.random() * 140
        this._allocParticle({
          kind: 'lava',
          x: cx + (Math.random() - 0.5) * 26,
          y: cy + (Math.random() - 0.5) * 18,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          gravity: 340,
          drag: 0.98,
          size: 3 + Math.random() * 3.5,
          rot: 0,
          vrot: 0,
          life: 0.48 + Math.random() * 0.34,
          maxLife: 0.82,
          color: i % 3 === 0 ? '#fef08a' : i % 2 === 0 ? '#fb923c' : '#ef4444',
        })
      }
    } else if (kind === 'frost') {
      for (let i = 0; i < 24; i++) {
        const ang = (Math.PI * 2 * i) / 24 + (Math.random() - 0.5) * 0.22
        const spd = 75 + Math.random() * 155
        this._allocParticle({
          kind: 'frost',
          x: cx,
          y: cy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          gravity: 30,
          drag: 0.93,
          size: 4 + Math.random() * 4.5,
          rot: ang,
          vrot: (Math.random() - 0.5) * 8,
          life: 0.52 + Math.random() * 0.35,
          maxLife: 0.87,
          color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#bae6fd' : '#38bdf8',
        })
      }
    } else if (kind === 'acid') {
      for (let i = 0; i < 20; i++) {
        this._allocParticle({
          kind: 'acid',
          x: cx + (Math.random() - 0.5) * 44,
          y: cy + (Math.random() - 0.5) * 32,
          vx: (Math.random() - 0.5) * 38,
          vy: -(28 + Math.random() * 68),
          gravity: -18,
          drag: 0.97,
          size: 3.2 + Math.random() * 4.8,
          rot: 0,
          vrot: 0,
          life: 0.55 + Math.random() * 0.45,
          maxLife: 1.0,
          color: i % 2 === 0 ? '#bef264' : '#84cc16',
        })
      }
    } else if (kind === 'keg') {
      for (let i = 0; i < 42; i++) {
        const ang = Math.random() * Math.PI * 2
        const spd = 90 + Math.random() * 210
        const isSmoke = i >= 30
        this._allocParticle({
          kind: isSmoke ? 'spark' : 'keg',
          x: cx + (Math.random() - 0.5) * 18,
          y: cy + (Math.random() - 0.5) * 18,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - (isSmoke ? 40 : 15),
          gravity: isSmoke ? -35 : 160,
          drag: isSmoke ? 0.91 : 0.93,
          size: isSmoke ? 8 + Math.random() * 7 : 3.5 + Math.random() * 5,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 6,
          life: 0.48 + Math.random() * 0.45,
          maxLife: 0.93,
          color: isSmoke ? '#475569' : i % 3 === 0 ? '#fef08a' : i % 2 === 0 ? '#fb923c' : '#dc2626',
        })
      }
    } else if (kind === 'prism') {
      const rays = extra.rays || []
      const count = 26
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.15
        const spd = 130 + Math.random() * 190
        this._allocParticle({
          kind: 'prism',
          x: cx,
          y: cy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          gravity: 0,
          drag: 0.92,
          size: 3 + Math.random() * 3,
          rot: ang,
          vrot: 0,
          life: 0.34 + Math.random() * 0.24,
          maxLife: 0.58,
          color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#67e8f9' : '#38bdf8',
        })
      }
      for (const r of rays) {
        for (const t of (r.tiles || []).slice(0, 6)) {
          this._allocParticle({
            kind: 'prism',
            x: t.x * TILE + TILE / 2,
            y: t.y * TILE + TILE / 2,
            vx: (Math.random() - 0.5) * 90,
            vy: (Math.random() - 0.5) * 90,
            gravity: 0,
            drag: 0.9,
            size: 2.5 + Math.random() * 2,
            rot: Math.random() * Math.PI * 2,
            vrot: 0,
            life: 0.36,
            maxLife: 0.36,
            color: '#a5f3fc',
          })
        }
      }
    } else if (kind === 'heal') {
      for (let i = 0; i < 18; i++) {
        this._allocParticle({
          kind: 'heal',
          x: cx + (Math.random() - 0.5) * 42,
          y: cy + 16 + (Math.random() - 0.5) * 18,
          vx: (Math.random() - 0.5) * 24,
          vy: -(38 + Math.random() * 54),
          gravity: -12,
          drag: 0.97,
          size: 3.2 + Math.random() * 3.2,
          rot: 0,
          vrot: 0,
          life: 0.65 + Math.random() * 0.45,
          maxLife: 1.1,
          color: i % 3 === 0 ? '#fef08a' : '#6ee7b7',
        })
      }
    }
  }

  _spawnFx(fx) {
    const now = performance.now()
    if (fx.kind === 'damage') {
      const label = fx.comboLabel ? `${fx.comboLabel} -${fx.amount}` : fx.blocked ? `-${fx.amount} (${fx.blocked} blk)` : `-${fx.amount}`
      const color =
        fx.element === 'lava'
          ? '#fb923c'
          : fx.element === 'acid'
            ? '#a3e635'
            : fx.element === 'frost' || fx.element === 'arcane'
              ? '#7dd3fc'
              : fx.comboLabel
                ? '#fde047'
                : '#fda4af'
      this.popups.push({ x: fx.x, y: fx.y, text: label, color, start: now, dur: fx.comboLabel ? 1400 : 1050, big: Boolean(fx.comboLabel || fx.killed) })
      if (fx.element === 'lava') this._emitElementalBurst('lava', fx.x, fx.y)
      else if (fx.element === 'acid') this._emitElementalBurst('acid', fx.x, fx.y)
      else if (fx.element === 'frost') this._emitElementalBurst('frost', fx.x, fx.y)
      else if (fx.element === 'arcane') this._emitElementalBurst('prism', fx.x, fx.y)
      if (fx.comboLabel || fx.amount >= 20) this.shake = Math.max(this.shake, 7)
    } else if (fx.kind === 'heal') {
      this.popups.push({ x: fx.x, y: fx.y, text: `+${fx.amount} HP`, color: '#6ee7b7', start: now, dur: 1100, big: false })
      this._emitElementalBurst('heal', fx.x, fx.y)
      this.sound?.play('heal')
    } else if (fx.kind === 'status') {
      this.popups.push({ x: fx.x, y: fx.y, text: fx.text, color: fx.color || '#7dd3fc', start: now, dur: 1100, big: true })
    } else if (fx.kind === 'chest') {
      this.popups.push({ x: fx.x, y: fx.y, text: `✦ ${fx.text}`, color: '#fde047', start: now, dur: 1500, big: true })
      this.sound?.play('chest')
    } else if (fx.kind === 'shrine') {
      this.popups.push({ x: fx.x, y: fx.y, text: '✦ SHRINE RESTORED', color: '#7dd3fc', start: now, dur: 1200, big: true })
      this._emitElementalBurst('heal', fx.x, fx.y)
      this.sound?.play('shrine')
    } else if (fx.kind === 'chrono_shift') {
      this.activeFx.push({ ...fx, start: now, dur: 1400 })
      this.shake = Math.max(this.shake, 16)
      this.chronoFlash = 1.0
      this.popups.push({ x: fx.x, y: fx.y, text: fx.text || '⏳ CHRONO-SHIFT: PHASE II!', color: '#f0abfc', start: now, dur: 1900, big: true })
      this.sound?.play('chrono_shift')
    } else if (fx.kind === 'bond_combo' || fx.kind === 'setup_finisher') {
      this.activeFx.push({ ...fx, start: now, dur: fx.kind === 'setup_finisher' ? 1050 : 850 })
      this.popups.push({
        x: fx.targetX ?? fx.toX,
        y: fx.targetY ?? fx.toY,
        text: fx.text || '✦ SYNERGY BOND!',
        color: '#fde047',
        start: now,
        dur: 1550,
        big: true,
      })
      if (fx.kind === 'setup_finisher') this.shake = Math.max(this.shake, 8)
      this.sound?.play(fx.kind)
    } else {
      const longFx = ['frost_nova', 'volley', 'chain_lightning', 'inferno', 'ice_skid', 'brittle_crystal', 'keg_blast', 'prism_beam', 'temporal_snare'].includes(fx.kind)
      this.activeFx.push({ ...fx, start: now, dur: longFx ? 820 : 480 })
      if (fx.kind === 'frost_nova' || fx.kind === 'shatter' || fx.kind === 'brittle_crystal') {
        this._emitElementalBurst('frost', fx.x ?? fx.toX ?? 5, fx.y ?? fx.toY ?? 4)
      } else if (fx.kind === 'acid_flask') {
        this._emitElementalBurst('acid', fx.x ?? fx.toX ?? 5, fx.y ?? fx.toY ?? 4)
      } else if (fx.kind === 'keg_blast') {
        this._emitElementalBurst('keg', fx.x ?? 5, fx.y ?? 4)
      } else if (fx.kind === 'inferno') {
        this._emitElementalBurst('lava', fx.x ?? 5, fx.y ?? 4)
      } else if (fx.kind === 'prism_beam') {
        this._emitElementalBurst('prism', fx.prismX ?? fx.x ?? 5, fx.prismY ?? fx.y ?? 4, { rays: fx.rays })
      } else if (fx.kind === 'chain_lightning' || fx.kind === 'arcane_bolt') {
        this._emitElementalBurst('prism', fx.toX ?? fx.x ?? 5, fx.toY ?? fx.y ?? 4)
      }
      if (fx.kind === 'knockback' || fx.kind === 'pillar_break' || fx.kind === 'ice_skid' || fx.kind === 'inferno' || fx.kind === 'keg_blast') {
        this.shake = Math.max(this.shake, fx.kind === 'keg_blast' ? 14 : 10)
      }
      if (
        [
          'bash',
          'knockback',
          'frost_nova',
          'shatter',
          'arcane_bolt',
          'blink',
          'arrow',
          'volley',
          'acid_flask',
          'enemy_attack',
          'forge',
          'floor_banner',
          'victory',
          'chain_lightning',
          'inferno',
          'ice_skid',
          'brittle_crystal',
          'keg_blast',
          'prism_beam',
          'temporal_snare',
        ].includes(fx.kind)
      ) {
        this.sound?.play(fx.kind)
      }
    }
  }

  _loop(ts) {
    const dt = this.lastFrameTs ? Math.min(0.05, Math.max(0.008, (ts - this.lastFrameTs) / 1000)) : 0.016
    this.lastFrameTs = ts
    this.time = ts * 0.001
    this._render(ts, dt)
    requestAnimationFrame(this._loop)
  }

  _render(now, dt = 0.016) {
    const ctx = this.ctx
    const W = this.canvas.width
    const H = this.canvas.height
    ctx.save()

    if (this.shake > 0.2) {
      const dx = (Math.random() - 0.5) * this.shake
      const dy = (Math.random() - 0.5) * this.shake
      ctx.translate(dx, dy)
      this.shake *= 0.86
    } else {
      this.shake = 0
    }

    ctx.fillStyle = '#0a0f14'
    ctx.fillRect(0, 0, W, H)

    if (!this.state) {
      ctx.restore()
      return
    }

    this._drawTiles(ctx)
    this._drawTorches(ctx)
    this._drawHighlights(ctx)
    this._drawTelegraphs(ctx)
    this._drawTacticalGhostPreview(ctx)
    this._drawPartySetupLinks(ctx)
    this._drawUnits(ctx)
    this._drawFx(ctx, now)
    this._updateAndDrawParticles(ctx, dt)
    this._drawPopups(ctx, now)
    this._drawHover(ctx)

    if (this.chronoFlash > 0.01) {
      ctx.save()
      const fg = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.65)
      fg.addColorStop(0, `rgba(240, 171, 252, ${this.chronoFlash * 0.48})`)
      fg.addColorStop(0.55, `rgba(124, 58, 237, ${this.chronoFlash * 0.34})`)
      fg.addColorStop(1, `rgba(15, 23, 42, ${this.chronoFlash * 0.2})`)
      ctx.fillStyle = fg
      ctx.fillRect(0, 0, W, H)
      ctx.restore()
      this.chronoFlash *= 0.92
    }

    ctx.restore()
  }

  _themePalette() {
    const theme = this.state?.floorTheme || 'catacombs'
    if (theme === 'cistern') return { stoneA: '#172323', stoneB: '#121c1d', wall: '#0c1415', rune: '#2dd4bf' }
    if (theme === 'foundry') return { stoneA: '#221a18', stoneB: '#1a1413', wall: '#120d0d', rune: '#f97316' }
    if (theme === 'sanctum') return { stoneA: '#181e2d', stoneB: '#121825', wall: '#0b0f19', rune: '#38bdf8' }
    if (theme === 'throne') return { stoneA: '#221824', stoneB: '#18111b', wall: '#0e0a11', rune: '#f43f5e' }
    return { stoneA: '#1a222b', stoneB: '#151c24', wall: '#0d1218', rune: '#e5b84b' }
  }

  _drawTiles(ctx) {
    const pal = this._themePalette()
    const t = this.time

    for (const tile of this.state.tiles || []) {
      const px = tile.x * TILE
      const py = tile.y * TILE

      if (tile.kind === 'wall') {
        ctx.fillStyle = pal.wall
        ctx.fillRect(px, py, TILE, TILE)
        ctx.strokeStyle = 'rgba(255,255,255,0.04)'
        ctx.strokeRect(px + 2, py + 2, TILE - 4, TILE - 4)
        // Carved stone brick detail
        ctx.fillStyle = 'rgba(255,255,255,0.03)'
        ctx.fillRect(px + 6, py + 6, TILE - 12, 10)
        continue
      }

      // Base carved dungeon flagstone
      ctx.fillStyle = (tile.x + tile.y) % 2 === 0 ? pal.stoneA : pal.stoneB
      ctx.fillRect(px, py, TILE, TILE)
      ctx.strokeStyle = 'rgba(0,0,0,0.42)'
      ctx.lineWidth = 1.5
      ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1)
      ctx.strokeStyle = 'rgba(255,255,255,0.035)'
      ctx.strokeRect(px + 2.5, py + 2.5, TILE - 5, TILE - 5)

      if (tile.rune && tile.kind === 'floor') {
        ctx.save()
        ctx.strokeStyle = pal.rune
        ctx.globalAlpha = 0.08 + 0.04 * Math.sin(t * 2 + tile.x + tile.y)
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.arc(px + TILE / 2, py + TILE / 2, 16, 0, Math.PI * 2)
        ctx.moveTo(px + TILE / 2 - 12, py + TILE / 2)
        ctx.lineTo(px + TILE / 2 + 12, py + TILE / 2)
        ctx.stroke()
        ctx.restore()
      }

      if (tile.kind === 'lava') {
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.1 + tile.x * 1.4 + tile.y)
        const g = ctx.createRadialGradient(px + TILE / 2, py + TILE / 2, 6, px + TILE / 2, py + TILE / 2, TILE * 0.65)
        g.addColorStop(0, `rgba(253, 224, 71, ${0.75 + pulse * 0.2})`)
        g.addColorStop(0.45, '#ea580c')
        g.addColorStop(1, '#7c2d12')
        ctx.fillStyle = g
        ctx.fillRect(px + 3, py + 3, TILE - 6, TILE - 6)
        // Bubbling embers
        ctx.fillStyle = 'rgba(254, 240, 138, 0.85)'
        const bx = px + 22 + Math.sin(t * 2 + tile.x) * 14
        const by = py + 26 + Math.cos(t * 2.4 + tile.y) * 12
        ctx.beginPath()
        ctx.arc(bx, by, 3.2 + pulse * 1.6, 0, Math.PI * 2)
        ctx.fill()
      } else if (tile.kind === 'acid') {
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.8 + tile.x + tile.y * 1.7)
        const g = ctx.createRadialGradient(px + TILE / 2, py + TILE / 2, 5, px + TILE / 2, py + TILE / 2, TILE * 0.6)
        g.addColorStop(0, `rgba(190, 242, 100, ${0.72 + pulse * 0.22})`)
        g.addColorStop(0.55, '#15803d')
        g.addColorStop(1, '#052e16')
        ctx.fillStyle = g
        ctx.fillRect(px + 4, py + 4, TILE - 8, TILE - 8)
        ctx.strokeStyle = 'rgba(190, 242, 100, 0.7)'
        ctx.lineWidth = 1.4
        ctx.beginPath()
        ctx.arc(px + TILE * 0.6, py + TILE * 0.42, 4 + pulse * 3, 0, Math.PI * 2)
        ctx.stroke()
      } else if (tile.kind === 'water') {
        // Animated rippling water pool
        const wave = Math.sin(t * 2.8 + tile.x * 0.9 + tile.y * 1.3)
        const g = ctx.createRadialGradient(px + TILE / 2, py + TILE / 2, 6, px + TILE / 2, py + TILE / 2, TILE * 0.68)
        g.addColorStop(0, `rgba(56, 189, 248, ${0.65 + wave * 0.14})`)
        g.addColorStop(0.58, '#0369a1')
        g.addColorStop(1, '#082f49')
        ctx.fillStyle = g
        ctx.fillRect(px + 3, py + 3, TILE - 6, TILE - 6)
        ctx.save()
        ctx.strokeStyle = `rgba(186, 230, 253, ${0.42 + wave * 0.22})`
        ctx.lineWidth = 1.5
        const r1 = 8 + ((t * 14 + tile.x * 7 + tile.y * 11) % 24)
        ctx.beginPath()
        ctx.arc(px + TILE / 2, py + TILE / 2, r1, 0, Math.PI * 2)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(px + 14, py + 24 + wave * 3)
        ctx.quadraticCurveTo(px + TILE / 2, py + 18 - wave * 3, px + TILE - 14, py + 24 + wave * 3)
        ctx.stroke()
        ctx.restore()
      } else if (tile.kind === 'oil') {
        // Slick glistening iridescent oil pool
        const sheen = 0.5 + 0.5 * Math.sin(t * 2.2 + tile.x * 1.5 - tile.y)
        const g = ctx.createLinearGradient(px + 4, py + 4, px + TILE - 4, py + TILE - 4)
        g.addColorStop(0, '#0f0c18')
        g.addColorStop(0.35 + sheen * 0.18, '#3b1d5a')
        g.addColorStop(0.65, '#134e4a')
        g.addColorStop(1, '#09090b')
        ctx.fillStyle = g
        ctx.fillRect(px + 4, py + 4, TILE - 8, TILE - 8)
        ctx.save()
        ctx.strokeStyle = `rgba(244, 114, 182, ${0.32 + sheen * 0.3})`
        ctx.lineWidth = 1.6
        ctx.beginPath()
        ctx.ellipse(px + TILE * 0.45, py + TILE * 0.48, 22, 11, 0.35 + sheen * 0.2, 0, Math.PI * 2)
        ctx.stroke()
        ctx.fillStyle = `rgba(45, 212, 191, ${0.25 + sheen * 0.2})`
        ctx.beginPath()
        ctx.ellipse(px + TILE * 0.58, py + TILE * 0.35, 10, 4, -0.3, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      } else if (tile.kind === 'ice') {
        // Crackling crystalline ice tile
        const glint = 0.5 + 0.5 * Math.sin(t * 3.4 + tile.x * 2 + tile.y)
        const g = ctx.createLinearGradient(px + 2, py + 2, px + TILE - 2, py + TILE - 2)
        g.addColorStop(0, '#e0f2fe')
        g.addColorStop(0.35, '#7dd3fc')
        g.addColorStop(1, '#0284c7')
        ctx.save()
        ctx.globalAlpha = 0.85
        ctx.fillStyle = g
        ctx.fillRect(px + 3, py + 3, TILE - 6, TILE - 6)
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.55 + glint * 0.35})`
        ctx.lineWidth = 1.5
        ctx.strokeRect(px + 4, py + 4, TILE - 8, TILE - 8)
        // Diagonal crystalline glare & fracture lines
        ctx.beginPath()
        ctx.moveTo(px + 12, py + 18)
        ctx.lineTo(px + 32, py + 10)
        ctx.moveTo(px + 18, py + 58)
        ctx.lineTo(px + 44, py + 38)
        ctx.lineTo(px + 62, py + 52)
        ctx.stroke()
        ctx.restore()
      } else if (tile.kind === 'time_rift') {
        // Swirling Chronomancer Phase-2 Time Rift vortex
        ctx.save()
        const cx = px + TILE / 2
        const cy = py + TILE / 2
        const rg = ctx.createRadialGradient(cx, cy, 4, cx, cy, 36)
        rg.addColorStop(0, 'rgba(253, 224, 71, 0.85)')
        rg.addColorStop(0.45, 'rgba(192, 38, 211, 0.72)')
        rg.addColorStop(1, 'rgba(15, 23, 42, 0.05)')
        ctx.fillStyle = rg
        ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4)
        ctx.strokeStyle = '#f0abfc'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(cx, cy, 22, t * 3.2, t * 3.2 + Math.PI * 1.4)
        ctx.stroke()
        ctx.strokeStyle = '#fde047'
        ctx.lineWidth = 1.8
        ctx.beginPath()
        ctx.arc(cx, cy, 12, -t * 4.5, -t * 4.5 + Math.PI * 1.3)
        ctx.stroke()
        // Spinning clock hand
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.lineTo(cx + Math.cos(t * 5) * 14, cy + Math.sin(t * 5) * 14)
        ctx.stroke()
        ctx.restore()
      } else if (tile.kind === 'snare') {
        ctx.save()
        ctx.strokeStyle = '#34d399'
        ctx.lineWidth = 2.2
        ctx.beginPath()
        ctx.arc(px + TILE / 2, py + TILE / 2, 16, 0, Math.PI * 2)
        for (let a = 0; a < 8; a++) {
          const ang = (a * Math.PI) / 4
          ctx.moveTo(px + TILE / 2 + Math.cos(ang) * 10, py + TILE / 2 + Math.sin(ang) * 10)
          ctx.lineTo(px + TILE / 2 + Math.cos(ang) * 19, py + TILE / 2 + Math.sin(ang) * 19)
        }
        ctx.stroke()
        ctx.restore()
      } else if (tile.kind === 'temporal_snare') {
        // DM Dynamic Counter-Trap: pulsing crimson-violet Temporal Snare Rune!
        ctx.save()
        const cx = px + TILE / 2
        const cy = py + TILE / 2
        const pulse = 0.5 + 0.5 * Math.sin(t * 4.5 + tile.x + tile.y)
        const rg = ctx.createRadialGradient(cx, cy, 4, cx, cy, 32)
        rg.addColorStop(0, `rgba(232, 121, 249, ${0.42 + pulse * 0.25})`)
        rg.addColorStop(0.6, `rgba(244, 63, 94, ${0.22 + pulse * 0.15})`)
        rg.addColorStop(1, 'rgba(15, 23, 42, 0)')
        ctx.fillStyle = rg
        ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4)
        ctx.strokeStyle = '#f0abfc'
        ctx.lineWidth = 2.2
        ctx.beginPath()
        ctx.arc(cx, cy, 20, t * 2, t * 2 + Math.PI * 1.55)
        ctx.stroke()
        ctx.strokeStyle = '#fb7185'
        ctx.lineWidth = 1.8
        ctx.beginPath()
        ctx.arc(cx, cy, 12, -t * 3, -t * 3 + Math.PI * 1.45)
        ctx.stroke()
        for (let a = 0; a < 6; a++) {
          const ang = (a * Math.PI) / 3 + t * 0.8
          ctx.beginPath()
          ctx.moveTo(cx + Math.cos(ang) * 14, cy + Math.sin(ang) * 14)
          ctx.lineTo(cx + Math.cos(ang) * 23, cy + Math.sin(ang) * 23)
          ctx.stroke()
        }
        ctx.fillStyle = '#fde047'
        ctx.beginPath()
        ctx.arc(cx, cy, 3.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      } else if (tile.kind === 'keg') {
        // Glowing Brass Alchemical Keg (3x3 Oil+Fire Domino Prop!)
        ctx.save()
        const cx = px + TILE / 2
        const cy = py + TILE / 2
        const pulse = 0.5 + 0.5 * Math.sin(t * 5.0 + tile.x * 1.3 + tile.y)
        // Warm volatile underglow
        const glow = ctx.createRadialGradient(cx, cy, 6, cx, cy, 34)
        glow.addColorStop(0, `rgba(249, 115, 22, ${0.38 + pulse * 0.25})`)
        glow.addColorStop(1, 'rgba(249, 115, 22, 0)')
        ctx.fillStyle = glow
        ctx.fillRect(px, py, TILE, TILE)
        // Drop shadow
        ctx.fillStyle = 'rgba(0,0,0,0.55)'
        ctx.beginPath()
        ctx.ellipse(cx, cy + 20, 19, 7, 0, 0, Math.PI * 2)
        ctx.fill()
        // Barrel body (crimson-mahogany staves)
        const bg = ctx.createLinearGradient(cx - 17, cy, cx + 17, cy)
        bg.addColorStop(0, '#7c2d12')
        bg.addColorStop(0.45, '#dc2626')
        bg.addColorStop(0.75, '#b91c1c')
        bg.addColorStop(1, '#450a0a')
        ctx.fillStyle = bg
        ctx.strokeStyle = '#f59e0b'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.roundRect(cx - 17, cy - 18, 34, 36, 9)
        ctx.fill()
        ctx.stroke()
        // Glowing brass hoops
        const brass = ctx.createLinearGradient(cx - 18, cy, cx + 18, cy)
        brass.addColorStop(0, '#92400e')
        brass.addColorStop(0.5, '#fde047')
        brass.addColorStop(1, '#92400e')
        ctx.fillStyle = brass
        ctx.fillRect(cx - 18, cy - 11, 36, 4)
        ctx.fillRect(cx - 18, cy + 7, 36, 4)
        // Volatile flame core emblem
        ctx.fillStyle = '#fef08a'
        ctx.beginPath()
        ctx.moveTo(cx, cy - 6)
        ctx.lineTo(cx + 6, cy + 1)
        ctx.lineTo(cx, cy + 6)
        ctx.lineTo(cx - 6, cy + 1)
        ctx.closePath()
        ctx.fill()
        // Sizzling top fuse spark
        const sx = cx + 6 + Math.sin(t * 14 + tile.x) * 2
        const sy = cy - 22 + Math.cos(t * 16 + tile.y) * 1.5
        ctx.strokeStyle = '#d6d3d1'
        ctx.lineWidth = 1.6
        ctx.beginPath()
        ctx.moveTo(cx, cy - 18)
        ctx.quadraticCurveTo(cx + 3, cy - 23, sx, sy)
        ctx.stroke()
        ctx.fillStyle = pulse > 0.5 ? '#fef08a' : '#fb923c'
        ctx.beginPath()
        ctx.arc(sx, sy, 3.2 + pulse * 1.6, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      } else if (tile.kind === 'prism') {
        // Faceted Arcane Reflector Prism (90-degree Beam Splitter!)
        ctx.save()
        const cx = px + TILE / 2
        const cy = py + TILE / 2
        const shimmer = 0.5 + 0.5 * Math.sin(t * 3.8 + tile.x * 1.7 + tile.y)
        // Crystalline cyan/violet halo
        const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, 36)
        halo.addColorStop(0, `rgba(103, 232, 249, ${0.42 + shimmer * 0.25})`)
        halo.addColorStop(0.55, `rgba(167, 139, 250, ${0.22 + shimmer * 0.14})`)
        halo.addColorStop(1, 'rgba(56, 189, 248, 0)')
        ctx.fillStyle = halo
        ctx.fillRect(px, py, TILE, TILE)
        // Pedestal base
        ctx.fillStyle = '#1e293b'
        ctx.strokeStyle = '#64748b'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.ellipse(cx, cy + 16, 19, 7, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
        // Faceted octahedral diamond crystal
        const cg = ctx.createLinearGradient(cx - 16, cy - 22, cx + 16, cy + 16)
        cg.addColorStop(0, '#ecfeff')
        cg.addColorStop(0.35, '#38bdf8')
        cg.addColorStop(0.7, '#a78bfa')
        cg.addColorStop(1, '#1d4ed8')
        ctx.fillStyle = cg
        ctx.strokeStyle = '#e0f2fe'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(cx, cy - 23)
        ctx.lineTo(cx + 16, cy - 2)
        ctx.lineTo(cx, cy + 17)
        ctx.lineTo(cx - 16, cy - 2)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
        // Internal facet refraction lines
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.55 + shimmer * 0.4})`
        ctx.lineWidth = 1.4
        ctx.beginPath()
        ctx.moveTo(cx, cy - 23)
        ctx.lineTo(cx + 4, cy - 2)
        ctx.lineTo(cx, cy + 17)
        ctx.moveTo(cx - 16, cy - 2)
        ctx.lineTo(cx + 16, cy - 2)
        ctx.stroke()
        // Subtle 90-degree reflection tick marks
        ctx.strokeStyle = `rgba(103, 232, 249, ${0.35 + shimmer * 0.35})`
        ctx.lineWidth = 1.5
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          ctx.beginPath()
          ctx.moveTo(cx + dx * 21, cy - 2 + dy * 21)
          ctx.lineTo(cx + dx * 27, cy - 2 + dy * 27)
          ctx.stroke()
        }
        ctx.restore()
      } else if (tile.kind === 'pillar') {
        // Raised carved obsidian/stone pillar
        ctx.fillStyle = 'rgba(0,0,0,0.45)'
        ctx.fillRect(px + 13, py + 15, TILE - 20, TILE - 20)
        const g = ctx.createLinearGradient(px + 10, py + 8, px + TILE - 10, py + TILE - 10)
        g.addColorStop(0, '#526171')
        g.addColorStop(0.5, '#334150')
        g.addColorStop(1, '#1e2730')
        ctx.fillStyle = g
        ctx.fillRect(px + 11, py + 10, TILE - 22, TILE - 22)
        ctx.strokeStyle = '#7c8ea1'
        ctx.lineWidth = 1.5
        ctx.strokeRect(px + 11, py + 10, TILE - 22, TILE - 22)
        if ((tile.hp || 20) < 20) {
          // Cracked pillar visual
          ctx.strokeStyle = '#fbbf24'
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.moveTo(px + 22, py + 16)
          ctx.lineTo(px + 40, py + 38)
          ctx.lineTo(px + 33, py + 58)
          ctx.stroke()
        }
      } else if (tile.kind === 'shrine') {
        const active = (tile.charges || 0) > 0
        const glow = 0.5 + 0.5 * Math.sin(t * 2.8)
        ctx.save()
        if (active) {
          const rg = ctx.createRadialGradient(px + TILE / 2, py + TILE / 2, 4, px + TILE / 2, py + TILE / 2, 34)
          rg.addColorStop(0, `rgba(56, 189, 248, ${0.42 + glow * 0.25})`)
          rg.addColorStop(1, 'rgba(56, 189, 248, 0)')
          ctx.fillStyle = rg
          ctx.fillRect(px, py, TILE, TILE)
        }
        ctx.fillStyle = active ? '#0c4a6e' : '#1e293b'
        ctx.strokeStyle = active ? '#7dd3fc' : '#475569'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(px + TILE / 2, py + TILE / 2, 20, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
        // Crystal diamond
        ctx.fillStyle = active ? '#bae6fd' : '#64748b'
        ctx.beginPath()
        ctx.moveTo(px + TILE / 2, py + 24)
        ctx.lineTo(px + TILE / 2 + 10, py + TILE / 2)
        ctx.lineTo(px + TILE / 2, py + TILE - 24)
        ctx.lineTo(px + TILE / 2 - 10, py + TILE / 2)
        ctx.closePath()
        ctx.fill()
        // Charge pips
        for (let c = 0; c < (tile.charges || 0); c++) {
          ctx.fillStyle = '#38bdf8'
          ctx.beginPath()
          ctx.arc(px + TILE / 2 - 6 + c * 12, py + TILE - 11, 3.2, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.restore()
      } else if (tile.kind === 'chest') {
        const opened = Boolean(tile.opened)
        ctx.save()
        if (!opened) {
          const rg = ctx.createRadialGradient(px + TILE / 2, py + TILE / 2, 4, px + TILE / 2, py + TILE / 2, 34)
          rg.addColorStop(0, 'rgba(250, 204, 21, 0.38)')
          rg.addColorStop(1, 'rgba(250, 204, 21, 0)')
          ctx.fillStyle = rg
          ctx.fillRect(px, py, TILE, TILE)
        }
        ctx.fillStyle = opened ? '#3f3428' : '#78350f'
        ctx.strokeStyle = opened ? '#64748b' : '#facc15'
        ctx.lineWidth = 2
        ctx.fillRect(px + 20, py + 24, 40, 30)
        ctx.strokeRect(px + 20, py + 24, 40, 30)
        ctx.fillStyle = opened ? '#475569' : '#fde047'
        ctx.fillRect(px + 20, py + 35, 40, 4)
        ctx.fillRect(px + 37, py + 32, 6, 10)
        ctx.restore()
      }
    }
  }

  _drawTorches(ctx) {
    const t = this.time
    const sconces = [
      [TILE * 0.5, TILE * 0.5],
      [TILE * (GRID_W - 0.5), TILE * 0.5],
      [TILE * 0.5, TILE * (GRID_H - 0.5)],
      [TILE * (GRID_W - 0.5), TILE * (GRID_H - 0.5)],
      [TILE * 5.5, TILE * 0.5],
      [TILE * 5.5, TILE * (GRID_H - 0.5)],
    ]
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (let i = 0; i < sconces.length; i++) {
      const [sx, sy] = sconces[i]
      const flick = 0.88 + 0.12 * Math.sin(t * 7.3 + i * 2.1) * Math.cos(t * 4.2 + i)
      const rad = 165 * flick
      const g = ctx.createRadialGradient(sx, sy, 3, sx, sy, rad)
      g.addColorStop(0, 'rgba(251, 191, 36, 0.28)')
      g.addColorStop(0.35, 'rgba(234, 88, 12, 0.11)')
      g.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(sx, sy, rad, 0, Math.PI * 2)
      ctx.fill()
      // Torch flame dot
      ctx.fillStyle = '#fde047'
      ctx.beginPath()
      ctx.arc(sx, sy, 4.5 * flick, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  _drawHighlights(ctx) {
    if (!this.highlights?.length) return
    const pulse = 0.45 + 0.25 * Math.sin(this.time * 5)
    for (const h of this.highlights) {
      const px = h.x * TILE
      const py = h.y * TILE
      ctx.fillStyle = h.kind === 'target' ? `rgba(250, 204, 21, ${pulse * 0.42})` : `rgba(45, 212, 191, ${pulse * 0.35})`
      ctx.fillRect(px + 3, py + 3, TILE - 6, TILE - 6)
      ctx.strokeStyle = h.kind === 'target' ? '#fde047' : '#2dd4bf'
      ctx.lineWidth = 2
      ctx.strokeRect(px + 4, py + 4, TILE - 8, TILE - 8)
    }
  }

  _drawTelegraphs(ctx) {
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 5.2)
    for (const e of this.state.enemies || []) {
      if (!e.alive || !e.intent || !e.intent.tiles?.length) continue
      const ex = e.x * TILE + TILE / 2
      const ey = e.y * TILE + TILE / 2

      // Draw crimson danger tiles
      for (const p of e.intent.tiles) {
        const px = p.x * TILE
        const py = p.y * TILE
        ctx.save()
        ctx.fillStyle = `rgba(244, 63, 94, ${0.18 + pulse * 0.16})`
        ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4)
        ctx.strokeStyle = `rgba(251, 113, 133, ${0.65 + pulse * 0.3})`
        ctx.lineWidth = 2
        ctx.strokeRect(px + 3, py + 3, TILE - 6, TILE - 6)
        // Diagonal warning corner hatch
        ctx.beginPath()
        ctx.moveTo(px + 4, py + 16)
        ctx.lineTo(px + 16, py + 4)
        ctx.moveTo(px + TILE - 16, py + TILE - 4)
        ctx.lineTo(px + TILE - 4, py + TILE - 16)
        ctx.stroke()
        ctx.restore()
      }

      // Dashed aim vector to center tile
      const centerTile = e.intent.tiles[Math.floor(e.intent.tiles.length / 2)]
      const tx = centerTile.x * TILE + TILE / 2
      const ty = centerTile.y * TILE + TILE / 2
      ctx.save()
      ctx.setLineDash([6, 5])
      ctx.strokeStyle = `rgba(244, 63, 94, ${0.55 + pulse * 0.3})`
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(ex, ey)
      ctx.lineTo(tx, ty)
      ctx.stroke()
      ctx.setLineDash([])
      // Incoming damage badge
      ctx.fillStyle = 'rgba(136, 19, 55, 0.92)'
      ctx.fillRect(tx - 16, ty - 34, 32, 15)
      ctx.strokeStyle = '#fb7185'
      ctx.lineWidth = 1
      ctx.strokeRect(tx - 16, ty - 34, 32, 15)
      ctx.fillStyle = '#ffe4e6'
      ctx.font = 'bold 10px system-ui'
      ctx.textAlign = 'center'
      ctx.fillText(`☠${e.intent.damage}`, tx, ty - 23)
      ctx.restore()
    }
  }

  _drawTacticalGhostPreview(ctx) {
    const tp = this.state?.tacticalPreview
    if (!tp || this.state.status !== 'playing') return
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 4.2)

    const drawPill = (tx, ty, text, bg, border, fg = '#f8fafc') => {
      ctx.save()
      ctx.font = 'bold 10px system-ui'
      const w = Math.max(46, ctx.measureText(text).width + 12)
      const px = tx - w / 2
      const py = ty - 16
      ctx.fillStyle = bg
      ctx.strokeStyle = border
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.roundRect(px, py, w, 16, 4)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = fg
      ctx.textAlign = 'center'
      ctx.fillText(text, tx, py + 11.5)
      ctx.restore()
    }

    const drawPathTrajectory = (path, color, label, isSkid = false) => {
      if (!path || path.length < 2) return
      ctx.save()
      ctx.setLineDash(isSkid ? [7, 4] : [5, 5])
      ctx.lineDashOffset = -this.time * 24
      ctx.strokeStyle = color
      ctx.globalAlpha = 0.45 + pulse * 0.25
      ctx.lineWidth = isSkid ? 4 : 3
      ctx.beginPath()
      path.forEach((p, idx) => {
        const cx = p.x * TILE + TILE / 2
        const cy = p.y * TILE + TILE / 2
        if (idx === 0) ctx.moveTo(cx, cy)
        else ctx.lineTo(cx, cy)
      })
      ctx.stroke()
      ctx.setLineDash([])

      // Ghost impact ring & arrowhead at final tile
      const end = path[path.length - 1]
      const ex = end.x * TILE + TILE / 2
      const ey = end.y * TILE + TILE / 2
      ctx.strokeStyle = color
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(ex, ey, 14 + pulse * 5, 0, Math.PI * 2)
      ctx.stroke()
      if (label) {
        drawPill(ex, ey - 18, label, 'rgba(12, 20, 30, 0.88)', color, '#e0f2fe')
      }
      ctx.restore()
    }

    const drawChainPreview = (tiles, isInferno = false, label = '') => {
      if (!tiles || tiles.length < 2) return
      ctx.save()
      const strokeCol = isInferno ? '#fb923c' : '#38bdf8'
      const fillCol = isInferno ? `rgba(249, 115, 22, ${0.12 + pulse * 0.1})` : `rgba(56, 189, 248, ${0.14 + pulse * 0.12})`
      ctx.strokeStyle = strokeCol
      ctx.lineWidth = 2.2
      ctx.setLineDash([5, 4])
      ctx.lineDashOffset = -this.time * 22
      for (let i = 0; i < tiles.length; i++) {
        const t = tiles[i]
        ctx.fillStyle = fillCol
        ctx.fillRect(t.x * TILE + 5, t.y * TILE + 5, TILE - 10, TILE - 10)
        ctx.strokeRect(t.x * TILE + 5, t.y * TILE + 5, TILE - 10, TILE - 10)
        if (i > 0) {
          const prev = tiles[i - 1]
          const x1 = prev.x * TILE + TILE / 2
          const y1 = prev.y * TILE + TILE / 2
          const x2 = t.x * TILE + TILE / 2
          const y2 = t.y * TILE + TILE / 2
          ctx.beginPath()
          ctx.moveTo(x1, y1)
          ctx.lineTo((x1 + x2) / 2 + Math.sin(this.time * 10 + i) * 6, (y1 + y2) / 2 - 5)
          ctx.lineTo(x2, y2)
          ctx.stroke()
        }
      }
      ctx.setLineDash([])
      if (label) {
        const mid = tiles[Math.floor(tiles.length / 2)]
        drawPill(mid.x * TILE + TILE / 2, mid.y * TILE + 12, label, 'rgba(10, 18, 28, 0.88)', strokeCol)
      }
      ctx.restore()
    }

    // 1. Active Hero's Simulated Best-Chain Preview (ice-skid trajectory / chain-lightning / inferno)
    const bp = tp.bestPreview
    if (bp && bp.legal) {
      if (bp.skidPath?.length >= 2) {
        const isSkid = bp.reactionsTriggered?.includes('ICE_SKID')
        const haz = bp.hazardsHit?.[0]
        const lbl = isSkid
          ? `🧊 SKID 2× (${bp.totalDamage})`
          : haz && haz !== 'none'
            ? `⚡ PUSH→${haz.toUpperCase()} (${bp.totalDamage})`
            : `↪ PUSH (${bp.totalDamage})`
        drawPathTrajectory(bp.skidPath, isSkid ? '#7dd3fc' : '#fde047', lbl, isSkid)
      }
      if (bp.chainTiles?.length >= 2) {
        const isInf = bp.reactionsTriggered?.includes('RAGING_INFERNO')
        const lbl = isInf ? `🔥 SIM INFERNO ×${bp.chainTiles.length}` : `⚡ SIM CHAIN ×${bp.chainTiles.length}`
        drawChainPreview(bp.chainTiles, isInf, lbl)
      }
    }

    // 2. Top Telegraph-Shift Friendly-Fire / Ally-Rescue Ghost Preview
    const topShift = (tp.shiftOpportunities || []).find(
      (o) => o.friendlyFireTargets?.length > 0 || o.alliesCleared?.length > 0,
    )
    if (topShift) {
      ctx.save()
      const shiftColor = topShift.friendlyFireTargets?.length > 0 ? '#a3e635' : '#38bdf8'
      for (const st of topShift.shiftedTiles || []) {
        ctx.strokeStyle = shiftColor
        ctx.globalAlpha = 0.4 + pulse * 0.25
        ctx.setLineDash([4, 4])
        ctx.lineWidth = 2
        ctx.strokeRect(st.x * TILE + 7, st.y * TILE + 7, TILE - 14, TILE - 14)
      }
      ctx.setLineDash([])
      ctx.restore()
      if (!bp?.skidPath?.length && topShift.skidPath?.length >= 2) {
        const lbl = topShift.friendlyFireTargets?.length
          ? `↪ FF SHIFT (${topShift.damage})`
          : `↪ CLEAR ALLY`
        drawPathTrajectory(topShift.skidPath, shiftColor, lbl, topShift.skid)
      }
    }

    // 3. Hover-Reactive Cluster, Keg Blast-Radius & Prism 90-Degree Deflection Previews!
    if (this.hoverTile) {
      const { x, y } = this.hoverTile
      const hoveredTile = (this.state.tiles || []).find((t) => t.x === x && t.y === y)

      // 3A. Alchemical Keg 3x3 Blast-Radius & Outward Domino-Push Preview!
      const hoveredKeg =
        (tp.kegPreviews || []).find((k) => k.x === x && k.y === y) ||
        (tp.kegPreviews || []).find((k) => Math.abs(k.x - x) <= 1 && Math.abs(k.y - y) <= 1 && hoveredTile?.kind !== 'prism')
      if (hoveredKeg && (hoveredKeg.x === x && hoveredKeg.y === y)) {
        ctx.save()
        for (const bt of hoveredKeg.blastTiles || []) {
          const bx = bt.x * TILE
          const by = bt.y * TILE
          ctx.fillStyle = `rgba(249, 115, 22, ${0.18 + pulse * 0.14})`
          ctx.fillRect(bx + 3, by + 3, TILE - 6, TILE - 6)
          ctx.strokeStyle = '#fb923c'
          ctx.lineWidth = 2
          ctx.setLineDash([5, 4])
          ctx.lineDashOffset = -this.time * 22
          ctx.strokeRect(bx + 4, by + 4, TILE - 8, TILE - 8)
        }
        ctx.setLineDash([])
        // Outward domino-push arrows for every enemy in the 3x3 blast!
        for (const en of hoveredKeg.enemiesInBlast || []) {
          if (en.pushTo && (en.pushTo.x !== en.x || en.pushTo.y !== en.y || en.pushHit !== 'none')) {
            const lbl = en.pushHit !== 'none' ? `💥 PUSH→${en.pushHit.toUpperCase()}` : '↪ PUSH 1'
            drawPathTrajectory([{ x: en.x, y: en.y }, en.pushTo], '#fde047', lbl, false)
          }
        }
        // Highlight secondary chain-kegs!
        for (const ck of hoveredKeg.chainKegs || []) {
          drawPill(ck.x * TILE + TILE / 2, ck.y * TILE + 12, '💥 CHAIN ×2!', 'rgba(124, 45, 18, 0.92)', '#fde047', '#fef08a')
        }
        drawPill(
          hoveredKeg.x * TILE + TILE / 2,
          hoveredKeg.y * TILE + 10,
          `💥 KEG 3×3 (${hoveredKeg.enemiesInBlast.length} foe${hoveredKeg.enemiesInBlast.length === 1 ? '' : 's'})`,
          'rgba(124, 45, 18, 0.92)',
          '#fb923c',
          '#fef08a',
        )
        ctx.restore()
      }

      // 3B. Arcane Reflector Prism 90-Degree Beam-Deflection Preview!
      const hoveredPrism = (tp.prismPreviews || []).find((p) => p.prism.x === x && p.prism.y === y)
      if (hoveredPrism) {
        ctx.save()
        const pxC = hoveredPrism.prism.x * TILE + TILE / 2
        const pyC = hoveredPrism.prism.y * TILE + TILE / 2
        // Entry beam from active hero
        const caster = (this.state.heroes || []).find((h) => h.id === (tp.heroId || this.selectedHeroId) && h.alive)
        if (caster) {
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.72)'
          ctx.lineWidth = 3
          ctx.setLineDash([7, 5])
          ctx.lineDashOffset = -this.time * 28
          ctx.beginPath()
          ctx.moveTo(caster.x * TILE + TILE / 2, caster.y * TILE + TILE / 2)
          ctx.lineTo(pxC, pyC)
          ctx.stroke()
        }
        // Deflected 90-degree rays!
        ctx.strokeStyle = '#38bdf8'
        ctx.shadowColor = '#38bdf8'
        ctx.shadowBlur = 10
        ctx.lineWidth = 4
        ctx.setLineDash([8, 4])
        ctx.lineDashOffset = -this.time * 34
        for (const r of hoveredPrism.rays || []) {
          if (!r.tiles?.length) continue
          const end = r.tiles[r.tiles.length - 1]
          ctx.beginPath()
          ctx.moveTo(pxC, pyC)
          ctx.lineTo(end.x * TILE + TILE / 2, end.y * TILE + TILE / 2)
          ctx.stroke()
          for (const rt of r.tiles) {
            ctx.fillStyle = `rgba(56, 189, 248, ${0.12 + pulse * 0.1})`
            ctx.fillRect(rt.x * TILE + 8, rt.y * TILE + 8, TILE - 16, TILE - 16)
          }
        }
        ctx.setLineDash([])
        ctx.shadowBlur = 0
        for (const en of hoveredPrism.enemiesHit || []) {
          ctx.strokeStyle = '#fde047'
          ctx.lineWidth = 2.5
          ctx.beginPath()
          ctx.arc(en.x * TILE + TILE / 2, en.y * TILE + TILE / 2, 26 + pulse * 4, 0, Math.PI * 2)
          ctx.stroke()
        }
        for (const kp of hoveredPrism.kegsHit || []) {
          drawPill(kp.x * TILE + TILE / 2, kp.y * TILE + 12, '🔷→💥 PRISM KEG!', 'rgba(14, 116, 144, 0.92)', '#fde047', '#fef08a')
        }
        drawPill(
          pxC,
          hoveredPrism.prism.y * TILE + 10,
          `🔷 90° DEFLECT (${hoveredPrism.enemiesHit.length} hit${hoveredPrism.kegsHit.length ? ' + KEG' : ''})`,
          'rgba(12, 74, 110, 0.92)',
          '#38bdf8',
          '#e0f2fe',
        )
        ctx.restore()
      }

      const hoveredCluster = (tp.clusters || []).find(
        (c) =>
          c.tiles.some((p) => p.x === x && p.y === y) ||
          c.enemiesOnePushAway.some((e) => e.x === x && e.y === y),
      )
      if (hoveredCluster) {
        const isInf = hoveredCluster.kind === 'oil'
        const lbl =
          hoveredCluster.kind === 'water'
            ? `⚡ ${hoveredCluster.reactionName} (${hoveredCluster.size})`
            : hoveredCluster.kind === 'oil'
              ? `🔥 ${hoveredCluster.reactionName} (${hoveredCluster.size})`
              : hoveredCluster.kind === 'ice'
                ? `🧊 ${hoveredCluster.reactionName} (${hoveredCluster.size})`
                : `💎 ${hoveredCluster.reactionName} (${hoveredCluster.size})`
        drawChainPreview(hoveredCluster.tiles, isInf, lbl)
        for (const p of hoveredCluster.enemiesOnePushAway) {
          if (p.x === x && p.y === y) {
            drawPathTrajectory([{ x: p.x, y: p.y }, p.entryTile], '#fde047', '↪ 1-PUSH INTO CLUSTER', false)
          }
        }
      }
    }
  }

  /** Draw glowing Setup → Finisher link lines for active 2-Ply Party Combo Board intents! */
  _drawPartySetupLinks(ctx) {
    const setups = (this.state?.partySetups || []).filter((s) => !s.consumedBy)
    if (!setups.length) return
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 5.2)
    const activeHero = (this.state.heroes || []).find((h) => h.id === this.state.activeActorId && h.alive)

    for (const s of setups) {
      const setupHero = (this.state.heroes || []).find((h) => h.id === s.heroId && h.alive)
      const targetUnit = s.targetId ? (this.state.enemies || []).find((e) => e.alive && e.id === s.targetId) : null
      const tx = (targetUnit ? targetUnit.x : s.tile.x) * TILE + TILE / 2
      const ty = (targetUnit ? targetUnit.y : s.tile.y) * TILE + TILE / 2

      ctx.save()
      // Curved golden link from Setup Hero → Marked Target/Tile
      if (setupHero) {
        const sx = setupHero.x * TILE + TILE / 2
        const sy = setupHero.y * TILE + TILE / 2
        ctx.strokeStyle = '#fde047'
        ctx.shadowColor = '#f59e0b'
        ctx.shadowBlur = 10
        ctx.globalAlpha = 0.55 + pulse * 0.3
        ctx.lineWidth = 2.6
        ctx.setLineDash([7, 5])
        ctx.lineDashOffset = -this.time * 26
        ctx.beginPath()
        ctx.moveTo(sx, sy)
        ctx.quadraticCurveTo((sx + tx) / 2, (sy + ty) / 2 - 28, tx, ty)
        ctx.stroke()
      }

      // Secondary cyan Finisher link from current acting Hero (if different!) → Setup Target
      if (activeHero && activeHero.id !== s.heroId) {
        const ax = activeHero.x * TILE + TILE / 2
        const ay = activeHero.y * TILE + TILE / 2
        ctx.strokeStyle = '#2dd4bf'
        ctx.shadowColor = '#2dd4bf'
        ctx.shadowBlur = 12
        ctx.globalAlpha = 0.55 + pulse * 0.35
        ctx.lineWidth = 2.4
        ctx.setLineDash([6, 4])
        ctx.lineDashOffset = -this.time * 32
        ctx.beginPath()
        ctx.moveTo(ax, ay)
        ctx.quadraticCurveTo((ax + tx) / 2, (ay + ty) / 2 + 24, tx, ty)
        ctx.stroke()
      }

      ctx.setLineDash([])
      ctx.shadowBlur = 0
      // Pulsing target reticle + SETUP badge
      ctx.strokeStyle = '#fde047'
      ctx.lineWidth = 2.2
      ctx.globalAlpha = 0.7 + pulse * 0.3
      ctx.beginPath()
      ctx.arc(tx, ty, 24 + pulse * 4, 0, Math.PI * 2)
      ctx.stroke()

      const badge = `📌 ${String(s.kind || 'SETUP').toUpperCase()} +30%`
      ctx.font = 'bold 9.5px system-ui'
      const bw = Math.max(58, ctx.measureText(badge).width + 10)
      ctx.fillStyle = 'rgba(20, 26, 34, 0.92)'
      ctx.strokeStyle = '#fde047'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.roundRect(tx - bw / 2, ty + 24, bw, 15, 4)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#fde047'
      ctx.textAlign = 'center'
      ctx.fillText(badge, tx, ty + 34.5)
      ctx.restore()
    }
  }

  _drawUnits(ctx) {
    for (const h of this.state.heroes || []) {
      if (!h.alive) continue
      this._drawHeroToken(ctx, h)
    }
    for (const e of this.state.enemies || []) {
      if (!e.alive) continue
      this._drawEnemyToken(ctx, e)
    }
  }

  _drawHeroToken(ctx, h) {
    const cx = h.x * TILE + TILE / 2
    const cy = h.y * TILE + TILE / 2
    const isActive = this.state.activeActorId === h.id
    const isSelected = this.selectedHeroId === h.id

    ctx.save()
    // Active turn rotating arcane ring
    if (isActive) {
      ctx.strokeStyle = '#2dd4bf'
      ctx.lineWidth = 2.6
      ctx.beginPath()
      ctx.arc(cx, cy, 31, this.time * 2.4, this.time * 2.4 + Math.PI * 1.4)
      ctx.stroke()
    }
    if (isSelected) {
      ctx.strokeStyle = '#fde047'
      ctx.lineWidth = 1.8
      ctx.beginPath()
      ctx.arc(cx, cy, 27, 0, Math.PI * 2)
      ctx.stroke()
    }

    // Drop shadow & token base
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.beginPath()
    ctx.ellipse(cx, cy + 20, 21, 8, 0, 0, Math.PI * 2)
    ctx.fill()

    const g = ctx.createRadialGradient(cx - 6, cy - 8, 4, cx, cy, 24)
    g.addColorStop(0, h.accent || '#fde047')
    g.addColorStop(1, h.color || '#e5b84b')
    ctx.fillStyle = '#141d26'
    ctx.strokeStyle = g
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(cx, cy - 2, 22, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()

    // Class vector silhouette
    ctx.fillStyle = h.color
    ctx.strokeStyle = h.accent
    ctx.lineWidth = 1.8
    if (h.role === 'paladin') {
      // Winged kite shield + helm crest
      ctx.beginPath()
      ctx.moveTo(cx, cy - 16)
      ctx.lineTo(cx + 12, cy - 8)
      ctx.lineTo(cx + 9, cy + 8)
      ctx.lineTo(cx, cy + 15)
      ctx.lineTo(cx - 9, cy + 8)
      ctx.lineTo(cx - 12, cy - 8)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.strokeStyle = '#111827'
      ctx.beginPath()
      ctx.moveTo(cx, cy - 10)
      ctx.lineTo(cx, cy + 9)
      ctx.moveTo(cx - 7, cy - 1)
      ctx.lineTo(cx + 7, cy - 1)
      ctx.stroke()
    } else if (h.role === 'arcanist') {
      // Crystalline frost star & staff
      ctx.beginPath()
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3 - Math.PI / 2
        const r = i % 2 === 0 ? 14 : 6
        const x = cx + Math.cos(ang) * r
        const y = cy - 2 + Math.sin(ang) * r
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    } else if (h.role === 'ranger') {
      // Recurve bow & arrow
      ctx.beginPath()
      ctx.arc(cx - 2, cy - 2, 13, -Math.PI * 0.45, Math.PI * 0.45)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(cx - 11, cy - 2)
      ctx.lineTo(cx + 13, cy - 2)
      ctx.lineTo(cx + 7, cy - 6)
      ctx.moveTo(cx + 13, cy - 2)
      ctx.lineTo(cx + 7, cy + 2)
      ctx.stroke()
    } else {
      // Alchemy potion flask
      ctx.beginPath()
      ctx.arc(cx, cy + 3, 10, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = h.accent
      ctx.fillRect(cx - 4, cy - 13, 8, 8)
    }

    // Shield aura
    if (h.statuses?.shield > 0) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(cx, cy - 2, 25, 0, Math.PI * 2)
      ctx.stroke()
    }

    this._drawUnitBars(ctx, cx, cy, h.hp, h.maxHp, h.statuses, h.name.slice(0, 3).toUpperCase(), true)
    ctx.restore()
  }

  _drawEnemyToken(ctx, e) {
    const cx = e.x * TILE + TILE / 2
    const cy = e.y * TILE + TILE / 2
    const isActive = this.state.activeActorId === e.id
    const radius = e.boss ? 26 : 21

    ctx.save()
    if (isActive) {
      ctx.strokeStyle = '#f43f5e'
      ctx.lineWidth = 2.6
      ctx.beginPath()
      ctx.arc(cx, cy - 2, radius + 7, this.time * 3, this.time * 3 + Math.PI * 1.4)
      ctx.stroke()
    }

    // Boss rotating hourglass halo + Phase-2 Temporal Aura + Elite Crown ring
    if (e.boss) {
      ctx.strokeStyle = e.phase >= 2 ? 'rgba(240, 171, 252, 0.92)' : 'rgba(250, 204, 21, 0.65)'
      ctx.lineWidth = e.phase >= 2 ? 3 : 2
      ctx.beginPath()
      ctx.arc(cx, cy - 2, radius + 4, 0, Math.PI * 2)
      ctx.stroke()
      if (e.phase >= 2) {
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.8)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(cx, cy - 2, radius + 9, -this.time * 4, -this.time * 4 + Math.PI * 1.3)
        ctx.stroke()
      }
    } else if (e.elite) {
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.85)'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.arc(cx, cy - 2, radius + 4, 0, Math.PI * 2)
      ctx.stroke()
    }

    ctx.fillStyle = 'rgba(0,0,0,0.58)'
    ctx.beginPath()
    ctx.ellipse(cx, cy + 20, radius, 8, 0, 0, Math.PI * 2)
    ctx.fill()

    // Diamond / hexagonal villain silhouette
    ctx.fillStyle = '#1b1116'
    ctx.strokeStyle = e.color || '#f43f5e'
    ctx.lineWidth = e.boss ? 3.2 : 2.5
    ctx.beginPath()
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3 - Math.PI / 6
      const x = cx + Math.cos(ang) * radius
      const y = cy - 2 + Math.sin(ang) * radius
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    // Inner emblem by monster kind
    ctx.fillStyle = e.accent || '#fb7185'
    if (e.boss) {
      // Chronomancer hourglass
      ctx.beginPath()
      ctx.moveTo(cx - 10, cy - 13)
      ctx.lineTo(cx + 10, cy - 13)
      ctx.lineTo(cx - 10, cy + 9)
      ctx.lineTo(cx + 10, cy + 9)
      ctx.closePath()
      ctx.fill()
    } else if (e.attackRange >= 4) {
      // Ranged reticle / arcane eye
      ctx.beginPath()
      ctx.arc(cx, cy - 2, 7, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#111827'
      ctx.beginPath()
      ctx.arc(cx, cy - 2, 3, 0, Math.PI * 2)
      ctx.fill()
    } else {
      // Horned melee crest
      ctx.beginPath()
      ctx.moveTo(cx - 10, cy - 10)
      ctx.lineTo(cx, cy + 10)
      ctx.lineTo(cx + 10, cy - 10)
      ctx.lineTo(cx, cy - 3)
      ctx.closePath()
      ctx.fill()
    }

    // Frozen crystal encasement
    if (e.statuses?.frozen > 0) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.35)'
      ctx.strokeStyle = '#bae6fd'
      ctx.lineWidth = 2
      ctx.fillRect(cx - 22, cy - 24, 44, 44)
      ctx.strokeRect(cx - 22, cy - 24, 44, 44)
    }

    this._drawUnitBars(ctx, cx, cy, e.hp, e.maxHp, e.statuses, e.boss ? (e.phase >= 2 ? 'PHASE II' : 'BOSS') : e.elite ? 'ELITE' : '', false)
    ctx.restore()
  }

  _drawUnitBars(ctx, cx, cy, hp, maxHp, statuses, tag, isHero) {
    const bw = 48
    const bx = cx - bw / 2
    const by = cy + 23
    const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)))

    ctx.fillStyle = 'rgba(8, 12, 16, 0.9)'
    ctx.fillRect(bx - 1, by - 1, bw + 2, 8)
    ctx.fillStyle = isHero ? (ratio < 0.35 ? '#f43f5e' : '#10b981') : '#e11d48'
    ctx.fillRect(bx, by, bw * ratio, 6)

    // Status pills above token
    const badges = []
    if (statuses?.frozen) badges.push(['❄', '#38bdf8'])
    if (statuses?.brittle) badges.push(['💎', '#67e8f9'])
    if (statuses?.shocked) badges.push(['⚡', '#fde047'])
    if (statuses?.acid) badges.push(['☣', '#a3e635'])
    if (statuses?.burn) badges.push(['🔥', '#fb923c'])
    if (statuses?.taunt) badges.push(['🛡', '#fde047'])
    if (statuses?.smoke) badges.push(['☁', '#c4b5fd'])
    if (statuses?.snared) badges.push(['⛓', '#34d399'])

    if (badges.length) {
      ctx.font = 'bold 11px system-ui'
      ctx.textAlign = 'center'
      badges.slice(0, 3).forEach(([icon, col], i) => {
        const sx = cx - (badges.length - 1) * 8 + i * 16
        ctx.fillStyle = 'rgba(10, 14, 18, 0.85)'
        ctx.beginPath()
        ctx.arc(sx, cy - 28, 8, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = col
        ctx.fillText(icon, sx, cy - 24)
      })
    } else if (tag) {
      ctx.font = 'bold 9px system-ui'
      ctx.textAlign = 'center'
      ctx.fillStyle = isHero ? 'rgba(230,237,243,0.8)' : '#fde047'
      ctx.fillText(tag, cx, cy - 26)
    }
  }

  _drawFx(ctx, now) {
    this.activeFx = this.activeFx.filter((fx) => now - fx.start < fx.dur)
    for (const fx of this.activeFx) {
      const p = Math.min(1, (now - fx.start) / fx.dur)
      const alpha = 1 - p
      ctx.save()

      if (fx.kind === 'frost_nova' || fx.kind === 'volley' || fx.kind === 'acid_flask' || fx.kind === 'smoke' || fx.kind === 'taunt' || fx.kind === 'aegis' || fx.kind === 'shield') {
        const cx = fx.x * TILE + TILE / 2
        const cy = fx.y * TILE + TILE / 2
        const maxR = fx.kind === 'frost_nova' || fx.kind === 'volley' || fx.kind === 'acid_flask' || fx.kind === 'smoke' ? TILE * 1.65 : TILE * 0.85
        ctx.strokeStyle = fx.color || '#38bdf8'
        ctx.globalAlpha = alpha
        ctx.lineWidth = 4 * (1 - p * 0.5)
        ctx.beginPath()
        ctx.arc(cx, cy, 12 + p * maxR, 0, Math.PI * 2)
        ctx.stroke()
        ctx.fillStyle = fx.color || '#38bdf8'
        ctx.globalAlpha = alpha * 0.24
        ctx.fill()
      } else if (fx.kind === 'arcane_bolt' || fx.kind === 'arrow' || fx.kind === 'attack' || fx.kind === 'bash' || fx.kind === 'blink' || fx.kind === 'knockback') {
        const x1 = fx.fromX * TILE + TILE / 2
        const y1 = fx.fromY * TILE + TILE / 2
        const x2 = fx.toX * TILE + TILE / 2
        const y2 = fx.toY * TILE + TILE / 2
        ctx.strokeStyle = fx.color || '#fde047'
        ctx.globalAlpha = alpha
        ctx.lineWidth = fx.kind === 'arcane_bolt' ? 6 : 3.5
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()
        // Traveling orb
        const ox = x1 + (x2 - x1) * p
        const oy = y1 + (y2 - y1) * p
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.arc(ox, oy, 6 * (1 - p * 0.4), 0, Math.PI * 2)
        ctx.fill()
      } else if (fx.kind === 'enemy_attack' && fx.tiles) {
        ctx.fillStyle = fx.color || '#f43f5e'
        ctx.globalAlpha = alpha * 0.55
        for (const t of fx.tiles) {
          ctx.fillRect(t.x * TILE + 4, t.y * TILE + 4, TILE - 8, TILE - 8)
        }
      } else if (fx.kind === 'chain_lightning' && fx.tiles?.length) {
        // Electric chain-lightning arcs leaping across connected wet tiles!
        ctx.strokeStyle = '#7dd3fc'
        ctx.shadowColor = '#38bdf8'
        ctx.shadowBlur = 14
        ctx.globalAlpha = alpha
        ctx.lineWidth = 3.5
        for (let i = 0; i < fx.tiles.length; i++) {
          const cur = fx.tiles[i]
          const cx = cur.x * TILE + TILE / 2
          const cy = cur.y * TILE + TILE / 2
          ctx.fillStyle = `rgba(56, 189, 248, ${alpha * 0.35})`
          ctx.fillRect(cur.x * TILE + 4, cur.y * TILE + 4, TILE - 8, TILE - 8)
          if (i > 0) {
            const prev = fx.tiles[i - 1]
            const px1 = prev.x * TILE + TILE / 2
            const py1 = prev.y * TILE + TILE / 2
            const mx = (px1 + cx) / 2 + Math.sin(this.time * 40 + i * 3) * 14
            const my = (py1 + cy) / 2 + Math.cos(this.time * 40 + i * 5) * 14
            ctx.beginPath()
            ctx.moveTo(px1, py1)
            ctx.lineTo(mx, my)
            ctx.lineTo(cx, cy)
            ctx.stroke()
          }
        }
        ctx.shadowBlur = 0
      } else if (fx.kind === 'inferno' && fx.tiles?.length) {
        // Roaring inferno flames erupting across ignited oil slick!
        for (const t of fx.tiles) {
          const cx = t.x * TILE + TILE / 2
          const cy = t.y * TILE + TILE / 2
          const rad = 18 + Math.sin(p * Math.PI) * 28
          const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad)
          g.addColorStop(0, `rgba(254, 240, 138, ${alpha})`)
          g.addColorStop(0.5, `rgba(249, 115, 22, ${alpha * 0.9})`)
          g.addColorStop(1, 'rgba(220, 38, 38, 0)')
          ctx.fillStyle = g
          ctx.beginPath()
          ctx.arc(cx, cy - p * 12, rad, 0, Math.PI * 2)
          ctx.fill()
        }
      } else if (fx.kind === 'ice_skid') {
        const x1 = fx.fromX * TILE + TILE / 2
        const y1 = fx.fromY * TILE + TILE / 2
        const x2 = fx.toX * TILE + TILE / 2
        const y2 = fx.toY * TILE + TILE / 2
        ctx.strokeStyle = '#bae6fd'
        ctx.globalAlpha = alpha
        ctx.lineWidth = 8 * (1 - p * 0.5)
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()
        ctx.strokeStyle = '#38bdf8'
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.arc(x2, y2, 12 + p * 36, 0, Math.PI * 2)
        ctx.stroke()
      } else if (fx.kind === 'brittle_crystal') {
        const cx = fx.x * TILE + TILE / 2
        const cy = fx.y * TILE + TILE / 2
        ctx.strokeStyle = '#67e8f9'
        ctx.globalAlpha = alpha
        ctx.lineWidth = 3
        for (let i = 0; i < 6; i++) {
          const ang = (i * Math.PI) / 3 + p * 0.6
          ctx.beginPath()
          ctx.moveTo(cx + Math.cos(ang) * 6, cy + Math.sin(ang) * 6)
          ctx.lineTo(cx + Math.cos(ang) * (16 + p * 34), cy + Math.sin(ang) * (16 + p * 34))
          ctx.stroke()
        }
      } else if (fx.kind === 'keg_blast') {
        // Massive Alchemical Keg 3x3 fire+shockwave explosion!
        const cx = fx.x * TILE + TILE / 2
        const cy = fx.y * TILE + TILE / 2
        for (const t of fx.tiles || []) {
          const tx = t.x * TILE + TILE / 2
          const ty = t.y * TILE + TILE / 2
          const rad = 22 + Math.sin(p * Math.PI) * 32
          const g = ctx.createRadialGradient(tx, ty, 4, tx, ty, rad)
          g.addColorStop(0, `rgba(254, 240, 138, ${alpha})`)
          g.addColorStop(0.5, `rgba(249, 115, 22, ${alpha * 0.92})`)
          g.addColorStop(1, 'rgba(185, 28, 28, 0)')
          ctx.fillStyle = g
          ctx.beginPath()
          ctx.arc(tx, ty, rad, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.strokeStyle = '#fde047'
        ctx.globalAlpha = alpha
        ctx.lineWidth = 5 * (1 - p * 0.5)
        ctx.beginPath()
        ctx.arc(cx, cy, 18 + p * 140, 0, Math.PI * 2)
        ctx.stroke()
      } else if (fx.kind === 'prism_beam') {
        // Brilliant Arcane Reflector Prism 90-degree beam split!
        const x1 = fx.fromX * TILE + TILE / 2
        const y1 = fx.fromY * TILE + TILE / 2
        const pxC = fx.prismX * TILE + TILE / 2
        const pyC = fx.prismY * TILE + TILE / 2
        ctx.strokeStyle = fx.color || '#38bdf8'
        ctx.shadowColor = fx.color || '#38bdf8'
        ctx.shadowBlur = 16
        ctx.globalAlpha = alpha
        ctx.lineWidth = 6 * (1 - p * 0.4)
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(pxC, pyC)
        ctx.stroke()
        for (const r of fx.rays || []) {
          if (!r.tiles?.length) continue
          const end = r.tiles[r.tiles.length - 1]
          ctx.beginPath()
          ctx.moveTo(pxC, pyC)
          ctx.lineTo(end.x * TILE + TILE / 2, end.y * TILE + TILE / 2)
          ctx.stroke()
        }
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.arc(pxC, pyC, 12 + Math.sin(p * Math.PI) * 14, 0, Math.PI * 2)
        ctx.fill()
        ctx.shadowBlur = 0
      } else if (fx.kind === 'setup_finisher') {
        // Dual Golden-Cyan 2-Ply Coordinated Finisher tether!
        const sx = fx.fromX * TILE + TILE / 2
        const sy = fx.fromY * TILE + TILE / 2
        const fx2 = fx.toX * TILE + TILE / 2
        const fy2 = fx.toY * TILE + TILE / 2
        const tx = (fx.targetX ?? fx.toX) * TILE + TILE / 2
        const ty = (fx.targetY ?? fx.toY) * TILE + TILE / 2
        ctx.shadowColor = '#fde047'
        ctx.shadowBlur = 16
        ctx.globalAlpha = alpha
        ctx.strokeStyle = '#fde047'
        ctx.lineWidth = 4.5
        ctx.beginPath()
        ctx.moveTo(sx, sy)
        ctx.quadraticCurveTo((sx + fx2) / 2, (sy + fy2) / 2 - 36, fx2, fy2)
        ctx.stroke()
        ctx.strokeStyle = '#2dd4bf'
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.moveTo(fx2, fy2)
        ctx.lineTo(tx, ty)
        ctx.stroke()
        ctx.shadowBlur = 0
      } else if (fx.kind === 'temporal_snare') {
        const cx = fx.x * TILE + TILE / 2
        const cy = fx.y * TILE + TILE / 2
        ctx.strokeStyle = '#e879f9'
        ctx.globalAlpha = alpha
        ctx.lineWidth = 3.5
        ctx.beginPath()
        ctx.arc(cx, cy, 12 + p * 44, 0, Math.PI * 2)
        ctx.stroke()
      } else if (fx.kind === 'bond_combo') {
        const x1 = fx.fromX * TILE + TILE / 2
        const y1 = fx.fromY * TILE + TILE / 2
        const x2 = fx.toX * TILE + TILE / 2
        const y2 = fx.toY * TILE + TILE / 2
        ctx.strokeStyle = '#fde047'
        ctx.shadowColor = '#f59e0b'
        ctx.shadowBlur = 14
        ctx.globalAlpha = alpha
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2 - 32, x2, y2)
        ctx.stroke()
        ctx.shadowBlur = 0
      } else if (fx.kind === 'chrono_shift') {
        const cx = fx.x * TILE + TILE / 2
        const cy = fx.y * TILE + TILE / 2
        ctx.strokeStyle = '#f0abfc'
        ctx.globalAlpha = alpha
        ctx.lineWidth = 6 * (1 - p * 0.5)
        ctx.beginPath()
        ctx.arc(cx, cy, 24 + p * 380, 0, Math.PI * 2)
        ctx.stroke()
      } else if (fx.kind === 'shatter') {
        const cx = fx.x * TILE + TILE / 2
        const cy = fx.y * TILE + TILE / 2
        ctx.strokeStyle = '#bae6fd'
        ctx.globalAlpha = alpha
        ctx.lineWidth = 2.5
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4 + 0.2
          ctx.beginPath()
          ctx.moveTo(cx + Math.cos(ang) * (8 + p * 12), cy + Math.sin(ang) * (8 + p * 12))
          ctx.lineTo(cx + Math.cos(ang) * (18 + p * 46), cy + Math.sin(ang) * (18 + p * 46))
          ctx.stroke()
        }
      }
      ctx.restore()
    }
  }

  _updateAndDrawParticles(ctx, dt) {
    // Gentle ambient hazard motes over lava/acid tiles
    this.ambientTimer += dt
    if (this.ambientTimer >= 0.18 && this.state?.tiles) {
      this.ambientTimer = 0
      for (const tile of this.state.tiles) {
        if (tile.kind === 'lava' && Math.random() < 0.14) {
          this._allocParticle({
            kind: 'lava',
            x: tile.x * TILE + 12 + Math.random() * (TILE - 24),
            y: tile.y * TILE + 14 + Math.random() * (TILE - 28),
            vx: (Math.random() - 0.5) * 14,
            vy: -(24 + Math.random() * 26),
            gravity: -6,
            drag: 0.98,
            size: 1.8 + Math.random() * 1.8,
            rot: 0,
            vrot: 0,
            life: 0.55 + Math.random() * 0.35,
            maxLife: 0.9,
            color: Math.random() < 0.5 ? '#fde047' : '#fb923c',
          })
        } else if (tile.kind === 'acid' && Math.random() < 0.12) {
          this._allocParticle({
            kind: 'acid',
            x: tile.x * TILE + 12 + Math.random() * (TILE - 24),
            y: tile.y * TILE + 14 + Math.random() * (TILE - 28),
            vx: (Math.random() - 0.5) * 8,
            vy: -(16 + Math.random() * 20),
            gravity: -4,
            drag: 0.98,
            size: 2.2 + Math.random() * 2.2,
            rot: 0,
            vrot: 0,
            life: 0.6 + Math.random() * 0.35,
            maxLife: 0.95,
            color: '#a3e635',
          })
        }
      }
    }

    ctx.save()
    for (const p of this.particlePool) {
      if (!p.active) continue
      p.life -= dt
      if (p.life <= 0) {
        p.active = false
        continue
      }
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vy += p.gravity * dt
      p.vx *= p.drag
      p.vy *= p.drag
      p.rot += p.vrot * dt
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife))
      ctx.globalAlpha = alpha

      if (p.kind === 'frost') {
        // Rotating diamond ice shard
        ctx.save()
        ctx.translate(p.x, p.y)
        ctx.rotate(p.rot)
        ctx.fillStyle = p.color
        ctx.beginPath()
        ctx.moveTo(p.size * 1.4, 0)
        ctx.lineTo(0, p.size * 0.55)
        ctx.lineTo(-p.size * 1.4, 0)
        ctx.lineTo(0, -p.size * 0.55)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      } else if (p.kind === 'acid') {
        // Glowing hollow acid bubble
        ctx.strokeStyle = p.color
        ctx.fillStyle = 'rgba(163, 230, 53, 0.25)'
        ctx.lineWidth = 1.4
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size * (0.6 + 0.4 * (1 - alpha)), 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      } else if (p.kind === 'prism') {
        // High-speed laser spark streak
        ctx.strokeStyle = p.color
        ctx.lineWidth = 2.2
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04)
        ctx.stroke()
      } else if (p.kind === 'heal') {
        // Sparkling emerald-gold plus mote
        ctx.fillStyle = p.color
        const s = p.size * (0.55 + 0.45 * alpha)
        ctx.fillRect(p.x - s, p.y - s * 0.3, s * 2, s * 0.6)
        ctx.fillRect(p.x - s * 0.3, p.y - s, s * 0.6, s * 2)
      } else {
        // Lava droplet / keg ember / smoke puff
        ctx.fillStyle = p.color
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size * (0.45 + 0.55 * alpha), 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.restore()
  }

  _drawPopups(ctx, now) {
    this.popups = this.popups.filter((p) => now - p.start < p.dur)
    for (const pop of this.popups) {
      const prog = (now - pop.start) / pop.dur
      const x = pop.x * TILE + TILE / 2
      const y = pop.y * TILE + 18 - prog * 34
      ctx.save()
      ctx.globalAlpha = Math.max(0, 1 - prog * prog)
      ctx.font = pop.big ? '900 15px system-ui' : '800 13px system-ui'
      ctx.textAlign = 'center'
      ctx.lineWidth = 3.5
      ctx.strokeStyle = 'rgba(0,0,0,0.9)'
      ctx.strokeText(pop.text, x, y)
      ctx.fillStyle = pop.color
      ctx.fillText(pop.text, x, y)
      ctx.restore()
    }
  }

  _drawHover(ctx) {
    if (!this.hoverTile) return
    const { x, y } = this.hoverTile
    ctx.save()
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.7)'
    ctx.lineWidth = 2
    ctx.strokeRect(x * TILE + 2, y * TILE + 2, TILE - 4, TILE - 4)
    ctx.restore()
  }
}
