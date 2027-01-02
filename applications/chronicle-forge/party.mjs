// Chronicle Forge — Programmatic Gambit Codebase Harness & Training Arena.
// Runs every Hero's TypeScript Gambit and the Dungeon Master's Monster AI Doctrine inside
// Native V8 (`../routines/sandbox.mjs`), verifies every rewrite via TypeScript typechecking +
// 5+ headless combat dummy rehearsals (`../routines/harness.mjs`), and tracks versions/diffs/rollback.

import { readFileSync } from 'node:fs'
import { run } from '../routines/sandbox.mjs'
import { createCodebaseStore, verifyBehavior } from '../routines/harness.mjs'
import {
  GRID_W,
  GRID_H,
  HERO_IDS,
  HERO_TEMPLATES,
  SKILL_DEFS,
  buildHeroObservation,
  buildDmObservation,
} from './dungeon.mjs'

export const GAMBIT_CONTRACT = readFileSync(new URL('./gambit.d.ts', import.meta.url), 'utf8')

export function cleanGambitCode(raw = '') {
  let code = String(raw || '').trim()
  code = code.replace(/^```(?:typescript|ts|javascript|js)?\s*\n?/i, '').replace(/\n?```\s*$/i, '').trim()
  // Unwrap if model wrapped in `async function decideTurn(ctx) { ... }` or `async function decideMonster(ctx) { ... }`
  const fnMatch = code.match(/^(?:export\s+)?(?:async\s+)?function\s+(?:decideTurn|decideMonster|routine)\s*\([^)]*\)(?:\s*:\s*[^\{]+)?\s*\{([\s\S]*)\}\s*$/)
  if (fnMatch) code = fnMatch[1].trim()
  return code
}

/**
 * Guest helper installer for Hero Gambits (stringified into Native V8 — must have zero outer closures!).
 */
