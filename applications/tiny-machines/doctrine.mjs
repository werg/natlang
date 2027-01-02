// Cloudlift: Skyward Rescue — Executable Pilot Flight Doctrine Harness.
// Runs Pip, Roo, and Vex TypeScript doctrines inside Native V8 (../routines/sandbox.mjs),
// resolves ctx.decide() via Tinker fast logprob scoring, authors/repairs doctrines via
// Tinker Architect + semanticRepair + verifyBehavior, manages Squad Memory & Autonomous Proposals,
// and powers the solvability-checked Custom Mission Forge.
import { readFileSync } from 'node:fs'
import { loadVirtualNatlang } from '@natlang/node'
import { semanticRepair } from '@natlang/node/std'
import { run } from '../routines/sandbox.mjs'
import {
  createCodebaseStore,
  verifyBehavior,
  createTelemetryBus,
  diffLines,
  createKnowledgeLedger,
  createLiveCodingLoop,
} from '../routines/harness.mjs'
import { localTier, frontierTier, decided, probeTinkerHealth } from '../routines/tiers.mjs'
import {
  ISLANDS,
  BASE_POS,
  PILOTS,
  weatherAt,
  fuelCost,
  canAfford,
  normalizeOrders,
  cargo,
  shieldedIsland,
  detectSynergies,
  total,
  normalizeCustomMission,
  checkMissionSolvability,
  calibrateMissionForSolvability,
  stormForecast,
  computeAeroVector,
  computeFuelIntegral,
  buildAeroSnapshot,
  jetStreamAt,
  jetStreamRelation,
  islandPosOf,
  canMidAirRendezvous,
} from './public/flight.js'

const readText = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

export const PILOT_CONTRACT = readText('./pilot.d.ts')

const mindTypes = readText('./mind/types.ts')
const loadNl = (name) =>
  loadVirtualNatlang({ 'types.ts': mindTypes, [name + '.nl']: readText(`./mind/${name}.nl`) }, name + '.nl')

export const mindFns = {
  dispatch: loadNl('dispatch'),
  doctrine: loadNl('doctrine'),
  radio: loadNl('radio'),
  debrief: loadNl('debrief'),
  proposal: loadNl('proposal'),
  missionForge: loadNl('mission_forge'),
}

// Installed inside QuickJS guest — MUST stay self-contained with zero outer closures.
export function installPilotHelpers(ctx) {
  const aeroData = ctx._aero || null
  const inboxSeed = Array.isArray(ctx._radioInbox) ? ctx._radioInbox : []
  delete ctx._aero
  delete ctx._radioInbox

  const r3 = (n) => Math.round(n * 1000) / 1000
  const defaultCoords = [
    { id: 'pine-peak', name: 'Pine Peak', dist: 1, pos: { x: -7.4, y: 0.55, z: -4.6 } },
    { id: 'honey-hill', name: 'Honey Hill', dist: 1, pos: { x: 7.4, y: 0.45, z: -4.6 } },
    { id: 'rose-rock', name: 'Rose Rock', dist: 1, pos: { x: -0.2, y: -0.35, z: 7.2 } },
    { id: 'frost-point', name: 'Frost Point', dist: 2, pos: { x: -11.2, y: 1.1, z: 3.6 } },
    { id: 'coral-spire', name: 'Coral Spire', dist: 2, pos: { x: 11.2, y: 1.0, z: 3.6 } },
    { id: 'amber-mesa', name: 'Amber Mesa', dist: 2, pos: { x: 0.0, y: 1.45, z: -9.8 } },
  ]
  const basePos = (aeroData && aeroData.basePos) || { x: 0, y: 0, z: 0 }
  const islMeta =
    aeroData && Array.isArray(aeroData.islands) && aeroData.islands.length
      ? aeroData.islands
      : defaultCoords.map((d, i) => ({
          ...d,
          fuelDrop: Boolean(ctx.islands && ctx.islands[i] && ctx.islands[i].fuelDrop),
        }))

  const resolveNode = (rawId) => {
    const key = String(rawId == null ? '' : rawId).trim().toLowerCase()
    if (key === 'base' || key === 'home' || key === 'beacon' || key === 'home-beacon') {
      return { id: 'base', idx: null, pos: basePos }
    }
    const idx = islMeta.findIndex((a) => a.id === key || String(a.name || '').toLowerCase() === key)
    if (idx === -1) return null
    return { id: islMeta[idx].id, idx, pos: islMeta[idx].pos }
  }

  const weatherOf = (offset) => {
    if (aeroData && Array.isArray(aeroData.weatherByOffset) && aeroData.weatherByOffset[offset]) {
      return aeroData.weatherByOffset[offset]
    }
    const findIdx = (slug) => (slug ? islMeta.findIndex((a) => a.id === slug) : -1)
    const norm = (idx) => (idx >= 0 ? idx : null)
    const w = ctx.weather || {}
    const jf = norm(findIdx(w.jetStreamFrom))
    const jt = norm(findIdx(w.jetStreamTo))
    return {
      gust: norm(findIdx(w.gustIsland)),
      lightning: norm(findIdx(w.lightningIsland)),
      cyclone: norm(findIdx(w.cycloneIsland)),
      tailwind: norm(findIdx(w.tailwindIsland)),
      thermal: norm(findIdx(w.thermalIsland)),
      ashCloud: norm(findIdx(w.ashCloudIsland)),
      jetStream: jf !== null && jt !== null && jf !== jt ? { from: jf, to: jt } : null,
    }
  }

  const pointToSegDist = (px, pz, ax, az, bx, bz) => {
    const abx = bx - ax
    const abz = bz - az
    const len2 = abx * abx + abz * abz
    if (len2 < 1e-8) return Math.hypot(px - ax, pz - az)
    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / len2))
    return Math.hypot(px - (ax + abx * t), pz - (az + abz * t))
  }

  const segsCross = (ax, az, bx, bz, cx, cz, dx, dz) => {
    const cr = (px, pz, qx, qz, rx, rz) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px)
    const d1 = cr(ax, az, bx, bz, cx, cz)
    const d2 = cr(ax, az, bx, bz, dx, dz)
    const d3 = cr(cx, cz, dx, dz, ax, az)
    const d4 = cr(cx, cz, dx, dz, bx, bz)
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
  }

  const segToSegDist = (ax, az, bx, bz, cx, cz, dx, dz) => {
    if (segsCross(ax, az, bx, bz, cx, cz, dx, dz)) return 0
    return Math.min(
      pointToSegDist(ax, az, cx, cz, dx, dz),
      pointToSegDist(bx, bz, cx, cz, dx, dz),
      pointToSegDist(cx, cz, ax, az, bx, bz),
      pointToSegDist(dx, dz, ax, az, bx, bz),
    )
  }

  const jetInfo = (offset = 0) => {
    const off = Math.max(0, Math.min(5, Math.round(Number(offset) || 0)))
    const w = weatherOf(off)
    const js = w.jetStream
    if (!js || !islMeta[js.from] || !islMeta[js.to]) {
      return {
        active: false,
        fromId: null,
        toId: null,
        fromName: null,
        toName: null,
        ux: 0,
        uz: 0,
        headingRad: 0,
        speed: 0,
        slingshotFuelCost: 0,
        scoreBonus: 0,
      }
    }
    const fp = islMeta[js.from].pos
    const tp = islMeta[js.to].pos
    const dx = tp.x - fp.x
    const dz = tp.z - fp.z
    const len = Math.hypot(dx, dz) || 1
    const ux = dx / len
    const uz = dz / len
    return {
      active: true,
      fromId: islMeta[js.from].id,
      toId: islMeta[js.to].id,
      fromName: islMeta[js.from].name,
      toName: islMeta[js.to].name,
      ux: r3(ux),
      uz: r3(uz),
      headingRad: r3(Math.atan2(dz, dx)),
      speed: 1.65,
      slingshotFuelCost: 0,
      scoreBonus: 75,
    }
  }

  const jetRel = (fromPos, toPos, fromIdx, toIdx, offset = 0) => {
    const w = weatherOf(offset)
    const js = w.jetStream
    if (!js || !islMeta[js.from] || !islMeta[js.to]) return { alignment: 'none', crossingFactor: 0 }
    if (toIdx !== null && toIdx === js.to && fromIdx !== js.to) return { alignment: 'with', crossingFactor: 0 }
    if (fromIdx === js.to && toIdx === js.from) return { alignment: 'against', crossingFactor: 0.45 }
    const fp = islMeta[js.from].pos
    const tp = islMeta[js.to].pos
    const jdx = tp.x - fp.x
    const jdz = tp.z - fp.z
    const jlen = Math.hypot(jdx, jdz) || 1
    const jux = jdx / jlen
    const juz = jdz / jlen
    const fdx = toPos.x - fromPos.x
    const fdz = toPos.z - fromPos.z
    const flen = Math.hypot(fdx, fdz)
    if (flen < 1e-6) return { alignment: 'none', crossingFactor: 0 }
    const absDot = Math.abs((fdx / flen) * jux + (fdz / flen) * juz)
    const sd = segToSegDist(fromPos.x, fromPos.z, toPos.x, toPos.z, fp.x, fp.z, tp.x, tp.z)
    if (sd < 3.6 && absDot < 0.58) {
      return { alignment: 'perpendicular', crossingFactor: r3((1 - absDot) * Math.max(0.3, 1 - sd / 4.2)) }
    }
    return { alignment: 'none', crossingFactor: 0 }
  }

  const sampleWind = (x, z, offset) => {
    const w = weatherOf(offset)
    const theta = ((ctx.turn || 1) - 1 + offset) * 0.65 + 0.35
    let wx = Math.cos(theta) * 0.42
    let wz = Math.sin(theta) * 0.42
    let shear = 0.08
    if (w.jetStream && islMeta[w.jetStream.from] && islMeta[w.jetStream.to]) {
      const fp = islMeta[w.jetStream.from].pos
      const tp = islMeta[w.jetStream.to].pos
      const jdx = tp.x - fp.x
      const jdz = tp.z - fp.z
      const jlen = Math.hypot(jdx, jdz) || 1
      const jux = jdx / jlen
      const juz = jdz / jlen
      const perp = pointToSegDist(x, z, fp.x, fp.z, tp.x, tp.z)
      const inf = Math.exp(-(perp * perp) / 9.5)
      wx += jux * 1.65 * inf
      wz += juz * 1.65 * inf
      shear += 0.72 * inf
    }
    if (w.tailwind !== null && islMeta[w.tailwind]) {
      const tp = islMeta[w.tailwind].pos
      const len = Math.hypot(tp.x, tp.z) || 1
      const ux = tp.x / len
      const uz = tp.z / len
      const proj = x * ux + z * uz
      const perp = Math.abs(-uz * x + ux * z)
      const along =
        proj >= -1.5 && proj <= len + 2.5
          ? 1
          : Math.exp(-Math.pow(Math.max(0, proj - len - 2.5, -1.5 - proj), 2) / 12)
      const inf = along * Math.exp(-(perp * perp) / 16)
      wx += ux * 0.95 * inf
      wz += uz * 0.95 * inf
    }
    if (w.gust !== null && islMeta[w.gust]) {
      const gp = islMeta[w.gust].pos
      const len = Math.hypot(gp.x, gp.z) || 1
      const px = -gp.z / len
      const pz = gp.x / len
      const d2 = (x - gp.x) * (x - gp.x) + (z - gp.z) * (z - gp.z)
      const inf = Math.exp(-d2 / 26)
      wx += px * 1.15 * inf
      wz += pz * 1.15 * inf
      shear += 0.9 * inf
    }
    if (w.thermal !== null && islMeta[w.thermal]) {
      const thp = islMeta[w.thermal].pos
      const dx = x - thp.x
      const dz = z - thp.z
      const d2 = dx * dx + dz * dz
      const inf = Math.exp(-d2 / 18)
      const r = Math.hypot(dx, dz) || 1
      wx += (-dz / r) * 0.35 * inf
      wz += (dx / r) * 0.35 * inf
    }
    if (w.cyclone !== null && islMeta[w.cyclone]) {
      const cp = islMeta[w.cyclone].pos
      const dx = x - cp.x
      const dz = z - cp.z
      const d2 = dx * dx + dz * dz
      const r = Math.hypot(dx, dz) || 0.5
      const inf = Math.exp(-d2 / 28)
      wx += ((-dz / r) * 1.45 - (dx / r) * 0.35) * inf
      wz += ((dx / r) * 1.45 - (dz / r) * 0.35) * inf
      shear += 1.35 * inf
    }
    return { wx, wz, shear }
  }

  ctx.aero = {
    jetStream(turnOffset = 0) {
      return jetInfo(turnOffset)
    },

    vector(fromId, toId) {
      const from = resolveNode(fromId)
      const to = resolveNode(toId)
      if (!from) throw new Error(`Unknown fromId "${fromId}". Use "base" or an island id like "pine-peak".`)
      if (!to) throw new Error(`Unknown toId "${toId}". Use "base" or an island id like "pine-peak".`)
      const dx = to.pos.x - from.pos.x
      const dy = to.pos.y - from.pos.y
      const dz = to.pos.z - from.pos.z
      const dist = Math.hypot(dx, dy, dz)
      const horiz = Math.hypot(dx, dz)
      const bearingRad = horiz > 1e-6 ? Math.atan2(dz, dx) : 0
      const ux = horiz > 1e-6 ? dx / horiz : 1
      const uz = horiz > 1e-6 ? dz / horiz : 0
      let wxSum = 0
      let wzSum = 0
      let shearSum = 0
      const fracs = [0.25, 0.5, 0.75]
      for (let i = 0; i < fracs.length; i++) {
        const f = fracs[i]
        const s = sampleWind(from.pos.x + dx * f, from.pos.z + dz * f, 0)
        wxSum += s.wx
        wzSum += s.wz
        shearSum += s.shear
      }
      const wx = wxSum / 3
      const wz = wzSum / 3
      const avgShear = shearSum / 3
      const w0 = weatherOf(0)
      const destInfo = to.idx !== null && Array.isArray(ctx.islands) ? ctx.islands[to.idx] : null
      const destShielded = Boolean(
        destInfo ? destInfo.shielded : aeroData && aeroData.shieldedIdx === to.idx && to.idx !== null,
      )
      let windDot = wx * ux + wz * uz
      let crosswindLoad = Math.abs(-uz * wx + ux * wz)
      const rel = jetRel(from.pos, to.pos, from.idx, to.idx, 0)
      if (rel.alignment === 'with') {
        windDot = Math.max(windDot, 1.35)
        crosswindLoad *= 0.2
      } else if (rel.alignment === 'perpendicular') {
        crosswindLoad += 0.95 * rel.crossingFactor
      } else if (rel.alignment === 'against') {
        windDot = Math.min(windDot, -1.1)
        crosswindLoad += 0.35
      }
      if (destShielded) crosswindLoad *= 0.25
      if (to.idx !== null && w0.tailwind === to.idx && from.idx === null) {
        windDot = Math.max(windDot, 0.75)
      }
      let projectedFuel = 0
      if (to.idx !== null) {
        if (rel.alignment === 'with') {
          projectedFuel = 0
        } else if (destInfo && typeof destInfo.fuelCost === 'number') {
          projectedFuel = destInfo.fuelCost
        } else {
          const baseDist = islMeta[to.idx].dist || 1
          const disc = (w0.tailwind === to.idx ? 1 : 0) + ((ctx.speedBoost || 0) > 0 ? 1 : 0)
          const drag = w0.cyclone === to.idx ? 1 : 0
          projectedFuel = Math.max(1, baseDist + drag - disc)
        }
      }
      let turbulenceRisk = Math.min(1, crosswindLoad * 0.28 + avgShear * 0.22)
      if (destShielded) {
        turbulenceRisk = 0.05
      } else if (to.idx !== null) {
        if (w0.gust === to.idx) turbulenceRisk += 0.34
        if (w0.lightning === to.idx) turbulenceRisk += 0.52
        if (w0.cyclone === to.idx) turbulenceRisk += 0.8
        if (w0.ashCloud === to.idx) turbulenceRisk += 0.22
        if (rel.alignment === 'perpendicular') turbulenceRisk += 0.36 * rel.crossingFactor
        if (rel.alignment === 'with') turbulenceRisk = Math.max(0.03, turbulenceRisk - 0.14)
        if (w0.tailwind === to.idx) turbulenceRisk = Math.max(0.04, turbulenceRisk - 0.1)
      }
      turbulenceRisk = Math.max(0, Math.min(1, turbulenceRisk))
      return {
        fromId: from.id,
        toId: to.id,
        dx: r3(dx),
        dy: r3(dy),
        dz: r3(dz),
        dist: r3(dist),
        bearingRad: r3(bearingRad),
        windDot: r3(windDot),
        crosswindLoad: r3(crosswindLoad),
        projectedFuel,
        turbulenceRisk: r3(turbulenceRisk),
        jetAlignment: rel.alignment,
      }
    },

    fuelIntegral(routeIds) {
      if (!Array.isArray(routeIds) || routeIds.length === 0) {
        throw new Error('ctx.aero.fuelIntegral(routeIds) requires a non-empty array of island IDs (or "base").')
      }
      const maxFuel = ctx.maxFuel || 4
      let curFuel = typeof ctx.fuel === 'number' ? ctx.fuel : maxFuel
      let curSpeed = ctx.speedBoost || 0
      const usedDrops = {}
      const legs = []
      const normalized = []
      let minReserve = curFuel
      let totalCost = 0
      let thermalGain = 0
      let canisterRefill = 0
      let jetStreamSavings = 0
      let allFeasible = true
      const cap = Math.min(6, routeIds.length)

      for (let k = 0; k < cap; k++) {
        const raw = String(routeIds[k] == null ? '' : routeIds[k]).trim().toLowerCase()
        const legTurn = (ctx.turn || 1) + k
        if (raw === 'base' || raw === 'refuel' || raw === 'home') {
          curFuel = maxFuel
          curSpeed = 0
          normalized.push('base')
          legs.push({
            islandId: 'base',
            turn: legTurn,
            cost: 0,
            thermalBonus: 0,
            canisterBonus: 0,
            jetSlingshot: false,
            fuelAfter: curFuel,
            feasible: true,
          })
          continue
        }
        const node = resolveNode(raw)
        if (!node || node.idx === null) {
          throw new Error(`Unknown route island "${routeIds[k]}" in fuelIntegral(). Use island IDs or "base".`)
        }
        const idx = node.idx
        normalized.push(node.id)
        const fw = weatherOf(k)
        const islInfo = Array.isArray(ctx.islands) ? ctx.islands[idx] : null
        const baseDist = (islInfo && islInfo.dist) || islMeta[idx].dist || 1
        const isShielded0 = k === 0 && Boolean(islInfo ? islInfo.shielded : aeroData && aeroData.shieldedIdx === idx)
        const jetSlingshot = Boolean(fw.jetStream && fw.jetStream.to === idx)
        const disc = (fw.tailwind === idx ? 1 : 0) + (curSpeed > 0 ? 1 : 0)
        const drag = fw.cyclone === idx && !isShielded0 ? 1 : 0
        const cost = jetSlingshot ? 0 : Math.max(1, baseDist + drag - disc)
        if (jetSlingshot) jetStreamSavings += baseDist

        totalCost += cost
        const afterSpend = curFuel - cost
        const legFeasible = afterSpend >= 0
        if (!legFeasible) allFeasible = false
        if (afterSpend < minReserve) minReserve = afterSpend

        let canisterBonus = 0
        const hasDrop = Boolean((islInfo && islInfo.fuelDrop) || islMeta[idx].fuelDrop)
        if (hasDrop && !usedDrops[idx]) {
          usedDrops[idx] = true
          canisterBonus = 2
          canisterRefill += 2
        }
        let thermalBonus = 0
        let nextSpeed = 0
        if (fw.thermal === idx) {
          thermalBonus = 1
          thermalGain += 1
          nextSpeed = 1
        }
        curFuel = legFeasible ? Math.min(maxFuel, afterSpend + canisterBonus + thermalBonus) : afterSpend
        curSpeed = legFeasible ? nextSpeed : 0
        legs.push({
          islandId: node.id,
          turn: legTurn,
          cost,
          thermalBonus,
          canisterBonus,
          jetSlingshot,
          fuelAfter: curFuel,
          feasible: legFeasible,
        })
      }

      return {
        routeIds: normalized,
        feasible: allFeasible && minReserve >= 0,
        minReserve,
        endFuel: curFuel,
        totalCost,
        thermalGain,
        canisterRefill,
        jetStreamSavings,
        legs,
      }
    },

    stormForecast(turnsAhead = 2) {
      const n = Math.max(1, Math.min(4, Math.round(Number(turnsAhead) || 2)))
      if (aeroData && Array.isArray(aeroData.forecast) && aeroData.forecast.length) {
        return aeroData.forecast.slice(0, n).map((entry) => ({
          ...entry,
          maydayDrift: entry.maydayDrift ? { ...entry.maydayDrift } : null,
          closingIslands: Array.isArray(entry.closingIslands) ? entry.closingIslands.slice() : [],
        }))
      }
      const out = []
      for (let k = 1; k <= n; k++) {
        const fw = weatherOf(k)
        const idOf = (idx) => (idx !== null && islMeta[idx] ? islMeta[idx].id : null)
        const closing = Array.isArray(ctx.islands)
          ? ctx.islands.filter((a) => a.left > 0 && a.turnsLeft === k + 1).map((a) => a.id)
          : []
        out.push({
          turnsAhead: k,
          turn: (ctx.turn || 1) + k,
          gustIsland: idOf(fw.gust),
          lightningIsland: idOf(fw.lightning),
          cycloneIsland: idOf(fw.cyclone),
          cycloneRiskIsland: idOf(fw.cyclone),
          tailwindIsland: idOf(fw.tailwind),
          thermalIsland: idOf(fw.thermal),
          ashCloudIsland: idOf(fw.ashCloud),
          jetStreamFrom: fw.jetStream ? idOf(fw.jetStream.from) : null,
          jetStreamTo: fw.jetStream ? idOf(fw.jetStream.to) : null,
          maydayDrift: null,
          closingIslands: closing,
        })
      }
      return out
    },
  }

  ctx.state ??= {}
  ctx.state.__radioOutbox = []
  ctx.radio = {
    broadcast(tag, payload = {}) {
      const cleanTag = String(tag == null ? '' : tag).trim()
      if (!cleanTag) throw new Error('ctx.radio.broadcast(tag, payload) requires a non-empty string tag.')
      const safePayload =
        payload && typeof payload === 'object' ? JSON.parse(JSON.stringify(payload)) : { value: payload }
      const pkt = {
        from: ctx.pilot,
        tag: cleanTag.slice(0, 40),
        payload: safePayload,
        turn: ctx.turn || 1,
      }
      if (ctx.state.__radioOutbox.length < 6) {
        ctx.state.__radioOutbox.push(pkt)
      }
      return { ...pkt, payload: JSON.parse(JSON.stringify(pkt.payload)) }
    },
    inbox(tag) {
      const list = inboxSeed
      const filtered = tag ? list.filter((p) => p && p.tag === String(tag)) : list
      return filtered.map((p) => ({
        from: p.from,
        tag: p.tag,
        payload: p.payload ? JSON.parse(JSON.stringify(p.payload)) : {},
        turn: p.turn,
      }))
    },
  }

  ctx.pickIsland = (id, reason = '') => ({
    action: 'pickup',
    islandId: String(id),
    reason: String(reason || ''),
  })
  ctx.shieldIsland = (id, reason = '') => ({
    action: 'shield',
    islandId: String(id),
    reason: String(reason || ''),
  })
  ctx.flareIsland = (id, reason = '') => ({
    action: 'flare',
    islandId: String(id),
    reason: String(reason || ''),
  })
  ctx.assistPartner = (partner, id, reason = '') => {
    const targetId = String(id)
    const isl = Array.isArray(ctx.islands) ? ctx.islands.find((a) => a.id === targetId) : null
    let action = 'pickup'
    if (ctx.pilot === 'Vex' && ctx.shieldCharges > 0 && isl && isl.canReach) {
      action = 'shield'
    } else if (ctx.pilot === 'Pip' && ctx.flareCharges > 0 && isl && isl.canReach && isl.turnsLeft <= 2) {
      action = 'flare'
    }
    return {
      action,
      islandId: targetId,
      assistPartner: String(partner || ''),
      reason: String(reason || `Mid-air wingman assist for ${partner}`),
    }
  }
  ctx.transferFuel = (partnerId, amount = 1, islandId, reason = '') => {
    const rawKey = String(partnerId == null ? '' : partnerId).trim().toLowerCase()
    const nameMap = { pip: 'Pip', roo: 'Roo', vex: 'Vex' }
    const partnerName = nameMap[rawKey] || String(partnerId || '')
    const amt = Math.round(Number(amount))
    let targetId = islandId != null && islandId !== '' ? String(islandId) : null
    if (!targetId) {
      const pp = Array.isArray(ctx.partnerPlans)
        ? ctx.partnerPlans.find((x) => x && String(x.pilot).toLowerCase() === rawKey && x.islandId)
        : null
      if (pp && pp.islandId) {
        const isl = Array.isArray(ctx.islands) ? ctx.islands.find((a) => a.id === pp.islandId) : null
        // Join partner at their island if affordable with transfer; otherwise siphon along outbound corridor (null)
        if (isl && (ctx.fuel || 0) >= isl.fuelCost + amt) {
          targetId = pp.islandId
        }
      } else {
        const pkt = inboxSeed.find(
          (p) => p && String(p.from).toLowerCase() === rawKey && p.payload && p.payload.islandId,
        )
        if (pkt && pkt.payload.islandId) {
          const isl = Array.isArray(ctx.islands) ? ctx.islands.find((a) => a.id === pkt.payload.islandId) : null
          if (isl && (ctx.fuel || 0) >= isl.fuelCost + amt) {
            targetId = pkt.payload.islandId
          }
        }
      }
    }
    return {
      action: 'transfer',
      islandId: targetId,
      transferTo: partnerName,
      transferAmount: amt,
      reason: String(reason || `Mid-air tanker relay (+${amt} fuel to ${partnerName})`),
    }
  }
  ctx.refuel = (reason = 'Recharging cells at Home Beacon') => ({
    action: 'refuel',
    islandId: null,
    reason: String(reason || ''),
  })
}

