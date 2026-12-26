// Bot Codebase Harness: QuickJS sandbox execution, starter & 5-tier Rival doctrines,
// versioned per-bot codebase stores, and behavioral sparring verification (verifyBotCode).
import { readFileSync } from 'node:fs'
import { run } from '../routines/sandbox.mjs'
import { createCodebaseStore, verifyBehavior } from '../routines/harness.mjs'
import {
  ARENA_W, ARENA_H, ROLES, DEFAULT_LOADOUTS,
  buildObservation, createInitialPillars, createInitialPads, createInitialPortals, createInitialConduits,
} from './engine.mjs'

export const BOT_CONTRACT = readFileSync(new URL('./bot.d.ts', import.meta.url), 'utf8')

/**
 * Installed inside the QuickJS guest context via `install.toString()`.
 * Must be 100% self-contained (no host closures).
 */
export function installBotHelpers(ctx) {
  const num = (v, fallback) => {
    const n = Number(v)
    return Number.isFinite(n) ? n : fallback
  }
  const clampV = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
  const r1 = (v) => Math.round(v * 10) / 10
  const r3 = (v) => Math.round(v * 1000) / 1000
  const arenaW = num(ctx.arena?.width, 960)
  const arenaH = num(ctx.arena?.height, 600)
  const tickHz = 20

  const ensureGeomLog = () => {
    ctx.state.__geom ??= { rays: [], lead: null, threats: [], cover: null, bankShot: null, crossfire: null }
    return ctx.state.__geom
  }

  const dist = (a, b) => {
    if (!a || !b) return 9999
    return Math.hypot(num(a.x, 0) - num(b.x, 0), num(a.y, 0) - num(b.y, 0))
  }
  const segHitsCircle = (ax, ay, bx, by, cx, cy, r) => {
    const dx = bx - ax
    const dy = by - ay
    const lenSq = dx * dx + dy * dy
    if (lenSq < 1e-6) return Math.hypot(cx - ax, cy - ay) <= r
    let t = ((cx - ax) * dx + (cy - ay) * dy) / lenSq
    if (t < 0) t = 0
    else if (t > 1) t = 1
    const px = ax + t * dx
    const py = ay + t * dy
    return (cx - px) * (cx - px) + (cy - py) * (cy - py) <= r * r
  }

  const raycastRaw = (x1, y1, x2, y2) => {
    const sx = num(x1, ctx.self.x)
    const sy = num(y1, ctx.self.y)
    const ex = num(x2, sx)
    const ey = num(y2, sy)
    const dx = ex - sx
    const dy = ey - sy
    const totalDist = Math.hypot(dx, dy)
    if (totalDist < 1e-6) {
      return { clear: true, hitKind: 'none', hitId: null, hitX: r1(sx), hitY: r1(sy), dist: 0 }
    }
    const margin = 6
    const minX = margin
    const maxX = arenaW - margin
    const minY = margin
    const maxY = arenaH - margin
    let bestT = Infinity
    let hitKind = 'none'
    let hitId = null
    const checkWall = (t, id) => {
      if (t >= 0 && t <= 1 && t < bestT) {
        const hx = sx + dx * t
        const hy = sy + dy * t
        if (hx >= minX - 0.5 && hx <= maxX + 0.5 && hy >= minY - 0.5 && hy <= maxY + 0.5) {
          bestT = t
          hitKind = 'wall'
          hitId = id
        }
      }
    }
    if (sx < minX || sx > maxX || sy < minY || sy > maxY) {
      bestT = 0
      hitKind = 'wall'
      hitId = 'wall-oob'
    } else {
      if (dx < -1e-9) checkWall((minX - sx) / dx, 'wall-west')
      if (dx > 1e-9) checkWall((maxX - sx) / dx, 'wall-east')
      if (dy < -1e-9) checkWall((minY - sy) / dy, 'wall-north')
      if (dy > 1e-9) checkWall((maxY - sy) / dy, 'wall-south')
    }
    const a = dx * dx + dy * dy
    const pillars = ctx.pillars || []
    for (let i = 0; i < pillars.length; i++) {
      const p = pillars[i]
      if (!p.intact) continue
      const rad = Math.max(4, p.radius - 1)
      const fx = sx - p.x
      const fy = sy - p.y
      const b = 2 * (fx * dx + fy * dy)
      const c = fx * fx + fy * fy - rad * rad
      const disc = b * b - 4 * a * c
      if (disc < 0) continue
      const sqrtD = Math.sqrt(disc)
      const t1 = (-b - sqrtD) / (2 * a)
      const t2 = (-b + sqrtD) / (2 * a)
      let tHit = null
      if (t1 >= 0 && t1 <= 1) tHit = t1
      else if (t1 < 0 && t2 >= 0) tHit = 0
      if (tHit !== null && tHit < bestT) {
        bestT = tHit
        hitKind = 'pillar'
        hitId = p.id
      }
    }
    if (hitKind !== 'none' && bestT <= 1) {
      return {
        clear: false,
        hitKind,
        hitId,
        hitX: r1(sx + dx * bestT),
        hitY: r1(sy + dy * bestT),
        dist: r1(totalDist * bestT),
      }
    }
    return {
      clear: true,
      hitKind: 'none',
      hitId: null,
      hitX: r1(ex),
      hitY: r1(ey),
      dist: r1(totalDist),
    }
  }

  ctx.geom = {
    raycast(x1, y1, x2, y2) {
      const hit = raycastRaw(x1, y1, x2, y2)
      const log = ensureGeomLog()
      if (log.rays.length < 4) {
        log.rays.push({
          x1: r1(num(x1, ctx.self.x)),
          y1: r1(num(y1, ctx.self.y)),
          hitX: hit.hitX,
          hitY: hit.hitY,
          clear: hit.clear,
          hitKind: hit.hitKind,
        })
      }
      return hit
    },

    leadPoint(targetId, projSpeed) {
      const id = String(targetId || '')
      const target = (ctx.enemies || []).find((e) => e.id === id)
      if (!target) return null
      const s = Math.max(120, num(projSpeed, num(ctx.self.projSpeed, 640)))
      const rx = target.x - ctx.self.x
      const ry = target.y - ctx.self.y
      const vx = num(target.vx, 0)
      const vy = num(target.vy, 0)
      const a = vx * vx + vy * vy - s * s
      const b = 2 * (rx * vx + ry * vy)
      const c = rx * rx + ry * ry
      let t = 0
      if (c > 1e-6) {
        if (Math.abs(a) < 1e-6) {
          t = b < -1e-6 ? -c / b : Math.sqrt(c) / s
        } else {
          const disc = b * b - 4 * a * c
          if (disc >= 0) {
            const sqrtD = Math.sqrt(disc)
            const t1 = (-b - sqrtD) / (2 * a)
            const t2 = (-b + sqrtD) / (2 * a)
            if (t1 > 0 && t2 > 0) t = Math.min(t1, t2)
            else if (t1 > 0) t = t1
            else if (t2 > 0) t = t2
            else t = Math.sqrt(c) / s
          } else {
            t = Math.sqrt(c) / s
          }
        }
      }
      t = clampV(t, 0, 2.5)
      const px = clampV(target.x + vx * t, 18, arenaW - 18)
      const py = clampV(target.y + vy * t, 18, arenaH - 18)
      const ray = raycastRaw(ctx.self.x, ctx.self.y, px, py)
      const out = {
        targetId: target.id,
        x: r1(px),
        y: r1(py),
        interceptTicks: r1(t * tickHz),
        clearShot: ray.clear,
        dist: r1(Math.hypot(px - ctx.self.x, py - ctx.self.y)),
      }
      ensureGeomLog().lead = out
      return out
    },

    incomingThreats() {
      const botRadius = num(ctx.self.radius, 16)
      const maxMiss = botRadius + 26
      const threats = []
      const projs = ctx.projectiles || []
      for (let i = 0; i < projs.length; i++) {
        const p = projs[i]
        if (p.team === ctx.self.team) continue
        const pvx = num(p.vx, 0)
        const pvy = num(p.vy, 0)
        const speedSq = pvx * pvx + pvy * pvy
        if (speedSq < 1) continue
        const rx = ctx.self.x - p.x
        const ry = ctx.self.y - p.y
        const t = (rx * pvx + ry * pvy) / speedSq
        const etaTicks = t * tickHz
        if (t <= 0 || etaTicks > 30) continue
        const cx = p.x + pvx * t
        const cy = p.y + pvy * t
        const ex = ctx.self.x - cx
        const ey = ctx.self.y - cy
        const missDist = Math.hypot(ex, ey)
        if (missDist > maxMiss) continue
        const ray = raycastRaw(p.x, p.y, cx, cy)
        if (!ray.clear && ray.hitKind === 'pillar') continue
        const speed = Math.sqrt(speedSq)
        const ux = pvx / speed
        const uy = pvy / speed
        const p1x = -uy
        const p1y = ux
        const p2x = uy
        const p2y = -ux
        let dx
        let dy
        if (missDist > 1.5) {
          const dot1 = ex * p1x + ey * p1y
          dx = dot1 >= 0 ? p1x : p2x
          dy = dot1 >= 0 ? p1y : p2y
        } else {
          const clear1 = raycastRaw(ctx.self.x, ctx.self.y, ctx.self.x + p1x * 95, ctx.self.y + p1y * 95).dist
          const clear2 = raycastRaw(ctx.self.x, ctx.self.y, ctx.self.x + p2x * 95, ctx.self.y + p2y * 95).dist
          dx = clear1 >= clear2 ? p1x : p2x
          dy = clear1 >= clear2 ? p1y : p2y
        }
        threats.push({
          id: p.id,
          kind: p.kind,
          damage: p.damage,
          x: r1(p.x),
          y: r1(p.y),
          etaTicks: r1(etaTicks),
          missDist: r1(missDist),
          dodgeVec: { dx: r3(dx), dy: r3(dy) },
        })
      }
      threats.sort((a, b) => a.etaTicks - b.etaTicks)
      ensureGeomLog().threats = threats.slice(0, 2)
      return threats
    },

    coverSpot(threatId) {
      const id = String(threatId || '')
      const threat = (ctx.enemies || []).find((e) => e.id === id) || ctx.nearestEnemy()
      if (!threat) return null
      const botRadius = num(ctx.self.radius, 16)
      const intact = (ctx.pillars || []).filter((p) => p.intact)
      let best = null
      if (!intact.length) {
        const ang = Math.atan2(ctx.self.y - threat.y, ctx.self.x - threat.x)
        const x = clampV(ctx.self.x + Math.cos(ang) * 140, 36, arenaW - 36)
        const y = clampV(ctx.self.y + Math.sin(ang) * 140, 36, arenaH - 36)
        best = { x: r1(x), y: r1(y), pillarId: null, dist: r1(Math.hypot(x - ctx.self.x, y - ctx.self.y)), occluded: false }
      } else {
        let bestScore = Infinity
        for (let i = 0; i < intact.length; i++) {
          const p = intact[i]
          const ang = Math.atan2(p.y - threat.y, p.x - threat.x)
          const offset = p.radius + botRadius + 14
          const cx = clampV(p.x + Math.cos(ang) * offset, 36, arenaW - 36)
          const cy = clampV(p.y + Math.sin(ang) * offset, 36, arenaH - 36)
          const occluded = segHitsCircle(threat.x, threat.y, cx, cy, p.x, p.y, Math.max(4, p.radius - 2))
          const dBot = Math.hypot(cx - ctx.self.x, cy - ctx.self.y)
          const dThreat = Math.hypot(cx - threat.x, cy - threat.y)
          const score = dBot - Math.min(180, dThreat) * 0.25 + (occluded ? 0 : 250)
          if (score < bestScore) {
            bestScore = score
            best = { x: r1(cx), y: r1(cy), pillarId: p.id, dist: r1(dBot), occluded }
          }
        }
      }
      if (best) ensureGeomLog().cover = best
      return best
    },

    bankShot(targetId) {
      const id = String(targetId || '')
      const target = (ctx.enemies || []).find((e) => e.id === id)
      if (!target) return null
      const margin = 6
      const baseRange = num(ctx.self.range, 325)
      const rangeLimit = baseRange + 270
      const supported = ctx.self.role === 'tactician' || ctx.self.role === 'striker'
      const directBlocked = !ctx.hasLOS(ctx.self, target)
      const pillars = ctx.pillars || []

      const candidates = []
      const evalCand = (bx, by, nx, ny, surfaceKind, surfaceId) => {
        if (!Number.isFinite(bx) || !Number.isFinite(by)) return
        if (bx < margin - 1 || bx > arenaW - margin + 1 || by < margin - 1 || by > arenaH - margin + 1) return
        const leg1 = Math.hypot(bx - ctx.self.x, by - ctx.self.y)
        const leg2 = Math.hypot(target.x - bx, target.y - by)
        if (leg1 < 18 || leg2 < 18) return
        const totalDist = leg1 + leg2
        if (totalDist > rangeLimit) return
        const ox = clampV(bx + nx * 2.5, margin + 1, arenaW - margin - 1)
        const oy = clampV(by + ny * 2.5, margin + 1, arenaH - margin - 1)
        if (!raycastRaw(ctx.self.x, ctx.self.y, ox, oy).clear) return
        if (!raycastRaw(ox, oy, target.x, target.y).clear) return
        const ux = (bx - ctx.self.x) / leg1
        const uy = (by - ctx.self.y) / leg1
        const aimDist = Math.max(14, Math.min(leg1 - 3, baseRange - 8))
        candidates.push({
          targetId: target.id,
          aimX: r1(ctx.self.x + ux * aimDist),
          aimY: r1(ctx.self.y + uy * aimDist),
          bounceX: r1(bx),
          bounceY: r1(by),
          surfaceKind,
          surfaceId,
          totalDist: r1(totalDist),
          leg1Dist: r1(leg1),
          leg2Dist: r1(leg2),
          directBlocked,
          supported,
          bonusMultiplier: 1.25,
        })
      }

      const walls = [
        { id: 'wall-north', axis: 'y', pos: margin, nx: 0, ny: 1 },
        { id: 'wall-south', axis: 'y', pos: arenaH - margin, nx: 0, ny: -1 },
        { id: 'wall-west', axis: 'x', pos: margin, nx: 1, ny: 0 },
        { id: 'wall-east', axis: 'x', pos: arenaW - margin, nx: -1, ny: 0 },
      ]
      for (let i = 0; i < walls.length; i++) {
        const w = walls[i]
        if (w.axis === 'y') {
          const my = 2 * w.pos - target.y
          const denom = my - ctx.self.y
          if (Math.abs(denom) < 1e-4) continue
          const t = (w.pos - ctx.self.y) / denom
          if (t <= 0.02 || t >= 0.98) continue
          const bx = ctx.self.x + (target.x - ctx.self.x) * t
          if (bx < margin + 10 || bx > arenaW - margin - 10) continue
          evalCand(bx, w.pos, w.nx, w.ny, 'wall', w.id)
        } else {
          const mx = 2 * w.pos - target.x
          const denom = mx - ctx.self.x
          if (Math.abs(denom) < 1e-4) continue
          const t = (w.pos - ctx.self.x) / denom
          if (t <= 0.02 || t >= 0.98) continue
          const by = ctx.self.y + (target.y - ctx.self.y) * t
          if (by < margin + 10 || by > arenaH - margin - 10) continue
          evalCand(w.pos, by, w.nx, w.ny, 'wall', w.id)
        }
      }

      for (let pi = 0; pi < pillars.length; pi++) {
        const p = pillars[pi]
        if (!p.intact) continue
        const R = p.radius
        const evalTheta = (theta) => {
          const nx = Math.cos(theta)
          const ny = Math.sin(theta)
          const px = p.x + R * nx
          const py = p.y + R * ny
          const dsx = ctx.self.x - px
          const dsy = ctx.self.y - py
          const dtx = target.x - px
          const dty = target.y - py
          const ls = Math.hypot(dsx, dsy)
          const lt = Math.hypot(dtx, dty)
          if (ls < 8 || lt < 8) return null
          const usx = dsx / ls
          const usy = dsy / ls
          const utx = dtx / lt
          const uty = dty / lt
          return {
            px,
            py,
            nx,
            ny,
            dotS: nx * usx + ny * usy,
            dotT: nx * utx + ny * uty,
            f: (nx * usy - ny * usx) + (nx * uty - ny * utx),
          }
        }
        const steps = 24
        const stepAng = (Math.PI * 2) / steps
        let prev = evalTheta(0)
        for (let i = 1; i <= steps; i++) {
          const th1 = i * stepAng
          const cur = evalTheta(th1)
          if (prev && cur && prev.dotS > 0.01 && prev.dotT > 0.01 && cur.dotS > 0.01 && cur.dotT > 0.01) {
            if ((prev.f <= 0 && cur.f >= 0) || (prev.f >= 0 && cur.f <= 0)) {
              let lo = (i - 1) * stepAng
              let hi = th1
              let flo = prev.f
              for (let it = 0; it < 16; it++) {
                const mid = (lo + hi) * 0.5
                const m = evalTheta(mid)
                if (!m) break
                if ((flo <= 0 && m.f <= 0) || (flo >= 0 && m.f >= 0)) {
                  lo = mid
                  flo = m.f
                } else {
                  hi = mid
                }
              }
              const sol = evalTheta((lo + hi) * 0.5)
              if (sol && sol.dotS > 0.08 && sol.dotT > 0.08 && Math.abs(sol.f) < 0.05) {
                evalCand(sol.px, sol.py, sol.nx, sol.ny, 'pillar', p.id)
              }
            }
          }
          prev = cur
        }
      }

      if (!candidates.length) return null
      candidates.sort((a, b) => a.totalDist - b.totalDist)
      const best = candidates[0]
      ensureGeomLog().bankShot = best
      return best
    },
  }

  ctx.squad = {
    crossfireAngle(targetId) {
      const id = String(targetId || '')
      const target = (ctx.enemies || []).find((e) => e.id === id)
      if (!target) return null
      const sx = ctx.self.x - target.x
      const sy = ctx.self.y - target.y
      const sLen = Math.hypot(sx, sy)
      if (sLen < 1e-4) {
        return {
          targetId: target.id,
          angleDeg: 0,
          active: false,
          allyId: null,
          flankPoint: { x: r1(ctx.self.x), y: r1(ctx.self.y) },
          bonusMultiplier: 1.0,
        }
      }
      const sux = sx / sLen
      const suy = sy / sLen
      const selfLOS = ctx.hasLOS(ctx.self, target)
      const allies = ctx.allies || []
      let bestEngaged = null
      let bestAny = null
      for (let i = 0; i < allies.length; i++) {
        const ally = allies[i]
        if (!ally.alive) continue
        const ax = ally.x - target.x
        const ay = ally.y - target.y
        const aLen = Math.hypot(ax, ay)
        if (aLen < 1e-4) continue
        const dot = clampV((sux * ax + suy * ay) / aLen, -1, 1)
        const angleDeg = (Math.acos(dot) * 180) / Math.PI
        const engaged = aLen <= num(ally.range, 300) + 95 && ctx.hasLOS(ally, target)
        if (!bestAny || angleDeg > bestAny.angleDeg) bestAny = { ally, angleDeg, engaged }
        if (engaged && (!bestEngaged || angleDeg > bestEngaged.angleDeg)) bestEngaged = { ally, angleDeg, engaged }
      }
      const chosen = bestEngaged || bestAny
      const angleDeg = chosen ? chosen.angleDeg : 0
      const active = Boolean(bestEngaged && bestEngaged.angleDeg > 75 && selfLOS)
      const orbitR = clampV(num(ctx.self.range, 280) * 0.72, 130, 230)
      const refAng = chosen
        ? Math.atan2(chosen.ally.y - target.y, chosen.ally.x - target.x)
        : Math.atan2(ctx.self.y - target.y, ctx.self.x - target.x)
      const opt1 = {
        x: clampV(target.x + Math.cos(refAng + 1.66) * orbitR, 44, arenaW - 44),
        y: clampV(target.y + Math.sin(refAng + 1.66) * orbitR, 44, arenaH - 44),
      }
      const opt2 = {
        x: clampV(target.x + Math.cos(refAng - 1.66) * orbitR, 44, arenaW - 44),
        y: clampV(target.y + Math.sin(refAng - 1.66) * orbitR, 44, arenaH - 44),
      }
      const s1 = Math.hypot(opt1.x - ctx.self.x, opt1.y - ctx.self.y) + (ctx.hasLOS(opt1, target) ? 0 : 120)
      const s2 = Math.hypot(opt2.x - ctx.self.x, opt2.y - ctx.self.y) + (ctx.hasLOS(opt2, target) ? 0 : 120)
      const flank = s1 <= s2 ? opt1 : opt2
      const out = {
        targetId: target.id,
        angleDeg: r1(angleDeg),
        active,
        allyId: chosen ? chosen.ally.id : null,
        flankPoint: { x: r1(flank.x), y: r1(flank.y) },
        bonusMultiplier: active ? 1.2 : 1.0,
      }
      ensureGeomLog().crossfire = out
      return out
    },

    focusTarget() {
      const enemies = ctx.enemies || []
      if (!enemies.length) return null
      const squad = [ctx.self, ...(ctx.allies || [])].filter((m) => m && m.alive !== false)
      const signals = ctx.signals || []
      let best = null
      let bestScore = -Infinity
      for (let ei = 0; ei < enemies.length; ei++) {
        const e = enemies[ei]
        let alliesInRange = 0
        const sightAngles = []
        for (let si = 0; si < squad.length; si++) {
          const m = squad[si]
          const d = Math.hypot(m.x - e.x, m.y - e.y)
          const r = num(m.range, 300)
          const los = ctx.hasLOS(m, e)
          if (d <= r + 65 && los) alliesInRange++
          if (d <= r + 95 && los) sightAngles.push(Math.atan2(m.y - e.y, m.x - e.x))
        }
        let maxAngleDeg = 0
        for (let i = 0; i < sightAngles.length; i++) {
          for (let j = i + 1; j < sightAngles.length; j++) {
            let diff = Math.abs(sightAngles[i] - sightAngles[j])
            if (diff > Math.PI) diff = Math.PI * 2 - diff
            const deg = (diff * 180) / Math.PI
            if (deg > maxAngleDeg) maxAngleDeg = deg
          }
        }
        const crossfireActive = maxAngleDeg > 75
        const hpRatio = num(e.hpRatio, e.hp / Math.max(1, num(e.maxHp, 100)))
        const nearBeacon = ctx.beacon && Math.hypot(e.x - ctx.beacon.x, e.y - ctx.beacon.y) <= num(ctx.beacon.radius, 58) + 60
        const pinged = signals.some(
          (s) => (s.tag === 'focus' || s.tag === 'emp_target' || s.tag === 'flank' || s.tag === 'cloak_dive') && Math.hypot(s.x - e.x, s.y - e.y) < 135,
        )
        let score = (1 - hpRatio) * 58 + alliesInRange * 13
        if (e.hp <= 38) score += 28
        if (crossfireActive) score += 24
        if (nearBeacon) score += 18
        if (e.role === 'tactician') score += 12
        if (pinged) score += 16
        const reason = crossfireActive
          ? 'Crossfire pinch (' + Math.round(maxAngleDeg) + '°)'
          : e.hp <= 38
            ? 'Execute low HP'
            : nearBeacon
              ? 'Contesting Relay Beacon'
              : pinged
                ? 'Squad ping lock'
                : e.role === 'tactician'
                  ? 'Priority Tactician focus'
                  : 'Squad convergence'
        if (score > bestScore || (score === bestScore && best && e.id < best.targetId)) {
          bestScore = score
          best = {
            targetId: e.id,
            name: e.name,
            role: e.role,
            x: r1(e.x),
            y: r1(e.y),
            hp: r1(e.hp),
            hpRatio: r3(hpRatio),
            crossfireDeg: r1(maxAngleDeg),
            crossfireActive,
            alliesInRange,
            reason,
          }
        }
      }
      return best
    },
  }

  ctx.intel = {
    enemyPattern(botId) {
      const id = String(botId || '')
      const map = ctx.intelPatterns || {}
      if (map[id]) return map[id]
      const e = (ctx.enemies || []).find((x) => x.id === id)
      if (!e) return null
      return {
        botId: e.id,
        name: e.name,
        role: e.role,
        aggressiveness: e.role === 'tactician' ? 0.38 : e.role === 'striker' ? 0.64 : 0.55,
        avgRange: Math.round(num(e.range, 280) * 0.85),
        strafeBias: 0,
        usesLeadShots: false,
        prefersBeacon: false,
        moduleCadence: 0,
        archetype: 'balanced',
        samples: 0,
      }
    },
    allPatterns() {
      const map = ctx.intelPatterns || {}
      return Object.keys(map).map((k) => map[k])
    },
  }
  ctx.dist = dist
  ctx.hasLOS = (a, b) => {
    if (!a || !b) return false
    const pillars = ctx.pillars || []
    for (let i = 0; i < pillars.length; i++) {
      const p = pillars[i]
      if (!p.intact) continue
      if (segHitsCircle(a.x, a.y, b.x, b.y, p.x, p.y, Math.max(4, p.radius - 2))) return false
    }
    return true
  }
  ctx.nearestEnemy = () => {
    const list = ctx.enemies || []
    if (!list.length) return null
    let best = list[0]
    let bestD = dist(ctx.self, best)
    for (let i = 1; i < list.length; i++) {
      const d = dist(ctx.self, list[i])
      if (d < bestD) {
        best = list[i]
        bestD = d
      }
    }
    return best
  }
  ctx.lowestEnemy = () => {
    const list = ctx.enemies || []
    if (!list.length) return null
    let best = list[0]
    for (let i = 1; i < list.length; i++) {
      if (list[i].hp < best.hp) best = list[i]
    }
    return best
  }
  ctx.lowestAlly = (includeSelf = false) => {
    const list = includeSelf ? [ctx.self, ...(ctx.allies || [])] : [...(ctx.allies || [])]
    if (!list.length) return null
    let best = list[0]
    for (let i = 1; i < list.length; i++) {
      if (list[i].hpRatio < best.hpRatio) best = list[i]
    }
    return best
  }
  ctx.nearestPad = () => {
    const list = ctx.pads || []
    if (!list.length) return null
    let best = list[0]
    let bestD = dist(ctx.self, best)
    for (let i = 1; i < list.length; i++) {
      const d = dist(ctx.self, list[i])
      if (d < bestD) {
        best = list[i]
        bestD = d
      }
    }
    return best
  }
  ctx.nearestPortal = () => {
    const list = ctx.portals || []
    if (!list.length) return null
    let best = list[0]
    let bestD = dist(ctx.self, best)
    for (let i = 1; i < list.length; i++) {
      const d = dist(ctx.self, list[i])
      if (d < bestD) {
        best = list[i]
        bestD = d
      }
    }
    return best
  }
  ctx.nearestConduit = () => {
    const list = (ctx.conduits || []).filter((c) => c.ready)
    if (!list.length) return null
    let best = list[0]
    let bestD = dist(ctx.self, best)
    for (let i = 1; i < list.length; i++) {
      const d = dist(ctx.self, list[i])
      if (d < bestD) {
        best = list[i]
        bestD = d
      }
    }
    return best
  }

  ctx.moveTo = (x, y, note) => ({ kind: 'move', x: num(x, ctx.beacon.x), y: num(y, ctx.beacon.y), ...(note ? { note: String(note) } : {}) })
  ctx.fireAt = (targetId, note) => ({ kind: 'fire', targetId: String(targetId || ''), ...(note ? { note: String(note) } : {}) })
  ctx.fireAtPoint = (x, y, note) => ({ kind: 'firePoint', x: num(x, ctx.beacon.x), y: num(y, ctx.beacon.y), ...(note ? { note: String(note) } : {}) })
  ctx.dashTo = (x, y, note) => ({ kind: 'dash', x: num(x, ctx.beacon.x), y: num(y, ctx.beacon.y), ...(note ? { note: String(note) } : {}) })
  ctx.shield = (note) => ({ kind: 'shield', ...(note ? { note: String(note) } : {}) })
  ctx.heal = (allyId, note) => ({ kind: 'heal', allyId: String(allyId || ctx.self.id), ...(note ? { note: String(note) } : {}) })
  ctx.emp = (targetId, note) => ({ kind: 'emp', targetId: String(targetId || ''), ...(note ? { note: String(note) } : {}) })
  ctx.takeCover = (threatId, note) => ({ kind: 'cover', threatId: String(threatId || ''), ...(note ? { note: String(note) } : {}) })
  ctx.cloak = (note) => ({ kind: 'cloak', ...(note ? { note: String(note) } : {}) })
  ctx.dropMine = (x, y, note) => ({ kind: 'dropMine', x: num(x, ctx.self.x), y: num(y, ctx.self.y), ...(note ? { note: String(note) } : {}) })
  ctx.deployTurret = (note) => ({ kind: 'deployTurret', ...(note ? { note: String(note) } : {}) })
  ctx.reflect = (note) => ({ kind: 'reflect', ...(note ? { note: String(note) } : {}) })
  ctx.ping = (tag, x, y) => {
    ctx.state.__pings ??= []
    if (ctx.state.__pings.length < 3) {
      ctx.state.__pings.push({ tag: String(tag || 'alert').slice(0, 24), x: num(x, ctx.self.x), y: num(y, ctx.self.y) })
    }
  }
}

