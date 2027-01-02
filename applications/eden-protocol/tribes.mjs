// Programmatic Tribe Codebases, Behavioral Rehearsal Harness, and Tinker API Orchestrator
// for Eden Protocol: Living Biosphere & Civilization Sandbox.

import { readFileSync } from 'node:fs'
import { loadVirtualNatlang } from '@natlang/node'
import { semanticRepair } from '@natlang/node/std'
import { run } from '../routines/sandbox.mjs'
import { createCodebaseStore, verifyBehavior, diffLines, createTelemetryBus, createLiveCodingLoop, createKnowledgeLedger } from '../routines/harness.mjs'
import { createScheduler, URGENT, NEAR, STORY, IDLE } from '../routines/scheduler.mjs'
import { tinkerFastTier, tinkerArchitectTier, decided, probeTinkerHealth } from '../routines/tiers.mjs'
import {
  COLS,
  ROWS,
  TRIBE_IDS,
  TRIBE_META,
  TECH_TREE,
  GENOME_BUDGET,
  LAW_SPECS,
  ASCENSION_SCENARIOS,
  evaluateAscensionScenario,
  createPlanet,
  stepBiosphere,
  applyMiracle,
  computeClimateForecast,
  computeEcosystemHealth,
  buildTribeObservation,
  executeTribeActions,
  drainTriggers,
  pushChronicle,
  pushEffect,
  recordHistoryPoint,
  clamp,
} from './planet.mjs'

const readText = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

export const TRIBE_CONTRACT = readText('./tribe.d.ts')

const mindTypes = readText('./mind/types.ts')
const loadNl = (name) =>
  loadVirtualNatlang({ 'types.ts': mindTypes, [name + '.nl']: readText(`./mind/${name}.nl`) }, name + '.nl')

export const mindFns = {
  instinct: loadNl('instinct'),
  evolve_tribe: loadNl('evolve_tribe'),
  contact: loadNl('contact'),
  myth: loadNl('myth'),
}

export function isModelDisabled() {
  const v = String(process.env.EDEN_MODEL ?? process.env.NATLANG_GAME_MODEL ?? '').toLowerCase()
  return v === 'off' || v === '0' || v === 'false' || v === 'none'
}

export function cleanTribeCode(raw) {
  let text = String(raw || '').trim()
  const fence = text.match(/```(?:ts|typescript|js|javascript)?\s*([\s\S]*?)```/i)
  if (fence) text = fence[1].trim()
  const fnMatch = text.match(/^(?:export\s+)?async\s+function\s+\w+\s*\([^)]*\)(?:\s*:\s*[^{]+)?\s*\{([\s\S]*)\}\s*$/)
  if (fnMatch) text = fnMatch[1].trim()
  return text
}

export function composeTribeRoutine(body) {
  return `const __explicit: any = await (async () => {\n${body}\n})();\nconst __queued = ctx.orders();\nreturn __queued.length ? __queued : (Array.isArray(__explicit) ? __explicit : __explicit ? [__explicit] : []);`
}

