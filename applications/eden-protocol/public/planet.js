// Painterly Living-Planet Canvas 2D Renderer & Serene Procedural Ambient Web Audio
// Zero external dependencies. Full-bleed archipelago with animated wave foam, currents,
// biomes, wildlife herds, villages/monuments, canoes, storm clouds, miracle ripples, and Culture Lens.

export class AmbientSoundscape {
  constructor() {
    this.ctx = null
    this.master = null
    let saved = null
    try {
      saved = localStorage.getItem('eden_audio_enabled')
    } catch {
      // ignore storage errors
    }
    this.enabled = saved === null ? true : saved !== '0'
    this.unlocked = false
    this.chimeTimer = null
  }

  unlockOnGesture() {
    if (!this.enabled || this.unlocked) return
    this.unlocked = true
    this.enable()
  }

  toggle() {
    if (this.enabled) {
      this.disable()
      try {
        localStorage.setItem('eden_audio_enabled', '0')
      } catch {
        // ignore
      }
      return false
    }
    this.unlocked = true
    try {
      localStorage.setItem('eden_audio_enabled', '1')
    } catch {
      // ignore
    }
    this.enable()
    return true
  }

  enable() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    if (!this.ctx) {
      this.ctx = new AudioCtx()
      this.master = this.ctx.createGain()
      this.master.gain.value = 0.0001
      this.master.connect(this.ctx.destination)

      // Gentle ocean surf using filtered noise + slow LFO swell
      const len = this.ctx.sampleRate * 3
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
      const data = buf.getChannelData(0)
      let b0 = 0
      let b1 = 0
      let b2 = 0
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1
        b0 = 0.997 * b0 + white * 0.029
        b1 = 0.985 * b1 + white * 0.032
        b2 = 0.950 * b2 + white * 0.048
        data[i] = (b0 + b1 + b2) * 0.45
      }
      const surf = this.ctx.createBufferSource()
      surf.buffer = buf
      surf.loop = true

      const filter = this.ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 340

      const lfo = this.ctx.createOscillator()
      const lfoGain = this.ctx.createGain()
      lfo.frequency.value = 0.11
      lfoGain.gain.value = 135
      lfo.connect(lfoGain)
      lfoGain.connect(filter.frequency)

      const surfGain = this.ctx.createGain()
      surfGain.gain.value = 0.22
      surf.connect(filter)
      filter.connect(surfGain)
      surfGain.connect(this.master)

      surf.start()
      lfo.start()
    }
    if (this.ctx.state === 'suspended') this.ctx.resume()
    const now = this.ctx.currentTime
    this.master.gain.cancelScheduledValues(now)
    this.master.gain.linearRampToValueAtTime(0.42, now + 0.8)
    this.enabled = true

    if (!this.chimeTimer) {
      const notes = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25]
      this.chimeTimer = setInterval(() => {
        if (!this.enabled || !this.ctx) return
        const freq = notes[Math.floor(Math.random() * notes.length)]
        this.playTone(freq, 2.2, 0.045, 'sine')
      }, 3600)
    }
  }

  disable() {
    this.enabled = false
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime
      this.master.gain.cancelScheduledValues(now)
      this.master.gain.linearRampToValueAtTime(0.0001, now + 0.4)
    }
  }

  playTone(freq, duration = 0.8, gainVal = 0.09, type = 'sine') {
    if (!this.enabled || !this.ctx || !this.master) return
    const now = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(gainVal, now + 0.04)
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    osc.connect(g)
    g.connect(this.master)
    osc.start(now)
    osc.stop(now + duration + 0.05)
  }

  playMiracle(kind) {
    if (!this.enabled) return
    if (kind === 'sculpt') {
      this.playTone(130.81, 0.9, 0.14, 'triangle')
      setTimeout(() => this.playTone(196.0, 0.8, 0.1, 'sine'), 100)
    } else if (kind === 'rain') {
      ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        setTimeout(() => this.playTone(f, 0.9, 0.06, 'sine'), i * 85),
      )
    } else if (kind === 'lightning') {
      this.playTone(92, 0.75, 0.2, 'sawtooth')
      setTimeout(() => this.playTone(62, 1.1, 0.16, 'triangle'), 90)
    } else if (kind === 'monolith' || kind === 'whisper') {
      ;[329.63, 440.0, 587.33, 659.25].forEach((f, i) =>
        setTimeout(() => this.playTone(f, 1.6, 0.075, 'sine'), i * 110),
      )
    }
  }
}

function hashCell(x, y) {
  let n = Math.imul(x * 374761393 + y * 668265263, 1274126177)
  n = (n ^ (n >>> 16)) >>> 0
  return n / 4294967296
}

export class PlanetRenderer {
  constructor(canvas, { onTileHover, onTileClick } = {}) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.onTileHover = onTileHover
    this.onTileClick = onTileClick
    this.state = null
    this.lens = 'culture' // 'biosphere' | 'culture'
    this.heatmap = 'off' // 'off' | 'fertility' | 'moisture' | 'temperature' | 'fauna' | 'threat'
    this.activeTool = 'inspect'
    this.selectedTribe = 'solari'
    this.hoverTile = null
    this.ripples = []
    this.floatingGlyphs = []
    this.seenEffectIds = new Set()
    this.smoothPos = new Map()
    this.shakeTime = 0
    this.shakeIntensity = 0
    this.lightningFlash = 0
    this.layout = { ox: 0, oy: 0, cell: 32, w: 0, h: 0 }
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.raf = null