// ---------------------------------------------------------------------------
// Starter Blue Squad Doctrines (exciting, readable, Tinker + Module enabled!)
// ---------------------------------------------------------------------------

export const BLUE_STARTER_CODES = {
  'blue-vanguard': `// Aegis (Vanguard) — Frame-perfect Reflector, Squad Focus Crossfire, Adaptive Counter-Intel & Relay Anchor
if (ctx.hazards.stormActive && ctx.dist(ctx.self, ctx.hazards.stormCenter) > ctx.hazards.stormRadius - 35) {
  return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Escaping Overtime Storm');
}
const focus = ctx.squad.focusTarget();
const enemy = (focus && ctx.enemies.find((e) => e.id === focus.targetId)) || ctx.nearestEnemy();
if (!enemy) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Securing Relay Beacon');

// Adaptive Opponent-Behavior Intel: tighten Reflect/Shield against lead-shooting snipers or rushers
const pat = ctx.intel.enemyPattern(enemy.id);
const threats = ctx.geom.incomingThreats();
const imminent = threats[0];
if (imminent && imminent.etaTicks <= (pat && pat.usesLeadShots ? 10 : 8) && imminent.missDist <= ctx.self.radius + 10) {
  if (ctx.self.module === 'reflect' && ctx.self.moduleCd === 0) {
    return ctx.reflect('Frame-perfect Reflect (ETA ' + imminent.etaTicks + 't)');
  }
  if (ctx.self.reflecting === 0 && ctx.self.shielded === 0 && ctx.self.hpRatio < 0.72) {
    return ctx.moveTo(
      ctx.self.x + imminent.dodgeVec.dx * 75,
      ctx.self.y + imminent.dodgeVec.dy * 75,
      'Perpendicular dodge (ETA ' + imminent.etaTicks + 't)'
    );
  }
}

// Pop Shield Wall when pressed at close range, facing a rusher, or below 65% HP
const rusherNear = pat && pat.aggressiveness > 0.65 && enemy.dist < 220;
if (ctx.self.abilityCd === 0 && ctx.self.reflecting === 0 && (ctx.self.hpRatio < 0.65 || enemy.dist < 185 || rusherNear)) {
  ctx.ping('shield_wall', ctx.self.x, ctx.self.y);
  return ctx.shield(rusherNear ? 'Counter-rusher Shield Wall' : 'Raising Shield Wall');
}

// Ask Tinker tactical cortex whether to anchor beacon or push the focus threat
const stance = await ctx.decide(
  'vanguard_stance',
  'Should Aegis anchor the center beacon or brawl the focus enemy?',
  ['anchor_beacon', 'brawl_enemy', 'hold_cover'],
  { hp: ctx.self.hpRatio, enemyDist: Math.round(enemy.dist), archetype: pat?.archetype || 'balanced', beaconOwner: ctx.beacon.owner, score: ctx.score }
);

if (stance === 'hold_cover' && ctx.self.hpRatio < 0.45) {
  const spot = ctx.geom.coverSpot(enemy.id);
  if (spot) return ctx.moveTo(spot.x, spot.y, 'Shadow cover behind ' + (spot.pillarId || 'flank'));
  return ctx.takeCover(enemy.id, 'Cycling cover for recharge');
}
if (stance === 'anchor_beacon' && ctx.dist(ctx.self, ctx.beacon) > 48 && enemy.dist > 155) {
  return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Anchoring center relay');
}
const xf = ctx.squad.crossfireAngle(enemy.id);
const lead = ctx.geom.leadPoint(enemy.id, ctx.self.projSpeed);
if (lead && lead.clearShot && lead.dist <= ctx.self.range + 25) {
  return ctx.fireAtPoint(lead.x, lead.y, (xf && xf.active ? 'Crossfire scatter (' + Math.round(xf.angleDeg) + '°) -> ' : 'Lead scatter -> ') + enemy.name);
}
return ctx.moveTo(enemy.x, enemy.y, 'Closing to scatter range');`,

  'blue-striker': `// Viper (Striker) — Crossfire Pinch Flanking (>75° Shield Pierce), Bank-Shot Plasma, Counter-Intel & Cloak Ambush
if (ctx.hazards.stormActive && ctx.dist(ctx.self, ctx.hazards.stormCenter) > ctx.hazards.stormRadius - 35) {
  return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Dashing inside storm ring');
}
const focus = ctx.squad.focusTarget();
const target = (focus && ctx.enemies.find((e) => e.id === focus.targetId)) || ctx.enemies.find((e) => e.role === 'tactician') || ctx.lowestEnemy();
if (!target) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Capturing uncontested relay');

const pat = ctx.intel.enemyPattern(target.id);
// Evasion calculus: sidestep or blink perpendicular to imminent lethal shots
const threats = ctx.geom.incomingThreats();
if (threats.length && threats[0].etaTicks <= 7 && threats[0].missDist <= ctx.self.radius + 10) {
  const dv = threats[0].dodgeVec;
  if (ctx.self.hpRatio < 0.5 && ctx.self.abilityCd === 0) {
    return ctx.dashTo(ctx.self.x + dv.dx * 150, ctx.self.y + dv.dy * 150, 'Blink dodge (ETA ' + threats[0].etaTicks + 't)');
  }
  return ctx.moveTo(ctx.self.x + dv.dx * 85, ctx.self.y + dv.dy * 85, 'Strafe dodge');
}

// Emergency Blink Dash to shadow cover if critically low
if (ctx.self.hpRatio < 0.34) {
  const spot = ctx.geom.coverSpot(target.id);
  if (ctx.self.abilityCd === 0 && spot) {
    return ctx.dashTo(spot.x, spot.y, 'Blink to shadow cover');
  }
  return ctx.takeCover(target.id, 'Evading fire');
}

// Engage Phase Cloak before diving for a 1.6x Ambush Crit!
if (ctx.self.module === 'cloak' && ctx.self.moduleCd === 0 && ctx.self.cloaked === 0 && target.dist < 360) {
  ctx.ping('cloak_dive', target.x, target.y);
  return ctx.cloak('Stealth ambush engaged');
}

const plan = await ctx.decide(
  'striker_plan',
  'Should Viper open a >75° crossfire flank, rush Overcharge, or contest the beacon?',
  ['flank_backline', 'seize_overcharge', 'contest_beacon'],
  { hp: ctx.self.hpRatio, overcharged: ctx.self.overcharged > 0, cloaked: ctx.self.cloaked > 0, archetype: pat?.archetype || 'balanced', beacon: ctx.beacon.owner }
);

if (plan === 'seize_overcharge' && ctx.self.overcharged === 0 && ctx.self.cloaked === 0) {
  const pad = ctx.nearestPad();
  if (pad) {
    if (ctx.self.abilityCd === 0 && ctx.dist(ctx.self, pad) > 130) {
      return ctx.dashTo(pad.x, pad.y, 'Blinking to Overcharge');
    }
    return ctx.moveTo(pad.x, pad.y, 'Charging weapon systems');
  }
}
if (plan === 'contest_beacon' && ctx.beacon.owner !== 'blue') {
  return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Pressure center relay');
}

// Check Squad Crossfire Pinch geometry! Open >75° angle to pierce Vanguard shields!
const xf = ctx.squad.crossfireAngle(target.id);
const lead = ctx.geom.leadPoint(target.id, ctx.self.projSpeed);
if (lead && lead.clearShot && lead.dist <= ctx.self.range + 20) {
  if (xf && !xf.active && target.shielded > 0 && ctx.self.abilityCd === 0) {
    ctx.ping('flank', xf.flankPoint.x, xf.flankPoint.y);
    return ctx.dashTo(xf.flankPoint.x, xf.flankPoint.y, 'Blink crossfire pinch vs shield');
  }
  const tag = xf && xf.active ? 'Crossfire LEAD (' + Math.round(xf.angleDeg) + '°) -> ' : ctx.self.cloaked > 0 ? 'Ambush LEAD -> ' : 'Lead plasma -> ';
  return ctx.fireAtPoint(lead.x, lead.y, tag + target.name);
}

// Target hiding behind cover? Execute a +25% Ricochet Bank-Shot around the pillar/wall!
const bank = ctx.geom.bankShot(target.id);
if (bank && bank.supported && bank.directBlocked) {
  return ctx.fireAtPoint(bank.aimX, bank.aimY, 'Plasma Bank-Shot (' + bank.surfaceId + ') -> ' + target.name);
}

if (xf && !xf.active && ctx.self.abilityCd === 0 && target.dist > 220) {
  ctx.ping('flank', xf.flankPoint.x, xf.flankPoint.y);
  return ctx.dashTo(xf.flankPoint.x, xf.flankPoint.y, 'Crossfire blink -> ' + target.name);
}
return ctx.moveTo(xf ? xf.flankPoint.x : target.x - 80, xf ? xf.flankPoint.y : target.y, 'Pinching ' + target.name);`,

  'blue-tactician': `// Oracle (Tactician) — Ricochet Rail Bank-Shots (+25%), Crossfire Focus, Rival Pattern Intel & Auto-Turret
if (ctx.hazards.stormActive && ctx.dist(ctx.self, ctx.hazards.stormCenter) > ctx.hazards.stormRadius - 40) {
  return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Moving inside storm perimeter');
}
const hurtAlly = ctx.lowestAlly(true);
if (hurtAlly && hurtAlly.hpRatio < 0.72 && ctx.self.abilityCd === 0) {
  if (ctx.dist(ctx.self, hurtAlly) <= 265) {
    return ctx.heal(hurtAlly.id, 'Repair pulse -> ' + hurtAlly.name);
  }
  return ctx.moveTo(hurtAlly.x, hurtAlly.y, 'Moving to repair ' + hurtAlly.name);
}

const diver = ctx.nearestEnemy();
if (!diver) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Securing center beacon');
const diverPat = ctx.intel.enemyPattern(diver.id);

// Sidestep incoming fast projectiles
const threats = ctx.geom.incomingThreats();
if (threats.length && threats[0].etaTicks <= 7 && threats[0].missDist <= ctx.self.radius + 9) {
  return ctx.moveTo(
    ctx.self.x + threats[0].dodgeVec.dx * 75,
    ctx.self.y + threats[0].dodgeVec.dy * 75,
    'Evading incoming ' + threats[0].kind
  );
}

// Deploy Auto-Turret once engaged to establish crossfire!
if (ctx.self.module === 'turret' && ctx.self.moduleCd === 0 && diver.dist < 380) {
  return ctx.deployTurret('Deploying Auto-Turret');
}

// EMP snare any rusher or close diver inside 310 units
if (ctx.self.secondaryCd === 0 && diver.dist <= 310) {
  ctx.ping('emp_target', diver.x, diver.y);
  return ctx.emp(diver.id, (diverPat && diverPat.aggressiveness > 0.62 ? 'Counter-rush EMP -> ' : 'EMP snare -> ') + diver.name);
}

// Detonate an Energy Conduit if an enemy is right next to it and raycast is clear
const hotConduit = ctx.conduits.find((c) => c.ready && c.dist <= ctx.self.range && ctx.geom.raycast(ctx.self.x, ctx.self.y, c.x, c.y).clear && ctx.enemies.some((e) => ctx.dist(c, e) <= 145));
if (hotConduit) {
  return ctx.fireAt(hotConduit.id, 'Detonating Energy Conduit!');
}

// Keep healthy range behind shadow-polygon cover earlier against high-aggression rushers
const kiteDist = diverPat && diverPat.aggressiveness > 0.62 ? 215 : 175;
if (diver.dist < kiteDist && ctx.self.hpRatio < 0.72) {
  const spot = ctx.geom.coverSpot(diver.id);
  if (spot) return ctx.moveTo(spot.x, spot.y, 'Shadow cover kite vs ' + (diverPat?.archetype || 'diver'));
  return ctx.takeCover(diver.id, 'Kiting behind cover');
}

// Predictive Ballistic Rail snipe (prioritizing shared squad focusTarget!)
const focus = ctx.squad.focusTarget();
const ordered = [...ctx.enemies].sort((a, b) => (focus && a.id === focus.targetId ? -1 : focus && b.id === focus.targetId ? 1 : a.hp - b.hp));
for (const e of ordered) {
  const lead = ctx.geom.leadPoint(e.id, ctx.self.projSpeed);
  if (lead && lead.clearShot && lead.dist <= ctx.self.range + 20) {
    const xf = ctx.squad.crossfireAngle(e.id);
    return ctx.fireAtPoint(lead.x, lead.y, (xf && xf.active ? 'Crossfire Rail (' + Math.round(xf.angleDeg) + '°) -> ' : 'Rail intercept (' + lead.interceptTicks + 't) -> ') + e.name);
  }
}

// No direct LOS? Compute analytical mirror-image Ricochet Bank-Shot (+25% dmg) around cover!
for (const e of ordered) {
  const bank = ctx.geom.bankShot(e.id);
  if (bank && bank.supported) {
    return ctx.fireAtPoint(bank.aimX, bank.aimY, 'Rail Bank-Shot +25% (' + bank.surfaceId + ') -> ' + e.name);
  }
}
return ctx.moveTo(Math.max(180, ctx.beacon.x - 165), diver.y < 300 ? 410 : 190, 'Seeking clear rail sightline');`,
}