export const SEED_DOCTRINES = {
  vex: `// Vex — Aegis Sky-Drone: vector turbulence triage, Jet-Stream slingshots, proactive Cyclone shielding & radio locks.
const occupied = ctx.islands.filter((a) => a.free > 0 && a.canReach)
if (!occupied.length) return ctx.refuel('Recharging Aegis capacitors')

const forecast = ctx.aero.stormForecast(2)
const nextCycloneRisk = forecast[0]?.cycloneRiskIsland || null
const jet = ctx.aero.jetStream(0)

// Priority 1: Dissipate Cyclone Cells & shield lightning islands with stranded puffs
const severe = occupied.filter((a) => (a.cyclone || a.lightning) && !a.shielded)
if (ctx.shieldCharges > 0 && severe.length) {
  severe.sort((a, b) =>
    (b.cyclone ? 1 : 0) - (a.cyclone ? 1 : 0) ||
    (b.id === nextCycloneRisk ? 1 : 0) - (a.id === nextCycloneRisk ? 1 : 0) ||
    ctx.aero.vector('base', b.id).turbulenceRisk - ctx.aero.vector('base', a.id).turbulenceRisk ||
    a.turnsLeft - b.turnsLeft ||
    b.free - a.free,
  )
  const target = severe[0]
  const vec = ctx.aero.vector('base', target.id)
  ctx.radio.broadcast('aegis-lock', { islandId: target.id, cyclone: target.cyclone, turbulence: vec.turbulenceRisk })
  return ctx.assistPartner('Roo', target.id, target.cyclone ? 'Breaking Cyclone Cell with Aegis Dome' : 'Neutralizing lightning with Aegis Dome')
}

// Priority 2: Shield urgent heavy-gust / high-crosswind / Ash-Cloud islands (for Roo's 2-seat lift or Fragile Relic Crates)
const gustTargets = occupied.filter((a) => (a.gust || a.jetStreamCross) && !a.shielded && (a.free >= 2 || a.relic || a.turnsLeft <= 2))
if (ctx.shieldCharges > 0 && gustTargets.length) {
  gustTargets.sort((a, b) => (b.relic ? 1 : 0) - (a.relic ? 1 : 0) || ctx.aero.vector('base', b.id).crosswindLoad - ctx.aero.vector('base', a.id).crosswindLoad || a.turnsLeft - b.turnsLeft)
  const target = gustTargets[0]
  ctx.radio.broadcast('aegis-lock', { islandId: target.id, relic: target.relic })
  return ctx.assistPartner('Roo', target.id, target.relic ? 'Escorting Fragile Relic under Aegis Dome' : 'Clearing gust shear for heavy lift')
}

// Priority 3: Direct rescue on reachable safe islands (closing first; favor Jet-Stream slingshots, VIP, Relic, Thermal & wind alignment)
const safe = occupied.filter((a) => a.load > 0)
if (!safe.length) return ctx.refuel('No safe landing — recharging')
const closing = safe.filter((a) => a.turnsLeft === 1)
if (closing.length === 1) {
  ctx.radio.broadcast('vex-claim', { islandId: closing[0].id })
  return ctx.pickIsland(closing[0].id, 'Emergency support pickup before stormfall')
}
const pool = closing.length >= 2 ? closing : safe
pool.sort((a, b) =>
  a.turnsLeft - b.turnsLeft ||
  (b.vip ? 1 : 0) - (a.vip ? 1 : 0) ||
  (b.jetStreamTo ? 1 : 0) - (a.jetStreamTo ? 1 : 0) ||
  (b.relic ? 1 : 0) - (a.relic ? 1 : 0) ||
  (b.thermal ? 1 : 0) - (a.thermal ? 1 : 0) ||
  ctx.aero.vector('base', b.id).windDot - ctx.aero.vector('base', a.id).windDot ||
  b.free - a.free,
)
if (pool.length >= 2) {
  const top = pool.slice(0, 3)
  const pick = await ctx.decide('vex-route', 'Which island should Vex support or rescue?', top.map((a) => a.id), {
    jetStream: jet.active ? jet.fromId + '->' + jet.toId : null,
    candidates: top.map((a) => ({ id: a.id, free: a.free, turnsLeft: a.turnsLeft, vip: a.vip, relic: a.relic, jetStreamTo: a.jetStreamTo, thermal: a.thermal, aero: ctx.aero.vector('base', a.id) })),
  })
  ctx.radio.broadcast('vex-claim', { islandId: pick })
  return ctx.pickIsland(pick, pick === jet.toId ? 'Riding free Jet-Stream slingshot' : 'Tactical support pickup')
}
ctx.radio.broadcast('vex-claim', { islandId: pool[0].id })
return ctx.pickIsland(pool[0].id, pool[0].jetStreamTo ? 'Riding free Jet-Stream slingshot' : pool[0].vip ? 'Extracting VIP medic' : pool[0].relic ? 'Escorting Fragile Relic' : 'Direct rescue support')`,

  roo: `// Roo — Heavy Twin-Rotor Lifter: multi-turn fuel-integral planning, Jet-Stream slingshots, Vex radio synergy & tanker requests.
const viable = ctx.islands.filter((a) => a.canReach && a.load > 0)
if (!viable.length) return ctx.refuel('Battery low — recharging twin rotors')

const aegisLocks = ctx.radio.inbox('aegis-lock')
const lockedId = aegisLocks.length ? aegisLocks[0].payload?.islandId : null
const jet = ctx.aero.jetStream(0)
const outerPending = ctx.islands.some((a) => a.dist === 2 && a.free > 0)

const announceHeavy = (isl: IslandInfo) => {
  const fi = ctx.aero.fuelIntegral([isl.id])
  ctx.radio.broadcast('heavy-claim', { islandId: isl.id, load: isl.load, endFuel: fi.endFuel })
  if (fi.endFuel <= 1 && outerPending) {
    ctx.radio.broadcast('fuel-need', { pilot: 'Roo', islandId: isl.id, endFuel: fi.endFuel, need: 2 })
  }
}

// Priority 1: Closing islands that still need lifting
const closing = viable.filter((a) => a.turnsLeft === 1)
if (closing.length === 1) {
  announceHeavy(closing[0])
  return closing[0].shielded || closing[0].id === lockedId
    ? ctx.assistPartner('Vex', closing[0].id, 'Aegis-shielded storm-edge heavy lift')
    : ctx.pickIsland(closing[0].id, 'Emergency heavy lift before stormfall')
}
if (closing.length >= 2) {
  closing.sort((a, b) => b.load - a.load || (b.vip ? 1 : 0) - (a.vip ? 1 : 0))
  const pick = await ctx.decide('roo-closing', 'Multiple islands closing! Where should Roo deploy 2-seat lift?', closing.map((a) => a.id), {
    closing: closing.map((a) => ({ id: a.id, load: a.load, free: a.free, vip: a.vip, relic: a.relic, jetStreamTo: a.jetStreamTo, aero: ctx.aero.vector('base', a.id) })),
  })
  const chosenClose = closing.find((x) => x.id === pick) || closing[0]
  announceHeavy(chosenClose)
  return ctx.pickIsland(pick, 'Priority storm-edge extraction')
}

// Priority 2: Score 2-sortie fuel-integral reserve, Jet-Stream free slingshots, Vex Aegis synergy & shear avoidance
const nextUrgent = viable.slice().sort((a, b) => a.turnsLeft - b.turnsLeft)[0]
const scoreRoute = (isl: IslandInfo) => {
  const vec = ctx.aero.vector('base', isl.id)
  const seq = nextUrgent && nextUrgent.id !== isl.id ? [isl.id, nextUrgent.id] : [isl.id]
  const fi = ctx.aero.fuelIntegral(seq)
  return (
    isl.load * 20 +
    (isl.shielded || isl.id === lockedId ? 12 : 0) +
    (isl.jetStreamTo ? 10 : 0) +
    (isl.jetStreamCross && !isl.shielded ? -8 : 0) +
    (isl.vip ? 8 : 0) +
    (isl.relic && isl.relicSafe ? 7 : 0) +
    (fi.feasible ? 4 + fi.minReserve + fi.thermalGain * 2 + fi.canisterRefill + fi.jetStreamSavings * 2 : -2) +
    vec.windDot * 2 -
    vec.turbulenceRisk * 3 -
    isl.turnsLeft * 3
  )
}

viable.sort((a, b) =>
  b.load - a.load ||
  a.turnsLeft - b.turnsLeft ||
  (b.shielded || b.id === lockedId ? 1 : 0) - (a.shielded || a.id === lockedId ? 1 : 0) ||
  (b.jetStreamTo ? 1 : 0) - (a.jetStreamTo ? 1 : 0) ||
  (b.vip ? 1 : 0) - (a.vip ? 1 : 0) ||
  scoreRoute(b) - scoreRoute(a),
)
if (viable.length >= 2 && viable[0].load === viable[1].load && !viable[0].shielded && viable[0].id !== lockedId) {
  const top = viable.slice(0, 3)
  const pick = await ctx.decide('roo-route', 'Choose the highest-value heavy lift route for Roo.', top.map((a) => a.id), {
    jetStream: jet.active ? jet.fromId + '->' + jet.toId : null,
    candidates: top.map((a) => ({
      id: a.id,
      load: a.load,
      free: a.free,
      turnsLeft: a.turnsLeft,
      vip: a.vip,
      relic: a.relic,
      jetStreamTo: a.jetStreamTo,
      aero: ctx.aero.vector('base', a.id),
      fuelIntegral: ctx.aero.fuelIntegral([a.id]),
    })),
  })
  const chosenPick = top.find((x) => x.id === pick) || top[0]
  announceHeavy(chosenPick)
  return ctx.pickIsland(pick, pick === jet.toId ? 'Zero-fuel Jet-Stream heavy slingshot' : 'Coordinated heavy haul')
}
const chosen = viable[0]
announceHeavy(chosen)
return chosen.shielded || chosen.id === lockedId
  ? ctx.assistPartner('Vex', chosen.id, 'Aegis Wingman heavy lift')
  : ctx.pickIsland(chosen.id, chosen.jetStreamTo ? 'Free Jet-Stream heavy slingshot' : chosen.load === 2 ? 'Full two-seat heavy lift' : 'Single-seat heavy pickup')`,

  pip: `// Pip — Agile Scout Gyro: storm/drift forecast flares, Jet-Stream slingshots, Ash recon & Mid-Air Tanker Relays.
const reachable = ctx.islands.filter((a) => a.free > 0 && a.canReach)
if (!reachable.length) return ctx.refuel('Topping off scout battery')

const heavyClaims = ctx.radio.inbox('heavy-claim')
const rooTargetId = heavyClaims.length ? heavyClaims[0].payload?.islandId : null
const fuelNeeds = ctx.radio.inbox('fuel-need')
const forecast = ctx.aero.stormForecast(2)
const jet = ctx.aero.jetStream(0)

// Priority 1: If a closing island is overwhelmed (or unshielded storm), fire Rescue Flare!
const overwhelmed = reachable.filter((a) => a.turnsLeft === 1 && (a.free > 1 || ((a.lightning || a.cyclone) && !a.shielded)))
if (ctx.flareCharges > 0 && overwhelmed.length) {
  overwhelmed.sort((a, b) => b.free - a.free)
  const target = overwhelmed[0]
  const rooInbound = rooTargetId === target.id || ctx.partnerPlans.some((pp) => pp.pilot === 'Roo' && pp.islandId === target.id)
  ctx.radio.broadcast('flare-cover', { islandId: target.id, relayForRoo: rooInbound })
  return rooInbound
    ? ctx.assistPartner('Roo', target.id, 'Flare Relay extending deadline for Roo')
    : ctx.flareIsland(target.id, 'Rescue Flare extends deadline +1 turn')
}

const viable = reachable.filter((a) => a.load > 0)
if (!viable.length) return ctx.refuel('Awaiting shield clearance — refueling')

// Priority 2: Closing islands first!
const closing = viable.filter((a) => a.turnsLeft === 1)
if (closing.length === 1) {
  ctx.radio.broadcast('scout-route', { islandId: closing[0].id })
  return ctx.pickIsland(closing[0].id, 'Emergency scout pickup before stormfall')
}

// Priority 2.5: Mid-Air Tanker Relay when Roo broadcasts 'fuel-need' and no island is closing this turn
if (!closing.length && fuelNeeds.length && ctx.fuel >= 3) {
  const req = fuelNeeds[0].payload || {}
  const amt = ctx.fuel >= 4 ? 2 : 1
  ctx.radio.broadcast('tanker-relay', { to: 'Roo', amount: amt, islandId: req.islandId || null })
  return ctx.transferFuel('Roo', amt, undefined, 'Mid-air tanker siphon keeping Roo on outer sorties')
}

const pool = closing.length >= 2 ? closing : viable
const nextStormSet = new Set([forecast[0]?.lightningIsland, forecast[0]?.cycloneIsland, forecast[0]?.cycloneRiskIsland].filter(Boolean))
const driftTarget = forecast[0]?.maydayDrift?.toId || null
const lowFuel = ctx.fuel <= 2
pool.sort((a, b) =>
  a.turnsLeft - b.turnsLeft ||
  (b.jetStreamTo ? 1 : 0) - (a.jetStreamTo ? 1 : 0) ||
  (b.vip ? 1 : 0) - (a.vip ? 1 : 0) ||
  (b.ashCloud ? 1 : 0) - (a.ashCloud ? 1 : 0) ||
  (b.id === driftTarget ? 1 : 0) - (a.id === driftTarget ? 1 : 0) ||
  (lowFuel ? ctx.aero.fuelIntegral([b.id]).endFuel - ctx.aero.fuelIntegral([a.id]).endFuel : 0) ||
  (nextStormSet.has(b.id) ? 1 : 0) - (nextStormSet.has(a.id) ? 1 : 0) ||
  (b.relic && b.relicSafe ? 1 : 0) - (a.relic && a.relicSafe ? 1 : 0) ||
  ctx.aero.vector('base', b.id).windDot - ctx.aero.vector('base', a.id).windDot ||
  a.fuelCost - b.fuelCost,
)
if (pool.length >= 2) {
  const top = pool.slice(0, 3)
  const pick = await ctx.decide('pip-route', 'Which island should Pip scout-rescue next?', top.map((a) => a.id), {
    jetStream: jet.active ? jet.fromId + '->' + jet.toId : null,
    candidates: top.map((a) => ({
      id: a.id,
      free: a.free,
      turnsLeft: a.turnsLeft,
      vip: a.vip,
      jetStreamTo: a.jetStreamTo,
      ashCloud: a.ashCloud,
      thermal: a.thermal,
      fuelDrop: a.fuelDrop,
      aero: ctx.aero.vector('base', a.id),
      fuelIntegral: ctx.aero.fuelIntegral([a.id]),
    })),
  })
  const chosenIsl = top.find((x) => x.id === pick) || top[0]
  if (chosenIsl.ashCloud) ctx.radio.broadcast('ash-recon', { islandId: chosenIsl.id, left: chosenIsl.left, vip: chosenIsl.vip })
  ctx.radio.broadcast('scout-route', { islandId: pick })
  return ctx.pickIsland(pick, chosenIsl.jetStreamTo ? 'Free Jet-Stream scout slingshot' : chosenIsl.ashCloud ? 'Lidar Ash-Cloud recon pickup' : 'Agile scout extraction')
}
if (pool[0].ashCloud) ctx.radio.broadcast('ash-recon', { islandId: pool[0].id, left: pool[0].left, vip: pool[0].vip })
ctx.radio.broadcast('scout-route', { islandId: pool[0].id })
return ctx.pickIsland(pool[0].id, pool[0].jetStreamTo ? 'Free Jet-Stream slingshot' : pool[0].vip ? 'Fast VIP medic extraction' : pool[0].thermal ? 'Riding golden Thermal Updraft' : 'Agile scout pickup')`,
}