export function installHeroHelpers(ctx) {
  const MANA = {
    taunt_guard: 10,
    shield_bash: 10,
    radiant_aegis: 16,
    solar_flare: 14,
    frost_nova: 14,
    arcane_bolt: 10,
    blink_step: 10,
    chain_lightning: 14,
    piercing_arrow: 10,
    snare_trap: 10,
    volley: 16,
    frost_arrow: 12,
    healing_elixir: 12,
    acid_flask: 12,
    smoke_bomb: 14,
    alchemist_fire: 14,
  }
  const HERO_SKILLS = {
    seraphina: ['taunt_guard', 'shield_bash', 'radiant_aegis'],
    orin: ['frost_nova', 'arcane_bolt', 'blink_step'],
    kira: ['piercing_arrow', 'snare_trap', 'volley'],
    bram: ['healing_elixir', 'acid_flask', 'smoke_bomb'],
  }
  const UNLOCK_SKILLS = {
    seraphina: ['solar_flare'],
    orin: ['chain_lightning'],
    kira: ['frost_arrow'],
    bram: ['alchemist_fire'],
  }
  const tileMap = new Map()
  for (const t of ctx.tiles || []) tileMap.set(t.x + ',' + t.y, t)
  const occSet = new Set()
  for (const a of ctx.allies || []) if (a.alive) occSet.add(a.x + ',' + a.y)
  for (const e of ctx.enemies || []) if (e.alive) occSet.add(e.x + ',' + e.y)
  const teleSet = new Set()
  for (const tg of ctx.telegraphs || []) {
    for (const p of tg.tiles || []) teleSet.add(p.x + ',' + p.y)
  }

  ctx.move = (x, y) => ({ kind: 'move', x: Math.round(x), y: Math.round(y) })
  ctx.attack = (targetIdOrPos) => {
    if (typeof targetIdOrPos === 'string') return { kind: 'attack', targetId: targetIdOrPos }
    if (targetIdOrPos && typeof targetIdOrPos === 'object') {
      const out = { kind: 'attack' }
      if (typeof targetIdOrPos.id === 'string') out.targetId = targetIdOrPos.id
      if (typeof targetIdOrPos.x === 'number' && typeof targetIdOrPos.y === 'number') {
        out.x = Math.round(targetIdOrPos.x)
        out.y = Math.round(targetIdOrPos.y)
      }
      return out
    }
    return { kind: 'attack', targetId: String(targetIdOrPos || '') }
  }
  ctx.skill = (name, targetIdOrPos) => {
    const out = { kind: 'skill', name: String(name) }
    if (typeof targetIdOrPos === 'string') out.targetId = targetIdOrPos
    else if (targetIdOrPos && typeof targetIdOrPos === 'object') {
      if (typeof targetIdOrPos.id === 'string') out.targetId = targetIdOrPos.id
      if (typeof targetIdOrPos.x === 'number' && typeof targetIdOrPos.y === 'number') {
        out.x = Math.round(targetIdOrPos.x)
        out.y = Math.round(targetIdOrPos.y)
      }
    }
    return out
  }
  ctx.useShrine = () => ({ kind: 'use_shrine' })
  ctx.openChest = () => ({ kind: 'open_chest' })
  ctx.guard = () => ({ kind: 'guard' })

  ctx.kegs = Array.isArray(ctx.kegs) ? ctx.kegs : (ctx.tiles || []).filter((t) => t.kind === 'keg').map((t) => ({ x: t.x, y: t.y }))
  ctx.prisms = Array.isArray(ctx.prisms) ? ctx.prisms : (ctx.tiles || []).filter((t) => t.kind === 'prism').map((t) => ({ x: t.x, y: t.y }))

  // 2-Ply Party Combo Coordinator (shared setup intents across hero turns)
  ctx.state ??= {}
  ctx.state.__declaredSetups = []
  const incomingSetups = Array.isArray(ctx.partySetups) ? ctx.partySetups : []
  ctx.party = {
    declareSetup: (kind, targetId = null, tile = null) => {
      const tUnit = targetId ? (ctx.enemies || []).find((e) => e.alive && e.id === targetId) : null
      const pos =
        tile && typeof tile.x === 'number' && typeof tile.y === 'number'
          ? { x: Math.round(tile.x), y: Math.round(tile.y) }
          : tUnit
            ? { x: tUnit.x, y: tUnit.y }
            : { x: ctx.self.x, y: ctx.self.y }
      const intent = {
        id: 'setup_' + ctx.self.id + '_' + ctx.turn + '_' + ctx.state.__declaredSetups.length,
        heroId: ctx.self.id,
        heroName: ctx.self.name,
        kind: String(kind || 'combo'),
        targetId: tUnit ? tUnit.id : targetId ? String(targetId) : null,
        tile: pos,
        turn: ctx.turn || 1,
        consumedBy: null,
      }
      ctx.state.__declaredSetups.push(intent)
      return intent
    },
    setups: (kind) =>
      incomingSetups
        .filter((s) => s && s.heroId !== ctx.self.id && !s.consumedBy && (!kind || s.kind === kind))
        .map((s) => ({ ...s, tile: { x: s.tile.x, y: s.tile.y } })),
  }

  ctx.dist = (a, b) => (a && b ? Math.abs(a.x - b.x) + Math.abs(a.y - b.y) : 999)
  ctx.tileAt = (x, y) => tileMap.get(Math.round(x) + ',' + Math.round(y)) || null
  ctx.isPassable = (x, y) => {
    const rx = Math.round(x)
    const ry = Math.round(y)
    const t = tileMap.get(rx + ',' + ry)
    if (!t || t.kind === 'wall' || t.kind === 'pillar' || t.kind === 'keg' || t.kind === 'prism') return false
    return !occSet.has(rx + ',' + ry)
  }
  ctx.isHazard = (x, y) => {
    const t = tileMap.get(Math.round(x) + ',' + Math.round(y))
    return Boolean(t && (t.kind === 'lava' || t.kind === 'acid' || t.kind === 'snare' || t.kind === 'temporal_snare' || t.kind === 'time_rift'))
  }
  ctx.inTelegraph = (x, y) => teleSet.has(Math.round(x) + ',' + Math.round(y))
  ctx.connectedTiles = (x, y, kind) => {
    const sx = Math.round(x)
    const sy = Math.round(y)
    const start = tileMap.get(sx + ',' + sy)
    if (!start || start.kind !== kind) return []
    const seen = new Set([sx + ',' + sy])
    const q = [{ x: sx, y: sy }]
    const out = []
    while (q.length) {
      const cur = q.shift()
      out.push(cur)
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      for (const d of dirs) {
        const nx = cur.x + d[0]
        const ny = cur.y + d[1]
        const k = nx + ',' + ny
        if (seen.has(k)) continue
        const nt = tileMap.get(k)
        if (nt && nt.kind === kind) {
          seen.add(k)
          q.push({ x: nx, y: ny })
        }
      }
    }
    return out
  }

  ctx.canUse = (name) => {
    const base = HERO_SKILLS[ctx.self.id] || []
    const extra = (UNLOCK_SKILLS[ctx.self.id] || []).filter((s) => (ctx.self.unlockedSkills || []).includes(s))
    if (!base.includes(name) && !extra.includes(name)) return false
    const cd = (ctx.self.cooldowns && ctx.self.cooldowns[name]) || 0
    return cd <= 0 && ctx.self.mana >= (MANA[name] ?? 999)
  }

  ctx.stepToward = (tx, ty, avoidHazards = true) => {
    const maxR = ctx.self.statuses?.snared > 0 ? 0 : ctx.self.moveRange
    if (maxR <= 0) return null
    let best = null
    let bestScore = Infinity
    for (const t of ctx.tiles || []) {
      if (t.kind === 'wall' || t.kind === 'pillar' || t.kind === 'keg' || t.kind === 'prism') continue
      const dMove = Math.abs(t.x - ctx.self.x) + Math.abs(t.y - ctx.self.y)
      if (dMove === 0 || dMove > maxR) continue
      if (occSet.has(t.x + ',' + t.y)) continue
      const haz = t.kind === 'lava' || t.kind === 'acid' || t.kind === 'snare' || t.kind === 'temporal_snare' || t.kind === 'time_rift'
      if (avoidHazards && haz) continue
      const dGoal = Math.abs(t.x - tx) + Math.abs(t.y - ty)
      const inTele = teleSet.has(t.x + ',' + t.y)
      const score = dGoal * 10 + (haz ? 40 : 0) + (inTele ? 12 : 0) - dMove * 0.1
      if (score < bestScore) {
        bestScore = score
        best = { x: t.x, y: t.y }
      }
    }
    return best
  }

  ctx.stepAwayFrom = (tx, ty) => {
    const maxR = ctx.self.statuses?.snared > 0 ? 0 : ctx.self.moveRange
    if (maxR <= 0) return null
    let best = null
    let bestScore = -Infinity
    for (const t of ctx.tiles || []) {
      if (t.kind === 'wall' || t.kind === 'pillar' || t.kind === 'keg' || t.kind === 'prism') continue
      const dMove = Math.abs(t.x - ctx.self.x) + Math.abs(t.y - ctx.self.y)
      if (dMove === 0 || dMove > maxR) continue
      if (occSet.has(t.x + ',' + t.y)) continue
      const haz = t.kind === 'lava' || t.kind === 'acid' || t.kind === 'snare' || t.kind === 'temporal_snare' || t.kind === 'time_rift'
      const inTele = teleSet.has(t.x + ',' + t.y)
      const dThreat = Math.abs(t.x - tx) + Math.abs(t.y - ty)
      const score = dThreat * 10 - (haz ? 50 : 0) - (inTele ? 40 : 0)
      if (score > bestScore) {
        bestScore = score
        best = { x: t.x, y: t.y }
      }
    }
    return best
  }

  ctx.knockbackPreview = (from, target, steps = 2) => {
    const dx = Math.sign(target.x - from.x)
    const dy = Math.sign(target.y - from.y)
    let cx = target.x
    let cy = target.y
    if (dx === 0 && dy === 0) return { x: cx, y: cy, hit: 'none', skid: false }
    let skidding = tileMap.get(cx + ',' + cy)?.kind === 'ice'
    for (let s = 0; s < (skidding ? 12 : steps); s++) {
      const nx = cx + dx
      const ny = cy + dy
      const t = tileMap.get(nx + ',' + ny)
      if (!t || t.kind === 'wall') return { x: cx, y: cy, hit: 'wall', skid: skidding }
      if (t.kind === 'pillar') return { x: cx, y: cy, hit: 'pillar', skid: skidding }
      if (t.kind === 'keg') return { x: cx, y: cy, hit: 'keg', skid: skidding }
      if (t.kind === 'prism') return { x: cx, y: cy, hit: 'prism', skid: skidding }
      if (occSet.has(nx + ',' + ny) && !(nx === target.x && ny === target.y)) return { x: cx, y: cy, hit: 'unit', skid: skidding }
      cx = nx
      cy = ny
      if (t.kind === 'ice') skidding = true
      if (t.kind === 'lava') return { x: cx, y: cy, hit: 'lava', skid: skidding }
      if (t.kind === 'acid') return { x: cx, y: cy, hit: 'acid', skid: skidding }
      if (t.kind === 'time_rift') return { x: cx, y: cy, hit: 'time_rift', skid: skidding }
    }
    return { x: cx, y: cy, hit: 'none', skid: skidding }
  }

  ctx.kegPreview = (pos) => {
    if (!pos) return null
    const kx = Math.round(pos.x)
    const ky = Math.round(pos.y)
    const kt = tileMap.get(kx + ',' + ky)
    if (!kt || kt.kind !== 'keg') return null
    const blastTiles = []
    const chainKegs = []
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = kx + dx
        const ty = ky + dy
        const nt = tileMap.get(tx + ',' + ty)
        if (!nt || nt.kind === 'wall') continue
        blastTiles.push({ x: tx, y: ty })
        if ((dx !== 0 || dy !== 0) && nt.kind === 'keg') chainKegs.push({ x: tx, y: ty })
      }
    }
    const enemiesInBlast = (ctx.enemies || [])
      .filter((e) => e.alive && Math.abs(e.x - kx) <= 1 && Math.abs(e.y - ky) <= 1)
      .map((e) => {
        const kb = ctx.knockbackPreview({ x: kx, y: ky }, e, 1)
        return { id: e.id, name: e.name, x: e.x, y: e.y, pushTo: { x: kb.x, y: kb.y }, pushHit: kb.hit }
      })
    const heroesInBlast = [ctx.self, ...(ctx.allies || [])]
      .filter((h) => h && h.alive && Math.abs(h.x - kx) <= 1 && Math.abs(h.y - ky) <= 1)
      .map((h) => ({ id: h.id, name: h.name, x: h.x, y: h.y }))
    return { x: kx, y: ky, blastTiles, enemiesInBlast, heroesInBlast, chainKegs }
  }

  const tracePrismLocal = (fromPos, prismPos, depth = 0, visited = new Set()) => {
    if (!fromPos || !prismPos || depth > 2) return null
    const px = Math.round(prismPos.x)
    const py = Math.round(prismPos.y)
    const pt = tileMap.get(px + ',' + py)
    if (!pt || pt.kind !== 'prism') return null
    const pk = px + ',' + py
    if (visited.has(pk)) return null
    visited.add(pk)
    const dxIn = px - fromPos.x
    const dyIn = py - fromPos.y
    const horiz = Math.abs(dxIn) >= Math.abs(dyIn)
    const perpDirs = horiz ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]]
    const entryTiles = []
    const steps = Math.max(Math.abs(dxIn), Math.abs(dyIn))
    for (let i = 1; i <= steps; i++) {
      const rx = Math.round(fromPos.x + (dxIn * i) / Math.max(1, steps))
      const ry = Math.round(fromPos.y + (dyIn * i) / Math.max(1, steps))
      if (!entryTiles.some((t) => t.x === rx && t.y === ry)) entryTiles.push({ x: rx, y: ry })
    }
    const rays = []
    const seenE = new Set()
    const enemiesHit = []
    const seenK = new Set()
    const kegsHit = []
    for (const d of perpDirs) {
      const rTiles = []
      const rEnemies = []
      const rKegs = []
      let cx = px
      let cy = py
      for (let s = 0; s < 6; s++) {
        cx += d[0]
        cy += d[1]
        const tt = tileMap.get(cx + ',' + cy)
        if (!tt || tt.kind === 'wall' || tt.kind === 'pillar') break
        rTiles.push({ x: cx, y: cy })
        if (tt.kind === 'keg') {
          rKegs.push({ x: cx, y: cy })
          const kk = cx + ',' + cy
          if (!seenK.has(kk)) { seenK.add(kk); kegsHit.push({ x: cx, y: cy }) }
          break
        }
        if (tt.kind === 'prism') {
          const sub = tracePrismLocal({ x: cx - d[0], y: cy - d[1] }, { x: cx, y: cy }, depth + 1, visited)
          if (sub) {
            for (const sr of sub.rays) rays.push(sr)
            for (const se of sub.enemiesHit) if (!seenE.has(se.id)) { seenE.add(se.id); enemiesHit.push(se) }
            for (const sk of sub.kegsHit) { const kk = sk.x + ',' + sk.y; if (!seenK.has(kk)) { seenK.add(kk); kegsHit.push(sk) } }
          }
          break
        }
        const en = (ctx.enemies || []).find((e) => e.alive && e.x === cx && e.y === cy)
        if (en) {
          rEnemies.push({ id: en.id, name: en.name, x: en.x, y: en.y })
          if (!seenE.has(en.id)) { seenE.add(en.id); enemiesHit.push({ id: en.id, name: en.name, x: en.x, y: en.y }) }
        }
      }
      rays.push({ dx: d[0], dy: d[1], tiles: rTiles, hitEnemies: rEnemies, hitKegs: rKegs })
    }
    return { prism: { x: px, y: py }, entryTiles, rays, enemiesHit, kegsHit }
  }

  ctx.prismPreview = (from, prismPos) => tracePrismLocal(from, prismPos)

  ctx.nearestEnemy = () => {
    let best = null
    let bestD = Infinity
    for (const e of ctx.enemies || []) {
      const d = Math.abs(e.x - ctx.self.x) + Math.abs(e.y - ctx.self.y)
      if (d < bestD) {
        bestD = d
        best = e
      }
    }
    return best
  }

  ctx.lowestEnemy = () => {
    let best = null
    let bestHp = Infinity
    for (const e of ctx.enemies || []) {
      if (e.hp < bestHp) {
        bestHp = e.hp
        best = e
      }
    }
    return best
  }

  ctx.lowestAlly = (includeSelf = false) => {
    const list = includeSelf ? [ctx.self, ...(ctx.allies || [])] : [...(ctx.allies || [])]
    let best = null
    let bestRatio = Infinity
    for (const a of list) {
      if (!a || !a.alive) continue
      const r = a.hp / Math.max(1, a.maxHp)
      if (r < bestRatio) {
        bestRatio = r
        best = a
      }
    }
    return best
  }

  // ---- Combinatorial Physics-Search Primitives (Zero Outer Closures!) ----
  const SKILL_RANGE = {
    taunt_guard: 0,
    shield_bash: 1,
    radiant_aegis: 0,
    solar_flare: 3,
    frost_nova: 4,
    arcane_bolt: 5,
    blink_step: 4,
    chain_lightning: 5,
    piercing_arrow: 6,
    snare_trap: 4,
    volley: 5,
    frost_arrow: 6,
    healing_elixir: 4,
    acid_flask: 4,
    smoke_bomb: 3,
    alchemist_fire: 4,
  }
  const SKILL_KIND = {
    taunt_guard: 'self',
    shield_bash: 'enemy',
    radiant_aegis: 'self',
    solar_flare: 'pos_or_enemy',
    frost_nova: 'pos_or_enemy',
    arcane_bolt: 'enemy',
    blink_step: 'pos',
    chain_lightning: 'enemy',
    piercing_arrow: 'enemy',
    snare_trap: 'pos',
    volley: 'pos_or_enemy',
    frost_arrow: 'enemy',
    healing_elixir: 'ally',
    acid_flask: 'pos_or_enemy',
    smoke_bomb: 'pos_or_self',
    alchemist_fire: 'pos_or_enemy',
  }
  const CLUSTER_META = {
    water: { reactionName: 'Chain Electroshock', triggerSkills: ['arcane_bolt', 'chain_lightning', 'frost_nova'] },
    oil: { reactionName: 'Raging Inferno', triggerSkills: ['alchemist_fire', 'solar_flare', 'shield_bash'] },
    ice: { reactionName: 'Frictionless Skid', triggerSkills: ['shield_bash'] },
    acid: { reactionName: 'Brittle Crystal', triggerSkills: ['frost_nova', 'frost_arrow', 'volley', 'piercing_arrow'] },
  }

  const allHeroesLive = [ctx.self, ...(ctx.allies || [])].filter((h) => h && h.alive)
  const allEnemiesLive = (ctx.enemies || []).filter((e) => e && e.alive)

  const unitAtLive = (x, y, excludeId) => {
    for (const h of allHeroesLive) if (h.id !== excludeId && h.x === x && h.y === y) return h
    for (const e of allEnemiesLive) if (e.id !== excludeId && e.x === x && e.y === y) return e
    return null
  }

  const traceKb = (fromPos, targetObj, steps = 2, customEnemies = null, customSelf = null) => {
    const dx = Math.sign(targetObj.x - fromPos.x)
    const dy = Math.sign(targetObj.y - fromPos.y)
    let cx = targetObj.x
    let cy = targetObj.y
    const path = [{ x: cx, y: cy }]
    if (dx === 0 && dy === 0) return { x: cx, y: cy, hit: 'none', skid: false, path, collidedUnit: null }
    let skidding = tileMap.get(cx + ',' + cy)?.kind === 'ice'
    let touchedOil = tileMap.get(cx + ',' + cy)?.kind === 'oil' ? { x: cx, y: cy } : null
    const heroList = customSelf ? [customSelf, ...(ctx.allies || [])] : allHeroesLive
    const enemyList = customEnemies || allEnemiesLive
    const occAt = (ux, uy) => {
      for (const h of heroList) if (h.alive && h.id !== targetObj.id && h.x === ux && h.y === uy) return h
      for (const e of enemyList) if (e.alive && e.id !== targetObj.id && e.x === ux && e.y === uy) return e
      return null
    }
    for (let s = 0; s < (skidding ? 12 : steps); s++) {
      const nx = cx + dx
      const ny = cy + dy
      const t = tileMap.get(nx + ',' + ny)
      if (!t || t.kind === 'wall') return { x: cx, y: cy, hit: 'wall', skid: skidding, path, collidedUnit: null, touchedOil }
      if (t.kind === 'pillar') return { x: cx, y: cy, hit: 'pillar', skid: skidding, path, collidedUnit: null, touchedOil }
      if (t.kind === 'keg') return { x: cx, y: cy, hit: 'keg', skid: skidding, path, collidedUnit: null, touchedOil, hitPos: { x: nx, y: ny } }
      if (t.kind === 'prism') return { x: cx, y: cy, hit: 'prism', skid: skidding, path, collidedUnit: null, touchedOil }
      const occ = occAt(nx, ny)
      if (occ) return { x: cx, y: cy, hit: 'unit', skid: skidding, path, collidedUnit: occ, touchedOil }
      cx = nx
      cy = ny
      path.push({ x: cx, y: cy })
      if (t.kind === 'ice') skidding = true
      if (t.kind === 'oil') {
        touchedOil = { x: cx, y: cy }
        if (targetObj.statuses?.burn > 0) return { x: cx, y: cy, hit: 'oil', skid: skidding, path, collidedUnit: null, touchedOil }
      }
      if (t.kind === 'lava' || t.kind === 'acid' || t.kind === 'snare' || t.kind === 'temporal_snare' || t.kind === 'time_rift') {
        return { x: cx, y: cy, hit: t.kind, skid: skidding, path, collidedUnit: null, touchedOil }
      }
    }
    return { x: cx, y: cy, hit: 'none', skid: skidding, path, collidedUnit: null, touchedOil }
  }

  let cachedClusters = null
  const computeClusters = () => {
    if (cachedClusters) return cachedClusters
    const visited = new Set()
    const clusters = []
    for (const tile of ctx.tiles || []) {
      if (!CLUSTER_META[tile.kind]) continue
      const k = tile.x + ',' + tile.y
      if (visited.has(k)) continue
      const group = ctx.connectedTiles(tile.x, tile.y, tile.kind)
      const gSet = new Set()
      let sx = 0
      let sy = 0
      for (const p of group) {
        const pk = p.x + ',' + p.y
        visited.add(pk)
        gSet.add(pk)
        sx += p.x
        sy += p.y
      }
      const center = { x: Math.round(sx / group.length), y: Math.round(sy / group.length) }
      const enemiesInside = allEnemiesLive
        .filter((e) => gSet.has(e.x + ',' + e.y))
        .map((e) => ({ id: e.id, name: e.name, x: e.x, y: e.y, hp: e.hp }))
      const heroesInside = allHeroesLive
        .filter((h) => gSet.has(h.x + ',' + h.y))
        .map((h) => ({ id: h.id, name: h.name, x: h.x, y: h.y }))
      const enemiesOnePushAway = []
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      for (const e of allEnemiesLive) {
        if (gSet.has(e.x + ',' + e.y)) continue
        let bestPush = null
        for (const d of dirs) {
          const px = e.x - d[0]
          const py = e.y - d[1]
          const ft = tileMap.get(px + ',' + py)
          if (!ft || ft.kind === 'wall' || ft.kind === 'pillar') continue
          for (let step = 1; step <= 2; step++) {
            const tx = e.x + d[0] * step
            const ty = e.y + d[1] * step
            const tt = tileMap.get(tx + ',' + ty)
            if (!tt || tt.kind === 'wall' || tt.kind === 'pillar') break
            if (step === 1 && unitAtLive(tx, ty, e.id)) break
            if (gSet.has(tx + ',' + ty)) {
              if (!bestPush || step < bestPush.stepsNeeded) {
                bestPush = {
                  enemyId: e.id,
                  enemyName: e.name,
                  x: e.x,
                  y: e.y,
                  pushFrom: { x: px, y: py },
                  entryTile: { x: tx, y: ty },
                  stepsNeeded: step,
                }
              }
              break
            }
            if (unitAtLive(tx, ty, e.id)) break
          }
        }
        if (bestPush) enemiesOnePushAway.push(bestPush)
      }
      const meta = CLUSTER_META[tile.kind]
      clusters.push({
        id: tile.kind + '_' + group[0].x + '_' + group[0].y,
        kind: tile.kind,
        tiles: group,
        size: group.length,
        center,
        enemiesInside,
        heroesInside,
        enemiesOnePushAway,
        triggerSkills: meta.triggerSkills.slice(),
        reactionName: meta.reactionName,
      })
    }
    cachedClusters = clusters
    return clusters
  }

  ctx.reactions = {
    clusters: () => computeClusters(),
  }

  const computeShiftOps = () => {
    const ops = []
    const canBash = ctx.canUse('shield_bash')
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    for (const e of allEnemiesLive) {
      if (!e.intent || !e.intent.tiles || !e.intent.tiles.length) continue
      const origSet = new Set(e.intent.tiles.map((p) => p.x + ',' + p.y))
      for (const d of dirs) {
        const px = e.x - d[0]
        const py = e.y - d[1]
        const st = tileMap.get(px + ',' + py)
        if (!st || st.kind === 'wall' || st.kind === 'pillar') continue
        const occ = unitAtLive(px, py, ctx.self.id)
        if (occ) continue
        const kb = traceKb({ x: px, y: py }, e, 2)
        const totalDx = kb.x - e.x
        const totalDy = kb.y - e.y
        if (totalDx === 0 && totalDy === 0) continue
        const shiftedTiles = []
        const shiftedSet = new Set()
        for (const p of e.intent.tiles) {
          const sx = p.x + totalDx
          const sy = p.y + totalDy
          const tt = tileMap.get(sx + ',' + sy)
          if (tt && tt.kind !== 'wall') {
            shiftedTiles.push({ x: sx, y: sy })
            shiftedSet.add(sx + ',' + sy)
          }
        }
        const friendlyFireTargets = allEnemiesLive
          .filter((o) => o.id !== e.id && shiftedSet.has(o.x + ',' + o.y))
          .map((o) => ({ id: o.id, name: o.name, x: o.x, y: o.y }))
        const alliesCleared = allHeroesLive
          .filter((h) => origSet.has(h.x + ',' + h.y) && !shiftedSet.has(h.x + ',' + h.y))
          .map((h) => ({ id: h.id, name: h.name, x: h.x, y: h.y }))
        const alliesEndangered = allHeroesLive
          .filter((h) => !origSet.has(h.x + ',' + h.y) && shiftedSet.has(h.x + ',' + h.y))
          .map((h) => ({ id: h.id, name: h.name, x: h.x, y: h.y }))
        if (!friendlyFireTargets.length && !alliesCleared.length && kb.hit === 'none') continue
        const canExecuteNow = Boolean(canBash && ctx.self.x === px && ctx.self.y === py)
        const hazScore = kb.hit === 'lava' ? 28 : kb.hit === 'acid' || kb.hit === 'pillar' || kb.hit === 'unit' ? 20 : kb.hit !== 'none' ? 14 : 0
        const score =
          friendlyFireTargets.length * 45 +
          alliesCleared.length * 32 -
          alliesEndangered.length * 28 +
          hazScore +
          (kb.skid ? 18 : 0) +
          (canExecuteNow ? 10 : 0)
        ops.push({
          enemyId: e.id,
          enemyName: e.name,
          skill: e.intent.skill,
          damage: e.intent.damage,
          pushFrom: { x: px, y: py },
          dx: d[0],
          dy: d[1],
          landPos: { x: kb.x, y: kb.y },
          skid: kb.skid,
          skidPath: kb.path,
          hazardHit: kb.hit,
          shiftedTiles,
          friendlyFireTargets,
          alliesCleared,
          alliesEndangered,
          canExecuteNow,
          score,
        })
      }
    }
    ops.sort((a, b) => b.score - a.score)
    return ops
  }

  if (Array.isArray(ctx.telegraphs)) {
    ctx.telegraphs.shiftOpportunities = () => computeShiftOps()
  }

  const estimateDanger = (unit, simEnemies, posOverride = null, extraShield = 0, extraSmoke = false) => {
    const ux = posOverride ? posOverride.x : unit.x
    const uy = posOverride ? posOverride.y : unit.y
    let inc = 0
    const smokeMult = unit.statuses?.smoke > 0 || extraSmoke ? 0.55 : 1
    for (const e of simEnemies) {
      if (!e.alive || !e.intent || !e.intent.tiles) continue
      for (const p of e.intent.tiles) {
        if (p.x === ux && p.y === uy) {
          const arm = Math.max(0, (unit.armor || 0) - (unit.statuses?.acid > 0 ? 4 : 0))
          inc += Math.max(1, Math.round(e.intent.damage * smokeMult) - arm)
          break
        }
      }
    }
    const tk = tileMap.get(ux + ',' + uy)?.kind
    const resist = (unit.relics || []).includes('obsidian_greaves') ? 0.5 : 1
    if (tk === 'lava') inc += Math.round(12 * resist)
    else if (tk === 'acid') inc += Math.round(9 * resist)
    else if (tk === 'time_rift') inc += 10
    return Math.max(0, inc - ((unit.statuses?.shield || 0) + extraShield))
  }

  const previewAction = (act) => {
    const self = ctx.self
    const empty = (reason) => ({
      legal: false,
      reason,
      totalDamage: 0,
      kills: 0,
      healingDone: 0,
      shieldGained: 0,
      reactionsTriggered: [],
      kegsDetonated: 0,
      prismDeflections: 0,
      coordinatedFinishers: 0,
      friendlyFireHits: 0,
      hazardsHit: [],
      telegraphsShifted: 0,
      telegraphsCancelled: 0,
      selfDangerAfter: estimateDanger(self, allEnemiesLive),
      allyDangerDelta: 0,
      endPos: { x: self.x, y: self.y },
      skidPath: [],
      chainTiles: [],
      prismRays: [],
    })
    if (!act || typeof act !== 'object') return empty('Missing action')

    const relics = self.relics || []
    const emberBonus = relics.includes('ember_focus') ? 6 : 0
    const baseSkillBonus = (relics.includes('frostcore_prism') ? 4 : 0) + (relics.includes('chrono_signet') ? 3 : 0)
    const atkBonus = relics.includes('viper_quiver') ? 4 : 0
    const bucklerBonus = relics.includes('sunsteel_buckler') ? 5 : 0
    const vialBonus = relics.includes('philosophers_vial') ? 10 : 0

    // Clone lightweight enemy & ally state
    const simEnemies = allEnemiesLive.map((e) => ({
      ...e,
      statuses: { ...(e.statuses || {}) },
      intent: e.intent ? { ...e.intent, tiles: (e.intent.tiles || []).map((p) => ({ x: p.x, y: p.y })) } : null,
    }))
    const simAllies = (ctx.allies || []).filter((a) => a.alive).map((a) => ({
      ...a,
      statuses: { ...(a.statuses || {}) },
    }))
    const simSelf = { ...self, statuses: { ...(self.statuses || {}) } }
    const alliesDangerBefore = simAllies.reduce((sum, a) => sum + estimateDanger(a, simEnemies), 0)

    let totalDamage = 0
    let kills = 0
    let healingDone = 0
    let shieldGained = 0
    const reactions = new Set()
    const hazardsHit = []
    let kegsDetonated = 0
    let prismDeflections = 0
    let coordinatedFinishers = 0
    let telegraphsShifted = 0
    let telegraphsCancelled = 0
    let friendlyFireHits = 0
    let skidPath = []
    const chainTiles = []
    const seenChain = new Set()
    const prismRays = []
    const seenPrism = new Set()
    const detonatedKegSet = new Set()
    const consumedSetupIds = new Set()
    const pushChain = (pts) => {
      for (const p of pts) {
        const k = p.x + ',' + p.y
        if (!seenChain.has(k)) {
          seenChain.add(k)
          chainTiles.push({ x: p.x, y: p.y })
        }
      }
    }
    const pushPrism = (pts) => {
      for (const p of pts) {
        const k = p.x + ',' + p.y
        if (!seenPrism.has(k)) {
          seenPrism.add(k)
          prismRays.push({ x: p.x, y: p.y })
        }
      }
    }
    const checkFinisherSim = (target, hitPos) => {
      const m = incomingSetups.find((s) => {
        if (!s || s.heroId === simSelf.id || s.consumedBy || consumedSetupIds.has(s.id)) return false
        if (s.targetId && target && s.targetId === target.id) return true
        if (s.tile && target && Math.abs(target.x - s.tile.x) <= 1 && Math.abs(target.y - s.tile.y) <= 1) return true
        if (s.tile && hitPos && Math.abs(hitPos.x - s.tile.x) <= 1 && Math.abs(hitPos.y - s.tile.y) <= 1) return true
        return false
      })
      if (!m) return 1
      consumedSetupIds.add(m.id)
      coordinatedFinishers++
      reactions.add('COORDINATED_FINISHER')
      return 1.3
    }
    const resolvePropLocal = (a, kind) => {
      if (typeof a.targetId === 'string') {
        const m = a.targetId.match(new RegExp('^' + kind + '_(\\d+)_(\\d+)$'))
        if (m) {
          const rx = Number(m[1])
          const ry = Number(m[2])
          if (tileMap.get(rx + ',' + ry)?.kind === kind) return { x: rx, y: ry }
        }
      }
      if (typeof a.x === 'number' && typeof a.y === 'number') {
        const rx = Math.round(a.x)
        const ry = Math.round(a.y)
        if (tileMap.get(rx + ',' + ry)?.kind === kind) return { x: rx, y: ry }
      }
      return null
    }

    const dealSimDmg = (target, raw, opts = {}) => {
      if (!target || !target.alive) return 0
      let d = Math.max(1, Math.round(raw))
      const el = opts.element || 'physical'
      if (target.statuses.shocked > 0 && (el === 'lightning' || el === 'arcane' || el === 'physical')) d = Math.round(d * 1.2)
      if (!opts.skipBrittle && target.statuses.brittle > 0) {
        d = Math.round(d * 1.5)
        delete target.statuses.brittle
      }
      const tm = target.trait?.mechanic || null
      if (tm === 'frost_ward' && (el === 'frost' || el === 'arcane')) d = Math.max(1, Math.round(d * 0.7))
      if (tm === 'acid_shield' && el === 'acid') d = Math.max(1, Math.round(d * 0.7))
      const shred = target.statuses.acid > 0 ? (tm === 'acid_shield' ? 2 : 4) : 0
      const effArm = opts.ignoreArmor ? 0 : Math.max(0, (target.armor || 0) - shred)
      d = Math.max(1, d - effArm)
      if (target.statuses.shield > 0) {
        const blk = Math.min(target.statuses.shield, d)
        target.statuses.shield -= blk
        d -= blk
      }
      const actual = Math.min(target.hp, d)
      target.hp -= actual
      totalDamage += actual
      if (target.hp <= 0) {
        target.alive = false
        if (target.intent && target.intent.tiles?.length) telegraphsCancelled++
        target.intent = null
        kills++
      }
      return actual
    }

    const triggerWaterShock = (sx, sy) => {
      if (tileMap.get(sx + ',' + sy)?.kind !== 'water') return false
      const wet = ctx.connectedTiles(sx, sy, 'water')
      if (!wet.length) return false
      pushChain(wet)
      const wSet = new Set(wet.map((p) => p.x + ',' + p.y))
      for (const e of simEnemies) {
        if (!e.alive || !wSet.has(e.x + ',' + e.y)) continue
        e.statuses.shocked = Math.max(e.statuses.shocked || 0, 2)
        dealSimDmg(e, 14 + emberBonus, { ignoreArmor: true, element: 'lightning' })
      }
      reactions.add('CHAIN_SHOCK')
      return true
    }

    const triggerOilInferno = (sx, sy) => {
      if (tileMap.get(sx + ',' + sy)?.kind !== 'oil') return false
      const oil = ctx.connectedTiles(sx, sy, 'oil')
      if (!oil.length) return false
      pushChain(oil)
      const oSet = new Set(oil.map((p) => p.x + ',' + p.y))
      for (const e of simEnemies) {
        if (!e.alive || !oSet.has(e.x + ',' + e.y)) continue
        e.statuses.burn = Math.max(e.statuses.burn || 0, 3)
        dealSimDmg(e, 18 + emberBonus, { ignoreArmor: true, element: 'lava' })
      }
      reactions.add('RAGING_INFERNO')
      return true
    }

    const triggerKegSim = (kx, ky, depth = 1) => {
      const kk = kx + ',' + ky
      if (depth > 6 || detonatedKegSet.has(kk) || tileMap.get(kk)?.kind !== 'keg') return false
      detonatedKegSet.add(kk)
      kegsDetonated++
      reactions.add('KEG_DOMINO')
      if (!hazardsHit.includes('keg')) hazardsHit.push('keg')
      const blast = []
      const subKegs = []
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const tx = kx + dx
          const ty = ky + dy
          const nt = tileMap.get(tx + ',' + ty)
          if (!nt || nt.kind === 'wall') continue
          blast.push({ x: tx, y: ty })
          if ((dx !== 0 || dy !== 0) && nt.kind === 'keg') subKegs.push({ x: tx, y: ty })
          if ((dx !== 0 || dy !== 0) && nt.kind === 'oil') triggerOilInferno(tx, ty)
        }
      }
      pushChain(blast)
      const finMult = checkFinisherSim(null, { x: kx, y: ky })
      const inBlast = simEnemies.filter((e) => e.alive && Math.abs(e.x - kx) <= 1 && Math.abs(e.y - ky) <= 1)
      for (const e of inBlast) {
        dealSimDmg(e, Math.round((22 + emberBonus) * finMult), { ignoreArmor: true, element: 'lava' })
      }
      for (const e of inBlast) {
        if (!e.alive) continue
        const kb = traceKb({ x: kx, y: ky }, e, 1, simEnemies, simSelf)
        e.x = kb.x
        e.y = kb.y
        if (kb.hit !== 'none') hazardsHit.push(kb.hit)
        if (kb.hit === 'lava') dealSimDmg(e, 16 + bucklerBonus, { ignoreArmor: true, element: 'lava' })
        else if (kb.hit === 'acid') dealSimDmg(e, 12 + bucklerBonus, { ignoreArmor: true, element: 'acid' })
        else if (kb.hit === 'wall') dealSimDmg(e, 8 + bucklerBonus, { ignoreArmor: true, element: 'impact' })
        else if (kb.hit === 'pillar') dealSimDmg(e, 10 + bucklerBonus, { ignoreArmor: true, element: 'impact' })
        else if (kb.hit === 'keg' && kb.hitPos) {
          dealSimDmg(e, 8 + bucklerBonus, { ignoreArmor: true, element: 'lava' })
          triggerKegSim(kb.hitPos.x, kb.hitPos.y, depth + 1)
        } else if (kb.hit === 'unit') {
          dealSimDmg(e, 8 + bucklerBonus, { ignoreArmor: true, element: 'impact' })
          if (kb.collidedUnit && simEnemies.includes(kb.collidedUnit)) dealSimDmg(kb.collidedUnit, 8 + bucklerBonus, { ignoreArmor: true, element: 'impact' })
        }
      }
      for (const sk of subKegs) triggerKegSim(sk.x, sk.y, depth + 1)
      return true
    }

    const triggerPrismSim = (skillName, prismPos, skillBonus) => {
      const tr = tracePrismLocal(simSelf, prismPos)
      if (!tr) return false
      if (tr.enemiesHit.length > 0 || tr.kegsHit.length > 0) {
        prismDeflections++
        reactions.add('PRISM_DEFLECT')
      }
      for (const r of tr.rays) pushPrism(r.tiles)
      for (const eInfo of tr.enemiesHit) {
        const e = simEnemies.find((u) => u.alive && u.id === eInfo.id)
        if (!e) continue
        let d = skillName === 'arcane_bolt' ? Math.round((18 + skillBonus) * 1.2) : Math.round((19 + atkBonus + skillBonus) * 1.2)
        d = Math.round(d * checkFinisherSim(e, { x: e.x, y: e.y }))
        let ign = false
        if (skillName === 'arcane_bolt' && e.statuses.frozen > 0) {
          d = Math.round(d * 1.65) + emberBonus
          ign = true
          reactions.add('SHATTER')
        } else if (skillName === 'piercing_arrow' && e.statuses.acid > 0) {
          d = Math.round(d * 1.5) + emberBonus
          ign = true
          reactions.add('CORROSIVE_BARRAGE')
        } else if (skillName === 'piercing_arrow' && e.statuses.frozen > 0) {
          d = Math.round(d * 1.5) + emberBonus
          reactions.add('SHATTER')
        }
        dealSimDmg(e, d, { ignoreArmor: ign, element: skillName === 'arcane_bolt' ? 'arcane' : 'pierce' })
        if (skillName === 'arcane_bolt') triggerWaterShock(e.x, e.y)
      }
      for (const kp of tr.kegsHit) triggerKegSim(kp.x, kp.y, 1)
      return true
    }

    const resolvePos = (a) => {
      if (a.targetId) {
        const e = simEnemies.find((u) => u.id === a.targetId)
        if (e) return { x: e.x, y: e.y }
        const h = simAllies.find((u) => u.id === a.targetId) || (a.targetId === simSelf.id ? simSelf : null)
        if (h) return { x: h.x, y: h.y }
      }
      if (typeof a.x === 'number' && typeof a.y === 'number') return { x: Math.round(a.x), y: Math.round(a.y) }
      return null
    }

    if (act.kind === 'guard') {
      simSelf.statuses.shield = (simSelf.statuses.shield || 0) + 10
      shieldGained += 10
    } else if (act.kind === 'open_chest') {
      const ch = (ctx.chests || []).find((c) => !c.opened && ctx.dist(simSelf, c) <= 1)
      if (!ch) return empty('No adjacent unopened chest')
    } else if (act.kind === 'use_shrine') {
      const sh = (ctx.shrines || []).find((s) => s.charges > 0 && ctx.dist(simSelf, s) <= 1)
      if (!sh) return empty('No adjacent active shrine')
      healingDone += Math.min(simSelf.maxHp - simSelf.hp, Math.round(simSelf.maxHp * 0.45))
    } else if (act.kind === 'move') {
      const mx = Math.round(Number(act.x))
      const my = Math.round(Number(act.y))
      const maxM = simSelf.statuses.snared > 0 ? 0 : simSelf.moveRange
      if (!ctx.isPassable(mx, my) || Math.abs(mx - simSelf.x) + Math.abs(my - simSelf.y) > maxM) {
        return empty('Illegal move destination')
      }
      simSelf.x = mx
      simSelf.y = my
      const tk = tileMap.get(mx + ',' + my)?.kind
      if (tk === 'lava' || tk === 'acid' || tk === 'snare' || tk === 'time_rift') hazardsHit.push(tk)
    } else if (act.kind === 'attack') {
      const kegPos = resolvePropLocal(act, 'keg')
      if (kegPos && ctx.dist(simSelf, kegPos) <= simSelf.attackRange) {
        triggerKegSim(kegPos.x, kegPos.y, 1)
      } else {
        const target = simEnemies.find((e) => e.id === act.targetId)
        if (!target || ctx.dist(simSelf, target) > simSelf.attackRange) return empty('Attack target out of range')
        let dmg = Math.round((simSelf.attackPower + atkBonus) * checkFinisherSim(target, { x: target.x, y: target.y }))
        let ignoreArmor = false
        if (target.statuses.frozen > 0 && (simSelf.role === 'paladin' || simSelf.role === 'ranger')) {
          dmg = Math.round(dmg * 1.45) + emberBonus
          delete target.statuses.frozen
          reactions.add('SHATTER')
        } else if (target.statuses.acid > 0 && simSelf.role === 'ranger') {
          dmg = Math.round(dmg * 1.25) + emberBonus
          ignoreArmor = true
        }
        dealSimDmg(target, dmg, { ignoreArmor, element: 'physical' })
      }
    } else if (act.kind === 'skill') {
      const name = act.name
      if (!ctx.canUse(name)) return empty('Skill unavailable (cooldown/mana/locked)')
      const range = SKILL_RANGE[name] ?? 0
      const skKind = SKILL_KIND[name]
      const skillBonus = baseSkillBonus + ((simSelf.upgradedSkills || []).includes(name) ? 8 : 0)

      if (name === 'taunt_guard') {
        const gain = 22 + skillBonus
        simSelf.statuses.shield = (simSelf.statuses.shield || 0) + gain
        shieldGained += gain
        for (const e of simEnemies) {
          if (!e.alive || ctx.dist(simSelf, e) > 5) continue
          if (e.intent && e.intent.skill !== 'aoe_blast' && ctx.dist(simSelf, e) <= e.attackRange + 1) {
            e.intent.tiles = [{ x: simSelf.x, y: simSelf.y }]
            telegraphsShifted++
          }
        }
      } else if (name === 'radiant_aegis') {
        const gain = 20 + skillBonus
        for (const a of [simSelf, ...simAllies]) {
          if (ctx.dist(simSelf, a) <= 3) {
            a.statuses.shield = (a.statuses.shield || 0) + gain
            shieldGained += gain
          }
        }
      } else if (name === 'shield_bash') {
        const kegPos = resolvePropLocal(act, 'keg')
        if (kegPos && ctx.dist(simSelf, kegPos) <= range) {
          triggerKegSim(kegPos.x, kegPos.y, 1)
        } else {
          const target =
            simEnemies.find((e) => e.id === act.targetId) ||
            (typeof act.x === 'number' ? simEnemies.find((e) => e.x === Math.round(act.x) && e.y === Math.round(act.y)) : null)
          if (!target || ctx.dist(simSelf, target) > range) return empty('Shield Bash target out of range')
          let dmg = Math.round((15 + skillBonus) * checkFinisherSim(target, { x: target.x, y: target.y }))
          if (target.statuses.frozen > 0) {
            dmg = Math.round(dmg * 1.6) + emberBonus
            delete target.statuses.frozen
            reactions.add('SHATTER')
          }
          dealSimDmg(target, dmg, { element: 'physical' })
          if (target.alive) {
            const startX = target.x
            const startY = target.y
            const kb = traceKb(simSelf, target, 2, simEnemies, simSelf)
            skidPath = kb.path
            target.x = kb.x
            target.y = kb.y
            if (kb.hit !== 'none') hazardsHit.push(kb.hit)
            const mult = kb.skid ? 2 : 1
            if (kb.skid && (kb.hit !== 'none' || kb.x !== startX || kb.y !== startY)) reactions.add('ICE_SKID')
            if (kb.hit === 'wall') dealSimDmg(target, (8 + bucklerBonus) * mult, { ignoreArmor: true, element: kb.skid ? 'frost' : 'impact' })
            else if (kb.hit === 'pillar') dealSimDmg(target, (10 + bucklerBonus) * mult, { ignoreArmor: true, element: kb.skid ? 'frost' : 'impact' })
            else if (kb.hit === 'prism') dealSimDmg(target, (10 + bucklerBonus) * mult, { ignoreArmor: true, element: 'arcane' })
            else if (kb.hit === 'keg' && kb.hitPos) {
              dealSimDmg(target, (8 + bucklerBonus) * mult, { ignoreArmor: true, element: 'lava' })
              triggerKegSim(kb.hitPos.x, kb.hitPos.y, 1)
            } else if (kb.hit === 'unit') {
              dealSimDmg(target, (8 + bucklerBonus) * mult, { ignoreArmor: true, element: kb.skid ? 'frost' : 'impact' })
              if (kb.collidedUnit && simEnemies.includes(kb.collidedUnit)) {
                dealSimDmg(kb.collidedUnit, (8 + bucklerBonus) * mult, { ignoreArmor: true, element: kb.skid ? 'frost' : 'impact' })
              }
            } else if (kb.hit === 'lava') {
              dealSimDmg(target, 16 + bucklerBonus, { ignoreArmor: true, element: 'lava' })
              if (kb.touchedOil) triggerOilInferno(kb.touchedOil.x, kb.touchedOil.y)
            } else if (kb.hit === 'acid') {
              dealSimDmg(target, 12 + bucklerBonus, { ignoreArmor: true, element: 'acid' })
            } else if (kb.hit === 'oil') {
              triggerOilInferno(kb.x, kb.y)
            } else if (kb.hit === 'time_rift' && target.kind !== 'chronomancer') {
              dealSimDmg(target, 14, { ignoreArmor: true, element: 'arcane' })
            } else if (kb.hit === 'snare') {
              dealSimDmg(target, 12, { element: 'physical' })
            }
            const tdx = target.x - startX
            const tdy = target.y - startY
            if (target.alive && target.intent && (tdx !== 0 || tdy !== 0)) {
              target.intent.tiles = target.intent.tiles
                .map((p) => ({ x: p.x + tdx, y: p.y + tdy }))
                .filter((p) => {
                  const tt = tileMap.get(p.x + ',' + p.y)
                  return Boolean(tt && tt.kind !== 'wall')
                })
              telegraphsShifted++
              const sSet = new Set(target.intent.tiles.map((p) => p.x + ',' + p.y))
              for (const other of simEnemies) {
                if (other.alive && other.id !== target.id && sSet.has(other.x + ',' + other.y)) friendlyFireHits++
              }
            }
          }
        }
      } else if (name === 'solar_flare' || name === 'alchemist_fire') {
        const pos = resolvePos(act)
        if (!pos || ctx.dist(simSelf, pos) > range) return empty(name + ' out of range')
        const ignitedClusters = new Set()
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const tx = pos.x + dx
            const ty = pos.y + dy
            if (tileMap.get(tx + ',' + ty)?.kind === 'keg') triggerKegSim(tx, ty, 1)
            else if (tileMap.get(tx + ',' + ty)?.kind === 'oil' && !ignitedClusters.has(tx + ',' + ty)) {
              const oil = ctx.connectedTiles(tx, ty, 'oil')
              for (const p of oil) ignitedClusters.add(p.x + ',' + p.y)
              triggerOilInferno(tx, ty)
            }
          }
        }
        const baseD = name === 'solar_flare' ? 17 + skillBonus : 14 + skillBonus
        for (const e of simEnemies) {
          if (!e.alive || Math.abs(e.x - pos.x) > 1 || Math.abs(e.y - pos.y) > 1) continue
          dealSimDmg(e, baseD, { ignoreArmor: name === 'alchemist_fire', element: 'lava' })
        }
      } else if (name === 'frost_nova') {
        const pos = resolvePos(act)
        if (!pos || ctx.dist(simSelf, pos) > range) return empty('Frost Nova out of range')
        for (const e of simEnemies) {
          if (!e.alive || Math.abs(e.x - pos.x) > 1 || Math.abs(e.y - pos.y) > 1) continue
          let d = 14 + skillBonus
          const onAcid = e.statuses.acid > 0 || tileMap.get(e.x + ',' + e.y)?.kind === 'acid'
          if (onAcid) {
            d = Math.round((d + emberBonus) * 1.5)
            reactions.add('BRITTLE_CRYSTAL')
          }
          if (e.intent && e.intent.tiles?.length) telegraphsCancelled++
          e.intent = null
          dealSimDmg(e, d, { element: 'frost', skipBrittle: onAcid })
        }
      } else if (name === 'arcane_bolt') {
        const prismPos = resolvePropLocal(act, 'prism')
        const kegPos = resolvePropLocal(act, 'keg')
        if (prismPos && ctx.dist(simSelf, prismPos) <= range) {
          triggerPrismSim('arcane_bolt', prismPos, skillBonus)
        } else if (kegPos && ctx.dist(simSelf, kegPos) <= range) {
          triggerKegSim(kegPos.x, kegPos.y, 1)
        } else {
          const target = simEnemies.find((e) => e.id === act.targetId)
          if (!target || ctx.dist(simSelf, target) > range) return empty('Arcane Bolt out of range')
          let d = Math.round((18 + skillBonus) * checkFinisherSim(target, { x: target.x, y: target.y }))
          const wasFrozen = target.statuses.frozen > 0
          if (wasFrozen) {
            d = Math.round(d * 1.65) + emberBonus
            delete target.statuses.frozen
            reactions.add('SHATTER')
          }
          const tx = target.x
          const ty = target.y
          dealSimDmg(target, d, { ignoreArmor: wasFrozen, element: 'arcane' })
          if (wasFrozen) {
            for (const other of simEnemies) {
              if (other.alive && other.id !== target.id && ctx.dist({ x: tx, y: ty }, other) <= 1) {
                dealSimDmg(other, 9 + emberBonus, { ignoreArmor: true, element: 'frost' })
              }
            }
          }
          triggerWaterShock(tx, ty)
        }
      } else if (name === 'chain_lightning') {
        const target = simEnemies.find((e) => e.id === act.targetId)
        if (!target || ctx.dist(simSelf, target) > range) return empty('Chain Lightning out of range')
        const tx = target.x
        const ty = target.y
        target.statuses.shocked = Math.max(target.statuses.shocked || 0, 2)
        dealSimDmg(target, 17 + skillBonus, { ignoreArmor: true, element: 'lightning' })
        const s1 = triggerWaterShock(tx, ty)
        const jump = simEnemies.find((e) => e.alive && e.id !== target.id && ctx.dist({ x: tx, y: ty }, e) <= 3)
        if (jump) {
          jump.statuses.shocked = Math.max(jump.statuses.shocked || 0, 2)
          pushChain([{ x: tx, y: ty }, { x: jump.x, y: jump.y }])
          dealSimDmg(jump, 13 + skillBonus, { ignoreArmor: true, element: 'lightning' })
          if (!s1) triggerWaterShock(jump.x, jump.y)
        }
      } else if (name === 'blink_step') {
        const pos = resolvePos(act)
        if (!pos || !ctx.isPassable(pos.x, pos.y) || ctx.dist(simSelf, pos) > range) return empty('Blink Step illegal')
        simSelf.x = pos.x
        simSelf.y = pos.y
        simSelf.statuses.shield = (simSelf.statuses.shield || 0) + 10
        shieldGained += 10
      } else if (name === 'piercing_arrow') {
        const prismPos = resolvePropLocal(act, 'prism')
        const kegPos = resolvePropLocal(act, 'keg')
        if (prismPos && ctx.dist(simSelf, prismPos) <= range) {
          triggerPrismSim('piercing_arrow', prismPos, skillBonus)
        } else if (kegPos && ctx.dist(simSelf, kegPos) <= range) {
          triggerKegSim(kegPos.x, kegPos.y, 1)
        } else {
          const target = simEnemies.find((e) => e.id === act.targetId)
          if (!target || ctx.dist(simSelf, target) > range) return empty('Piercing Arrow out of range')
          const dx = Math.sign(target.x - simSelf.x)
          const dy = Math.sign(target.y - simSelf.y)
          const behind = simEnemies.find((e) => e.alive && e.id !== target.id && e.x === target.x + dx && e.y === target.y + dy)
          for (const t of behind ? [target, behind] : [target]) {
            let d = Math.round((19 + atkBonus + skillBonus) * checkFinisherSim(t, { x: t.x, y: t.y }))
            let ign = false
            if (t.statuses.acid > 0) {
              d = Math.round(d * 1.5) + emberBonus
              ign = true
              reactions.add('CORROSIVE_BARRAGE')
            } else if (t.statuses.frozen > 0) {
              d = Math.round(d * 1.5) + emberBonus
              reactions.add('SHATTER')
            }
            dealSimDmg(t, d, { ignoreArmor: ign, element: 'pierce' })
          }
        }
      } else if (name === 'snare_trap') {
        const pos = resolvePos(act)
        if (!pos || ctx.dist(simSelf, pos) > range) return empty('Snare Trap out of range')
        const tt = tileMap.get(pos.x + ',' + pos.y)
        if (!tt || tt.kind !== 'floor' || unitAtLive(pos.x, pos.y, null)) return empty('Snare needs open floor')
      } else if (name === 'volley') {
        const pos = resolvePos(act)
        if (!pos || ctx.dist(simSelf, pos) > range) return empty('Volley out of range')
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (tileMap.get((pos.x + dx) + ',' + (pos.y + dy))?.kind === 'keg') triggerKegSim(pos.x + dx, pos.y + dy, 1)
          }
        }
        for (const e of simEnemies) {
          if (!e.alive || Math.abs(e.x - pos.x) > 1 || Math.abs(e.y - pos.y) > 1) continue
          let d = Math.round((16 + atkBonus + skillBonus) * checkFinisherSim(e, { x: e.x, y: e.y }))
          let ign = false
          if (e.statuses.acid > 0) {
            d = Math.round(d * 1.55) + emberBonus
            ign = true
            reactions.add('CORROSIVE_BARRAGE')
          }
          dealSimDmg(e, d, { ignoreArmor: ign, element: 'pierce' })
        }
      } else if (name === 'frost_arrow') {
        const target = simEnemies.find((e) => e.id === act.targetId)
        if (!target || ctx.dist(simSelf, target) > range) return empty('Frost Arrow out of range')
        let d = 18 + atkBonus + skillBonus
        const onAcid = target.statuses.acid > 0 || tileMap.get(target.x + ',' + target.y)?.kind === 'acid'
        if (onAcid) {
          d = Math.round((d + emberBonus) * 1.5)
          reactions.add('BRITTLE_CRYSTAL')
        }
        if (target.intent && target.intent.tiles?.length) telegraphsCancelled++
        target.intent = null
        dealSimDmg(target, d, { element: 'frost', skipBrittle: onAcid })
      } else if (name === 'healing_elixir') {
        const target = simAllies.find((a) => a.id === act.targetId) || (act.targetId === simSelf.id || !act.targetId ? simSelf : null)
        if (!target || ctx.dist(simSelf, target) > range) return empty('Healing Elixir out of range')
        healingDone += Math.min(target.maxHp - target.hp, 34 + vialBonus + skillBonus)
      } else if (name === 'acid_flask') {
        const pos = resolvePos(act)
        if (!pos || ctx.dist(simSelf, pos) > range) return empty('Acid Flask out of range')
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (tileMap.get((pos.x + dx) + ',' + (pos.y + dy))?.kind === 'keg') triggerKegSim(pos.x + dx, pos.y + dy, 1)
          }
        }
        const isVapor = tileMap.get(pos.x + ',' + pos.y)?.kind === 'lava'
        for (const e of simEnemies) {
          if (!e.alive || Math.abs(e.x - pos.x) > 1 || Math.abs(e.y - pos.y) > 1) continue
          let d = Math.round((12 + skillBonus) * checkFinisherSim(e, { x: e.x, y: e.y }))
          let madeBrittle = false
          if (e.statuses.frozen > 0) {
            d = Math.round((d + emberBonus) * 1.5)
            madeBrittle = true
            reactions.add('BRITTLE_CRYSTAL')
          } else if (isVapor) {
            d += 11 + emberBonus
            reactions.add('VAPOR_BLAST')
          }
          dealSimDmg(e, d, { ignoreArmor: true, element: 'acid', skipBrittle: madeBrittle })
        }
      } else if (name === 'smoke_bomb') {
        const pos = resolvePos(act) || { x: simSelf.x, y: simSelf.y }
        if (ctx.dist(simSelf, pos) > range) return empty('Smoke Bomb out of range')
        for (const a of [simSelf, ...simAllies]) {
          if (Math.abs(a.x - pos.x) <= 1 && Math.abs(a.y - pos.y) <= 1) a.statuses.smoke = 2
        }
      } else if (!skKind) {
        return empty('Unknown skill')
      }
    } else {
      return empty('Unknown action kind')
    }

    const selfDangerAfter = estimateDanger(simSelf, simEnemies)
    const alliesDangerAfter = simAllies.reduce((sum, a) => sum + estimateDanger(a, simEnemies), 0)
    return {
      legal: true,
      totalDamage,
      kills,
      healingDone,
      shieldGained,
      reactionsTriggered: [...reactions],
      kegsDetonated,
      prismDeflections,
      coordinatedFinishers,
      friendlyFireHits,
      hazardsHit,
      telegraphsShifted,
      telegraphsCancelled,
      selfDangerAfter,
      allyDangerDelta: alliesDangerAfter - alliesDangerBefore,
      endPos: { x: simSelf.x, y: simSelf.y },
      skidPath,
      chainTiles,
      prismRays,
    }
  }

  const legalActions = () => {
    const out = []
    const seen = new Set()
    const push = (a) => {
      const k = JSON.stringify(a)
      if (seen.has(k)) return
      const p = previewAction(a)
      if (!p.legal) return
      seen.add(k)
      out.push(a)
    }
    for (const e of allEnemiesLive) {
      if (ctx.dist(ctx.self, e) <= ctx.self.attackRange) push(ctx.attack(e.id))
    }
    for (const kg of ctx.kegs || []) {
      if (ctx.dist(ctx.self, kg) <= ctx.self.attackRange) push(ctx.attack(kg))
    }
    const owned = [...(HERO_SKILLS[ctx.self.id] || []), ...(UNLOCK_SKILLS[ctx.self.id] || [])]
    for (const name of owned) {
      if (!ctx.canUse(name)) continue
      const k = SKILL_KIND[name]
      const r = SKILL_RANGE[name] ?? 0
      if (k === 'self') push(ctx.skill(name))
      else if (k === 'ally') {
        for (const a of allHeroesLive) if (ctx.dist(ctx.self, a) <= r && a.hp < a.maxHp) push(ctx.skill(name, a.id))
      } else if (k === 'enemy') {
        for (const e of allEnemiesLive) if (ctx.dist(ctx.self, e) <= r) push(ctx.skill(name, e.id))
        if (name === 'arcane_bolt' || name === 'piercing_arrow') {
          for (const pr of ctx.prisms || []) {
            if (ctx.dist(ctx.self, pr) <= r) {
              const tr = tracePrismLocal(ctx.self, pr)
              if (tr && (tr.enemiesHit.length > 0 || tr.kegsHit.length > 0)) push(ctx.skill(name, pr))
            }
          }
        }
        if (name === 'shield_bash' || name === 'arcane_bolt' || name === 'piercing_arrow') {
          for (const kg of ctx.kegs || []) if (ctx.dist(ctx.self, kg) <= r) push(ctx.skill(name, kg))
        }
      } else if (k === 'pos_or_enemy') {
        for (const e of allEnemiesLive) if (ctx.dist(ctx.self, e) <= r) push(ctx.skill(name, { x: e.x, y: e.y }))
        for (const kg of ctx.kegs || []) if (ctx.dist(ctx.self, kg) <= r) push(ctx.skill(name, kg))
        for (const cl of computeClusters()) {
          if (cl.enemiesInside.length && ctx.dist(ctx.self, cl.center) <= r) push(ctx.skill(name, cl.center))
        }
      } else if (name === 'smoke_bomb') {
        for (const a of allHeroesLive) if (ctx.dist(ctx.self, a) <= r) push(ctx.skill(name, { x: a.x, y: a.y }))
      } else if (name === 'blink_step') {
        const threat = ctx.nearestEnemy()
        const away = threat ? ctx.stepAwayFrom(threat.x, threat.y) : null
        if (away) push(ctx.skill(name, away))
      }
    }
    const nearest = ctx.nearestEnemy()
    if (nearest) {
      const tw = ctx.stepToward(nearest.x, nearest.y, true)
      if (tw) push(ctx.move(tw.x, tw.y))
      const aw = ctx.stepAwayFrom(nearest.x, nearest.y)
      if (aw) push(ctx.move(aw.x, aw.y))
    }
    for (const opp of computeShiftOps().slice(0, 2)) {
      if (ctx.dist(ctx.self, opp.pushFrom) <= ctx.self.moveRange && ctx.isPassable(opp.pushFrom.x, opp.pushFrom.y)) {
        push(ctx.move(opp.pushFrom.x, opp.pushFrom.y))
      }
    }
    if ((ctx.chests || []).some((c) => !c.opened && ctx.dist(ctx.self, c) <= 1)) push(ctx.openChest())
    if ((ctx.shrines || []).some((s) => s.charges > 0 && ctx.dist(ctx.self, s) <= 1)) push(ctx.useShrine())
    push(ctx.guard())
    return out
  }

  ctx.sim = {
    previewAction,
    simulate: previewAction,
    legalActions,
  }
}