// ---------------------------------------------------------------------------
// 5-Tier Crimson Rival Championship Ladder Doctrines
// ---------------------------------------------------------------------------

export function getRivalTierCodes(tier = 1) {
  const t = Math.max(1, Math.min(5, Number(tier) || 1))

  if (t === 1) {
    return {
      'red-vanguard': `// Bastion (Tier 1 Recruit) — Direct march toward nearest opponent
const enemy = ctx.nearestEnemy();
if (!enemy) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Advancing');
if (ctx.self.abilityCd === 0 && ctx.self.hpRatio < 0.45) return ctx.shield('Basic shield');
if (enemy.dist <= ctx.self.range && enemy.hasLOS) return ctx.fireAt(enemy.id, 'Firing scatter');
return ctx.moveTo(enemy.x, enemy.y, 'Advancing on target');`,
      'red-striker': `// Specter (Tier 1 Recruit) — Simple skirmish routine
const enemy = ctx.nearestEnemy();
if (!enemy) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Patrolling center');
if (enemy.dist <= ctx.self.range && enemy.hasLOS) return ctx.fireAt(enemy.id, 'Plasma fire');
return ctx.moveTo(enemy.x, enemy.y, 'Closing in');`,
      'red-tactician': `// Cipher (Tier 1 Recruit) — Long-range fire with basic repair
const hurt = ctx.lowestAlly(true);
if (hurt && hurt.hpRatio < 0.55 && ctx.self.abilityCd === 0 && ctx.dist(ctx.self, hurt) <= 265) {
  return ctx.heal(hurt.id, 'Emergency patch');
}
const enemy = ctx.nearestEnemy();
if (!enemy) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Holding center');
if (enemy.dist <= ctx.self.range && enemy.hasLOS) return ctx.fireAt(enemy.id, 'Rail shot');
return ctx.moveTo(640, enemy.y, 'Repositioning');`,
    }
  }

  if (t === 2) {
    return {
      'red-vanguard': `// Bastion (Tier 2 Phalanx) — Shield Wall & Reflector anchor at center relay
const enemy = ctx.nearestEnemy();
if (!enemy) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Holding Phalanx');
if (ctx.self.module === 'reflect' && ctx.self.moduleCd === 0 && enemy.dist < 220) {
  return ctx.reflect('Phalanx Mirror');
}
if (ctx.self.abilityCd === 0 && (ctx.self.hpRatio < 0.78 || enemy.dist < 220)) {
  return ctx.shield('Phalanx Shield Wall');
}
if (ctx.dist(ctx.self, ctx.beacon) > 55) return ctx.moveTo(ctx.beacon.x + 25, ctx.beacon.y, 'Forming Phalanx');
if (enemy.dist <= ctx.self.range && enemy.hasLOS) return ctx.fireAt(enemy.id, 'Phalanx scatter');
return ctx.moveTo(enemy.x, enemy.y, 'Pressing frontline');`,
      'red-striker': `// Specter (Tier 2 Phalanx) — Protect Bastion and punish exposed shooters
const target = ctx.lowestEnemy();
if (!target) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Sweeping relay');
if (ctx.self.hpRatio < 0.35) return ctx.takeCover(target.id, 'Falling behind wall');
if (target.dist <= ctx.self.range && target.hasLOS) return ctx.fireAt(target.id, 'Focus fire -> ' + target.name);
const van = ctx.allies.find((a) => a.role === 'vanguard');
if (van && ctx.dist(ctx.self, van) > 170) return ctx.moveTo(van.x + 30, van.y - 70, 'Escorting Bastion');
return ctx.moveTo(target.x + 90, target.y, 'Angling shot');`,
      'red-tactician': `// Cipher (Tier 2 Phalanx) — Dedicated pocket healer, Plasma Mines & EMP guard
const hurt = ctx.lowestAlly(true);
if (hurt && hurt.hpRatio < 0.80 && ctx.self.abilityCd === 0) {
  if (ctx.dist(ctx.self, hurt) <= 265) return ctx.heal(hurt.id, 'Pocket heal -> ' + hurt.name);
  return ctx.moveTo(hurt.x + 55, hurt.y, 'Closing to pocket heal');
}
const near = ctx.nearestEnemy();
if (!near) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Advancing');
if (ctx.self.module === 'mine' && ctx.self.moduleCd === 0 && near.dist < 260) {
  return ctx.dropMine((ctx.self.x + near.x) / 2, (ctx.self.y + near.y) / 2, 'Phalanx Plasma Mine');
}
if (ctx.self.secondaryCd === 0 && near.dist <= 310) return ctx.emp(near.id, 'Phalanx EMP snare');
const shot = ctx.enemies.find((e) => e.hasLOS && e.dist <= ctx.self.range);
if (shot) return ctx.fireAt(shot.id, 'Phalanx Rail');
return ctx.moveTo(680, 300, 'Holding rear Phalanx');`,
    }
  }

  if (t === 3) {
    return {
      'red-vanguard': `// Bastion (Tier 3 Syndicate) — Distract frontline while Specter flanks
const enemy = ctx.nearestEnemy();
if (!enemy) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Holding center');
if (ctx.self.module === 'reflect' && ctx.self.moduleCd === 0 && enemy.dist < 230) return ctx.reflect('Syndicate Reflect');
if (ctx.self.abilityCd === 0 && (ctx.self.hpRatio < 0.7 || enemy.dist < 200)) return ctx.shield('Syndicate barrier');
if (enemy.dist <= ctx.self.range && enemy.hasLOS) return ctx.fireAt(enemy.id, 'Pinning ' + enemy.name);
return ctx.moveTo(ctx.beacon.x, enemy.y, 'Pinning center lane');`,
      'red-striker': `// Specter (Tier 3 Syndicate) — Cloak ambush + Overcharge raid + Blink dive
const prey = ctx.enemies.find((e) => e.role === 'tactician') || ctx.lowestEnemy();
if (!prey) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Securing arena');
if (ctx.self.hpRatio < 0.32 && ctx.self.abilityCd === 0) return ctx.dashTo(820, ctx.self.y < 300 ? 100 : 500, 'Shadow blink escape');
if (ctx.self.module === 'cloak' && ctx.self.moduleCd === 0 && ctx.self.cloaked === 0 && prey.dist < 360) {
  return ctx.cloak('Syndicate shadow cloak');
}
const pad = ctx.nearestPad();
if (ctx.self.overcharged === 0 && ctx.self.cloaked === 0 && pad && ctx.dist(ctx.self, pad) < 250) {
  if (ctx.self.abilityCd === 0 && ctx.dist(ctx.self, pad) > 120) return ctx.dashTo(pad.x, pad.y, 'Blink to Overcharge');
  return ctx.moveTo(pad.x, pad.y, 'Overcharging');
}
if (ctx.self.abilityCd === 0 && prey.dist > 220) {
  return ctx.dashTo(prey.x + 85, prey.y < 300 ? prey.y + 90 : prey.y - 90, 'Blink dive -> ' + prey.name);
}
if (prey.dist <= ctx.self.range && prey.hasLOS) return ctx.fireAt(prey.id, 'Assassinating ' + prey.name);
return ctx.moveTo(prey.x + 70, prey.y, 'Stalking ' + prey.name);`,
      'red-tactician': `// Cipher (Tier 3 Syndicate) — Mines + EMP counter-flank & crossfire rail
const hurt = ctx.lowestAlly(true);
if (hurt && hurt.hpRatio < 0.7 && ctx.self.abilityCd === 0 && ctx.dist(ctx.self, hurt) <= 265) {
  return ctx.heal(hurt.id, 'Syndicate repair');
}
const threat = ctx.enemies.find((e) => e.role === 'striker') || ctx.nearestEnemy();
if (!threat) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Moving center');
if (ctx.self.module === 'mine' && ctx.self.moduleCd === 0 && threat.dist < 280) {
  return ctx.dropMine(threat.x, threat.y, 'Counter-flank mine');
}
if (ctx.self.secondaryCd === 0 && threat.dist <= 315) return ctx.emp(threat.id, 'Counter-flank EMP');
const exposed = ctx.enemies.filter((e) => e.hasLOS && e.dist <= ctx.self.range).sort((a, b) => a.hp - b.hp)[0];
if (exposed) return ctx.fireAt(exposed.id, 'Crossfire rail -> ' + exposed.name);
return ctx.moveTo(730, threat.y < 300 ? 450 : 150, 'Crossfire lane');`,
    }
  }

  if (t === 4) {
    return {
      'red-vanguard': `// Bastion (Tier 4 Relay Rush) — Instant beacon rush, Reflector & point-blank scatter
const enemy = ctx.nearestEnemy();
if (!enemy) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Locking relay');
if (ctx.self.module === 'reflect' && ctx.self.moduleCd === 0 && ctx.projectiles.some((p) => p.team !== 'red' && ctx.dist(ctx.self, p) < 140)) {
  return ctx.reflect('Relay Mirror Bounce');
}
if (ctx.self.abilityCd === 0 && (ctx.dist(ctx.self, ctx.beacon) < 90 || ctx.self.hpRatio < 0.72)) {
  return ctx.shield('Relay Fortification');
}
if (ctx.dist(ctx.self, ctx.beacon) > 42 && ctx.beacon.owner !== 'red') {
  return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Rushing Relay Beacon');
}
const focus = ctx.lowestEnemy();
if (focus && focus.dist <= ctx.self.range && focus.hasLOS) return ctx.fireAt(focus.id, 'Clearing relay');
return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Holding center');`,
      'red-striker': `// Specter (Tier 4 Relay Rush) — Cloak + Blink onto Overcharge then shred relay defenders
const focus = ctx.lowestEnemy();
if (!focus) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Capping relay');
if (ctx.self.hpRatio < 0.35) return ctx.takeCover(focus.id, 'Kiting around pillar');
if (ctx.self.module === 'cloak' && ctx.self.moduleCd === 0 && focus.dist < 340) return ctx.cloak('Relay shadow ambush');
if (ctx.tick < 60 && ctx.self.abilityCd === 0) return ctx.dashTo(480, 95, 'Opening North Overcharge');
if (focus.dist <= ctx.self.range && focus.hasLOS) return ctx.fireAt(focus.id, 'Relay focus -> ' + focus.name);
if (ctx.self.abilityCd === 0 && focus.dist > 250) return ctx.dashTo(focus.x + 80, focus.y, 'Closing kill');
return ctx.moveTo(focus.x + 65, focus.y, 'Pressing ' + focus.name);`,
      'red-tactician': `// Cipher (Tier 4 Relay Rush) — Sustain relay anchor, Mine beacon, Conduit bursts & EMP
const hurt = ctx.lowestAlly(true);
if (hurt && hurt.hpRatio < 0.75 && ctx.self.abilityCd === 0) {
  if (ctx.dist(ctx.self, hurt) <= 265) return ctx.heal(hurt.id, 'Relay sustain -> ' + hurt.name);
  return ctx.moveTo(hurt.x + 60, hurt.y, 'Supporting relay');
}
const near = ctx.nearestEnemy();
if (!near) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Locking center');
if (ctx.self.module === 'mine' && ctx.self.moduleCd === 0) return ctx.dropMine(ctx.beacon.x, ctx.beacon.y, 'Mining Relay Beacon');
if (ctx.self.secondaryCd === 0 && near.dist <= 315) return ctx.emp(near.id, 'EMP denial');
const conduit = ctx.conduits.find((c) => c.ready && c.hasLOS && c.dist <= ctx.self.range && ctx.enemies.some((e) => ctx.dist(c, e) <= 150));
if (conduit) return ctx.fireAt(conduit.id, 'Conduit lightning trap');
if (near.dist < 165) return ctx.takeCover(near.id, 'Peeking cover');
const target = ctx.enemies.filter((e) => e.hasLOS && e.dist <= ctx.self.range).sort((a, b) => a.hp - b.hp)[0];
if (target) return ctx.fireAt(target.id, 'Rail execute -> ' + target.name);
return ctx.moveTo(655, 220, 'High-ground angle');`,
    }
  }

  // Tier 5: Adaptive Apex — Tinker-guided tactical decisions + Kinodynamic Geometry & full module mastery
  return {
    'red-vanguard': `// Bastion (Tier 5 Adaptive Apex) — Frame-perfect Reflector, Ballistic Lead Scatter & Tinker frontline
if (ctx.hazards.stormActive && ctx.dist(ctx.self, ctx.hazards.stormCenter) > ctx.hazards.stormRadius - 35) {
  return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Apex storm push');
}
const enemy = ctx.nearestEnemy();
if (!enemy) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Claiming beacon');
const threats = ctx.geom.incomingThreats();
if (threats.length && threats[0].etaTicks <= 8 && threats[0].missDist <= ctx.self.radius + 10) {
  if (ctx.self.module === 'reflect' && ctx.self.moduleCd === 0) return ctx.reflect('Apex Frame Reflect');
  if (ctx.self.reflecting === 0 && ctx.self.shielded === 0) {
    return ctx.moveTo(ctx.self.x + threats[0].dodgeVec.dx * 75, ctx.self.y + threats[0].dodgeVec.dy * 75, 'Apex strafe dodge');
  }
}
if (ctx.self.abilityCd === 0 && (ctx.self.hpRatio < 0.72 || enemy.dist < 195)) {
  return ctx.shield('Apex Aegis Protocol');
}
const stance = await ctx.decide(
  'apex_van_stance',
  'Should Bastion lock the beacon, collapse on the lowest enemy, or cycle pillar cover?',
  ['lock_beacon', 'collapse_kill', 'cycle_cover'],
  { hp: ctx.self.hpRatio, beacon: ctx.beacon.owner, score: ctx.score, enemyDist: Math.round(enemy.dist) }
);
if (stance === 'cycle_cover' && ctx.self.hpRatio < 0.5) {
  const spot = ctx.geom.coverSpot(enemy.id);
  return spot ? ctx.moveTo(spot.x, spot.y, 'Apex shadow cover') : ctx.takeCover(enemy.id, 'Apex cover cycle');
}
const prey = stance === 'collapse_kill' ? (ctx.lowestEnemy() || enemy) : enemy;
if (stance === 'lock_beacon' && ctx.dist(ctx.self, ctx.beacon) > 45 && prey.dist > 155) {
  return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Apex beacon lock');
}
const lead = ctx.geom.leadPoint(prey.id, ctx.self.projSpeed);
if (lead && lead.clearShot && lead.dist <= ctx.self.range + 20) return ctx.fireAtPoint(lead.x, lead.y, 'Apex lead scatter -> ' + prey.name);
return ctx.moveTo(prey.x, prey.y, 'Collapsing on ' + prey.name);`,

    'red-striker': `// Specter (Tier 5 Adaptive Apex) — Kinematic Dodge, Cloak Ambush & Ballistic Lead Plasma
if (ctx.hazards.stormActive && ctx.dist(ctx.self, ctx.hazards.stormCenter) > ctx.hazards.stormRadius - 35) {
  return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Apex storm rotation');
}
const target = ctx.enemies.find((e) => e.role === 'tactician') || ctx.lowestEnemy();
if (!target) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Securing relay');
const threats = ctx.geom.incomingThreats();
if (threats.length && threats[0].etaTicks <= 7 && threats[0].missDist <= ctx.self.radius + 9) {
  const dv = threats[0].dodgeVec;
  if (ctx.self.abilityCd === 0 && ctx.self.hpRatio < 0.55) return ctx.dashTo(ctx.self.x + dv.dx * 150, ctx.self.y + dv.dy * 150, 'Apex blink evade');
  return ctx.moveTo(ctx.self.x + dv.dx * 85, ctx.self.y + dv.dy * 85, 'Apex perpendicular dodge');
}
if (ctx.self.hpRatio < 0.34) {
  const spot = ctx.geom.coverSpot(target.id);
  if (ctx.self.abilityCd === 0 && spot) return ctx.dashTo(spot.x, spot.y, 'Apex cover blink');
  return ctx.takeCover(target.id, 'Apex evade');
}
if (ctx.self.module === 'cloak' && ctx.self.moduleCd === 0 && ctx.self.cloaked === 0 && target.dist < 360) {
  return ctx.cloak('Apex cloak ambush');
}
const tactic = await ctx.decide(
  'apex_str_tactic',
  'Should Specter charge on an Overcharge pad or dive Blue backline right now?',
  ['dive_backline', 'grab_overcharge', 'finish_lowest'],
  { hp: ctx.self.hpRatio, overcharged: ctx.self.overcharged > 0, targetHp: target.hpRatio, score: ctx.score }
);
if (tactic === 'grab_overcharge' && ctx.self.overcharged === 0 && ctx.self.cloaked === 0) {
  const pad = ctx.nearestPad();
  if (pad) {
    if (ctx.self.abilityCd === 0 && ctx.dist(ctx.self, pad) > 130) return ctx.dashTo(pad.x, pad.y, 'Apex pad blink');
    return ctx.moveTo(pad.x, pad.y, 'Charging Apex plasma');
  }
}
const prey = tactic === 'finish_lowest' ? (ctx.lowestEnemy() || target) : target;
const xf = ctx.squad.crossfireAngle(prey.id);
const lead = ctx.geom.leadPoint(prey.id, ctx.self.projSpeed);
if (lead && lead.clearShot && lead.dist <= ctx.self.range + 20) {
  return ctx.fireAtPoint(lead.x, lead.y, (xf && xf.active ? 'Apex crossfire -> ' : 'Apex lead plasma -> ') + prey.name);
}
const bank = ctx.geom.bankShot(prey.id);
if (bank && bank.supported && bank.directBlocked) {
  return ctx.fireAtPoint(bank.aimX, bank.aimY, 'Apex bank-shot -> ' + prey.name);
}
if (ctx.self.abilityCd === 0 && prey.dist > 220) {
  const fp = xf ? xf.flankPoint : { x: prey.x + 85, y: prey.y < 300 ? prey.y + 95 : prey.y - 95 };
  return ctx.dashTo(fp.x, fp.y, 'Apex crossfire blink');
}
return ctx.moveTo(xf ? xf.flankPoint.x : prey.x + 75, xf ? xf.flankPoint.y : prey.y, 'Pinching ' + prey.name);`,

    'red-tactician': `// Cipher (Tier 5 Adaptive Apex) — Bank-Shot Rail Snipes, Crossfire Focus, Rival Pattern Intel & Mines
const hurt = ctx.lowestAlly(true);
if (hurt && hurt.hpRatio < 0.74 && ctx.self.abilityCd === 0) {
  if (ctx.dist(ctx.self, hurt) <= 265) return ctx.heal(hurt.id, 'Apex repair -> ' + hurt.name);
  return ctx.moveTo(hurt.x + 55, hurt.y, 'Closing for repair');
}
const near = ctx.nearestEnemy();
if (!near) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Securing center');
const nearPat = ctx.intel.enemyPattern(near.id);
const threats = ctx.geom.incomingThreats();
if (threats.length && threats[0].etaTicks <= 7 && threats[0].missDist <= ctx.self.radius + 9) {
  return ctx.moveTo(ctx.self.x + threats[0].dodgeVec.dx * 75, ctx.self.y + threats[0].dodgeVec.dy * 75, 'Apex dodge');
}
if (ctx.self.module === 'mine' && ctx.self.moduleCd === 0 && near.dist < 280) {
  return ctx.dropMine((ctx.self.x + near.x) / 2, (ctx.self.y + near.y) / 2, 'Apex proximity mine');
}
if (ctx.self.secondaryCd === 0 && near.dist <= 315) return ctx.emp(near.id, 'Apex EMP -> ' + near.name);
const conduit = ctx.conduits.find((c) => c.ready && c.dist <= ctx.self.range && ctx.geom.raycast(ctx.self.x, ctx.self.y, c.x, c.y).clear && ctx.enemies.some((e) => ctx.dist(c, e) <= 150));
if (conduit) return ctx.fireAt(conduit.id, 'Apex conduit overload');
if (near.dist < (nearPat && nearPat.aggressiveness > 0.62 ? 210 : 175) && ctx.self.hpRatio < 0.72) {
  const spot = ctx.geom.coverSpot(near.id);
  return spot ? ctx.moveTo(spot.x, spot.y, 'Apex shadow kite') : ctx.takeCover(near.id, 'Apex kiting');
}
const focus = ctx.squad.focusTarget();
const sorted = [...ctx.enemies].sort((a, b) => (focus && a.id === focus.targetId ? -1 : focus && b.id === focus.targetId ? 1 : a.hp - b.hp));
for (const e of sorted) {
  const lead = ctx.geom.leadPoint(e.id, ctx.self.projSpeed);
  if (lead && lead.clearShot && lead.dist <= ctx.self.range + 20) return ctx.fireAtPoint(lead.x, lead.y, 'Apex rail lead -> ' + e.name);
}
for (const e of sorted) {
  const bank = ctx.geom.bankShot(e.id);
  if (bank && bank.supported) return ctx.fireAtPoint(bank.aimX, bank.aimY, 'Apex rail bank-shot +25% -> ' + e.name);
}
return ctx.moveTo(695, near.y < 300 ? 440 : 160, 'Acquiring rail lane');`,
  }
}