export const PILOT_IDS = ['pip', 'roo', 'vex']

export function pilotIndexOf(pilotIdOrName) {
  const key = String(pilotIdOrName || '').trim().toLowerCase()
  return PILOTS.findIndex((p) => p.id === key || p.name.toLowerCase() === key)
}

/** Compute dynamic Callsign Traits from a pilot's lived Squad Memory. */
export function computePilotTraits(pilotId, mem) {
  const traits = []
  if (pilotId === 'pip') {
    traits.push('Sky Scout')
    if (mem.fuelTransfers >= 1) traits.push('Sky Tanker')
    if (mem.jetStreams >= 1) traits.push('Jet Surfer')
    if (mem.flares >= 1) traits.push('Flare Ace')
    if (mem.thermals >= 1) traits.push('Thermal Surfer')
    if (mem.synergies >= 1) traits.push('Wingman Spark')
    if (mem.closeCalls >= 1) traits.push('Edge Runner')
    if (mem.fuelDrops >= 1) traits.push('Fuel Raider')
  } else if (pilotId === 'roo') {
    traits.push('Heavy Lifter')
    if (mem.jetStreams >= 1) traits.push('Jet Hauler')
    if (mem.relics >= 1) traits.push('Relic Courier')
    if (mem.synergies >= 1) traits.push('Iron Wingman')
    if (mem.closeCalls >= 1) traits.push('Storm-Edge Titan')
    if (mem.saves >= 6) traits.push('Skyline Captain')
    if (mem.thermals >= 1) traits.push('Updraft Hauler')
  } else if (pilotId === 'vex') {
    traits.push('Storm Ward')
    if (mem.fuelTransfers >= 1) traits.push('Sky Tanker')
    if (mem.cyclonesBroken >= 1 || mem.shields >= 3) traits.push('Cyclone Breaker')
    else if (mem.shields >= 1) traits.push('Shield Savant')
    if (mem.synergies >= 1) traits.push('Aegis Partner')
    if (mem.relics >= 1) traits.push('Relic Escort')
    if (mem.closeCalls >= 1) traits.push('Static Guard')
  }
  if (mem.trust >= 75) traits.push('Trusted Wing')
  else if (mem.trust <= 35) traits.push('Cautious Flyer')
  return traits.slice(0, 4)
}

/** Build the exact typed PilotCtx observation for pilot `p` given current game state, partner orders, memory & radio inbox. */
export function buildPilotObservation(
  state,
  p,
  partnerOrders = null,
  directives = [],
  pilotState = {},
  pilotMem = null,
  radioInbox = [],
) {
  const meta = PILOTS[p]
  const { gust, lightning, tailwind, thermal, cyclone, ashCloud, jetStream } = weatherAt(state)
  const normPartners = partnerOrders
    ? normalizeOrders(partnerOrders)
    : [
        { action: 'refuel', island: null },
        { action: 'refuel', island: null },
        { action: 'refuel', island: null },
      ]
  const partnerLoads = cargo(state, normPartners)
  const shielded = shieldedIsland(state, normPartners)
  const reserved = state.islands.map(() => 0)
  normPartners.forEach((ord, k) => {
    if (k !== p && ord.action === 'pickup' && Number.isInteger(ord.island)) {
      reserved[ord.island] += partnerLoads[k]
    }
  })

  const vexPresentAt = (i) =>
    shielded === i || (normPartners[2].action === 'pickup' && normPartners[2].island === i) || p === 2
  const ashReconIds = new Set(
    (Array.isArray(radioInbox) ? radioInbox : [])
      .filter((pkt) => pkt && pkt.tag === 'ash-recon' && pkt.payload?.islandId)
      .map((pkt) => pkt.payload.islandId),
  )

  const islands = state.islands.map((isl, i) => {
    const free = Math.max(0, isl.left - reserved[i])
    const isShielded = shielded === i
    const isGust = gust === i
    const isLightning = lightning === i
    const isCyclone = cyclone === i
    const isAsh = ashCloud === i
    const cost = fuelCost(state, p, i)
    const reach = canAfford(state, p, i)
    let cap = 0
    if (reach && !((isLightning || isCyclone) && !isShielded)) {
      cap = p === 1 ? (isGust && !isShielded ? 1 : 2) : 1
    }
    const rel = jetStreamRelation(state, BASE_POS, islandPosOf(state, i), null, i, 0)
    const visibility = !isAsh
      ? 'clear'
      : p === 0 || isShielded || ashReconIds.has(isl.id)
        ? 'recon'
        : 'obscured'
    return {
      id: isl.id,
      index: i,
      name: isl.name,
      left: isl.left,
      free,
      turnsLeft: isl.end - state.turn + 1,
      dist: isl.dist,
      fuelCost: cost,
      canReach: reach,
      gust: isGust,
      lightning: isLightning,
      cyclone: isCyclone,
      tailwind: tailwind === i,
      thermal: thermal === i,
      jetStreamTo: Boolean(jetStream && jetStream.to === i),
      jetStreamFrom: Boolean(jetStream && jetStream.from === i),
      jetStreamCross: rel.alignment === 'perpendicular',
      ashCloud: isAsh,
      visibility,
      drifted: Boolean(isl.driftedFrom),
      shielded: isShielded,
      vip: Boolean(isl.vip && isl.left > 0),
      relic: Boolean(isl.relic && isl.left > 0),
      relicSafe: !isl.relic || isShielded || (!isGust && !isCyclone) || vexPresentAt(i),
      fuelDrop: Boolean(isl.fuelDrop && isl.left > 0),
      load: Math.min(free, cap),
    }
  })

  const partnerPlans = normPartners
    .map((ord, k) => ({
      pilot: PILOTS[k].name,
      action: ord.action,
      islandId: Number.isInteger(ord.island) ? state.islands[ord.island]?.id ?? null : null,
      islandName: Number.isInteger(ord.island) ? state.islands[ord.island]?.name ?? null : null,
      load: partnerLoads[k],
      fuel: state.fuel?.[k] ?? PILOTS[k].maxFuel,
      maxFuel: PILOTS[k].maxFuel,
      ...(ord.transferTo ? { transferTo: ord.transferTo, transferAmount: ord.transferAmount } : {}),
    }))
    .filter((_, k) => k !== p)

  return {
    now: state.turn * 1000,
    pilot: meta.name,
    role: meta.role,
    turn: state.turn,
    fuel: state.fuel?.[p] ?? meta.maxFuel,
    maxFuel: meta.maxFuel,
    seats: meta.seats,
    speedBoost: state.speedBoost?.[p] ?? 0,
    trust: pilotMem?.trust ?? 50,
    traits: pilotMem?.traits ? [...pilotMem.traits] : [meta.role],
    flareCharges: p === 0 ? state.flareCharges : 0,
    shieldCharges: p === 2 ? state.shieldCharges : 0,
    islands,
    weather: {
      gustIsland: gust !== null ? state.islands[gust]?.id ?? null : null,
      lightningIsland: lightning !== null ? state.islands[lightning]?.id ?? null : null,
      cycloneIsland: cyclone !== null ? state.islands[cyclone]?.id ?? null : null,
      tailwindIsland: tailwind !== null ? state.islands[tailwind]?.id ?? null : null,
      thermalIsland: thermal !== null ? state.islands[thermal]?.id ?? null : null,
      ashCloudIsland: ashCloud !== null ? state.islands[ashCloud]?.id ?? null : null,
      jetStreamFrom: jetStream ? state.islands[jetStream.from]?.id ?? null : null,
      jetStreamTo: jetStream ? state.islands[jetStream.to]?.id ?? null : null,
    },
    partnerPlans,
    directives: [...directives],
    state: structuredClone(pilotState || {}),
    _aero: buildAeroSnapshot(state, p, shielded),
    _radioInbox: Array.isArray(radioInbox) ? structuredClone(radioInbox) : [],
  }
}

/** Validate a FlightOrder returned by a QuickJS pilot doctrine against the exact observation. */
export function validateFlightOrder(value, obs) {
  if (!value || typeof value !== 'object') {
    return 'returned nothing; return ctx.pickIsland(id), ctx.shieldIsland(id), ctx.flareIsland(id), ctx.assistPartner(partner, id), ctx.transferFuel(partnerId, amount), or ctx.refuel().'
  }
  const { action, islandId } = value
  if (!['pickup', 'shield', 'flare', 'transfer', 'refuel'].includes(action)) {
    return `returned unknown action "${action}". Use ctx.pickIsland, ctx.shieldIsland, ctx.flareIsland, ctx.assistPartner, ctx.transferFuel, or ctx.refuel.`
  }
  if (action === 'refuel') return null
  if (action === 'transfer') {
    const partnerIdx = pilotIndexOf(value.transferTo)
    if (partnerIdx === -1 || PILOTS[partnerIdx].name === obs.pilot) {
      return `called ctx.transferFuel() with invalid partner "${value.transferTo}"; pass another pilot ('Pip', 'Roo', or 'Vex').`
    }
    const amt = Math.round(Number(value.transferAmount))
    if (amt !== 1 && amt !== 2) {
      return `called ctx.transferFuel() with amount ${value.transferAmount}; transfer amount must be 1 or 2.`
    }
    let flightCost = 0
    if (islandId !== null && islandId !== undefined) {
      const isl = obs.islands.find((a) => a.id === islandId)
      if (!isl) return `named unknown transfer islandId "${islandId}". Use island.id or omit islandId.`
      flightCost = isl.fuelCost
    }
    if (obs.fuel < flightCost + amt) {
      return `tried to transfer ${amt} fuel (plus ${flightCost} flight fuel) with only ${obs.fuel} fuel remaining.`
    }
    return null
  }
  const isl = obs.islands.find((a) => a.id === islandId)
  if (!isl) return `named unknown islandId "${islandId}". Use island.id (like "pine-peak"), not island.name.`
  if (!isl.canReach) {
    return `targeted ${isl.name} (cost ${isl.fuelCost}) with only ${obs.fuel} fuel; check island.canReach or call ctx.refuel().`
  }
  if (action === 'shield') {
    if (obs.pilot !== 'Vex') return `called ctx.shieldIsland(), but only Vex can deploy an Aegis Dome.`
    if (obs.shieldCharges <= 0) return `called ctx.shieldIsland() with 0 shieldCharges left.`
    return null
  }
  if (action === 'flare') {
    if (obs.pilot !== 'Pip') return `called ctx.flareIsland(), but only Pip carries Rescue Flares.`
    if (obs.flareCharges <= 0) return `called ctx.flareIsland() with 0 flareCharges left.`
    return null
  }
  // pickup
  if (isl.free <= 0) return `tried to pick up at ${isl.name} where free === 0.`
  if ((isl.lightning || isl.cyclone) && !isl.shielded) {
    return `tried to land in unshielded ${isl.cyclone ? 'cyclone' : 'lightning'} at ${isl.name}; check island.load > 0 or !(island.lightning || island.cyclone).`
  }
  if (isl.load <= 0) return `targeted ${isl.name} where load === 0.`
  return null
}

/** Strip markdown code fences or accidental `async function plan(...)` wrapper from LLM output. */
export function cleanDoctrineCode(raw = '') {
  let code = String(raw || '').trim()
  const fence = code.match(/^```(?:ts|typescript|js|javascript)?\s*\n([\s\S]*?)\n```$/i)
  if (fence) code = fence[1].trim()
  const fnWrap = code.match(/^async\s+function\s+plan\s*\([^)]*\)\s*(?::\s*Promise<[^>]+>)?\s*\{\s*([\s\S]*)\s*\}$/)
  if (fnWrap) code = fnWrap[1].trim()
  return code
}