    this._bindEvents()
    this._resize()
    this._start()
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._resize())
    this.canvas.addEventListener('mousemove', (e) => {
      const cell = this._screenToTile(e.clientX, e.clientY)
      this.hoverTile = cell
      this.onTileHover?.(cell, e.clientX, e.clientY)
    })
    this.canvas.addEventListener('mouseleave', () => {
      this.hoverTile = null
      this.onTileHover?.(null, 0, 0)
    })
    this.canvas.addEventListener('click', (e) => {
      const cell = this._screenToTile(e.clientX, e.clientY)
      if (cell) this.onTileClick?.(cell)
    })
  }

  _resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    const rect = this.canvas.getBoundingClientRect()
    this.canvas.width = Math.max(1, Math.round(rect.width * this.dpr))
    this.canvas.height = Math.max(1, Math.round(rect.height * this.dpr))
    this._computeLayout()
  }

  _computeLayout() {
    const w = this.canvas.width / this.dpr
    const h = this.canvas.height / this.dpr
    const cols = this.state?.width || 28
    const rows = this.state?.height || 18
    const padTop = 192
    const padBottom = 106
    const padLeft = 18
    const padRight = document.body.classList.contains('inspector-closed') ? 18 : 436
    const availW = Math.max(240, w - padLeft - padRight)
    const availH = Math.max(180, h - padTop - padBottom)
    const cell = Math.max(18, Math.min(availW / cols, availH / rows))
    const gridW = cell * cols
    const gridH = cell * rows
    const ox = padLeft + (availW - gridW) * 0.5
    const oy = padTop + (availH - gridH) * 0.5
    this.layout = { ox, oy, cell, w, h, cols, rows }
  }

  _screenToTile(clientX, clientY) {
    if (!this.state) return null
    const rect = this.canvas.getBoundingClientRect()
    const x = clientX - rect.left
    const y = clientY - rect.top
    const tx = Math.floor((x - this.layout.ox) / this.layout.cell)
    const ty = Math.floor((y - this.layout.oy) / this.layout.cell)
    if (tx < 0 || ty < 0 || tx >= this.state.width || ty >= this.state.height) return null
    return { x: tx, y: ty }
  }

  setState(state) {
    this.state = state
    this._computeLayout()
    if (state?.effects) {
      for (const fx of state.effects) {
        if (!this.seenEffectIds.has(fx.id)) {
          this.seenEffectIds.add(fx.id)
          if (fx.type === 'lexicon' || fx.type === 'loanword') {
            this.floatingGlyphs.push({
              type: fx.type,
              x: fx.x,
              y: fx.y,
              fromX: fx.fromX ?? fx.x,
              fromY: fx.fromY ?? fx.y,
              glyph: fx.glyph || '✦',
              word: fx.word || '',
              concept: fx.concept || '',
              color: fx.color || '#fef08a',
              born: performance.now(),
              duration: fx.type === 'loanword' ? 4600 : 4000,
            })
          } else {
            this.addRipple(fx.type, fx.x, fx.y, fx.color || '#f5c249', fx.label || '')
          }
        }
      }
    }
  }

  setLens(lens) {
    this.lens = lens
  }

  setHeatmap(layer) {
    this.heatmap = layer || 'off'
  }

  setActiveTool(tool) {
    this.activeTool = tool
  }

  setSelectedTribe(tribeId) {
    this.selectedTribe = tribeId
  }

  addRipple(type, x, y, color = '#f5c249', label = '') {
    this.ripples.push({
      type,
      x,
      y,
      color,
      label,
      born: performance.now(),
      duration: type === 'lightning' ? 1100 : 2100,
    })
    if (type === 'lightning' || type === 'eruption' || type === 'volcano') {
      this.shakeTime = 0.45
      this.shakeIntensity = type === 'eruption' ? 8.5 : 7.0
      this.lightningFlash = type === 'lightning' ? 0.95 : 0.65
    }
  }

  refreshLayout() {
    this._computeLayout()
  }

  _lerpEntity(id, x, y) {
    const prev = this.smoothPos.get(id)
    if (!prev) {
      this.smoothPos.set(id, { x, y })
      return { x, y }
    }
    prev.x += (x - prev.x) * 0.14
    prev.y += (y - prev.y) * 0.14
    return prev
  }

  _start() {
    const frame = (now) => {
      this._render(now * 0.001)
      this.raf = requestAnimationFrame(frame)
    }
    this.raf = requestAnimationFrame(frame)
  }

  _render(t) {
    const ctx = this.ctx
    const { ox, oy, cell, w, h } = this.layout
    ctx.save()
    ctx.scale(this.dpr, this.dpr)
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - 0.016)
      const damp = this.shakeTime / 0.45
      const mag = this.shakeIntensity * damp * damp
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2)
    }

    // 1. Full-bleed painterly deep ocean backdrop
    const bgGrad = ctx.createRadialGradient(w * 0.42, h * 0.45, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.85)
    bgGrad.addColorStop(0, '#0e4964')
    bgGrad.addColorStop(0.52, '#0a334d')
    bgGrad.addColorStop(1, '#061c2e')
    ctx.fillStyle = bgGrad
    ctx.fillRect(0, 0, w, h)

    // Animated ambient ocean wave glints across full canvas
    ctx.strokeStyle = 'rgba(130, 232, 238, 0.09)'
    ctx.lineWidth = 1.2
    for (let i = 0; i < 28; i++) {
      const wy = ((i * 47 + t * 7) % (h + 40)) - 20
      const wx = ((i * 113 + Math.sin(t * 0.5 + i) * 35) % (w + 80)) - 40
      ctx.beginPath()
      ctx.moveTo(wx, wy)
      ctx.quadraticCurveTo(wx + 22, wy - 4, wx + 44, wy)
      ctx.stroke()
    }

    if (!this.state) {
      ctx.restore()
      return
    }

    const { tiles, width, height, tribes, settlements, explorers, herds, monoliths, storms } = this.state
    const tileAt = (x, y) => (x >= 0 && y >= 0 && x < width && y < height ? tiles[y * width + x] : null)

    // 2. Render Animated Ocean-Current Ribbons, Shallows Glow & Ice Drift Land Bridges
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const tile = tiles[y * width + x]
        const px = ox + x * cell
        const py = oy + y * cell
        if (tile.biome === 'shallows') {
          const shimmer = 0.08 * Math.sin(t * 2.2 + x * 0.7 + y * 0.5)
          ctx.fillStyle = `rgba(38, 178, 186, ${0.58 + shimmer})`
          ctx.beginPath()
          ctx.roundRect(px - 2, py - 2, cell + 4, cell + 4, cell * 0.35)
          ctx.fill()
        } else if (tile.biome === 'deep_ocean') {
          // Flowing curved multi-segment animated ocean-current ribbon
          const seedCell = hashCell(x, y)
          if (seedCell > 0.32) {
            const phase = (t * 0.42 + seedCell) % 1
            const alpha = Math.sin(phase * Math.PI)
            const cx = px + cell * 0.5
            const cy = py + cell * 0.5
            const vx = (tile.currentX || 0.5) * cell * 0.68
            const vy = (tile.currentY || 0.2) * cell * 0.68
            const perpX = -vy * 0.22
            const perpY = vx * 0.22
            const drift = (phase - 0.5) * 0.65
            const sx = cx - vx * 0.55 + vx * drift
            const sy = cy - vy * 0.55 + vy * drift
            const ex = cx + vx * 0.55 + vx * drift
            const ey = cy + vy * 0.55 + vy * drift
            const mx = (sx + ex) * 0.5 + perpX * Math.sin(t * 1.8 + x * 0.6 + y * 0.5)
            const my = (sy + ey) * 0.5 + perpY * Math.sin(t * 1.8 + x * 0.6 + y * 0.5)

            ctx.strokeStyle = `rgba(125, 232, 246, ${0.24 * alpha})`
            ctx.lineWidth = 1.5
            ctx.lineCap = 'round'
            ctx.beginPath()
            ctx.moveTo(sx, sy)
            ctx.quadraticCurveTo(mx, my, ex, ey)
            ctx.stroke()

            // Travelling crest glint along the current ribbon
            ctx.fillStyle = `rgba(210, 250, 255, ${0.34 * alpha})`
            ctx.beginPath()
            ctx.arc(ex, ey, 1.35, 0, Math.PI * 2)
            ctx.fill()
          }
        }

        // Shimmering Translucent Ice Drift Land Bridges (passable frozen shallows/straits)
        if (tile.iceBridge) {
          const icePulse = 0.5 + 0.5 * Math.sin(t * 2.6 + x * 0.9 + y * 0.7)
          ctx.save()
          // Outer glacial frost aura
          ctx.fillStyle = `rgba(186, 230, 253, ${0.26 + icePulse * 0.14})`
          ctx.beginPath()
          ctx.roundRect(px - 2, py - 2, cell + 4, cell + 4, cell * 0.32)
          ctx.fill()

          // Translucent crystalline ice slab
          const iceGrad = ctx.createLinearGradient(px, py, px + cell, py + cell)
          iceGrad.addColorStop(0, `rgba(224, 247, 255, ${0.72 + icePulse * 0.14})`)
          iceGrad.addColorStop(0.55, `rgba(147, 197, 253, ${0.58 + icePulse * 0.12})`)
          iceGrad.addColorStop(1, `rgba(186, 230, 253, ${0.68 + icePulse * 0.12})`)
          ctx.fillStyle = iceGrad
          ctx.strokeStyle = `rgba(240, 249, 255, ${0.72 + icePulse * 0.22})`
          ctx.lineWidth = 1.25
          ctx.beginPath()
          ctx.roundRect(px + 1, py + 1, cell - 2, cell - 2, cell * 0.24)
          ctx.fill()
          ctx.stroke()

          // Crystalline refraction facet lines
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)'
          ctx.lineWidth = 0.9
          ctx.beginPath()
          ctx.moveTo(px + cell * 0.18, py + cell * 0.34)
          ctx.lineTo(px + cell * 0.52, py + cell * 0.18)
          ctx.lineTo(px + cell * 0.82, py + cell * 0.54)
          ctx.moveTo(px + cell * 0.28, py + cell * 0.76)
          ctx.lineTo(px + cell * 0.68, py + cell * 0.62)
          ctx.stroke()

          // Animated frost-star sparkle
          const sparkle = Math.pow(0.5 + 0.5 * Math.sin(t * 4.2 + x * 1.7 + y * 2.3), 3)
          if (sparkle > 0.35) {
            ctx.fillStyle = `rgba(255, 255, 255, ${0.4 + sparkle * 0.6})`
            const sx = px + cell * (0.28 + hashCell(x, y) * 0.44)
            const sy = py + cell * (0.28 + hashCell(y, x) * 0.44)
            ctx.beginPath()
            ctx.arc(sx, sy, 1.8 * sparkle, 0, Math.PI * 2)
            ctx.fill()
          }
          ctx.restore()
        }
      }
    }

    // 3. Render Land Biomes + Animated Shoreline Foam
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const tile = tiles[y * width + x]
        if (tile.biome === 'deep_ocean' || tile.biome === 'shallows') continue
        const px = ox + x * cell
        const py = oy + y * cell
        const n = hashCell(x, y)

        // Animated white wave foam ring along coastal edges
        if (tile.coastal) {
          const foamPulse = 2.5 + Math.sin(t * 2.8 + x * 0.9 + y * 0.7) * 1.4
          ctx.fillStyle = 'rgba(224, 252, 255, 0.27)'
          ctx.beginPath()
          ctx.roundRect(px - foamPulse, py - foamPulse, cell + foamPulse * 2, cell + foamPulse * 2, cell * 0.38)
          ctx.fill()
        }

        // Base warm sand beach underlay
        ctx.fillStyle = '#dec48a'
        ctx.beginPath()
        ctx.roundRect(px - 1, py - 1, cell + 2, cell + 2, cell * 0.28)
        ctx.fill()

        // Biome surface coat
        if (tile.biome === 'sand') {
          ctx.fillStyle = n > 0.5 ? '#e7d097' : '#dbc082'
          ctx.beginPath()
          ctx.roundRect(px, py, cell, cell, cell * 0.24)
          ctx.fill()
        } else if (tile.biome === 'meadow') {
          const lush = Math.min(1, tile.flora / 85)
          const r = Math.round(138 - lush * 32)
          const g = Math.round(176 + lush * 16)
          const b = Math.round(86 - lush * 10)
          ctx.fillStyle = `rgb(${r},${g},${b})`
          ctx.beginPath()
          ctx.roundRect(px, py, cell, cell, cell * 0.24)
          ctx.fill()
          // Wildflowers during Rain & Bloom or rich flora
          if (tile.blossomTimer > 0 || tile.flora > 72) {
            ctx.fillStyle = tile.blossomTimer > 0 ? '#fde047' : 'rgba(254, 240, 138, 0.75)'
            ctx.beginPath()
            ctx.arc(px + cell * (0.28 + n * 0.3), py + cell * (0.3 + (1 - n) * 0.35), 2.1, 0, Math.PI * 2)
            ctx.arc(px + cell * (0.68 - n * 0.2), py + cell * (0.64 - n * 0.2), 1.8, 0, Math.PI * 2)
            ctx.fill()
          }
        } else if (tile.biome === 'forest') {
          ctx.fillStyle = '#2d7252'
          ctx.beginPath()
          ctx.roundRect(px, py, cell, cell, cell * 0.24)
          ctx.fill()
          // Painterly swaying tree canopy clusters
          const sway = Math.sin(t * 1.6 + x * 0.8 + y) * 1.2
          const trees = [
            [0.32, 0.36, 0.23, '#1f5a3f'],
            [0.68, 0.42, 0.21, '#266d4c'],
            [0.48, 0.68, 0.24, '#36875f'],
          ]
          for (const [tx, ty, tr, col] of trees) {
            ctx.fillStyle = col
            ctx.beginPath()
            ctx.arc(px + cell * tx + sway, py + cell * ty, cell * tr, 0, Math.PI * 2)
            ctx.fill()
          }
        } else if (tile.biome === 'mountain') {
          ctx.fillStyle = '#5c6b73'
          ctx.beginPath()
          ctx.roundRect(px, py, cell, cell, cell * 0.22)
          ctx.fill()
          // Sunlit sculpted mountain peak
          ctx.fillStyle = '#7c8b94'
          ctx.beginPath()
          ctx.moveTo(px + cell * 0.12, py + cell * 0.84)
          ctx.lineTo(px + cell * 0.5, py + cell * 0.14)
          ctx.lineTo(px + cell * 0.88, py + cell * 0.84)
          ctx.closePath()
          ctx.fill()
          // Snow cap
          ctx.fillStyle = '#edf6f9'
          ctx.beginPath()
          ctx.moveTo(px + cell * 0.38, py + cell * 0.36)
          ctx.lineTo(px + cell * 0.5, py + cell * 0.14)
          ctx.lineTo(px + cell * 0.62, py + cell * 0.36)
          ctx.closePath()
          ctx.fill()
        } else if (tile.biome === 'volcano') {
          ctx.fillStyle = '#3b2f35'
          ctx.beginPath()
          ctx.roundRect(px, py, cell, cell, cell * 0.22)
          ctx.fill()
          // Basalt cone
          ctx.fillStyle = '#4f3a3f'
          ctx.beginPath()
          ctx.moveTo(px + cell * 0.1, py + cell * 0.86)
          ctx.lineTo(px + cell * 0.5, py + cell * 0.18)
          ctx.lineTo(px + cell * 0.9, py + cell * 0.86)
          ctx.closePath()
          ctx.fill()
          // Pulsing magma caldera
          const heatGlow = 0.65 + 0.35 * Math.sin(t * 4.5 + x)
          ctx.fillStyle = `rgba(255, 92, 42, ${heatGlow})`
          ctx.beginPath()
          ctx.ellipse(px + cell * 0.5, py + cell * 0.26, cell * 0.16, cell * 0.09, 0, 0, Math.PI * 2)
          ctx.fill()
          // Rising ember puff
          const puffY = py + cell * 0.18 - ((t * 14 + x * 5) % 18)
          ctx.fillStyle = `rgba(251, 146, 60, ${0.42 * (1 - ((t * 14 + x * 5) % 18) / 18)})`
          ctx.beginPath()
          ctx.arc(px + cell * 0.5 + Math.sin(t * 2 + x) * 3, puffY, 3, 0, Math.PI * 2)
          ctx.fill()
        }

        // Emerging Volcanic Islet Plumes & Hydrothermal Glow
        if (tile.tectonicIslet) {
          const cxT = px + cell * 0.5
          const cyT = py + cell * 0.5
          const plumeStrength = tile.plumeTimer > 0 ? 1.0 : 0.48
          const glowPulse = 0.5 + 0.5 * Math.sin(t * 3.8 + x * 1.3 + y)
          ctx.save()
          // Thermal ring around emerging basalt shore
          ctx.strokeStyle = `rgba(251, 113, 133, ${(0.28 + glowPulse * 0.28) * plumeStrength})`
          ctx.lineWidth = 1.6
          ctx.beginPath()
          ctx.arc(cxT, cyT, cell * (0.44 + glowPulse * 0.1), 0, Math.PI * 2)
          ctx.stroke()

          // Billowing volcanic ash-and-ember plumes on emerging volcanic cores
          if (tile.biome === 'volcano' || tile.plumeTimer > 0) {
            for (let k = 0; k < 3; k++) {
              const pProg = ((t * 0.55 + k * 0.33 + hashCell(x, y)) % 1)
              const plumeX = cxT + Math.sin(t * 2.1 + k * 2 + x) * (3 + pProg * 7)
              const plumeY = py + cell * 0.25 - pProg * cell * 1.15
              const plumeR = cell * (0.12 + pProg * 0.22)
              ctx.fillStyle = `rgba(255, 138, 76, ${(1 - pProg) * 0.38 * plumeStrength})`
              ctx.beginPath()
              ctx.arc(plumeX, plumeY, plumeR, 0, Math.PI * 2)
              ctx.fill()
              ctx.fillStyle = `rgba(254, 240, 138, ${(1 - pProg) * 0.72 * plumeStrength})`
              ctx.beginPath()
              ctx.arc(plumeX + Math.cos(t * 5 + k) * 2.5, plumeY - 2, 1.5, 0, Math.PI * 2)
              ctx.fill()
            }
          }
          ctx.restore()
        }

        // Anthropogenic Over-Logging / Aridification visual cue
        if ((tile.deforestation || 0) > 0.25 && !tile.terraform) {
          ctx.fillStyle = `rgba(180, 126, 68, ${Math.min(0.45, tile.deforestation * 0.5)})`
          ctx.beginPath()
          ctx.roundRect(px + 2, py + 2, cell - 4, cell - 4, cell * 0.18)
          ctx.fill()
          ctx.strokeStyle = 'rgba(120, 74, 34, 0.5)'
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.moveTo(px + cell * 0.25, py + cell * 0.65)
          ctx.lineTo(px + cell * 0.52, py + cell * 0.48)
          ctx.lineTo(px + cell * 0.74, py + cell * 0.68)
          ctx.stroke()
        }

        // Lush Anthropogenic Terraforming Art: Terraced Rice-Meadows, Sacred Groves, Irrigation Canals, Stone Shrines
        if (tile.terraform === 'terrace') {
          const steps = [
            [0.14, 0.22, 0.72, 0.22, '#65b85c'],
            [0.1, 0.44, 0.8, 0.22, '#86cf63'],
            [0.14, 0.66, 0.72, 0.2, '#b8df6c'],
          ]
          for (const [rx, ry, rw, rh, col] of steps) {
            ctx.fillStyle = col
            ctx.beginPath()
            ctx.roundRect(px + cell * rx, py + cell * ry, cell * rw, cell * rh, cell * 0.1)
            ctx.fill()
            ctx.strokeStyle = 'rgba(186, 245, 255, 0.55)'
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.moveTo(px + cell * (rx + 0.06), py + cell * (ry + rh))
            ctx.lineTo(px + cell * (rx + rw - 0.06), py + cell * (ry + rh))
            ctx.stroke()
          }
          // Golden grain glint
          ctx.fillStyle = '#fef08a'
          ctx.beginPath()
          ctx.arc(px + cell * 0.34, py + cell * 0.54, 1.4, 0, Math.PI * 2)
          ctx.arc(px + cell * 0.64, py + cell * 0.74, 1.4, 0, Math.PI * 2)
          ctx.fill()
        } else if (tile.terraform === 'grove') {
          const pulse = 0.5 + 0.5 * Math.sin(t * 2.6 + x + y)
          const gx = px + cell * 0.5
          const gy = py + cell * 0.5
          // Luminous emerald sanctuary halo
          ctx.strokeStyle = `rgba(74, 222, 128, ${0.38 + pulse * 0.32})`
          ctx.lineWidth = 1.6
          ctx.beginPath()
          ctx.arc(gx, gy, cell * 0.38, 0, Math.PI * 2)
          ctx.stroke()
          // Sacred canopy crown
          const crowns = [
            [-0.16, -0.1, 0.2, '#15803d'],
            [0.16, -0.06, 0.19, '#16a34a'],
            [0, 0.14, 0.22, '#22c55e'],
          ]
          for (const [dx, dy, tr, col] of crowns) {
            ctx.fillStyle = col
            ctx.beginPath()
            ctx.arc(gx + cell * dx, gy + cell * dy, cell * tr, 0, Math.PI * 2)
            ctx.fill()
          }
          // Floating sanctuary firefly motes
          ctx.fillStyle = `rgba(254, 249, 195, ${0.55 + pulse * 0.45})`
          ctx.beginPath()
          ctx.arc(gx + Math.cos(t * 2.2 + x) * cell * 0.24, gy + Math.sin(t * 2.5 + y) * cell * 0.2, 1.7, 0, Math.PI * 2)
          ctx.fill()
        } else if (tile.terraform === 'canal') {
          // Stone aqueduct banks + shimmering animated turquoise water channel
          ctx.strokeStyle = '#cbd5e1'
          ctx.lineWidth = Math.max(4.2, cell * 0.22)
          ctx.lineCap = 'round'
          ctx.beginPath()
          ctx.moveTo(px + cell * 0.12, py + cell * 0.52)
          ctx.quadraticCurveTo(px + cell * 0.5, py + cell * 0.28, px + cell * 0.88, py + cell * 0.52)
          ctx.stroke()

          ctx.strokeStyle = '#22d3ee'
          ctx.lineWidth = Math.max(2.6, cell * 0.13)
          ctx.beginPath()
          ctx.moveTo(px + cell * 0.12, py + cell * 0.52)
          ctx.quadraticCurveTo(px + cell * 0.5, py + cell * 0.28, px + cell * 0.88, py + cell * 0.52)
          ctx.stroke()

          // Animated flowing water ripple dashes
          const dashOff = (t * 14 + x * 4) % 10
          ctx.save()
          ctx.strokeStyle = 'rgba(224, 252, 255, 0.85)'
          ctx.lineWidth = 1.2
          ctx.setLineDash([3, 5])
          ctx.lineDashOffset = -dashOff
          ctx.beginPath()
          ctx.moveTo(px + cell * 0.14, py + cell * 0.52)
          ctx.quadraticCurveTo(px + cell * 0.5, py + cell * 0.28, px + cell * 0.86, py + cell * 0.52)
          ctx.stroke()
          ctx.restore()
        } else if (tile.terraform === 'shrine') {
          const sx = px + cell * 0.5
          const sy = py + cell * 0.52
          const pulse = 0.5 + 0.5 * Math.sin(t * 3.2 + x * 0.7)
          // Serenity aura
          ctx.fillStyle = `rgba(192, 132, 252, ${0.14 + pulse * 0.16})`
          ctx.beginPath()
          ctx.arc(sx, sy, cell * 0.38, 0, Math.PI * 2)
          ctx.fill()
          // Tiered stone plinth & twin pillars
          ctx.fillStyle = '#e2e8f0'
          ctx.strokeStyle = '#334155'
          ctx.lineWidth = 1
          ctx.fillRect(sx - cell * 0.24, sy + cell * 0.08, cell * 0.48, cell * 0.14)
          ctx.fillRect(sx - cell * 0.16, sy - cell * 0.18, cell * 0.09, cell * 0.26)
          ctx.fillRect(sx + cell * 0.07, sy - cell * 0.18, cell * 0.09, cell * 0.26)
          // Lintel roof
          ctx.fillStyle = '#cbd5e1'
          ctx.fillRect(sx - cell * 0.24, sy - cell * 0.24, cell * 0.48, cell * 0.08)
          // Glowing sanctum orb
          ctx.fillStyle = `rgba(254, 240, 138, ${0.7 + pulse * 0.3})`
          ctx.beginPath()
          ctx.arc(sx, sy - cell * 0.04, 2.6, 0, Math.PI * 2)
          ctx.fill()
        }

        // Culture Lens: tribal territory tint & soft border
        if (this.lens === 'culture' && tile.owner && tribes[tile.owner]) {
          const col = tribes[tile.owner].color
          ctx.fillStyle = col + '28'
          ctx.fillRect(px, py, cell, cell)
          ctx.strokeStyle = col + 'aa'
          ctx.lineWidth = 1.6
          const dirs = [
            [0, -1, px, py, px + cell, py],
            [1, 0, px + cell, py, px + cell, py + cell],
            [0, 1, px, py + cell, px + cell, py + cell],
            [-1, 0, px, py, px, py + cell],
          ]
          for (const [dx, dy, x1, y1, x2, y2] of dirs) {
            const nb = tileAt(x + dx, y + dy)
            if (!nb || nb.owner !== tile.owner) {
              ctx.beginPath()
              ctx.moveTo(x1, y1)
              ctx.lineTo(x2, y2)
              ctx.stroke()
            }
          }
        }
      }
    }

    // 3b. Cellular-Automata Spatial Gradient Heatmap Overlay
    if (this.heatmap && this.heatmap !== 'off') {
      const layer = this.heatmap
      const valOf = (tile) => {
        if (!tile) return 0
        if (layer === 'fertility') return Number(tile.fertility ?? 0)
        if (layer === 'moisture') return Number(tile.moisture ?? 0)
        if (layer === 'temperature') return Number(tile.temperature ?? 0.5)
        if (layer === 'fauna') return Number(tile.fauna ?? 0)
        if (layer === 'threat') return Number(tile.threat ?? 0)
        return 0
      }
      const heatColor = (v) => {
        const c = Math.max(0, Math.min(1, v))
        if (layer === 'fertility') {
          const r = Math.round(24 + c * 110)
          const g = Math.round(70 + c * 175)
          const b = Math.round(52 + (1 - c) * 35)
          return `rgba(${r},${g},${b},${0.16 + c * 0.52})`
        }
        if (layer === 'moisture') {
          const r = Math.round(20 + (1 - c) * 90)
          const g = Math.round(130 + c * 95)
          const b = Math.round(170 + c * 85)
          return `rgba(${r},${g},${b},${0.18 + c * 0.46})`
        }
        if (layer === 'temperature') {
          const r = Math.round(40 + c * 215)
          const g = Math.round(190 - Math.abs(c - 0.5) * 140)
          const b = Math.round(235 - c * 200)
          return `rgba(${r},${g},${b},${0.22 + c * 0.40})`
        }
        if (layer === 'fauna') {
          const r = Math.round(120 + c * 135)
          const g = Math.round(70 + c * 155)
          const b = Math.round(220 - c * 140)
          return `rgba(${r},${g},${b},${c > 0.04 ? 0.14 + c * 0.58 : 0.04})`
        }
        // threat
        const r = Math.round(220 + c * 35)
        const g = Math.round(145 - c * 105)
        const b = Math.round(45 + (1 - c) * 35)
        return `rgba(${r},${g},${b},${c > 0.04 ? 0.16 + c * 0.62 : 0.03})`
      }

      let peakX = 0
      let peakY = 0
      let peakV = -1
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const tile = tiles[y * width + x]
          const v = valOf(tile)
          if (v > peakV) {
            peakV = v
            peakX = x
            peakY = y
          }
          const px = ox + x * cell
          const py = oy + y * cell
          ctx.fillStyle = heatColor(v)
          ctx.fillRect(px, py, cell, cell)

          // Cellular gradient vector arrow (dx, dy)
          const vL = valOf(tileAt(Math.max(0, x - 1), y))
          const vR = valOf(tileAt(Math.min(width - 1, x + 1), y))
          const vU = valOf(tileAt(x, Math.max(0, y - 1)))
          const vD = valOf(tileAt(x, Math.min(height - 1, y + 1)))
          const gx = (vR - vL) * 0.5
          const gy = (vD - vU) * 0.5
          const mag = Math.hypot(gx, gy)
          if (mag > 0.045) {
            const cx = px + cell * 0.5
            const cy = py + cell * 0.5
            const len = Math.min(cell * 0.34, mag * cell * 1.45)
            const ux = gx / mag
            const uy = gy / mag
            const ex = cx + ux * len
            const ey = cy + uy * len
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)'
            ctx.lineWidth = 1.15
            ctx.beginPath()
            ctx.moveTo(cx - ux * len * 0.35, cy - uy * len * 0.35)
            ctx.lineTo(ex, ey)
            ctx.stroke()
            ctx.fillStyle = 'rgba(255, 255, 255, 0.72)'
            ctx.beginPath()
            ctx.arc(ex, ey, 1.5, 0, Math.PI * 2)
            ctx.fill()
          }
        }
      }

      // Highlight global cellular peak
      if (peakV > 0.05) {
        const px = ox + (peakX + 0.5) * cell
        const py = oy + (peakY + 0.5) * cell
        const pulse = 0.5 + 0.5 * Math.sin(t * 4)
        ctx.save()
        ctx.strokeStyle = '#fef08a'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(px, py, cell * (0.42 + pulse * 0.14), 0, Math.PI * 2)
        ctx.stroke()
        ctx.font = '700 9.5px Inter, sans-serif'
        ctx.textAlign = 'center'
        ctx.fillStyle = 'rgba(6, 18, 28, 0.85)'
        const tag = `${layer.toUpperCase()} PEAK ${Math.round(peakV * 100)}%`
        const tw = ctx.measureText(tag).width + 10
        ctx.beginPath()
        ctx.roundRect(px - tw * 0.5, py - cell * 0.72 - 8, tw, 15, 7)
        ctx.fill()
        ctx.fillStyle = '#fef08a'
        ctx.fillText(tag, px, py - cell * 0.72 + 2.5)
        ctx.restore()
      }
    }

    // 4. Culture Lens: Diplomatic Trade / Alliance / War Arcs between Capitals
    if (this.lens === 'culture') {
      const capitals = {}
      for (const s of settlements) {
        if (!capitals[s.tribeId]) capitals[s.tribeId] = s
      }
      const ids = Object.keys(tribes)
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const aId = ids[i]
          const bId = ids[j]
          const rel = tribes[aId]?.relations?.[bId]
          if (!rel || rel.status === 'unknown') continue
          const capA = capitals[aId]
          const capB = capitals[bId]
          if (!capA || !capB) continue
          const ax = ox + (capA.x + 0.5) * cell
          const ay = oy + (capA.y + 0.5) * cell
          const bx = ox + (capB.x + 0.5) * cell
          const by = oy + (capB.y + 0.5) * cell
          const mx = (ax + bx) * 0.5
          const my = (ay + by) * 0.5 - 26

          ctx.save()
          ctx.beginPath()
          ctx.moveTo(ax, ay)
          ctx.quadraticCurveTo(mx, my, bx, by)
          ctx.lineWidth = rel.status === 'alliance' ? 2.6 : 2.0
          if (rel.status === 'alliance') ctx.strokeStyle = 'rgba(74, 222, 128, 0.85)'
          else if (rel.status === 'trade') ctx.strokeStyle = 'rgba(245, 194, 73, 0.85)'
          else if (rel.status === 'war' || rel.status === 'rival') {
            ctx.strokeStyle = 'rgba(251, 113, 133, 0.85)'
            ctx.setLineDash([6, 4])
          } else {
            ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)'
            ctx.setLineDash([4, 5])
          }
          ctx.stroke()
          ctx.restore()
        }
      }

      // 4b. Radiant Syncretic Pact Arcs & Shared Wonder Badges
      for (const pact of this.state.syncreticPacts || []) {
        const capA = capitals[pact.tribes[0]]
        const capB = capitals[pact.tribes[1]]
        if (!capA || !capB) continue
        const ax = ox + (capA.x + 0.5) * cell
        const ay = oy + (capA.y + 0.5) * cell
        const bx = ox + (capB.x + 0.5) * cell
        const by = oy + (capB.y + 0.5) * cell
        const mx = (ax + bx) * 0.5
        const my = (ay + by) * 0.5 - 38

        ctx.save()
        ctx.beginPath()
        ctx.moveTo(ax, ay)
        ctx.quadraticCurveTo(mx, my, bx, by)
        ctx.strokeStyle = pact.wonderComplete ? 'rgba(254, 240, 138, 0.92)' : 'rgba(216, 180, 254, 0.9)'
        ctx.lineWidth = 3.2
        ctx.stroke()

        // Travelling harmonic light mote along the Syncretic Pact arc
        const u = (t * 0.38) % 1
        const inv = 1 - u
        const pxM = inv * inv * ax + 2 * inv * u * mx + u * u * bx
        const pyM = inv * inv * ay + 2 * inv * u * my + u * u * by
        ctx.fillStyle = '#fef9c3'
        ctx.beginPath()
        ctx.arc(pxM, pyM, 3.2, 0, Math.PI * 2)
        ctx.fill()

        // Midpoint Shared Wonder pill
        const midX = 0.25 * ax + 0.5 * mx + 0.25 * bx
        const midY = 0.25 * ay + 0.5 * my + 0.25 * by
        const tag = `✦ ${pact.wonderName} · ${pact.wonderProgress}%`
        ctx.font = '700 9.5px Inter, sans-serif'
        const tw = ctx.measureText(tag).width + 12
        ctx.fillStyle = 'rgba(18, 12, 36, 0.88)'
        ctx.strokeStyle = pact.wonderComplete ? '#fef08a' : '#c084fc'
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.roundRect(midX - tw * 0.5, midY - 9, tw, 16, 8)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#fef9c3'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(tag, midX, midY - 1)
        ctx.restore()
      }
    }

    // 5. Ancient Monoliths
    for (const m of monoliths) {
      const cx = ox + (m.x + 0.5) * cell
      const cy = oy + (m.y + 0.5) * cell
      const pulse = 0.5 + 0.5 * Math.sin(t * 3 + m.x)
      // Aura ring
      ctx.strokeStyle = `rgba(192, 132, 252, ${0.28 + pulse * 0.35})`
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.arc(cx, cy, cell * (0.38 + pulse * 0.12), 0, Math.PI * 2)
      ctx.stroke()
      // Obelisk stone
      ctx.fillStyle = '#2e1d4a'
      ctx.strokeStyle = '#d8b4fe'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(cx, cy - cell * 0.38)
      ctx.lineTo(cx + cell * 0.16, cy + cell * 0.24)
      ctx.lineTo(cx - cell * 0.16, cy + cell * 0.24)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      // Rune glyph
      ctx.fillStyle = '#f5d0fe'
      ctx.font = `bold ${Math.max(10, Math.round(cell * 0.34))}px sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(m.rune || '❖', cx, cy + 1)
    }

    // 6. Wildlife Herds (smoothly interpolated)
    for (const h of herds) {
      const p = this._lerpEntity(h.id, h.x, h.y)
      const cx = ox + (p.x + 0.5) * cell + Math.sin(t * 2 + p.x * 3) * 2
      const cy = oy + (p.y + 0.5) * cell + Math.cos(t * 1.8 + p.y * 2) * 1.5
      ctx.save()
      if (h.domesticatedBy && tribes[h.domesticatedBy]) {
        // Warm pastoral sanctuary ring around domesticated herds
        ctx.strokeStyle = tribes[h.domesticatedBy].color
        ctx.lineWidth = 1.4
        ctx.beginPath()
        ctx.arc(cx, cy, cell * 0.26, 0, Math.PI * 2)
        ctx.stroke()
      } else if ((h.huntingPressure || 0) >= 0.45) {
        // Fleeing motion indicator
        ctx.strokeStyle = 'rgba(251, 113, 133, 0.65)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.arc(cx, cy, cell * 0.24, 0, Math.PI * 1.1)
        ctx.stroke()
      }
      if (h.species === 'Sea Turtle') {
        ctx.fillStyle = '#34d399'
        ctx.beginPath()
        ctx.ellipse(cx, cy, cell * 0.14, cell * 0.1, Math.sin(t + p.x) * 0.3, 0, Math.PI * 2)
        ctx.fill()
      } else if (h.role === 'herbivore') {
        // Warm golden stag / aurochs dots
        ctx.fillStyle = h.species === 'Golden Stag' ? '#fde68a' : '#d6a46c'
        ctx.beginPath()
        ctx.arc(cx - 2.5, cy, 2.8, 0, Math.PI * 2)
        ctx.arc(cx + 2.5, cy + 1.5, 2.4, 0, Math.PI * 2)
        ctx.fill()
      } else {
        // Predator silhouette
        ctx.fillStyle = '#f43f5e'
        ctx.beginPath()
        ctx.moveTo(cx, cy - 3.5)
        ctx.lineTo(cx + 3.5, cy + 3)
        ctx.lineTo(cx - 3.5, cy + 3)
        ctx.closePath()
        ctx.fill()
      }
      ctx.restore()
    }

    // 7. Tribal Settlements, Glowing Campfires, and Radiant Solar Monuments
    for (const s of settlements) {
      const tribe = tribes[s.tribeId]
      const col = tribe?.color || '#f5c249'
      const cx = ox + (s.x + 0.5) * cell
      const cy = oy + (s.y + 0.5) * cell

      // Warm campfire aura
      const glow = 0.32 + 0.14 * Math.sin(t * 6 + s.x)
      const radGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, cell * 0.65)
      radGrad.addColorStop(0, `rgba(255, 215, 110, ${glow})`)
      radGrad.addColorStop(1, 'rgba(255, 215, 110, 0)')
      ctx.fillStyle = radGrad
      ctx.beginPath()
      ctx.arc(cx, cy, cell * 0.65, 0, Math.PI * 2)
      ctx.fill()

      // Village huts or Stone Town
      ctx.fillStyle = s.tier >= 2 ? '#e2e8f0' : '#c98e53'
      ctx.strokeStyle = '#1e293b'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.roundRect(cx - cell * 0.24, cy - cell * 0.08, cell * 0.48, cell * 0.3, 3)
      ctx.fill()
      ctx.stroke()

      // Colored tribal roof
      ctx.fillStyle = col
      ctx.beginPath()
      ctx.moveTo(cx - cell * 0.3, cy - cell * 0.06)
      ctx.lineTo(cx, cy - cell * 0.34)
      ctx.lineTo(cx + cell * 0.3, cy - cell * 0.06)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()

      // Campfire flame dot
      ctx.fillStyle = '#fb923c'
      ctx.beginPath()
      ctx.arc(cx, cy + cell * 0.16, 2.8 + Math.sin(t * 8 + s.x) * 0.7, 0, Math.PI * 2)
      ctx.fill()

      // Radiant Solar Monument spire!
      if (s.hasMonument) {
        ctx.save()
        ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)'
        ctx.lineWidth = 1.5
        for (let k = 0; k < 6; k++) {
          const ang = t * 0.8 + (k * Math.PI) / 3
          ctx.beginPath()
          ctx.moveTo(cx + Math.cos(ang) * 7, cy - cell * 0.38 + Math.sin(ang) * 7)
          ctx.lineTo(cx + Math.cos(ang) * 14, cy - cell * 0.38 + Math.sin(ang) * 14)
          ctx.stroke()
        }
        ctx.fillStyle = '#fef08a'
        ctx.beginPath()
        ctx.arc(cx, cy - cell * 0.38, 4.5, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }

      // Glowing Tribal Law Sigils on Settlement Crests
      const activeLaws = tribe?.laws || []
      if (activeLaws.length) {
        ctx.save()
        const spacing = 14
        const startX = cx - ((activeLaws.length - 1) * spacing) * 0.5
        const crestY = cy - cell * (s.hasMonument ? 0.66 : 0.48)
        for (let li = 0; li < activeLaws.length; li++) {
          const law = activeLaws[li]
          const lx = startX + li * spacing
          const lp = 0.5 + 0.5 * Math.sin(t * 3.4 + li * 1.4 + s.x)
          // Soft outer sigil glow
          ctx.fillStyle = (law.color || '#fef08a') + '38'
          ctx.beginPath()
          ctx.arc(lx, crestY, 7.2 + lp * 1.8, 0, Math.PI * 2)
          ctx.fill()
          // Crest medallion
          ctx.fillStyle = 'rgba(8, 22, 34, 0.92)'
          ctx.strokeStyle = law.color || '#fef08a'
          ctx.lineWidth = 1.35
          ctx.beginPath()
          ctx.arc(lx, crestY, 6.0, 0, Math.PI * 2)
          ctx.fill()
          ctx.stroke()
          // Glowing sigil glyph
          ctx.fillStyle = law.color || '#fef08a'
          ctx.font = '700 8.5px sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(law.sigil || '✦', lx, crestY + 0.5)
        }
        ctx.restore()
      }

      // Settlement label + latest tribal dialect glyph emblem
      const latestWord = tribe?.lexicon?.length ? tribe.lexicon[tribe.lexicon.length - 1] : null
      const displayName = latestWord && this.lens === 'culture' ? `${latestWord.glyph} ${s.name}` : s.name
      ctx.font = '600 10px Inter, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = 'rgba(6, 18, 28, 0.76)'
      const tw = ctx.measureText(displayName).width + 10
      ctx.beginPath()
      ctx.roundRect(cx - tw * 0.5, cy + cell * 0.32, tw, 14, 5)
      ctx.fill()
      ctx.fillStyle = '#f8fafc'
      ctx.fillText(displayName, cx, cy + cell * 0.32 + 10.5)
    }

    // 8. Explorers & Sailing Outrigger Canoes
    for (const e of explorers) {
      const tribe = tribes[e.tribeId]
      const col = tribe?.color || '#ffffff'
      const p = this._lerpEntity(e.id, e.x, e.y)
      const cx = ox + (p.x + 0.5) * cell
      const cy = oy + (p.y + 0.5) * cell

      if (this.lens === 'culture' && (e.targetX !== e.x || e.targetY !== e.y)) {
        ctx.strokeStyle = col + '66'
        ctx.lineWidth = 1.2
        ctx.setLineDash([3, 3])
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.lineTo(ox + (e.targetX + 0.5) * cell, oy + (e.targetY + 0.5) * cell)
        ctx.stroke()
        ctx.setLineDash([])
      }

      if (e.kind === 'canoe') {
        // Wake ripples
        ctx.strokeStyle = e.isSplinter ? 'rgba(254, 240, 138, 0.78)' : 'rgba(224, 252, 255, 0.55)'
        ctx.lineWidth = e.isSplinter ? 1.5 : 1.1
        ctx.beginPath()
        ctx.arc(cx, cy + 2, cell * (e.isSplinter ? 0.29 : 0.22) + Math.sin(t * 5) * 1.2, 0.15 * Math.PI, 0.85 * Math.PI)
        ctx.stroke()
        // Hull (twin-hulled expedition catamaran for splinters)
        ctx.fillStyle = e.isSplinter ? '#92400e' : '#78350f'
        ctx.beginPath()
        ctx.ellipse(cx, cy + 2, cell * (e.isSplinter ? 0.3 : 0.24), cell * 0.1, 0, 0, Math.PI * 2)
        ctx.fill()
        // Billowing white sail with tribal stripe
        ctx.fillStyle = e.isSplinter ? '#fef9c3' : '#fefce8'
        ctx.beginPath()
        ctx.moveTo(cx, cy - cell * (e.isSplinter ? 0.34 : 0.28))
        ctx.quadraticCurveTo(cx + cell * 0.22, cy - cell * 0.1, cx, cy + 1)
        ctx.closePath()
        ctx.fill()
        if (e.isSplinter) {
          // Second expedition sail
          ctx.fillStyle = col
          ctx.beginPath()
          ctx.moveTo(cx - cell * 0.08, cy - cell * 0.26)
          ctx.quadraticCurveTo(cx - cell * 0.24, cy - cell * 0.1, cx - cell * 0.08, cy + 1)
          ctx.closePath()
          ctx.fill()
        }
        ctx.fillStyle = col
        ctx.fillRect(cx - 1.5, cy - cell * 0.26, 3, cell * 0.24)
      } else {
        // Explorer band lantern marker
        ctx.fillStyle = col
        ctx.strokeStyle = '#071d2c'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.arc(cx, cy, Math.max(4.5, cell * 0.16), 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }
    }

    // 9. Drifting Translucent Weather Clouds & Rain Sheets
    for (const st of storms) {
      const p = this._lerpEntity(st.id, st.x, st.y)
      const cx = ox + p.x * cell
      const cy = oy + p.y * cell
      const r = st.radius * cell * 0.55
      ctx.save()
      ctx.fillStyle = `rgba(226, 244, 250, ${0.14 + st.intensity * 0.14})`
      ctx.beginPath()
      ctx.arc(cx - r * 0.35, cy, r * 0.58, 0, Math.PI * 2)
      ctx.arc(cx + r * 0.32, cy + 4, r * 0.52, 0, Math.PI * 2)
      ctx.arc(cx, cy - r * 0.22, r * 0.62, 0, Math.PI * 2)
      ctx.fill()
      if (st.rain && st.intensity > 0.45) {
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)'
        ctx.lineWidth = 1.1
        for (let k = -2; k <= 2; k++) {
          const rx = cx + k * (r * 0.26)
          const ry = cy + ((t * 48 + k * 11) % 24)
          ctx.beginPath()
          ctx.moveTo(rx, ry)
          ctx.lineTo(rx - 3, ry + 8)
          ctx.stroke()
        }
      }
      ctx.restore()
    }

    // 10. Culture Lens: Floating Tinker Instinct Confidence Pills above each Tribe's Capital
    if (this.lens === 'culture') {
      const drawn = new Set()
      for (const s of settlements) {
        if (drawn.has(s.tribeId)) continue
        drawn.add(s.tribeId)
        const tribe = tribes[s.tribeId]
        const dec = tribe?.lastDecision
        if (!dec) continue
        const cx = ox + (s.x + 0.5) * cell
        const cy = oy + (s.y + 0.5) * cell - cell * 0.78
        const pct = dec.confidence ? `${Math.round(dec.confidence * 100)}%` : 'Tinker'
        const label = `✦ ${dec.chosen.replace(/_/g, ' ')} · ${pct}`
        ctx.font = '600 10px Inter, sans-serif'
        const bw = ctx.measureText(label).width + 14
        ctx.fillStyle = 'rgba(7, 20, 30, 0.84)'
        ctx.strokeStyle = tribe.color + 'cc'
        ctx.lineWidth = 1.1
        ctx.beginPath()
        ctx.roundRect(cx - bw * 0.5, cy - 9, bw, 17, 9)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#f8fafc'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(label, cx, cy)
      }
    }

    // 11. Golden Miracle Ripples & Lightning Flashes
    const nowMs = performance.now()
    this.ripples = this.ripples.filter((r) => nowMs - r.born < r.duration)
    for (const r of this.ripples) {
      const prog = (nowMs - r.born) / r.duration
      const cx = ox + (r.x + 0.5) * cell
      const cy = oy + (r.y + 0.5) * cell
      const rad = cell * (0.5 + prog * 3.4)
      ctx.save()
      ctx.strokeStyle = r.color
      ctx.globalAlpha = Math.max(0, 1 - prog)
      ctx.lineWidth = 2.6 * (1 - prog * 0.5)
      ctx.beginPath()
      ctx.arc(cx, cy, rad, 0, Math.PI * 2)
      ctx.stroke()

      if (r.type === 'lightning' && prog < 0.35) {
        ctx.strokeStyle = '#fef08a'
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.moveTo(cx + 12, cy - 120)
        ctx.lineTo(cx - 8, cy - 62)
        ctx.lineTo(cx + 6, cy - 30)
        ctx.lineTo(cx, cy)
        ctx.stroke()
      }

      if (r.label) {
        ctx.font = '700 11px Georgia, serif'
        ctx.fillStyle = '#fef9c3'
        ctx.textAlign = 'center'
        ctx.fillText(r.label, cx, cy - 16 - prog * 26)
      }
      ctx.restore()
    }

    // 11b. Floating Tribal Lexicon Glyphs & Cross-Ocean Loanword Exchanges
    this.floatingGlyphs = this.floatingGlyphs.filter((g) => nowMs - g.born < g.duration)
    for (const g of this.floatingGlyphs) {
      const prog = Math.min(1, (nowMs - g.born) / g.duration)
      const alpha = prog < 0.15 ? prog / 0.15 : prog > 0.75 ? (1 - prog) / 0.25 : 1
      let gx
      let gy
      if (g.type === 'loanword' && (g.fromX !== g.x || g.fromY !== g.y)) {
        const ax = ox + (g.fromX + 0.5) * cell
        const ay = oy + (g.fromY + 0.5) * cell
        const bx = ox + (g.x + 0.5) * cell
        const by = oy + (g.y + 0.5) * cell
        const mx = (ax + bx) * 0.5
        const my = (ay + by) * 0.5 - 42
        const u = 1 - prog
        gx = u * u * ax + 2 * u * prog * mx + prog * prog * bx
        gy = u * u * ay + 2 * u * prog * my + prog * prog * by
      } else {
        gx = ox + (g.x + 0.5) * cell + Math.sin(prog * Math.PI * 2) * 8
        gy = oy + (g.y + 0.5) * cell - cell * 0.65 - prog * 36
      }
      ctx.save()
      ctx.globalAlpha = Math.max(0, alpha)
      const tag =
        g.type === 'loanword'
          ? `${g.glyph} "${g.word}" ⇄`
          : `${g.glyph} "${g.word}" · ${g.concept}`
      ctx.font = '700 11px Georgia, serif'
      const bw = ctx.measureText(tag).width + 16
      ctx.fillStyle = 'rgba(8, 22, 34, 0.88)'
      ctx.strokeStyle = g.color || '#fef08a'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.roundRect(gx - bw * 0.5, gy - 10, bw, 20, 10)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#fef9c3'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(tag, gx, gy)
      ctx.restore()
    }

    // 12. Hover Reticle for God-Tools
    if (this.hoverTile) {
      const px = ox + this.hoverTile.x * cell
      const py = oy + this.hoverTile.y * cell
      const toolColors = {
        inspect: '#e2e8f0',
        sculpt: '#f5c249',
        rain: '#38bdf8',
        lightning: '#fb923c',
        monolith: '#c084fc',
      }
      ctx.strokeStyle = toolColors[this.activeTool] || '#f5c249'
      ctx.lineWidth = 2
      ctx.strokeRect(px + 1, py + 1, cell - 2, cell - 2)
    }

    // 13. Skyfire / Volcano Screen-Wide Lightning Flash Overlay
    if (this.lightningFlash > 0.01) {
      this.lightningFlash = Math.max(0, this.lightningFlash - 0.045)
      const fg = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72)
      fg.addColorStop(0, `rgba(254, 249, 195, ${this.lightningFlash * 0.52})`)
      fg.addColorStop(0.5, `rgba(251, 146, 60, ${this.lightningFlash * 0.24})`)
      fg.addColorStop(1, `rgba(251, 113, 133, ${this.lightningFlash * 0.14})`)
      ctx.fillStyle = fg
      ctx.fillRect(0, 0, w, h)
    }

    ctx.restore()
  }
}
