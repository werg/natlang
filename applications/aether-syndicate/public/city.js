// Animated High-DPI Clockwork Metropolis Canvas Renderer + Procedural Steampunk Web Audio.
// Zero external CDN dependencies.

export class SteampunkAudio {
  constructor() {
    this.ctx = null
    let savedMuted = false
    try {
      savedMuted = localStorage.getItem('aether_audio_muted') === '1'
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
      if (!AC) return null
      this.ctx = new AC()
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {})
    return this.ctx
  }

  toggleMute() {
    this.muted = !this.muted
    try {
      localStorage.setItem('aether_audio_muted', this.muted ? '1' : '0')
    } catch {
      // ignore storage errors
    }
    if (!this.muted) this.ensure()
    return this.muted
  }

  playTick() {
    const ctx = this.ensure()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(520, now)
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.045)
    gain.gain.setValueAtTime(0.035, now)
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.05)
    osc.connect(gain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.055)
  }

  playSteamShift() {
    const ctx = this.ensure()
    if (!ctx) return
    const now = ctx.currentTime
    // Soft pneumatic steam hiss + gentle brass bell
    const bufSize = Math.floor(ctx.sampleRate * 0.18)
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < bufSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize)
    const noise = ctx.createBufferSource()
    noise.buffer = buf
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 1800
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.025, now)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18)
    noise.connect(filter).connect(g).connect(ctx.destination)
    noise.start(now)

    const bell = ctx.createOscillator()
    const bg = ctx.createGain()
    bell.type = 'sine'
    bell.frequency.setValueAtTime(660, now)
    bell.frequency.exponentialRampToValueAtTime(440, now + 0.22)
    bg.gain.setValueAtTime(0.03, now)
    bg.gain.exponentialRampToValueAtTime(0.0008, now + 0.24)
    bell.connect(bg).connect(ctx.destination)
    bell.start(now)
    bell.stop(now + 0.25)
  }

  playForgeClang() {
    const ctx = this.ensure()
    if (!ctx) return
    const now = ctx.currentTime
    for (const [freq, dur, vol] of [
      [293.66, 0.35, 0.05],
      [440, 0.42, 0.045],
      [587.33, 0.5, 0.035],
    ]) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freq, now)
      gain.gain.setValueAtTime(vol, now)
      gain.gain.exponentialRampToValueAtTime(0.0008, now + dur)
      osc.connect(gain).connect(ctx.destination)
      osc.start(now)
      osc.stop(now + dur + 0.02)
    }
  }

  playGazetteHorn() {
    const ctx = this.ensure()
    if (!ctx) return
    const now = ctx.currentTime
    for (const [freq, delay] of [
      [261.63, 0],
      [329.63, 0.08],
      [392.0, 0.16],
    ]) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sawtooth'
      const filt = ctx.createBiquadFilter()
      filt.type = 'lowpass'
      filt.frequency.value = 950
      osc.frequency.setValueAtTime(freq, now + delay)
      gain.gain.setValueAtTime(0.03, now + delay)
      gain.gain.exponentialRampToValueAtTime(0.0008, now + delay + 0.34)
      osc.connect(filt).connect(gain).connect(ctx.destination)
      osc.start(now + delay)
      osc.stop(now + delay + 0.36)
    }
  }
}

export class MetropolisRenderer {
  constructor(canvas, { onSelectDistrict, onHoverDistrict }) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.onSelectDistrict = onSelectDistrict
    this.onHoverDistrict = onHoverDistrict
    this.state = null
    this.selectedDistrict = 'exchange'
    this.hoveredDistrict = null
    this.t = 0
    this.smokeParticles = []
    this.ambientShips = Array.from({ length: 4 }, (_, i) => ({
      phase: i * 1.55,
      speed: 0.07 + i * 0.018,
      yFrac: 0.14 + i * 0.19,
      dir: i % 2 === 0 ? 1 : -1,
    }))
    this.floats = []
    this.seenFloatIds = new Set()
    this.seenTakeoverIds = new Set()
    this.seenSqueezeIds = new Set()
    this.bursts = []
    this.shakeTime = 0
    this.shakeIntensity = 0

    this.resize = this.resize.bind(this)
    window.addEventListener('resize', this.resize)
    this.resize()

    canvas.addEventListener('mousemove', (e) => this.handlePointer(e, false))
    canvas.addEventListener('mouseleave', () => {
      this.hoveredDistrict = null
      this.onHoverDistrict?.(null, null)
    })
    canvas.addEventListener('click', (e) => this.handlePointer(e, true))