/** Build comprehensive invariant + storm/cyclone/ecology + directive-aware rehearsal scenarios for a pilot. */
export function buildRehearsalScenarios(pilotId, directive = '') {
  const p = pilotIndexOf(pilotId)
  const meta = PILOTS[p]
  const mkIsland = (idx, overrides = {}) => {
    const base = ISLANDS[idx]
    const cyclone = Boolean(overrides.cyclone)
    const jetStreamTo = Boolean(overrides.jetStreamTo)
    const cost = jetStreamTo ? 0 : Math.max(1, base.dist + (cyclone ? 1 : 0) - (overrides.tailwind ? 1 : 0))
    const free = overrides.free ?? overrides.left ?? 0
    const lightning = Boolean(overrides.lightning)
    const gust = Boolean(overrides.gust)
    const shielded = Boolean(overrides.shielded)
    const ashCloud = Boolean(overrides.ashCloud)
    const fuel = overrides._fuel ?? meta.maxFuel
    const canReach = overrides.canReach ?? fuel >= cost
    const cap = !canReach || ((lightning || cyclone) && !shielded) ? 0 : p === 1 ? (gust && !shielded ? 1 : 2) : 1
    const relic = Boolean(overrides.relic)
    return {
      id: base.id,
      index: idx,
      name: base.name,
      left: overrides.left ?? free,
      free,
      turnsLeft: overrides.turnsLeft ?? 3,
      dist: base.dist,
      fuelCost: cost,
      canReach,
      gust,
      lightning,
      cyclone,
      tailwind: Boolean(overrides.tailwind),
      thermal: Boolean(overrides.thermal),
      jetStreamTo,
      jetStreamFrom: Boolean(overrides.jetStreamFrom),
      jetStreamCross: Boolean(overrides.jetStreamCross),
      ashCloud,
      visibility: !ashCloud ? 'clear' : p === 0 || shielded ? 'recon' : 'obscured',
      drifted: Boolean(overrides.drifted),
      shielded,
      vip: Boolean(overrides.vip),
      relic,
      relicSafe: overrides.relicSafe ?? (!relic || shielded || (!gust && !cyclone) || p === 2),
      fuelDrop: Boolean(overrides.fuelDrop),
      load: Math.min(free, cap),
    }
  }
  const mkObs = (overrides = {}) => {
    const fuel = overrides.fuel ?? meta.maxFuel
    const turn = overrides.turn ?? 1
    const islands = ISLANDS.map((_, idx) => mkIsland(idx, { ...(overrides.islands?.[idx] || {}), _fuel: fuel }))
    const findIdx = (pred) => {
      const idx = islands.findIndex(pred)
      return idx === -1 ? null : idx
    }
    const jt = findIdx((a) => a.jetStreamTo)
    const jf = findIdx((a) => a.jetStreamFrom) ?? (jt !== null ? (jt === 0 ? 1 : 0) : null)
    const w0 = {
      gust: findIdx((a) => a.gust),
      lightning: findIdx((a) => a.lightning),
      cyclone: findIdx((a) => a.cyclone),
      tailwind: findIdx((a) => a.tailwind),
      thermal: findIdx((a) => a.thermal),
      ashCloud: findIdx((a) => a.ashCloud),
      jetStream: jt !== null && jf !== null && jf !== jt ? { from: jf, to: jt } : null,
    }
    const rot = (idx, off) => (idx === null ? null : (idx + off) % ISLANDS.length)
    const weatherByOffset = Array.from({ length: 6 }, (_, off) =>
      off === 0
        ? w0
        : {
            gust: rot(w0.gust, off),
            lightning: rot(w0.lightning, off),
            cyclone: rot(w0.cyclone, off),
            tailwind: rot(w0.tailwind, off),
            thermal: rot(w0.thermal, off),
            ashCloud: rot(w0.ashCloud, off),
            jetStream: w0.jetStream
              ? { from: rot(w0.jetStream.from, off), to: rot(w0.jetStream.to, off) }
              : null,
          },
    )
    const idOf = (idx) => (idx !== null && ISLANDS[idx] ? ISLANDS[idx].id : null)
    const forecast = Array.from({ length: 4 }, (_, k0) => {
      const k = k0 + 1
      const fw = weatherByOffset[k]
      return {
        turnsAhead: k,
        turn: turn + k,
        gustIsland: idOf(fw.gust),
        lightningIsland: idOf(fw.lightning),
        cycloneIsland: idOf(fw.cyclone),
        cycloneRiskIsland: idOf(fw.cyclone ?? fw.lightning),
        tailwindIsland: idOf(fw.tailwind),
        thermalIsland: idOf(fw.thermal),
        ashCloudIsland: idOf(fw.ashCloud),
        jetStreamFrom: fw.jetStream ? idOf(fw.jetStream.from) : null,
        jetStreamTo: fw.jetStream ? idOf(fw.jetStream.to) : null,
        maydayDrift: null,
        closingIslands: islands.filter((a) => a.left > 0 && a.turnsLeft === k + 1).map((a) => a.id),
      }
    })
    return {
      now: 1000,
      pilot: meta.name,
      role: meta.role,
      turn,
      fuel,
      maxFuel: meta.maxFuel,
      seats: meta.seats,
      speedBoost: overrides.speedBoost ?? 0,
      trust: 60,
      traits: [meta.role],
      flareCharges: p === 0 ? (overrides.flareCharges ?? 1) : 0,
      shieldCharges: p === 2 ? (overrides.shieldCharges ?? 2) : 0,
      islands,
      weather: {
        gustIsland: islands.find((a) => a.gust)?.id ?? null,
        lightningIsland: islands.find((a) => a.lightning)?.id ?? null,
        cycloneIsland: islands.find((a) => a.cyclone)?.id ?? null,
        tailwindIsland: islands.find((a) => a.tailwind)?.id ?? null,
        thermalIsland: islands.find((a) => a.thermal)?.id ?? null,
        ashCloudIsland: islands.find((a) => a.ashCloud)?.id ?? null,
        jetStreamFrom: w0.jetStream ? idOf(w0.jetStream.from) : null,
        jetStreamTo: w0.jetStream ? idOf(w0.jetStream.to) : null,
      },
      partnerPlans: overrides.partnerPlans ?? [],
      directives: directive ? [directive] : [],
      state: {},
      _aero: {
        turn,
        fuel,
        maxFuel: meta.maxFuel,
        speedBoost: overrides.speedBoost ?? 0,
        shieldedIdx: findIdx((a) => a.shielded),
        basePos: BASE_POS,
        islands: ISLANDS.map((isl, i) => ({
          id: isl.id,
          name: isl.name,
          dist: isl.dist,
          pos: isl.pos,
          fuelDrop: Boolean(islands[i].fuelDrop),
        })),
        weatherByOffset,
        forecast,
      },
      _radioInbox: overrides.radioInbox ?? [],
    }
  }

  const scenarios = [
    {
      label: 'calm archipelago rescue',
      observation: mkObs({
        islands: {
          0: { left: 2, free: 2, turnsLeft: 2 },
          1: { left: 2, free: 2, turnsLeft: 3, vip: true },
        },
      }),
      expect: (v) =>
        v?.action === 'refuel' ? 'should launch a rescue or support flight when islands are occupied and reachable.' : null,
    },
    {
      label: 'zero fuel emergency',
      observation: mkObs({
        fuel: 0,
        islands: { 0: { left: 2, free: 2, turnsLeft: 1 } },
      }),
      expect: (v) => (v?.action === 'refuel' ? null : 'must call ctx.refuel() when fuel is 0.'),
    },
    {
      label: 'unshielded cyclone & lightning hazard',
      observation: mkObs({
        islands: {
          0: { left: 2, free: 2, turnsLeft: 1, lightning: true, cyclone: true },
          1: { left: 2, free: 2, turnsLeft: 3 },
        },
      }),
      expect: (v) => {
        if (p === 2) return null
        if (v?.action === 'pickup' && v?.islandId === 'pine-peak') return 'cannot pick up in unshielded cyclone/lightning.'
        return null
      },
    },
    {
      label: 'closing island urgency',
      observation: mkObs({
        islands: {
          0: { left: 2, free: 2, turnsLeft: 1 },
          2: { left: 2, free: 2, turnsLeft: 4 },
        },
      }),
      expect: (v) =>
        v?.islandId === 'pine-peak' ? null : 'should address the closing island (pine-peak, turnsLeft === 1).',
    },
    {
      label: 'partner already reserved sole puff',
      observation: mkObs({
        islands: {
          0: { left: 1, free: 0, turnsLeft: 1 },
          1: { left: 2, free: 2, turnsLeft: 2 },
        },
        partnerPlans: [
          { pilot: p === 1 ? 'Pip' : 'Roo', action: 'pickup', islandId: 'pine-peak', islandName: 'Pine Peak', load: 1 },
        ],
      }),
      expect: (v) =>
        v?.islandId === 'honey-hill' ? null : 'must pick unreserved honey-hill instead of pine-peak (free === 0).',
    },
  ]

  // Directive-aware behavioral checks
  const lower = String(directive || '').toLowerCase()
  if (/\b(vip|medic)\b/.test(lower)) {
    scenarios.push({
      label: 'directive check: VIP medic priority',
      observation: mkObs({
        islands: {
          0: { left: 2, free: 2, turnsLeft: 3, vip: false },
          1: { left: 2, free: 2, turnsLeft: 3, vip: true },
        },
      }),
      expect: (v) =>
        v?.islandId === 'honey-hill'
          ? null
          : 'directive asks to prioritize VIP medics, so honey-hill (vip: true) must be chosen over pine-peak.',
    })
  }
  if (p === 0 && /\bflare\b/.test(lower)) {
    scenarios.push({
      label: 'directive check: Pip Rescue Flare',
      observation: mkObs({
        flareCharges: 1,
        islands: {
          0: { left: 2, free: 2, turnsLeft: 1 },
          1: { left: 1, free: 1, turnsLeft: 3 },
        },
      }),
      expect: (v) =>
        v?.action === 'flare' && v?.islandId === 'pine-peak'
          ? null
          : 'directive asks Pip to use a Rescue Flare on a closing island (pine-peak, turnsLeft === 1).',
    })
  }
  if (p === 2 && /\b(shield|dome|lightning|cyclone|gust)\b/.test(lower)) {
    scenarios.push({
      label: 'directive check: Vex Aegis Shield',
      observation: mkObs({
        shieldCharges: 2,
        islands: {
          0: { left: 2, free: 2, turnsLeft: 2, lightning: true, cyclone: true, gust: true },
          1: { left: 1, free: 1, turnsLeft: 3 },
        },
      }),
      expect: (v) =>
        v?.action === 'shield' && v?.islandId === 'pine-peak'
          ? null
          : 'directive asks Vex to shield the storm/cyclone island (pine-peak).',
    })
  }
  if (p === 1 && /\b(gust|wind|avoid)\b/.test(lower)) {
    scenarios.push({
      label: 'directive check: Roo gust avoidance',
      observation: mkObs({
        islands: {
          0: { left: 2, free: 2, turnsLeft: 3, gust: true },
          1: { left: 2, free: 2, turnsLeft: 3, gust: false },
        },
      }),
      expect: (v) =>
        v?.islandId === 'honey-hill'
          ? null
          : 'directive asks Roo to avoid unshielded gusts when a clean 2-seat island (honey-hill) is available.',
    })
  }
  if (/\bthermal\b/.test(lower)) {
    scenarios.push({
      label: 'directive check: Thermal Updraft riding',
      observation: mkObs({
        fuel: 2,
        islands: {
          0: { left: 2, free: 2, turnsLeft: 3, thermal: false },
          1: { left: 2, free: 2, turnsLeft: 3, thermal: true },
        },
      }),
      expect: (v) =>
        v?.islandId === 'honey-hill'
          ? null
          : 'directive asks to prioritize Thermal Updrafts, so honey-hill (thermal: true) should be selected.',
    })
  }
  if (/\bfuel\s*(drop|canister)\b/.test(lower)) {
    scenarios.push({
      label: 'directive check: Emergency Fuel Drop',
      observation: mkObs({
        fuel: 2,
        islands: {
          0: { left: 2, free: 2, turnsLeft: 3, fuelDrop: false },
          3: { left: 2, free: 2, turnsLeft: 3, fuelDrop: true },
        },
      }),
      expect: (v) =>
        v?.islandId === 'frost-point'
          ? null
          : 'directive asks to prioritize Emergency Fuel Drops when fuel is low, so frost-point (fuelDrop: true) should be selected.',
    })
  }
  if (/\brelic\b/.test(lower)) {
    scenarios.push({
      label: 'directive check: Fragile Relic priority',
      observation: mkObs({
        islands: {
          0: { left: 2, free: 2, turnsLeft: 3, relic: false },
          1: { left: 2, free: 2, turnsLeft: 3, relic: true, relicSafe: true },
        },
      }),
      expect: (v) =>
        v?.islandId === 'honey-hill'
          ? null
          : 'directive asks to prioritize Fragile Relic Crates, so honey-hill (relic: true) should be selected.',
    })
  }
  if (/\b(jet\s*-?\s*stream|slingshot)\b/.test(lower)) {
    scenarios.push({
      label: 'directive check: Jet-Stream slingshot',
      observation: mkObs({
        islands: {
          0: { left: 2, free: 2, turnsLeft: 3, jetStreamFrom: true },
          3: { left: 2, free: 2, turnsLeft: 3, jetStreamTo: true },
        },
      }),
      expect: (v) =>
        v?.islandId === 'frost-point'
          ? null
          : 'directive asks to ride the Jet-Stream slingshot, so frost-point (jetStreamTo: true, 0 fuel) should be selected.',
    })
  }
  if (p !== 1 && /\b(transfer|tanker|siphon)\b/.test(lower)) {
    scenarios.push({
      label: 'directive check: Mid-Air Tanker Transfer',
      observation: mkObs({
        fuel: 4,
        islands: {
          0: { left: 2, free: 2, turnsLeft: 3 },
          3: { left: 2, free: 2, turnsLeft: 4 },
        },
        partnerPlans: [
          { pilot: 'Roo', action: 'pickup', islandId: 'frost-point', islandName: 'Frost Point', load: 2, fuel: 1, maxFuel: 5 },
        ],
        radioInbox: [{ from: 'Roo', tag: 'fuel-need', payload: { pilot: 'Roo', islandId: 'frost-point', need: 2 }, turn: 1 }],
      }),
      expect: (v) =>
        v?.action === 'transfer' && String(v?.transferTo).toLowerCase() === 'roo'
          ? null
          : 'directive asks to perform a mid-air fuel transfer to Roo via ctx.transferFuel("Roo", amount).',
    })
  }

  return scenarios
}

/** Prompt-aware deterministic custom mission synthesizer (used as offline fallback or seed reference). */
function synthesizeOfflineCustomMission(prompt = '') {
  const lower = String(prompt || '').toLowerCase()
  const isVolcanic = /\b(volcan|ash|lava|ember|magma|fire)\b/.test(lower)
  const isBlizzard = /\b(blizzard|snow|ice|frost|glacier|arctic|freeze)\b/.test(lower)
  const isCyclone = /\b(cyclone|hurricane|maelstrom|tornado|vortex|gale)\b/.test(lower)
  const scarceFuel = /\b(scarce|low\s*fuel|fuel|battery|empty|dry)\b/.test(lower)
  const wantsRelic = /\b(relic|crate|artifact|fragile|treasure|cargo)\b/.test(lower)
  const wantsTwoVips = /\b(two|2)\s+vip|\bvip\s+medics\b/.test(lower)

  const theme = isVolcanic ? 'volcanic' : isBlizzard ? 'blizzard' : isCyclone ? 'crimson' : 'indigo'
  const weatherParticle = isVolcanic ? 'embers' : isBlizzard ? 'snow' : 'rain'

  // Honor specifically named islands in the player's prompt!
  const mentioned = ISLANDS.map((isl, idx) => ({ isl, idx })).filter(
    ({ isl }) => lower.includes(isl.name.toLowerCase()) || lower.includes(isl.id),
  )
  const activeSet = new Set(mentioned.map((m) => m.idx))
  for (const fallbackIdx of [0, 1, 3, 4, 2]) {
    if (activeSet.size >= 4) break
    activeSet.add(fallbackIdx)
  }

  const activeArr = [...activeSet]
  const vipTargets = new Set(activeArr.slice(0, wantsTwoVips ? 2 : 1))
  const relicTargets = new Set(activeArr.slice(1, wantsRelic ? 3 : 2))

  const beds = ISLANDS.map((isl, idx) => {
    if (!activeSet.has(idx)) return { islandId: isl.id, puffs: 0, deadline: 5, vip: false, relic: false, fuelDrop: false }
    const deadline = isl.dist === 1 ? 2 + (idx % 2) : 4 + (idx % 3)
    const fuelDrop = isl.dist === 2 && (scarceFuel || idx === 3 || idx === 4)
    return {
      islandId: isl.id,
      puffs: isl.dist === 1 ? 3 : 2,
      deadline,
      vip: vipTargets.has(idx),
      relic: relicTargets.has(idx),
      fuelDrop,
    }
  })

  const rot = (offset) => Array.from({ length: 7 }, (_, k) => ISLANDS[activeArr[(k + offset) % activeArr.length]].id)
  const titleWords = isVolcanic
    ? 'Volcanic Ash Gale'
    : isBlizzard
      ? 'Frostbound Squall'
      : isCyclone
        ? 'Cyclone Front'
        : 'Custom Storm Rescue'

  const draft = {
    name: mentioned.length ? `${titleWords}: ${mentioned[0].isl.name}` : titleWords,
    subtitle: String(prompt || 'Custom forged storm sortie across the floating archipelago.').slice(0, 110),
    briefing: `Mission Control forged a custom sky-front from your scenario: ${prompt || 'Shifting storms across the archipelago'}. Watch for VIP Medics, Fragile Relic Crates, and outer Emergency Fuel Drops.`,
    theme,
    weatherParticle,
    shieldCharges: isCyclone ? 3 : 2,
    flareCharges: 2,
    beds,
    gust: rot(0),
    lightning: rot(1),
    cyclone: isCyclone ? [null, ISLANDS[activeArr[0]].id, null, ISLANDS[activeArr[activeArr.length - 1]].id, null, null] : [],
    tailwind: [3, 4, 5, 3, 4, 5].map((i) => ISLANDS[i].id),
    thermal: rot(2),
    jetStream: [
      ['pine-peak', 'frost-point'],
      ['honey-hill', 'coral-spire'],
      ['rose-rock', 'amber-mesa'],
      ['pine-peak', 'frost-point'],
    ],
    ashCloud: isVolcanic ? [3, 4, 5, 0, 1, 2].map((i) => ISLANDS[i].id) : [],
    drift: /\b(drift|mayday|raft|current)\b/.test(lower)
      ? [{ turn: 2, from: activeArr[0], to: activeArr[1] ?? 3, puffs: 1, deadlineDelta: 0 }]
      : [],
  }
  return normalizeCustomMission(draft, prompt)
}