// Installed inside Native V8 guest — MUST remain 100% self-contained with zero outer closures!
export function installTribeHelpers(ctx) {
  const width = ctx.width || 28
  const height = ctx.height || 18
  const tiles = ctx.tiles || []
  const tileMap = new Map()
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i]
    tileMap.set(t.x + ',' + t.y, t)
  }

  const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
  const dist = (x1, y1, x2, y2) => Math.hypot(x1 - x2, y1 - y2)
  const tileAt = (x, y) => tileMap.get(Math.round(x) + ',' + Math.round(y)) || null

  const stepToward = (fx, fy, tx, ty, canSail = false) => {
    if (Math.round(fx) === Math.round(tx) && Math.round(fy) === Math.round(ty)) return null
    let best = null
    let bestD = Infinity
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]
    for (let i = 0; i < dirs.length; i++) {
      const nx = Math.round(fx) + dirs[i][0]
      const ny = Math.round(fy) + dirs[i][1]
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue
      const tile = tileMap.get(nx + ',' + ny)
      if (!tile) continue
      const ok = canSail ? tile.biome !== 'volcano' : tile.passable
      if (!ok) continue
      const d = dist(nx, ny, tx, ty)
      if (d < bestD) {
        bestD = d
        best = { x: nx, y: ny }
      }
    }
    return best
  }

  const unlocked = new Set(ctx.tribe?.inventions || [])
  const catalogByName = new Map()
  for (const tc of ctx.techCatalog || []) catalogByName.set(tc.name, tc)

  const queue = []
  const push = (action) => {
    queue.push(action)
    return action
  }

  // --- Cellular-Automata Spatial Field API (ctx.field) ---
  const VALID_LAYERS = ['fertility', 'moisture', 'temperature', 'fauna', 'threat']
  const layerVal = (tile, layer) => {
    if (!tile) return 0
    if (layer === 'fertility') return Number(tile.fertility ?? 0)
    if (layer === 'moisture') return Number(tile.moisture ?? 0)
    if (layer === 'temperature') return Number(tile.temperature ?? 0.5)
    if (layer === 'fauna') return Number(tile.fauna ?? 0)
    if (layer === 'threat') return Number(tile.threat ?? 0)
    return Number(tile.fertility ?? 0)
  }

  const sampleGradient = (x, y, layer = 'fertility', radius) => {
    const safeLayer = VALID_LAYERS.includes(layer) ? layer : 'fertility'
    const rx = clampNum(Math.round(Number(x) || 0), 0, width - 1)
    const ry = clampNum(Math.round(Number(y) || 0), 0, height - 1)
    const valAt = (cx, cy) => {
      const nx = clampNum(cx, 0, width - 1)
      const ny = clampNum(cy, 0, height - 1)
      return layerVal(tileMap.get(nx + ',' + ny), safeLayer)
    }
    const value = Number(valAt(rx, ry).toFixed(3))
    const gx =
      (valAt(rx + 1, ry - 1) + 2 * valAt(rx + 1, ry) + valAt(rx + 1, ry + 1) -
        (valAt(rx - 1, ry - 1) + 2 * valAt(rx - 1, ry) + valAt(rx - 1, ry + 1))) /
      8
    const gy =
      (valAt(rx - 1, ry + 1) + 2 * valAt(rx, ry + 1) + valAt(rx + 1, ry + 1) -
        (valAt(rx - 1, ry - 1) + 2 * valAt(rx, ry - 1) + valAt(rx + 1, ry - 1))) /
      8
    let peakX = rx
    let peakY = ry
    let peakVal = -1
    let peakDist = Infinity
    const maxR = typeof radius === 'number' && radius > 0 ? radius : null
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i]
      const d = dist(rx, ry, t.x, t.y)
      if (maxR !== null && d > maxR) continue
      const v = layerVal(t, safeLayer)
      if (v > peakVal + 1e-6 || (Math.abs(v - peakVal) <= 1e-6 && d < peakDist)) {
        peakVal = v
        peakX = t.x
        peakY = t.y
        peakDist = d
      }
    }
    return {
      value,
      dx: Number(gx.toFixed(4)),
      dy: Number(gy.toFixed(4)),
      peak: { x: peakX, y: peakY, value: Number(Math.max(0, peakVal).toFixed(3)) },
    }
  }

  const findNiche = (criteria) => {
    const c = criteria && typeof criteria === 'object' ? criteria : { habitable: true, unoccupied: true }
    const cap = ctx.settlements && ctx.settlements[0]
    const refX = typeof c.nearX === 'number' ? c.nearX : cap ? cap.x : Math.floor(width / 2)
    const refY = typeof c.nearY === 'number' ? c.nearY : cap ? cap.y : Math.floor(height / 2)
    const biomesSet = Array.isArray(c.biomes) && c.biomes.length ? new Set(c.biomes) : null
    const prefer = VALID_LAYERS.includes(c.prefer) ? c.prefer : 'fertility'
    const limit = clampNum(Number(c.limit) || 8, 1, 32)
    const sets = ctx.settlements || []
    const matches = []
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i]
      if (biomesSet && !biomesSet.has(t.biome)) continue
      if (c.coastal !== undefined && Boolean(t.coastal) !== Boolean(c.coastal)) continue
      if (c.habitable !== undefined && Boolean(t.habitable) !== Boolean(c.habitable)) continue
      if (c.unoccupied) {
        let tooClose = Boolean(t.owner && ctx.tribe && t.owner !== ctx.tribe.id)
        if (!tooClose) {
          for (let s = 0; s < sets.length; s++) {
            if (dist(sets[s].x, sets[s].y, t.x, t.y) < 2.5) {
              tooClose = true
              break
            }
          }
        }
        if (tooClose) continue
      }
      if (typeof c.minElevation === 'number' && t.elevation < c.minElevation) continue
      if (typeof c.maxElevation === 'number' && t.elevation > c.maxElevation) continue
      if (typeof c.minFertility === 'number' && Number(t.fertility ?? 0) < c.minFertility) continue
      if (typeof c.maxFertility === 'number' && Number(t.fertility ?? 0) > c.maxFertility) continue
      if (typeof c.minMoisture === 'number' && t.moisture < c.minMoisture) continue
      if (typeof c.maxMoisture === 'number' && t.moisture > c.maxMoisture) continue
      if (typeof c.minTemperature === 'number' && t.temperature < c.minTemperature) continue
      if (typeof c.maxTemperature === 'number' && t.temperature > c.maxTemperature) continue
      if (typeof c.maxThreat === 'number' && Number(t.threat ?? 0) > c.maxThreat) continue
      if (typeof c.minFauna === 'number' && Number(t.fauna ?? 0) < c.minFauna) continue
      const d = dist(refX, refY, t.x, t.y)
      if (typeof c.maxDistance === 'number' && d > c.maxDistance) continue
      const prefVal = layerVal(t, prefer)
      const prefSigned = prefer === 'threat' ? 1 - prefVal : prefVal
      const score = Number((prefSigned * 1.4 + Number(t.fertility ?? 0) * 0.6 - Number(t.threat ?? 0) * 0.5 - d * 0.035).toFixed(3))
      matches.push({
        x: t.x,
        y: t.y,
        biome: t.biome,
        elevation: t.elevation,
        moisture: t.moisture,
        temperature: t.temperature,
        fertility: Number(t.fertility ?? 0),
        fauna: Number(t.fauna ?? 0),
        threat: Number(t.threat ?? 0),
        coastal: Boolean(t.coastal),
        habitable: Boolean(t.habitable),
        distance: Number(d.toFixed(2)),
        score,
      })
    }
    matches.sort((a, b) => b.score - a.score || a.distance - b.distance)
    return matches.slice(0, limit)
  }

  const climateForecast = () => {
    const cf = ctx.climateForecast
    if (cf && typeof cf === 'object') return { ...cf }
    return {
      currentCycle: 'temperate_equilibrium',
      cycleName: 'Temperate Harmony',
      sigil: '☉',
      color: '#4ade80',
      season: ctx.season || 'Spring Tide',
      climate: ctx.climate || 'Verdant Tides',
      epochsRemaining: 8,
      nextCycle: 'monsoon_age',
      nextCycleName: 'Monsoon Age',
      tempOffset: 0,
      moistureOffset: 0,
      iceBridgesActive: 0,
      tectonicIsletsActive: 0,
      advisory: 'Balanced archipelago tides.',
    }
  }

  const ecosystemHealth = () => {
    const eh = ctx.ecosystemHealth
    if (eh && typeof eh === 'object') {
      return {
        ...eh,
        symbiosisEdges: Array.isArray(eh.symbiosisEdges) ? eh.symbiosisEdges.map((e) => ({ ...e })) : [],
      }
    }
    return {
      biodiversityIndex: 0.65,
      deforestationDebt: 0,
      domesticatedStock: 0,
      domesticatedHerds: 0,
      wildHerds: (ctx.herds || []).length,
      predatorPreyRatio: 0.3,
      carbonMoistureBalance: 0.1,
      sanctuaryCoverage: 0.25,
      symbiosisEdges: [],
      status: 'balanced',
    }
  }

  ctx.field = { sampleGradient, findNiche, climateForecast, ecosystemHealth }

  // --- Myth-to-Law Governance API (ctx.law) ---
  const VALID_LAWS = {
    forest_taboo: { label: 'Forest Taboo', sigil: '❧', color: '#4ade80', effect: 'Prevents over-logging & boosts harmony.' },
    open_harbor: { label: 'Open Harbor', sigil: '⚓', color: '#2dd4bf', effect: 'Doubles canoe trade & loanword yields.' },
    monolith_tithe: { label: 'Monolith Tithe', sigil: '❖', color: '#c084fc', effect: 'Accelerates Lore from stone & monoliths.' },
    herd_sanctuary: { label: 'Herd Sanctuary', sigil: '❀', color: '#fbbf24', effect: 'Protects fauna & speeds domestication.' },
  }
  const ownLaws = Array.isArray(ctx.tribe?.laws) ? ctx.tribe.laws.map((l) => ({ ...l })) : []
  ctx.law = {
    active(tribeId) {
      if (!tribeId || tribeId === ctx.tribe?.id) return ownLaws.map((l) => ({ ...l }))
      const other = (ctx.otherTribes || []).find((o) => o.id === tribeId)
      return other && Array.isArray(other.laws) ? other.laws.map((l) => ({ ...l })) : []
    },
    enact(kind, rule) {
      const k = String(kind || '').trim().toLowerCase()
      const spec = VALID_LAWS[k]
      if (!spec) {
        throw new Error('Unknown law kind "' + kind + '". Use forest_taboo, open_harbor, monolith_tithe, or herd_sanctuary.')
      }
      const cleanRule = String(rule || spec.effect).trim().slice(0, 140)
      const existing = ownLaws.find((l) => l.kind === k)
      if (existing) {
        existing.rule = cleanRule
      } else {
        ownLaws.push({
          id: 'law-local-' + (ownLaws.length + 1),
          tribeId: ctx.tribe?.id || 'solari',
          kind: k,
          label: spec.label,
          sigil: spec.sigil,
          color: spec.color,
          rule: cleanRule,
          effect: spec.effect,
          mythSource: 'Tribal Mythos',
          epoch: ctx.epoch || 1,
        })
        if (ownLaws.length > 3) ownLaws.shift()
      }
      return push({ type: 'enactLaw', lawKind: k, kind: k, rule: cleanRule })
    },
  }

  // --- Evolutionary Genetic-Algorithm Trait API (ctx.genetics) ---
  const TRAITS = ['coldTolerance', 'seafaring', 'forageEfficiency', 'craftsmanship', 'diplomacyAffinity']
  const BUDGET = Number(ctx.genomeBudget || 2.5)
  const T_MIN = 0.05
  const T_MAX = 1.0
  const genome = {}
  const srcGenome = ctx.tribe?.genome || {}
  for (let i = 0; i < TRAITS.length; i++) {
    const k = TRAITS[i]
    genome[k] = clampNum(Number(srcGenome[k] ?? 0.5), T_MIN, T_MAX)
  }
  const renormalize = (locked) => {
    const others = TRAITS.filter((k) => k !== locked)
    for (let pass = 0; pass < 8; pass++) {
      let total = 0
      for (let i = 0; i < TRAITS.length; i++) total += genome[TRAITS[i]]
      const diff = BUDGET - total
      if (Math.abs(diff) < 1e-4) break
      const adjustable = others.filter((k) => (diff > 0 ? genome[k] < T_MAX - 1e-5 : genome[k] > T_MIN + 1e-5))
      if (!adjustable.length) {
        if (locked) genome[locked] = clampNum(genome[locked] + diff, T_MIN, T_MAX)
        break
      }
      let wSum = 0
      const ws = []
      for (let i = 0; i < adjustable.length; i++) {
        const w = diff > 0 ? T_MAX - genome[adjustable[i]] : genome[adjustable[i]] - T_MIN
        ws.push(w)
        wSum += w
      }
      wSum = wSum || 1
      for (let i = 0; i < adjustable.length; i++) {
        const k = adjustable[i]
        genome[k] = clampNum(genome[k] + diff * (ws[i] / wSum), T_MIN, T_MAX)
      }
    }
    let rSum = 0
    for (let i = 0; i < TRAITS.length; i++) {
      const k = TRAITS[i]
      genome[k] = Number(genome[k].toFixed(3))
      rSum += genome[k]
    }
    if (rSum > BUDGET) {
      const excess = Number((rSum - BUDGET).toFixed(3))
      let donor = TRAITS[0]
      for (let i = 1; i < TRAITS.length; i++) if (genome[TRAITS[i]] > genome[donor]) donor = TRAITS[i]
      genome[donor] = Number(Math.max(T_MIN, genome[donor] - excess).toFixed(3))
    }
  }

  ctx.genetics = {
    genome,
    budget: BUDGET,
    generation: Number(ctx.genomeGeneration || 1),
    mutate(trait, delta) {
      if (!TRAITS.includes(trait)) {
        throw new Error('Unknown trait "' + trait + '". Use coldTolerance, seafaring, forageEfficiency, craftsmanship, or diplomacyAffinity.')
      }
      const d = clampNum(Number(delta) || 0, -0.15, 0.15)
      genome[trait] = clampNum(genome[trait] + d, T_MIN, T_MAX)
      renormalize(trait)
      return push({ type: 'mutateGenome', trait, delta: Number(d.toFixed(3)) })
    },
  }

  // --- Symbolic Dialect / Myth Lexicon API (ctx.language) ---
  const lexicon = Array.isArray(ctx.tribe?.lexicon) ? ctx.tribe.lexicon.map((w) => ({ ...w })) : []
  const PHON = {
    solari: [['hel', 'aur', 'sol', 'lum', 'rad', 'vel'], ['or', 'ar', 'en', 'is', 'al', 'on']],
    tideborn: [['mar', 'kai', 'pel', 'cor', 'nal', 'vey'], ['oa', 'ru', 'ai', 'in', 'ea', 'ul']],
    mosskin: [['syl', 'fer', 'bry', 'mos', 'lor', 'tha'], ['va', 'en', 'il', 'om', 'ae', 'un']],
    ashwalkers: [['kar', 'pyr', 'bas', 'vul', 'cyn', 'tor'], ['az', 'ok', 'ur', 'ek', 'ar', 'oth']],
  }
  const synthWord = (tid, concept) => {
    const p = PHON[tid] || PHON.solari
    const clean = String(concept || 'omen').toLowerCase().replace(/[^a-z0-9]/g, '') || 'omen'
    let h = 2166136261 >>> 0
    for (let i = 0; i < clean.length; i++) {
      h ^= clean.charCodeAt(i)
      h = Math.imul(h, 16777619) >>> 0
    }
    return p[0][h % p[0].length] + '-' + p[1][(h >>> 5) % p[1].length]
  }
  ctx.language = {
    lexicon,
    coinWord(concept, glyph, word) {
      const cleanConcept = String(concept || '').trim().toLowerCase().slice(0, 28)
      const cleanGlyph = String(glyph || '✦').trim().slice(0, 4) || '✦'
      const tid = ctx.tribe?.id || 'solari'
      const finalWord = word ? String(word).trim().slice(0, 24) : synthWord(tid, cleanConcept)
      if (cleanConcept && !lexicon.some((e) => e.concept === cleanConcept)) {
        lexicon.push({
          word: finalWord,
          concept: cleanConcept,
          glyph: cleanGlyph,
          origin: tid,
          epoch: ctx.epoch || 1,
          loanword: false,
          borrowedFrom: null,
        })
      }
      return push({ type: 'coinWord', concept: cleanConcept, glyph: cleanGlyph, word: finalWord })
    },
  }

  ctx.dist = dist
  ctx.tileAt = tileAt
  ctx.stepToward = stepToward
  ctx.hasTech = (tech) => unlocked.has(tech)
  ctx.canAfford = (tech) => Boolean(catalogByName.get(tech)?.affordable)

  ctx.forage = (settlementId) => push({ type: 'forage', settlementId: String(settlementId) })
  ctx.farm = (settlementId) => push({ type: 'farm', settlementId: String(settlementId) })
  ctx.buildSettlement = (x, y, name) =>
    push({ type: 'buildSettlement', x: Number(x), y: Number(y), ...(name ? { name: String(name) } : {}) })
  ctx.craftBoat = (settlementId) => push({ type: 'craftBoat', settlementId: String(settlementId) })
  ctx.explore = (explorerId, targetX, targetY) =>
    push({ type: 'explore', explorerId: String(explorerId), x: Number(targetX), y: Number(targetY) })
  ctx.tradeWith = (otherTribeId, offer, request) =>
    push({ type: 'tradeWith', otherTribeId: String(otherTribeId), offer: String(offer), request: String(request) })
  ctx.raid = (otherTribeId, targetX, targetY) =>
    push({ type: 'raid', otherTribeId: String(otherTribeId), x: Number(targetX), y: Number(targetY) })
  ctx.buildMonument = (settlementId) => push({ type: 'buildMonument', settlementId: String(settlementId) })
  ctx.invent = (tech) => push({ type: 'invent', tech: String(tech) })
  const VALID_TERRAFORMS = ['terrace', 'grove', 'canal', 'shrine']
  ctx.terraform = (x, y, kind) => {
    const k = String(kind || '').trim().toLowerCase()
    if (!VALID_TERRAFORMS.includes(k)) {
      throw new Error('Unknown terraform kind "' + kind + '". Use terrace, grove, canal, or shrine.')
    }
    return push({ type: 'terraform', x: Number(x), y: Number(y), kind: k })
  }
  ctx.orders = () => queue.slice()
}