    this.frame = this.frame.bind(this)
    requestAnimationFrame(this.frame)
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect()
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.w = Math.max(320, rect.width)
    this.h = Math.max(280, rect.height)
    this.canvas.width = Math.round(this.w * dpr)
    this.canvas.height = Math.round(this.h * dpr)
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  setState(state, selectedDistrict) {
    this.state = state
    if (selectedDistrict) this.selectedDistrict = selectedDistrict
    for (const fe of state.floatingEvents || []) {
      if (!this.seenFloatIds.has(fe.id)) {
        this.seenFloatIds.add(fe.id)
        this.floats.push({
          ...fe,
          bornAt: performance.now(),
          life: 3200,
          offsetX: (Math.random() - 0.5) * 44,
        })
      }
    }
    if (this.seenFloatIds.size > 160) {
      const keep = new Set((state.floatingEvents || []).map((f) => f.id))
      this.seenFloatIds = keep
    }
    // Trigger canvas shake + gold coin/spark bursts on newly arrived Hostile Takeovers & Short Squeezes!
    for (const to of state.hostileTakeovers || []) {
      const key = to.id || `${to.day}:${to.districtId}:${to.workshopName}`
      if (!this.seenTakeoverIds.has(key)) {
        const hadPrior = this.seenTakeoverIds.size > 0
        this.seenTakeoverIds.add(key)
        if (hadPrior || (state.tick || 0) > 0) {
          this.triggerMarketBurst(to.districtId || 'exchange', 'takeover')
        }
      }
    }
    for (const sq of state.shortSqueezes || []) {
      const key = sq.id || `${sq.day}:${sq.districtId}:${sq.resource}`
      if (!this.seenSqueezeIds.has(key)) {
        const hadPrior = this.seenSqueezeIds.size > 0
        this.seenSqueezeIds.add(key)
        if (hadPrior || (state.tick || 0) > 0) {
          this.triggerMarketBurst(sq.districtId || 'exchange', 'squeeze')
        }
      }
    }
  }

  triggerMarketBurst(districtId = 'exchange', kind = 'takeover') {
    const d = (this.state?.districts || []).find((x) => x.id === districtId)
    const pos = d ? this.districtScreenPos(d) : { x: this.w * 0.5, y: this.h * 0.45 }
    this.shakeTime = 0.42
    this.shakeIntensity = kind === 'takeover' ? 6.5 : 5.5
    for (let i = 0; i < 28; i++) {
      const ang = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.25
      const spd = 65 + Math.random() * 145
      this.bursts.push({
        x: pos.x,
        y: pos.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        life: 0.65 + Math.random() * 0.45,
        maxLife: 1.1,
        size: 3 + Math.random() * 3.5,
        coin: i % 3 === 0,
        color:
          kind === 'squeeze'
            ? i % 3 === 0
              ? '#ffd166'
              : '#ff4d6d'
            : i % 3 === 0
              ? '#fff3b0'
              : '#f2b84b',
      })
    }
  }

  districtScreenPos(d) {
    const padX = 72
    const padTop = 58
    const padBottom = 64
    return {
      x: padX + d.x * (this.w - padX * 2),
      y: padTop + d.y * (this.h - padTop - padBottom),
    }
  }

  handlePointer(e, click) {
    if (!this.state) return
    const rect = this.canvas.getBoundingClientRect()
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top
    let hit = null
    for (const d of this.state.districts) {
      const p = this.districtScreenPos(d)
      const dist = Math.hypot(mx - p.x, my - p.y)
      if (dist <= 48) {
        hit = d
        break
      }
    }
    this.hoveredDistrict = hit ? hit.id : null
    if (click && hit) {
      this.selectedDistrict = hit.id
      this.onSelectDistrict?.(hit.id)
    } else {
      this.onHoverDistrict?.(hit, { x: mx, y: my })
    }
  }