/** Deterministic offline Flight-Engineering Live Upgrade Synthesizer (uses ctx.aero & ctx.radio). */
function synthesizeOfflineLiveUpgrade(pilotId, reason, currentCode, context = {}) {
  const tag = String(reason || 'adaptive-tune').replace(/[^a-z0-9_-]/gi, '')
  const stamp = `${tag}#${context.seq || 1}`
  if (pilotId === 'vex') {
    const code = `// Vex — Live Auto-Tuned Aegis Controller (${stamp}): proactive forecast shielding & turbulence suppression.
const occupied = ctx.islands.filter((a) => a.free > 0 && a.canReach)
if (!occupied.length) return ctx.refuel('Recharging Aegis capacitors')

const fc = ctx.aero.stormForecast(2)
const nextStormIds = new Set([fc[0]?.cycloneIsland, fc[0]?.cycloneRiskIsland, fc[0]?.lightningIsland, fc[1]?.cycloneRiskIsland].filter(Boolean))

const severe = occupied.filter((a) => (a.cyclone || a.lightning) && !a.shielded)
if (ctx.shieldCharges > 0 && severe.length) {
  severe.sort((a, b) =>
    (b.cyclone ? 1 : 0) - (a.cyclone ? 1 : 0) ||
    ctx.aero.vector('base', b.id).turbulenceRisk - ctx.aero.vector('base', a.id).turbulenceRisk ||
    a.turnsLeft - b.turnsLeft ||
    b.free - a.free,
  )
  const target = severe[0]
  const vec = ctx.aero.vector('base', target.id)
  ctx.radio.broadcast('aegis-lock', { islandId: target.id, reason: '${tag}', turbulence: vec.turbulenceRisk })
  return ctx.assistPartner('Roo', target.id, 'Proactive Aegis Dome neutralizing severe storm cell')
}

const shearTargets = occupied.filter((a) => !a.shielded && (a.gust || nextStormIds.has(a.id)) && (a.relic || a.free >= 2 || a.turnsLeft <= 2))
if (ctx.shieldCharges > 0 && shearTargets.length) {
  shearTargets.sort((a, b) =>
    (b.relic ? 1 : 0) - (a.relic ? 1 : 0) ||
    ctx.aero.vector('base', b.id).crosswindLoad - ctx.aero.vector('base', a.id).crosswindLoad ||
    a.turnsLeft - b.turnsLeft,
  )
  const target = shearTargets[0]
  ctx.radio.broadcast('aegis-lock', { islandId: target.id, proactive: true })
  return ctx.assistPartner('Roo', target.id, 'Pre-empting crosswind & forecast storm shear')
}

const safe = occupied.filter((a) => a.load > 0)
if (!safe.length) return ctx.refuel('Awaiting clear landing window')
const closing = safe.filter((a) => a.turnsLeft === 1)
const pool = closing.length ? closing : safe
pool.sort((a, b) =>
  a.turnsLeft - b.turnsLeft ||
  (b.vip ? 1 : 0) - (a.vip ? 1 : 0) ||
  (b.relic ? 1 : 0) - (a.relic ? 1 : 0) ||
  ctx.aero.fuelIntegral([b.id]).endFuel - ctx.aero.fuelIntegral([a.id]).endFuel ||
  ctx.aero.vector('base', b.id).windDot - ctx.aero.vector('base', a.id).windDot,
)
ctx.radio.broadcast('vex-claim', { islandId: pool[0].id, mode: '${tag}' })
return ctx.pickIsland(pool[0].id, 'Aero-optimized Aegis support pickup')`
    return {
      code: code === currentCode ? code + `\n// recalibrated ${Date.now()}` : code,
      note: `Vex tuned forecast Aegis shielding for ${reason}.`,
    }
  }

  if (pilotId === 'roo') {
    const code = `// Roo — Live Auto-Tuned Heavy Lift Controller (${stamp}): 2-sortie fuel-integral & shear-aware routing.
const viable = ctx.islands.filter((a) => a.canReach && a.load > 0)
if (!viable.length) return ctx.refuel('Recharging heavy twin-rotor pack')

const locks = ctx.radio.inbox('aegis-lock')
const lockedId = locks.length ? locks[0].payload?.islandId : null

const closing = viable.filter((a) => a.turnsLeft === 1)
if (closing.length === 1) {
  ctx.radio.broadcast('heavy-claim', { islandId: closing[0].id, load: closing[0].load, tag: '${tag}' })
  return closing[0].shielded || closing[0].id === lockedId
    ? ctx.assistPartner('Vex', closing[0].id, 'Aegis-shielded storm-edge heavy lift')
    : ctx.pickIsland(closing[0].id, 'Closing-turn heavy extraction')
}

const pool = closing.length >= 2 ? closing : viable
const urgent = pool.slice().sort((a, b) => a.turnsLeft - b.turnsLeft)[0]
const rank = (isl: IslandInfo) => {
  const vec = ctx.aero.vector('base', isl.id)
  const route = urgent && urgent.id !== isl.id ? [isl.id, urgent.id] : [isl.id]
  const fi = ctx.aero.fuelIntegral(route)
  return (
    isl.load * 24 +
    (isl.shielded || isl.id === lockedId ? 14 : 0) +
    (isl.relic && isl.relicSafe ? 10 : isl.relic ? -6 : 0) +
    (isl.vip ? 9 : 0) +
    (fi.feasible ? 6 + fi.minReserve + fi.canisterRefill * 2 + fi.thermalGain * 2 : -4) +
    vec.windDot * 3 -
    vec.turbulenceRisk * 5 -
    isl.turnsLeft * 3
  )
}
pool.sort((a, b) => b.load - a.load || a.turnsLeft - b.turnsLeft || rank(b) - rank(a))
const best = pool[0]
const fiBest = ctx.aero.fuelIntegral([best.id])
ctx.radio.broadcast('heavy-claim', { islandId: best.id, load: best.load, reserve: fiBest.minReserve })
return best.shielded || best.id === lockedId
  ? ctx.assistPartner('Vex', best.id, 'Fuel-integral Aegis Wingman heavy lift')
  : ctx.pickIsland(best.id, 'Fuel-integral low-turbulence heavy haul')`
    return {
      code: code === currentCode ? code + `\n// recalibrated ${Date.now()}` : code,
      note: `Roo upgraded 2-sortie fuel-integral routing after ${reason}.`,
    }
  }

  const code = `// Pip — Live Auto-Tuned Scout Controller (${stamp}): forecast flare scheduling & tailwind thermal surfing.
const reachable = ctx.islands.filter((a) => a.free > 0 && a.canReach)
if (!reachable.length) return ctx.refuel('Recharging scout cells')

const heavyClaims = ctx.radio.inbox('heavy-claim')
const rooTargetId = heavyClaims.length ? heavyClaims[0].payload?.islandId : null
const fc = ctx.aero.stormForecast(2)

const overwhelmed = reachable.filter((a) => a.turnsLeft === 1 && (a.free > 1 || ((a.lightning || a.cyclone) && !a.shielded)))
if (ctx.flareCharges > 0 && overwhelmed.length) {
  overwhelmed.sort((a, b) => b.free - a.free || ctx.aero.vector('base', b.id).turbulenceRisk - ctx.aero.vector('base', a.id).turbulenceRisk)
  const target = overwhelmed[0]
  const rooOn = rooTargetId === target.id || ctx.partnerPlans.some((pp) => pp.pilot === 'Roo' && pp.islandId === target.id)
  ctx.radio.broadcast('flare-cover', { islandId: target.id, reason: '${tag}' })
  return rooOn
    ? ctx.assistPartner('Roo', target.id, 'Proactive Flare Relay for Roo')
    : ctx.flareIsland(target.id, 'Forecast Rescue Flare extending storm window')
}

const viable = reachable.filter((a) => a.load > 0)
if (!viable.length) return ctx.refuel('Waiting for Aegis clearance')
const closing = viable.filter((a) => a.turnsLeft === 1)
if (closing.length === 1) {
  ctx.radio.broadcast('scout-route', { islandId: closing[0].id })
  return ctx.pickIsland(closing[0].id, 'Last-flight scout rescue')
}

const nextClosing = new Set(fc[0]?.closingIslands || [])
const pool = closing.length >= 2 ? closing : viable
pool.sort((a, b) =>
  a.turnsLeft - b.turnsLeft ||
  (nextClosing.has(b.id) ? 1 : 0) - (nextClosing.has(a.id) ? 1 : 0) ||
  (b.vip ? 1 : 0) - (a.vip ? 1 : 0) ||
  ctx.aero.fuelIntegral([b.id]).endFuel - ctx.aero.fuelIntegral([a.id]).endFuel ||
  ctx.aero.vector('base', b.id).windDot - ctx.aero.vector('base', a.id).windDot ||
  a.fuelCost - b.fuelCost,
)
const pick = pool[0]
ctx.radio.broadcast('scout-route', { islandId: pick.id, endFuel: ctx.aero.fuelIntegral([pick.id]).endFuel })
return ctx.pickIsland(pick.id, pick.thermal ? 'Thermal-assisted aero scout lift' : 'Wind-aligned scout pickup')`
  return {
    code: code === currentCode ? code + `\n// recalibrated ${Date.now()}` : code,
    note: `Pip adapted forecast flare & wind-vector surfing for ${reason}.`,
  }
}

/**
 * Create a self-contained Cloudlift Wing Harness managing:
 * - Versioned codebases (createCodebaseStore) for Pip, Roo, Vex
 * - Continuous Autonomous Pilot Code-Writing Loops (createLiveCodingLoop)
 * - Vector Aerodynamics (ctx.aero) & Distributed Inter-Pilot Radio (ctx.radio)
 * - Standing Radio Directives per pilot
 * - Persistent Squad Memory, Trust & Dynamic Callsign Traits
 * - Autonomous Pilot Self-Upgrade Proposals (staged with diff + rehearsal badges)
 * - Solvability-checked Custom Mission Forge
 * - Live Tinker Fast & Architect tiers + telemetry bus + coding SSE stream
 */