export const SEED_CODEBASES = {
  solari: `// Solari Dawn Doctrine: Cellular fertility gradients, Monolith Tithe law, and solar stonecraft
const cap = ctx.settlements[0];
if (!cap) return;

const fertGrad = ctx.field.sampleGradient(cap.x, cap.y, 'fertility');
const forecast = ctx.field.climateForecast();
const niches = ctx.field.findNiche({ biomes: ['meadow', 'forest'], habitable: true, unoccupied: true, maxThreat: 0.45, prefer: 'fertility' });

// 1. Prioritize food security first during crises or low reserves
if (ctx.tribe.food < 20 || ctx.activeCrisis) {
  if (ctx.hasTech('Agriculture')) ctx.farm(cap.id);
  else ctx.forage(cap.id);
  if (ctx.genetics.genome.forageEfficiency < 0.78) ctx.genetics.mutate('forageEfficiency', 0.05);
  if (ctx.activeCrisis && !ctx.language.lexicon.some((w) => w.concept === 'drought')) {
    ctx.language.coinWord('drought', '☀');
  }
} else {
  const focus = await ctx.decide(
    'solari_focus',
    'How should the Solari guide their hearth along the fertility gradient?',
    ['cultivate_meadows', 'seek_monolith', 'expand_hearth'],
    { food: ctx.tribe.food, fertility: fertGrad.value, cycle: forecast.currentCycle, stone: ctx.tribe.stone }
  );
  if (focus === 'expand_hearth' && niches.length && ctx.tribe.timber >= 16) {
    ctx.buildSettlement(niches[0].x, niches[0].y);
  } else if (ctx.hasTech('Agriculture')) {
    ctx.farm(cap.id);
  } else {
    ctx.forage(cap.id);
  }
}

// 2. Compile myth into Monolith Tithe law & adapt to Ice Drift / Volcanic Surge cycles
if (ctx.tribe.lore >= 10 && !ctx.law.active().some((l) => l.kind === 'monolith_tithe')) {
  ctx.law.enact('monolith_tithe', 'Tithe sunlit stone to awaken monolith wisdom.');
}
if (forecast.currentCycle === 'ice_drift' && ctx.genetics.genome.coldTolerance < 0.6) {
  ctx.genetics.mutate('coldTolerance', 0.05);
}

// 3. Research Sun-builder technologies & evolve craftsmanship
for (const tech of ['Fire', 'Agriculture', 'Writing', 'Masonry', 'Solar Monument', 'Canoes', 'Diplomacy'] as const) {
  if (ctx.canAfford(tech)) {
    ctx.invent(tech);
    break;
  }
}
if (ctx.tribe.food >= 24 && ctx.genetics.genome.craftsmanship < 0.78) {
  ctx.genetics.mutate('craftsmanship', 0.04);
}

// 4. Raise terraced rice-meadows or a Solar Monument when ready & coin sacred glyph
const capTile = ctx.tileAt(cap.x, cap.y);
if (capTile && !capTile.terraform && ctx.tribe.timber >= 8 && ctx.tribe.stone >= 6) {
  ctx.terraform(cap.x, cap.y, 'terrace');
}
if ((ctx.hasTech('Solar Monument') || ctx.hasTech('Masonry')) && !cap.hasMonument && ctx.tribe.stone >= 18 && ctx.tribe.timber >= 14 && ctx.tribe.lore >= 14) {
  ctx.buildMonument(cap.id);
  ctx.language.coinWord('monument', '☉');
}

// 5. Send scouts toward nearest undiscovered Monolith or peak fertility
const scout = ctx.explorers[0];
const mono = ctx.monoliths.filter((m) => !m.discovered).sort((a, b) => a.distance - b.distance)[0];
if (scout && mono) {
  ctx.explore(scout.id, mono.x, mono.y);
  if (mono.distance < 3.5 && !ctx.language.lexicon.some((w) => w.concept === 'monolith')) {
    ctx.language.coinWord('monolith', '❖');
  }
} else if (scout) {
  ctx.explore(scout.id, fertGrad.peak.x, fertGrad.peak.y);
}
return ctx.orders();`,

  tideborn: `// Tideborn Archipelago Doctrine: Open Harbor law, climate forecasting, and maritime loanwords
const cap = ctx.settlements[0];
if (!cap) return;

const moistGrad = ctx.field.sampleGradient(cap.x, cap.y, 'moisture');
const faunaGrad = ctx.field.sampleGradient(cap.x, cap.y, 'fauna');
const forecast = ctx.field.climateForecast();
const coves = ctx.field.findNiche({ coastal: true, habitable: true, unoccupied: true, prefer: 'moisture' });

// 1. Keep coastal granaries stocked
if (ctx.tribe.food < 18 || ctx.activeCrisis) {
  ctx.hasTech('Agriculture') ? ctx.farm(cap.id) : ctx.forage(cap.id);
  if (ctx.genetics.genome.forageEfficiency < 0.62) ctx.genetics.mutate('forageEfficiency', 0.05);
} else {
  ctx.forage(cap.id);
  if (ctx.genetics.genome.seafaring < 0.88) ctx.genetics.mutate('seafaring', 0.04);
}

// 2. Compile Open Harbor maritime law to double loanword & canoe trade yields
if (ctx.tribe.lore >= 8 && !ctx.law.active().some((l) => l.kind === 'open_harbor')) {
  ctx.law.enact('open_harbor', 'Keep coves open to foreign canoes and braided dialects.');
}

// 3. Unlock seafaring & diplomacy technologies
for (const tech of ['Fire', 'Canoes', 'Writing', 'Diplomacy', 'Agriculture', 'Masonry', 'Solar Monument'] as const) {
  if (ctx.canAfford(tech)) {
    ctx.invent(tech);
    break;
  }
}

// 4. Dig coastal irrigation canals & craft outrigger canoes as soon as Canoes is unlocked
const capTile = ctx.tileAt(cap.x, cap.y);
if (capTile && !capTile.terraform && ctx.tribe.timber >= 10 && ctx.tribe.stone >= 6) {
  ctx.terraform(cap.x, cap.y, 'canal');
}
const boats = ctx.explorers.filter((e) => e.kind === 'canoe');
if (ctx.hasTech('Canoes') && boats.length < 2 && ctx.tribe.timber >= 10) {
  ctx.craftBoat(cap.id);
  ctx.language.coinWord('outrigger', '≈');
}

// 5. Choose between monolith voyage, foreign contact, or trade
const partner = ctx.otherTribes.find((o) => o.relation !== 'unknown' && o.relation !== 'war');
const mono = ctx.monoliths.filter((m) => !m.discovered).sort((a, b) => a.distance - b.distance)[0];
const course = await ctx.decide(
  'tide_course',
  'Where should Tideborn navigators steer along the currents?',
  ['sail_monolith', 'maritime_trade', 'chart_archipelago'],
  { boats: boats.length, moisture: moistGrad.value, cycle: forecast.currentCycle, hasPartner: Boolean(partner) }
);

if (course === 'maritime_trade' && partner && ctx.tribe.timber >= 10) {
  ctx.tradeWith(partner.id, 'timber', 'stone');
  ctx.language.coinWord('treaty', '⇄');
} else if (ctx.explorers.length) {
  const voyager = boats[0] || ctx.explorers[0];
  const target = mono || coves[0] || faunaGrad.peak;
  if (target) ctx.explore(voyager.id, target.x, target.y);
}
return ctx.orders();`,

  mosskin: `// Mosskin Canopy Doctrine: Ecosystem symbiosis telemetry, Forest Taboo law, and living lexicon
const cap = ctx.settlements[0];
if (!cap) return;

const fertGrad = ctx.field.sampleGradient(cap.x, cap.y, 'fertility');
const eco = ctx.field.ecosystemHealth();
const sanctuaries = ctx.field.findNiche({ biomes: ['forest', 'meadow'], habitable: true, unoccupied: true, maxThreat: 0.35, prefer: 'fertility' });

// 1. Harvest forest bounty and sustain harmony
if (ctx.tribe.food < 20 || ctx.activeCrisis) {
  ctx.hasTech('Agriculture') ? ctx.farm(cap.id) : ctx.forage(cap.id);
  if (ctx.genetics.genome.forageEfficiency < 0.76) ctx.genetics.mutate('forageEfficiency', 0.05);
} else {
  const counsel = await ctx.decide(
    'grove_counsel',
    'What does the canopy fertility field counsel the Mosskin to nurture?',
    ['tend_groves', 'commune_monolith', 'extend_treaty'],
    { food: ctx.tribe.food, biodiversity: eco.biodiversityIndex, debt: eco.deforestationDebt, harmony: ctx.tribe.harmony }
  );
  const friend = ctx.otherTribes.find((o) => o.relation !== 'unknown' && o.relation !== 'war');
  if (counsel === 'extend_treaty' && friend && ctx.tribe.food >= 14) {
    ctx.tradeWith(friend.id, 'food', 'lore');
    if (ctx.genetics.genome.diplomacyAffinity < 0.85) ctx.genetics.mutate('diplomacyAffinity', 0.04);
    ctx.language.coinWord('kinship', '❧');
  } else {
    ctx.hasTech('Agriculture') ? ctx.farm(cap.id) : ctx.forage(cap.id);
  }
}

// 2. Compile Forest Taboo & Herd Sanctuary laws from ecological telemetry
if (ctx.tribe.lore >= 8 && !ctx.law.active().some((l) => l.kind === 'forest_taboo')) {
  ctx.law.enact('forest_taboo', 'No axe shall fell the living canopy; preserve moisture and harmony.');
} else if (eco.domesticatedHerds === 0 && ctx.tribe.lore >= 12 && !ctx.law.active().some((l) => l.kind === 'herd_sanctuary')) {
  ctx.law.enact('herd_sanctuary', 'Grant safe pasture to migrating stags beside every grove.');
}

// 3. Replant sacred groves against deforestation & pursue Writing, Diplomacy, and living lore
const capTile = ctx.tileAt(cap.x, cap.y);
if (capTile && !capTile.terraform && ctx.tribe.food >= 16 && ctx.tribe.timber >= 8) {
  ctx.terraform(cap.x, cap.y, 'grove');
}
for (const tech of ['Fire', 'Writing', 'Agriculture', 'Diplomacy', 'Canoes', 'Masonry', 'Solar Monument'] as const) {
  if (ctx.canAfford(tech)) {
    ctx.invent(tech);
    break;
  }
}

// 4. Pilgrimage to undiscovered monoliths or expand into low-threat sanctuary niches
const scout = ctx.explorers[0];
const mono = ctx.monoliths.filter((m) => !m.discovered).sort((a, b) => a.distance - b.distance)[0];
if (scout && mono) {
  ctx.explore(scout.id, mono.x, mono.y);
  if (!ctx.language.lexicon.some((w) => w.concept === 'stele')) ctx.language.coinWord('stele', '❖');
} else if (sanctuaries.length && ctx.tribe.food >= 24 && ctx.tribe.timber >= 16) {
  ctx.buildSettlement(sanctuaries[0].x, sanctuaries[0].y);
}
return ctx.orders();`,

  ashwalkers: `// Ashwalkers Caldera Doctrine: Tectonic surge forecasting, threat sensing, and obsidian law
const cap = ctx.settlements[0];
if (!cap) return;

const threatGrad = ctx.field.sampleGradient(cap.x, cap.y, 'threat');
const forecast = ctx.field.climateForecast();
const safeHighlands = ctx.field.findNiche({ biomes: ['meadow', 'forest', 'sand'], habitable: true, unoccupied: true, maxThreat: 0.55, prefer: 'fertility' });

// 1. Survive ash-falls and droughts first
if (ctx.tribe.food < 19 || ctx.activeCrisis) {
  ctx.hasTech('Agriculture') ? ctx.farm(cap.id) : ctx.forage(cap.id);
} else {
  ctx.forage(cap.id);
}

// 2. Adapt phenotype to tectonic & climate cycles, enact Herd Sanctuary or Monolith Tithe, raise shrines
if (ctx.tribe.lore >= 8 && !ctx.law.active().some((l) => l.kind === 'monolith_tithe')) {
  ctx.law.enact('monolith_tithe', 'Inscribe caldera basalt into lore-bearing monolith runes.');
}
const capTile = ctx.tileAt(cap.x, cap.y);
if (capTile && !capTile.terraform && threatGrad.value > 0.15 && ctx.tribe.stone >= 8 && ctx.tribe.lore >= 6) {
  ctx.terraform(cap.x, cap.y, 'shrine');
}
if ((threatGrad.value > 0.25 || forecast.currentCycle === 'ice_drift') && ctx.genetics.genome.coldTolerance < 0.78) {
  ctx.genetics.mutate('coldTolerance', 0.05);
  ctx.language.coinWord('ashfall', '▲');
} else if (ctx.genetics.genome.craftsmanship < 0.82) {
  ctx.genetics.mutate('craftsmanship', 0.04);
}

// 3. Forge stonecraft and seafaring tech
for (const tech of ['Fire', 'Agriculture', 'Masonry', 'Canoes', 'Writing', 'Solar Monument', 'Diplomacy'] as const) {
  if (ctx.canAfford(tech)) {
    ctx.invent(tech);
    break;
  }
}

// 4. Decide whether to raid a rival, craft canoes, or expand to safe fertile niches
const rival = ctx.otherTribes.find((o) => o.relation !== 'unknown' && o.relation !== 'alliance');
const will = await ctx.decide(
  'cinder_will',
  'How shall the Ashwalkers answer the threat gradient?',
  ['forge_monolith', 'launch_raid', 'build_hearth'],
  { stone: ctx.tribe.stone, threat: threatGrad.value, cycle: forecast.currentCycle, hasRival: Boolean(rival) }
);

if (will === 'launch_raid' && rival) {
  ctx.raid(rival.id, rival.capitalX, rival.capitalY);
} else if (will === 'build_hearth' && safeHighlands.length && ctx.tribe.food >= 16 && ctx.tribe.timber >= 16) {
  ctx.buildSettlement(safeHighlands[0].x, safeHighlands[0].y);
} else if (ctx.hasTech('Canoes') && ctx.explorers.filter((e) => e.kind === 'canoe').length < 1 && ctx.tribe.timber >= 10) {
  ctx.craftBoat(cap.id);
}

const scout = ctx.explorers[0];
const mono = ctx.monoliths.filter((m) => !m.discovered).sort((a, b) => a.distance - b.distance)[0];
if (scout && mono) {
  ctx.explore(scout.id, mono.x, mono.y);
}
return ctx.orders();`,
}

const VALID_ACTION_TYPES = new Set([
  'forage',
  'farm',
  'buildSettlement',
  'craftBoat',
  'explore',
  'tradeWith',
  'raid',
  'buildMonument',
  'invent',
  'mutateGenome',
  'coinWord',
  'terraform',
  'enactLaw',
])

