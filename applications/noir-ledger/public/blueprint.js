// Art-Deco Illuminated Grand Obsidian Hotel Blueprint Canvas Renderer (Zero CDN dependencies).
// Features diagonal storm rain streaks, architectural walls & doorways, warm spotlight cones,
// dashed brass secret-passage overlays once discovered, dramatic Storm Power Blackout lighting
// (dark hotel pierced only by Detective's golden & Ada's cyan flashlight cones + lightning flashes),
// animated character tokens with footsteps, pulsing brass clue glows, and interactive hit-testing.

export class BlueprintRenderer {
  constructor(canvas, { onSelectRoom, onSelectSuspect }) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.onSelectRoom = onSelectRoom
    this.onSelectSuspect = onSelectSuspect
    this.state = null
    this.replayFrame = null
    this.hoverRoom = null
    this.hoverSuspect = null
    this.mouse = { x: 450, y: 318, active: false }
    this.positions = new Map()
    this.trails = new Map()
    this.rain = Array.from({ length: 125 }, (_, i) => ({
      x: (i * 97) % 900,
      y: (i * 61) % 636,
      len: 10 + (i % 15),
      speed: 3.6 + (i % 5) * 0.68,
      depth: 0.55 + (i % 4) * 0.15,
    }))
    this.rainSplashes = []
    this.fxBursts = []
    this.shake = { time: 0, duration: 0.42, intensity: 0 }
    this.crimsonPulse = 0
    this.brassFlash = { alpha: 0, x: 450, y: 318 }
    this.glassDrops = Array.from({ length: 26 }, (_, i) => ({
      roomIdx: i % 2, // 0: Conservatory, 1: Penthouse Suite
      rx: ((i * 37 + 13) % 86) / 100 + 0.07,
      ry: ((i * 53 + 19) % 72) / 100 + 0.16,
      phase: (i * 0.71) % (Math.PI * 2),
      r: 1.4 + (i % 3) * 0.7,
    }))
    this.time = 0
    this.lastFrameTs = 0
    this.hitTargets = { rooms: [], suspects: [] }

    // Offscreen lighting mask for dramatic Blackout Mode flashlight beams
    this.lightCanvas = document.createElement('canvas')
    this.lightCanvas.width = canvas.width
    this.lightCanvas.height = canvas.height
    this.lightCtx = this.lightCanvas.getContext('2d')