/**
 * Guest helper installer for Dungeon Master AI Doctrines (stringified into Native V8 — zero outer closures!).
 */
export function installDmHelpers(ctx) {
  const tileMap = new Map()
  for (const t of ctx.tiles || []) tileMap.set(t.x + ',' + t.y, t)
  const occSet = new Set()
  for (const a of ctx.allies || []) if (a.alive) occSet.add(a.x + ',' + a.y)
  for (const h of ctx.heroes || []) if (h.alive) occSet.add(h.x + ',' + h.y)

  ctx.telegraph = (skill, targetIdOrPos, movePos = null) => {
    const out = { kind: 'telegraph', skill: String(skill || 'strike') }
    if (typeof targetIdOrPos === 'string') out.targetId = targetIdOrPos
    else if (targetIdOrPos && typeof targetIdOrPos === 'object') {
      if (typeof targetIdOrPos.id === 'string') out.targetId = targetIdOrPos.id
      if (typeof targetIdOrPos.x === 'number' && typeof targetIdOrPos.y === 'number') {
        out.x = Math.round(targetIdOrPos.x)
        out.y = Math.round(targetIdOrPos.y)
      }
    }
    if (movePos && typeof movePos === 'object' && typeof movePos.x === 'number' && typeof movePos.y === 'number') {
      out.moveX = Math.round(movePos.x)
      out.moveY = Math.round(movePos.y)
    }
    return out
  }
  ctx.placeTrap = (x, y, movePos = null) => {
    const out = { kind: 'place_trap', x: Math.round(x), y: Math.round(y) }
    if (movePos && typeof movePos === 'object' && typeof movePos.x === 'number' && typeof movePos.y === 'number') {
      out.moveX = Math.round(movePos.x)
      out.moveY = Math.round(movePos.y)
    }
    return out
  }
  ctx.pushHero = (targetId, movePos = null) => ctx.telegraph('grav_push', String(targetId), movePos)
  ctx.move = (x, y) => ({ kind: 'move', x: Math.round(x), y: Math.round(y) })
  ctx.guard = () => ({ kind: 'guard' })
  ctx.kegs = Array.isArray(ctx.kegs) ? ctx.kegs : (ctx.tiles || []).filter((t) => t.kind === 'keg').map((t) => ({ x: t.x, y: t.y }))
  ctx.prisms = Array.isArray(ctx.prisms) ? ctx.prisms : (ctx.tiles || []).filter((t) => t.kind === 'prism').map((t) => ({ x: t.x, y: t.y }))
  ctx.dist = (a, b) => (a && b ? Math.abs(a.x - b.x) + Math.abs(a.y - b.y) : 999)
  ctx.tileAt = (x, y) => tileMap.get(Math.round(x) + ',' + Math.round(y)) || null
  ctx.isPassable = (x, y) => {
    const rx = Math.round(x)
    const ry = Math.round(y)
    const t = tileMap.get(rx + ',' + ry)
    if (!t || t.kind === 'wall' || t.kind === 'pillar' || t.kind === 'keg' || t.kind === 'prism') return false
    return !occSet.has(rx + ',' + ry)
  }
  ctx.isHazard = (x, y) => {
    const t = tileMap.get(Math.round(x) + ',' + Math.round(y))
    return Boolean(t && (t.kind === 'lava' || t.kind === 'acid' || t.kind === 'snare' || t.kind === 'time_rift'))
  }
  ctx.connectedTiles = (x, y, kind) => {
    const sx = Math.round(x)
    const sy = Math.round(y)
    const start = tileMap.get(sx + ',' + sy)
    if (!start || start.kind !== kind) return []
    const seen = new Set([sx + ',' + sy])
    const q = [{ x: sx, y: sy }]
    const out = []
    while (q.length) {
      const cur = q.shift()
      out.push(cur)
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      for (const d of dirs) {
        const nx = cur.x + d[0]
        const ny = cur.y + d[1]
        const k = nx + ',' + ny
        if (seen.has(k)) continue
        const nt = tileMap.get(k)
        if (nt && nt.kind === kind) {
          seen.add(k)
          q.push({ x: nx, y: ny })
        }
      }
    }
    return out
  }
  ctx.stepToward = (tx, ty, avoidHazards = true) => {
    const maxR = ctx.self.statuses?.snared > 0 ? 0 : ctx.self.moveRange
    if (maxR <= 0) return null
    let best = null
    let bestScore = Infinity
    for (const t of ctx.tiles || []) {
      if (t.kind === 'wall' || t.kind === 'pillar' || t.kind === 'keg' || t.kind === 'prism') continue
      const dMove = Math.abs(t.x - ctx.self.x) + Math.abs(t.y - ctx.self.y)
      if (dMove === 0 || dMove > maxR) continue
      if (occSet.has(t.x + ',' + t.y)) continue
      const haz = t.kind === 'lava' || t.kind === 'acid' || t.kind === 'snare' || t.kind === 'time_rift'
      if (avoidHazards && haz) continue
      const score = (Math.abs(t.x - tx) + Math.abs(t.y - ty)) * 10 + (haz ? 45 : 0)
      if (score < bestScore) {
        bestScore = score
        best = { x: t.x, y: t.y }
      }
    }
    return best
  }
  ctx.stepAwayFrom = (tx, ty) => {
    const maxR = ctx.self.statuses?.snared > 0 ? 0 : ctx.self.moveRange
    if (maxR <= 0) return null
    let best = null
    let bestScore = -Infinity
    for (const t of ctx.tiles || []) {
      if (t.kind === 'wall' || t.kind === 'pillar' || t.kind === 'keg' || t.kind === 'prism') continue
      const dMove = Math.abs(t.x - ctx.self.x) + Math.abs(t.y - ctx.self.y)
      if (dMove === 0 || dMove > maxR) continue
      if (occSet.has(t.x + ',' + t.y)) continue
      const haz = t.kind === 'lava' || t.kind === 'acid' || t.kind === 'snare' || t.kind === 'time_rift'
      const score = (Math.abs(t.x - tx) + Math.abs(t.y - ty)) * 10 - (haz ? 50 : 0)
      if (score > bestScore) {
        bestScore = score
        best = { x: t.x, y: t.y }
      }
    }
    return best
  }
  ctx.nearestHero = () => {
    let best = null
    let bestD = Infinity
    for (const h of ctx.heroes || []) {
      const d = Math.abs(h.x - ctx.self.x) + Math.abs(h.y - ctx.self.y)
      if (d < bestD) {
        bestD = d
        best = h
      }
    }
    return best
  }
  ctx.lowestHero = () => {
    let best = null
    let bestHp = Infinity
    for (const h of ctx.heroes || []) {
      if (h.hp < bestHp) {
        bestHp = h.hp
        best = h
      }
    }
    return best
  }
  ctx.heroByRole = (role) => (ctx.heroes || []).find((h) => h.role === role) || null

  // ---- DM Physics-Search & Elemental Cluster Awareness (Zero Outer Closures!) ----
  const DM_CLUSTER_META = {
    water: { reactionName: 'Chain Electroshock', triggerSkills: ['arcane_bolt', 'chain_lightning', 'frost_nova'] },
    oil: { reactionName: 'Raging Inferno', triggerSkills: ['alchemist_fire', 'solar_flare', 'shield_bash'] },
    ice: { reactionName: 'Frictionless Skid', triggerSkills: ['shield_bash'] },
    acid: { reactionName: 'Brittle Crystal', triggerSkills: ['frost_nova', 'frost_arrow', 'volley', 'piercing_arrow'] },
  }
  const allMonstersLive = [ctx.self, ...(ctx.allies || [])].filter((m) => m && m.alive)
  const allHeroesLive = (ctx.heroes || []).filter((h) => h && h.alive)

  ctx.reactions = {
    clusters: () => {
      const visited = new Set()
      const clusters = []
      for (const tile of ctx.tiles || []) {
        if (!DM_CLUSTER_META[tile.kind]) continue
        const k = tile.x + ',' + tile.y
        if (visited.has(k)) continue
        const group = ctx.connectedTiles(tile.x, tile.y, tile.kind)
        const gSet = new Set()
        let sx = 0
        let sy = 0
        for (const p of group) {
          const pk = p.x + ',' + p.y
          visited.add(pk)
          gSet.add(pk)
          sx += p.x
          sy += p.y
        }
        const meta = DM_CLUSTER_META[tile.kind]
        clusters.push({
          id: tile.kind + '_' + group[0].x + '_' + group[0].y,
          kind: tile.kind,
          tiles: group,
          size: group.length,
          center: { x: Math.round(sx / group.length), y: Math.round(sy / group.length) },
          enemiesInside: allMonstersLive
            .filter((e) => gSet.has(e.x + ',' + e.y))
            .map((e) => ({ id: e.id, name: e.name, x: e.x, y: e.y, hp: e.hp })),
          heroesInside: allHeroesLive
            .filter((h) => gSet.has(h.x + ',' + h.y))
            .map((h) => ({ id: h.id, name: h.name, x: h.x, y: h.y })),
          enemiesOnePushAway: [],
          triggerSkills: meta.triggerSkills.slice(),
          reactionName: meta.reactionName,
        })
      }
      return clusters
    },
  }

  const previewMonsterAction = (act) => {
    const self = ctx.self
    if (!act || typeof act !== 'object') {
      return {
        legal: false,
        reason: 'Missing action',
        heroesThreatened: 0,
        totalThreatDamage: 0,
        alliesInFriendlyFire: 0,
        telegraphTiles: [],
        endsOnHazard: ctx.isHazard(self.x, self.y),
        endsOnElement: tileMap.get(self.x + ',' + self.y)?.kind || 'floor',
        exposedToKnockback: false,
        trapBlocksHero: false,
        pushHazardHit: 'none',
        endPos: { x: self.x, y: self.y },
      }
    }
    let ex = self.x
    let ey = self.y
    const checkMove = (mx, my) => {
      if (self.statuses?.snared > 0) return false
      const rx = Math.round(mx)
      const ry = Math.round(my)
      if (Math.abs(rx - self.x) + Math.abs(ry - self.y) > self.moveRange) return false
      if (!ctx.isPassable(rx, ry)) return false
      ex = rx
      ey = ry
      return true
    }
    if (act.kind === 'move') {
      if (!checkMove(act.x, act.y)) {
        return {
          legal: false,
          reason: 'Illegal move',
          heroesThreatened: 0,
          totalThreatDamage: 0,
          alliesInFriendlyFire: 0,
          telegraphTiles: [],
          endsOnHazard: ctx.isHazard(self.x, self.y),
          endsOnElement: tileMap.get(self.x + ',' + self.y)?.kind || 'floor',
          exposedToKnockback: false,
          trapBlocksHero: false,
          pushHazardHit: 'none',
          endPos: { x: self.x, y: self.y },
        }
      }
    } else if ((act.kind === 'telegraph' || act.kind === 'place_trap') && act.moveX !== undefined && act.moveY !== undefined) {
      checkMove(act.moveX, act.moveY)
    }

    let trapBlocksHero = false
    let pushHazardHit = 'none'
    if (act.kind === 'place_trap') {
      const tx = Math.round(act.x)
      const ty = Math.round(act.y)
      const tt = tileMap.get(tx + ',' + ty)
      const activeRunes = (ctx.tiles || []).filter((t) => t.kind === 'temporal_snare').length
      const occupied = occSet.has(tx + ',' + ty) || (tx === ex && ty === ey)
      if (!tt || tt.kind !== 'floor' || occupied || Math.abs(tx - ex) + Math.abs(ty - ey) > 4 || activeRunes >= 3) {
        return {
          legal: false,
          reason: 'Illegal Temporal Snare Rune tile',
          heroesThreatened: 0,
          totalThreatDamage: 0,
          alliesInFriendlyFire: 0,
          telegraphTiles: [],
          endsOnHazard: ctx.isHazard(ex, ey),
          endsOnElement: tileMap.get(ex + ',' + ey)?.kind || 'floor',
          exposedToKnockback: false,
          trapBlocksHero: false,
          pushHazardHit: 'none',
          endPos: { x: ex, y: ey },
        }
      }
      trapBlocksHero = allHeroesLive.some((h) => Math.abs(h.x - tx) + Math.abs(h.y - ty) <= 2)
    }

    const teleTiles = []
    let dmg = self.attackPower
    if (act.kind === 'telegraph') {
      let aim = null
      let aimedHero = null
      if (act.targetId) {
        aimedHero = allHeroesLive.find((u) => u.id === act.targetId) || null
        if (aimedHero) aim = { x: aimedHero.x, y: aimedHero.y }
      } else if (typeof act.x === 'number' && typeof act.y === 'number') {
        aim = { x: Math.round(act.x), y: Math.round(act.y) }
      }
      const maxReach = act.skill === 'grav_push' ? Math.max(self.attackRange + 1, 3) : self.attackRange + 1
      if (aim && Math.abs(aim.x - ex) + Math.abs(aim.y - ey) <= maxReach) {
        const sk = act.skill || 'strike'
        dmg = sk === 'aoe_blast' ? Math.round(self.attackPower * 0.9) : sk === 'grav_push' ? Math.round(self.attackPower * 0.85) : self.attackPower
        if (sk === 'aoe_blast') {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const tt = tileMap.get((aim.x + dx) + ',' + (aim.y + dy))
              if (tt && tt.kind !== 'wall') teleTiles.push({ x: tt.x, y: tt.y })
            }
          }
        } else if (sk === 'line_lance') {
          const dx = Math.sign(aim.x - ex)
          const dy = Math.sign(aim.y - ey)
          if (dx === 0 && dy === 0) teleTiles.push(aim)
          else {
            let cx = ex
            let cy = ey
            const lim = Math.min(self.attackRange + 1, 5)
            for (let i = 0; i < lim; i++) {
              cx += dx
              cy += dy
              const tt = tileMap.get(cx + ',' + cy)
              if (!tt || tt.kind === 'wall' || tt.kind === 'pillar') break
              teleTiles.push({ x: cx, y: cy })
            }
          }
        } else {
          teleTiles.push(aim)
          if (sk === 'grav_push' && aimedHero) {
            const pdx = Math.sign(aimedHero.x - ex)
            const pdy = Math.sign(aimedHero.y - ey)
            let cx = aimedHero.x
            let cy = aimedHero.y
            for (let s = 0; s < 2 && (pdx !== 0 || pdy !== 0); s++) {
              cx += pdx
              cy += pdy
              const nt = tileMap.get(cx + ',' + cy)
              if (!nt || nt.kind === 'wall' || nt.kind === 'pillar') { pushHazardHit = nt ? nt.kind : 'wall'; break }
              if (nt.kind === 'lava' || nt.kind === 'acid' || nt.kind === 'keg' || nt.kind === 'temporal_snare' || nt.kind === 'time_rift') {
                pushHazardHit = nt.kind
                break
              }
            }
          }
        }
      }
    }
    const tSet = new Set(teleTiles.map((p) => p.x + ',' + p.y))
    let heroesThreatened = 0
    let totalThreatDamage = 0
    for (const h of allHeroesLive) {
      if (tSet.has(h.x + ',' + h.y)) {
        heroesThreatened++
        totalThreatDamage += Math.max(1, dmg - (h.armor || 0))
      }
    }
    let alliesInFriendlyFire = 0
    for (const a of ctx.allies || []) {
      if (a.alive && tSet.has(a.x + ',' + a.y)) alliesInFriendlyFire++
    }
    const endTileKind = tileMap.get(ex + ',' + ey)?.kind || 'floor'
    const paladin = ctx.heroByRole('paladin')
    let exposedToKnockback = false
    if (paladin && Math.abs(paladin.x - ex) + Math.abs(paladin.y - ey) <= 3) {
      for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nt = tileMap.get((ex + d[0]) + ',' + (ey + d[1]))
        if (nt && (nt.kind === 'lava' || nt.kind === 'acid' || nt.kind === 'ice' || nt.kind === 'keg' || nt.kind === 'pillar')) {
          exposedToKnockback = true
          break
        }
      }
    }
    return {
      legal: true,
      heroesThreatened,
      totalThreatDamage,
      alliesInFriendlyFire,
      telegraphTiles: teleTiles,
      endsOnHazard: ctx.isHazard(ex, ey) && endTileKind !== 'temporal_snare',
      endsOnElement: endTileKind,
      exposedToKnockback,
      trapBlocksHero,
      pushHazardHit,
      endPos: { x: ex, y: ey },
    }
  }

  ctx.sim = {
    previewAction: previewMonsterAction,
    simulate: previewMonsterAction,
  }
}