export function createSquadCodebases(tier = 1) {
  const redCodes = getRivalTierCodes(tier)
  const stores = {}
  for (const [id, code] of Object.entries(BLUE_STARTER_CODES)) {
    stores[id] = createCodebaseStore(code, { author: 'seed', note: 'Starter Blue Doctrine' })
  }
  for (const [id, code] of Object.entries(redCodes)) {
    stores[id] = createCodebaseStore(code, { author: 'seed', note: `Tier ${tier} Rival Doctrine` })
  }
  return stores
}

export function resetRivalCodebasesForTier(stores, tier) {
  const redCodes = getRivalTierCodes(tier)
  for (const [id, code] of Object.entries(redCodes)) {
    stores[id] = createCodebaseStore(code, { author: 'seed', note: `Tier ${tier} Rival Doctrine` })
  }
}

// ---------------------------------------------------------------------------
// Exact Action Validation & 5-Scenario Behavioral Sparring Rehearsal
// ---------------------------------------------------------------------------

const VALID_KINDS = new Set([
  'move', 'fire', 'firePoint', 'dash', 'shield', 'heal', 'emp', 'cover',
  'cloak', 'dropMine', 'deployTurret', 'reflect',
])

export function validateBotAction(value, observation) {
  if (!value || typeof value !== 'object') {
    return 'returned nothing or a non-object. Return an action helper like ctx.moveTo(...), ctx.fireAt(...), ctx.fireAtPoint(x, y), ctx.cloak(), ctx.dropMine(x, y), ctx.deployTurret(), or ctx.reflect().'
  }
  if (!VALID_KINDS.has(value.kind)) {
    return `returned unknown action kind "${String(value.kind)}". Return a valid action helper from BotCtx.`
  }
  if (value.kind === 'move' || value.kind === 'firePoint' || value.kind === 'dash' || value.kind === 'dropMine') {
    if (!Number.isFinite(Number(value.x)) || !Number.isFinite(Number(value.y))) {
      return `returned ${value.kind} with non-finite coordinates. Pass numeric (x, y) coordinates.`
    }
  }
  if (value.kind === 'fire') {
    const enemyIds = new Set((observation.enemies || []).map((e) => e.id))
    const conduitIds = new Set((observation.conduits || []).filter((c) => c.ready).map((c) => c.id))
    if (!enemyIds.size && !conduitIds.size) {
      return 'called ctx.fireAt when ctx.enemies is empty. Check if (!enemy) and move to ctx.beacon instead.'
    }
    if (!value.targetId || (!enemyIds.has(value.targetId) && !conduitIds.has(value.targetId))) {
      return `called ctx.fireAt with invalid targetId "${String(value.targetId)}". Pass an id from ctx.enemies or a ready conduit from ctx.conduits.`
    }
  }
  if (value.kind === 'emp') {
    const enemyIds = new Set((observation.enemies || []).map((e) => e.id))
    if (!enemyIds.size) {
      return 'called ctx.emp when ctx.enemies is empty. Check if (!enemy) and move to ctx.beacon instead.'
    }
    if (!value.targetId || !enemyIds.has(value.targetId)) {
      return `called ctx.emp with invalid targetId "${String(value.targetId)}". Pass an id from ctx.enemies.`
    }
  }
  if (value.kind === 'heal') {
    const validAllies = new Set([observation.self.id, ...(observation.allies || []).map((a) => a.id)])
    if (!value.allyId || !validAllies.has(value.allyId)) {
      return `called ctx.heal with invalid allyId "${String(value.allyId)}". Pass ctx.self.id or an id from ctx.allies.`
    }
  }
  if (value.kind === 'cover') {
    const enemyIds = new Set((observation.enemies || []).map((e) => e.id))
    if (!enemyIds.size) {
      return 'called ctx.takeCover when ctx.enemies is empty. Move to ctx.beacon when no enemies remain.'
    }
    if (!value.threatId || !enemyIds.has(value.threatId)) {
      return `called ctx.takeCover with invalid threatId "${String(value.threatId)}". Pass an enemy id from ctx.enemies.`
    }
  }
  return null
}