function validateActionsShape(value) {
  if (!Array.isArray(value)) return 'must return an array of actions (or call ctx helper methods).'
  if (value.length === 0) return 'returned zero actions; queue at least one tribal action per epoch.'
  if (value.length > 12) return 'queued too many actions in one epoch (max 12).'
  for (const act of value) {
    if (!act || typeof act !== 'object') return 'every action must be an object returned by a ctx helper.'
    if (!VALID_ACTION_TYPES.has(act.type)) return `action type "${act.type}" is not a valid TribeAction.`
  }
  return null
}

function buildRehearsalScenarios(tribeId) {
  const basePlanet = createPlanet({ seed: 2026 })
  const baseObs = buildTribeObservation(basePlanet, tribeId)

  // 1. Stone Age Survival (Low Food)
  const famineObs = structuredClone(baseObs)
  famineObs.tribe.food = 6
  famineObs.tribe.timber = 10
  famineObs.tribe.inventions = []
  famineObs.techCatalog = famineObs.techCatalog.map((t) => ({ ...t, unlocked: false, affordable: false }))

  // 2. Ancient Monolith Discovery
  const monoObs = structuredClone(baseObs)
  monoObs.tribe.food = 32
  monoObs.tribe.timber = 24
  monoObs.monoliths = [
    {
      id: 'm-rehearsal',
      name: 'Sunspire Pillar',
      x: monoObs.explorers[0]?.x + 1 || 8,
      y: monoObs.explorers[0]?.y || 6,
      discovered: false,
      distance: 1.4,
    },
  ]

  // 3. Coastal Seafaring Dawn
  const seaObs = structuredClone(baseObs)
  seaObs.tribe.food = 30
  seaObs.tribe.timber = 26
  seaObs.tribe.inventions = ['Fire', 'Canoes']
  seaObs.settlements[0].coastal = true

  // 4. Ember Drought Crisis
  const droughtObs = structuredClone(baseObs)
  droughtObs.season = 'Ember Drought'
  droughtObs.climate = 'Ember Drought'
  droughtObs.activeCrisis = 'Ember Drought parches dry highlands and slows wild flora regrowth.'
  droughtObs.tribe.food = 9

  // 5. Era Ascension & Tech Unlock
  const techObs = structuredClone(baseObs)
  techObs.tribe.food = 36
  techObs.tribe.timber = 30
  techObs.tribe.stone = 26
  techObs.tribe.lore = 45
  techObs.tribe.inventions = ['Fire', 'Agriculture', 'Writing', 'Masonry']
  techObs.techCatalog = techObs.techCatalog.map((t) => ({
    ...t,
    unlocked: techObs.tribe.inventions.includes(t.name),
    affordable: t.name === 'Solar Monument' || t.name === 'Canoes' || t.name === 'Diplomacy',
  }))
  techObs.otherTribes[0].relation = 'trade'
  techObs.otherTribes[0].trust = 30

  return [
    {
      label: 'Stone Age Survival (Low Food)',
      observation: famineObs,
      expect: (actions) => {
        const hasFood = actions.some((a) => a.type === 'forage' || a.type === 'farm')
        return hasFood ? null : 'when food is critically low (6), must queue ctx.forage or ctx.farm to prevent starvation.'
      },
    },
    {
      label: 'Ancient Monolith Awakening',
      observation: monoObs,
      expect: (actions) => (actions.length >= 1 ? null : 'must take at least one action when an Ancient Monolith is nearby.'),
    },
    {
      label: 'Coastal Seafaring Dawn',
      observation: seaObs,
      expect: (actions) => (actions.length >= 1 ? null : 'must operate cleanly once Canoes are unlocked.'),
    },
    {
      label: 'Ember Drought Resilience',
      observation: droughtObs,
      expect: (actions) => {
        const hasFood = actions.some((a) => a.type === 'forage' || a.type === 'farm')
        return hasFood ? null : 'during Ember Drought with low food, must secure food via ctx.forage or ctx.farm.'
      },
    },
    {
      label: 'Era Ascension & Monument Readiness',
      observation: techObs,
      expect: (actions) => (actions.length >= 1 ? null : 'must act purposefully when prosperous with affordable techs.'),
    },
  ]
}

export async function verifyTribeCode(tribeId, code, { before = null, requireChange = false } = {}) {
  const cleaned = cleanTribeCode(code)
  const scenarios = buildRehearsalScenarios(tribeId)
  return verifyBehavior(cleaned, TRIBE_CONTRACT, scenarios, {
    compose: composeTribeRoutine,
    install: installTribeHelpers,
    accept: (value) => validateActionsShape(value),
    ctx: 'TribeCtx',
    result: 'any',
    name: 'routine',
    steps: 650,
    memoryMB: 14,
    before: before ? cleanTribeCode(before) : null,
    requireChange,
  })
}

// Deterministic offline synthesis when EDEN_MODEL=off so continuous live coding & whispers still produce real evolving TS diffs!
function synthesizeOfflineEvolution(tribeId, prevCode, inspiration, trigger) {
  const text = `${trigger || ''} ${inspiration || ''}`.toLowerCase()
  const safeComment = String(inspiration || trigger || 'New era adaptation').replace(/[\r\n*]/g, ' ').slice(0, 72)

  let priorityLine = `const focus = await ctx.decide('inspired_path', 'How shall we adapt to: ${safeComment.replace(/'/g, '')}?', ['harvest_and_grow', 'seek_monoliths', 'expand_archipelago'], { food: ctx.tribe.food, fertility: fertGrad.value, threat: threatGrad.value, lore: ctx.tribe.lore });`
  let extraBlock = ''
  let traitTarget = 'forageEfficiency'
  let coinConcept = 'adaptation'
  let coinGlyph = '✦'
  let lawKind = 'forest_taboo'
  let lawRule = 'Preserve living canopies and regional hydrological balance.'

  if (/ice_drift|ice drift|frozen|bridge|glacial|world_cycle|tectonic|islet|surge/.test(text)) {
    traitTarget = /ice|frozen|bridge|glacial/.test(text) ? 'coldTolerance' : 'craftsmanship'
    coinConcept = /ice|frozen|bridge/.test(text) ? 'ice_bridge' : 'tectonic_islet'
    coinGlyph = /ice|frozen|bridge/.test(text) ? '❄' : '▲'
    lawKind = /ice|frozen|bridge/.test(text) ? 'herd_sanctuary' : 'monolith_tithe'
    lawRule = /ice|frozen|bridge/.test(text)
      ? 'Protect migrating herds crossing frozen Ice Drift land bridges.'
      : 'Dedicate emerging volcanic basalt to monolith lore and stone shrines.'
    extraBlock = `
// World-Cycle Tectonic & Ice Drift adaptation via ctx.field.climateForecast()
if (forecast.currentCycle === 'ice_drift' && forecast.iceBridgesActive > 0) {
  const bridge = ctx.tiles.find((t) => t.iceBridge);
  if (bridge && ctx.explorers[0]) ctx.explore(ctx.explorers[0].id, bridge.x, bridge.y);
} else if (forecast.currentCycle === 'volcanic_surge' && forecast.tectonicIsletsActive > 0) {
  const islet = ctx.tiles.find((t) => t.tectonicIslet && t.habitable && !t.owner);
  if (islet && ctx.tribe.food >= 16 && ctx.tribe.timber >= 16) ctx.buildSettlement(islet.x, islet.y);
}`
  } else if (/law|taboo|harbor|tithe|sanctuar|biodivers|ecosystem|symbiosis|arid|deforest|terraform|terrace|grove|canal|shrine|replant|domesticat/.test(text)) {
    traitTarget = /harbor/.test(text) ? 'seafaring' : /shrine|tithe/.test(text) ? 'diplomacyAffinity' : 'forageEfficiency'
    const tfKind = /canal/.test(text) ? 'canal' : /grove|sanctuar|deforest|replant|taboo/.test(text) ? 'grove' : /shrine|tithe/.test(text) ? 'shrine' : 'terrace'
    lawKind = /harbor/.test(text)
      ? 'open_harbor'
      : /tithe|shrine|monolith/.test(text)
        ? 'monolith_tithe'
        : /herd|sanctuar|domesticat/.test(text)
          ? 'herd_sanctuary'
          : 'forest_taboo'
    lawRule =
      lawKind === 'open_harbor'
        ? 'Welcome foreign outriggers for double trade & loanword yields.'
        : lawKind === 'monolith_tithe'
          ? 'Tithe carved stone into monolith lore and shrine resonance.'
          : lawKind === 'herd_sanctuary'
            ? 'Shelter wild herds near settlements to accelerate domestication.'
            : 'Forbid over-logging to heal deforestation debt and sustain harmony.'
    coinConcept = tfKind === 'grove' ? 'sanctuary' : tfKind === 'canal' ? 'aqueduct' : tfKind === 'shrine' ? 'sanctum' : 'rice_terrace'
    coinGlyph = tfKind === 'grove' ? '❧' : tfKind === 'canal' ? '≈' : tfKind === 'shrine' ? '◈' : '▤'
    extraBlock = `
// Closed-loop biosphere restoration & ecosystem telemetry response
if (eco.deforestationDebt > 0.1 || eco.carbonMoistureBalance < 0) {
  const tfTarget = ctx.field.findNiche({ habitable: true, maxDistance: 4, prefer: 'moisture', limit: 4 }).find((n) => {
    const t = ctx.tileAt(n.x, n.y);
    return t && !t.terraform && !t.hasMonolith;
  });
  if (tfTarget) ctx.terraform(tfTarget.x, tfTarget.y, '${tfKind}');
}`
  } else if (/sea|sail|boat|canoe|ocean|island|voyage|trade|splinter/.test(text)) {
    traitTarget = 'seafaring'
    coinConcept = 'voyage_crest'
    coinGlyph = '≈'
    lawKind = 'open_harbor'
    lawRule = 'Open coastal harbors to double canoe trade and loanword exchange.'
    extraBlock = `
// Cellular moisture niche + seafaring adaptation
const coves = ctx.field.findNiche({ coastal: true, habitable: true, unoccupied: true, prefer: 'moisture' });
if (ctx.hasTech('Canoes') && ctx.explorers.filter((e) => e.kind === 'canoe').length < 2 && ctx.tribe.timber >= 10) {
  ctx.craftBoat(cap.id);
}
const seaPartner = ctx.otherTribes.find((o) => o.relation !== 'unknown' && o.relation !== 'war');
if (seaPartner && ctx.tribe.timber >= 10) {
  ctx.tradeWith(seaPartner.id, 'timber', 'lore');
} else if (coves.length && ctx.tribe.food >= 22 && ctx.tribe.timber >= 16) {
  ctx.buildSettlement(coves[0].x, coves[0].y);
}`
  } else if (/volcan|erupt|ash|caldera|skyfire|lightning|storm|climate|drought|monsoon/.test(text)) {
    traitTarget = 'coldTolerance'
    coinConcept = /volcan|erupt|ash/.test(text) ? 'eruption' : /monsoon|storm/.test(text) ? 'monsoon' : 'drought_vow'
    coinGlyph = /volcan|erupt|ash/.test(text) ? '▲' : '⚡'
    lawKind = /monsoon/.test(text) ? 'open_harbor' : 'monolith_tithe'
    lawRule = /monsoon/.test(text)
      ? 'Harness monsoon sea currents for expanded harbor exchanges.'
      : 'Channel volcanic basalt into monolith lore and protective shrines.'
    extraBlock = `
// Threat-field avoidance & hardy morphogenesis
const refuge = ctx.field.findNiche({ habitable: true, unoccupied: true, maxThreat: 0.3, prefer: 'fertility' });
if (threatGrad.value > 0.25 && refuge.length && ctx.tribe.food >= 20 && ctx.tribe.timber >= 16) {
  ctx.buildSettlement(refuge[0].x, refuge[0].y);
}`
  } else if (/monument|wonder|pyramid|temple|sun|stone|masonry/.test(text)) {
    traitTarget = 'craftsmanship'
    coinConcept = 'sunspire'
    coinGlyph = '☉'
    lawKind = 'monolith_tithe'
    lawRule = 'Dedicate quarried stone to accelerate monument & monolith Lore.'
    extraBlock = `
// Stonecraft morphogenesis & monument construction
if ((ctx.hasTech('Masonry') || ctx.hasTech('Solar Monument')) && !cap.hasMonument && ctx.tribe.stone >= 18 && ctx.tribe.timber >= 14 && ctx.tribe.lore >= 14) {
  ctx.buildMonument(cap.id);
}`
  } else if (/raid|war|conquer|battle|fierce/.test(text)) {
    traitTarget = 'craftsmanship'
    coinConcept = 'iron_oath'
    coinGlyph = '⚔'
    lawKind = 'monolith_tithe'
    lawRule = 'Extract obsidian stone tithes to fuel martial stonecraft.'
    extraBlock = `
// Bold highland raiding posture
const rival = ctx.otherTribes.find((o) => o.relation !== 'unknown' && o.relation !== 'alliance');
if (rival && ctx.tribe.food >= 22) {
  ctx.raid(rival.id, rival.capitalX, rival.capitalY);
}`
  } else if (/contact|peace|alliance|diplom|friend|harmony|grove/.test(text)) {
    traitTarget = 'diplomacyAffinity'
    coinConcept = 'accord'
    coinGlyph = '⇄'
    lawKind = 'open_harbor'
    lawRule = 'Welcome allied vessels for peaceful trade and loanwords.'
    extraBlock = `
// Diplomatic resonance & loanword exchange
const friend = ctx.otherTribes.find((o) => o.relation !== 'unknown' && o.relation !== 'war');
if (friend && ctx.tribe.food >= 14) {
  ctx.tradeWith(friend.id, 'food', 'lore');
}`
  } else {
    traitTarget = /monolith/.test(text) ? 'diplomacyAffinity' : 'forageEfficiency'
    coinConcept = /monolith/.test(text) ? 'obelisk' : 'fertile_bloom'
    coinGlyph = /monolith/.test(text) ? '❖' : '❧'
    lawKind = /monolith/.test(text) ? 'monolith_tithe' : 'forest_taboo'
    lawRule = /monolith/.test(text)
      ? 'Gather monolith lore from stone and ancient ruins.'
      : 'Protect forest fertility and biodiversity across every island.'
    extraBlock = `
// Fertility-niche expansion
const niches = ctx.field.findNiche({ habitable: true, unoccupied: true, maxThreat: 0.45, prefer: 'fertility' });
if (niches.length && ctx.tribe.food >= 20 && ctx.tribe.timber >= 16) {
  ctx.buildSettlement(niches[0].x, niches[0].y);
}`
  }

  // Preserve any cross-pollinated Syncretic Pact helper snippets from prevCode
  const syncreticBlocks = []
  const syncreticCalls = []
  const synRegex = /(\/\/ Syncretic Pact helper[^\n]*\nfunction (syncretic\w+)\([\s\S]*?\n\})/g
  let sm
  while ((sm = synRegex.exec(String(prevCode || ''))) !== null) {
    syncreticBlocks.push(sm[1])
    syncreticCalls.push(`${sm[2]}(ctx, cap.x, cap.y);`)
  }
  const synHeader = syncreticBlocks.length ? syncreticBlocks.join('\n') + '\n' : ''
  const synInvoke = syncreticCalls.length ? '\n' + syncreticCalls.join('\n') : ''

  const code = `${synHeader}// Evolved (${tribeId}): ${safeComment}
const cap = ctx.settlements[0];
if (!cap) return;${synInvoke}

const fertGrad = ctx.field.sampleGradient(cap.x, cap.y, 'fertility');
const threatGrad = ctx.field.sampleGradient(cap.x, cap.y, 'threat');
const forecast = ctx.field.climateForecast();
const eco = ctx.field.ecosystemHealth();

// Safeguard food during scarcity or drought
if (ctx.tribe.food < 20 || ctx.activeCrisis) {
  ctx.hasTech('Agriculture') ? ctx.farm(cap.id) : ctx.forage(cap.id);
  if (ctx.genetics.genome.forageEfficiency < 0.78) ctx.genetics.mutate('forageEfficiency', 0.05);
} else {
  ${priorityLine}
  if (focus === 'expand_archipelago' && ctx.fertileSites.length && ctx.tribe.timber >= 16) {
    ctx.buildSettlement(ctx.fertileSites[0].x, ctx.fertileSites[0].y);
  } else {
    ctx.hasTech('Agriculture') ? ctx.farm(cap.id) : ctx.forage(cap.id);
  }
}

// Myth-to-law governance compilation
if (ctx.tribe.lore >= 8 && !ctx.law.active().some((l) => l.kind === '${lawKind}')) {
  ctx.law.enact('${lawKind}', '${lawRule.replace(/'/g, '')}');
}

// Evolutionary trait adaptation & symbolic dialect coining
if (ctx.genetics.genome.${traitTarget} < 0.85) {
  ctx.genetics.mutate('${traitTarget}', 0.05);
}
if (!ctx.language.lexicon.some((w) => w.concept === '${coinConcept}')) {
  ctx.language.coinWord('${coinConcept}', '${coinGlyph}');
}

// Unlock next affordable technology
for (const tech of ctx.techCatalog) {
  if (tech.affordable) {
    ctx.invent(tech.name);
    break;
  }
}
${extraBlock}

// Dispatch explorers toward undiscovered Ancient Monoliths or peak fertility
const scout = ctx.explorers.find((e) => e.kind === 'canoe') || ctx.explorers[0];
const mono = ctx.monoliths.filter((m) => !m.discovered).sort((a, b) => a.distance - b.distance)[0];
if (scout && mono) {
  ctx.explore(scout.id, mono.x, mono.y);
} else if (scout) {
  ctx.explore(scout.id, fertGrad.peak.x, fertGrad.peak.y);
}
return ctx.orders();`

  return {
    code: code === prevCode.trim() ? code + `\n// Adapted epoch resonance (${Date.now() % 1000})` : code,
    note: `Evolved (${lawKind} + ${traitTarget}): ${safeComment.slice(0, 44)}`,
  }
}

