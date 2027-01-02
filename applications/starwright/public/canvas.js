// High-DPI HTML5 Canvas 2D cutaway renderer for Starwright: ISV Meridian.
// Wave 2 visual upgrades: layered scaling thruster plumes + shock diamonds, dynamic hull scorch marks,
// shimmering E-War hack arcs, orbiting decoy chaff flares + off-course missiles, and animated Away-Team shuttle pod.
(function () {
  const THEME_PALETTES = {
    'nebula-blue': ['#07162b', '#0d2b4f', 'rgba(34,211,238,0.12)', 'rgba(99,102,241,0.10)'],
    'ion-violet': ['#100a24', '#261447', 'rgba(167,139,250,0.18)', 'rgba(34,211,238,0.14)'],
    'cinder-amber': ['#180e0a', '#351b10', 'rgba(245,158,11,0.16)', 'rgba(239,68,68,0.10)'],
    'crimson-void': ['#160812', '#330d1d', 'rgba(239,68,68,0.15)', 'rgba(245,158,11,0.10)'],
    'solar-gold': ['#1d1104', '#472506', 'rgba(251,191,36,0.22)', 'rgba(249,115,22,0.15)'],
    'hypergate-cyan': ['#051524', '#0b324a', 'rgba(34,211,238,0.22)', 'rgba(52,211,153,0.14)'],
  }

  const OFFICER_COLORS = {
    kael: '#f59e0b',
    voss: '#ef4444',
    nora: '#22d3ee',
    lyra: '#a78bfa',
    ewar_spoof: '#f43f5e',
  }

  const SYSTEM_TO_ROOM = {
    shields: 'Shields',
    weapons: 'Weapons',
    engines: 'Engines',
    lifeSupport: 'Medbay',
    drones: 'CargoAirlock',
  }

  const ROOM_TO_SYSTEM = {
    Shields: 'shields',
    Weapons: 'weapons',
    Engines: 'engines',
    Medbay: 'lifeSupport',
    CargoAirlock: 'drones',
  }

  class StarwrightRenderer {
    constructor(canvas) {
      this.canvas = canvas
      this.ctx = canvas.getContext('2d')
      this.state = null
      this.stars = Array.from({ length: 180 }, (_, i) => ({
        x: ((i * 73.13) % 1 + 1) % 1,
        y: ((i * 41.77) % 1 + 1) % 1,
        r: i % 5 === 0 ? 1.8 : i % 2 === 0 ? 1.1 : 0.7,
        speed: 0.004 + (i % 4) * 0.0045,
        twinkle: i * 0.9,
      }))
      this.asteroids = Array.from({ length: 14 }, (_, i) => ({
        x: (i * 0.13) % 1,
        y: ((i * 0.29) + 0.08) % 0.85,
        r: 7 + (i % 4) * 5,
        rot: i * 0.7,
        speed: 0.02 + (i % 3) * 0.015,
      }))
      this.t = 0
      this.lastNow = performance.now()
      this.seenFx = new Set()
      this.prevShields = null
      this.prevRoomIntegrity = {}
      this.shake = { mag: 0, x: 0, y: 0 }
      this.sparks = []
      this.ripples = []
      this.embers = []
      this.popups = []
      this.resize()
      window.addEventListener('resize', () => this.resize())
      this.loop = this.loop.bind(this)
      requestAnimationFrame(this.loop)
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const rect = this.canvas.getBoundingClientRect()
      this.w = Math.max(320, rect.width)
      this.h = Math.max(240, rect.height)
      this.canvas.width = Math.round(this.w * dpr)
      this.canvas.height = Math.round(this.h * dpr)
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    addShake(amount = 8) {
      this.shake.mag = Math.min(18, Math.max(this.shake.mag, amount))
    }

    spawnSparks(x, y, count = 14, color = '#fbbf24', speed = 135) {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2
        const spd = (0.35 + Math.random() * 0.9) * speed
        this.sparks.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 0.32 + Math.random() * 0.34,
          maxLife: 0.66,
          size: 1.5 + Math.random() * 2.2,
          color,
        })
      }
      if (this.sparks.length > 220) this.sparks.splice(0, this.sparks.length - 220)
    }

    spawnRipple(x, y, maxR = 72, color = '#38bdf8', width = 3) {
      this.ripples.push({ x, y, r: 8, maxR, life: 0.55, maxLife: 0.55, color, width })
      if (this.ripples.length > 32) this.ripples.shift()
    }

    spawnPopup(text, x, y, color = '#f87171', scale = 1) {
      this.popups.push({
        text,
        x: x + (Math.random() - 0.5) * 18,
        y,
        vy: -34,
        life: 1.35,
        maxLife: 1.35,
        color,
        scale,
      })
      if (this.popups.length > 28) this.popups.shift()
    }

    setState(state) {
      this.state = state
      if (!state) return
      const w = this.w || 800
      const h = this.h || 420
      const shipScale = Math.min((w * 0.56) / 480, (h * 0.68) / 270)
      const shipOx = w * 0.08
      const shipOy = (h - 240 * shipScale) * 0.52
      const enemyCx = w * 0.80
      const enemyCy = h * 0.49
      const roomPt = (roomName) => {
        const rm = state.rooms?.[roomName] || state.rooms?.Reactor || { x: 240, y: 120 }
        return { x: shipOx + rm.x * shipScale, y: shipOy + rm.y * shipScale }
      }

      // Detect shield breach transition
      const curShields = Number(state.ship?.shields ?? 0)
      if (this.prevShields !== null && this.prevShields > 0 && curShields <= 0) {
        const cx = shipOx + 240 * shipScale
        const cy = shipOy + 120 * shipScale
        this.addShake(11)
        this.spawnRipple(cx, cy, 130 * shipScale, '#f43f5e', 4)
        this.spawnPopup('SHIELD BREACH!', cx, cy - 30 * shipScale, '#fb7185', 1.15)
      }
      this.prevShields = curShields

      // Detect room repairs (+REPAIR floating popup)
      for (const [rmId, rm] of Object.entries(state.rooms || {})) {
        const prev = this.prevRoomIntegrity[rmId]
        if (typeof prev === 'number' && rm.integrity > prev + 3) {
          const pt = roomPt(rmId)
          this.spawnPopup(`+REPAIR ${rmId.toUpperCase()}`, pt.x, pt.y - 14, '#34d399', 0.95)
          this.spawnSparks(pt.x, pt.y, 7, '#34d399', 70)
        }
        this.prevRoomIntegrity[rmId] = rm.integrity
      }

      // Process newly arrived FX into screen shake, sparks, ripples & floating popups
      for (const f of state.fx || []) {
        if (this.seenFx.has(f.id)) continue
        this.seenFx.add(f.id)
        if (f.type === 'hull_hit') {
          const pt = roomPt(f.room)
          const amt = Math.max(1, Math.round(Number(f.amount) || 6))
          this.addShake(Math.min(15, 5 + amt * 0.65))
          this.spawnSparks(pt.x, pt.y, 18, '#fb923c', 155)
          this.spawnSparks(pt.x, pt.y, 10, '#f87171', 110)
          this.spawnPopup(`-${amt} HULL`, pt.x, pt.y - 14, '#f87171', 1.12)
        } else if (f.type === 'shield_hit') {
          const pt = roomPt(f.room)
          const amt = Math.max(1, Math.round(Number(f.amount) || 5))
          this.addShake(3.2)
          this.spawnRipple(pt.x, pt.y, 68 * shipScale, '#38bdf8', 3.2)
          this.spawnRipple(shipOx + 240 * shipScale, shipOy + 120 * shipScale, 125 * shipScale, 'rgba(56,189,248,0.65)', 2)
          this.spawnSparks(pt.x, pt.y, 10, '#67e8f9', 110)
          this.spawnPopup(`-${amt} SHD`, pt.x, pt.y - 12, '#38bdf8', 0.95)
        } else if (f.type === 'laser_enemy' || f.type === 'missile_enemy' || f.type === 'ion_enemy') {
          const pt = roomPt(f.room)
          const col = f.type === 'ion_enemy' ? '#a78bfa' : f.type === 'missile_enemy' ? '#fb923c' : '#f87171'
          this.spawnSparks(pt.x, pt.y, f.type === 'missile_enemy' ? 20 : 12, col, 145)
          if (f.type === 'missile_enemy') this.addShake(9)
        } else if (f.type === 'laser_player' || f.type === 'missile_player') {
          const col = f.type === 'missile_player' ? '#fbbf24' : '#22d3ee'
          this.spawnSparks(enemyCx - 10, enemyCy, f.type === 'missile_player' ? 22 : 14, col, 165)
          this.spawnRipple(enemyCx, enemyCy, 48, col, 2.5)
          const dmg = Math.round((Number(f.hullDmg) || 0) + (Number(f.shieldAbsorb) || 0))
          if (dmg > 0) this.spawnPopup(`-${dmg}`, enemyCx, enemyCy - 24, col, 1.05)
        } else if (f.type === 'ewar_hack') {
          this.spawnRipple(enemyCx, enemyCy, 76, '#c084fc', 3.2)
          this.spawnSparks(enemyCx, enemyCy, 14, '#c084fc', 115)
          this.spawnPopup('HACKED!', enemyCx, enemyCy - 30, '#e879f9', 1.12)
        } else if (f.type === 'enemy_ewar_jam') {
          const pt = roomPt('Bridge')
          this.addShake(5.5)
          this.spawnRipple(pt.x, pt.y, 82 * shipScale, '#f43f5e', 3)
          this.spawnPopup('E-WAR JAM!', pt.x, pt.y - 20, '#fb7185', 1.05)
        } else if (f.type === 'ewar_counterjam') {
          const pt = roomPt('Bridge')
          this.spawnRipple(pt.x, pt.y, 88 * shipScale, '#22d3ee', 3)
          this.spawnPopup('BUS SCRUBBED!', pt.x, pt.y - 20, '#67e8f9', 1.0)
        } else if (f.type === 'breaker_trip') {
          const pt = roomPt(f.room)
          this.addShake(7.5)
          this.spawnSparks(pt.x, pt.y, 18, '#fde047', 130)
          this.spawnPopup('BREAKER TRIP!', pt.x, pt.y - 18, '#facc15', 1.05)
        } else if (f.type === 'breaker_reset' || f.type === 'cool_burst') {
          const pt = roomPt(f.room || 'Reactor')
          this.spawnRipple(pt.x, pt.y, 58 * shipScale, '#34d399', 2.4)
          this.spawnPopup(f.type === 'cool_burst' ? 'COOLED!' : '+ONLINE', pt.x, pt.y - 16, '#34d399', 0.95)
        } else if (f.type === 'enemy_explode') {
          this.addShake(14)
          this.spawnSparks(enemyCx, enemyCy, 42, '#fb923c', 220)
          this.spawnSparks(enemyCx, enemyCy, 24, '#fef08a', 170)
          this.spawnRipple(enemyCx, enemyCy, 118, '#fbbf24', 4)
          this.spawnPopup('TARGET DESTROYED!', enemyCx, enemyCy - 36, '#fde047', 1.2)
        } else if (f.type === 'solar_flare') {
          this.addShake(6.5)
          this.spawnPopup('SOLAR FLARE!', w * 0.5, h * 0.22, '#fbbf24', 1.1)
        }
      }
      if (this.seenFx.size > 240) {
        this.seenFx = new Set((state.fx || []).map((f) => f.id))
      }
    }

    stepParticles(dt, s, geom) {
      // Decay hull-hit screen shake
      if (this.shake.mag > 0.15) {
        this.shake.mag = Math.max(0, this.shake.mag - dt * 26)
        this.shake.x = (Math.random() - 0.5) * 2 * this.shake.mag
        this.shake.y = (Math.random() - 0.5) * 2 * this.shake.mag
      } else {
        this.shake.mag = 0
        this.shake.x = 0
        this.shake.y = 0
      }

      // Emit continuous glowing embers in burning rooms
      if (s && geom) {
        for (const rm of Object.values(s.rooms || {})) {
          if ((rm.fire || 0) > 4 && Math.random() < Math.min(0.65, (rm.fire / 100) * 0.65 + 0.12)) {
            const rx = geom.shipOx + (rm.x + (Math.random() - 0.5) * (rm.w || 46) * 0.7) * geom.shipScale
            const ry = geom.shipOy + (rm.y + (Math.random() - 0.5) * (rm.h || 34) * 0.5) * geom.shipScale
            this.embers.push({
              x: rx,
              y: ry,
              vx: (Math.random() - 0.5) * 18,
              vy: -(22 + Math.random() * 34),
              life: 0.45 + Math.random() * 0.55,
              maxLife: 1.0,
              size: 1.4 + Math.random() * 2.1,
              color: Math.random() > 0.4 ? '#fb923c' : '#fde047',
            })
          }
        }
        if (this.embers.length > 160) this.embers.splice(0, this.embers.length - 160)
      }

      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const p = this.sparks[i]
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.vx *= 0.94
        p.vy *= 0.94
        p.life -= dt
        if (p.life <= 0) this.sparks.splice(i, 1)
      }
      for (let i = this.embers.length - 1; i >= 0; i--) {
        const e = this.embers[i]
        e.x += (e.vx + Math.sin(this.t * 9 + i) * 10) * dt
        e.y += e.vy * dt
        e.life -= dt
        if (e.life <= 0) this.embers.splice(i, 1)
      }
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const r = this.ripples[i]
        r.life -= dt
        const prog = 1 - Math.max(0, r.life / r.maxLife)
        r.r = 8 + (r.maxR - 8) * (1 - (1 - prog) * (1 - prog))
        if (r.life <= 0) this.ripples.splice(i, 1)
      }
      for (let i = this.popups.length - 1; i >= 0; i--) {
        const pop = this.popups[i]
        pop.y += pop.vy * dt
        pop.vy *= 0.96
        pop.life -= dt
        if (pop.life <= 0) this.popups.splice(i, 1)
      }
    }

    drawParticlesAndPopups(ctx) {
      // Shield & E-War impact ripples
      for (const r of this.ripples) {
        const a = Math.max(0, r.life / r.maxLife)
        ctx.save()
        ctx.globalAlpha = a * 0.85
        ctx.strokeStyle = r.color
        ctx.lineWidth = r.width * (0.4 + a * 0.6)
        ctx.shadowColor = r.color
        ctx.shadowBlur = 12
        ctx.beginPath()
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }

      // Room fire embers
      for (const e of this.embers) {
        const a = Math.max(0, e.life / e.maxLife)
        ctx.save()
        ctx.globalAlpha = a * 0.9
        ctx.fillStyle = e.color
        ctx.shadowColor = '#f97316'
        ctx.shadowBlur = 7
        ctx.beginPath()
        ctx.arc(e.x, e.y, e.size, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }

      // Laser / missile spark bursts
      for (const p of this.sparks) {
        const a = Math.max(0, p.life / p.maxLife)
        ctx.save()
        ctx.globalAlpha = a
        ctx.strokeStyle = p.color
        ctx.lineWidth = p.size
        ctx.lineCap = 'round'
        ctx.shadowColor = p.color
        ctx.shadowBlur = 8
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045)
        ctx.stroke()
        ctx.restore()
      }

      // Floating combat & system popups
      for (const pop of this.popups) {
        const a = Math.min(1, (pop.life / pop.maxLife) * 1.6)
        ctx.save()
        ctx.globalAlpha = a
        ctx.font = `800 ${Math.round(11.5 * pop.scale)}px ui-monospace, Menlo, monospace`
        ctx.textAlign = 'center'
        ctx.fillStyle = 'rgba(4, 10, 20, 0.85)'
        ctx.fillText(pop.text, pop.x + 1, pop.y + 1)
        ctx.fillStyle = pop.color
        ctx.shadowColor = pop.color
        ctx.shadowBlur = 8
        ctx.fillText(pop.text, pop.x, pop.y)
        ctx.restore()
      }
    }

    loop(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastNow) / 1000))
      this.lastNow = now
      this.t = now * 0.001
      this.render(dt)
      requestAnimationFrame(this.loop)
    }

    render(dt = 0.016) {
      const ctx = this.ctx
      const w = this.w
      const h = this.h
      const s = this.state
      const theme = s?.sector?.theme || 'nebula-blue'
      const pal = THEME_PALETTES[theme] || THEME_PALETTES['nebula-blue']

      const shipScale = Math.min((w * 0.56) / 480, (h * 0.68) / 270)
      const shipOx = w * 0.08
      const shipOy = (h - 240 * shipScale) * 0.52
      const enemyCx = w * 0.80
      const enemyCy = h * 0.49
      this.stepParticles(dt, s, { shipOx, shipOy, shipScale })

      // 1. Deep space gradient + nebula clouds
      const bg = ctx.createLinearGradient(0, 0, w, h)
      bg.addColorStop(0, pal[0])
      bg.addColorStop(1, pal[1])
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, w, h)

      ctx.save()
      if (this.shake.mag > 0.1) ctx.translate(this.shake.x, this.shake.y)

      this.drawNebula(ctx, w, h, pal[2], pal[3])
      const engFactor = 1 + (s?.power?.allocation?.engines || 1) * 0.22
      this.drawStars(ctx, w, h, (s?.ship?.evading ? 2.5 : 1) * engFactor)
      this.drawBackdropAnomaly(ctx, w, h, s)

      if (!s) {
        ctx.restore()
        return
      }

      // 2. Draw ISV Meridian cutaway
      ctx.save()
      ctx.translate(shipOx, shipOy)
      ctx.scale(shipScale, shipScale)
      this.drawMeridian(ctx, s)
      ctx.restore()

      // 3. Draw enemy / derelict / trader ship
      if (s.enemy?.alive) {
        this.drawEnemyShip(ctx, enemyCx, enemyCy, Math.min(w, h) * 0.14, s.enemy)
      }

      // 4. Active decoy chaff flares orbiting Meridian
      if (s.ship.decoyActive) {
        this.drawDecoyFlares(ctx, shipOx + 240 * shipScale, shipOy + 120 * shipScale, shipScale)
      }

      // 5. Shimmering E-War hack arcs while enemy is hacked
      if (s.enemy?.alive && s.enemy.hackTicks > 0 && s.enemy.hackedSystem) {
        this.drawEwarHackArcs(ctx, {
          fromX: shipOx + 375 * shipScale,
          fromY: shipOy + 120 * shipScale,
          toX: enemyCx,
          toY: enemyCy,
          system: s.enemy.hackedSystem,
          size: Math.min(w, h) * 0.15,
        })
      }

      // 5b. Adversarial Enemy E-War crimson jamming static hitting Meridian's CAN-bus
      if (s.ewar?.jammed) {
        this.drawEnemyJammingOverlay(ctx, {
          fromX: s.enemy?.alive ? enemyCx - 20 : w * 0.85,
          fromY: s.enemy?.alive ? enemyCy : h * 0.48,
          toX: shipOx + 345 * shipScale,
          toY: shipOy + 120 * shipScale,
          shipOx,
          shipOy,
          shipScale,
          source: s.ewar.jamSource || 'HOSTILE E-WAR',
        })
      }

      // 6. Animated Away-Team Boarding Shuttle Pod
      if (s.ship.awayTeam?.active) {
        this.drawAwayTeamPod(ctx, s.ship.awayTeam, {
          startX: shipOx + 135 * shipScale,
          startY: shipOy + 206 * shipScale,
          endX: enemyCx - 26,
          endY: enemyCy + 24,
        })
      }

      // 7. Draw transient FX (beams, missiles, decoyed missiles, explosions, flares, jump flash)
      this.drawFx(ctx, s, { shipOx, shipOy, shipScale, enemyCx, enemyCy, w, h })
      // 7b. Draw ripples, fire embers, spark bursts, and floating combat/system popups
      this.drawParticlesAndPopups(ctx)

      ctx.restore()

      // 8. Enhanced Red Alert pulsing vignette (triggers on redAlert or critical hull < 40)
      const criticalHull = (s.ship?.hull ?? 100) < 40
      if (s.ship.redAlert || criticalHull) {
        const amp = criticalHull ? 0.18 : 0.13
        const pulse = amp + amp * 0.85 * Math.sin(this.t * (criticalHull ? 8.5 : 6.2))
        const rad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.26, w / 2, h / 2, Math.max(w, h) * 0.7)
        rad.addColorStop(0, 'rgba(239,68,68,0)')
        rad.addColorStop(0.7, `rgba(185,28,28,${(pulse * 0.42).toFixed(3)})`)
        rad.addColorStop(1, `rgba(239,68,68,${pulse.toFixed(3)})`)
        ctx.fillStyle = rad
        ctx.fillRect(0, 0, w, h)
        ctx.strokeStyle = `rgba(248,113,113,${(pulse * 1.4).toFixed(3)})`
        ctx.lineWidth = 3
        ctx.strokeRect(1.5, 1.5, w - 3, h - 3)
      }
    }

    drawNebula(ctx, w, h, c1, c2) {
      const drift = Math.sin(this.t * 0.15) * 28
      const g1 = ctx.createRadialGradient(w * 0.28 + drift, h * 0.35, 10, w * 0.28 + drift, h * 0.35, w * 0.42)
      g1.addColorStop(0, c1)
      g1.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g1
      ctx.fillRect(0, 0, w, h)

      const g2 = ctx.createRadialGradient(w * 0.76 - drift, h * 0.65, 10, w * 0.76 - drift, h * 0.65, w * 0.38)
      g2.addColorStop(0, c2)
      g2.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g2
      ctx.fillRect(0, 0, w, h)
    }

    drawStars(ctx, w, h, mult) {
      for (const st of this.stars) {
        const x = ((st.x - this.t * st.speed * mult) % 1 + 1) % 1
        const alpha = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(this.t * 2.2 + st.twinkle))
        ctx.fillStyle = `rgba(218,238,255,${alpha.toFixed(2)})`
        ctx.beginPath()
        ctx.arc(x * w, st.y * h, st.r, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    drawBackdropAnomaly(ctx, w, h, s) {
      const hz = s?.sector?.hazard
      if (hz === 'solar_flare') {
        const sx = w * 0.96
        const sy = h * 0.14
        const r = Math.min(w, h) * (0.20 + (s.hazardState?.warning ? 0.03 * Math.sin(this.t * 10) : 0))
        const g = ctx.createRadialGradient(sx, sy, r * 0.2, sx, sy, r * 2.1)
        g.addColorStop(0, 'rgba(254,240,138,0.95)')
        g.addColorStop(0.35, 'rgba(249,115,22,0.55)')
        g.addColorStop(1, 'rgba(249,115,22,0)')
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(sx, sy, r * 2.1, 0, Math.PI * 2)
        ctx.fill()
      } else if (hz === 'asteroids') {
        ctx.save()
        for (const a of this.asteroids) {
          const ax = ((a.x - this.t * a.speed) % 1 + 1) % 1 * w
          const ay = a.y * h
          ctx.save()
          ctx.translate(ax, ay)
          ctx.rotate(a.rot + this.t * 0.5)
          ctx.fillStyle = '#3f352f'
          ctx.strokeStyle = '#6b5a4e'
          ctx.lineWidth = 1.2
          ctx.beginPath()
          for (let k = 0; k < 6; k++) {
            const ang = (k / 6) * Math.PI * 2
            const rad = a.r * (k % 2 === 0 ? 1 : 0.72)
            if (k === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad)
            else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad)
          }
          ctx.closePath()
          ctx.fill()
          ctx.stroke()
          ctx.restore()
        }
        ctx.restore()
      } else if (hz === 'hypergate_surge') {
        const gx = w * 0.87
        const gy = h * 0.50
        const r = Math.min(w, h) * 0.26
        ctx.save()
        ctx.translate(gx, gy)
        ctx.strokeStyle = 'rgba(34,211,238,0.65)'
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.arc(0, 0, r, 0, Math.PI * 2)
        ctx.stroke()
        ctx.rotate(this.t * 0.7)
        ctx.strokeStyle = 'rgba(245,158,11,0.75)'
        ctx.setLineDash([14, 10])
        ctx.lineWidth = 2.5
        ctx.beginPath()
        ctx.arc(0, 0, r * 0.84, 0, Math.PI * 2)
        ctx.stroke()
        ctx.setLineDash([])
        const vortex = ctx.createRadialGradient(0, 0, 4, 0, 0, r * 0.8)
        vortex.addColorStop(0, 'rgba(165,243,252,0.55)')
        vortex.addColorStop(0.6, 'rgba(14,165,233,0.18)')
        vortex.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = vortex
        ctx.beginPath()
        ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      } else if (hz === 'ion_storm') {
        ctx.strokeStyle = `rgba(167,139,250,${(0.18 + 0.14 * Math.sin(this.t * 7)).toFixed(2)})`
        ctx.lineWidth = 1.5
        for (let i = 0; i < 3; i++) {
          ctx.beginPath()
          let px = w * (0.2 + i * 0.28)
          let py = h * 0.12
          ctx.moveTo(px, py)
          for (let seg = 1; seg <= 6; seg++) {
            px += Math.sin(this.t * 9 + i * 3 + seg) * 26
            py += h * 0.13
            ctx.lineTo(px, py)
          }
          ctx.stroke()
        }
      }
    }

    drawMeridian(ctx, s) {
      const evadeY = s.ship.evading ? Math.sin(this.t * 15) * 6 : Math.sin(this.t * 1.4) * 1.8
      ctx.save()
      ctx.translate(0, evadeY)

      // 1. Layered glowing thruster plumes scaling with Engine power + Mach shock diamonds!
      const engPower = s.power.allocation.engines || 0
      if (engPower > 0) {
        const jumpSurge = s.ship.jumpCharge >= 90 ? 18 : 0
        const plumeLen = 30 + engPower * 22 + (s.ship.evading ? 32 : 0) + jumpSurge + Math.sin(this.t * 32) * 7
        const plumeHalf = 8 + engPower * 1.6
        for (const ey of [96, 144]) {
          // Outer ionized plasma halo
          const outer = ctx.createLinearGradient(22, ey, 16 - plumeLen * 1.18, ey)
          outer.addColorStop(0, s.ship.evading ? 'rgba(196,181,253,0.7)' : 'rgba(56,189,248,0.65)')
          outer.addColorStop(0.5, 'rgba(34,211,238,0.28)')
          outer.addColorStop(1, 'rgba(34,211,238,0)')
          ctx.fillStyle = outer
          ctx.beginPath()
          ctx.moveTo(22, ey - plumeHalf * 1.35)
          ctx.lineTo(16 - plumeLen * 1.18, ey)
          ctx.lineTo(22, ey + plumeHalf * 1.35)
          ctx.closePath()
          ctx.fill()

          // Bright white-hot inner plasma core
          const inner = ctx.createLinearGradient(22, ey, 18 - plumeLen * 0.72, ey)
          inner.addColorStop(0, 'rgba(255,255,255,0.98)')
          inner.addColorStop(0.45, 'rgba(165,243,252,0.85)')
          inner.addColorStop(1, 'rgba(34,211,238,0)')
          ctx.fillStyle = inner
          ctx.beginPath()
          ctx.moveTo(22, ey - plumeHalf * 0.58)
          ctx.lineTo(18 - plumeLen * 0.72, ey)
          ctx.lineTo(22, ey + plumeHalf * 0.58)
          ctx.closePath()
          ctx.fill()

          // Shimmering Mach shock diamonds inside exhaust
          const diamondCount = Math.min(4, engPower)
          for (let d = 0; d < diamondCount; d++) {
            const dx = 12 - d * (plumeLen * 0.19) - ((this.t * 55) % 10)
            const dr = Math.max(2, 5.2 - d * 0.9)
            ctx.fillStyle = `rgba(224,242,254,${(0.75 - d * 0.14).toFixed(2)})`
            ctx.beginPath()
            ctx.moveTo(dx + dr * 1.4, ey)
            ctx.lineTo(dx, ey - dr * 0.6)
            ctx.lineTo(dx - dr * 1.4, ey)
            ctx.lineTo(dx, ey + dr * 0.6)
            ctx.closePath()
            ctx.fill()
          }

          // Trailing exhaust sparks
          for (let sp = 0; sp < engPower + 1; sp++) {
            const prog = ((this.t * (1.8 + sp * 0.35) + sp * 0.27 + (ey > 120 ? 0.5 : 0)) % 1)
            const sx = 18 - prog * (plumeLen * 1.25)
            const sy = ey + Math.sin(this.t * 12 + sp * 4) * (plumeHalf * 0.65 * prog)
            ctx.fillStyle = `rgba(165,243,252,${(1 - prog).toFixed(2)})`
            ctx.beginPath()
            ctx.arc(sx, sy, 1.5, 0, Math.PI * 2)
            ctx.fill()
          }
        }
      }

      // 2. Outer armored starship hull silhouette
      const hullGrad = ctx.createLinearGradient(0, 18, 0, 224)
      hullGrad.addColorStop(0, '#1e3552')
      hullGrad.addColorStop(0.5, '#122238')
      hullGrad.addColorStop(1, '#0b1626')
      ctx.fillStyle = hullGrad
      ctx.strokeStyle = '#3d638e'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.moveTo(436, 120)
      ctx.lineTo(395, 82)
      ctx.lineTo(310, 46)
      ctx.lineTo(185, 22)
      ctx.lineTo(84, 34)
      ctx.lineTo(24, 68)
      ctx.lineTo(16, 102)
      ctx.lineTo(26, 120)
      ctx.lineTo(16, 138)
      ctx.lineTo(24, 172)
      ctx.lineTo(84, 206)
      ctx.lineTo(185, 218)
      ctx.lineTo(310, 194)
      ctx.lineTo(395, 158)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()

      // Dorsal & ventral weapon hardpoints
      ctx.fillStyle = '#334e6f'
      ctx.fillRect(306, 40, 26, 8)
      ctx.fillRect(306, 192, 26, 8)
      if (s.ship.laserCharge >= 90) {
        ctx.fillStyle = '#22d3ee'
        ctx.fillRect(328, 41, 7, 6)
        ctx.fillRect(328, 193, 7, 6)
      }

      // Dynamic outer-hull scorch marks scaling with overall hull damage
      const hullLoss = Math.max(0, 100 - s.ship.hull)
      if (hullLoss > 8) {
        const decals = [
          { x: 350, y: 74, r: 16 },
          { x: 265, y: 196, r: 18 },
          { x: 112, y: 58, r: 15 },
          { x: 205, y: 38, r: 14 },
          { x: 86, y: 174, r: 17 },
        ]
        const count = Math.min(decals.length, Math.ceil(hullLoss / 18))
        for (let i = 0; i < count; i++) {
          const d = decals[i]
          const g = ctx.createRadialGradient(d.x, d.y, 1, d.x, d.y, d.r)
          g.addColorStop(0, 'rgba(15, 10, 8, 0.85)')
          g.addColorStop(0.55, 'rgba(67, 20, 7, 0.45)')
          g.addColorStop(1, 'rgba(0, 0, 0, 0)')
          ctx.fillStyle = g
          ctx.beginPath()
          ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2)
          ctx.fill()
        }
      }

      // 3. Glowing amber power conduits from Reactor to powered rooms + crackling amber-red Tripped Breaker Arcs
      const reactor = s.rooms.Reactor
      const breakers = s.circuits?.breakers || {}
      const conduits = [
        { sys: 'shields', room: 'Shields', bars: s.power.allocation.shields },
        { sys: 'weapons', room: 'Weapons', bars: s.power.allocation.weapons },
        { sys: 'engines', room: 'Engines', bars: s.power.allocation.engines },
        { sys: 'lifeSupport', room: 'Medbay', bars: s.power.allocation.lifeSupport },
        { sys: 'drones', room: 'CargoAirlock', bars: s.power.allocation.drones },
      ]
      for (const c of conduits) {
        const dest = s.rooms[c.room]
        if (!dest) continue
        const tripped = Boolean(breakers[c.sys]?.tripped)
        if (tripped) {
          // Darkened severed conduit + crackling amber-red electrical fault arcs!
          const midX = (reactor.x + dest.x) * 0.5
          const midY = (reactor.y + dest.y) * 0.5
          ctx.save()
          ctx.strokeStyle = 'rgba(127, 29, 29, 0.7)'
          ctx.lineWidth = 2.4
          ctx.setLineDash([5, 5])
          ctx.beginPath()
          ctx.moveTo(reactor.x, reactor.y)
          ctx.lineTo(dest.x, dest.y)
          ctx.stroke()
          ctx.setLineDash([])

          // Crackling amber-red jagged fault arc jumping across the tripped breaker junction
          for (let strand = 0; strand < 2; strand++) {
            ctx.strokeStyle = strand === 0 ? 'rgba(239, 68, 68, 0.95)' : 'rgba(251, 191, 36, 0.92)'
            ctx.lineWidth = strand === 0 ? 2.2 : 1.4
            ctx.shadowColor = strand === 0 ? '#ef4444' : '#f59e0b'
            ctx.shadowBlur = 10
            ctx.beginPath()
            const ax0 = reactor.x + (dest.x - reactor.x) * 0.28
            const ay0 = reactor.y + (dest.y - reactor.y) * 0.28
            const ax1 = reactor.x + (dest.x - reactor.x) * 0.82
            const ay1 = reactor.y + (dest.y - reactor.y) * 0.82
            ctx.moveTo(ax0, ay0)
            for (let seg = 1; seg <= 5; seg++) {
              const u = seg / 6
              const jx = ax0 + (ax1 - ax0) * u + Math.sin(this.t * 42 + seg * 3.7 + strand * 5 + dest.x) * 7.5
              const jy = ay0 + (ay1 - ay0) * u + Math.cos(this.t * 38 + seg * 4.3 + strand * 3 + dest.y) * 7.5
              ctx.lineTo(jx, jy)
            }
            ctx.lineTo(ax1, ay1)
            ctx.stroke()
          }
          // Sparking amber-red node at breaker trip point
          const spRad = 3.2 + Math.abs(Math.sin(this.t * 28 + dest.y)) * 3.5
          ctx.fillStyle = '#fde047'
          ctx.beginPath()
          ctx.arc(midX, midY, spRad, 0, Math.PI * 2)
          ctx.fill()
          ctx.restore()
        } else {
          ctx.strokeStyle = c.bars > 0 ? 'rgba(245,158,11,0.45)' : 'rgba(51,75,105,0.35)'
          ctx.lineWidth = c.bars > 0 ? 3 + c.bars * 0.5 : 2
          ctx.beginPath()
          ctx.moveTo(reactor.x, reactor.y)
          ctx.lineTo(dest.x, dest.y)
          ctx.stroke()
          if (c.bars > 0) {
            const p = (this.t * (0.9 + c.bars * 0.25)) % 1
            const px = reactor.x + (dest.x - reactor.x) * p
            const py = reactor.y + (dest.y - reactor.y) * p
            ctx.fillStyle = '#fde68a'
            ctx.beginPath()
            ctx.arc(px, py, 2.8, 0, Math.PI * 2)
            ctx.fill()
          }
        }
      }

      // 3b. Dashed Cyan Emergency Bypass Conduits rerouting power from intact subsystems to tripped subsystems!
      const bypasses = s.circuits?.bypasses || []
      for (const b of bypasses) {
        const fromRoom = s.rooms[SYSTEM_TO_ROOM[b.from]]
        const toRoom = s.rooms[SYSTEM_TO_ROOM[b.to]]
        if (!fromRoom || !toRoom) continue
        const ctrlX = (fromRoom.x + toRoom.x) * 0.5 + (fromRoom.y > toRoom.y ? -22 : 22)
        const ctrlY = (fromRoom.y + toRoom.y) * 0.5 + (fromRoom.x > toRoom.x ? 22 : -22)
        ctx.save()
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.92)'
        ctx.lineWidth = 3
        ctx.shadowColor = '#22d3ee'
        ctx.shadowBlur = 10
        ctx.setLineDash([7, 5])
        ctx.lineDashOffset = -(this.t * 36)
        ctx.beginPath()
        ctx.moveTo(fromRoom.x, fromRoom.y)
        ctx.quadraticCurveTo(ctrlX, ctrlY, toRoom.x, toRoom.y)
        ctx.stroke()
        ctx.setLineDash([])

        // Flowing cyan current pulses along the emergency bypass curve
        for (let k = 0; k < 2; k++) {
          const u = (this.t * 0.9 + k * 0.5) % 1
          const inv = 1 - u
          const bx = inv * inv * fromRoom.x + 2 * inv * u * ctrlX + u * u * toRoom.x
          const by = inv * inv * fromRoom.y + 2 * inv * u * ctrlY + u * u * toRoom.y
          ctx.fillStyle = '#cffafe'
          ctx.beginPath()
          ctx.arc(bx, by, 3.2, 0, Math.PI * 2)
          ctx.fill()
        }

        const labelX = 0.25 * fromRoom.x + 0.5 * ctrlX + 0.25 * toRoom.x
        const labelY = 0.25 * fromRoom.y + 0.5 * ctrlY + 0.25 * toRoom.y
        ctx.shadowBlur = 0
        ctx.fillStyle = '#67e8f9'
        ctx.font = '800 7.5px monospace'
        ctx.textAlign = 'center'
        ctx.fillText('⚡BYPASS', labelX, labelY - 4)
        ctx.restore()
      }

      // 4. Draw each of the 7 compartments
      for (const room of Object.values(s.rooms)) {
        this.drawRoom(ctx, room, s)
      }

      // 4b. Live Tinker auto-coding synthesis ring over any officer actively synthesizing code
      const liveOffs = s.liveCoding?.officers || {}
      for (const room of Object.values(s.rooms)) {
        const oid = room.crewOfficer
        if (!oid) continue
        const codingActive = Boolean(liveOffs[oid]?.active || s.officers?.[oid]?.rewriting)
        if (!codingActive) continue
        ctx.save()
        ctx.translate(room.x, room.y)
        ctx.rotate(this.t * 3.2)
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)'
        ctx.lineWidth = 2
        ctx.setLineDash([7, 5])
        ctx.beginPath()
        ctx.ellipse(0, 0, room.w * 0.62, room.h * 0.68, 0, 0, Math.PI * 2)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.restore()

        ctx.fillStyle = '#fef08a'
        ctx.font = '800 8px monospace'
        ctx.textAlign = 'center'
        ctx.fillText('⟳ TINKER SYNTH', room.x, room.y - room.h / 2 - 5)
      }

      // 5. Draw autonomous repair drones
      for (const d of s.drones) {
        ctx.save()
        ctx.translate(d.x, d.y)
        ctx.fillStyle = d.mode === 'unpowered' ? '#475569' : '#22d3ee'
        ctx.strokeStyle = '#e0f2fe'
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.arc(0, 0, 5.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
        if (d.spark > 0 || d.mode === 'repair' || d.mode === 'extinguish') {
          for (let k = 0; k < 5; k++) {
            const ang = this.t * 16 + k * 1.3
            ctx.strokeStyle = d.mode === 'extinguish' ? '#67e8f9' : '#fde047'
            ctx.beginPath()
            ctx.moveTo(0, 0)
            ctx.lineTo(Math.cos(ang) * 10, Math.sin(ang) * 10)
            ctx.stroke()
          }
        }
        ctx.restore()
      }

      // 6. Hexagonal cyan Shield Dome wrapping Meridian
      if (s.ship.shields > 0 && s.ship.maxShields > 0) {
        const ratio = s.ship.shields / s.ship.maxShields
        const hitBoost = s.fx.some((f) => f.type === 'shield_hit') ? 0.35 : 0
        const alpha = Math.min(0.85, 0.14 + ratio * 0.34 + hitBoost)
        ctx.save()
        ctx.strokeStyle = `rgba(34,211,238,${alpha.toFixed(2)})`
        ctx.lineWidth = 2.5 + hitBoost * 4
        ctx.beginPath()
        ctx.ellipse(226, 120, 224, 118, 0, 0, Math.PI * 2)
        ctx.stroke()

        const shieldGlow = ctx.createRadialGradient(226, 120, 140, 226, 120, 226)
        shieldGlow.addColorStop(0, 'rgba(34,211,238,0)')
        shieldGlow.addColorStop(1, `rgba(34,211,238,${(alpha * 0.28).toFixed(3)})`)
        ctx.fillStyle = shieldGlow
        ctx.beginPath()
        ctx.ellipse(226, 120, 224, 118, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }

      ctx.restore()
    }

    drawRoom(ctx, r, s) {
      const x = r.x - r.w / 2
      const y = r.y - r.h / 2

      const sysKey = ROOM_TO_SYSTEM[r.id]
      const breaker = sysKey ? s.circuits?.breakers?.[sysKey] : null
      const isTripped = Boolean(breaker?.tripped)
      const isBypassed = Boolean(isTripped && breaker?.bypassedBy)

      let fill = '#0b182a'
      if (r.fire > 10) fill = `rgba(124, 45, 18, ${(0.35 + (r.fire / 100) * 0.45).toFixed(2)})`
      else if (isTripped && !isBypassed) fill = 'rgba(69, 10, 10, 0.72)'
      else if (r.vented || r.o2 < 30) fill = 'rgba(30, 27, 75, 0.72)'
      else if (r.integrity < 60) fill = 'rgba(69, 26, 3, 0.5)'

      ctx.fillStyle = fill
      ctx.strokeStyle = r.doorLocked
        ? '#f43f5e'
        : isBypassed
          ? '#22d3ee'
          : isTripped
            ? (Math.sin(this.t * 14) > 0 ? '#ef4444' : '#f59e0b')
            : r.sealed
              ? '#f59e0b'
              : r.fire > 20
                ? '#ef4444'
                : '#2d517a'
      ctx.lineWidth = r.doorLocked || isTripped || r.sealed ? 2.4 : 1.5
      ctx.beginPath()
      ctx.roundRect(x, y, r.w, r.h, 6)
      ctx.fill()
      ctx.stroke()

      if (isTripped) {
        ctx.save()
        ctx.fillStyle = isBypassed ? '#67e8f9' : '#fca5a5'
        ctx.font = '800 7.5px monospace'
        ctx.textAlign = 'center'
        ctx.fillText(isBypassed ? '⚡BYPASS OK' : '⚡BREAKER TRIP', r.x, y + r.h - 10)
        ctx.restore()
      }

      if (r.doorLocked) {
        ctx.save()
        ctx.fillStyle = '#fda4af'
        ctx.font = '800 7.5px monospace'
        ctx.textAlign = 'center'
        ctx.fillText('🔒 E-WAR LOCK', r.x, y - 3)
        ctx.restore()
      }

      // Dynamic room-level scorch decals & jagged hull cracks
      const scorchLevel = Math.max(r.scorch || 0, Math.max(0, 90 - r.integrity))
      if (scorchLevel > 10) {
        const a = Math.min(0.7, scorchLevel / 110)
        const sg = ctx.createRadialGradient(r.x + 8, r.y + 4, 2, r.x + 8, r.y + 4, r.w * 0.34)
        sg.addColorStop(0, `rgba(10, 6, 4, ${a.toFixed(2)})`)
        sg.addColorStop(0.6, `rgba(124, 45, 18, ${(a * 0.45).toFixed(2)})`)
        sg.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = sg
        ctx.beginPath()
        ctx.arc(r.x + 8, r.y + 4, r.w * 0.34, 0, Math.PI * 2)
        ctx.fill()

        ctx.strokeStyle = `rgba(249, 115, 22, ${(a * 0.55).toFixed(2)})`
        ctx.lineWidth = 1.1
        ctx.beginPath()
        ctx.moveTo(r.x - 4, r.y + 2)
        ctx.lineTo(r.x + 4, r.y + 7)
        ctx.lineTo(r.x + 12, r.y + 1)
        ctx.stroke()
      }

      if (r.id === 'Reactor') {
        ctx.save()
        ctx.translate(r.x, r.y + 2)
        ctx.rotate(this.t * (s.ship.overchargeTicks > 0 ? 5.5 : 1.8))
        ctx.strokeStyle = s.ship.overchargeTicks > 0 ? '#fde047' : '#f59e0b'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(0, 0, 14, 0, Math.PI * 1.4)
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(0, 0, 8, Math.PI, Math.PI * 2.5)
        ctx.stroke()
        ctx.fillStyle = s.ship.overchargeTicks > 0 ? '#fef08a' : '#fbbf24'
        ctx.beginPath()
        ctx.arc(0, 0, 4, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()

        const temp = Math.round(s.ship.reactorTemp ?? 42)
        ctx.fillStyle = temp >= 85 ? '#f87171' : temp >= 65 ? '#fde047' : '#94a3b8'
        ctx.font = '700 8px monospace'
        ctx.textAlign = 'right'
        ctx.fillText(`${temp}°C`, x + r.w - 4, y + r.h - 12)
      }

      ctx.fillStyle = '#dbeafe'
      ctx.font = '700 9px system-ui, sans-serif'
      ctx.textAlign = 'left'
      ctx.fillText(r.id.toUpperCase(), x + 5, y + 11)

      ctx.fillStyle = r.o2 < 30 ? '#f87171' : '#67e8f9'
      ctx.font = '600 8px monospace'
      ctx.textAlign = 'right'
      ctx.fillText(`O2:${Math.round(r.o2)}`, x + r.w - 4, y + 11)

      ctx.fillStyle = '#13243a'
      ctx.fillRect(x + 5, y + r.h - 7, r.w - 10, 3.5)
      ctx.fillStyle = r.integrity > 65 ? '#34d399' : r.integrity > 35 ? '#f59e0b' : '#ef4444'
      ctx.fillRect(x + 5, y + r.h - 7, ((r.w - 10) * Math.max(0, r.integrity)) / 100, 3.5)

      if (r.crewPresent && r.crewOfficer) {
        const col = OFFICER_COLORS[r.crewOfficer] || '#fff'
        ctx.fillStyle = col
        ctx.beginPath()
        ctx.arc(x + 11, y + r.h - 15, 4, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#e2ecf8'
        ctx.font = '700 8px system-ui, sans-serif'
        ctx.textAlign = 'left'
        ctx.fillText(r.crewOfficer.toUpperCase(), x + 18, y + r.h - 12)
      }

      if (r.fire > 0) {
        const count = Math.max(2, Math.ceil(r.fire / 18))
        for (let i = 0; i < count; i++) {
          const fx = x + 14 + ((i * 19) % Math.max(16, r.w - 28))
          const fy = y + r.h - 14
          const fh = 8 + (r.fire / 100) * 16 + Math.sin(this.t * 16 + i * 2) * 3
          ctx.fillStyle = i % 2 === 0 ? 'rgba(249,115,22,0.88)' : 'rgba(250,204,21,0.85)'
          ctx.beginPath()
          ctx.moveTo(fx - 5, fy)
          ctx.quadraticCurveTo(fx, fy - fh * 1.3, fx + 5, fy)
          ctx.fill()
        }
      }

      if (r.breach > 0) {
        ctx.strokeStyle = '#c084fc'
        ctx.lineWidth = 1.6
        ctx.beginPath()
        ctx.moveTo(r.x - 10, r.y - 6)
        ctx.lineTo(r.x - 2, r.y + 2)
        ctx.lineTo(r.x + 8, r.y - 4)
        ctx.lineTo(r.x + 12, r.y + 8)
        ctx.stroke()
      }

      if (r.vented) {
        ctx.strokeStyle = 'rgba(165,243,252,0.7)'
        ctx.lineWidth = 1.4
        for (let k = 0; k < 4; k++) {
          const off = (this.t * 45 + k * 9) % 24
          ctx.beginPath()
          ctx.moveTo(r.x - 12 + k * 8, y + r.h + off * 0.4)
          ctx.lineTo(r.x - 12 + k * 8, y + r.h + off * 0.4 + 7)
          ctx.stroke()
        }
      }
    }

    drawEnemyShip(ctx, cx, cy, size, e) {
      const bob = Math.sin(this.t * 1.9 + 1.1) * 5
      ctx.save()
      ctx.translate(cx, cy + bob)

      const hostile = !e.ceaseFire && e.disposition === 'hostile'
      const baseColor = hostile ? '#451a1a' : e.disposition === 'friendly' ? '#12352c' : '#1e293b'
      const edgeColor = e.hackTicks > 0 ? '#e879f9' : hostile ? '#f87171' : e.disposition === 'friendly' ? '#34d399' : '#38bdf8'

      ctx.fillStyle = baseColor
      ctx.strokeStyle = edgeColor
      ctx.lineWidth = 2.2
      ctx.beginPath()
      if (e.shipClass === 'dreadnought') {
        ctx.moveTo(-size * 1.25, 0)
        ctx.lineTo(-size * 0.5, -size * 0.72)
        ctx.lineTo(size * 0.95, -size * 0.62)
        ctx.lineTo(size * 1.1, 0)
        ctx.lineTo(size * 0.95, size * 0.62)
        ctx.lineTo(-size * 0.5, size * 0.72)
      } else if (e.shipClass === 'barge' || e.shipClass === 'derelict') {
        ctx.rect(-size * 0.85, -size * 0.52, size * 1.7, size * 1.04)
      } else {
        ctx.moveTo(-size * 1.05, 0)
        ctx.lineTo(0, -size * 0.65)
        ctx.lineTo(size * 0.9, -size * 0.35)
        ctx.lineTo(size * 0.65, 0)
        ctx.lineTo(size * 0.9, size * 0.35)
        ctx.lineTo(0, size * 0.65)
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()

      ctx.fillStyle = hostile ? '#ef4444' : '#22d3ee'
      ctx.beginPath()
      ctx.arc(0, 0, size * 0.16, 0, Math.PI * 2)
      ctx.fill()

      if (e.shields > 0) {
        const a = 0.16 + 0.32 * (e.shields / Math.max(1, e.maxShields))
        ctx.strokeStyle = hostile ? `rgba(248,113,113,${a.toFixed(2)})` : `rgba(56,189,248,${a.toFixed(2)})`
        ctx.lineWidth = 2.2
        ctx.beginPath()
        ctx.ellipse(0, 0, size * 1.32, size * 0.92, 0, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.restore()
    }

    /** Orbiting countermeasure chaff flares around Meridian. */
    drawDecoyFlares(ctx, cx, cy, scale) {
      const rx = 250 * scale
      const ry = 148 * scale
      for (let i = 0; i < 3; i++) {
        const ang = this.t * 2.1 + (i * Math.PI * 2) / 3
        const fx = cx + Math.cos(ang) * rx
        const fy = cy + Math.sin(ang) * ry

        // Glowing flare bloom
        const g = ctx.createRadialGradient(fx, fy, 1, fx, fy, 20)
        g.addColorStop(0, 'rgba(255,255,255,0.95)')
        g.addColorStop(0.35, 'rgba(251,191,36,0.75)')
        g.addColorStop(1, 'rgba(251,191,36,0)')
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(fx, fy, 20, 0, Math.PI * 2)
        ctx.fill()

        // Twinkling metallic chaff cloud particles
        for (let p = 0; p < 5; p++) {
          const px = fx + Math.sin(this.t * 9 + i * 3 + p * 2.1) * 16
          const py = fy + Math.cos(this.t * 8 + i * 2 + p * 1.7) * 12
          ctx.fillStyle = p % 2 === 0 ? '#fef08a' : '#e0f2fe'
          ctx.fillRect(px, py, 2.2, 2.2)
        }
      }
    }

    /** Shimmering Electronic-Warfare lightning arcs + disruption cage around hacked enemy. */
    drawEwarHackArcs(ctx, { fromX, fromY, toX, toY, system, size }) {
      ctx.save()
      for (let strand = 0; strand < 2; strand++) {
        ctx.strokeStyle = strand === 0 ? 'rgba(232,121,249,0.85)' : 'rgba(34,211,238,0.75)'
        ctx.lineWidth = strand === 0 ? 2.2 : 1.5
        ctx.shadowColor = strand === 0 ? '#e879f9' : '#22d3ee'
        ctx.shadowBlur = 12
        ctx.beginPath()
        ctx.moveTo(fromX, fromY)
        const steps = 10
        for (let i = 1; i < steps; i++) {
          const u = i / steps
          const bx = fromX + (toX - fromX) * u
          const by = fromY + (toY - fromY) * u + Math.sin(this.t * 22 + i * 1.7 + strand * 2.4) * 14
          ctx.lineTo(bx, by)
        }
        ctx.lineTo(toX, toY)
        ctx.stroke()
      }

      // Glitching disruption ring around enemy vessel
      ctx.strokeStyle = 'rgba(232,121,249,0.72)'
      ctx.setLineDash([7, 5])
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.ellipse(toX, toY, size * 1.45, size * 1.05, 0, this.t * 2, this.t * 2 + Math.PI * 1.75)
      ctx.stroke()
      ctx.setLineDash([])

      ctx.fillStyle = '#f5d0fe'
      ctx.font = '800 10px monospace'
      ctx.textAlign = 'center'
      ctx.fillText(`⚡ HACKED: ${String(system).toUpperCase()}`, toX, toY - size * 1.18)
      ctx.restore()
    }

    /** Crimson adversarial E-War jamming arcs & static glitch overlay hitting Meridian's CAN-bus. */
    drawEnemyJammingOverlay(ctx, { fromX, fromY, toX, toY, shipOx, shipOy, shipScale, source }) {
      ctx.save()
      // Crimson interference waves from enemy to Meridian Bridge
      for (let strand = 0; strand < 2; strand++) {
        ctx.strokeStyle = strand === 0 ? 'rgba(244, 63, 94, 0.85)' : 'rgba(239, 68, 68, 0.65)'
        ctx.lineWidth = strand === 0 ? 2.2 : 1.3
        ctx.shadowColor = '#f43f5e'
        ctx.shadowBlur = 10
        ctx.beginPath()
        ctx.moveTo(fromX, fromY)
        const steps = 12
        for (let i = 1; i < steps; i++) {
          const u = i / steps
          const bx = fromX + (toX - fromX) * u
          const by = fromY + (toY - fromY) * u + Math.sin(this.t * 34 + i * 2.3 + strand * 3) * 16
          ctx.lineTo(bx, by)
        }
        ctx.lineTo(toX, toY)
        ctx.stroke()
      }

      // Crimson static glitch bars over Meridian hull
      ctx.shadowBlur = 0
      for (let k = 0; k < 5; k++) {
        const gy = shipOy + ((Math.sin(this.t * 25 + k * 7.3) * 0.5 + 0.5) * 210) * shipScale
        const gx = shipOx + (50 + ((k * 73 + Math.floor(this.t * 40)) % 280)) * shipScale
        ctx.fillStyle = k % 2 === 0 ? 'rgba(244, 63, 94, 0.42)' : 'rgba(251, 113, 133, 0.3)'
        ctx.fillRect(gx, gy, 44 * shipScale, 2.5)
      }

      ctx.fillStyle = '#fda4af'
      ctx.font = '800 10px monospace'
      ctx.textAlign = 'center'
      ctx.fillText(`⚠ CAN-BUS JAMMED (${String(source).toUpperCase()})`, shipOx + 240 * shipScale, shipOy + 12 * shipScale)
      ctx.restore()
    }

    /** Animated autonomous Away-Team shuttle pod flying from CargoAirlock to target & returning! */
    drawAwayTeamPod(ctx, at, { startX, startY, endX, endY }) {
      let u = 0
      if (at.phase === 'outbound') u = Math.min(1, at.progress / 0.36)
      else if (at.phase === 'boarding') u = 1
      else u = Math.max(0, 1 - (at.progress - 0.64) / 0.36)

      const ctrlX = (startX + endX) * 0.5
      const ctrlY = Math.max(startY, endY) + 58
      const inv = 1 - u
      const px = inv * inv * startX + 2 * inv * u * ctrlX + u * u * endX
      const py = inv * inv * startY + 2 * inv * u * ctrlY + u * u * endY

      // Dotted telemetry flight trajectory
      ctx.save()
      ctx.strokeStyle = 'rgba(52,211,153,0.42)'
      ctx.setLineDash([5, 5])
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.moveTo(startX, startY)
      ctx.quadraticCurveTo(ctrlX, ctrlY, endX, endY)
      ctx.stroke()
      ctx.setLineDash([])

      // Boarding scanner beam when docked
      if (at.phase === 'boarding') {
        const pulse = 0.45 + 0.35 * Math.sin(this.t * 14)
        ctx.strokeStyle = `rgba(52,211,153,${pulse.toFixed(2)})`
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.lineTo(endX + 26, endY - 14)
        ctx.stroke()
      }

      // Shuttle pod body
      ctx.translate(px, py)
      const angle = at.phase === 'returning' ? Math.PI : 0
      ctx.rotate(angle)
      ctx.fillStyle = at.phase === 'returning' ? '#fbbf24' : '#34d399'
      ctx.strokeStyle = '#ecfdf5'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(10, 0)
      ctx.lineTo(-7, -5.5)
      ctx.lineTo(-4, 0)
      ctx.lineTo(-7, 5.5)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()

      // Mini thruster glow
      ctx.fillStyle = '#67e8f9'
      ctx.beginPath()
      ctx.arc(-8, 0, 3 + Math.sin(this.t * 25), 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()

      ctx.fillStyle = '#a7f3d0'
      ctx.font = '700 9px monospace'
      ctx.textAlign = 'center'
      ctx.fillText(`AWAY POD · ${at.phase.toUpperCase()}`, px, py - 12)
    }

    drawFx(ctx, s, geom) {
      const { shipOx, shipOy, shipScale, enemyCx, enemyCy, w, h } = geom
      const shipFrontX = shipOx + 340 * shipScale
      const shipMidY = shipOy + 120 * shipScale

      for (const f of s.fx || []) {
        const life = Math.min(1, f.ttl / 8)
        if (f.type === 'laser_player') {
          ctx.save()
          ctx.strokeStyle = `rgba(34,211,238,${life.toFixed(2)})`
          ctx.lineWidth = 3.5
          ctx.shadowColor = '#22d3ee'
          ctx.shadowBlur = 12
          ctx.beginPath()
          ctx.moveTo(shipOx + 332 * shipScale, shipOy + 44 * shipScale)
          ctx.lineTo(enemyCx - 16, enemyCy - 10)
          ctx.moveTo(shipOx + 332 * shipScale, shipOy + 196 * shipScale)
          ctx.lineTo(enemyCx - 16, enemyCy + 10)
          ctx.stroke()
          ctx.restore()
        } else if (f.type === 'missile_player') {
          const p = 1 - Math.min(1, f.ttl / 12)
          const mx = shipFrontX + (enemyCx - shipFrontX) * p
          const my = shipMidY + (enemyCy - shipMidY) * p - Math.sin(p * Math.PI) * 38
          ctx.strokeStyle = 'rgba(251,191,36,0.65)'
          ctx.lineWidth = 2.2
          ctx.beginPath()
          ctx.moveTo(shipFrontX, shipMidY)
          ctx.quadraticCurveTo((shipFrontX + enemyCx) / 2, shipMidY - 50, mx, my)
          ctx.stroke()
          ctx.fillStyle = '#fef08a'
          ctx.beginPath()
          ctx.arc(mx, my, 4.5, 0, Math.PI * 2)
          ctx.fill()
        } else if (f.type === 'missile_decoyed') {
          // Enemy missile peels sharply off-course toward an orbiting chaff decoy flare and detonates harmlessly!
          const p = 1 - Math.min(1, f.ttl / 12)
          const decoyX = shipOx + 280 * shipScale
          const decoyY = shipOy + 14 * shipScale
          const cx = (enemyCx + decoyX) * 0.5
          const cy = decoyY - 48
          const inv = 1 - p
          const mx = inv * inv * (enemyCx - 24) + 2 * inv * p * cx + p * p * decoyX
          const my = inv * inv * enemyCy + 2 * inv * p * cy + p * p * decoyY
          ctx.save()
          ctx.strokeStyle = 'rgba(248,113,113,0.75)'
          ctx.lineWidth = 2.5
          ctx.beginPath()
          ctx.moveTo(enemyCx - 24, enemyCy)
          ctx.quadraticCurveTo(cx, cy, mx, my)
          ctx.stroke()
          ctx.fillStyle = '#fde047'
          ctx.beginPath()
          ctx.arc(mx, my, 5 + (p > 0.75 ? (p - 0.75) * 45 : 0), 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = '#fef08a'
          ctx.font = '800 10px monospace'
          ctx.textAlign = 'center'
          ctx.fillText('DECOYED!', decoyX, decoyY - 12)
          ctx.restore()
        } else if (f.type === 'laser_enemy' || f.type === 'ion_enemy' || f.type === 'missile_enemy') {
          const r = s.rooms[f.room] || s.rooms.Reactor
          const tx = shipOx + r.x * shipScale
          const ty = shipOy + r.y * shipScale
          ctx.save()
          ctx.strokeStyle = f.type === 'ion_enemy' ? `rgba(167,139,250,${life})` : `rgba(239,68,68,${life})`
          ctx.lineWidth = f.type === 'missile_enemy' ? 4 : 3
          ctx.shadowColor = f.type === 'ion_enemy' ? '#a78bfa' : '#ef4444'
          ctx.shadowBlur = 12
          ctx.beginPath()
          ctx.moveTo(enemyCx - 30, enemyCy)
          ctx.lineTo(tx, ty)
          ctx.stroke()
          ctx.restore()
        } else if (f.type === 'solar_flare') {
          ctx.fillStyle = `rgba(251,191,36,${(life * 0.28).toFixed(2)})`
          ctx.fillRect(0, 0, w, h)
        } else if (f.type === 'jump_flash') {
          ctx.fillStyle = `rgba(165,243,252,${(life * 0.55).toFixed(2)})`
          ctx.fillRect(0, 0, w, h)
        } else if (f.type === 'enemy_explode') {
          const rad = (1 - Math.min(1, f.ttl / 18)) * 95 + 15
          const g = ctx.createRadialGradient(enemyCx, enemyCy, 4, enemyCx, enemyCy, rad)
          g.addColorStop(0, `rgba(254,240,138,${life})`)
          g.addColorStop(0.5, `rgba(249,115,22,${life * 0.7})`)
          g.addColorStop(1, 'rgba(0,0,0,0)')
          ctx.fillStyle = g
          ctx.beginPath()
          ctx.arc(enemyCx, enemyCy, rad, 0, Math.PI * 2)
          ctx.fill()
        } else if (f.type === 'salvage_beam') {
          ctx.strokeStyle = `rgba(52,211,153,${(life * 0.65).toFixed(2)})`
          ctx.lineWidth = 6
          ctx.beginPath()
          ctx.moveTo(shipOx + 170 * shipScale, shipOy + 200 * shipScale)
          ctx.lineTo(enemyCx - 40, enemyCy + 28)
          ctx.stroke()
        } else if (f.type === 'can_bus_pulse') {
          const srcRoom = s.rooms[f.room] || s.rooms.Bridge
          const bridgeRoom = s.rooms.Bridge
          const reactorRoom = s.rooms.Reactor
          const sx = shipOx + srcRoom.x * shipScale
          const sy = shipOy + srcRoom.y * shipScale
          const targets = [bridgeRoom, reactorRoom].filter((tr) => tr && tr.id !== srcRoom.id)
          const p = 1 - Math.min(1, f.ttl / 8)
          const col = OFFICER_COLORS[f.from] || '#22d3ee'
          ctx.save()
          for (const tr of targets) {
            const tx = shipOx + tr.x * shipScale
            const ty = shipOy + tr.y * shipScale
            const px = sx + (tx - sx) * p
            const py = sy + (ty - sy) * p
            ctx.strokeStyle = col
            ctx.globalAlpha = Math.max(0.15, life * 0.55)
            ctx.lineWidth = 1.6
            ctx.setLineDash([4, 4])
            ctx.beginPath()
            ctx.moveTo(sx, sy)
            ctx.lineTo(tx, ty)
            ctx.stroke()
            ctx.setLineDash([])
            ctx.globalAlpha = Math.max(0.3, life)
            ctx.fillStyle = col
            ctx.beginPath()
            ctx.arc(px, py, 3.6, 0, Math.PI * 2)
            ctx.fill()
          }
          ctx.globalAlpha = Math.max(0.25, life)
          ctx.fillStyle = '#e0f2fe'
          ctx.font = '700 8.5px monospace'
          ctx.textAlign = 'center'
          ctx.fillText(`BUS:${f.topic}`, sx, sy - 22 * shipScale)
          ctx.restore()
        } else if (f.type === 'breaker_trip') {
          const rm = s.rooms[f.room] || s.rooms.Reactor
          const cx = shipOx + rm.x * shipScale
          const cy = shipOy + rm.y * shipScale
          const p = 1 - Math.min(1, f.ttl / 14)
          ctx.save()
          ctx.strokeStyle = `rgba(249, 115, 22, ${(1 - p * 0.75).toFixed(2)})`
          ctx.lineWidth = 3
          ctx.shadowColor = '#ef4444'
          ctx.shadowBlur = 14
          ctx.beginPath()
          ctx.arc(cx, cy, (18 + p * 44) * shipScale, 0, Math.PI * 2)
          ctx.stroke()
          ctx.fillStyle = '#fde047'
          ctx.font = '800 9.5px monospace'
          ctx.textAlign = 'center'
          ctx.fillText(`⚡ BREAKER TRIP: ${String(f.system || '').toUpperCase()}`, cx, cy - 26 * shipScale)
          ctx.restore()
        } else if (f.type === 'breaker_reset' || f.type === 'ewar_counterjam') {
          const rm = s.rooms[f.room] || s.rooms.Bridge
          const cx = shipOx + rm.x * shipScale
          const cy = shipOy + rm.y * shipScale
          const p = 1 - Math.min(1, f.ttl / 12)
          ctx.save()
          ctx.strokeStyle = `rgba(34, 211, 238, ${(1 - p * 0.8).toFixed(2)})`
          ctx.lineWidth = 2.8
          ctx.shadowColor = '#22d3ee'
          ctx.shadowBlur = 12
          ctx.beginPath()
          ctx.arc(cx, cy, (20 + p * 54) * shipScale, 0, Math.PI * 2)
          ctx.stroke()
          ctx.fillStyle = '#a5f3fc'
          ctx.font = '800 9.5px monospace'
          ctx.textAlign = 'center'
          ctx.fillText(f.type === 'ewar_counterjam' ? '🛡 CAN-BUS AUTHENTICATED' : `✓ ${String(f.system || '').toUpperCase()} ONLINE`, cx, cy - 26 * shipScale)
          ctx.restore()
        } else if (f.type === 'auto_code_flash') {
          const rm = s.rooms[f.room] || s.rooms.Bridge
          const cx = shipOx + rm.x * shipScale
          const cy = shipOy + rm.y * shipScale
          const p = 1 - Math.min(1, f.ttl / 16)
          const rad = (24 + p * 66) * shipScale
          ctx.save()
          ctx.strokeStyle = `rgba(52, 211, 153, ${(1 - p * 0.85).toFixed(2)})`
          ctx.lineWidth = 3
          ctx.shadowColor = '#34d399'
          ctx.shadowBlur = 14
          ctx.beginPath()
          ctx.arc(cx, cy, rad, 0, Math.PI * 2)
          ctx.stroke()
          ctx.fillStyle = '#a7f3d0'
          ctx.font = '800 10px monospace'
          ctx.textAlign = 'center'
          ctx.fillText(`✦ HOLODECK SWAP v${f.version || ''}`, cx, cy - rad - 6)
          ctx.restore()
        }
      }
    }
  }

  window.StarwrightRenderer = StarwrightRenderer
})()