function makeSparringObservation({ role = 'vanguard', team = 'blue', module = null, selfOverrides = {}, allies = [], enemies = [], beaconOverrides = {}, projectiles = [], hazards = null } = {}) {
  const spec = ROLES[role]
  const resolvedModule = module !== undefined && module !== null ? module : DEFAULT_LOADOUTS[`${team}-${role}`] || null
  const self = {
    id: `${team}-${role}`,
    name: role === 'vanguard' ? 'Aegis' : role === 'striker' ? 'Viper' : 'Oracle',
    team,
    role,
    x: team === 'blue' ? 320 : 640,
    y: 300,
    vx: 0,
    vy: 0,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    hpRatio: 1,
    alive: true,
    radius: spec.radius,
    range: spec.range,
    speed: spec.speed,
    projSpeed: spec.projSpeed,
    fireCd: 0,
    abilityCd: 0,
    secondaryCd: 0,
    module: resolvedModule,
    moduleCd: 0,
    shielded: 0,
    empSlowed: 0,
    overcharged: 0,
    cloaked: 0,
    reflecting: 0,
    portalCd: 0,
    hasLOS: true,
    dist: 0,
    ...selfOverrides,
  }
  self.hpRatio = Math.round((self.hp / self.maxHp) * 1000) / 1000
  const enemyTeam = team === 'blue' ? 'red' : 'blue'
  const normEnemy = (e, idx) => ({
    id: e.id || `${enemyTeam}-${e.role || 'striker'}-${idx}`,
    name: e.name || 'Rival',
    team: enemyTeam,
    role: e.role || 'striker',
    x: e.x ?? 520,
    y: e.y ?? 300,
    vx: e.vx ?? 0,
    vy: e.vy ?? 0,
    hp: e.hp ?? 80,
    maxHp: e.maxHp ?? 85,
    hpRatio: Math.round(((e.hp ?? 80) / (e.maxHp ?? 85)) * 1000) / 1000,
    alive: true,
    radius: ROLES[e.role || 'striker'].radius,
    range: ROLES[e.role || 'striker'].range,
    speed: ROLES[e.role || 'striker'].speed,
    projSpeed: ROLES[e.role || 'striker'].projSpeed,
    fireCd: 0,
    abilityCd: 0,
    secondaryCd: 0,
    module: DEFAULT_LOADOUTS[`${enemyTeam}-${e.role || 'striker'}`] || null,
    moduleCd: 0,
    shielded: 0,
    empSlowed: 0,
    overcharged: 0,
    cloaked: 0,
    reflecting: 0,
    portalCd: 0,
    hasLOS: e.hasLOS ?? true,
    dist: Math.round(Math.hypot((e.x ?? 520) - self.x, (e.y ?? 300) - self.y)),
  })
  const normAlly = (a, idx) => ({
    id: a.id || `${team}-${a.role || 'vanguard'}-${idx}`,
    name: a.name || 'Ally',
    team,
    role: a.role || 'vanguard',
    x: a.x ?? self.x - 60,
    y: a.y ?? self.y + 40,
    vx: a.vx ?? 0,
    vy: a.vy ?? 0,
    hp: a.hp ?? 50,
    maxHp: a.maxHp ?? 140,
    hpRatio: Math.round(((a.hp ?? 50) / (a.maxHp ?? 140)) * 1000) / 1000,
    alive: true,
    radius: ROLES[a.role || 'vanguard'].radius,
    range: ROLES[a.role || 'vanguard'].range,
    speed: ROLES[a.role || 'vanguard'].speed,
    projSpeed: ROLES[a.role || 'vanguard'].projSpeed,
    fireCd: 0,
    abilityCd: 0,
    secondaryCd: 0,
    module: DEFAULT_LOADOUTS[`${team}-${a.role || 'vanguard'}`] || null,
    moduleCd: 0,
    shielded: 0,
    empSlowed: 0,
    overcharged: 0,
    cloaked: 0,
    reflecting: 0,
    portalCd: 0,
    hasLOS: true,
    dist: Math.round(Math.hypot((a.x ?? self.x - 60) - self.x, (a.y ?? self.y + 40) - self.y)),
  })
  const conduits = createInitialConduits().map((c) => ({
    ...c,
    hasLOS: true,
    dist: Math.round(Math.hypot(c.x - self.x, c.y - self.y)),
  }))
  const normEnemies = enemies.map(normEnemy)
  const intelPatterns = Object.fromEntries(
    normEnemies.map((e) => [
      e.id,
      {
        botId: e.id,
        name: e.name,
        role: e.role,
        aggressiveness: e.role === 'striker' ? 0.72 : e.role === 'vanguard' ? 0.61 : 0.34,
        avgRange: e.role === 'tactician' ? 355 : e.role === 'striker' ? 210 : 185,
        strafeBias: e.role === 'striker' ? 0.32 : 0.05,
        usesLeadShots: e.role === 'tactician',
        prefersBeacon: e.role === 'vanguard',
        moduleCadence: 0.9,
        archetype: e.role === 'tactician' ? 'sniper' : e.role === 'striker' ? 'rusher' : 'anchor',
        samples: 80,
      },
    ]),
  )
  return {
    now: 2500,
    arena: { width: ARENA_W, height: ARENA_H, id: 'classic-colosseum', name: 'Classic Colosseum' },
    tick: 50,
    maxTicks: 1000,
    round: 1,
    score: { blue: 25, red: 25, goal: 100 },
    self,
    allies: allies.map(normAlly),
    enemies: normEnemies,
    pillars: createInitialPillars(),
    pads: createInitialPads(),
    portals: createInitialPortals(),
    conduits,
    mines: [],
    turrets: [],
    hazards: hazards || { beams: [], stormActive: false, stormRadius: 600, stormCenter: { x: 480, y: 300 } },
    beacon: { x: 480, y: 300, radius: 58, control: 0, owner: null, contested: false, ...beaconOverrides },
    projectiles,
    signals: [],
    intelPatterns,
    state: {},
  }
}