// ============================================================================
// Starter TypeScript Gambits for all 4 Heroes + Initial Dungeon Master AI
// ============================================================================

export const STARTER_GAMBITS = {
  seraphina: `// Seraphina (Paladin) — Physics-Search Knockback, Telegraph-Shift & Protection Gambit
const enemies = ctx.enemies;
if (!enemies.length) {
  const chest = ctx.chests.find((c) => ctx.dist(ctx.self, c) <= 1);
  if (chest) return ctx.openChest();
  if (ctx.chests.length) {
    const step = ctx.stepToward(ctx.chests[0].x, ctx.chests[0].y);
    if (step) return ctx.move(step.x, step.y);
  }
  return ctx.guard();
}

// 1. Telegraph-Shift Friendly-Fire & Ally-Rescue Solver: execute immediate high-value bashes!
const shiftNow = ctx.telegraphs.shiftOpportunities().find(
  (o) => o.canExecuteNow && (o.friendlyFireTargets.length > 0 || o.alliesCleared.length > 0 || o.hazardHit === 'lava' || o.skid)
);
if (shiftNow) return ctx.skill('shield_bash', shiftNow.enemyId);

// 2. Deterministic 1-ply lookahead over adjacent Shield Bash targets (Keg Domino / Lava / Ice Skid / Pillar / Kill)
const adjacent = enemies.filter((e) => ctx.dist(ctx.self, e) === 1);
if (adjacent.length && ctx.canUse('shield_bash')) {
  let bestBash = null;
  let bestVal = 0;
  let bestKb = null;
  for (const e of adjacent) {
    const p = ctx.sim.previewAction(ctx.skill('shield_bash', e.id));
    const kb = ctx.knockbackPreview(ctx.self, e, 2);
    const val = p.totalDamage + p.kills * 45 + p.kegsDetonated * 40 + p.friendlyFireHits * 40 + p.reactionsTriggered.length * 30 + p.hazardsHit.length * 18;
    if ((p.kegsDetonated > 0 || p.hazardsHit.length > 0 || p.reactionsTriggered.length > 0 || p.kills > 0) && val > bestVal) {
      bestVal = val;
      bestBash = e;
      bestKb = kb;
    }
  }
  if (bestBash) {
    const nearKeg = ctx.kegs.some((k) => bestKb && Math.abs(k.x - bestKb.x) <= 1 && Math.abs(k.y - bestKb.y) <= 1);
    ctx.party.declareSetup(nearKeg ? 'keg_push' : 'knockback', bestBash.id, bestKb || { x: bestBash.x, y: bestBash.y });
    return ctx.skill('shield_bash', bestBash.id);
  }
}
const adjKeg = ctx.kegs.find((k) => ctx.dist(ctx.self, k) === 1 && (ctx.kegPreview(k)?.enemiesInBlast.length ?? 0) > 0 && (ctx.kegPreview(k)?.heroesInBlast.length ?? 0) <= 1);
if (adjKeg && ctx.canUse('shield_bash')) return ctx.skill('shield_bash', adjKeg);

// 3. Protect fragile allies under threat or low HP (with Tinker cortex fork)
const woundedAlly = ctx.lowestAlly(false);
const allyInDanger = woundedAlly && (woundedAlly.hp / woundedAlly.maxHp < 0.55 || ctx.inTelegraph(woundedAlly.x, woundedAlly.y));
if (allyInDanger && ctx.canUse('taunt_guard') && adjacent.length && ctx.canUse('shield_bash')) {
  const bashPrev = ctx.sim.previewAction(ctx.skill('shield_bash', adjacent[0].id));
  const tauntPrev = ctx.sim.previewAction(ctx.skill('taunt_guard'));
  const plan = await ctx.decide(
    'paladin_stance',
    'Should Seraphina taunt to shield a threatened ally or bash the adjacent enemy?',
    ['taunt_protect', 'shield_bash_foe'],
    { allyHp: woundedAlly.hp, allyMax: woundedAlly.maxHp, bashDamage: bashPrev.totalDamage, tauntShifts: tauntPrev.telegraphsShifted }
  );
  if (plan === 'taunt_protect') return ctx.skill('taunt_guard');
  return ctx.skill('shield_bash', adjacent[0].id);
}
if (allyInDanger && ctx.canUse('radiant_aegis')) return ctx.skill('radiant_aegis');
if (allyInDanger && ctx.canUse('taunt_guard')) return ctx.skill('taunt_guard');

// 4. Argmax-utility fallback or advance toward nearest enemy / push vector
if (adjacent.length) {
  const frozen = adjacent.find((e) => e.statuses.frozen);
  const target = frozen || adjacent[0];
  if (ctx.canUse('shield_bash')) return ctx.skill('shield_bash', target.id);
  return ctx.attack(target.id);
}
const nearest = ctx.nearestEnemy();
const step = nearest ? ctx.stepToward(nearest.x, nearest.y, true) : null;
if (step) return ctx.move(step.x, step.y);
return ctx.guard();`,

  orin: `// Orin (Arcanist) — Reaction-Cluster & Deterministic Lookahead Burst Gambit
const enemies = ctx.enemies;
if (!enemies.length) {
  const shrine = ctx.shrines.find((s) => ctx.dist(ctx.self, s) <= 1);
  if (shrine && ctx.self.hp < ctx.self.maxHp * 0.8) return ctx.useShrine();
  return ctx.guard();
}

// 1. Escape deadly telegraphs using physics-verified safe destination
if (ctx.inTelegraph(ctx.self.x, ctx.self.y)) {
  const safe = ctx.stepAwayFrom(ctx.nearestEnemy()?.x ?? ctx.self.x, ctx.nearestEnemy()?.y ?? ctx.self.y);
  if (safe) {
    const blinkAct = ctx.canUse('blink_step') ? ctx.skill('blink_step', safe) : ctx.move(safe.x, safe.y);
    if (ctx.sim.previewAction(blinkAct).selfDangerAfter === 0) return blinkAct;
  }
}

// 2. 2-Ply Party Combo Board + Arcane Prism 90-degree Deflection + Water Chain-Shock!
let prismTarget = null;
if (ctx.canUse('arcane_bolt')) {
  for (const pr of ctx.prisms) {
    if (ctx.dist(ctx.self, pr) > 5) continue;
    const prev = ctx.prismPreview(ctx.self, pr);
    if (prev && (prev.enemiesHit.length >= 2 || prev.kegsHit.length > 0)) {
      prismTarget = pr;
      break;
    }
  }
}
const setups = ctx.party.setups();
let setupBoltAct = null;
if (setups.length && ctx.canUse('arcane_bolt')) {
  for (const s of setups) {
    const kegNear = ctx.kegs.find((k) => Math.abs(k.x - s.tile.x) <= 1 && Math.abs(k.y - s.tile.y) <= 1 && ctx.dist(ctx.self, k) <= 5);
    if (kegNear && (ctx.kegPreview(kegNear)?.enemiesInBlast.length ?? 0) > 0) {
      setupBoltAct = ctx.skill('arcane_bolt', kegNear);
      break;
    }
    const stTarget = s.targetId ? enemies.find((e) => e.id === s.targetId && ctx.dist(ctx.self, e) <= 5) : null;
    if (stTarget) {
      setupBoltAct = ctx.skill('arcane_bolt', stTarget.id);
      break;
    }
  }
}
const waterCluster = ctx.reactions.clusters().find((c) => c.kind === 'water' && c.enemiesInside.length >= 1);
if (waterCluster) {
  const wetFoe = waterCluster.enemiesInside.find((e) => ctx.dist(ctx.self, e) <= 5);
  if (wetFoe && ctx.canUse('chain_lightning')) return ctx.skill('chain_lightning', wetFoe.id);
  if (wetFoe && ctx.canUse('arcane_bolt') && waterCluster.enemiesInside.length >= 2) {
    return ctx.skill('arcane_bolt', wetFoe.id);
  }
}
const frozen = enemies.find((e) => e.statuses.frozen && ctx.dist(ctx.self, e) <= 5);
if (frozen && ctx.canUse('arcane_bolt')) return ctx.skill('arcane_bolt', frozen.id);

// 3. Compare best Frost Nova cluster vs best Arcane Bolt / Prism / 2-Ply Finisher via ctx.sim.previewAction
const inNovaRange = enemies.filter((e) => ctx.dist(ctx.self, e) <= 4);
let bestNova = null;
let bestNovaScore = -1;
for (const e of inNovaRange) {
  const act = ctx.skill('frost_nova', { x: e.x, y: e.y });
  const p = ctx.sim.previewAction(act);
  const sc = p.totalDamage + p.telegraphsCancelled * 24 + p.reactionsTriggered.length * 30;
  if (p.legal && sc > bestNovaScore) {
    bestNovaScore = sc;
    bestNova = { act, prev: p, target: e };
  }
}

const boltTarget = enemies.find((e) => ctx.dist(ctx.self, e) <= 5);
const bestBoltAct = setupBoltAct || (prismTarget ? ctx.skill('arcane_bolt', prismTarget) : boltTarget ? ctx.skill('arcane_bolt', boltTarget.id) : null);
if (bestNova && ctx.canUse('frost_nova') && bestBoltAct && ctx.canUse('arcane_bolt')) {
  const boltPrev = ctx.sim.previewAction(bestBoltAct);
  const choice = await ctx.decide(
    'arcanist_spell',
    'Cast Frost Nova to freeze foes and post a 2-Ply Freeze setup, or fire Arcane Bolt / Prism deflection for burst?',
    ['frost_nova_control', 'arcane_bolt_burst'],
    { novaDmg: bestNova.prev.totalDamage, cancelled: bestNova.prev.telegraphsCancelled, boltDmg: boltPrev.totalDamage, prism: boltPrev.prismDeflections, kegs: boltPrev.kegsDetonated }
  );
  if (choice === 'frost_nova_control') {
    ctx.party.declareSetup('freeze', bestNova.target.id, { x: bestNova.target.x, y: bestNova.target.y });
    return bestNova.act;
  }
  return bestBoltAct;
}

if (bestBoltAct && ctx.canUse('arcane_bolt')) return bestBoltAct;
if (bestNova && ctx.canUse('frost_nova')) {
  ctx.party.declareSetup('freeze', bestNova.target.id, { x: bestNova.target.x, y: bestNova.target.y });
  return bestNova.act;
}
if (boltTarget && ctx.dist(ctx.self, boltTarget) <= ctx.self.attackRange) return ctx.attack(boltTarget.id);

const nearest = ctx.nearestEnemy();
const step = nearest ? ctx.stepToward(nearest.x, nearest.y, true) : null;
if (step) return ctx.move(step.x, step.y);
return ctx.guard();`,

  kira: `// Kira (Ranger) — Argmax-Utility Corrosive Volley & Marksman Search Gambit
const enemies = ctx.enemies;
if (!enemies.length) {
  const chest = ctx.chests.find((c) => ctx.dist(ctx.self, c) <= 1);
  if (chest) return ctx.openChest();
  if (ctx.chests.length) {
    const step = ctx.stepToward(ctx.chests[0].x, ctx.chests[0].y, true);
    if (step) return ctx.move(step.x, step.y);
  }
  return ctx.guard();
}

// 1. Sidestep incoming telegraphs if a safe tile exists
if (ctx.inTelegraph(ctx.self.x, ctx.self.y)) {
  const threat = ctx.nearestEnemy();
  const safe = ctx.stepAwayFrom(threat ? threat.x : ctx.self.x, threat ? threat.y : ctx.self.y);
  if (safe && ctx.sim.previewAction(ctx.move(safe.x, safe.y)).selfDangerAfter === 0) return ctx.move(safe.x, safe.y);
}

// 2. Grab an adjacent treasure chest for immediate party Relic power
const adjChest = ctx.chests.find((c) => ctx.dist(ctx.self, c) <= 1);
if (adjChest) return ctx.openChest();

// 3. 2-Ply Party Combo Finisher Search (+30% dmg + Bond XP) with Tinker tactical fork when Volley is also live!
const partySetups = ctx.party.setups();
if (partySetups.length) {
  let bestFin = null;
  let bestFinVal = 0;
  for (const act of ctx.sim.legalActions()) {
    if (act.kind === 'move' || act.kind === 'guard') continue;
    const p = ctx.sim.previewAction(act);
    if (p.coordinatedFinishers > 0) {
      const val = p.totalDamage + p.kills * 45 + p.kegsDetonated * 35;
      if (val > bestFinVal) {
        bestFinVal = val;
        bestFin = act;
      }
    }
  }
  if (bestFin) {
    const inVol = enemies.filter((e) => ctx.dist(ctx.self, e) <= 5);
    if (inVol.length >= 2 && ctx.canUse('volley') && (bestFin.kind !== 'skill' || bestFin.name !== 'volley')) {
      const vAct = ctx.skill('volley', { x: inVol[0].x, y: inVol[0].y });
      const pick = await ctx.decide(
        'ranger_finisher_choice',
        'Execute the 2-Ply Coordinated Finisher (+30% dmg) or blanket the cluster with Volley AoE?',
        ['coordinated_finisher', 'volley_aoe'],
        { finisherScore: bestFinVal, volleyDmg: ctx.sim.previewAction(vAct).totalDamage }
      );
      return pick === 'volley_aoe' ? vAct : bestFin;
    }
    return bestFin;
  }
}

// 4. Punish acid-shredded enemies using simulated damage lookahead!
const acidTarget = enemies.find((e) => e.statuses.acid && ctx.dist(ctx.self, e) <= 5);
if (acidTarget && ctx.canUse('volley')) return ctx.skill('volley', { x: acidTarget.x, y: acidTarget.y });
const acidLong = enemies.find((e) => e.statuses.acid && ctx.dist(ctx.self, e) <= 6);
if (acidLong && ctx.canUse('piercing_arrow')) return ctx.skill('piercing_arrow', acidLong.id);

// 5. Compare Volley AoE vs Piercing Arrow kill-shot via deterministic simulation
const low = ctx.lowestEnemy();
const inVolley = enemies.filter((e) => ctx.dist(ctx.self, e) <= 5);
if (inVolley.length >= 2 && ctx.canUse('volley') && low && ctx.dist(ctx.self, low) <= 6 && ctx.canUse('piercing_arrow')) {
  const vPrev = ctx.sim.previewAction(ctx.skill('volley', { x: inVolley[0].x, y: inVolley[0].y }));
  const pPrev = ctx.sim.previewAction(ctx.skill('piercing_arrow', low.id));
  const pick = await ctx.decide(
    'ranger_shot',
    'Fire a 3x3 Volley across enemies or snipe the weakest enemy with Piercing Arrow?',
    ['volley_aoe', 'piercing_snipe'],
    { volleyDmg: vPrev.totalDamage, pierceDmg: pPrev.totalDamage, pierceKills: pPrev.kills }
  );
  if (pick === 'volley_aoe') return ctx.skill('volley', { x: inVolley[0].x, y: inVolley[0].y });
  return ctx.skill('piercing_arrow', low.id);
}

// 6. Argmax over ranged offensive actions (including Keg detonations & Prism 90-degree beam splits!)
let bestAct = null;
let bestScore = 0;
for (const act of ctx.sim.legalActions()) {
  if (act.kind === 'move' || act.kind === 'guard') continue;
  const p = ctx.sim.previewAction(act);
  if (p.totalDamage <= 0 && p.healingDone <= 0) continue;
  const sc = p.totalDamage + p.kills * 45 + p.kegsDetonated * 30 + p.prismDeflections * 24 + p.coordinatedFinishers * 36 + p.reactionsTriggered.length * 30;
  if (sc > bestScore) {
    bestScore = sc;
    bestAct = act;
  }
}
if (bestAct) return bestAct;

const nearest = ctx.nearestEnemy();
const step = nearest ? ctx.stepToward(nearest.x, nearest.y, true) : null;
if (step) return ctx.move(step.x, step.y);
return ctx.guard();`,

  bram: `// Bram (Alchemist) — Triage Healing, Oil Inferno & Acid Setup Lookahead Gambit
const enemies = ctx.enemies;
const hurt = ctx.lowestAlly(true);

// 1. Emergency triage: heal any ally below 60% HP
if (hurt && hurt.hp / hurt.maxHp < 0.60 && ctx.canUse('healing_elixir')) {
  if (ctx.dist(ctx.self, hurt) <= 4) return ctx.skill('healing_elixir', hurt.id);
  const step = ctx.stepToward(hurt.x, hurt.y, true);
  if (step) return ctx.move(step.x, step.y);
}

if (!enemies.length) {
  const shrine = ctx.shrines.find((s) => ctx.dist(ctx.self, s) <= 1);
  if (shrine && ctx.self.hp < ctx.self.maxHp * 0.85) return ctx.useShrine();
  return ctx.guard();
}

// 2. Ignite connected Oil slicks with Alchemist Fire when unlocked!
if (ctx.canUse('alchemist_fire')) {
  const oilCluster = ctx.reactions.clusters().find((c) => c.kind === 'oil' && c.enemiesInside.length > 0 && ctx.dist(ctx.self, c.center) <= 4);
  if (oilCluster) return ctx.skill('alchemist_fire', oilCluster.center);
}

// 3. Dodge lethal telegraphs or drop Smoke Bomb if multiple allies are targeted
const alliesInDanger = [ctx.self, ...ctx.allies].filter((a) => ctx.inTelegraph(a.x, a.y));
if (alliesInDanger.length >= 2 && ctx.canUse('smoke_bomb') && ctx.dist(ctx.self, alliesInDanger[0]) <= 3) {
  return ctx.skill('smoke_bomb', { x: alliesInDanger[0].x, y: alliesInDanger[0].y });
}
if (ctx.inTelegraph(ctx.self.x, ctx.self.y)) {
  const safe = ctx.stepAwayFrom(ctx.nearestEnemy()?.x ?? ctx.self.x, ctx.nearestEnemy()?.y ?? ctx.self.y);
  if (safe && ctx.sim.previewAction(ctx.move(safe.x, safe.y)).selfDangerAfter === 0) return ctx.move(safe.x, safe.y);
}

// 4. Decide between Acid Flask combo setup (preferring frozen/lava targets via previewAction) and healing
const acidCandidates = enemies.filter((e) => !e.statuses.acid && ctx.dist(ctx.self, e) <= 4);
let bestAcid = acidCandidates[0] || null;
let bestAcidScore = -1;
for (const e of acidCandidates) {
  const p = ctx.sim.previewAction(ctx.skill('acid_flask', { x: e.x, y: e.y }));
  const sc = p.totalDamage + p.reactionsTriggered.length * 35;
  if (sc > bestAcidScore) {
    bestAcidScore = sc;
    bestAcid = e;
  }
}
if (bestAcid && ctx.canUse('acid_flask') && hurt && hurt.hp / hurt.maxHp < 0.8 && ctx.canUse('healing_elixir') && ctx.dist(ctx.self, hurt) <= 4) {
  const mix = await ctx.decide(
    'alchemist_brew',
    'Should Bram top off an injured ally with Healing Elixir or splash Acid Flask to set up Kira?',
    ['heal_ally', 'acid_shred'],
    { allyName: hurt.name, allyHp: hurt.hp, allyMax: hurt.maxHp, acidTarget: bestAcid.name, acidScore: bestAcidScore }
  );
  if (mix === 'heal_ally') return ctx.skill('healing_elixir', hurt.id);
  ctx.party.declareSetup('acid', bestAcid.id, { x: bestAcid.x, y: bestAcid.y });
  return ctx.skill('acid_flask', { x: bestAcid.x, y: bestAcid.y });
}

if (bestAcid && ctx.canUse('acid_flask')) {
  ctx.party.declareSetup('acid', bestAcid.id, { x: bestAcid.x, y: bestAcid.y });
  return ctx.skill('acid_flask', { x: bestAcid.x, y: bestAcid.y });
}
const inRange = enemies.find((e) => ctx.dist(ctx.self, e) <= ctx.self.attackRange);
if (inRange) return ctx.attack(inRange.id);

const nearest = ctx.nearestEnemy();
const step = nearest ? ctx.stepToward(nearest.x, nearest.y, true) : null;
if (step) return ctx.move(step.x, step.y);
return ctx.guard();`,
}