    this.bindEvents()
    this.loop = this.loop.bind(this)
    this.raf = requestAnimationFrame(this.loop)
  }

  bindEvents() {
    const toLocal = (ev) => {
      const rect = this.canvas.getBoundingClientRect()
      const sx = this.canvas.width / rect.width
      const sy = this.canvas.height / rect.height
      return { x: (ev.clientX - rect.left) * sx, y: (ev.clientY - rect.top) * sy }
    }

    this.canvas.addEventListener('mousemove', (ev) => {
      const pt = toLocal(ev)
      this.mouse = { x: pt.x, y: pt.y, active: true }
      this.hoverSuspect = this.hitTestSuspect(pt.x, pt.y)
      this.hoverRoom = this.hoverSuspect ? null : this.hitTestRoom(pt.x, pt.y)
      this.canvas.style.cursor = this.hoverSuspect || this.hoverRoom ? 'pointer' : 'default'
    })

    this.canvas.addEventListener('mouseleave', () => {
      this.mouse.active = false
    })

    this.canvas.addEventListener('click', (ev) => {
      const pt = toLocal(ev)
      const suspect = this.hitTestSuspect(pt.x, pt.y)
      if (suspect) {
        this.onSelectSuspect?.(suspect)
        return
      }
      const room = this.hitTestRoom(pt.x, pt.y)
      if (room) {
        this.onSelectRoom?.(room)
      }
    })
  }

  hitTestSuspect(x, y) {
    for (const s of this.hitTargets.suspects) {
      const dx = x - s.x
      const dy = y - s.y
      if (dx * dx + dy * dy <= 21 * 21) return s.id
    }
    return null
  }

  hitTestRoom(x, y) {
    for (const r of this.hitTargets.rooms) {
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.id
    }
    return null
  }

  setState(state) {
    this.state = state
    if (!state?.rooms) return
    if (!this.replayFrame) {
      this.syncPositionsFromData({
        rooms: state.rooms,
        detectiveRoom: state.detective.room,
        adaRoom: state.ada.room,
        suspects: state.suspects,
      })
    }
  }

  setReplayFrame(frame) {
    this.replayFrame = frame || null
    if (!this.state?.rooms) return
    if (this.replayFrame) {
      this.syncPositionsFromData({
        rooms: this.state.rooms,
        detectiveRoom: this.replayFrame.detectiveRoom,
        adaRoom: this.replayFrame.adaRoom,
        suspects: this.replayFrame.suspects || [],
      })
    } else {
      this.syncPositionsFromData({
        rooms: this.state.rooms,
        detectiveRoom: this.state.detective.room,
        adaRoom: this.state.ada.room,
        suspects: this.state.suspects || [],
      })
    }
  }

  syncPositionsFromData({ rooms, detectiveRoom, adaRoom, suspects }) {
    const roomById = new Map(rooms.map((r) => [r.id, r]))

    const assignTarget = (key, roomId, slotIdx, totalInRoom) => {
      const r = roomById.get(roomId)
      if (!r) return
      const cols = Math.max(1, Math.min(3, totalInRoom))
      const col = slotIdx % cols
      const row = Math.floor(slotIdx / cols)
      const tx = r.x + 50 + col * ((r.w - 100) / Math.max(1, cols - 1 || 1)) * (cols === 1 ? 0.5 : 1)
      const ty = r.y + 62 + row * 38
      const cur = this.positions.get(key)
      if (!cur) {
        this.positions.set(key, { x: tx, y: ty, tx, ty, vx: 0, vy: 0, stepDist: 0, stepSide: 1, heading: 0 })
      } else {
        if (Math.hypot(tx - cur.tx, ty - cur.ty) > 30) {
          const trail = this.trails.get(key) || []
          const heading = Math.atan2(ty - cur.y, tx - cur.x)
          trail.push({ x: cur.x, y: cur.y, born: this.time, angle: heading, side: cur.stepSide || 1 })
          if (trail.length > 12) trail.shift()
          this.trails.set(key, trail)
        }
        cur.tx = tx
        cur.ty = ty
      }
    }

    const buckets = new Map()
    const pushOcc = (roomId, key) => {
      if (!roomId) return
      if (!buckets.has(roomId)) buckets.set(roomId, [])
      buckets.get(roomId).push(key)
    }
    pushOcc(detectiveRoom, 'detective')
    pushOcc(adaRoom, 'ada')
    for (const s of suspects) pushOcc(s.room, s.id)

    for (const [roomId, keys] of buckets) {
      keys.forEach((key, idx) => assignTarget(key, roomId, idx, keys.length))
    }
  }

  loop(ts = 0) {
    const dt = this.lastFrameTs ? Math.min(0.05, Math.max(0.008, (ts - this.lastFrameTs) / 1000)) : 0.016
    this.lastFrameTs = ts
    this.time += dt
    this.updateAnimations(dt)
    this.render()
    this.raf = requestAnimationFrame(this.loop)
  }

  /** Trigger a warm brass flash & gilded spark particles on clue discovery! */
  triggerClueFlash(roomId = null) {
    const r = (this.state?.rooms || []).find((rm) => rm.id === roomId)
    const cx = r ? r.x + r.w / 2 : this.positions.get('detective')?.x || 450
    const cy = r ? r.y + r.h / 2 : this.positions.get('detective')?.y || 318
    this.brassFlash = { alpha: 0.95, x: cx, y: cy }
    for (let i = 0; i < 20; i++) {
      const ang = (Math.PI * 2 * i) / 20 + (Math.random() - 0.5) * 0.25
      const spd = 45 + Math.random() * 95
      this.fxBursts.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 16,
        life: 0.55 + Math.random() * 0.35,
        maxLife: 0.9,
        size: 2.2 + Math.random() * 2.2,
        color: i % 3 === 0 ? '#fff2c2' : '#f5c259',
      })
    }
  }

  /** Trigger a crimson pulse wave + subtle damped screen shake on CSP Contradiction Slam! */
  triggerContradictionSlam(roomId = null) {
    const r = (this.state?.rooms || []).find((rm) => rm.id === roomId)
    const cx = r ? r.x + r.w / 2 : this.positions.get('detective')?.x || 450
    const cy = r ? r.y + r.h / 2 : this.positions.get('detective')?.y || 318
    this.crimsonPulse = 1.0
    this.shake = { time: 0.42, duration: 0.42, intensity: 7.5 }
    for (let i = 0; i < 26; i++) {
      const ang = (Math.PI * 2 * i) / 26 + (Math.random() - 0.5) * 0.2
      const spd = 65 + Math.random() * 130
      this.fxBursts.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
        size: 2.4 + Math.random() * 2.6,
        color: i % 4 === 0 ? '#ffe0a3' : '#ff4d4d',
      })
    }
  }

  updateAnimations(dt = 0.016) {
    const easeFactor = 1 - Math.exp(-6.5 * dt)
    for (const [key, pos] of this.positions) {
      const dx = pos.tx - pos.x
      const dy = pos.ty - pos.y
      const dist = Math.hypot(dx, dy)
      if (dist > 0.6) {
        const stepX = dx * easeFactor
        const stepY = dy * easeFactor
        const moved = Math.hypot(stepX, stepY)
        pos.heading = Math.atan2(dy, dx)
        pos.x += stepX
        pos.y += stepY
        pos.stepDist = (pos.stepDist || 0) + moved
        if (pos.stepDist >= 15) {
          pos.stepDist = 0
          pos.stepSide = -(pos.stepSide || 1)
          const trail = this.trails.get(key) || []
          const perpX = -Math.sin(pos.heading) * 3.5 * pos.stepSide
          const perpY = Math.cos(pos.heading) * 3.5 * pos.stepSide
          trail.push({
            x: pos.x + perpX,
            y: pos.y + perpY,
            born: this.time,
            angle: pos.heading,
            side: pos.stepSide,
          })
          if (trail.length > 14) trail.shift()
          this.trails.set(key, trail)
        }
      } else if (dist > 0) {
        pos.x = pos.tx
        pos.y = pos.ty
      }
    }
    const rainScale = dt / 0.016
    for (const drop of this.rain) {
      drop.x -= drop.speed * 0.38 * rainScale
      drop.y += drop.speed * rainScale
      if (drop.y > 640) {
        if (this.rainSplashes.length < 28 && Math.random() < 0.22) {
          this.rainSplashes.push({ x: drop.x, y: 618 - Math.random() * 24, life: 0.35, maxLife: 0.35 })
        }
        drop.y = -15
        drop.x = (drop.x + 920) % 920
      }
      if (drop.x < -10) drop.x = 910
    }
    for (let i = this.rainSplashes.length - 1; i >= 0; i--) {
      this.rainSplashes[i].life -= dt
      if (this.rainSplashes[i].life <= 0) this.rainSplashes.splice(i, 1)
    }
    for (let i = this.fxBursts.length - 1; i >= 0; i--) {
      const p = this.fxBursts[i]
      p.life -= dt
      if (p.life <= 0) {
        this.fxBursts.splice(i, 1)
        continue
      }
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vx *= 0.94
      p.vy = p.vy * 0.94 + 34 * dt
    }
    if (this.shake.time > 0) this.shake.time = Math.max(0, this.shake.time - dt)
    if (this.crimsonPulse > 0) this.crimsonPulse = Math.max(0, this.crimsonPulse - dt * 1.45)
    if (this.brassFlash.alpha > 0) this.brassFlash.alpha = Math.max(0, this.brassFlash.alpha - dt * 1.7)
  }

  /** Periodic atmospheric storm lightning pulse (0..1) */
  getLightningIntensity(isBlackout) {
    const cycle = this.time % (isBlackout ? 4.8 : 9.5)
    if (cycle < 0.14) return Math.sin((cycle / 0.14) * Math.PI) * (isBlackout ? 0.85 : 0.32)
    if (cycle > 0.22 && cycle < 0.34) return Math.sin(((cycle - 0.22) / 0.12) * Math.PI) * (isBlackout ? 0.55 : 0.18)
    return 0
  }

  render() {
    const ctx = this.ctx
    const W = this.canvas.width
    const H = this.canvas.height
    const rf = this.replayFrame
    const isBlackout = rf ? Boolean(rf.blackoutActive) : Boolean(this.state?.blackout?.active)
    const lightning = this.getLightningIntensity(isBlackout)

    ctx.save()
    if (this.shake.time > 0) {
      const damp = this.shake.time / Math.max(0.01, this.shake.duration)
      const mag = this.shake.intensity * damp * damp
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2)
    }

    // 1. Deep Drafting Obsidian & Warm Mahogany Backdrop
    const bgGrad = ctx.createRadialGradient(W * 0.48, H * 0.45, 40, W * 0.5, H * 0.5, W * 0.68)
    if (isBlackout) {
      bgGrad.addColorStop(0, '#0c090e')
      bgGrad.addColorStop(1, '#040306')
    } else {
      bgGrad.addColorStop(0, '#18110e')
      bgGrad.addColorStop(0.65, '#100b09')
      bgGrad.addColorStop(1, '#080504')
    }
    ctx.fillStyle = bgGrad
    ctx.fillRect(0, 0, W, H)

    // Subtle Art-Deco blueprint drafting grid
    ctx.strokeStyle = isBlackout ? 'rgba(130, 155, 195, 0.045)' : 'rgba(217, 180, 108, 0.055)'
    ctx.lineWidth = 1
    for (let x = 24; x < W; x += 28) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, H)
      ctx.stroke()
    }
    for (let y = 24; y < H; y += 28) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(W, y)
      ctx.stroke()
    }

    // 2. Diagonal Storm Rain Streaks & Rim Splashes (brighter during lightning)
    for (const drop of this.rain) {
      const d = drop.depth || 0.8
      ctx.strokeStyle = `rgba(176, 216, 246, ${(0.14 + lightning * 0.42) * d})`
      ctx.lineWidth = (0.85 + lightning * 0.5) * d
      ctx.beginPath()
      ctx.moveTo(drop.x, drop.y)
      ctx.lineTo(drop.x - drop.len * 0.35, drop.y + drop.len)
      ctx.stroke()
    }
    for (const sp of this.rainSplashes) {
      const t = 1 - sp.life / sp.maxLife
      ctx.strokeStyle = `rgba(182, 222, 250, ${(1 - t) * 0.28})`
      ctx.lineWidth = 0.9
      ctx.beginPath()
      ctx.ellipse(sp.x, sp.y, 2 + t * 8, 1 + t * 2.4, 0, 0, Math.PI * 2)
      ctx.stroke()
    }

    // Art-Deco Double-Ruled Brass Architectural Outer Border & Filigree Corners
    ctx.strokeStyle = isBlackout ? 'rgba(140, 175, 220, 0.24)' : 'rgba(217, 180, 108, 0.32)'
    ctx.lineWidth = 1.5
    ctx.strokeRect(12, 12, W - 24, H - 24)
    ctx.strokeStyle = isBlackout ? 'rgba(140, 175, 220, 0.1)' : 'rgba(217, 180, 108, 0.13)'
    ctx.lineWidth = 1
    ctx.strokeRect(17, 17, W - 34, H - 34)
    this.drawCompass(ctx, 845, 588)

    if (!this.state?.rooms) return

    const rooms = this.state.rooms
    const roomById = new Map(rooms.map((r) => [r.id, r]))
    this.hitTargets.rooms = rooms.map((r) => ({ id: r.id, x: r.x, y: r.y, w: r.w, h: r.h }))
    this.hitTargets.suspects = []

    // 3. Draw Standard Corridors (Graph Edges)
    const drawnEdges = new Set()
    for (const [fromId, neighbors] of Object.entries(this.state.graph || {})) {
      const a = roomById.get(fromId)
      if (!a) continue
      for (const toId of neighbors) {
        const key = [fromId, toId].sort().join('--')
        if (drawnEdges.has(key)) continue
        drawnEdges.add(key)
        const b = roomById.get(toId)
        if (!b) continue
        const ax = a.x + a.w / 2
        const ay = a.y + a.h / 2
        const bx = b.x + b.w / 2
        const by = b.y + b.h / 2

        ctx.strokeStyle = isBlackout ? 'rgba(26, 22, 24, 0.85)' : 'rgba(54, 38, 28, 0.85)'
        ctx.lineWidth = 12
        ctx.beginPath()
        ctx.moveTo(ax, ay)
        ctx.lineTo(bx, by)
        ctx.stroke()

        ctx.strokeStyle = isBlackout ? 'rgba(130, 140, 165, 0.25)' : 'rgba(217, 180, 108, 0.38)'
        ctx.lineWidth = 1.5
        ctx.setLineDash([6, 6])
        ctx.beginPath()
        ctx.moveTo(ax, ay)
        ctx.lineTo(bx, by)
        ctx.stroke()
        ctx.setLineDash([])
      }
    }

    // 4. Draw Rooms with Warm Golden Spotlight Cones & Unexamined Clue Glows
    const uninspectedCounts = new Map()
    for (const c of this.state.clues || []) {
      if (!c.inspected) uninspectedCounts.set(c.room, (uninspectedCounts.get(c.room) || 0) + 1)
    }

    // Build public CSP anomaly map by room (strictly from public alibiProofs!)
    const cspRoomFlag = new Map()
    for (const p of this.state.csp?.alibiProofs || []) {
      if (p.status === 'IMPOSSIBLE') {
        cspRoomFlag.set(p.claimedRoom, 'IMPOSSIBLE')
      } else if (p.status === 'PASSAGE-REQUIRED' && cspRoomFlag.get(p.claimedRoom) !== 'IMPOSSIBLE') {
        cspRoomFlag.set(p.claimedRoom, 'PASSAGE-REQUIRED')
      }
    }

    const activeDetRoom = rf ? rf.detectiveRoom : this.state.detective.room
    const activeAdaRoom = rf ? rf.adaRoom : this.state.ada.room
    const activeSuspects = rf ? rf.suspects || [] : this.state.suspects || []
    const activeBugsList = rf ? rf.bugs || [] : this.state.bugs || []
    const activeSting = rf ? rf.sting : this.state.sting

    for (const r of rooms) {
      const isDetectiveHere = activeDetRoom === r.id
      const isAdaHere = activeAdaRoom === r.id
      const isStakeout = !rf && this.state.ada.stakeoutRoom === r.id
      const isHovered = this.hoverRoom === r.id
      const occupants = activeSuspects.filter((s) => s.room === r.id).length
      const clueCount = rf ? 0 : uninspectedCounts.get(r.id) || 0
      const hasGlassWindows = r.id === 'Conservatory' || r.id === 'Penthouse Suite'

      // Room floor fill
      ctx.fillStyle = isBlackout
        ? isDetectiveHere
          ? '#1a1410'
          : '#0c0a0d'
        : isDetectiveHere
          ? '#261b15'
          : occupants > 0 || isAdaHere
            ? '#1d1411'
            : '#140e0c'
      ctx.fillRect(r.x, r.y, r.w, r.h)

      // Subtle rain-on-glass shimmer & skylight mullions on glass rooms (Conservatory dome & Penthouse terrace)
      if (hasGlassWindows) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(r.x + 2, r.y + 2, r.w - 4, r.h - 4)
        ctx.clip()

        // Diagonal rain-on-glass specular sheen sweeping gently across skylight panes
        const sheenShift = ((this.time * 24) % (r.w + r.h)) - r.h
        const sheenGrad = ctx.createLinearGradient(r.x + sheenShift, r.y, r.x + sheenShift + 70, r.y + r.h)
        sheenGrad.addColorStop(0, 'rgba(165, 212, 245, 0)')
        sheenGrad.addColorStop(0.5, `rgba(165, 212, 245, ${0.045 + lightning * 0.14})`)
        sheenGrad.addColorStop(1, 'rgba(165, 212, 245, 0)')
        ctx.fillStyle = sheenGrad
        ctx.fillRect(r.x, r.y, r.w, r.h)

        // Shimmering raindrop beads on glass
        const glassIdx = r.id === 'Conservatory' ? 0 : 1
        for (const gd of this.glassDrops) {
          if (gd.roomIdx !== glassIdx) continue
          const gx = r.x + gd.rx * r.w
          const gy = r.y + gd.ry * r.h
          const shimmer = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(this.time * 2.4 + gd.phase), 2)
          ctx.fillStyle = `rgba(185, 225, 255, ${(0.08 + lightning * 0.25) * shimmer})`
          ctx.beginPath()
          ctx.arc(gx, gy, gd.r, 0, Math.PI * 2)
          ctx.fill()
          if (shimmer > 0.78) {
            ctx.strokeStyle = `rgba(215, 240, 255, ${(0.12 + lightning * 0.3) * shimmer})`
            ctx.lineWidth = 0.75
            ctx.beginPath()
            ctx.arc(gx, gy, gd.r + 2.2 * shimmer, 0, Math.PI * 2)
            ctx.stroke()
          }
        }

        // Lightning window flash across glass rooms!
        if (lightning > 0.04) {
          const lGrad = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h)
          lGrad.addColorStop(0, `rgba(195, 228, 255, ${lightning * 0.34})`)
          lGrad.addColorStop(1, `rgba(120, 165, 220, ${lightning * 0.08})`)
          ctx.fillStyle = lGrad
          ctx.fillRect(r.x, r.y, r.w, r.h)
        }
        ctx.restore()
      }

      // Warm golden lamp spotlight cone in normal lighting
      if (!isBlackout && (isDetectiveHere || occupants > 0)) {
        const cx = r.x + r.w / 2
        const cy = r.y + r.h / 2
        const grad = ctx.createRadialGradient(cx, cy, 8, cx, cy, Math.max(r.w, r.h) * 0.65)
        const alpha = isDetectiveHere ? 0.26 : 0.12
        grad.addColorStop(0, `rgba(246, 214, 134, ${alpha})`)
        grad.addColorStop(0.6, `rgba(217, 174, 96, ${alpha * 0.4})`)
        grad.addColorStop(1, 'rgba(242, 210, 130, 0)')
        ctx.fillStyle = grad
        ctx.fillRect(r.x, r.y, r.w, r.h)
      }

      // Inspector Ada's sweeping cyan surveillance cone with radar scanline (normal mode)
      if (!isBlackout && (isAdaHere || isStakeout)) {
        const cx = r.x + r.w / 2
        const cy = r.y + r.h / 2
        const angle = this.time * 1.15
        const sweepRad = Math.max(r.w, r.h) * 0.68
        ctx.save()
        ctx.beginPath()
        ctx.rect(r.x + 2, r.y + 2, r.w - 4, r.h - 4)
        ctx.clip()
        const coneGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, sweepRad)
        coneGrad.addColorStop(0, 'rgba(94, 216, 232, 0.30)')
        coneGrad.addColorStop(0.65, 'rgba(94, 200, 216, 0.12)')
        coneGrad.addColorStop(1, 'rgba(94, 200, 216, 0)')
        ctx.fillStyle = coneGrad
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.arc(cx, cy, sweepRad, angle, angle + 0.88)
        ctx.closePath()
        ctx.fill()

        // Crisp leading radar edge + concentric sweep arc
        ctx.strokeStyle = 'rgba(130, 236, 248, 0.55)'
        ctx.lineWidth = 1.25
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.lineTo(cx + Math.cos(angle + 0.88) * sweepRad, cy + Math.sin(angle + 0.88) * sweepRad)
        ctx.stroke()

        ctx.strokeStyle = 'rgba(94, 200, 216, 0.22)'
        ctx.lineWidth = 0.9
        ctx.beginPath()
        ctx.arc(cx, cy, Math.min(r.w, r.h) * 0.38, angle, angle + 0.88)
        ctx.stroke()
        ctx.restore()
      }

      // Art-Deco Double Wall Frame with Corner Brass Brackets
      ctx.strokeStyle = isDetectiveHere
        ? '#f5dca0'
        : isHovered
          ? '#e5c178'
          : isStakeout
            ? '#5ec8d8'
            : 'rgba(217, 180, 108, 0.45)'
      ctx.lineWidth = isDetectiveHere || isHovered ? 2.2 : 1.35
      ctx.strokeRect(r.x, r.y, r.w, r.h)

      ctx.strokeStyle = isDetectiveHere ? 'rgba(245, 220, 160, 0.24)' : 'rgba(217, 180, 108, 0.15)'
      ctx.lineWidth = 1
      ctx.strokeRect(r.x + 4, r.y + 4, r.w - 8, r.h - 8)

      // Subtle gilded corner architectural ticks
      const tickColor = isDetectiveHere ? '#f5dca0' : 'rgba(217, 180, 108, 0.55)'
      ctx.strokeStyle = tickColor
      ctx.lineWidth = 1.5
      const tk = 7
      for (const [cx0, cy0, dx0, dy0] of [
        [r.x + 1, r.y + 1, tk, tk],
        [r.x + r.w - 1, r.y + 1, -tk, tk],
        [r.x + 1, r.y + r.h - 1, tk, -tk],
        [r.x + r.w - 1, r.y + r.h - 1, -tk, -tk],
      ]) {
        ctx.beginPath()
        ctx.moveTo(cx0 + dx0, cy0)
        ctx.lineTo(cx0, cy0)
        ctx.lineTo(cx0, cy0 + dy0)
        ctx.stroke()
      }

      // Crisp Golden Architectural Room Typography with dark engraving shadow
      ctx.save()
      ctx.shadowColor = 'rgba(0, 0, 0, 0.88)'
      ctx.shadowBlur = 4
      ctx.shadowOffsetY = 1
      ctx.fillStyle = isDetectiveHere ? '#fae3ad' : isHovered ? '#f0cf88' : '#dfc07c'
      ctx.font = 'bold 11.5px Georgia, "Palatino Linotype", serif'
      ctx.fillText(r.id.toUpperCase(), r.x + 10, r.y + 19)
      ctx.restore()

      ctx.fillStyle = isDetectiveHere ? 'rgba(232, 212, 174, 0.82)' : 'rgba(176, 160, 136, 0.72)'
      ctx.font = 'bold 8.8px "Trebuchet MS", sans-serif'
      ctx.fillText(r.floor.toUpperCase(), r.x + 10, r.y + 30.5)

      // Ada Surveillance Pill Badge (when staking out or actively scanning)
      if (!rf && isStakeout) {
        const tag = '◈ ADA WATCH'
        ctx.save()
        ctx.font = 'bold 8px monospace'
        const tw = ctx.measureText(tag).width + 8
        const ax = r.x + 10
        const ay = r.y + 34
        ctx.fillStyle = 'rgba(10, 32, 38, 0.92)'
        ctx.strokeStyle = '#5ec8d8'
        ctx.lineWidth = 1
        ctx.fillRect(ax, ay, tw, 12.5)
        ctx.strokeRect(ax, ay, tw, 12.5)
        ctx.fillStyle = '#a4f0fa'
        ctx.fillText(tag, ax + 4, ay + 9)
        ctx.restore()
      }

      // Pulsing Brass Magnifying-Glass Clue Pill (Top-Right Slot)
      if (clueCount > 0) {
        const pulse = 0.65 + 0.35 * Math.sin(this.time * 4.2)
        const tag = `🔍 ${clueCount}`
        ctx.save()
        ctx.font = 'bold 9.5px monospace'
        const tw = Math.max(34, ctx.measureText(tag).width + 10)
        const bx = r.x + r.w - tw - 8
        const by = r.y + 8
        ctx.fillStyle = `rgba(245, 185, 66, ${0.14 * pulse})`
        ctx.fillRect(bx - 2, by - 2, tw + 4, 20)
        ctx.fillStyle = '#24180c'
        ctx.strokeStyle = `rgba(248, 198, 92, ${0.75 + 0.25 * pulse})`
        ctx.lineWidth = 1.4
        ctx.fillRect(bx, by, tw, 16)
        ctx.strokeRect(bx, by, tw, 16)
        ctx.fillStyle = '#fde6a6'
        ctx.textAlign = 'center'
        ctx.fillText(tag, bx + tw / 2, by + 11.5)
        ctx.textAlign = 'left'
        ctx.restore()
      }

      // Bottom-Left Slot: Counter-Sting Trap Beacon & Telegraph Wires (never colliding)
      let bottomLeftY = r.y + r.h - 20
      if (activeSting && activeSting.room === r.id && (activeSting.active || activeSting.caughtRedHanded)) {
        const sx = r.x + 10
        const sy = bottomLeftY
        const pulse = 0.65 + 0.35 * Math.sin(this.time * 5.2)
        const tag = activeSting.caughtRedHanded
          ? '🚨 STING CATCH!'
          : activeSting.kind === 'telegraph_leak'
            ? '📡 LEAK TRAP'
            : '🪤 UV BAIT'
        ctx.save()
        ctx.font = 'bold 8.5px monospace'
        const tw = ctx.measureText(tag).width + 10
        ctx.fillStyle = activeSting.caughtRedHanded ? 'rgba(110, 18, 18, 0.94)' : 'rgba(12, 40, 32, 0.94)'
        ctx.strokeStyle = activeSting.caughtRedHanded ? '#ff6f6f' : `rgba(110, 224, 165, ${pulse})`
        ctx.lineWidth = 1.3
        ctx.fillRect(sx, sy, tw, 14)
        ctx.strokeRect(sx, sy, tw, 14)
        ctx.fillStyle = activeSting.caughtRedHanded ? '#ffd6d6' : '#aef7d0'
        ctx.fillText(tag, sx + 5, sy + 10)
        ctx.restore()
        bottomLeftY -= 17
      }

      if (r.id === 'Telegraph Office') {
        const unchecked = (this.state.telegraph || []).filter((w) => !w.checked).length
        if (unchecked > 0) {
          const tag = `⚡ ${unchecked} WIRE${unchecked > 1 ? 'S' : ''}`
          ctx.save()
          ctx.font = 'bold 8.5px monospace'
          const tw = ctx.measureText(tag).width + 9
          ctx.fillStyle = 'rgba(10, 28, 36, 0.92)'
          ctx.strokeStyle = '#5ec8d8'
          ctx.lineWidth = 1.1
          ctx.fillRect(r.x + 10, bottomLeftY, tw, 14)
          ctx.strokeRect(r.x + 10, bottomLeftY, tw, 14)
          ctx.fillStyle = '#a4f0fa'
          ctx.fillText(tag, r.x + 14.5, bottomLeftY + 10)
          ctx.restore()
        }
      }

      // Bottom-Right Slot: Glowing Brass Listening Bug Waveform + CSP Proof Stamp (stacked cleanly, zero overlap)
      let bottomRightY = r.y + r.h - 20
      const roomBug = activeBugsList.find((b) => b.active && b.room === r.id)
      const sweptBug = !roomBug && activeBugsList.find((b) => !b.active && b.sweptBy && b.room === r.id)
      if (roomBug) {
        const tag = roomBug.interceptCount > 0 ? `🎙 BUG ×${roomBug.interceptCount}` : '🎙 BUG LIVE'
        ctx.save()
        ctx.font = 'bold 8.5px monospace'
        const tw = ctx.measureText(tag).width + 10
        const bx = r.x + r.w - tw - 8
        const by = bottomRightY
        const ringCx = bx + 8
        const ringCy = by + 7
        for (let ring = 0; ring < 3; ring++) {
          const phase = (this.time * 1.15 + ring * 0.33) % 1
          const rad = 6 + phase * 22
          const alpha = (1 - phase) * 0.55
          ctx.beginPath()
          ctx.arc(ringCx, ringCy, rad, 0, Math.PI * 2)
          ctx.strokeStyle = `rgba(245, 194, 89, ${alpha})`
          ctx.lineWidth = 1.4
          ctx.stroke()
        }
        ctx.fillStyle = 'rgba(36, 25, 12, 0.95)'
        ctx.strokeStyle = '#f5c259'
        ctx.lineWidth = 1.3
        ctx.fillRect(bx, by, tw, 14)
        ctx.strokeRect(bx, by, tw, 14)
        ctx.fillStyle = '#fde6a6'
        ctx.fillText(tag, bx + 5, by + 10)
        ctx.restore()
        bottomRightY -= 17
      } else if (sweptBug) {
        const tag = '✕ BUG SWEPT'
        ctx.save()
        ctx.font = 'bold 8px monospace'
        const tw = ctx.measureText(tag).width + 9
        const bx = r.x + r.w - tw - 8
        const by = bottomRightY
        ctx.fillStyle = 'rgba(92, 16, 16, 0.92)'
        ctx.strokeStyle = '#e04343'
        ctx.lineWidth = 1.2
        ctx.fillRect(bx, by, tw, 14)
        ctx.strokeRect(bx, by, tw, 14)
        ctx.fillStyle = '#ffc9c9'
        ctx.fillText(tag, bx + 4.5, by + 10)
        ctx.restore()
        bottomRightY -= 17
      }

      // Public CSP Alibi Conflict stamp on claimed room (IMPOSSIBLE / PASSAGE-REQUIRED)
      const cspFlag = !rf ? cspRoomFlag.get(r.id) : null
      if (cspFlag) {
        const isImp = cspFlag === 'IMPOSSIBLE'
        const tag = isImp ? '✕ CSP IMPOSSIBLE' : '⚿ CSP PASSAGE'
        ctx.save()
        ctx.font = 'bold 8.5px monospace'
        const tw = ctx.measureText(tag).width + 9
        const tx = r.x + r.w - tw - 8
        const ty = bottomRightY
        ctx.fillStyle = isImp ? 'rgba(90, 14, 14, 0.92)' : 'rgba(72, 48, 12, 0.92)'
        ctx.strokeStyle = isImp ? '#e04343' : '#f5c259'
        ctx.lineWidth = 1.1
        ctx.fillRect(tx, ty, tw, 14)
        ctx.strokeRect(tx, ty, tw, 14)
        ctx.fillStyle = isImp ? '#ffd0d0' : '#fde6a6'
        ctx.fillText(tag, tx + 4.5, ty + 10)
        ctx.restore()
      }

      // Replay Mode: True Artifact Hiding Room & Clue-Burning Sparks!
      if (rf) {
        if (!rf.carrierId && rf.hidingRoom === r.id) {
          const ax = r.x + r.w - 86
          const ay = r.y + 8
          ctx.save()
          ctx.fillStyle = 'rgba(42, 28, 8, 0.95)'
          ctx.strokeStyle = '#ffd166'
          ctx.lineWidth = 1.5
          ctx.fillRect(ax, ay, 78, 16)
          ctx.strokeRect(ax, ay, 78, 16)
          ctx.fillStyle = '#ffe9a8'
          ctx.font = 'bold 8.5px monospace'
          ctx.fillText('🗝 ARTIFACT', ax + 6, ay + 11)
          ctx.restore()
        }
        const burner = activeSuspects.find((s) => s.room === r.id && s.burnedClue)
        if (burner) {
          const fx = r.x + r.w / 2
          const fy = r.y + 24
          const glow = 0.65 + 0.35 * Math.sin(this.time * 12)
          ctx.save()
          ctx.fillStyle = `rgba(255, 118, 42, ${0.28 * glow})`
          ctx.beginPath()
          ctx.arc(fx, fy, 16, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = '#ffb86c'
          ctx.font = 'bold 9px monospace'
          ctx.textAlign = 'center'
          ctx.fillText('🔥 CLUE BURNED', fx, fy + 3)
          ctx.textAlign = 'left'
          ctx.restore()
        }
      }
    }

    // 4.5 Draw Discovered Secret Passages as Glowing Dashed Brass Conduits (and highlight Replay passage jumps!)
    this.drawDiscoveredPassages(ctx, roomById, rf)

    // 5. Draw Eased Directional Fading Footstep Prints
    for (const [key, trail] of this.trails) {
      const color = key === 'ada' ? '94,200,216' : key === 'detective' ? '245,220,160' : '217,180,108'
      for (const pt of trail) {
        const age = this.time - pt.born
        if (age > 5.0) continue
        const alpha = Math.max(0, 0.44 * Math.pow(1 - age / 5.0, 1.4))
        ctx.save()
        ctx.translate(pt.x, pt.y)
        ctx.rotate(pt.angle || 0)
        ctx.fillStyle = `rgba(${color}, ${alpha})`
        ctx.beginPath()
        ctx.ellipse(0, 0, 3.6, 1.8, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
    }

    // 6. Draw Suspect Tokens (under blackout darkness mask so shadows veil distant suspects!)
    for (const s of activeSuspects) {
      const pos = this.positions.get(s.id)
      if (!pos) continue
      this.hitTargets.suspects.push({ id: s.id, x: pos.x, y: pos.y })
      const rattled = s.nervousness >= 50
      const hovered = this.hoverSuspect === s.id
      const roleHalo = rf
        ? s.secretRole === 'mastermind'
          ? '#e04343'
          : s.secretRole === 'accomplice'
            ? '#f59e0b'
            : null
        : null
      this.drawToken(ctx, {
        x: pos.x,
        y: pos.y,
        color: s.color,
        label: s.name.split(' ').at(-1),
        monogram: s.monogram,
        halo: roleHalo || (rattled ? '#c93b3b' : hovered ? '#f2d89b' : null),
        pulse: Boolean(roleHalo) || rattled,
      })

      // Replay badges for Code Mutations, Artifact Carrier, or Secret Passage Jumps!
      if (rf) {
        const badgeText = s.mutatedCode
          ? `⚡ CODE v${s.schemeVersion}`
          : rf.carrierId === s.id
            ? '🗝 CARRYING'
            : s.usedPassageId
              ? '⚿ TUNNEL JUMP'
              : s.sweptBugs
                ? '📡 SWEPT BUG'
                : null
        if (badgeText) {
          ctx.save()
          ctx.font = 'bold 8px monospace'
          const tw = ctx.measureText(badgeText).width + 8
          ctx.fillStyle = s.mutatedCode ? 'rgba(90, 18, 18, 0.94)' : 'rgba(26, 20, 10, 0.94)'
          ctx.strokeStyle = s.mutatedCode ? '#ff7676' : '#f5c259'
          ctx.lineWidth = 1
          ctx.fillRect(pos.x - tw / 2, pos.y - 30, tw, 13)
          ctx.strokeRect(pos.x - tw / 2, pos.y - 30, tw, 13)
          ctx.fillStyle = s.mutatedCode ? '#ffd0d0' : '#fde6a6'
          ctx.textAlign = 'center'
          ctx.fillText(badgeText, pos.x, pos.y - 20.5)
          ctx.textAlign = 'left'
          ctx.restore()
        }
      }
    }

    // 7. Dramatic Storm Power Blackout Overlay pierced by Moving Flashlight Cones + Lightning!
    if (isBlackout) {
      this.renderBlackoutLighting(ctx, W, H, roomById, lightning)
    }

    // 8. Draw Ada & Detective Tokens crisply above lighting so player always tracks their investigators
    const adaPos = this.positions.get('ada')
    if (adaPos) {
      const adaCoding = Boolean(this.state.liveCoding?.ada?.active)
      const adaFreshSwap =
        !adaCoding &&
        this.state.liveCoding?.ada?.lastRunAt > 0 &&
        Date.now() - this.state.liveCoding.ada.lastRunAt < 6500 &&
        this.state.liveCoding.ada.stage === 'swapped'
      this.drawToken(ctx, {
        x: adaPos.x,
        y: adaPos.y,
        color: '#5ec8d8',
        label: 'Ada',
        monogram: 'ADA',
        halo: '#5ec8d8',
        pulse: adaCoding || adaFreshSwap,
        diamond: true,
      })
      if (adaCoding || adaFreshSwap) {
        const tag = adaCoding ? '⚡ CODING CSP…' : `✓ CODE v${this.state.liveCoding.ada.version}`
        ctx.save()
        ctx.font = 'bold 8.5px monospace'
        const tw = ctx.measureText(tag).width + 8
        ctx.fillStyle = 'rgba(10, 28, 34, 0.92)'
        ctx.strokeStyle = '#5ec8d8'
        ctx.lineWidth = 1
        ctx.fillRect(adaPos.x - tw / 2, adaPos.y - 31, tw, 13)
        ctx.strokeRect(adaPos.x - tw / 2, adaPos.y - 31, tw, 13)
        ctx.fillStyle = '#a9f0fa'
        ctx.textAlign = 'center'
        ctx.fillText(tag, adaPos.x, adaPos.y - 21.5)
        ctx.textAlign = 'left'
        ctx.restore()
      }
    }

    const detPos = this.positions.get('detective')
    if (detPos) {
      this.drawToken(ctx, {
        x: detPos.x,
        y: detPos.y,
        color: '#f2d89b',
        label: 'You',
        monogram: 'DET',
        halo: '#f2d89b',
        pulse: true,
      })
    }

    // 9. Blackout or Temporal Replay HUD Stamp inside Canvas
    if (rf) {
      ctx.save()
      ctx.fillStyle = 'rgba(22, 13, 10, 0.94)'
      ctx.strokeStyle = '#f5c259'
      ctx.lineWidth = 1.6
      ctx.fillRect(26, 22, 310, 25)
      ctx.strokeRect(26, 22, 310, 25)
      ctx.fillStyle = '#fde6a6'
      ctx.font = 'bold 10.5px monospace'
      ctx.fillText(`📼 TEMPORAL REPLAY · ${rf.time} (BEAT ${rf.beat}/${this.state.maxBeats})`, 36, 38.5)
      ctx.restore()
    } else if (isBlackout) {
      const pulse = 0.65 + 0.35 * Math.sin(this.time * 5.2)
      ctx.save()
      ctx.fillStyle = 'rgba(18, 12, 16, 0.88)'
      ctx.strokeStyle = `rgba(245, 185, 66, ${pulse})`
      ctx.lineWidth = 1.4
      ctx.fillRect(26, 22, 248, 24)
      ctx.strokeRect(26, 22, 248, 24)
      ctx.fillStyle = '#fde6a6'
      ctx.font = 'bold 10.5px monospace'
      ctx.fillText(`⚡ POWER BLACKOUT · FLASHLIGHTS ONLY`, 36, 38)
      ctx.restore()
    }

    // 10. Warm Mahogany & Brass Architectural Vignette Contrast Overlay
    const vig = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.38, W * 0.5, H * 0.5, Math.max(W, H) * 0.66)
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)')
    vig.addColorStop(0.75, isBlackout ? 'rgba(4, 3, 7, 0.25)' : 'rgba(14, 8, 5, 0.22)')
    vig.addColorStop(1, isBlackout ? 'rgba(2, 2, 5, 0.58)' : 'rgba(9, 5, 3, 0.52)')
    ctx.fillStyle = vig
    ctx.fillRect(0, 0, W, H)

    // 11. Brass Clue Discovery Flash, Crimson Contradiction Pulse & Spark Particles
    if (this.brassFlash.alpha > 0.01) {
      const a = this.brassFlash.alpha
      const r = 40 + (1 - a) * 190
      const bg = ctx.createRadialGradient(this.brassFlash.x, this.brassFlash.y, 4, this.brassFlash.x, this.brassFlash.y, r)
      bg.addColorStop(0, `rgba(255, 232, 150, ${a * 0.55})`)
      bg.addColorStop(0.55, `rgba(245, 194, 89, ${a * 0.22})`)
      bg.addColorStop(1, 'rgba(245, 194, 89, 0)')
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, W, H)
      ctx.strokeStyle = `rgba(253, 230, 166, ${a * 0.78})`
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.arc(this.brassFlash.x, this.brassFlash.y, r * 0.72, 0, Math.PI * 2)
      ctx.stroke()
    }

    if (this.crimsonPulse > 0.01) {
      const c = this.crimsonPulse
      const cg = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.2, W * 0.5, H * 0.5, Math.max(W, H) * 0.65)
      cg.addColorStop(0, `rgba(224, 67, 67, ${c * 0.08})`)
      cg.addColorStop(0.65, `rgba(201, 40, 40, ${c * 0.28})`)
      cg.addColorStop(1, `rgba(140, 12, 12, ${c * 0.55})`)
      ctx.fillStyle = cg
      ctx.fillRect(0, 0, W, H)
      ctx.strokeStyle = `rgba(255, 92, 92, ${c * 0.82})`
      ctx.lineWidth = 3.5
      ctx.strokeRect(14, 14, W - 28, H - 28)
    }

    for (const p of this.fxBursts) {
      const alpha = Math.max(0, p.life / p.maxLife)
      ctx.globalAlpha = alpha
      ctx.fillStyle = p.color
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size * (0.45 + 0.55 * alpha), 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    ctx.restore()
  }

  drawDiscoveredPassages(ctx, roomById, rf = null) {
    const passages = (this.state.secretPassages || []).filter((p) => p.discovered || Boolean(rf))
    if (!passages.length) return
    const jumpedIds = new Set((rf?.suspects || []).map((s) => s.usedPassageId).filter(Boolean))

    for (const p of passages) {
      const a = roomById.get(p.from)
      const b = roomById.get(p.to)
      if (!a || !b) continue
      const isActiveJump = jumpedIds.has(p.id)

      let ax, ay, bx, by, cx, cy
      if (p.id === 'passage-bookcase') {
        // Library -> Wine Cellar: sweeping dramatic brass arc down the left & below Vault
        ax = a.x + 28
        ay = a.y + a.h - 14
        bx = b.x + 28
        by = b.y + b.h - 12
        cx = 16
        cy = 585
      } else {
        // Penthouse Suite -> Kitchen: sleek right-flank shaft behind Telegraph Office
        ax = a.x + a.w - 14
        ay = a.y + a.h * 0.5
        bx = b.x + b.w - 14
        by = b.y + b.h * 0.5
        cx = 885
        cy = 205
      }

      ctx.save()
      // Soft amber/crimson glow aura
      ctx.strokeStyle = isActiveJump ? 'rgba(255, 92, 92, 0.45)' : 'rgba(245, 185, 66, 0.24)'
      ctx.lineWidth = isActiveJump ? 12 : 8
      ctx.beginPath()
      ctx.moveTo(ax, ay)
      ctx.quadraticCurveTo(cx, cy, bx, by)
      ctx.stroke()

      // Animated marching dashed brass/crimson conduit
      ctx.strokeStyle = isActiveJump ? '#ff7676' : '#f5c259'
      ctx.lineWidth = isActiveJump ? 3.2 : 2.4
      ctx.setLineDash([8, 6])
      ctx.lineDashOffset = -this.time * (isActiveJump ? 42 : 22)
      ctx.beginPath()
      ctx.moveTo(ax, ay)
      ctx.quadraticCurveTo(cx, cy, bx, by)
      ctx.stroke()
      ctx.setLineDash([])

      // Endpoint brass secret-panel latches
      for (const [px, py] of [
        [ax, ay],
        [bx, by],
      ]) {
        ctx.beginPath()
        ctx.arc(px, py, 5.5, 0, Math.PI * 2)
        ctx.fillStyle = '#24180c'
        ctx.strokeStyle = isActiveJump ? '#ff7676' : '#f5c259'
        ctx.lineWidth = 1.8
        ctx.fill()
        ctx.stroke()
      }

      // Midpoint label pill on the quadratic curve (t = 0.5)
      const mx = 0.25 * ax + 0.5 * cx + 0.25 * bx
      const my = 0.25 * ay + 0.5 * cy + 0.25 * by
      const tag = isActiveJump ? `⚡ JUMPED: ${p.name.toUpperCase()}` : `⚿ ${p.name.toUpperCase()}`
      ctx.font = 'bold 9.5px monospace'
      const tw = ctx.measureText(tag).width + 14
      ctx.fillStyle = isActiveJump ? 'rgba(72, 14, 14, 0.96)' : 'rgba(22, 15, 9, 0.94)'
      ctx.strokeStyle = isActiveJump ? '#ff7676' : '#f5c259'
      ctx.lineWidth = 1.2
      ctx.fillRect(mx - tw / 2, my - 9, tw, 18)
      ctx.strokeRect(mx - tw / 2, my - 9, tw, 18)
      ctx.fillStyle = isActiveJump ? '#ffe0e0' : '#fde6a6'
      ctx.textAlign = 'center'
      ctx.fillText(tag, mx, my + 3.5)
      ctx.textAlign = 'left'
      ctx.restore()
    }
  }

  renderBlackoutLighting(ctx, W, H, roomById, lightning) {
    const lctx = this.lightCtx
    lctx.clearRect(0, 0, W, H)

    // Base blackout darkness veil (partially pierced during lightning flashes)
    const darkness = Math.max(0.45, 0.87 - lightning * 0.42)
    lctx.globalCompositeOperation = 'source-over'
    lctx.fillStyle = `rgba(5, 4, 9, ${darkness})`
    lctx.fillRect(0, 0, W, H)

    const detPos = this.positions.get('detective')
    const adaPos = this.positions.get('ada')

    const detAngle =
      detPos && this.mouse.active
        ? Math.atan2(this.mouse.y - detPos.y, this.mouse.x - detPos.x)
        : Math.sin(this.time * 0.75) * 0.95 - 0.4
    const adaAngle = this.time * 1.25

    // Carve smooth flashlight beams & personal lantern pools out of darkness
    lctx.globalCompositeOperation = 'destination-out'

    const carveFlashlight = (pos, angle, range, spread, haloRadius) => {
      if (!pos) return
      // Personal lantern halo
      const halo = lctx.createRadialGradient(pos.x, pos.y, 10, pos.x, pos.y, haloRadius)
      halo.addColorStop(0, 'rgba(0,0,0,1)')
      halo.addColorStop(0.65, 'rgba(0,0,0,0.75)')
      halo.addColorStop(1, 'rgba(0,0,0,0)')
      lctx.fillStyle = halo
      lctx.beginPath()
      lctx.arc(pos.x, pos.y, haloRadius, 0, Math.PI * 2)
      lctx.fill()

      // Directional spotlight cone
      const beam = lctx.createRadialGradient(pos.x, pos.y, 8, pos.x, pos.y, range)
      beam.addColorStop(0, 'rgba(0,0,0,0.98)')
      beam.addColorStop(0.7, 'rgba(0,0,0,0.72)')
      beam.addColorStop(1, 'rgba(0,0,0,0)')
      lctx.fillStyle = beam
      lctx.beginPath()
      lctx.moveTo(pos.x, pos.y)
      lctx.arc(pos.x, pos.y, range, angle - spread, angle + spread)
      lctx.closePath()
      lctx.fill()
    }

    carveFlashlight(detPos, detAngle, 235, 0.46, 86)
    carveFlashlight(adaPos, adaAngle, 205, 0.42, 72)

    // Lightning momentarily illuminates glass rooms
    if (lightning > 0.08) {
      for (const name of ['Conservatory', 'Penthouse Suite']) {
        const r = roomById.get(name)
        if (!r) continue
        const cx = r.x + r.w / 2
        const cy = r.y + r.h / 2
        const lg = lctx.createRadialGradient(cx, cy, 12, cx, cy, 150)
        lg.addColorStop(0, `rgba(0,0,0,${Math.min(0.9, lightning * 0.9)})`)
        lg.addColorStop(1, 'rgba(0,0,0,0)')
        lctx.fillStyle = lg
        lctx.beginPath()
        lctx.arc(cx, cy, 150, 0, Math.PI * 2)
        lctx.fill()
      }
    }

    // Apply darkness mask onto main canvas
    ctx.drawImage(this.lightCanvas, 0, 0)

    // Add volumetric golden & cyan beam tints!
    const tintCone = (pos, angle, range, spread, rgb) => {
      if (!pos) return
      ctx.save()
      const grad = ctx.createRadialGradient(pos.x, pos.y, 6, pos.x, pos.y, range)
      grad.addColorStop(0, `rgba(${rgb}, 0.28)`)
      grad.addColorStop(0.6, `rgba(${rgb}, 0.11)`)
      grad.addColorStop(1, `rgba(${rgb}, 0)`)
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.moveTo(pos.x, pos.y)
      ctx.arc(pos.x, pos.y, range, angle - spread, angle + spread)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }

    tintCone(detPos, detAngle, 235, 0.46, '248, 212, 124')
    tintCone(adaPos, adaAngle, 205, 0.42, '94, 210, 230')
  }

  drawToken(ctx, { x, y, color, label, monogram, halo = null, pulse = false, diamond = false }) {
    ctx.save()
    if (halo) {
      const r = pulse ? 17 + Math.sin(this.time * 5) * 3 : 17
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.strokeStyle = halo
      ctx.globalAlpha = 0.55
      ctx.lineWidth = 1.6
      ctx.stroke()
      ctx.globalAlpha = 1
    }

    if (diamond) {
      ctx.translate(x, y)
      ctx.rotate(Math.PI / 4)
      ctx.fillStyle = '#102428'
      ctx.strokeStyle = color
      ctx.lineWidth = 2
      ctx.fillRect(-11, -11, 22, 22)
      ctx.strokeRect(-11, -11, 22, 22)
      ctx.rotate(-Math.PI / 4)
      ctx.translate(-x, -y)
    } else {
      ctx.beginPath()
      ctx.arc(x, y, 13, 0, Math.PI * 2)
      ctx.fillStyle = '#17110f'
      ctx.strokeStyle = color
      ctx.lineWidth = 2.2
      ctx.fill()
      ctx.stroke()
    }

    ctx.fillStyle = color
    ctx.font = 'bold 9.5px monospace'
    ctx.textAlign = 'center'
    ctx.fillText(monogram, x, y + 3.5)

    // Brass nameplate below token
    ctx.fillStyle = 'rgba(13, 9, 8, 0.85)'
    const w = Math.max(36, label.length * 6.5 + 8)
    ctx.fillRect(x - w / 2, y + 15, w, 13)
    ctx.fillStyle = '#efe6d5'
    ctx.font = '10px Trebuchet MS, sans-serif'
    ctx.fillText(label, x, y + 24.5)
    ctx.textAlign = 'left'
    ctx.restore()
  }

  drawCompass(ctx, cx, cy) {
    ctx.save()
    ctx.strokeStyle = 'rgba(217, 180, 108, 0.25)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(cx, cy, 20, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(cx, cy - 26)
    ctx.lineTo(cx, cy + 26)
    ctx.moveTo(cx - 26, cy)
    ctx.lineTo(cx + 26, cy)
    ctx.stroke()
    ctx.fillStyle = 'rgba(217, 180, 108, 0.5)'
    ctx.font = 'bold 9px Georgia, serif'
    ctx.textAlign = 'center'
    ctx.fillText('N', cx, cy - 28)
    ctx.restore()
  }
}