export function buildSparringScenarios(role = 'vanguard', team = 'blue', module = null) {
  const enemyTeam = team === 'blue' ? 'red' : 'blue'
  const spec = ROLES[role]
  return [
    {
      label: 'Under heavy fire (incoming shots & low HP)',
      observation: makeSparringObservation({
        role,
        team,
        module,
        selfOverrides: { hp: Math.round(spec.maxHp * 0.34), x: 310, y: 240, abilityCd: 0, moduleCd: 0 },
        allies: [{ id: `${team}-ally1`, role: role === 'vanguard' ? 'tactician' : 'vanguard', x: 240, y: 300, hp: 90, maxHp: 140 }],
        enemies: [
          { id: `${enemyTeam}-vanguard`, name: 'Bastion', role: 'vanguard', x: 455, y: 245, vx: -40, vy: 85, hp: 110, maxHp: 140, hasLOS: true },
          { id: `${enemyTeam}-striker`, name: 'Specter', role: 'striker', x: 470, y: 195, vx: -95, vy: 110, hp: 70, maxHp: 85, hasLOS: true },
        ],
        projectiles: [{ id: 1, team: enemyTeam, x: 375, y: 242, vx: -540, vy: 0, damage: 15, kind: 'plasma' }],
      }),
    },
    {
      label: 'Low-HP ally nearby',
      observation: makeSparringObservation({
        role,
        team,
        module,
        selfOverrides: { x: 300, y: 310, abilityCd: 0, secondaryCd: 0, moduleCd: 0 },
        allies: [{ id: `${team}-hurt`, name: 'HurtAlly', role: role === 'vanguard' ? 'striker' : 'vanguard', x: 350, y: 360, hp: 36, maxHp: 140 }],
        enemies: [{ id: `${enemyTeam}-tactician`, name: 'Cipher', role: 'tactician', x: 600, y: 310, hp: 85, maxHp: 95, hasLOS: true }],
      }),
    },
    {
      label: 'Enemy exposed near Energy Conduit',
      observation: makeSparringObservation({
        role,
        team,
        module,
        selfOverrides: { x: 330, y: 185, fireCd: 0, abilityCd: 40, moduleCd: 0 },
        allies: [{ id: `${team}-ally2`, role: 'vanguard', x: 380, y: 290, hp: 120, maxHp: 140 }],
        enemies: [{ id: `${enemyTeam}-striker`, name: 'Specter', role: 'striker', x: 495, y: 195, hp: 50, maxHp: 85, hasLOS: true }],
      }),
    },
    {
      label: 'Overtime Storm & diving Striker check',
      observation: makeSparringObservation({
        role,
        team,
        module,
        selfOverrides: { x: 260, y: 410, abilityCd: 0, secondaryCd: 0, moduleCd: 0 },
        allies: [{ id: `${team}-ally3`, role: 'vanguard', x: 440, y: 300, hp: 115, maxHp: 140 }],
        enemies: [
          { id: `${enemyTeam}-striker`, name: 'Specter', role: 'striker', x: 450, y: 400, hp: 75, maxHp: 85, hasLOS: true },
          { id: `${enemyTeam}-tactician`, name: 'Cipher', role: 'tactician', x: 740, y: 200, hp: 90, maxHp: 95, hasLOS: false },
        ],
        beaconOverrides: { contested: true, control: 10 },
        hazards: { beams: [], stormActive: true, stormRadius: 240, stormCenter: { x: 480, y: 300 } },
      }),
    },
    {
      label: 'Beacon uncontested (no enemies visible)',
      observation: makeSparringObservation({
        role,
        team,
        module,
        selfOverrides: { x: 280, y: 300 },
        allies: [],
        enemies: [],
        beaconOverrides: { owner: null, control: 0 },
      }),
    },
  ]
}