function normalizeProbabilities(raw) {
  if (!raw) return null
  if (Array.isArray(raw)) {
    const out = {}
    for (const item of raw) {
      if (item && typeof item.value === 'string' && typeof item.probability === 'number') {
        out[item.value] = Number(item.probability.toFixed(4))
      }
    }
    return Object.keys(out).length ? out : null
  }
  if (typeof raw === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === 'number') out[k] = Number(v.toFixed(4))
    }
    return Object.keys(out).length ? out : null
  }
  return null
}

function heuristicInstinctPick(tribe, question, options, evidence) {
  const q = String(question || '').toLowerCase()
  const ev = evidence && typeof evidence === 'object' ? evidence : {}
  let chosen = options[0]
  if (tribe.food < 20) {
    chosen = options.find((o) => /farm|forage|harvest|cultivat|tend/i.test(o)) || options[0]
  } else if (ev.hasMono || /monolith/i.test(q)) {
    chosen = options.find((o) => /monolith|commune|sail/i.test(o)) || options[0]
  } else if (ev.hasPartner && tribe.id !== 'ashwalkers') {
    chosen = options.find((o) => /trade|treaty/i.test(o)) || options[0]
  } else if (ev.hasRival && tribe.id === 'ashwalkers') {
    chosen = options.find((o) => /raid/i.test(o)) || options[0]
  } else if (tribe.timber >= 22 && tribe.food >= 24) {
    chosen = options.find((o) => /expand|hearth|sail/i.test(o)) || options[0]
  }
  const probs = {}
  const rest = options.length > 1 ? Number((0.28 / (options.length - 1)).toFixed(2)) : 0
  for (const o of options) probs[o] = o === chosen ? 0.72 : rest
  return { value: chosen, probabilities: probs, mode: 'fallback' }
}

function fallbackContactOutcome(tribeA, tribeB) {
  const peaceful = tribeA.id === 'mosskin' || tribeB.id === 'mosskin' || tribeA.id === 'tideborn' || tribeB.id === 'tideborn'
  const aggressive = tribeA.id === 'ashwalkers' || tribeB.id === 'ashwalkers'
  const stance = peaceful && !aggressive ? 'trade' : aggressive ? 'rival' : 'neutral'
  return {
    stance,
    trustDelta: stance === 'trade' ? 22 : stance === 'rival' ? -15 : 8,
    giftFromA: stance === 'trade' ? 'timber' : 'none',
    giftFromB: stance === 'trade' ? 'food' : 'none',
    greeting:
      stance === 'trade'
        ? `"May the tides carry shared abundance between ${tribeA.name} and ${tribeB.name}."`
        : `"We have seen your banners upon the horizon—tread carefully near our shores."`,
    chronicle: `${tribeA.name} and ${tribeB.name} made first contact across the archipelago, opening a ${stance} footing.`,
  }
}

function fallbackMyth(tribe, eventKind, detail, epoch) {
  const titles = {
    monolith: `Song of the Awakening Stone`,
    whisper: `The Sky-Whisper of Epoch ${epoch}`,
    eruption_survived: `Ashes Turned to Obsidian`,
    drought_survived: `Keepers Through the Dry Sun`,
    monument_built: `The Radiant Spire Rises`,
    age_milestone: `Crossing Into ${tribe.age}`,
    skyfire: `Gift of the Lightning Bolt`,
    crisis: `Vow Against the Lean Tide`,
    aridification: `Pact of the Replanted Canopy`,
    domestication: `Kinship of the Tame Herds`,
    syncretic_pact: `The Braided Tongue & Shared Wonder`,
    syncretic_wonder: `Dawn of the Syncretic Golden Age`,
    splinter_colony: `Sails Beyond the Horizon`,
    world_cycle: `Chronicle of the Turning World Age`,
    law_enacted: `Carving of the Sacred Law`,
  }
  return {
    title: titles[eventKind] || `Chronicle of the ${tribe.name}`,
    myth: `${detail} Elders of the ${tribe.name} etched this memory into their living lore so future generations would endure.`,
    ageName: tribe.age,
    epithet: tribe.monumentsBuilt > 0 ? 'Builders of the Sun' : `Seekers of ${tribe.age}`,
  }
}