export const STARTER_DM_DOCTRINE = `// Evolving Dungeon Master — Baseline Cluster-Aware Chamber Guard Doctrine
const heroes = ctx.heroes;
if (!heroes.length) return ctx.guard();

// Respect Taunt when Seraphina is near
const paladin = ctx.heroByRole('paladin');
let target = ctx.nearestHero();
if (ctx.self.statuses.taunt && paladin && ctx.dist(ctx.self, paladin) <= ctx.self.attackRange + 2) {
  target = paladin;
} else {
  const low = ctx.lowestHero();
  if (low && ctx.dist(ctx.self, low) <= ctx.self.attackRange + 1) target = low;
}
if (!target) return ctx.guard();

const d = ctx.dist(ctx.self, target);
const skill = ctx.self.boss || ctx.self.attackRange >= 4
  ? (ctx.self.kind === 'bone_archer' || ctx.self.kind === 'mirror_mage' ? 'line_lance' : 'aoe_blast')
  : 'strike';

// Counter knockback/kiting parties: lay a Temporal Snare Rune or Grav-Push a hero near lava/kegs!
if ((ctx.partyProfile.hazardKnockbacks >= 2 || (ctx.partyProfile.rangedKites ?? 0) >= 2) && ctx.turn % 2 === 0) {
  const pushCand = ctx.pushHero(target.id);
  const pushPrev = ctx.sim.previewAction(pushCand);
  if (pushPrev.legal && (pushPrev.pushHazardHit === 'lava' || pushPrev.pushHazardHit === 'acid' || pushPrev.pushHazardHit === 'keg' || pushPrev.pushHazardHit === 'temporal_snare')) {
    return pushCand;
  }
  const trapStep = ctx.stepToward(target.x, target.y, true);
  if (trapStep) {
    const trapCand = ctx.placeTrap(trapStep.x, trapStep.y);
    const trapPrev = ctx.sim.previewAction(trapCand);
    if (trapPrev.legal && trapPrev.trapBlocksHero) return trapCand;
  }
}

// Use ctx.sim.previewAction to verify telegraph hits heroes without stepping onto lethal elemental traps
if (d <= ctx.self.attackRange) {
  const retreat = ctx.self.attackRange >= 4 && d <= 2 ? ctx.stepAwayFrom(target.x, target.y) : null;
  const cand = ctx.telegraph(skill, target.id, retreat);
  const prev = ctx.sim.previewAction(cand);
  if (prev.legal && !prev.endsOnHazard) return cand;
  return ctx.telegraph(skill, target.id, null);
}

const step = ctx.stepToward(target.x, target.y, true);
if (step && ctx.dist(step, target) <= ctx.self.attackRange + 1) {
  return ctx.telegraph(skill, target.id, step);
}
if (step) return ctx.move(step.x, step.y);
return ctx.guard();`