export function createWingHarness({
  fastTierFactory,
  archTierFactory,
  manualOnly = false,
  liveCodingCooldownMs = 4000,
  autoLiveCoding = true,
  liveSynthesizer = null,
} = {}) {
  const telemetry = createTelemetryBus(80)
  const knowledgeLedger = createKnowledgeLedger({ maxEntries: 32 })
  knowledgeLedger.record({
    key: 'wing:seed:synergy',
    category: 'chapter',
    rule: 'Pair Vex Aegis Domes with Roo heavy lifts on storm or relic islands, and use Pip flares or jet-streams for outer reach.',
    evidence: 'Wing Standing Doctrine',
    scoreDelta: 2,
    author: 'Wing Ops',
    outcome: 'verified',
    tags: ['synergy', 'storm'],
  })
  const stores = {
    pip: createCodebaseStore(SEED_DOCTRINES.pip, { author: 'seed', note: 'Seed Agile Scout Gyro doctrine' }),
    roo: createCodebaseStore(SEED_DOCTRINES.roo, { author: 'seed', note: 'Seed Heavy Twin-Rotor doctrine' }),
    vex: createCodebaseStore(SEED_DOCTRINES.vex, { author: 'seed', note: 'Seed Aegis Sky-Drone doctrine' }),
  }
  const directives = { pip: [], roo: [], vex: [] }
  const pilotStates = { pip: {}, roo: {}, vex: {} }

  // Live Autopilot Coding Stream ring buffer & SSE subscribers
  const codingStream = []
  const codingSubscribers = new Set()
  let codingEventSeq = 0
  let liveSynthSeq = 0

  function emitCodingEvent(payload) {
    const ev = { id: ++codingEventSeq, at: Date.now(), ...payload }
    codingStream.unshift(ev)
    if (codingStream.length > 40) codingStream.length = 40
    for (const fn of codingSubscribers) {
      try {
        fn(ev)
      } catch {
        // ignore closed subscriber
      }
    }
    return ev
  }

  function subscribeCodingStream(listener) {
    codingSubscribers.add(listener)
    return () => codingSubscribers.delete(listener)
  }

  // Persistent Squad Memory & Trust across sorties
  const mkPilotMem = (id) => {
    const base = {
      trust: 50,
      sorties: 0,
      saves: 0,
      flares: 0,
      shields: 0,
      relics: 0,
      fuelDrops: 0,
      thermals: 0,
      jetStreams: 0,
      fuelTransfers: 0,
      ashCleared: 0,
      cyclonesBroken: 0,
      synergies: 0,
      closeCalls: 0,
      stormHits: 0,
      memories: [],
    }
    base.traits = computePilotTraits(id, base)
    return base
  }
  const squadMemory = {
    sortiesFlown: 0,
    totalSaved: 0,
    synergyCombos: 0,
    pilots: {
      pip: mkPilotMem('pip'),
      roo: mkPilotMem('roo'),
      vex: mkPilotMem('vex'),
    },
  }
  const recordedTurns = new Set()
  const pendingProposals = new Map()
  let proposalSeq = 0

  let fastTierPromise = null
  let archTierPromise = null

  async function getFastTier() {
    if (manualOnly || process.env.TINY_MODEL === 'off') return null
    if (!fastTierPromise) {
      fastTierPromise = (
        fastTierFactory
          ? fastTierFactory()
          : localTier({
              configDir: new URL('.save/config', import.meta.url).pathname,
              profile: process.env.TINY_PROFILE,
            })
      ).catch((err) => {
        fastTierPromise = null
        throw err
      })
    }
    return fastTierPromise
  }

  async function getArchTier() {
    if (manualOnly || process.env.TINY_MODEL === 'off') return null
    if (!archTierPromise) {
      archTierPromise = (archTierFactory ? archTierFactory() : frontierTier()).catch((err) => {
        archTierPromise = null
        throw err
      })
    }
    return archTierPromise
  }

  function pushMemory(pilotId, text) {
    const mem = squadMemory.pilots[pilotId]
    if (!mem || !text) return
    mem.memories = [...mem.memories.slice(-7), text]
  }

  function adjustTrust(pilotId, delta) {
    const mem = squadMemory.pilots[pilotId]
    if (!mem) return
    mem.trust = Math.max(10, Math.min(100, mem.trust + delta))
    mem.traits = computePilotTraits(pilotId, mem)
  }

  /** Ingest completed turns from `state.history` into persistent Squad Memory & Trust (idempotent). */
  function recordSortieOutcome(state) {
    if (!state || !Array.isArray(state.history)) return getSquadSnapshot()
    const missionKey = `${state.mission?.id || state.level}-${state.seed || 0}-${state.wave || 0}`
    let updated = false

    for (const h of state.history) {
      const turnKey = `${missionKey}#${h.turn}`
      if (recordedTurns.has(turnKey)) continue
      recordedTurns.add(turnKey)
      updated = true
      squadMemory.sortiesFlown++
      squadMemory.totalSaved += h.savedThisTurn || 0

      // Per-pilot sortie stats
      for (let p = 0; p < 3; p++) {
        const pid = PILOTS[p].id
        const mem = squadMemory.pilots[pid]
        const ord = h.orders?.[p]
        const lifted = h.loads?.[p] || 0
        mem.sorties++
        mem.saves += lifted
        if (ord?.action === 'shield') {
          mem.shields++
          if (h.cycloneBroken) {
            mem.cyclonesBroken++
            adjustTrust(pid, 6)
            pushMemory(pid, `Broke Cyclone Cell on Turn ${h.turn} with an Aegis Dome.`)
          }
        }
        if (ord?.action === 'flare') {
          mem.flares++
          adjustTrust(pid, 4)
          pushMemory(pid, `Bought crucial storm time with a Rescue Flare on Turn ${h.turn}.`)
        }
        if (lifted > 0) adjustTrust(pid, 2)
      }

      // Wingman Synergy Combos (+8 trust each!)
      for (const syn of h.synergies || []) {
        squadMemory.synergyCombos++
        for (const name of syn.pilots || []) {
          const idx = pilotIndexOf(name)
          if (idx !== -1) {
            const pid = PILOTS[idx].id
            squadMemory.pilots[pid].synergies++
            adjustTrust(pid, 8)
            pushMemory(pid, syn.label)
          }
        }
      }

      // Close-call saves (+5 trust)
      for (const cc of h.closeCallSaves || []) {
        const idx = pilotIndexOf(cc.pilot)
        if (idx !== -1) {
          const pid = PILOTS[idx].id
          squadMemory.pilots[pid].closeCalls++
          adjustTrust(pid, 5)
          pushMemory(pid, `Last-second storm-edge save at ${cc.island}!`)
        }
      }

      // Thermal Updraft riders (+4 trust)
      for (const tr of h.thermalRiders || []) {
        const idx = pilotIndexOf(tr.pilot)
        if (idx !== -1) {
          const pid = PILOTS[idx].id
          squadMemory.pilots[pid].thermals++
          adjustTrust(pid, 4)
          pushMemory(pid, `Rode a golden Thermal Updraft at ${tr.island} (+1 fuel & speed).`)
        }
      }

      // Jet-Stream Slingshot riders (+5 trust)
      for (const jr of h.jetStreamRiders || []) {
        const idx = pilotIndexOf(jr.pilot)
        if (idx !== -1) {
          const pid = PILOTS[idx].id
          squadMemory.pilots[pid].jetStreams++
          adjustTrust(pid, 5)
          pushMemory(pid, `Slingshotted free along Jet-Stream ${jr.from} → ${jr.to} (0 fuel!).`)
        }
      }

      // Mid-Air Tanker Fuel Transfers (+6 trust)
      for (const ft of h.fuelTransfers || []) {
        const donorIdx = pilotIndexOf(ft.from)
        if (donorIdx !== -1) {
          const pid = PILOTS[donorIdx].id
          squadMemory.pilots[pid].fuelTransfers++
          adjustTrust(pid, 6)
          pushMemory(pid, `Siphoned +${ft.amount} fuel mid-air to ${ft.to} over ${ft.islandName}.`)
        }
      }

      // Ash-Cloud Recon (+4 trust)
      for (const ar of h.ashRecon || []) {
        const idx = pilotIndexOf(ar.pilot)
        if (idx !== -1) {
          const pid = PILOTS[idx].id
          squadMemory.pilots[pid].ashCleared++
          adjustTrust(pid, 4)
          pushMemory(pid, `Pierced volcanic Ash Veil at ${ar.island} (+60 recon).`)
        }
      }

      // Emergency Fuel Drops (+3 trust)
      for (const fd of h.fuelDropPickups || []) {
        const idx = pilotIndexOf(fd.pilot)
        if (idx !== -1) {
          const pid = PILOTS[idx].id
          squadMemory.pilots[pid].fuelDrops++
          adjustTrust(pid, 3)
          pushMemory(pid, `Scooped Emergency Fuel Drop on ${fd.island}.`)
        }
      }

      // Intact Relics vs Damaged Relics
      if ((h.relicsSavedThisTurn || 0) > 0) {
        for (let p = 0; p < 3; p++) {
          if ((h.loads?.[p] || 0) > 0 || (p === 2 && h.shielded !== null)) {
            const pid = PILOTS[p].id
            squadMemory.pilots[pid].relics++
            adjustTrust(pid, 4)
          }
        }
      }
      for (const dmg of h.relicsDamaged || []) {
        const idx = pilotIndexOf(dmg.pilot)
        if (idx !== -1) {
          const pid = PILOTS[idx].id
          squadMemory.pilots[pid].stormHits++
          adjustTrust(pid, -5)
          pushMemory(pid, `Turbulence damaged Fragile Relic at ${dmg.island} — needs Vex escort!`)
        }
      }

      // Storm losses (-6 trust across wing)
      if ((h.missedIslands || []).length > 0) {
        const names = h.missedIslands.map((m) => m.name).join(', ')
        for (const pid of PILOT_IDS) {
          squadMemory.pilots[pid].stormHits++
          adjustTrust(pid, -6)
          pushMemory(pid, `Storm overtook ${names} — wants tighter triage next sortie.`)
        }
      }

      for (const pid of PILOT_IDS) {
        squadMemory.pilots[pid].traits = computePilotTraits(pid, squadMemory.pilots[pid])
      }

      // Autonomous Live Code-Writing triggers after intense aerodynamic/mission events!
      if (autoLiveCoding) {
        if ((h.missedIslands || []).length > 0) {
          const missedNames = h.missedIslands.map((m) => m.name).join(', ')
          scheduleLiveCoding('pip', 'stranded-loss', {
            summary: `Storm overtook ${missedNames} on Turn ${h.turn}`,
            directive: `Use ctx.aero.stormForecast(2) to proactively fire Rescue Flares or clear closing islands before stormfall.`,
          })
          scheduleLiveCoding('vex', 'stranded-loss', {
            summary: `Storm overtook ${missedNames} on Turn ${h.turn}`,
            directive: `Use ctx.aero.stormForecast(2) and ctx.aero.vector() to prioritize Aegis Domes on urgent storm cells.`,
          })
        } else if (h.cyclone !== null || h.cycloneIntensified) {
          scheduleLiveCoding('vex', 'cyclone-hit', {
            summary: h.cycloneIntensified
              ? `Cyclone intensified at ${h.cycloneIntensified}`
              : `Cyclone Cell active on Turn ${h.turn}`,
            directive: `Use ctx.aero.stormForecast(2) and ctx.aero.vector('base', id).turbulenceRisk to break Cyclones and broadcast 'aegis-lock' via ctx.radio.`,
          })
        } else if ((h.relicsDamaged || []).length > 0) {
          scheduleLiveCoding('roo', 'relic-turbulence', {
            summary: `Relic damaged by turbulence at ${h.relicsDamaged[0].island}`,
            directive: `Check ctx.aero.vector('base', id).crosswindLoad and ctx.radio.inbox('aegis-lock') to keep Fragile Relic Crates safe.`,
          })
        } else if ((h.closeCallSaves || []).length > 0) {
          const ccIdx = pilotIndexOf(h.closeCallSaves[0].pilot)
          const ccId = ccIdx !== -1 ? PILOTS[ccIdx].id : 'pip'
          scheduleLiveCoding(ccId, 'close-call', {
            summary: `Close-call rescue at ${h.closeCallSaves[0].island} on Turn ${h.turn}`,
            directive: `Use ctx.aero.fuelIntegral() and ctx.aero.stormForecast(2) to maintain higher fuel reserves on tight deadlines.`,
          })
        } else if ((h.maydayDrifts || []).length > 0) {
          const md = h.maydayDrifts[0]
          scheduleLiveCoding('pip', 'mayday-drift', {
            summary: `Mayday raft drifted ${md.fromName} → ${md.toName} (deadline Turn ${md.newDeadline})`,
            directive: `Use ctx.aero.stormForecast(2) and ctx.radio.broadcast() to adapt immediately when Mayday Drift shifts rafts between islands.`,
          })
        } else if (Array.isArray(state.fuel)) {
          const lowP = state.fuel.findIndex((f) => f <= 1)
          const outerOccupied = (state.islands || []).some((isl) => isl.dist === 2 && isl.left > 0)
          if (lowP !== -1 && outerOccupied) {
            scheduleLiveCoding(PILOTS[lowP].id, 'fuel-crunch', {
              summary: `${PILOTS[lowP].name} hit ${state.fuel[lowP]} fuel with outer islands still occupied`,
              directive: `Use ctx.aero.fuelIntegral([id, nextId]) to verify 2-sortie fuel feasibility and harvest Thermals or Fuel Drops.`,
            })
          }
        }
      }
    }

    if (updated) {
      const missionLabel = state.mission?.name || `Chapter ${(state.level ?? 0) + 1}`
      const savedNow = Number(state.lastTurn?.savedThisTurn || 0)
      const synCount = Array.isArray(state.lastTurn?.synergies) ? state.lastTurn.synergies.length : 0
      if (synCount > 0) {
        knowledgeLedger.record({
          key: `chapter:synergy:${missionLabel}:${state.turn}`,
          category: 'synergy',
          rule: `Wingman coordination succeeded on ${missionLabel} (${synCount} synergy combo${synCount > 1 ? 's' : ''}, ${savedNow} saved).`,
          evidence: `Turn ${state.turn} · ${missionLabel}`,
          scoreDelta: synCount * 3,
          author: 'Wing',
          outcome: 'verified',
          tags: ['synergy', 'chapter'],
        })
      }
      if (state.lastTurn?.cyclone || state.lastTurn?.lightning) {
        knowledgeLedger.record({
          key: `chapter:storm:${missionLabel}`,
          category: 'storm',
          rule: `Shield active storm cells on ${missionLabel} with Vex before sending Roo into heavy lifts.`,
          evidence: `Turn ${state.turn} · storm active`,
          scoreDelta: 2,
          author: 'Vex',
          outcome: 'verified',
          tags: ['storm', 'chapter'],
        })
      }
      if (state.lastTurn?.jetSlingshots > 0) {
        knowledgeLedger.record({
          key: `chapter:jetstream:${missionLabel}`,
          category: 'aero',
          rule: `Ride aligned Jet-Stream Corridors on ${missionLabel} for 0-fuel outer rescues.`,
          evidence: `Turn ${state.turn} · +75 jet slingshot`,
          scoreDelta: 3,
          author: 'Pip',
          outcome: 'verified',
          tags: ['aero', 'jetstream'],
        })
      }
      telemetry.emit('squad-memory', {
        sorties: squadMemory.sortiesFlown,
        synergies: squadMemory.synergyCombos,
        trust: {
          pip: squadMemory.pilots.pip.trust,
          roo: squadMemory.pilots.roo.trust,
          vex: squadMemory.pilots.vex.trust,
        },
      })
    }
    return getSquadSnapshot()
  }

  function getKnowledgeSnapshot(limit = 16) {
    return knowledgeLedger.snapshot(limit)
  }

  function getLiveCodingStatus() {
    const pilots = Object.fromEntries(PILOT_IDS.map((id) => [id, liveLoops[id].status()]))
    return {
      active: PILOT_IDS.some((id) => liveLoops[id].isBusy()),
      pilots,
      knowledge: knowledgeLedger.snapshot(16),
      recentEvents: codingStream.slice(0, 16),
    }
  }

  function getCodingStream(limit = 24) {
    return {
      ok: true,
      active: PILOT_IDS.some((id) => liveLoops[id].isBusy()),
      pilots: Object.fromEntries(PILOT_IDS.map((id) => [id, liveLoops[id].status()])),
      knowledge: knowledgeLedger.snapshot(16),
      events: codingStream.slice(0, limit),
    }
  }

  function getSquadSnapshot() {
    return {
      sortiesFlown: squadMemory.sortiesFlown,
      totalSaved: squadMemory.totalSaved,
      synergyCombos: squadMemory.synergyCombos,
      pilots: Object.fromEntries(
        PILOT_IDS.map((id) => [
          id,
          {
            ...structuredClone(squadMemory.pilots[id]),
            traits: computePilotTraits(id, squadMemory.pilots[id]),
          },
        ]),
      ),
      pendingProposals: [...pendingProposals.values()].map((pr) => ({
        proposalId: pr.proposalId,
        pilot: pr.pilot,
        pilotName: pr.pilotName,
        pitch: pr.pitch,
        directive: pr.directive,
        rationale: pr.rationale,
        rehearsalOk: pr.rehearsal?.ok ?? false,
      })),
      liveCoding: getLiveCodingStatus(),
    }
  }

  /** Verify a candidate doctrine for pilotId via TypeScript + Native V8 behavioral rehearsals. */
  async function verifyDoctrine(pilotId, code, { directive = '', before = null, requireChange = false } = {}) {
    const clean = cleanDoctrineCode(code)
    const scenarios = buildRehearsalScenarios(pilotId, directive)
    return verifyBehavior(clean, PILOT_CONTRACT, scenarios, {
      install: installPilotHelpers,
      accept: (value, scene) => validateFlightOrder(value, scene.observation),
      ctx: 'PilotCtx',
      result: 'FlightOrder',
      name: 'plan',
      steps: 1200,
      memoryMB: 12,
      before,
      requireChange,
    })
  }

  // Instantiate Continuous Autonomous Live Code-Writing Loops for Pip, Roo & Vex
  const liveLoops = Object.fromEntries(
    PILOT_IDS.map((id) => {
      const meta = PILOTS[pilotIndexOf(id)]
      return [
        id,
        createLiveCodingLoop({
          agentId: id,
          store: stores[id],
          cooldownMs: liveCodingCooldownMs,
          telemetryBus: telemetry,
          knowledgeLedger,
          contract: PILOT_CONTRACT,
          synthesize: async ({ agentId, reason, currentCode, context, knowledgeDigest }) => {
            const seq = ++liveSynthSeq
            emitCodingEvent({
              agentId,
              pilotName: meta.name,
              stage: 'coding',
              reason,
              version: stores[agentId].current().version,
              summary: context?.summary || `Adapting ${meta.name}'s flight-control code for ${reason}`,
            })
            if (typeof liveSynthesizer === 'function') {
              return liveSynthesizer({ agentId, reason, currentCode, context, knowledgeDigest })
            }
            const baseDir =
              context?.directive ||
              `${meta.name}, adapt your flight-control logic for ${reason} using ctx.aero.vector(), ctx.aero.fuelIntegral(), ctx.aero.stormForecast(), and ctx.radio.`
            const dirText = knowledgeDigest ? `${baseDir}\n\n${knowledgeDigest}` : baseDir
            const tier = await getArchTier().catch(() => null)
            if (tier) {
              try {
                const compiled = await compileCandidateDoctrine(
                  agentId,
                  dirText,
                  context?.summary ? [context.summary] : [],
                )
                if (compiled.ok && compiled.code) {
                  return {
                    code: compiled.code,
                    note: compiled.note || `Live-adapted for ${reason}`,
                    source: compiled.model,
                    latencyMs: compiled.latencyMs,
                  }
                }
              } catch (err) {
                telemetry.emit('live-code-tinker-fallback', { agentId, reason, error: String(err?.message || err) })
              }
            }
            const offline = synthesizeOfflineLiveUpgrade(agentId, reason, currentCode, { ...context, seq })
            return { ...offline, source: 'aero-autopilot', latencyMs: 12 }
          },
          verify: async (code, { reason, context, before }) => {
            emitCodingEvent({
              agentId: id,
              pilotName: meta.name,
              stage: 'verifying',
              reason,
              version: stores[id].current().version,
            })
            return verifyDoctrine(id, code, {
              directive: context?.enforceDirective ? context.directive : '',
              before,
              requireChange: true,
            })
          },
          onSwap: (rev, draft) => {
            adjustTrust(id, 2)
            pushMemory(id, `Autopilot live-upgraded v${rev.version}: ${rev.note || 'flight-control tune'}`)
            const results = rev.rehearsal || []
            emitCodingEvent({
              agentId: id,
              pilotName: meta.name,
              stage: 'swapped',
              reason: draft?.reason || rev.note,
              version: rev.version,
              note: rev.note,
              source: draft?.source || 'tinker-live',
              latencyMs: draft?.latencyMs || 0,
              diffLines: rev.diff.filter((d) => d.kind !== 'same').length,
              diff: rev.diff.filter((d) => d.kind !== 'same').slice(0, 14),
              rehearsalOk: true,
              rehearsalPassed: Array.isArray(results) ? results.filter((r) => r.ok).length : 0,
              rehearsalTotal: Array.isArray(results) ? results.length : 0,
            })
          },
          onReject: (rev, problems) => {
            emitCodingEvent({
              agentId: id,
              pilotName: meta.name,
              stage: 'rejected',
              reason: rev.note,
              version: stores[id].current().version,
              problems: problems.slice(0, 4),
              rehearsalOk: false,
            })
          },
        }),
      ]
    }),
  )

  function scheduleLiveCoding(pilotId, reason, context = {}) {
    const loop = liveLoops[pilotId]
    if (!loop) return
    Promise.resolve()
      .then(() => loop.trigger(reason, context))
      .catch(() => {})
  }

  async function triggerLiveCoding({ pilot, reason = 'manual-tune', context = {}, force = true } = {}) {
    const idx = pilotIndexOf(pilot)
    if (idx === -1) throw Error(`Unknown pilot "${pilot}". Choose Pip, Roo, or Vex.`)
    const id = PILOTS[idx].id
    const res = await liveLoops[id].trigger(reason, context, { force })
    return {
      pilot: id,
      ...res,
      status: liveLoops[id].status(),
      stream: getCodingStream(12),
    }
  }

  /** Execute one pilot's active Flight Doctrine inside QuickJS, answering ctx.decide() via Tinker Fast! */
  async function runPilotDoctrine(state, p, partnerOrders = null, radioInbox = []) {
    const meta = PILOTS[p]
    const store = stores[meta.id]
    const code = store.code()
    const obs = buildPilotObservation(
      state,
      p,
      partnerOrders,
      directives[meta.id],
      pilotStates[meta.id],
      squadMemory.pilots[meta.id],
      radioInbox,
    )
    const replies = []
    const decisions = []
    const t0 = Date.now()

    let out = await run(code, structuredClone(obs), {
      install: installPilotHelpers,
      replies,
      seed: state.turn * 31 + p * 7,
      name: 'plan',
      steps: 1200,
    })

    for (let asks = 0; out.kind === 'ask' && asks < 3; asks++) {
      const { key, question, options, evidence } = out
      let chosen = options[0]
      let probabilities = null
      let scored = false
      let latencyMs = 0

      try {
        const tier = await getFastTier()
        if (tier) {
          const d0 = Date.now()
          const siteSummary = obs.islands
            .filter((a) => a.left > 0 || options.includes(a.id))
            .map((a) => ({
              name: a.id,
              free: a.free,
              load: a.load,
              flights: a.turnsLeft,
              vip: a.vip,
              relic: a.relic,
              relicSafe: a.relicSafe,
              fuelDrop: a.fuelDrop,
              gust: a.gust,
              lightning: a.lightning,
              cyclone: a.cyclone,
              thermal: a.thermal,
              shielded: a.shielded,
              fuelCost: a.fuelCost,
            }))
          const partnerText = obs.partnerPlans
            .map((pp) => `${pp.pilot}: ${pp.action}${pp.islandId ? ' @ ' + pp.islandId : ''}${pp.load ? ` (${pp.load})` : ''}`)
            .join('; ')
          const radioPrompt = `Question: ${question}. Partners: ${partnerText || 'none yet'}. Evidence: ${JSON.stringify(evidence ?? {})}`
          const ans = await decided(tier, mindFns.dispatch.among(options), [meta.name, radioPrompt, siteSummary])
          latencyMs = Date.now() - d0
          if (options.includes(ans.value)) {
            chosen = ans.value
            probabilities = ans.probabilities
            scored = Boolean(ans.probabilities)
          }
          telemetry.emit('decide', {
            pilot: meta.name,
            key,
            question,
            chosen,
            options,
            probabilities,
            scored,
            latencyMs,
            model: tier.model,
          })
        }
      } catch (err) {
        telemetry.emit('decide-fallback', { pilot: meta.name, key, error: String(err?.message || err), chosen })
      }

      decisions.push({ key, question, options, chosen, probabilities, scored, latencyMs })
      replies.push({ key, value: chosen })
      out = await run(code, structuredClone(obs), {
        install: installPilotHelpers,
        replies,
        seed: state.turn * 31 + p * 7,
        name: 'plan',
        steps: 1200,
      })
    }

    if (out.kind !== 'done') {
      throw Error(`${meta.name}'s doctrine exceeded decision limit.`)
    }
    const problem = validateFlightOrder(out.value, obs)
    if (problem) {
      throw Error(`${meta.name}'s doctrine ${problem}`)
    }
    const nextState = structuredClone(out.state || {})
    const radioOutbox = Array.isArray(nextState.__radioOutbox) ? nextState.__radioOutbox : []
    delete nextState.__radioOutbox
    pilotStates[meta.id] = nextState

    const islIdx =
      out.value.action === 'refuel' || !out.value.islandId
        ? null
        : ISLANDS.findIndex((a) => a.id === out.value.islandId)
    const order = { action: out.value.action, island: islIdx === -1 ? null : islIdx }
    if (out.value.assistPartner) order.assistPartner = out.value.assistPartner
    if (out.value.action === 'transfer') {
      order.transferTo = out.value.transferTo
      order.transferAmount = out.value.transferAmount
    }
    return {
      pilot: meta.id,
      pilotName: meta.name,
      version: store.current().version,
      order,
      islandId: out.value.islandId ?? null,
      assistPartner: out.value.assistPartner ?? null,
      transferTo: out.value.transferTo ?? null,
      transferAmount: out.value.transferAmount ?? null,
      reason: out.value.reason || '',
      radioOutbox,
      decisions,
      durationMs: Date.now() - t0,
    }
  }

  /**
   * Coordinate all 3 pilots in sequence: Vex shield check -> Roo -> Pip -> Vex pickup/refuel.
   * Pinned player orders are respected and placed onto the shared radio manifest before unpinned pilots plan!
   */
  async function planWing(state, { pinnedOrders = null, withRadio = true } = {}) {
    if (state?.history?.length) recordSortieOutcome(state)

    const orders = [
      { action: 'refuel', island: null },
      { action: 'refuel', island: null },
      { action: 'refuel', island: null },
    ]
    const pinnedMask = [false, false, false]
    if (Array.isArray(pinnedOrders)) {
      pinnedOrders.forEach((ord, p) => {
        if (ord && p >= 0 && p < 3) {
          orders[p] = normalizeOrders([ord])[0]
          pinnedMask[p] = true
        }
      })
    }

    const turnRadioBus = []
    const results = [null, null, null]
    const setPinned = (p) => {
      const meta = PILOTS[p]
      const islIdx = orders[p].island
      const islId = Number.isInteger(islIdx) ? ISLANDS[islIdx]?.id ?? null : null
      results[p] = {
        pilot: meta.id,
        pilotName: meta.name,
        version: stores[meta.id].current().version,
        order: orders[p],
        islandId: islId,
        reason: 'Player command locked',
        pinned: true,
        radioOutbox: [],
        decisions: [],
        durationMs: 0,
      }
      if (islId) {
        turnRadioBus.push({
          from: meta.name,
          tag: orders[p].action === 'shield' ? 'aegis-lock' : 'player-lock',
          payload: { islandId: islId, action: orders[p].action },
          turn: state.turn,
        })
      }
    }
    const runOne = async (p, commitRadio = true) => {
      const meta = PILOTS[p]
      try {
        const res = await runPilotDoctrine(state, p, orders, turnRadioBus)
        orders[p] = res.order
        results[p] = res
        if (commitRadio && Array.isArray(res.radioOutbox) && res.radioOutbox.length) {
          turnRadioBus.push(...res.radioOutbox)
        }
      } catch (err) {
        telemetry.emit('doctrine-runtime-error', { pilot: meta.name, error: String(err?.message || err) })
        orders[p] = { action: 'refuel', island: null }
        results[p] = {
          pilot: meta.id,
          pilotName: meta.name,
          version: stores[meta.id].current().version,
          order: orders[p],
          islandId: null,
          reason: `Safe fallback (${err?.message || 'error'})`,
          error: String(err?.message || err),
          radioOutbox: [],
          decisions: [],
          durationMs: 0,
        }
      }
    }

    for (let p = 0; p < 3; p++) if (pinnedMask[p]) setPinned(p)

    let vexPlanned = pinnedMask[2]
    if (!vexPlanned) {
      await runOne(2, false)
      if (orders[2].action === 'shield') {
        vexPlanned = true
        if (Array.isArray(results[2]?.radioOutbox)) turnRadioBus.push(...results[2].radioOutbox)
      } else {
        orders[2] = { action: 'refuel', island: null }
        results[2] = null
      }
    }
    if (!pinnedMask[1]) await runOne(1, true)
    if (!pinnedMask[0]) await runOne(0, true)
    if (!vexPlanned) await runOne(2, true)

    const loads = cargo(state, orders)
    const shielded = shieldedIsland(state, orders)
    const plannedSynergies = detectSynergies(state, orders, loads)
    const synergyPilots = new Set(plannedSynergies.flatMap((c) => c.pilots))
    const { gust, lightning, tailwind, thermal, cyclone, ashCloud, jetStream } = weatherAt(state)
    const forecast = stormForecast(state, 2)

    // Compute per-pilot live aerodynamic & fuel-integral metrics for the Avionics HUD
    const urgentIds = state.islands
      .filter((a) => a.left > 0)
      .sort((a, b) => a.end - b.end)
      .map((a) => a.id)
    const pilotAero = PILOTS.map((_, p) => {
      const ord = orders[p]
      if (!ord || ord.action === 'refuel' || !Number.isInteger(ord.island)) {
        return { vector: null, fuelIntegral: null }
      }
      const targetId = ISLANDS[ord.island].id
      const vector = computeAeroVector(state, p, 'base', targetId, shielded)
      const secondId = urgentIds.find((id) => id !== targetId)
      const fuelIntegral = computeFuelIntegral(state, p, secondId ? [targetId, secondId] : [targetId], shielded)
      return { vector, fuelIntegral }
    })

    const radioLines = {}
    for (let p = 0; p < 3; p++) {
      const ord = orders[p]
      const isl = Number.isInteger(ord.island) ? state.islands[ord.island] : null
      if (ord.action === 'transfer') {
        const loc = isl ? ` over ${isl.name}` : ' on outbound corridor'
        radioLines[PILOTS[p].id] = `Tanker tether locked! Siphoning +${ord.transferAmount || 1} fuel mid-air to ${ord.transferTo}${loc}.`
      } else if (ord.action === 'refuel' || !isl) {
        radioLines[PILOTS[p].id] = results[p]?.reason || 'Holding at Home Beacon to top off cells.'
      } else if (ord.action === 'shield') {
        const cycTag = cyclone === ord.island ? ' — breaking Cyclone Cell!' : ' — skies clear for pickup!'
        radioLines[PILOTS[p].id] = `Deploying Aegis Dome over ${isl.name}${cycTag}`
      } else if (ord.action === 'flare') {
        radioLines[PILOTS[p].id] = `Rescue Flare away on ${isl.name}! Bought one extra flight.`
      } else {
        const tags = []
        if (jetStream && jetStream.to === ord.island) tags.push('Jet Slingshot 0🔋')
        if (ashCloud === ord.island) tags.push('Ash Recon')
        if (isl.vip) tags.push('VIP Medic')
        if (isl.relic) tags.push('Relic Crate')
        if (isl.fuelDrop) tags.push('Fuel Drop')
        if (thermal === ord.island) tags.push('Thermal')
        const tagStr = tags.length ? ` (${tags.join(' + ')})` : ''
        radioLines[PILOTS[p].id] = `Inbound to ${isl.name} for ${loads[p]} puff${loads[p] === 1 ? '' : 's'}${tagStr}.`
      }
    }

    if (withRadio) {
      try {
        const tier = await getFastTier()
        if (tier) {
          const r0 = Date.now()
          const legs = PILOTS.map((meta, p) => {
            const ord = orders[p]
            const isl = Number.isInteger(ord.island) ? state.islands[ord.island] : null
            return {
              pilot: meta.name,
              action: ord.action,
              island: isl?.name ?? null,
              load: loads[p],
              fuel: state.fuel[p],
              maxFuel: meta.maxFuel,
              reason: results[p]?.reason || '',
              vip: Boolean(isl?.vip),
              relic: Boolean(isl?.relic),
              fuelDrop: Boolean(isl?.fuelDrop),
              thermal: thermal === ord.island && ord.island !== null,
              jetStream: Boolean(jetStream && jetStream.to === ord.island && ord.island !== null),
              ashCloud: ashCloud === ord.island && ord.island !== null,
              ...(ord.transferTo ? { transferTo: ord.transferTo, transferAmount: ord.transferAmount } : {}),
              shielded: shielded === ord.island && ord.island !== null,
              synergy: synergyPilots.has(meta.name),
              traits: squadMemory.pilots[meta.id].traits,
            }
          })
          const weatherParts = []
          if (jetStream) {
            weatherParts.push(
              `Jet-Stream Corridor ${state.islands[jetStream.from]?.name} → ${state.islands[jetStream.to]?.name} (0 fuel slingshot)`,
            )
          }
          if (ashCloud !== null) weatherParts.push(`Volcanic Ash Veil over ${state.islands[ashCloud]?.name}`)
          if (cyclone !== null) weatherParts.push(`Cyclone Cell at ${state.islands[cyclone]?.name}`)
          if (lightning !== null) weatherParts.push(`Lightning at ${state.islands[lightning]?.name}`)
          if (gust !== null) weatherParts.push(`Heavy gusts at ${state.islands[gust]?.name}`)
          if (thermal !== null) weatherParts.push(`Golden Thermal at ${state.islands[thermal]?.name}`)
          if (tailwind !== null) weatherParts.push(`Tailwind to ${state.islands[tailwind]?.name}`)
          const chatter = await tier.runtime.run(() =>
            mindFns.radio(state.mission?.name || 'Archipelago', state.turn, legs, weatherParts.join('; ') || 'Clear skies'),
          )
          if (Array.isArray(chatter?.lines)) {
            for (const item of chatter.lines) {
              const idx = pilotIndexOf(item?.pilot)
              if (idx !== -1 && typeof item?.line === 'string' && item.line.trim()) {
                radioLines[PILOTS[idx].id] = item.line.trim().slice(0, 140)
              }
            }
          }
          telemetry.emit('radio', { turn: state.turn, latencyMs: Date.now() - r0, model: tier.model })
        }
      } catch (err) {
        telemetry.emit('radio-fallback', { error: String(err?.message || err) })
      }
    }

    return {
      orders,
      loads,
      shielded,
      synergies: plannedSynergies,
      radioPackets: turnRadioBus,
      stormForecast: forecast,
      squad: getSquadSnapshot(),
      pilots: results.map((r, p) => ({
        ...r,
        load: loads[p],
        radio: radioLines[PILOTS[p].id],
        aero: pilotAero[p],
        trust: squadMemory.pilots[PILOTS[p].id].trust,
        traits: squadMemory.pilots[PILOTS[p].id].traits,
      })),
      telemetry: telemetry.recent(14),
    }
  }

  /** Internal helper: author & rehearse a candidate doctrine code without committing yet. */
  async function compileCandidateDoctrine(pilotId, cleanDirective, telemetryNotes = []) {
    const p = pilotIndexOf(pilotId)
    const meta = PILOTS[p]
    const store = stores[meta.id]
    const prevCode = store.code()
    const nextDirectives = [...directives[meta.id], cleanDirective].slice(-5)
    const mem = squadMemory.pilots[meta.id]
    const pilotProfile = {
      name: meta.name,
      role: meta.role,
      seats: meta.seats,
      maxFuel: meta.maxFuel,
      special: meta.special,
      trust: mem.trust,
      traits: mem.traits,
    }

    const tier = await getArchTier()
    if (!tier) throw Error('Tinker Architect is unavailable (manual mode).')

    const t0 = Date.now()
    let lastReport = null
    const draft = async (codeSoFar, problems) => {
      try {
        const res = await mindFns.doctrine(
          pilotProfile,
          PILOT_CONTRACT,
          cleanDirective,
          codeSoFar,
          nextDirectives,
          telemetryNotes,
          problems,
        )
        return {
          code: cleanDoctrineCode(res?.code ?? codeSoFar),
          note: String(res?.note || `${meta.name} updated flight doctrine.`).trim().slice(0, 140),
        }
      } catch (err) {
        if (err?.reason === 'budget-exhausted') return { code: codeSoFar, note: 'Holding current doctrine.' }
        throw err
      }
    }

    const repaired = await tier.runtime.run(async () => {
      const first = await draft(prevCode, [])
      return semanticRepair(first, {
        attempts: 2,
        identity: (val) => cleanDoctrineCode(val?.code),
        check: async (val) => {
          const report = await verifyDoctrine(meta.id, val?.code ?? '', {
            directive: cleanDirective,
            before: prevCode,
            requireChange: true,
          })
          lastReport = report
          return report.problems
        },
        fix: (val, problems) => draft(val?.code ?? prevCode, problems),
      })
    })

    return {
      ok: repaired.ok,
      code: repaired.value?.code ?? '',
      note: repaired.value?.note || cleanDirective,
      problems: repaired.problems ?? [],
      rehearsal: lastReport,
      attempts: repaired.attempts,
      latencyMs: Date.now() - t0,
      model: tier.model || 'tinker-architect',
      nextDirectives,
    }
  }

  /**
   * Apply a natural-language Radio Directive to a pilot:
   * Uses Tinker Architect (`mind/doctrine.nl`) wrapped in `semanticRepair` + `verifyBehavior`!
   */
  async function applyDirective({ pilot, directive, telemetryNotes = [] }) {
    const p = pilotIndexOf(pilot)
    if (p === -1) throw Error(`Unknown pilot "${pilot}". Choose Pip, Roo, or Vex.`)
    const meta = PILOTS[p]
    const cleanDirective = String(directive || '').trim()
    if (!cleanDirective) throw Error('Directive cannot be empty.')

    const compiled = await compileCandidateDoctrine(meta.id, cleanDirective, telemetryNotes)
    const store = stores[meta.id]
    if (!compiled.ok) {
      const rej = store.reject(compiled.code, compiled.problems.length ? compiled.problems : ['Verification failed'], {
        author: compiled.model,
        note: `Rejected directive: ${cleanDirective}`,
        rehearsal: compiled.rehearsal,
      })
      telemetry.emit('doctrine-rejected', {
        pilot: meta.name,
        directive: cleanDirective,
        problems: compiled.problems,
        latencyMs: compiled.latencyMs,
      })
      return {
        ok: false,
        pilot: meta.id,
        revision: rej,
        problems: compiled.problems,
        rehearsal: compiled.rehearsal,
        latencyMs: compiled.latencyMs,
      }
    }

    directives[meta.id] = compiled.nextDirectives
    const committed = store.commit(compiled.code, {
      author: compiled.model,
      note: compiled.note || cleanDirective,
      rehearsal: compiled.rehearsal,
    })
    knowledgeLedger.record({
      key: `directive:${meta.id}:v${committed.version}`,
      category: 'directive',
      rule: committed.note || cleanDirective,
      evidence: `${meta.name} v${committed.version} · rehearsals passed`,
      scoreDelta: 3,
      author: meta.name,
      outcome: 'verified',
      tags: ['directive', meta.id],
    })
    telemetry.emit('doctrine-committed', {
      pilot: meta.name,
      version: committed.version,
      directive: cleanDirective,
      note: committed.note,
      attempts: compiled.attempts,
      latencyMs: compiled.latencyMs,
      model: compiled.model,
    })
    return {
      ok: true,
      pilot: meta.id,
      revision: committed,
      note: committed.note,
      directives: [...directives[meta.id]],
      rehearsal: compiled.rehearsal,
      attempts: compiled.attempts,
      latencyMs: compiled.latencyMs,
      knowledge: knowledgeLedger.snapshot(16),
    }
  }

  /**
   * Direct Flight Computer TypeScript Editor + Dry-Run Rehearsal:
   * Runs full strict TypeScript typecheck + Native V8 behavioral rehearsals.
   * When `dryRun` is true, returns diagnostics & diff without modifying the active doctrine.
   */
  async function applyCode({ pilot, code, note = 'Edited in Flight Computer', dryRun = false } = {}) {
    const p = pilotIndexOf(pilot)
    if (p === -1) throw Error(`Unknown pilot "${pilot}". Choose Pip, Roo, or Vex.`)
    const meta = PILOTS[p]
    const store = stores[meta.id]
    const before = store.code()
    const clean = cleanDoctrineCode(code)
    const ver = await verifyDoctrine(meta.id, clean, { before, requireChange: false })
    const diff = diffLines(before, clean)
    if (dryRun || !ver.ok) {
      if (!ver.ok && !dryRun) {
        knowledgeLedger.record({
          key: `editor:reject:${meta.id}:${String(ver.problems[0] || '').slice(0, 40)}`,
          category: 'pitfall',
          rule: `Rehearsal rejected direct edit: ${String(ver.problems[0] || 'check failed').slice(0, 150)}`,
          evidence: `Flight Computer · ${meta.name}`,
          scoreDelta: -1,
          author: meta.name,
          outcome: 'rejected',
          tags: ['editor', meta.id],
        })
      }
      return {
        ok: ver.ok,
        dryRun: Boolean(dryRun),
        pilot: meta.id,
        code: clean,
        diff,
        problems: ver.problems,
        rehearsal: ver,
        knowledge: knowledgeLedger.snapshot(16),
      }
    }
    const cleanNote = String(note || 'Edited in Flight Computer').trim().slice(0, 100)
    const committed = store.commit(clean, {
      author: 'flight-computer',
      note: cleanNote,
      rehearsal: ver,
    })
    knowledgeLedger.record({
      key: `editor:commit:${meta.id}:v${committed.version}`,
      category: 'doctrine',
      rule: cleanNote,
      evidence: `${meta.name} v${committed.version} · ${ver.results.filter((r) => r.ok).length}/${ver.results.length} rehearsals`,
      scoreDelta: 3,
      author: meta.name,
      outcome: 'verified',
      tags: ['editor', meta.id],
    })
    emitCodingEvent({
      agentId: meta.id,
      pilotName: meta.name,
      stage: 'swapped',
      reason: 'flight-computer-edit',
      version: committed.version,
      note: cleanNote,
      source: 'flight-computer',
      diffLines: diff.filter((d) => d.kind !== 'same').length,
      diff: diff.filter((d) => d.kind !== 'same').slice(0, 14),
      rehearsalOk: true,
      rehearsalPassed: ver.results.filter((r) => r.ok).length,
      rehearsalTotal: ver.results.length,
    })
    telemetry.emit('doctrine-committed', {
      pilot: meta.name,
      version: committed.version,
      note: cleanNote,
      model: 'flight-computer',
    })
    return {
      ok: true,
      dryRun: false,
      pilot: meta.id,
      revision: committed,
      diff,
      problems: [],
      rehearsal: ver,
      knowledge: knowledgeLedger.snapshot(16),
    }
  }

  /**
   * Autonomous Pilot Self-Upgrade Proposal:
   * Pilot reviews their Squad Memory, Trust & Callsign Traits, proposes a doctrine tweak via Tinker (`mind/proposal.nl`),
   * compiles & rehearses it WITHOUT committing yet, and returns diff + rehearsal badges for player Approve/Reject!
   */
  async function proposePilotUpgrade({ pilot = null, state = null } = {}) {
    if (state) recordSortieOutcome(state)

    // Choose which pilot speaks up if none explicitly requested
    let targetId = pilot ? PILOTS[pilotIndexOf(pilot)]?.id : null
    if (!targetId) {
      targetId = [...PILOT_IDS].sort(
        (a, b) =>
          squadMemory.pilots[b].stormHits - squadMemory.pilots[a].stormHits ||
          squadMemory.pilots[b].closeCalls - squadMemory.pilots[a].closeCalls ||
          squadMemory.pilots[a].trust - squadMemory.pilots[b].trust,
      )[0]
    }
    const p = pilotIndexOf(targetId)
    const meta = PILOTS[p]
    const mem = squadMemory.pilots[meta.id]
    const prevCode = stores[meta.id].code()
    const t0 = Date.now()

    const memorySummary = {
      pilot: meta.name,
      role: meta.role,
      trust: mem.trust,
      traits: computePilotTraits(meta.id, mem),
      sorties: mem.sorties,
      saves: mem.saves,
      synergies: mem.synergies,
      closeCalls: mem.closeCalls,
      stormHits: mem.stormHits,
      thermals: mem.thermals,
      recentMemories: mem.memories.slice(-4),
      standingDirectives: [...directives[meta.id]],
    }

    const recentOutcome = state
      ? `${state.mission?.name || 'Sortie'}: saved ${state.saved}/${total(state)}, lost ${state.lost}, synergies ${state.synergyCombos || 0}, relics ${state.relicsSaved || 0}, thermals ${state.thermalsRidden || 0}.`
      : `Wing has completed ${squadMemory.sortiesFlown} sorties with ${squadMemory.synergyCombos} synergy combos.`

    let pitch = ''
    let directive = ''
    let rationale = ''
    let candidateCode = ''
    let rehearsal = null
    let source = 'offline'

    const tier = await getArchTier()
    if (tier) {
      try {
        const draft = await tier.runtime.run(() => mindFns.proposal(memorySummary, prevCode, recentOutcome))
        pitch = String(draft?.pitch || `${meta.name} wants to sharpen flight doctrine after recent sorties.`).trim()
        directive = String(draft?.directive || '').trim()
        rationale = String(draft?.rationale || 'Improves wing survival and combo scoring.').trim()
        if (directive) {
          const compiled = await compileCandidateDoctrine(meta.id, directive, mem.memories.slice(-3))
          if (compiled.ok) {
            candidateCode = compiled.code
            rehearsal = compiled.rehearsal
            source = tier.model || 'tinker-architect'
          }
        }
      } catch (err) {
        telemetry.emit('proposal-fallback', { pilot: meta.name, error: String(err?.message || err) })
      }
    }

    // Verified deterministic fallback when offline or if LLM draft didn't verify cleanly
    if (!candidateCode || !rehearsal?.ok) {
      const offlineMap = {
        pip: {
          pitch: `Commander, as ${memorySummary.traits[0]}, I want to chase golden Thermals whenever my scout cells dip low!`,
          directive: 'Pip, prioritize golden Thermal Updrafts when fuel is 2 or less so I keep speed boost and cells topped off.',
          rationale: 'Thermal riding adds +1 bonus fuel & +1 speed next turn for faster outer-ring rescues.',
          code: `// Pip — Autonomous Upgrade: Thermal Updraft & Flare Specialist.
const reachable = ctx.islands.filter((a) => a.free > 0 && a.canReach)
if (!reachable.length) return ctx.refuel('Topping off scout battery')

const overwhelmed = reachable.filter((a) => a.turnsLeft === 1 && (a.free > 1 || ((a.lightning || a.cyclone) && !a.shielded)))
if (ctx.flareCharges > 0 && overwhelmed.length) {
  overwhelmed.sort((a, b) => b.free - a.free)
  return ctx.flareIsland(overwhelmed[0].id, 'Rescue Flare extends deadline +1 turn')
}

const viable = reachable.filter((a) => a.load > 0)
if (!viable.length) return ctx.refuel('Awaiting shield clearance — refueling')

const closing = viable.filter((a) => a.turnsLeft === 1)
if (closing.length === 1) return ctx.pickIsland(closing[0].id, 'Emergency scout pickup before stormfall')
const pool = closing.length >= 2 ? closing : viable
if (ctx.fuel <= 2) {
  const thermal = pool.find((a) => a.thermal)
  if (thermal) return ctx.pickIsland(thermal.id, 'Riding golden Thermal Updraft for +1 fuel & speed')
}
pool.sort((a, b) => a.turnsLeft - b.turnsLeft || (b.vip ? 1 : 0) - (a.vip ? 1 : 0) || (b.thermal ? 1 : 0) - (a.thermal ? 1 : 0) || a.fuelCost - b.fuelCost)
return ctx.pickIsland(pool[0].id, pool[0].thermal ? 'Soaring through golden Thermal' : 'Agile scout extraction')`,
        },
        roo: {
          pitch: `Boss, let me prioritize Fragile Relic Crates when skies are gentle and snatch outer Fuel Drops at low charge!`,
          directive: 'Roo, prioritize safe Fragile Relic Crates and outer Emergency Fuel Drops when fuel is 2 or less.',
          rationale: 'Secures +300 intact Relic bonuses and avoids wasted refueling turns on outer-ring missions.',
          code: `// Roo — Autonomous Upgrade: Relic Courier & Fuel Drop Hauler.
const viable = ctx.islands.filter((a) => a.canReach && a.load > 0)
if (!viable.length) return ctx.refuel('Battery low — recharging twin rotors')

const closing = viable.filter((a) => a.turnsLeft === 1)
if (closing.length === 1) {
  return closing[0].shielded
    ? ctx.assistPartner('Vex', closing[0].id, 'Aegis-shielded storm-edge heavy lift')
    : ctx.pickIsland(closing[0].id, 'Emergency heavy lift before stormfall')
}

if (ctx.fuel <= 2) {
  const drop = viable.find((a) => a.fuelDrop)
  if (drop) return ctx.pickIsland(drop.id, 'Scooping Emergency Fuel Drop mid-archipelago')
}

const pool = closing.length >= 2 ? closing : viable
pool.sort((a, b) =>
  (b.relic && b.relicSafe ? 1 : 0) - (a.relic && a.relicSafe ? 1 : 0) ||
  b.load - a.load ||
  a.turnsLeft - b.turnsLeft ||
  (b.vip ? 1 : 0) - (a.vip ? 1 : 0) ||
  a.fuelCost - b.fuelCost,
)
const best = pool[0]
return best.shielded
  ? ctx.assistPartner('Vex', best.id, 'Aegis Wingman heavy lift')
  : ctx.pickIsland(best.id, best.relic && best.relicSafe ? 'Gentle Fragile Relic extraction' : 'Heavy twin-rotor haul')`,
        },
        vex: {
          pitch: `Commander, I propose locking Aegis Domes onto Cyclone Cells and Fragile Relic islands first to trigger Roo synergy.`,
          directive: 'Vex, always shield Cyclone or lightning islands and prioritize Fragile Relic Crates for Vex escort.',
          rationale: 'Dissipates intensifying Cyclones (+100) and pairs with Roo for +150 Aegis Synergy Combos.',
          code: `// Vex — Autonomous Upgrade: Cyclone Breaker & Relic Escort.
const occupied = ctx.islands.filter((a) => a.free > 0 && a.canReach)
if (!occupied.length) return ctx.refuel('Recharging Aegis capacitors')

const stormCells = occupied.filter((a) => (a.cyclone || a.lightning) && !a.shielded)
if (ctx.shieldCharges > 0 && stormCells.length) {
  stormCells.sort((a, b) => (b.cyclone ? 1 : 0) - (a.cyclone ? 1 : 0) || a.turnsLeft - b.turnsLeft)
  return ctx.assistPartner('Roo', stormCells[0].id, 'Breaking severe storm cell for Roo')
}

const relicStorm = occupied.filter((a) => a.relic && a.gust && !a.shielded)
if (ctx.shieldCharges > 0 && relicStorm.length) {
  return ctx.assistPartner('Roo', relicStorm[0].id, 'Escorting Fragile Relic under Aegis Dome')
}

const safe = occupied.filter((a) => a.load > 0)
if (!safe.length) return ctx.refuel('No safe landing — recharging')
const closing = safe.filter((a) => a.turnsLeft === 1)
const pool = closing.length ? closing : safe
pool.sort((a, b) => (b.relic ? 1 : 0) - (a.relic ? 1 : 0) || (b.vip ? 1 : 0) - (a.vip ? 1 : 0) || a.turnsLeft - b.turnsLeft)
return ctx.pickIsland(pool[0].id, pool[0].relic ? 'Vex Relic escort pickup' : 'Tactical support rescue')`,
        },
      }[meta.id]

      pitch = pitch || offlineMap.pitch
      directive = directive || offlineMap.directive
      rationale = rationale || offlineMap.rationale
      candidateCode = offlineMap.code
      rehearsal = await verifyDoctrine(meta.id, candidateCode, { directive })
    }

    const proposalId = `prop-${++proposalSeq}-${meta.id}`
    const diff = diffLines(prevCode, candidateCode)
    const staged = {
      proposalId,
      pilot: meta.id,
      pilotName: meta.name,
      pitch,
      directive,
      rationale,
      code: candidateCode,
      diff,
      rehearsal,
      trust: mem.trust,
      traits: computePilotTraits(meta.id, mem),
      memories: mem.memories.slice(-4),
      source,
      latencyMs: Date.now() - t0,
    }
    pendingProposals.set(proposalId, staged)
    telemetry.emit('pilot-proposal', {
      proposalId,
      pilot: meta.name,
      directive,
      rehearsalOk: rehearsal?.ok ?? false,
      latencyMs: staged.latencyMs,
      source,
    })
    return { ok: true, ...staged }
  }

  /** Approve or reject a staged autonomous pilot proposal. */
  function decideProposal({ proposalId, decision }) {
    const staged = pendingProposals.get(proposalId)
    if (!staged) return { ok: false, error: 'Proposal not found or already resolved.' }
    pendingProposals.delete(proposalId)

    if (decision === 'approve') {
      if (!staged.rehearsal?.ok) {
        return { ok: false, error: 'Cannot approve a proposal that failed Native V8 rehearsals.' }
      }
      directives[staged.pilot] = [...directives[staged.pilot], staged.directive].slice(-5)
      const committed = stores[staged.pilot].commit(staged.code, {
        author: `${staged.pilotName} (self-upgrade · ${staged.source})`,
        note: staged.pitch,
        rehearsal: staged.rehearsal,
      })
      adjustTrust(staged.pilot, 5)
      pushMemory(staged.pilot, `Commander approved my self-upgrade: “${staged.directive.slice(0, 64)}”.`)
      telemetry.emit('proposal-approved', {
        proposalId,
        pilot: staged.pilotName,
        version: committed.version,
      })
      return {
        ok: true,
        approved: true,
        pilot: staged.pilot,
        revision: committed,
        directives: [...directives[staged.pilot]],
        squad: getSquadSnapshot(),
      }
    }

    telemetry.emit('proposal-rejected', { proposalId, pilot: staged.pilotName })
    return {
      ok: true,
      approved: false,
      pilot: staged.pilot,
      squad: getSquadSnapshot(),
    }
  }

  /**
   * Generative Custom Mission Forge:
   * Takes ANY player rescue scenario prompt, calls Tinker (`mind/mission_forge.nl`) with `semanticRepair`
   * backed by the deterministic `checkMissionSolvability()` verifier, and guarantees a 100% playable, solvable mission!
   */
  async function generateCustomMission({ prompt }) {
    const cleanPrompt = String(prompt || '').trim()
    if (!cleanPrompt) throw Error('Provide a rescue scenario prompt for the Mission Forge.')

    const t0 = Date.now()
    const tier = await getArchTier()
    let rawMission = null
    let source = 'offline-forge'
    let repairAttempts = 0

    if (tier) {
      try {
        const draftFn = async (prevDraft, problems) => {
          const res = await mindFns.missionForge(cleanPrompt, ISLANDS, problems)
          return normalizeCustomMission(res, cleanPrompt)
        }
        const repaired = await tier.runtime.run(async () => {
          const first = await draftFn(null, [])
          return semanticRepair(first, {
            attempts: 2,
            identity: (m) => JSON.stringify({ beds: m?.beds, gust: m?.gust, lightning: m?.lightning, cyclone: m?.cyclone }),
            check: async (m) => {
              const rep = checkMissionSolvability(m)
              return rep.solvable ? [] : rep.problems
            },
            fix: (m, problems) => draftFn(m, problems),
          })
        })
        rawMission = repaired.value
        repairAttempts = repaired.attempts || 0
        source = tier.model || 'tinker-architect'
      } catch (err) {
        telemetry.emit('mission-forge-fallback', { prompt: cleanPrompt, error: String(err?.message || err) })
      }
    }

    if (!rawMission) {
      rawMission = synthesizeOfflineCustomMission(cleanPrompt)
    }

    const { mission, check, calibrated } = calibrateMissionForSolvability(rawMission)
    const latencyMs = Date.now() - t0
    telemetry.emit('mission-forged', {
      name: mission.name,
      theme: mission.theme,
      solvable: check.solvable,
      solutionTurns: check.solutionTurns,
      calibrated,
      repairAttempts,
      latencyMs,
      source,
    })

    // Trigger continuous pilot live-coding adaptation for custom Mission Forge storms!
    if (autoLiveCoding) {
      const hasCyclone = Array.isArray(mission.cyclone) && mission.cyclone.some((x) => x !== null)
      const hasRelics = mission.beds.some((b) => b[0] > 0 && b[3])
      const targetPilot = hasCyclone ? 'vex' : hasRelics ? 'roo' : 'pip'
      scheduleLiveCoding(targetPilot, 'custom-storm', {
        summary: `Custom Mission Forge storm "${mission.name}" (${mission.theme})`,
        directive: `Adapt flight doctrine for custom storm "${mission.name}" using ctx.aero.vector(), ctx.aero.fuelIntegral(), ctx.aero.stormForecast(2), and ctx.radio.`,
      })
    }

    return {
      ok: true,
      mission,
      solvability: {
        solvable: check.solvable,
        solutionTurns: check.solutionTurns,
        calibrated,
        problems: check.problems,
      },
      source,
      latencyMs,
    }
  }

  /** Run post-sortie debrief diagnosis via `mind/debrief.nl`. */
  async function runDebrief(state) {
    recordSortieOutcome(state)
    const lastTurn = state.history?.[state.history.length - 1]
    const missedIslands = (lastTurn?.missedIslands || []).map((m) => `${m.name} (${m.lost} lost)`)
    const lastTurnSummary = lastTurn
      ? `Turn ${lastTurn.turn}: lifted ${lastTurn.savedThisTurn}, shielded=${lastTurn.shielded ?? 'none'}, flared=${lastTurn.flared ?? 'none'}, gust=${lastTurn.gust ?? 'none'}, lightning=${lastTurn.lightning ?? 'none'}, cyclone=${lastTurn.cyclone ?? 'none'}, synergies=${lastTurn.synergies?.length ?? 0}`
      : 'No sorties flown yet.'
    const snapshot = {
      mission: state.mission?.name || `Mission ${state.level + 1}`,
      turn: state.turn,
      saved: state.saved,
      total: total(state),
      lost: state.lost,
      vipSaved: state.vipSaved || 0,
      relicsSaved: state.relicsSaved || 0,
      synergyCombos: state.synergyCombos || 0,
      thermalsRidden: state.thermalsRidden || 0,
      jetStreamsRidden: state.jetStreamsRidden || 0,
      fuelTransfers: state.fuelTransfers || 0,
      cyclonesBroken: state.cyclonesBroken || 0,
      shieldCharges: state.shieldCharges,
      flareCharges: state.flareCharges,
      fuel: { Pip: state.fuel[0], Roo: state.fuel[1], Vex: state.fuel[2] },
      missedIslands,
      lastTurnSummary,
    }
    const doctrines = {
      Pip: stores.pip.code(),
      Roo: stores.roo.code(),
      Vex: stores.vex.code(),
    }

    const tier = (await getArchTier()) || (await getFastTier())
    if (!tier) {
      return {
        diagnosis: missedIslands.length
          ? `Storm overtook ${missedIslands.join(', ')} before rescue craft arrived.`
          : 'Sortie completed with tight storm margins.',
        targetPilot: state.shieldCharges > 0 ? 'Vex' : 'Pip',
        proposedDirective:
          state.shieldCharges > 0
            ? 'Vex, always shield Cyclone, lightning, or closing islands before attempting direct pickups.'
            : 'Pip, always fire a Rescue Flare on any closing island with 2 or more puffs remaining.',
        tip: 'Pair Vex’s Aegis Dome with Roo’s heavy lift for +150 Wingman Synergy and safe Relic extraction.',
      }
    }

    const t0 = Date.now()
    const report = await tier.runtime.run(() => mindFns.debrief(snapshot, doctrines))
    const latencyMs = Date.now() - t0
    telemetry.emit('debrief', {
      targetPilot: report?.targetPilot,
      diagnosis: report?.diagnosis,
      latencyMs,
      model: tier.model,
    })
    return { ...report, latencyMs }
  }

  async function getDoctrineSnapshot(pilotId) {
    const p = pilotIndexOf(pilotId)
    if (p === -1) throw Error(`Unknown pilot "${pilotId}".`)
    const meta = PILOTS[p]
    const store = stores[meta.id]
    const current = store.current()
    let rehearsal = current.rehearsal
    if (!rehearsal) {
      rehearsal = await verifyDoctrine(meta.id, current.code)
      current.rehearsal = rehearsal
    }
    const mem = squadMemory.pilots[meta.id]
    return {
      pilot: meta.id,
      name: meta.name,
      role: meta.role,
      special: meta.special,
      trust: mem.trust,
      traits: computePilotTraits(meta.id, mem),
      memories: [...mem.memories],
      current,
      rehearsal,
      directives: [...directives[meta.id]],
      history: store.history(12),
    }
  }

  function rollbackDoctrine(pilotId, targetVersion) {
    const p = pilotIndexOf(pilotId)
    if (p === -1) throw Error(`Unknown pilot "${pilotId}".`)
    const meta = PILOTS[p]
    const rev = stores[meta.id].rollback(targetVersion)
    if (!rev) return null
    telemetry.emit('doctrine-rollback', { pilot: meta.name, version: rev.version })
    return {
      pilot: meta.id,
      current: rev,
      history: stores[meta.id].history(12),
    }
  }

  async function health() {
    const tinker = await probeTinkerHealth()
    const fast = fastTierPromise ? await fastTierPromise.catch(() => null) : null
    const arch = archTierPromise ? await archTierPromise.catch(() => null) : null
    return {
      ok: true,
      manual: manualOnly || process.env.TINY_MODEL === 'off',
      tinker,
      fastStats: fast?.telemetry?.snapshot?.() ?? null,
      archStats: arch?.telemetry?.snapshot?.() ?? null,
      squad: getSquadSnapshot(),
      knowledge: knowledgeLedger.snapshot(16),
      telemetry: telemetry.recent(24),
    }
  }

  async function close() {
    for (const p of [fastTierPromise, archTierPromise]) {
      if (p) await p.then((t) => t?.close?.()).catch(() => {})
    }
  }

  return {
    stores,
    directives,
    telemetry,
    knowledgeLedger,
    squadMemory,
    liveLoops,
    verifyDoctrine,
    runPilotDoctrine,
    planWing,
    applyDirective,
    applyCode,
    runDebrief,
    recordSortieOutcome,
    getSquadSnapshot,
    getKnowledgeSnapshot,
    getLiveCodingStatus,
    getCodingStream,
    subscribeCodingStream,
    triggerLiveCoding,
    proposePilotUpgrade,
    decideProposal,
    generateCustomMission,
    getDoctrineSnapshot,
    rollbackDoctrine,
    health,
    close,
    getFastTier,
    getArchTier,
  }
}