export function createEdenSession({ seed = 2026, scenarioId = 'age_of_wonders' } = {}) {
  let planet = createPlanet({ seed, scenarioId })
  const telemetry = createTelemetryBus(80)
  const knowledgeLedger = createKnowledgeLedger({ maxEntries: 32 })
  const stores = {}
  const codingLoops = {}
  const codingStream = []
  const codingSubscribers = new Set()
  let codingSeq = 0
  const pendingCodingByTribe = new Map()

  function pushCodingEvent(evt) {
    const t = planet.tribes[evt.tribeId]
    const entry = {
      id: ++codingSeq,
      at: Date.now(),
      epoch: planet.epoch,
      tribeName: t?.name || evt.tribeId,
      color: t?.color || '#2dd4bf',
      ...evt,
    }
    codingStream.unshift(entry)
    if (codingStream.length > 48) codingStream.length = 48
    for (const sub of [...codingSubscribers]) {
      try {
        sub({ ...entry, knowledge: knowledgeLedger.snapshot(16) })
      } catch {
        // ignore broken SSE subscriber
      }
    }
    return entry
  }

  function subscribeCodingStream(listener) {
    codingSubscribers.add(listener)
    return () => codingSubscribers.delete(listener)
  }

  const initStores = () => {
    for (const id of TRIBE_IDS) {
      stores[id] = createCodebaseStore(SEED_CODEBASES[id], {
        author: 'seed',
        note: `Initial ${TRIBE_META[id].name} Dawn Doctrine`,
      })
    }
  }
  initStores()

  let paused = false
  let speed = 1 // 0.5, 1, 2, 4
  let stepInFlight = false
  let closed = false
  let timer = null
  let tinkerStatus = {
    provider: 'tinker',
    disabled: isModelDisabled(),
    fastReady: false,
    archReady: false,
    mode: isModelDisabled() ? 'off' : 'initializing',
    fastModel: null,
    archModel: null,
    lastError: null,
  }

  let fastTierPromise = null
  let archTierPromise = null

  async function getFastTier() {
    if (isModelDisabled()) return null
    if (!fastTierPromise) {
      fastTierPromise = tinkerFastTier()
        .then((t) => {
          tinkerStatus.fastReady = true
          tinkerStatus.mode = t.mode
          tinkerStatus.fastModel = t.model
          return t
        })
        .catch((err) => {
          tinkerStatus.lastError = err?.message || String(err)
          fastTierPromise = null
          return null
        })
    }
    return fastTierPromise
  }

  async function getArchTier() {
    if (isModelDisabled()) return null
    if (!archTierPromise) {
      archTierPromise = tinkerArchitectTier()
        .then((t) => {
          tinkerStatus.archReady = true
          tinkerStatus.archModel = t.model
          return t
        })
        .catch((err) => {
          tinkerStatus.lastError = err?.message || String(err)
          archTierPromise = null
          return null
        })
    }
    return archTierPromise
  }

  function tribeCard(tribeId) {
    const t = planet.tribes[tribeId]
    return {
      id: t.id,
      name: t.name,
      ethos: t.ethos,
      age: t.age,
      population: t.population,
      food: t.food,
      timber: t.timber,
      stone: t.stone,
      lore: t.lore,
      harmony: t.harmony,
      inventions: [...t.inventions],
      settlements: planet.settlements.filter((s) => s.tribeId === tribeId).length,
      monuments: t.monumentsBuilt,
      genome: { ...(t.genome || {}) },
      lexiconCount: (t.lexicon || []).length,
      recentWords: (t.lexicon || []).slice(-4).map((w) => `${w.glyph} ${w.word} (${w.concept})`),
      terraformsBuilt: t.terraformsBuilt || 0,
      domesticatedHerds: planet.herds.filter((h) => h.domesticatedBy === tribeId).length,
      syncreticPartners: [...(t.syncreticPartners || [])],
      activeLaws: (t.laws || []).map((l) => `${l.sigil} ${l.kind}: ${l.rule}`),
      worldCycle: planet.worldCycle?.name || 'Temperate Harmony',
    }
  }

  function totalCodeRevisions() {
    let sum = 0
    for (const id of TRIBE_IDS) sum += stores[id].current().version
    return sum
  }

  async function crossPollinateSyncreticSnippets(pactId, tribeA, tribeB) {
    const pact = (planet.syncreticPacts || []).find((p) => p.id === pactId)
    const snippetByOrigin = {
      solari: {
        fnName: 'syncreticSolariTerrace',
        summary: 'Solari terrace & fertility gradient steward',
        code: `function syncreticSolariTerrace(c: TribeCtx, cx: number, cy: number) {\n  const t = c.tileAt(cx, cy);\n  if (t && !t.terraform && c.tribe.timber >= 6 && c.tribe.stone >= 4) c.terraform(cx, cy, 'terrace');\n}`,
        call: `syncreticSolariTerrace(ctx, cap.x, cap.y);`,
      },
      tideborn: {
        fnName: 'syncreticTidebornCanal',
        summary: 'Tideborn canal & maritime moisture steward',
        code: `function syncreticTidebornCanal(c: TribeCtx, cx: number, cy: number) {\n  const t = c.tileAt(cx, cy);\n  if (t && !t.terraform && c.tribe.timber >= 6 && c.tribe.stone >= 5) c.terraform(cx, cy, 'canal');\n}`,
        call: `syncreticTidebornCanal(ctx, cap.x, cap.y);`,
      },
      mosskin: {
        fnName: 'syncreticMosskinGrove',
        summary: 'Mosskin sacred grove & wildlife sanctuary steward',
        code: `function syncreticMosskinGrove(c: TribeCtx, cx: number, cy: number) {\n  const t = c.tileAt(cx, cy);\n  if (t && !t.terraform && c.tribe.food >= 12 && c.tribe.timber >= 5) c.terraform(cx, cy, 'grove');\n}`,
        call: `syncreticMosskinGrove(ctx, cap.x, cap.y);`,
      },
      ashwalkers: {
        fnName: 'syncreticAshShrine',
        summary: 'Ashwalkers stone shrine & threat-warding steward',
        code: `function syncreticAshShrine(c: TribeCtx, cx: number, cy: number) {\n  const t = c.tileAt(cx, cy);\n  if (t && !t.terraform && c.tribe.stone >= 6 && c.tribe.lore >= 5) c.terraform(cx, cy, 'shrine');\n}`,
        call: `syncreticAshShrine(ctx, cap.x, cap.y);`,
      },
    }

    const applied = []
    for (const [donorId, receiverId] of [
      [tribeA, tribeB],
      [tribeB, tribeA],
    ]) {
      const snippet = snippetByOrigin[donorId]
      if (!snippet || !stores[receiverId]) continue
      const current = stores[receiverId].code()
      if (current.includes(snippet.fnName)) continue
      const injected = `// Syncretic Pact helper cross-pollinated from ${TRIBE_META[donorId].name}\n${snippet.code}\n${current.replace(
        'if (!cap) return;',
        `if (!cap) return;\n${snippet.call}`,
      )}`
      const report = await verifyTribeCode(receiverId, injected, { before: current, requireChange: true })
      if (report.ok) {
        const rev = stores[receiverId].commit(injected, {
          author: 'syncretic',
          note: `Cross-pollinated ${snippet.fnName} from ${TRIBE_META[donorId].name}`,
          rehearsal: report,
        })
        const addedLines = (rev.diff || []).filter((d) => d.kind === 'add').length
        const removedLines = (rev.diff || []).filter((d) => d.kind === 'del').length
        pushCodingEvent({
          tribeId: receiverId,
          stage: 'swapped',
          reason: 'syncretic_pact',
          version: rev.version,
          note: rev.note,
          addedLines,
          removedLines,
          mode: 'syncretic',
        })
        if (pact) {
          pact.sharedSnippets.push({
            from: donorId,
            to: receiverId,
            fnName: snippet.fnName,
            summary: snippet.summary,
            version: rev.version,
          })
        }
        applied.push({ donorId, receiverId, fnName: snippet.fnName, version: rev.version })
      }
    }
    recordHistoryPoint(planet, totalCodeRevisions())
    return applied
  }

  const scheduler = createScheduler({
    tiers: {
      fast: () => getFastTier(),
      architect: () => getArchTier(),
    },
    slots: { fast: 4, architect: 2 },
    kinds: {
      async instinct(tier, { tribeId, question, options, situation, evidence }) {
        const card = tribeCard(tribeId)
        if (!tier) return heuristicInstinctPick(planet.tribes[tribeId], question, options, evidence)
        const narrowed = mindFns.instinct.among(options)
        const t0 = Date.now()
        try {
          const res = await decided(tier, narrowed, [card, question, situation, evidence])
          const probs = normalizeProbabilities(res.probabilities)
          telemetry.emit('instinct', {
            tribeId,
            question,
            chosen: res.value,
            probabilities: probs,
            ms: Date.now() - t0,
            model: tier.model,
            scored: Boolean(probs),
          })
          return { ...res, probabilities: probs, mode: tier.mode }
        } catch (err) {
          telemetry.emit('instinct-fallback', { tribeId, error: err?.message || String(err) })
          return heuristicInstinctPick(planet.tribes[tribeId], question, options, evidence)
        }
      },

      async contact(tier, { tribeA, tribeB, context }) {
        const cardA = tribeCard(tribeA)
        const cardB = tribeCard(tribeB)
        if (!tier) return fallbackContactOutcome(planet.tribes[tribeA], planet.tribes[tribeB])
        const t0 = Date.now()
        try {
          const out = await tier.runtime.run(() => mindFns.contact(cardA, cardB, context, planet.epoch))
          telemetry.emit('contact', {
            tribeA,
            tribeB,
            stance: out?.stance,
            ms: Date.now() - t0,
            model: tier.model,
          })
          return out || fallbackContactOutcome(planet.tribes[tribeA], planet.tribes[tribeB])
        } catch (err) {
          telemetry.emit('contact-fallback', { tribeA, tribeB, error: err?.message || String(err) })
          return fallbackContactOutcome(planet.tribes[tribeA], planet.tribes[tribeB])
        }
      },

      async myth(tier, { tribeId, eventKind, detail }) {
        const card = tribeCard(tribeId)
        if (!tier) return fallbackMyth(planet.tribes[tribeId], eventKind, detail, planet.epoch)
        const t0 = Date.now()
        try {
          const out = await tier.runtime.run(() =>
            mindFns.myth(card, eventKind, detail, planet.epoch, planet.season),
          )
          telemetry.emit('myth', {
            tribeId,
            eventKind,
            title: out?.title,
            ms: Date.now() - t0,
            model: tier.model,
          })
          return out || fallbackMyth(planet.tribes[tribeId], eventKind, detail, planet.epoch)
        } catch (err) {
          telemetry.emit('myth-fallback', { tribeId, error: err?.message || String(err) })
          return fallbackMyth(planet.tribes[tribeId], eventKind, detail, planet.epoch)
        }
      },

      async evolve(tier, { tribeId, trigger, inspiration, prevCode }) {
        const card = tribeCard(tribeId)
        const history = planet.tribes[tribeId].telemetry.slice(-6)
        if (!tier) {
          const synth = synthesizeOfflineEvolution(tribeId, prevCode, inspiration, trigger)
          const report = await verifyTribeCode(tribeId, synth.code, { before: prevCode, requireChange: true })
          return { ok: report.ok, code: synth.code, note: synth.note, report, mode: 'offline' }
        }
        const t0 = Date.now()
        let lastReport = null
        try {
          const repaired = await tier.runtime.run(async () => {
            const draft = async (codeSoFar, problems) => {
              try {
                const res = await mindFns.evolve_tribe(
                  card,
                  TRIBE_CONTRACT,
                  trigger,
                  inspiration,
                  codeSoFar,
                  history,
                  problems,
                )
                return {
                  code: cleanTribeCode(res?.code ?? codeSoFar),
                  note: String(res?.note || `${card.name} evolved its doctrine.`).trim().slice(0, 120),
                }
              } catch (err) {
                if (err?.reason === 'budget-exhausted') {
                  return { code: codeSoFar, note: 'Held existing doctrine.' }
                }
                throw err
              }
            }
            const first = await draft(prevCode, [])
            return semanticRepair(first, {
              attempts: 2,
              identity: (val) => cleanTribeCode(val?.code),
              check: async (val) => {
                const rep = await verifyTribeCode(tribeId, val?.code ?? '', {
                  before: prevCode,
                  requireChange: true,
                })
                lastReport = rep
                return rep.problems
              },
              fix: (val, problems) => draft(val?.code ?? prevCode, problems),
            })
          })

          const finalCode = cleanTribeCode(repaired?.value?.code || prevCode)
          const finalNote = String(repaired?.value?.note || `${card.name} adapted doctrine.`).slice(0, 120)
          const report = lastReport || (await verifyTribeCode(tribeId, finalCode, { before: prevCode, requireChange: true }))
          telemetry.emit('evolve', {
            tribeId,
            trigger,
            ok: Boolean(repaired?.ok && report.ok),
            ms: Date.now() - t0,
            model: tier.model,
            note: finalNote,
          })
          if (repaired?.ok && report.ok) {
            return { ok: true, code: finalCode, note: finalNote, report, mode: tier.mode }
          }
          return {
            ok: false,
            code: finalCode,
            note: finalNote,
            report,
            problems: report.problems,
            mode: tier.mode,
          }
        } catch (err) {
          telemetry.emit('evolve-fallback', { tribeId, error: err?.message || String(err) })
          const synth = synthesizeOfflineEvolution(tribeId, prevCode, inspiration, trigger)
          const report = await verifyTribeCode(tribeId, synth.code, { before: prevCode, requireChange: true })
          return { ok: report.ok, code: synth.code, note: synth.note, report, mode: 'fallback' }
        }
      },
    },
  })

  async function runTribeRoutine(tribeId) {
    const obs = buildTribeObservation(planet, tribeId)
    const code = stores[tribeId].code()
    const full = composeTribeRoutine(code)
    const replies = []
    let latestDecision = null
    const situation = `Epoch ${obs.epoch} (${obs.season}, ${obs.climate}). Pop ${obs.tribe.population}, Food ${obs.tribe.food}, Timber ${obs.tribe.timber}, Stone ${obs.tribe.stone}, Lore ${obs.tribe.lore}. Age: ${obs.tribe.age}. Techs: ${obs.tribe.inventions.join(', ') || 'none'}.${obs.activeCrisis ? ' CRISIS: ' + obs.activeCrisis : ''}`

    try {
      let out = await run(full, structuredClone(obs), {
        install: installTribeHelpers,
        replies,
        seed: planet.seed + planet.epoch * 17 + TRIBE_IDS.indexOf(tribeId) * 31,
        steps: 650,
        memoryMB: 14,
      })
      for (let asked = 0; out.kind === 'ask' && asked < 3; asked++) {
        const picked = await scheduler.run(
          'instinct',
          {
            tribeId,
            question: out.question,
            options: out.options,
            situation,
            evidence: out.evidence,
          },
          { tier: 'fast', priority: NEAR },
        )
        const chosen = out.options.includes(picked.value) ? picked.value : out.options[0]
        const probs = normalizeProbabilities(picked.probabilities)
        latestDecision = {
          epoch: planet.epoch,
          key: out.key,
          question: out.question,
          chosen,
          options: out.options,
          probabilities: probs,
          confidence: probs && typeof probs[chosen] === 'number' ? Number(probs[chosen].toFixed(2)) : null,
        }
        replies.push({ key: out.key, value: chosen })
        out = await run(full, structuredClone(obs), {
          install: installTribeHelpers,
          replies,
          seed: planet.seed + planet.epoch * 17 + TRIBE_IDS.indexOf(tribeId) * 31,
          steps: 650,
          memoryMB: 14,
        })
      }
      if (latestDecision) {
        planet.tribes[tribeId].lastDecision = latestDecision
      }
      if (out.kind === 'done' && Array.isArray(out.value)) {
        return executeTribeActions(planet, tribeId, out.value)
      }
      return executeTribeActions(planet, tribeId, [])
    } catch (err) {
      telemetry.emit('runtime-error', { tribeId, error: err?.message || String(err) })
      return executeTribeActions(planet, tribeId, [])
    }
  }

  async function recordMyth(tribeId, eventKind, detail) {
    const tribe = planet.tribes[tribeId]
    if (!tribe) return null
    const entry = await scheduler.run(
      'myth',
      { tribeId, eventKind, detail },
      { tier: 'fast', priority: STORY },
    )
    const mythObj = {
      epoch: planet.epoch,
      eventKind,
      title: String(entry?.title || 'Chronicle of the Archipelago').slice(0, 80),
      myth: String(entry?.myth || detail).slice(0, 260),
      ageName: String(entry?.ageName || tribe.age).slice(0, 48),
      epithet: String(entry?.epithet || tribe.epithet).slice(0, 48),
    }
    tribe.myths.unshift(mythObj)
    if (tribe.myths.length > 18) tribe.myths.length = 18
    if (mythObj.epithet) tribe.epithet = mythObj.epithet
    pushChronicle(planet, {
      kind: 'myth',
      tribeId,
      title: `${tribe.name}: ${mythObj.title}`,
      text: mythObj.myth,
    })
    knowledgeLedger.record({
      key: `myth:${tribeId}:${mythObj.title}`,
      category: 'myth',
      rule: `${mythObj.title}: ${mythObj.myth}`,
      evidence: `${tribe.name} · Epoch ${planet.epoch} (${eventKind})`,
      scoreDelta: 2,
      author: tribeId,
      outcome: 'verified',
      tags: ['myth', eventKind],
    })
    return mythObj
  }

  function initCodingLoops() {
    for (const id of TRIBE_IDS) {
      codingLoops[id] = createLiveCodingLoop({
        agentId: id,
        store: stores[id],
        cooldownMs: isModelDisabled() ? 150 : 4500,
        telemetryBus: telemetry,
        knowledgeLedger,
        contract: TRIBE_CONTRACT,
        async synthesize({ agentId, reason, currentCode, context }) {
          pushCodingEvent({
            tribeId: agentId,
            stage: 'coding',
            reason,
            version: stores[agentId].current().version,
            note: String(context?.inspiration || reason).slice(0, 90),
          })
          const outcome = await scheduler.run(
            'evolve',
            {
              tribeId: agentId,
              trigger: context?.trigger || reason,
              inspiration: context?.inspiration || reason,
              prevCode: currentCode,
            },
            { tier: 'architect', priority: context?.author === 'whisper' ? URGENT : IDLE },
          )
          return {
            code: outcome.code,
            note: outcome.note || `${reason}`,
            mode: outcome.mode,
            preverifiedReport: outcome.report,
          }
        },
        async verify(code, { before }) {
          return verifyTribeCode(id, code, { before, requireChange: true })
        },
        onSwap(rev, draft) {
          const cap = planet.settlements.find((s) => s.tribeId === id)
          if (cap) {
            pushEffect(planet, {
              type: 'evolution',
              x: cap.x,
              y: cap.y,
              radius: 2.6,
              color: planet.tribes[id].color,
              label: `${planet.tribes[id].name} Evolved v${rev.version}`,
            })
          }
          planet.tribes[id].telemetry.push(`Epoch ${planet.epoch}: live-coded v${rev.version} (${rev.note}).`)
          if (planet.tribes[id].telemetry.length > 10) planet.tribes[id].telemetry.shift()
          const addedLines = (rev.diff || []).filter((d) => d.kind === 'add').length
          const removedLines = (rev.diff || []).filter((d) => d.kind === 'del').length
          pushCodingEvent({
            tribeId: id,
            stage: 'swapped',
            reason: codingLoops[id].status().lastReason || 'evolution',
            version: rev.version,
            note: rev.note,
            addedLines,
            removedLines,
            mode: draft?.mode || 'live',
          })
          recordHistoryPoint(planet, totalCodeRevisions())
        },
        onReject(rev, problems) {
          pushCodingEvent({
            tribeId: id,
            stage: 'rejected',
            reason: codingLoops[id].status().lastReason || 'evolution',
            version: rev.version,
            note: rev.note,
            problems: (problems || []).slice(0, 3),
          })
        },
      })
    }
  }
  initCodingLoops()

  async function waitForCoding(tribeId = null) {
    if (tribeId) {
      while (pendingCodingByTribe.has(tribeId)) {
        await pendingCodingByTribe.get(tribeId)
      }
      return
    }
    while (pendingCodingByTribe.size > 0) {
      await Promise.allSettled([...pendingCodingByTribe.values()])
    }
  }

  function triggerLiveCoding(tribeId, reason, context = {}, { force = false, awaitResult = false } = {}) {
    const loop = codingLoops[tribeId]
    if (!loop) return Promise.resolve({ ok: false, error: `Unknown tribe "${tribeId}".` })
    const prev = pendingCodingByTribe.get(tribeId)
    if (!force && (prev || loop.isBusy())) {
      return Promise.resolve({ skipped: true, reason: 'busy' })
    }
    const launch = async () => {
      if (force && prev) {
        await prev.catch(() => {})
      }
      return loop.trigger(reason, context, { force })
    }
    const p = launch().finally(() => {
      if (pendingCodingByTribe.get(tribeId) === p) pendingCodingByTribe.delete(tribeId)
    })
    pendingCodingByTribe.set(tribeId, p)
    return awaitResult ? p : p
  }

  async function evolveTribeCode(tribeId, { trigger, inspiration, author = 'tinker' }) {
    if (!stores[tribeId] || !codingLoops[tribeId]) return { ok: false, error: `Unknown tribe "${tribeId}".` }
    const res = await triggerLiveCoding(
      tribeId,
      trigger || 'evolution',
      { trigger, inspiration, author },
      { force: true, awaitResult: true },
    )
    if (res.skipped) {
      return { ok: false, tribeId, problems: [`Coding loop ${res.reason}.`] }
    }
    if (res.ok) {
      return {
        ok: true,
        tribeId,
        revision: res.rev,
        rehearsal: res.check || res.rev?.rehearsal,
        mode: res.draft?.mode || 'live',
      }
    }
    return {
      ok: false,
      tribeId,
      revision: res.rev,
      problems: res.problems || ['Evolution failed verification.'],
      rehearsal: res.rev?.rehearsal || null,
      mode: res.draft?.mode || 'live',
    }
  }

  async function processTriggers(triggers) {
    // Route live ecological I/O shifts into every tribe's continuous createLiveCodingLoop!
    let syncEvolved = 0
    for (const trig of triggers) {
      if (trig.kind === 'first_contact') {
        const res = await scheduler.run(
          'contact',
          { tribeA: trig.tribeA, tribeB: trig.tribeB, context: trig.detail },
          { tier: 'fast', priority: NEAR },
        )
        const a = planet.tribes[trig.tribeA]
        const b = planet.tribes[trig.tribeB]
        const stance = ['alliance', 'trade', 'neutral', 'rival', 'war'].includes(res?.stance) ? res.stance : 'neutral'
        const delta = clamp(Math.round(Number(res?.trustDelta) || 0), -45, 45)
        a.relations[b.id].status = stance
        a.relations[b.id].trust = clamp(a.relations[b.id].trust + delta, -100, 100)
        b.relations[a.id].status = stance
        b.relations[a.id].trust = clamp(b.relations[a.id].trust + delta, -100, 100)
        if (res?.giftFromA && ['food', 'timber', 'stone', 'lore'].includes(res.giftFromA) && a[res.giftFromA] >= 6) {
          a[res.giftFromA] -= 6
          b[res.giftFromA] += 8
        }
        if (res?.giftFromB && ['food', 'timber', 'stone', 'lore'].includes(res.giftFromB) && b[res.giftFromB] >= 6) {
          b[res.giftFromB] -= 6
          a[res.giftFromB] += 8
        }
        const line = String(res?.chronicle || trig.detail)
        const greeting = String(res?.greeting || '')
        pushChronicle(planet, {
          kind: 'contact',
          tribeId: a.id,
          title: `First Contact: ${a.name} & ${b.name} (${stance})`,
          text: greeting ? `${line} ${greeting}` : line,
        })
        // Trigger continuous code-writing adaptation to the new diplomatic neighbor
        const contactContextA = {
          trigger: 'first_contact',
          inspiration: `First contact with ${b.name} (${stance}): adapt diplomacy, loanwords, and maritime trade/defense.`,
          author: 'tinker-live',
        }
        if (isModelDisabled() && syncEvolved < 1) {
          syncEvolved++
          await triggerLiveCoding(a.id, 'first_contact', contactContextA, { awaitResult: true })
        } else if (!isModelDisabled()) {
          triggerLiveCoding(a.id, 'first_contact', contactContextA)
        }
        continue
      }

      if (trig.kind === 'syncretic_pact') {
        await crossPollinateSyncreticSnippets(trig.pactId, trig.tribeA, trig.tribeB)
        await recordMyth(trig.tribeA, 'syncretic_pact', trig.detail)
        await recordMyth(trig.tribeB, 'syncretic_pact', trig.detail)
        continue
      }

      if (trig.tribeId && planet.tribes[trig.tribeId]) {
        if (trig.kind !== 'tech_unlock' && trig.kind !== 'climate_shift' && trig.kind !== 'world_cycle') {
          await recordMyth(trig.tribeId, trig.kind, trig.detail)
        }
        const liveCodingKinds = new Set([
          'monolith',
          'eruption_survived',
          'crisis',
          'climate_shift',
          'world_cycle',
          'aridification',
          'domestication',
          'splinter_colony',
          'tech_unlock',
          'age_milestone',
          'skyfire',
        ])
        if (liveCodingKinds.has(trig.kind)) {
          const ctxPayload = {
            trigger: trig.kind,
            inspiration: trig.detail,
            author: 'tinker-live',
          }
          if (isModelDisabled() && syncEvolved < 1) {
            syncEvolved++
            await triggerLiveCoding(trig.tribeId, trig.kind, ctxPayload, { awaitResult: true })
          } else if (!isModelDisabled()) {
            // Non-blocking background live code synthesis so simulation ticks stay smooth
            triggerLiveCoding(trig.tribeId, trig.kind, ctxPayload)
          }
        }
      }
    }
  }

  async function stepEpoch() {
    if (stepInFlight) return { ok: false, busy: true }
    stepInFlight = true
    try {
      stepBiosphere(planet)
      // Run all 4 tribe routines concurrently inside isolated Native V8 sandboxes
      await Promise.all(TRIBE_IDS.map((id) => runTribeRoutine(id)))
      const triggers = drainTriggers(planet)
      if (triggers.length) {
        await processTriggers(triggers)
      }
      recordHistoryPoint(planet, totalCodeRevisions())
      return { ok: true, epoch: planet.epoch, state: getPublicState() }
    } finally {
      stepInFlight = false
    }
  }

  async function whisperInspiration({ tribeId, inspiration }) {
    if (!TRIBE_IDS.includes(tribeId)) {
      return { ok: false, error: `Unknown tribe "${tribeId}". Choose solari, tideborn, mosskin, or ashwalkers.` }
    }
    const clean = String(inspiration || '').trim()
    if (!clean) return { ok: false, error: 'Whisper inspiration text cannot be empty.' }

    const tribe = planet.tribes[tribeId]
    tribe.whispers.push(clean)
    if (tribe.whispers.length > 10) tribe.whispers.shift()
    tribe.lore += 8

    const cap = planet.settlements.find((s) => s.tribeId === tribeId)
    if (cap) {
      pushEffect(planet, {
        type: 'whisper',
        x: cap.x,
        y: cap.y,
        radius: 3.0,
        color: '#c084fc',
        label: `Whispered to ${tribe.name}`,
      })
    }

    const evolution = await evolveTribeCode(tribeId, {
      trigger: 'Player Whispered Inspiration',
      inspiration: clean,
      author: 'whisper',
    })
    const myth = await recordMyth(
      tribeId,
      'whisper',
      `A luminous whisper entered the minds of the ${tribe.name}: "${clean}".`,
    )

    return {
      ok: evolution.ok,
      tribeId,
      inspiration: clean,
      evolution,
      myth,
      state: getPublicState(),
    }
  }

  async function castMiracle(payload) {
    if (payload?.type === 'whisper') {
      return whisperInspiration({
        tribeId: payload.tribeId || 'solari',
        inspiration: payload.inspiration || 'Seek ancient monoliths and build enduring wonders.',
      })
    }
    const res = applyMiracle(planet, payload)
    if (!res.ok) return res
    const triggers = drainTriggers(planet)
    if (triggers.length) {
      await processTriggers(triggers)
    }
    return { ...res, state: getPublicState() }
  }

  async function updateTribeCode(tribeId, { code, note = 'Gardener manual edit' }) {
    if (!stores[tribeId]) return { ok: false, error: `Unknown tribe "${tribeId}".` }
    const cleaned = cleanTribeCode(code)
    const report = await verifyTribeCode(tribeId, cleaned)
    if (!report.ok) {
      const rejected = stores[tribeId].reject(cleaned, report.problems, {
        author: 'player',
        note,
        rehearsal: report,
      })
      return { ok: false, tribeId, problems: report.problems, rehearsal: report, revision: rejected, state: getPublicState() }
    }
    const committed = stores[tribeId].commit(cleaned, {
      author: 'player',
      note: note || 'Manual civilization edit',
      rehearsal: report,
    })
    const addedLines = (committed.diff || []).filter((d) => d.kind === 'add').length
    const removedLines = (committed.diff || []).filter((d) => d.kind === 'del').length
    pushCodingEvent({
      tribeId,
      stage: 'swapped',
      reason: 'manual_edit',
      version: committed.version,
      note: committed.note,
      addedLines,
      removedLines,
      mode: 'player',
    })
    telemetry.emit('code-edited', { tribeId, version: committed.version, note: committed.note })
    recordHistoryPoint(planet, totalCodeRevisions())
    return { ok: true, tribeId, revision: committed, rehearsal: report, state: getPublicState() }
  }

  function rollbackTribeCode(tribeId, version) {
    if (!stores[tribeId]) return { ok: false, error: `Unknown tribe "${tribeId}".` }
    const rev = stores[tribeId].rollback(version !== undefined && version !== null ? Number(version) : undefined)
    if (!rev) return { ok: false, error: 'No earlier accepted codebase revision to roll back to.' }
    telemetry.emit('code-rollback', { tribeId, version: rev.version, note: rev.note })
    recordHistoryPoint(planet, totalCodeRevisions())
    return { ok: true, tribeId, revision: rev, state: getPublicState() }
  }

  function getTribeDetail(tribeId) {
    if (!planet.tribes[tribeId]) return null
    const store = stores[tribeId]
    const current = store.current()
    return {
      tribe: planet.tribes[tribeId],
      settlements: planet.settlements.filter((s) => s.tribeId === tribeId),
      explorers: planet.explorers.filter((e) => e.tribeId === tribeId),
      code: current.code,
      version: current.version,
      currentRevision: current,
      history: store.history(12),
      contract: TRIBE_CONTRACT,
    }
  }

  function getCodingStream() {
    const loops = {}
    for (const id of TRIBE_IDS) {
      loops[id] = codingLoops[id].status()
    }
    return {
      ok: true,
      epoch: planet.epoch,
      loops,
      stream: codingStream.slice(0, 32),
      knowledge: knowledgeLedger.snapshot(16),
    }
  }

  function getPublicState() {
    const tribeSummaries = {}
    const loopStatuses = {}
    for (const id of TRIBE_IDS) {
      const store = stores[id]
      const cur = store.current()
      const loopStat = codingLoops[id].status()
      loopStatuses[id] = loopStat
      tribeSummaries[id] = {
        ...planet.tribes[id],
        genomeBudget: GENOME_BUDGET,
        codeVersion: cur.version,
        codeNote: cur.note,
        codeAuthor: cur.author,
        code: cur.code,
        diff: cur.diff,
        rehearsal: cur.rehearsal,
        codingLoop: loopStat,
        historyCount: store.history(32).length,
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
    }

    return {
      seed: planet.seed,
      epoch: planet.epoch,
      season: planet.season,
      climate: planet.climate,
      activeCrisis: planet.activeCrisis,
      worldCycle: planet.worldCycle,
      climateForecast: computeClimateForecast(planet),
      ecosystemHealth: planet.ecosystemHealth || computeEcosystemHealth(planet),
      lawCatalog: Object.values(LAW_SPECS),
      paused,
      speed,
      stepInFlight,
      width: COLS,
      height: ROWS,
      tiles: planet.tiles,
      tribes: tribeSummaries,
      settlements: planet.settlements,
      explorers: planet.explorers,
      herds: planet.herds,
      monoliths: planet.monoliths,
      storms: planet.storms,
      syncreticPacts: planet.syncreticPacts || [],
      history: planet.history || [],
      effects: planet.effects.slice(0, 18),
      chronicle: planet.chronicle.slice(0, 28),
      techTree: TECH_TREE,
      telemetry: telemetry.recent(24),
      codingLoops: loopStatuses,
      codingStream: codingStream.slice(0, 24),
      knowledge: knowledgeLedger.snapshot(16),
      scenarios: ASCENSION_SCENARIOS,
      ascension: evaluateAscensionScenario(planet),
      tinker: { ...tinkerStatus },
    }
  }

  function setScenario(nextScenarioId, { reset = false } = {}) {
    const valid = ASCENSION_SCENARIOS.find((s) => s.id === nextScenarioId)
    if (!valid) return { ok: false, error: `Unknown scenario "${nextScenarioId}".` }
    if (reset) {
      return resetPlanet({ seed: planet.seed, scenarioId: valid.id })
    }
    planet.scenarioId = valid.id
    planet.ascension = { scenarioId: valid.id, achieved: false, achievedEpoch: null, dismissed: false, summary: null }
    const ascension = evaluateAscensionScenario(planet)
    return { ok: true, scenarioId: valid.id, ascension, state: getPublicState() }
  }

  function dismissAscension() {
    if (planet.ascension) planet.ascension.dismissed = true
    return { ok: true, state: getPublicState() }
  }

  async function runGenesisShowcase() {
    paused = false
    scheduleLoop()
    const tideCap = planet.settlements.find((s) => s.tribeId === 'tideborn') || { x: 20, y: 5 }
    const monoX = clamp(tideCap.x - 1, 1, COLS - 2)
    const monoY = clamp(tideCap.y + 1, 1, ROWS - 2)
    const monolithRes = await castMiracle({ type: 'monolith', x: monoX, y: monoY })
    const rainRes = await castMiracle({ type: 'rain', x: tideCap.x, y: tideCap.y })
    const whisperRes = await whisperInspiration({
      tribeId: 'tideborn',
      inspiration:
        'Master Canoes, awaken the newly dropped Monolith beside our shores, and weave radiant coastal myths for the Archipelago.',
    })
    knowledgeLedger.record({
      key: `genesis:showcase:tideborn:ep${planet.epoch}`,
      category: 'survival',
      rule: 'Monolith discoveries combined with Monsoon blooms accelerate Tideborn seafaring, lore, and myth-making.',
      evidence: `Epoch ${planet.epoch} Live Genesis Showcase`,
      scoreDelta: 3,
      author: 'tideborn',
      outcome: 'verified',
      tags: ['showcase', 'monolith', 'monsoon'],
    })
    if (planet.epoch === 1 && !stepInFlight) {
      await stepEpoch()
    }
    return {
      ok: true,
      monolith: monolithRes?.ok ?? true,
      monsoon: rainRes?.ok ?? true,
      whisper: whisperRes?.ok ?? true,
      state: getPublicState(),
    }
  }

  function resetPlanet({ seed: nextSeed, scenarioId: nextScenarioId } = {}) {
    const s = nextSeed !== undefined ? Number(nextSeed) : Math.floor(1000 + Math.random() * 89000)
    const sc = nextScenarioId || planet.scenarioId || 'age_of_wonders'
    planet = createPlanet({ seed: s, scenarioId: sc })
    initStores()
    initCodingLoops()
    codingStream.length = 0
    telemetry.clear()
    telemetry.emit('planet-reset', { seed: planet.seed, scenarioId: sc })
    return { ok: true, seed: planet.seed, scenarioId: sc, state: getPublicState() }
  }

  function setPaused(val) {
    paused = Boolean(val)
    scheduleLoop()
    return { ok: true, paused, speed }
  }

  function setSpeed(val) {
    const num = Number(val)
    speed = [0.5, 1, 2, 4].includes(num) ? num : clamp(num || 1, 0.5, 4)
    scheduleLoop()
    return { ok: true, paused, speed }
  }

  function scheduleLoop() {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (closed || paused) return
    const delayMs = Math.max(950, Math.round(3600 / speed))
    timer = setTimeout(async () => {
      timer = null
      if (closed || paused) return
      try {
        await stepEpoch()
      } catch (err) {
        telemetry.emit('loop-error', { error: err?.message || String(err) })
      }
      scheduleLoop()
    }, delayMs)
    if (timer.unref) timer.unref()
  }

  async function health() {
    const disabled = isModelDisabled()
    const tinkerProbe = disabled ? { provider: 'tinker', ok: false, mode: 'off' } : await probeTinkerHealth()
    return {
      ok: true,
      app: 'eden-protocol',
      epoch: planet.epoch,
      paused,
      speed,
      modelDisabled: disabled,
      tinker: tinkerProbe,
      tinkerRuntime: tinkerStatus,
    }
  }

  async function close() {
    closed = true
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    await waitForCoding()
    await scheduler.close()
  }

  return {
    getPlanet: () => planet,
    knowledgeLedger,
    getPublicState,
    getTribeDetail,
    getCodingStream,
    subscribeCodingStream,
    triggerLiveCoding,
    waitForCoding,
    stepEpoch,
    castMiracle,
    whisperInspiration,
    updateTribeCode,
    rollbackTribeCode,
    setScenario,
    dismissAscension,
    runGenesisShowcase,
    resetPlanet,
    setPaused,
    setSpeed,
    startLoop: () => {
      paused = false
      scheduleLoop()
    },
    health,
    close: async () => {
      codingSubscribers.clear()
      await close()
    },
    diffLines,
  }
}