// ============================================================================
// Training Arena: Headless Combat Dummy Rehearsal Scenarios
// ============================================================================

function makeBlankTiles() {
  const tiles = []
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const border = x === 0 || y === 0 || x === GRID_W - 1 || y === GRID_H - 1
      tiles.push({ x, y, kind: border ? 'wall' : 'floor', hp: border ? 999 : 0, charges: 0, opened: false })
    }
  }
  return tiles
}

function makeDummyHero(id, overrides = {}) {
  const t = HERO_TEMPLATES[id]
  return {
    id: t.id,
    name: t.name,
    role: t.role,
    x: 3,
    y: 4,
    hp: t.maxHp,
    maxHp: t.maxHp,
    mana: t.maxMana,
    maxMana: t.maxMana,
    ap: 1,
    armor: t.armor,
    attackPower: t.attackPower,
    attackRange: t.attackRange,
    moveRange: t.moveRange,
    alive: true,
    cooldowns: {},
    statuses: {},
    relics: [],
    unlockedSkills: [],
    upgradedSkills: [],
    ...overrides,
  }
}

function makeDummyEnemy(id, overrides = {}) {
  return {
    id,
    kind: 'crypt_warden',
    name: 'Training Dummy',
    x: 6,
    y: 4,
    hp: 60,
    maxHp: 60,
    armor: 3,
    attackPower: 16,
    attackRange: 1,
    moveRange: 2,
    boss: false,
    elite: false,
    phase: 1,
    trait: null,
    alive: true,
    statuses: {},
    intent: null,
    ...overrides,
  }
}