/**
 * Typecheck + 5-scenario QuickJS sparring rehearsal before any bot codebase is deployed.
 */
export async function verifyBotCode(code, { role = 'vanguard', team = 'blue', module = null, before = null, requireChange = false } = {}) {
  const scenarios = buildSparringScenarios(role, team, module)
  return verifyBehavior(code, BOT_CONTRACT, scenarios, {
    install: installBotHelpers,
    accept: (value, scene) => validateBotAction(value, scene.observation),
    ctx: 'BotCtx',
    result: 'BotAction',
    name: 'decideAction',
    steps: 600,
    memoryMB: 12,
    before,
    requireChange,
  })
}

/**
 * Execute one bot's TypeScript routine inside QuickJS on the current match state.
 * Returns { kind: 'done', action, pings, state } or { kind: 'ask', key, question, options, evidence }
 * or { kind: 'error', message }.
 */
export async function evaluateBot(state, bot, code, { replies = [] } = {}) {
  const obs = buildObservation(state, bot)
  try {
    const out = await run(code, obs, {
      install: installBotHelpers,
      replies,
      seed: state.seed + state.tick * 37 + bot.slot * 101,
      name: 'decideAction',
      steps: 600,
      memoryMB: 12,
    })
    if (out.kind === 'ask') {
      return out
    }
    const problem = validateBotAction(out.value, obs)
    if (problem) {
      return { kind: 'error', message: `Invalid action: ${problem}` }
    }
    const nextState = out.state && typeof out.state === 'object' ? out.state : {}
    const pings = Array.isArray(nextState.__pings) ? nextState.__pings.slice(0, 3) : []
    delete nextState.__pings
    const geom = nextState.__geom && typeof nextState.__geom === 'object' ? nextState.__geom : null
    delete nextState.__geom
    return { kind: 'done', action: out.value, pings, geom, state: nextState }
  } catch (error) {
    return { kind: 'error', message: error?.message || String(error) }
  }
}