  drawGear(x, y, radius, teeth, angle, strokeStyle, fillStyle) {
    const ctx = this.ctx
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.beginPath()
    const inner = radius * 0.82
    for (let i = 0; i < teeth; i++) {
      const a0 = (i / teeth) * Math.PI * 2
      const a1 = ((i + 0.35) / teeth) * Math.PI * 2
      const a2 = ((i + 0.5) / teeth) * Math.PI * 2
      const a3 = ((i + 0.85) / teeth) * Math.PI * 2
      if (i === 0) ctx.moveTo(Math.cos(a0) * inner, Math.sin(a0) * inner)
      ctx.lineTo(Math.cos(a1) * radius, Math.sin(a1) * radius)
      ctx.lineTo(Math.cos(a2) * radius, Math.sin(a2) * radius)
      ctx.lineTo(Math.cos(a3) * inner, Math.sin(a3) * inner)
    }
    ctx.closePath()
    if (fillStyle) {
      ctx.fillStyle = fillStyle
      ctx.fill()
    }
    ctx.strokeStyle = strokeStyle
    ctx.lineWidth = 1.5
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(0, 0, radius * 0.36, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  drawSkyBackdrop(now) {
    const ctx = this.ctx
    const grad = ctx.createLinearGradient(0, 0, 0, this.h)
    grad.addColorStop(0, '#07141b')
    grad.addColorStop(0.48, '#0c2228')
    grad.addColorStop(0.85, '#11292a')
    grad.addColorStop(1, '#091519')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, this.w, this.h)

    // Subtle glowing radial aether horizon behind Gilded Spire / Exchange
    const glow = ctx.createRadialGradient(this.w * 0.52, this.h * 0.38, 20, this.w * 0.52, this.h * 0.42, this.w * 0.52)
    glow.addColorStop(0, 'rgba(56, 232, 198, 0.09)')
    glow.addColorStop(0.55, 'rgba(217, 164, 75, 0.06)')
    glow.addColorStop(1, 'rgba(7, 17, 21, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, this.w, this.h)

    // Monumental background rotating brass clockwork gears
    this.drawGear(this.w * 0.14, this.h * 0.2, 84, 16, now * 0.00018, 'rgba(217, 164, 75, 0.12)', 'rgba(217, 164, 75, 0.025)')
    this.drawGear(this.w * 0.87, this.h * 0.24, 96, 18, -now * 0.00014, 'rgba(56, 232, 198, 0.11)', 'rgba(56, 232, 198, 0.02)')
    this.drawGear(this.w * 0.52, this.h * 0.84, 118, 20, now * 0.0001, 'rgba(217, 164, 75, 0.10)', 'rgba(217, 164, 75, 0.02)')

    // Subtle brass blueprint grid arcs
    ctx.save()
    ctx.strokeStyle = 'rgba(217, 164, 75, 0.055)'
    ctx.lineWidth = 1
    ctx.setLineDash([4, 8])
    ctx.beginPath()
    ctx.arc(this.w * 0.5, this.h * 0.48, Math.min(this.w, this.h) * 0.36, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()

    // Drifting distant dirigibles in atmospheric sky
    for (const s of this.ambientShips) {
      const frac = ((now * 0.00003 * s.speed * 10 + s.phase) % 1.2) - 0.1
      const x = s.dir > 0 ? frac * this.w : (1 - frac) * this.w
      const y = s.yFrac * this.h + Math.sin(now * 0.001 + s.phase) * 5
      ctx.save()
      ctx.translate(x, y)
      ctx.fillStyle = 'rgba(242, 198, 120, 0.14)'
      ctx.beginPath()
      ctx.ellipse(0, 0, 14, 5.5, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillRect(-5, 6, 10, 2.5)
      ctx.restore()
    }
  }

  drawSkyRails(now, byId) {
    const ctx = this.ctx
    const edges = this.state.skyRails || []
    const railMap = new Map((this.state.railCorridors || []).map((c) => [c.id, c]))
    const pairId = (x, y) => (x < y ? `${x}|${y}` : `${y}|${x}`)

    for (let idx = 0; idx < edges.length; idx++) {
      const [aId, bId] = edges[idx]
      const a = byId.get(aId)
      const b = byId.get(bId)
      if (!a || !b) continue
      const p1 = this.districtScreenPos(a)
      const p2 = this.districtScreenPos(b)
      const mx = (p1.x + p2.x) * 0.5
      const my = (p1.y + p2.y) * 0.5 - 16
      const corr = railMap.get(pairId(aId, bId))
      const isCongested = corr?.status === 'congested'
      const isInsured = Boolean(corr?.insuredBy?.length)

      ctx.save()
      if (isCongested) {
        // Pulsing red-amber congested sky-rail corridor (3x freight delay)
        const pulse = 0.58 + Math.sin(now * 0.009 + idx) * 0.28
        ctx.strokeStyle = `rgba(255, 86, 48, ${pulse.toFixed(2)})`
        ctx.lineWidth = 6.2
        ctx.shadowColor = '#ff5630'
        ctx.shadowBlur = 12
        ctx.beginPath()
        ctx.moveTo(p1.x, p1.y)
        ctx.quadraticCurveTo(mx, my, p2.x, p2.y)
        ctx.stroke()

        // Amber-crimson hazard dashes
        ctx.shadowBlur = 0
        ctx.strokeStyle = '#ffbe4f'
        ctx.lineWidth = 2
        ctx.setLineDash([7, 6])
        ctx.lineDashOffset = -(now * 0.012)
        ctx.beginPath()
        ctx.moveTo(p1.x, p1.y)
        ctx.quadraticCurveTo(mx, my, p2.x, p2.y)
        ctx.stroke()
        ctx.setLineDash([])

        // Midpoint disruption badge
        const badgeText = `⚠ 3× ${String(corr.cause || 'jam').toUpperCase()}`
        ctx.font = '700 9px ui-monospace, monospace'
        const tw = ctx.measureText(badgeText).width + 10
        ctx.fillStyle = 'rgba(32, 10, 8, 0.92)'
        ctx.strokeStyle = '#ff7b47'
        ctx.lineWidth = 1.2
        ctx.beginPath()
        if (ctx.roundRect) ctx.roundRect(mx - tw / 2, my - 13, tw, 14, 4)
        else ctx.rect(mx - tw / 2, my - 13, tw, 14)
        ctx.fill()
        ctx.stroke()
        ctx.textAlign = 'center'
        ctx.fillStyle = '#ffbe78'
        ctx.fillText(badgeText, mx, my - 3)
      } else {
        // Brass girder shadow
        ctx.strokeStyle = isInsured ? 'rgba(91, 224, 155, 0.48)' : 'rgba(217, 164, 75, 0.34)'
        ctx.lineWidth = isInsured ? 4.5 : 4
        ctx.beginPath()
        ctx.moveTo(p1.x, p1.y)
        ctx.quadraticCurveTo(mx, my, p2.x, p2.y)
        ctx.stroke()

        // Inner glowing neon-amber / aether conduit
        ctx.strokeStyle = isInsured ? 'rgba(91, 224, 155, 0.72)' : 'rgba(56, 232, 198, 0.5)'
        ctx.lineWidth = 1.4
        ctx.setLineDash([6, 8])
        ctx.lineDashOffset = -(now * 0.025)
        ctx.beginPath()
        ctx.moveTo(p1.x, p1.y)
        ctx.quadraticCurveTo(mx, my, p2.x, p2.y)
        ctx.stroke()
      }
      ctx.restore()

      // Animated gliding sky-rail freight tram spark (slowed 3x on congested corridors!)
      const speedMul = isCongested ? 0.00008 : 0.00024
      const u = ((now * speedMul + idx * 0.23) % 1)
      const inv = 1 - u
      const tx = inv * inv * p1.x + 2 * inv * u * mx + u * u * p2.x
      const ty = inv * inv * p1.y + 2 * inv * u * my + u * u * p2.y
      ctx.save()
      ctx.fillStyle = isCongested ? '#ff6b4a' : '#f5cc78'
      ctx.shadowColor = isCongested ? '#ff4d4d' : '#f2b84b'
      ctx.shadowBlur = 10
      ctx.beginPath()
      ctx.arc(tx, ty, isCongested ? 3.8 : 3.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    // Highlight recent Short Squeeze shockwave ring around Clockwork Exchange
    const latestSqz = this.state.shortSqueezes?.[0]
    if (latestSqz && this.state.day - latestSqz.day <= 1) {
      const exch = byId.get('exchange')
      if (exch) {
        const ep = this.districtScreenPos(exch)
        const r = 44 + ((now * 0.04) % 34)
        const alpha = Math.max(0, 0.65 - ((r - 44) / 34) * 0.65)
        ctx.save()
        ctx.strokeStyle = `rgba(255, 77, 109, ${alpha.toFixed(2)})`
        ctx.lineWidth = 2.4
        ctx.beginPath()
        ctx.arc(ep.x, ep.y, r, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }
    }

    // Glowing Gold District Takeover Pulse for recent Hostile Takeovers
    for (const to of (this.state.hostileTakeovers || []).slice(0, 3)) {
      if (this.state.day - (to.day || 1) > 2) continue
      const targetDist = byId.get(to.districtId)
      if (!targetDist) continue
      const tp = this.districtScreenPos(targetDist)
      for (let ring = 0; ring < 2; ring++) {
        const phase = ((now * 0.036 + ring * 22) % 44)
        const r = 42 + phase
        const alpha = Math.max(0, 0.82 - (phase / 44) * 0.82)
        ctx.save()
        ctx.strokeStyle = `rgba(255, 217, 102, ${alpha.toFixed(2)})`
        ctx.shadowColor = '#ffd966'
        ctx.shadowBlur = 12
        ctx.lineWidth = 2.8 - ring * 0.8
        ctx.beginPath()
        ctx.arc(tp.x, tp.y, r, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }
      // Floating golden crown seal above seized district
      ctx.save()
      const bob = Math.sin(now * 0.005) * 3
      ctx.font = '700 10px ui-monospace, monospace'
      const tag = `👑 ${String(to.acquirerShort || to.acquirerId).toUpperCase()} SEIZED`
      const tw = ctx.measureText(tag).width + 12
      ctx.fillStyle = 'rgba(34, 24, 6, 0.92)'
      ctx.strokeStyle = '#ffd966'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      if (ctx.roundRect) ctx.roundRect(tp.x - tw / 2, tp.y - 54 + bob, tw, 15, 5)
      else ctx.rect(tp.x - tw / 2, tp.y - 54 + bob, tw, 15)
      ctx.fill()
      ctx.stroke()
      ctx.textAlign = 'center'
      ctx.fillStyle = '#ffe999'
      ctx.fillText(tag, tp.x, tp.y - 43 + bob)
      ctx.restore()
    }

    // High Council Monopoly Freeze protective cyan aura around Gilded Spire
    if ((this.state.council?.monopolyFreezeDays || 0) > 0) {
      const spire = byId.get('spire')
      if (spire) {
        const sp = this.districtScreenPos(spire)
        ctx.save()
        ctx.strokeStyle = `rgba(97, 200, 255, ${(0.35 + Math.sin(now * 0.004) * 0.2).toFixed(2)})`
        ctx.lineWidth = 2
        ctx.setLineDash([5, 5])
        ctx.beginPath()
        ctx.arc(sp.x, sp.y, 48, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }
    }

    // Highlight top live arbitrage corridor with pulsing emerald/gold arc
    const topArb = this.state.arbitrageRoutes?.[0]
    if (topArb && topArb.profitPerCrown > 0.08) {
      const fromD = byId.get(topArb.fromDistrict)
      const toD = byId.get(topArb.toDistrict)
      if (fromD && toD) {
        const p1 = this.districtScreenPos(fromD)
        const p2 = this.districtScreenPos(toD)
        const mx = (p1.x + p2.x) * 0.5
        const my = (p1.y + p2.y) * 0.5 - 42
        ctx.save()
        ctx.strokeStyle = `rgba(56, 232, 198, ${0.42 + Math.sin(now * 0.004) * 0.18})`
        ctx.lineWidth = 2.2
        ctx.setLineDash([4, 5])
        ctx.lineDashOffset = -(now * 0.04)
        ctx.beginPath()
        ctx.moveTo(p1.x, p1.y - 6)
        ctx.quadraticCurveTo(mx, my, p2.x, p2.y - 6)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.font = '700 9.5px ui-monospace, monospace'
        ctx.textAlign = 'center'
        ctx.fillStyle = '#38e8c6'
        ctx.fillText(
          `ARB ${topArb.resource.slice(0, 3).toUpperCase()} +${Math.round(topArb.profitPerCrown * 100)}%`,
          mx,
          my + 6,
        )
        ctx.restore()
      }
    }
  }

  drawDistrictSilhouette(d, x, y, now) {
    const ctx = this.ctx
    ctx.save()
    ctx.translate(x, y)

    // Prosperity or Strike Halo
    const haloColor = d.strike
      ? `rgba(255, 107, 107, ${0.24 + Math.sin(now * 0.007) * 0.1})`
      : d.prosperity >= 65
        ? 'rgba(56, 232, 198, 0.19)'
        : 'rgba(217, 164, 75, 0.15)'
    const haloR = this.selectedDistrict === d.id ? 56 : 46
    const halo = ctx.createRadialGradient(0, 0, 12, 0, 0, haloR)
    halo.addColorStop(0, haloColor)
    halo.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(0, 0, haloR, 0, Math.PI * 2)
    ctx.fill()

    // Floating isometric brass platform
    ctx.fillStyle = '#12282f'
    ctx.strokeStyle = this.selectedDistrict === d.id ? '#38e8c6' : this.hoveredDistrict === d.id ? '#f5cc78' : '#b88533'
    ctx.lineWidth = this.selectedDistrict === d.id ? 2.6 : 1.7
    ctx.beginPath()
    ctx.ellipse(0, 10, 38, 17, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()

    // Under-platform aether thruster glow
    ctx.fillStyle = d.id === 'underworks' ? 'rgba(56, 232, 198, 0.35)' : 'rgba(242, 184, 75, 0.22)'
    ctx.beginPath()
    ctx.ellipse(0, 21, 18, 5, 0, 0, Math.PI * 2)
    ctx.fill()

    // Architectural landmark unique to each of the 6 districts
    if (d.id === 'foundry') {
      // Twin smokestacks + furnace core
      ctx.fillStyle = '#332b29'
      ctx.fillRect(-18, -22, 8, 28)
      ctx.fillRect(6, -26, 9, 32)
      ctx.fillStyle = '#d9a44b'
      ctx.fillRect(-12, -8, 22, 16)
      ctx.fillStyle = '#ff7b47'
      ctx.shadowColor = '#ff7b47'
      ctx.shadowBlur = 10
      ctx.fillRect(-6, -2, 10, 8)
      ctx.shadowBlur = 0
    } else if (d.id === 'exchange') {
      // Vaulted brass & crystal bourse dome with clock dial
      ctx.fillStyle = '#1c3e45'
      ctx.beginPath()
      ctx.arc(0, -4, 18, Math.PI, 0)
      ctx.fill()
      ctx.strokeStyle = '#f5cc78'
      ctx.lineWidth = 1.6
      ctx.stroke()
      ctx.fillStyle = '#d9a44b'
      ctx.fillRect(-20, -4, 40, 12)
      ctx.fillStyle = '#38e8c6'
      ctx.beginPath()
      ctx.arc(0, -10, 5.5, 0, Math.PI * 2)
      ctx.fill()
    } else if (d.id === 'dockyards') {
      // Zeppelin mooring gantry & cranes
      ctx.strokeStyle = '#e5a94c'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.moveTo(-16, 8)
      ctx.lineTo(-10, -24)
      ctx.lineTo(14, -18)
      ctx.moveTo(10, 8)
      ctx.lineTo(10, -20)
      ctx.stroke()
      ctx.fillStyle = '#38e8c6'
      ctx.beginPath()
      ctx.arc(-10, -25, 3.2, 0, Math.PI * 2)
      ctx.fill()
    } else if (d.id === 'spire') {
      // Towering golden Council needle & rotunda
      ctx.fillStyle = '#d9a44b'
      ctx.beginPath()
      ctx.moveTo(0, -34)
      ctx.lineTo(-10, 6)
      ctx.lineTo(10, 6)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#ffe59c'
      ctx.shadowColor = '#ffe59c'
      ctx.shadowBlur = 12
      ctx.beginPath()
      ctx.arc(0, -34, 4, 0, Math.PI * 2)
      ctx.fill()
      ctx.shadowBlur = 0
    } else if (d.id === 'underworks') {
      // Subterranean glowing aether conduit pipes
      ctx.fillStyle = '#14383b'
      ctx.fillRect(-20, -10, 40, 18)
      ctx.fillStyle = '#38e8c6'
      ctx.shadowColor = '#38e8c6'
      ctx.shadowBlur = 12
      ctx.fillRect(-14, -6, 7, 12)
      ctx.fillRect(-3, -12, 6, 18)
      ctx.fillRect(8, -6, 7, 12)
      ctx.shadowBlur = 0
    } else if (d.id === 'alchemist') {
      // Arcane emerald/violet distillation flasks
      ctx.fillStyle = '#241e38'
      ctx.fillRect(-18, -6, 36, 14)
      ctx.fillStyle = '#a86ef7'
      ctx.shadowColor = '#a86ef7'
      ctx.shadowBlur = 10
      ctx.beginPath()
      ctx.arc(-8, -11, 7, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#38e8c6'
      ctx.shadowColor = '#38e8c6'
      ctx.beginPath()
      ctx.arc(8, -14, 8.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.shadowBlur = 0
    }

    // Orbiting Watchman patrol lanterns
    for (let w = 0; w < Math.min(4, d.watchmen || 0); w++) {
      const ang = now * 0.0011 + (w * Math.PI * 2) / Math.max(1, d.watchmen)
      const wx = Math.cos(ang) * 32
      const wy = Math.sin(ang) * 14 + 9
      ctx.fillStyle = '#61c8ff'
      ctx.beginPath()
      ctx.arc(wx, wy, 2.2, 0, Math.PI * 2)
      ctx.fill()
    }

    // Glowing Workshop lights colored by owning Guild
    const guildColors = { meridian: '#f2b84b', ironwrights: '#e06449', velvet: '#a97cff', soot: '#2fd8b4' }
    const wsList = d.workshops || []
    wsList.forEach((ws, i) => {
      const wx = -((wsList.length - 1) * 9) / 2 + i * 9
      ctx.fillStyle = ws.active ? (guildColors[ws.guildId] || '#fff') : '#555'
      ctx.beginPath()
      ctx.arc(wx, 13, 3.4, 0, Math.PI * 2)
      ctx.fill()
    })

    // District name nameplate + key price pill
    ctx.font = '700 12px Georgia, serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = this.selectedDistrict === d.id ? '#38e8c6' : '#f5e4bc'
    ctx.fillText(d.name, 0, 39)

    const spec = d.specialty || 'aether'
    const specPrice = d.market?.[spec]?.buy ?? 0
    ctx.font = '600 10.5px ui-monospace, monospace'
    ctx.fillStyle = d.strike ? '#ff8585' : '#9cc8c3'
    ctx.fillText(d.strike ? '⚠ STRIKE' : `${spec.toUpperCase()} ${specPrice}cr`, 0, 52)

    // Resting Limit Order & Exchange Futures pip badges
    const openHere = (this.state?.limitOrders || []).filter((o) => o.districtId === d.id)
    if (openHere.length > 0) {
      ctx.fillStyle = 'rgba(8, 22, 26, 0.9)'
      ctx.strokeStyle = '#38e8c6'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.roundRect?.(22, -26, 30, 14, 4)
      if (!ctx.roundRect) ctx.rect(22, -26, 30, 14)
      ctx.fill()
      ctx.stroke()
      ctx.font = '700 8.5px ui-monospace, monospace'
      ctx.fillStyle = '#38e8c6'
      ctx.fillText(`L:${openHere.length}`, 37, -16)
    }

    if (d.id === 'exchange') {
      const openFuts = this.state?.futures || []
      if (openFuts.length > 0) {
        const hasRisk = openFuts.some((f) => !f.coveredByInventory && f.shortSqueezeRisk >= 0.45)
        ctx.fillStyle = hasRisk ? 'rgba(54, 12, 20, 0.92)' : 'rgba(20, 26, 12, 0.92)'
        ctx.strokeStyle = hasRisk ? '#ff4d6d' : '#f5cc78'
        ctx.lineWidth = 1.2
        ctx.beginPath()
        if (ctx.roundRect) ctx.roundRect(-52, -26, 34, 14, 4)
        else ctx.rect(-52, -26, 34, 14)
        ctx.fill()
        ctx.stroke()
        ctx.font = '700 8.5px ui-monospace, monospace'
        ctx.fillStyle = hasRisk ? '#ff8fa3' : '#f5cc78'
        ctx.fillText(`F:${openFuts.length}`, -35, -16)
      }
      const bank = this.state?.centralBank
      if (bank && bank.regime && bank.regime !== 'neutral') {
        const isCrunch = bank.regime === 'tight_crunch'
        ctx.fillStyle = isCrunch ? 'rgba(54, 12, 16, 0.92)' : 'rgba(8, 36, 32, 0.92)'
        ctx.strokeStyle = isCrunch ? '#ff6b6b' : '#38e8c6'
        ctx.lineWidth = 1.2
        ctx.beginPath()
        if (ctx.roundRect) ctx.roundRect(-24, -44, 48, 14, 4)
        else ctx.rect(-24, -44, 48, 14)
        ctx.fill()
        ctx.stroke()
        ctx.font = '700 8.5px ui-monospace, monospace'
        ctx.fillStyle = isCrunch ? '#ff9c9c' : '#38e8c6'
        ctx.fillText(`🏦${Math.round(bank.marginRate * 100)}%`, 0, -34)
      }
    }

    ctx.restore()

    // Emit rising smoke plumes for Foundry & workshops
    if ((d.id === 'foundry' || (d.workshops && d.workshops.length > 0)) && Math.random() < 0.08) {
      this.smokeParticles.push({
        x: x + (Math.random() - 0.5) * 18,
        y: y - 22,
        vy: -0.22 - Math.random() * 0.25,
        vx: 0.14 + Math.random() * 0.18,
        r: 3 + Math.random() * 3,
        alpha: 0.34,
        color: d.id === 'alchemist' ? '168, 110, 247' : d.id === 'underworks' ? '56, 232, 198' : '215, 210, 195',
      })
    }
  }

  drawCourierAirships(now, byId) {
    const ctx = this.ctx
    const guildColors = { meridian: '#f2b84b', ironwrights: '#e06449', velvet: '#a97cff', soot: '#2fd8b4' }
    for (const ship of this.state.airships || []) {
      const a = byId.get(ship.from)
      const b = byId.get(ship.to)
      if (!a || !b) continue
      const p1 = this.districtScreenPos(a)
      const p2 = this.districtScreenPos(b)
      const total = Math.max(1, ship.totalShifts || 2)
      const frac = Math.max(0.18, Math.min(0.88, 1 - (ship.shiftsLeft - 0.5) / total))
      const x = p1.x + (p2.x - p1.x) * frac
      const y = p1.y + (p2.y - p1.y) * frac - 24 + Math.sin(now * 0.004) * 3

      ctx.save()
      ctx.translate(x, y)
      const col = guildColors[ship.guildId] || '#f2b84b'
      ctx.fillStyle = col
      ctx.shadowColor = col
      ctx.shadowBlur = 10
      ctx.beginPath()
      ctx.ellipse(0, 0, 13, 6, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.fillStyle = '#0a161a'
      ctx.fillRect(-5, 6, 10, 4)
      ctx.font = '700 9.5px ui-monospace, monospace'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#fff'
      ctx.fillText(`${ship.qty} ${ship.resource.slice(0, 3).toUpperCase()}`, 0, -10)
      ctx.restore()
    }
  }

  drawSmokeAndFloats(now, byId) {
    const ctx = this.ctx
    // Smoke plumes
    const nextSmoke = []
    for (const p of this.smokeParticles) {
      p.x += p.vx
      p.y += p.vy
      p.r += 0.06
      p.alpha -= 0.0032
      if (p.alpha > 0.01) {
        ctx.fillStyle = `rgba(${p.color}, ${p.alpha.toFixed(3)})`
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
        ctx.fill()
        nextSmoke.push(p)
      }
    }
    this.smokeParticles = nextSmoke.slice(-90)

    // Floating price/profit tickers
    const nextFloats = []
    for (const f of this.floats) {
      const age = now - f.bornAt
      if (age >= f.life) continue
      const d = byId.get(f.districtId)
      if (!d) continue
      const pos = this.districtScreenPos(d)
      const frac = age / f.life
      const fx = pos.x + f.offsetX
      const fy = pos.y - 38 - frac * 34
      ctx.save()
      ctx.globalAlpha = Math.max(0, 1 - frac * 1.15)
      ctx.font = '700 11px ui-monospace, monospace'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#071115'
      ctx.fillText(f.text, fx + 1, fy + 1)
      ctx.fillStyle = f.color || '#f5cc78'
      ctx.fillText(f.text, fx, fy)
      ctx.restore()
      nextFloats.push(f)
    }
    this.floats = nextFloats

    // Gold coin & spark burst particles on Hostile Takeovers & Short Squeezes
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i]
      b.life -= 0.016
      if (b.life <= 0) {
        this.bursts.splice(i, 1)
        continue
      }
      b.x += b.vx * 0.016
      b.y += b.vy * 0.016
      b.vy += 180 * 0.016
      b.vx *= 0.96
      const alpha = Math.max(0, b.life / b.maxLife)
      ctx.save()
      ctx.globalAlpha = alpha
      if (b.coin) {
        ctx.fillStyle = b.color
        ctx.strokeStyle = '#7c4a03'
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.ellipse(b.x, b.y, b.size * 1.15, b.size * 0.72, b.life * 7, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      } else {
        ctx.fillStyle = b.color
        ctx.beginPath()
        ctx.arc(b.x, b.y, b.size * 0.7, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
  }

  frame(now) {
    this.t = now
    const ctx = this.ctx
    ctx.save()
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - 0.016)
      const damp = this.shakeTime / 0.42
      const mag = this.shakeIntensity * damp * damp
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2)
    }
    this.drawSkyBackdrop(now)
    if (this.state && this.state.districts) {
      const byId = new Map(this.state.districts.map((d) => [d.id, d]))
      this.drawSkyRails(now, byId)
      for (const d of this.state.districts) {
        const pos = this.districtScreenPos(d)
        this.drawDistrictSilhouette(d, pos.x, pos.y, now)
      }
      this.drawCourierAirships(now, byId)
      this.drawSmokeAndFloats(now, byId)
    }
    ctx.restore()
    requestAnimationFrame(this.frame)
  }
}