function makeDummyScene(heroId, { label, selfPatch = {}, allies = [], enemies = [], tilePatches = [], telegraphs = [], expect = null }) {
  const tiles = makeBlankTiles()
  for (const p of tilePatches) {
    const idx = p.y * GRID_W + p.x
    if (tiles[idx]) Object.assign(tiles[idx], p)
  }
  const self = makeDummyHero(heroId, selfPatch)
  const hazards = tiles
    .filter((t) => t.kind === 'lava' || t.kind === 'acid' || t.kind === 'snare' || t.kind === 'temporal_snare' || t.kind === 'time_rift')
    .map((t) => ({ x: t.x, y: t.y, kind: t.kind }))
  const chests = tiles.filter((t) => t.kind === 'chest' && !t.opened).map((t) => ({ x: t.x, y: t.y, opened: false }))
  const shrines = tiles.filter((t) => t.kind === 'shrine' && t.charges > 0).map((t) => ({ x: t.x, y: t.y, charges: t.charges }))
  const kegs = tiles.filter((t) => t.kind === 'keg').map((t) => ({ x: t.x, y: t.y }))
  const prisms = tiles.filter((t) => t.kind === 'prism').map((t) => ({ x: t.x, y: t.y }))
  return {
    label,
    expect,
    observation: {
      self,
      allies,
      enemies,
      tiles,
      hazards,
      telegraphs,
      chests,
      shrines,
      kegs,
      prisms,
      partySetups: [],
      bonds: [],
      comboCounter: 0,
      floor: 2,
      turn: 2,
      state: {},
    },
  }
}

export function buildHeroRehearsalScenarios(heroId, directive = '') {
  const others = HERO_IDS.filter((id) => id !== heroId)
  const defaultAllies = [
    makeDummyHero(others[0], { x: 2, y: 3 }),
    makeDummyHero(others[1], { x: 2, y: 5 }),
    makeDummyHero(others[2], { x: 1, y: 4 }),
  ]

  const scenarios = [
    makeDummyScene(heroId, {
      label: 'Opening Skirmish',
      selfPatch: { x: 3, y: 4 },
      allies: defaultAllies,
      enemies: [
        makeDummyEnemy('e1', { x: 6, y: 4, name: 'Crypt Warden 1' }),
        makeDummyEnemy('e2', { x: 7, y: 3, kind: 'bone_archer', name: 'Bone Archer 2', attackRange: 5 }),
      ],
      tilePatches: [
        { x: 5, y: 4, kind: 'pillar', hp: 20 },
        { x: 7, y: 4, kind: 'lava' },
      ],
      telegraphs: [{ sourceId: 'e2', sourceName: 'Bone Archer 2', skill: 'line_lance', damage: 14, tiles: [{ x: 4, y: 3 }, { x: 3, y: 3 }], targetHeroId: others[0] }],
    }),
    makeDummyScene(heroId, {
      label: 'Lava Edge Opportunity',
      selfPatch: { x: 4, y: 4 },
      allies: defaultAllies,
      enemies: [
        makeDummyEnemy('e_lava', { x: 5, y: 4, name: 'Magma Golem 1', hp: 70 }),
        makeDummyEnemy('e_flank', { x: 6, y: 5, name: 'Ember Imp 2', hp: 45 }),
      ],
      tilePatches: [
        { x: 6, y: 4, kind: 'lava' },
        { x: 7, y: 4, kind: 'lava' },
      ],
    }),
    makeDummyScene(heroId, {
      label: 'Critical Ally Under Telegraph',
      selfPatch: { x: 3, y: 4 },
      allies: [
        makeDummyHero(others[0], { x: 2, y: 4, hp: 26, maxHp: 82 }),
        makeDummyHero(others[1], { x: 2, y: 5, hp: 75 }),
        makeDummyHero(others[2], { x: 1, y: 4, hp: 80 }),
      ],
      enemies: [
        makeDummyEnemy('e_threat', { x: 4, y: 4, name: 'Phase Blade 1', hp: 55 }),
        makeDummyEnemy('e_cast', { x: 6, y: 4, name: 'Mirror Mage 2', hp: 50, attackRange: 5 }),
      ],
      telegraphs: [
        { sourceId: 'e_cast', sourceName: 'Mirror Mage 2', skill: 'aoe_blast', damage: 20, tiles: [{ x: 2, y: 4 }, { x: 3, y: 4 }], targetHeroId: others[0] },
      ],
    }),
    makeDummyScene(heroId, {
      label: 'Elemental Combo Window',
      selfPatch: { x: 3, y: 4 },
      allies: defaultAllies,
      enemies: [
        makeDummyEnemy('e_frozen', { x: 6, y: 4, name: 'Frozen Sentinel', hp: 52, statuses: { frozen: 1 } }),
        makeDummyEnemy('e_acid', { x: 6, y: 3, name: 'Acid Slime', hp: 48, statuses: { acid: 3 } }),
      ],
      tilePatches: [
        { x: 6, y: 3, kind: 'acid' },
        { x: 6, y: 4, kind: 'water' },
        { x: 7, y: 4, kind: 'water' },
        { x: 5, y: 5, kind: 'oil' },
        { x: 6, y: 5, kind: 'oil' },
        { x: 4, y: 4, kind: 'ice' },
        { x: 7, y: 3, kind: 'keg', hp: 10 },
        { x: 5, y: 3, kind: 'prism', hp: 40 },
      ],
    }),
    makeDummyScene(heroId, {
      label: 'Chamber Cleared / Loot',
      selfPatch: { x: 4, y: 4, hp: 50 },
      allies: defaultAllies,
      enemies: [],
      tilePatches: [
        { x: 5, y: 4, kind: 'chest', opened: false },
        { x: 3, y: 4, kind: 'shrine', charges: 2 },
      ],
    }),
  ]

  // Directive-specific behavioral rehearsal check!
  const d = String(directive || '').toLowerCase()
  if (heroId === 'seraphina' && /(lava|hazard|bash|knockback|push)/.test(d)) {
    scenarios.push(
      makeDummyScene('seraphina', {
        label: 'Directive: Lava Shield Bash',
        selfPatch: { x: 4, y: 4 },
        allies: defaultAllies,
        enemies: [makeDummyEnemy('e_push', { x: 5, y: 4, name: 'Warden Near Lava', hp: 65 })],
        tilePatches: [{ x: 6, y: 4, kind: 'lava' }],
        expect: (val) =>
          val?.kind === 'skill' && val.name === 'shield_bash'
            ? null
            : `expected shield_bash against the enemy adjacent to lava, got ${JSON.stringify(val)}.`,
      }),
    )
  } else if (heroId === 'bram' && /(heal|elixir|below|hp|triage|save)/.test(d)) {
    scenarios.push(
      makeDummyScene('bram', {
        label: 'Directive: Priority Healing Elixir',
        selfPatch: { x: 2, y: 4 },
        allies: [
          makeDummyHero('orin', { x: 3, y: 4, hp: 22, maxHp: 82 }),
          makeDummyHero('seraphina', { x: 4, y: 4, hp: 110, maxHp: 125 }),
          makeDummyHero('kira', { x: 2, y: 5, hp: 85, maxHp: 90 }),
        ],
        enemies: [makeDummyEnemy('e1', { x: 6, y: 4, hp: 60 })],
        expect: (val) =>
          val?.kind === 'skill' && val.name === 'healing_elixir'
            ? null
            : `expected healing_elixir on the critically injured ally (27% HP), got ${JSON.stringify(val)}.`,
      }),
    )
  } else if (heroId === 'orin' && /(freeze|frost|nova|cluster)/.test(d)) {
    scenarios.push(
      makeDummyScene('orin', {
        label: 'Directive: Frost Nova Cluster',
        selfPatch: { x: 3, y: 4 },
        allies: defaultAllies,
        enemies: [
          makeDummyEnemy('e1', { x: 6, y: 4 }),
          makeDummyEnemy('e2', { x: 6, y: 5 }),
          makeDummyEnemy('e3', { x: 7, y: 4 }),
        ],
        expect: (val) =>
          val?.kind === 'skill' && val.name === 'frost_nova'
            ? null
            : `expected frost_nova on the 3-enemy cluster within range 4, got ${JSON.stringify(val)}.`,
      }),
    )
  } else if (heroId === 'kira' && /(volley|acid|barrage)/.test(d)) {
    scenarios.push(
      makeDummyScene('kira', {
        label: 'Directive: Acid Volley Combo',
        selfPatch: { x: 2, y: 4 },
        allies: defaultAllies,
        enemies: [
          makeDummyEnemy('e1', { x: 6, y: 4, statuses: { acid: 3 } }),
          makeDummyEnemy('e2', { x: 6, y: 5, statuses: { acid: 3 } }),
        ],
        expect: (val) =>
          val?.kind === 'skill' && (val.name === 'volley' || val.name === 'piercing_arrow')
            ? null
            : `expected volley or piercing_arrow against acid-shredded foes, got ${JSON.stringify(val)}.`,
      }),
    )
  }

  return scenarios
}

function validateHeroActionShape(heroId, val, scene) {
  if (!val || typeof val !== 'object' || typeof val.kind !== 'string') {
    return 'must return a valid GambitAction object (use ctx.move, ctx.attack, ctx.skill, ctx.useShrine, ctx.openChest, or ctx.guard).'
  }
  const obs = scene.observation
  if (val.kind === 'guard' || val.kind === 'use_shrine' || val.kind === 'open_chest') return null
  if (val.kind === 'move') {
    if (!Number.isFinite(Number(val.x)) || !Number.isFinite(Number(val.y))) return 'ctx.move(x, y) requires numeric coordinates.'
    const d = Math.abs(val.x - obs.self.x) + Math.abs(val.y - obs.self.y)
    if (d > obs.self.moveRange) return `ctx.move(${val.x},${val.y}) exceeds moveRange ${obs.self.moveRange}.`
    return null
  }
  if (val.kind === 'attack') {
    if (Number.isFinite(Number(val.x)) && Number.isFinite(Number(val.y))) {
      const kt = obs.tiles.find((t) => t.x === Math.round(val.x) && t.y === Math.round(val.y) && t.kind === 'keg')
      if (kt && Math.abs(kt.x - obs.self.x) + Math.abs(kt.y - obs.self.y) <= obs.self.attackRange) return null
    }
    const e = obs.enemies.find((u) => u.id === val.targetId)
    if (!e) return `ctx.attack target "${val.targetId}" does not exist in ctx.enemies (or no Alchemical Keg at target coordinates).`
    const d = Math.abs(e.x - obs.self.x) + Math.abs(e.y - obs.self.y)
    if (d > obs.self.attackRange) return `ctx.attack target is at distance ${d} > attackRange ${obs.self.attackRange}.`
    return null
  }
  if (val.kind === 'skill') {
    const def = SKILL_DEFS[val.name]
    if (!def || def.hero !== heroId) {
      const owned = Object.entries(SKILL_DEFS)
        .filter(([, s]) => s.hero === heroId)
        .map(([k]) => k)
        .join(', ')
      return `skill "${val.name}" is not available for ${heroId}; valid skills: ${owned}.`
    }
    return null
  }
  return `unknown action kind "${val.kind}".`
}

export async function verifyGambit(heroId, code, { directive = '', before = null, requireChange = false } = {}) {
  const cleaned = cleanGambitCode(code)
  const scenarios = buildHeroRehearsalScenarios(heroId, directive)
  return verifyBehavior(cleaned, GAMBIT_CONTRACT, scenarios, {
    install: installHeroHelpers,
    accept: (val, scene) => validateHeroActionShape(heroId, val, scene),
    ctx: 'GambitCtx',
    result: 'GambitAction',
    name: 'decideTurn',
    steps: 2500,
    before,
    requireChange,
  })
}

export function buildDmRehearsalScenarios() {
  const tiles = makeBlankTiles()
  tiles[4 * GRID_W + 5].kind = 'pillar'
  tiles[4 * GRID_W + 7].kind = 'lava'
  tiles[5 * GRID_W + 6].kind = 'keg'
  tiles[3 * GRID_W + 5].kind = 'prism'
  const hazards = [{ x: 7, y: 4, kind: 'lava' }]
  const kegs = [{ x: 6, y: 5 }]
  const prisms = [{ x: 5, y: 3 }]
  const party = [
    makeDummyHero('seraphina', { x: 3, y: 4 }),
    makeDummyHero('orin', { x: 2, y: 3, hp: 50 }),
    makeDummyHero('kira', { x: 2, y: 5 }),
    makeDummyHero('bram', { x: 1, y: 4, hp: 62 }),
  ]

  return [
    {
      label: 'Melee Warden Advance',
      observation: {
        self: makeDummyEnemy('m1', { x: 6, y: 4, attackRange: 1, moveRange: 2 }),
        allies: [makeDummyEnemy('m2', { x: 8, y: 3, kind: 'bone_archer', attackRange: 5 })],
        heroes: party,
        tiles,
        hazards,
        kegs,
        prisms,
        floor: 2,
        turn: 1,
        partyProfile: { topDamageHero: 'orin', hazardKnockbacks: 2, healingDone: 40, freezeCount: 2, acidCombos: 1, rangedKites: 2 },
        state: {},
      },
    },
    {
      label: 'Ranged Caster Telegraph',
      observation: {
        self: makeDummyEnemy('m_cast', { x: 6, y: 3, kind: 'plague_hexer', attackRange: 4, moveRange: 2 }),
        allies: [],
        heroes: party,
        tiles,
        hazards,
        kegs,
        prisms,
        floor: 2,
        turn: 2,
        partyProfile: { topDamageHero: 'kira', hazardKnockbacks: 1, healingDone: 80, freezeCount: 1, acidCombos: 3, rangedKites: 3 },
        state: {},
      },
    },
    {
      label: 'Boss Chronomancer Phase',
      observation: {
        self: makeDummyEnemy('boss', { x: 7, y: 4, kind: 'chronomancer', boss: true, phase: 2, attackRange: 5, moveRange: 3, hp: 75, maxHp: 165 }),
        allies: [makeDummyEnemy('s1', { x: 5, y: 2, kind: 'runic_sentinel' })],
        heroes: party,
        tiles,
        hazards,
        kegs,
        prisms,
        floor: 5,
        turn: 3,
        phase2Active: true,
        partyProfile: { topDamageHero: 'seraphina', hazardKnockbacks: 4, healingDone: 100, freezeCount: 3, acidCombos: 2, elementalReactions: 4, kegDetonations: 2 },
        state: {},
      },
    },
    {
      label: 'Empty Party Edge Case',
      observation: {
        self: makeDummyEnemy('m_solo', { x: 6, y: 4 }),
        allies: [],
        heroes: [],
        tiles,
        hazards,
        kegs,
        prisms,
        floor: 2,
        turn: 4,
        partyProfile: { topDamageHero: null, hazardKnockbacks: 0, healingDone: 0, freezeCount: 0, acidCombos: 0 },
        state: {},
      },
    },
  ]
}

function validateDmActionShape(val) {
  if (!val || typeof val !== 'object' || typeof val.kind !== 'string') {
    return 'must return a valid MonsterAction via ctx.telegraph(...), ctx.placeTrap(...), ctx.pushHero(...), ctx.move(...), or ctx.guard().'
  }
  if (val.kind === 'guard') return null
  if (val.kind === 'move') {
    if (!Number.isFinite(Number(val.x)) || !Number.isFinite(Number(val.y))) return 'ctx.move(x, y) requires numeric coordinates.'
    return null
  }
  if (val.kind === 'place_trap') {
    if (!Number.isFinite(Number(val.x)) || !Number.isFinite(Number(val.y))) return 'ctx.placeTrap(x, y) requires numeric coordinates.'
    return null
  }
  if (val.kind === 'telegraph') {
    if (typeof val.skill !== 'string' || !val.skill) return 'ctx.telegraph(skill, ...) requires a skill name.'
    return null
  }
  return `unknown MonsterAction kind "${val.kind}".`
}

export async function verifyDmDoctrine(code, { before = null, requireChange = false } = {}) {
  const cleaned = cleanGambitCode(code)
  return verifyBehavior(cleaned, GAMBIT_CONTRACT, buildDmRehearsalScenarios(), {
    install: installDmHelpers,
    accept: (val) => validateDmActionShape(val),
    ctx: 'DungeonMasterCtx',
    result: 'MonsterAction',
    name: 'decideMonster',
    steps: 2500,
    before,
    requireChange,
  })
}

/**
 * Stateful Party & Dungeon Master Codebase Harness.
 */
export function createPartyHarness() {
  const heroStores = Object.fromEntries(
    HERO_IDS.map((id) => [
      id,
      createCodebaseStore(STARTER_GAMBITS[id], {
        author: 'starter',
        note: `${HERO_TEMPLATES[id].name}'s starter Gambit`,
      }),
    ]),
  )
  const dmStore = createCodebaseStore(STARTER_DM_DOCTRINE, {
    author: 'dungeon-master',
    note: 'Floor 1 Baseline Chamber Guard',
  })

  const heroStates = Object.fromEntries(HERO_IDS.map((id) => [id, {}]))
  let dmState = {}

  return {
    heroStores,
    dmStore,
    resetScratchpads() {
      for (const id of HERO_IDS) heroStates[id] = {}
      dmState = {}
    },
    getHeroCode(heroId) {
      return heroStores[heroId]?.code() ?? ''
    },
    getPartyGambitSummaries() {
      return HERO_IDS.map((id) => {
        const cur = heroStores[id].current()
        return {
          heroId: id,
          heroName: HERO_TEMPLATES[id].name,
          role: HERO_TEMPLATES[id].role,
          version: cur.version,
          note: cur.note,
          codeExcerpt: cur.code.slice(0, 480),
        }
      })
    },
    getHeroSnapshot(heroId) {
      const store = heroStores[heroId]
      if (!store) return null
      const cur = store.current()
      return {
        heroId,
        version: cur.version,
        author: cur.author,
        note: cur.note,
        code: cur.code,
        diff: cur.diff,
        rehearsal: cur.rehearsal,
        history: store.history(10).map((r) => ({
          version: r.version,
          at: r.at,
          author: r.author,
          note: r.note,
          accepted: r.accepted,
          problems: r.problems,
          diff: r.diff,
          rehearsal: r.rehearsal,
        })),
      }
    },
    getDmSnapshot() {
      const cur = dmStore.current()
      return {
        version: cur.version,
        author: cur.author,
        note: cur.note,
        code: cur.code,
        diff: cur.diff,
        rehearsal: cur.rehearsal,
        history: dmStore.history(10).map((r) => ({
          version: r.version,
          at: r.at,
          author: r.author,
          note: r.note,
          accepted: r.accepted,
          problems: r.problems,
          diff: r.diff,
          rehearsal: r.rehearsal,
        })),
      }
    },

    /**
     * Execute one Hero's TypeScript Gambit inside Native V8.
     * Supports `await ctx.decide(...)` suspension + replay via `resolveDecision`.
     */
    async runHeroGambit(dungeonState, heroId, resolveDecision) {
      const code = heroStores[heroId].code()
      const obs = buildHeroObservation(dungeonState, heroId, heroStates[heroId])
      const replies = []
      let lastDecision = null

      try {
        let out = await run(code, structuredClone(obs), {
          install: installHeroHelpers,
          replies,
          name: 'decideTurn',
          seed: dungeonState.seed + dungeonState.turn * 31 + HERO_IDS.indexOf(heroId),
          steps: 2500,
        })
        for (let asks = 0; out.kind === 'ask' && asks < 3; asks++) {
          const decision = resolveDecision
            ? await resolveDecision(heroId, out.key, out.question, out.options, out.evidence, obs)
            : { value: out.options[0], probabilities: null, source: 'fallback' }
          const chosen = out.options.includes(decision.value) ? decision.value : out.options[0]
          lastDecision = {
            key: out.key,
            question: out.question,
            options: out.options,
            chosen,
            probabilities: decision.probabilities || null,
            source: decision.source || 'tinker',
            turn: dungeonState.turn,
          }
          replies.push({ key: out.key, value: chosen })
          out = await run(code, structuredClone(obs), {
            install: installHeroHelpers,
            replies,
            name: 'decideTurn',
            seed: dungeonState.seed + dungeonState.turn * 31 + HERO_IDS.indexOf(heroId),
            steps: 2500,
          })
        }
        if (out.kind === 'done') {
          const nextState = out.state && typeof out.state === 'object' ? { ...out.state } : {}
          const declaredSetups = Array.isArray(nextState.__declaredSetups) ? nextState.__declaredSetups : []
          delete nextState.__declaredSetups
          heroStates[heroId] = nextState
          return { ok: true, action: out.value, decision: lastDecision, declaredSetups, error: null }
        }
        return { ok: false, action: { kind: 'guard' }, decision: lastDecision, declaredSetups: [], error: 'Gambit asked too many questions.' }
      } catch (err) {
        return { ok: false, action: { kind: 'guard' }, decision: lastDecision, declaredSetups: [], error: err?.message || String(err) }
      }
    },

    /** Execute the Dungeon Master's Monster AI Doctrine for one monster inside Native V8. */
    async runDmDecision(dungeonState, enemyId) {
      const code = dmStore.code()
      const obs = buildDmObservation(dungeonState, enemyId, dmState)
      try {
        const out = await run(code, structuredClone(obs), {
          install: installDmHelpers,
          name: 'decideMonster',
          seed: dungeonState.seed + dungeonState.turn * 53 + enemyId.length,
          steps: 2500,
        })
        if (out.kind === 'done') {
          dmState = out.state || {}
          return { ok: true, action: out.value, error: null }
        }
        return { ok: false, action: { kind: 'guard' }, error: 'DM doctrine did not finish.' }
      } catch (err) {
        return { ok: false, action: { kind: 'guard' }, error: err?.message || String(err) }
      }
    },
  }
}
