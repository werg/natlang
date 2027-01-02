// Exact Living Biosphere & Civilization Engine for Eden Protocol (28x18 Archipelago).
// Deterministic seeded planet generation, 7 biomes, ocean currents, dynamic flora,
// migrating herbivore/predator herds, moving storms, volcanic eruptions, Ancient Monoliths,
// 4 autonomous tribes, 7-tech progression, and interactive God-Player Miracles.

export const COLS = 28
export const ROWS = 18

export const BIOMES = ['deep_ocean', 'shallows', 'sand', 'meadow', 'forest', 'mountain', 'volcano']

export const SEASONS = ['Spring Tide', 'Golden Sun', 'Monsoon Winds', 'Ember Drought']

export const TRIBE_IDS = ['solari', 'tideborn', 'mosskin', 'ashwalkers']

export const TRIBE_META = {
  solari: {
    id: 'solari',
    name: 'Solari',
    color: '#f5c249',
    accent: '#fef08a',
    ethos: 'Sun-cultivators and luminous stone builders who revere order, golden harvests, and towering Solar Monuments.',
    capitalName: 'Helios Hearth',
    settlementNames: ['Suncrest', 'Auroravale', 'Goldenspire', 'Dawnreach', 'Solstice'],
    quadrant: [0.28, 0.30],
  },
  tideborn: {
    id: 'tideborn',
    name: 'Tideborn',
    color: '#2dd4bf',
    accent: '#99f6e4',
    ethos: 'Curiosity-driven archipelago navigators, canoe builders, and sea traders who read ocean currents like scripture.',
    capitalName: 'Coralhaven',
    settlementNames: ['Driftport', 'Pearlshoal', 'Wavecrest', 'Sailsong', 'Azurecove'],
    quadrant: [0.73, 0.28],
  },
  mosskin: {
    id: 'mosskin',
    name: 'Mosskin',
    color: '#4ade80',
    accent: '#bbf7d0',
    ethos: 'Deep-canopy forest stewards, whisper-mystics, and monolith seekers who prize harmony, lore, and diplomacy.',
    capitalName: 'Sylvanroot',
    settlementNames: ['Fernhollow', 'Grovewatch', 'Dewshade', 'Bramblekeep', 'Loomglade'],
    quadrant: [0.27, 0.72],
  },
  ashwalkers: {
    id: 'ashwalkers',
    name: 'Ashwalkers',
    color: '#fb7185',
    accent: '#fecdd3',
    ethos: 'Fierce volcanic forge-smiths and bold highland pioneers hardened by cinder peaks, masonry, and daring raids.',
    capitalName: 'Cinderhold',
    settlementNames: ['Emberforge', 'Basaltcrag', 'Pyreholm', 'Obsidian Gate', 'Scorchpeak'],
    quadrant: [0.73, 0.72],
  },
}

export const TECH_TREE = [
  { name: 'Fire', requires: [], loreCost: 10, foodCost: 4, timberCost: 6, stoneCost: 0, summary: 'Tames flame for warmth, cooking, and crisis resilience.' },
  { name: 'Agriculture', requires: ['Fire'], loreCost: 16, foodCost: 6, timberCost: 10, stoneCost: 4, summary: 'Cultivates meadows for abundant harvests and population growth.' },
  { name: 'Canoes', requires: ['Fire'], loreCost: 16, foodCost: 4, timberCost: 14, stoneCost: 0, summary: 'Carves seagoing outrigger canoes to cross open oceans.' },
  { name: 'Writing', requires: ['Fire'], loreCost: 22, foodCost: 4, timberCost: 8, stoneCost: 6, summary: 'Inscribes myths and monolith runes, accelerating Lore.' },
  { name: 'Masonry', requires: ['Agriculture'], loreCost: 24, foodCost: 6, timberCost: 10, stoneCost: 14, summary: 'Raises enduring stone towns and defensive hearths.' },
  { name: 'Diplomacy', requires: ['Writing'], loreCost: 28, foodCost: 6, timberCost: 8, stoneCost: 6, summary: 'Codifies sea treaties, alliances, and prosperous trade.' },
  { name: 'Solar Monument', requires: ['Masonry', 'Writing'], loreCost: 38, foodCost: 10, timberCost: 16, stoneCost: 20, summary: 'Constructs radiant wonders that usher in the Ascendant Era.' },
]

export const TECH_BY_NAME = Object.fromEntries(TECH_TREE.map((t) => [t.name, t]))

export const FIELD_LAYERS = ['fertility', 'moisture', 'temperature', 'fauna', 'threat']

export const TERRAFORM_KINDS = ['terrace', 'grove', 'canal', 'shrine']

export const TERRAFORM_SPECS = {
  terrace: {
    food: 0,
    timber: 4,
    stone: 3,
    lore: 0,
    floraBoost: 18,
    moistureBoost: 0.1,
    neighborMoisture: 0.035,
    fertilityBonus: 0.18,
    threatRelief: 0.04,
    label: 'Terraced Rice-Meadow',
  },
  grove: {
    food: 5,
    timber: 3,
    stone: 0,
    lore: 0,
    floraBoost: 24,
    moistureBoost: 0.11,
    neighborMoisture: 0.075,
    fertilityBonus: 0.15,
    threatRelief: 0.1,
    label: 'Sacred Grove',
  },
  canal: {
    food: 0,
    timber: 4,
    stone: 4,
    lore: 0,
    floraBoost: 12,
    moistureBoost: 0.22,
    neighborMoisture: 0.11,
    fertilityBonus: 0.14,
    threatRelief: 0.06,
    label: 'Irrigation Canal',
  },
  shrine: {
    food: 0,
    timber: 0,
    stone: 4,
    lore: 4,
    floraBoost: 6,
    moistureBoost: 0.03,
    neighborMoisture: 0.02,
    fertilityBonus: 0.06,
    threatRelief: 0.2,
    label: 'Stone Shrine',
  },
}

export const SHARED_WONDERS = {
  'solari+tideborn': 'Solar Tide Observatory',
  'mosskin+solari': 'Hanging Canopy Ziggurat',
  'ashwalkers+solari': 'Obsidian Sun Colossus',
  'mosskin+tideborn': 'Archipelago Great Library',
  'ashwalkers+tideborn': 'Basalt Harbor Lighthouse',
  'ashwalkers+mosskin': 'Root-and-Ember Sanctuary',
}

export const LAW_KINDS = ['forest_taboo', 'open_harbor', 'monolith_tithe', 'herd_sanctuary']

export const LAW_SPECS = {
  forest_taboo: {
    kind: 'forest_taboo',
    label: 'Forest Taboo',
    sigil: '❧',
    color: '#4ade80',
    loreCost: 4,
    defaultRule: 'Forbid clear-cutting sacred canopies; preserve forest moisture and harmony.',
    effect: 'Prevents over-logging aridification, halves flora drain, and raises harmony.',
  },
  open_harbor: {
    kind: 'open_harbor',
    label: 'Open Harbor',
    sigil: '⚓',
    color: '#2dd4bf',
    loreCost: 4,
    defaultRule: 'Welcome foreign outriggers into coastal coves to share tongues and cargo.',
    effect: 'Doubles canoe trade yields & loanword exchange and speeds maritime trust.',
  },
  monolith_tithe: {
    kind: 'monolith_tithe',
    label: 'Monolith Tithe',
    sigil: '❖',
    color: '#c084fc',
    loreCost: 4,
    defaultRule: 'Dedicate carved stone and shrine offerings to decode ancient monolith lore.',
    effect: 'Accelerates Lore from stone quarries, shrines, monoliths, and monuments.',
  },
  herd_sanctuary: {
    kind: 'herd_sanctuary',
    label: 'Herd Sanctuary',
    sigil: '❀',
    color: '#fbbf24',
    loreCost: 4,
    defaultRule: 'Shield migrating stags and aurochs near hearths so wild herds tame peacefully.',
    effect: 'Prevents hunting pressure, speeds domestication, and boosts pastoral food.',
  },
}

export const WORLD_CYCLES = [
  {
    id: 'temperate_equilibrium',
    name: 'Temperate Harmony',
    sigil: '☉',
    color: '#4ade80',
    duration: 8,
    tempOffset: 0.0,
    moistureOffset: 0.04,
    summary: 'Calm gyre currents and balanced rainfall nurture verdant island growth.',
  },
  {
    id: 'monsoon_age',
    name: 'Monsoon Age',
    sigil: '☔',
    color: '#38bdf8',
    duration: 8,
    tempOffset: -0.04,
    moistureOffset: 0.22,
    summary: 'Towering monsoon squalls drench the archipelago, surging fertility and storm currents.',
  },
  {
    id: 'volcanic_surge',
    name: 'Volcanic Tectonic Surge',
    sigil: '▲',
    color: '#fb7185',
    duration: 8,
    tempOffset: 0.14,
    moistureOffset: -0.06,
    summary: 'Tectonic magma lifts fresh volcanic islets from the deep and heats caldera peaks.',
  },
  {
    id: 'ice_drift',
    name: 'Ice Drift',
    sigil: '❄',
    color: '#93c5fd',
    duration: 8,
    tempOffset: -0.22,
    moistureOffset: -0.04,
    summary: 'Polar chill freezes coastal shallows into temporary Ice Drift land bridges between islands.',
  },
]

export const WORLD_CYCLE_BY_ID = Object.fromEntries(WORLD_CYCLES.map((c) => [c.id, c]))

export function hasTribeLaw(tribe, kind) {
  return Boolean(tribe && Array.isArray(tribe.laws) && tribe.laws.some((l) => l.kind === kind))
}

export function enactTribalLaw(planet, tribeId, kind, rule = '') {
  const tribe = planet.tribes[tribeId]
  if (!tribe) return { ok: false, error: `Unknown tribe "${tribeId}".` }
  const safeKind = String(kind || '').trim().toLowerCase()
  const spec = LAW_SPECS[safeKind]
  if (!spec) {
    return {
      ok: false,
      error: `Unknown law kind "${kind}". Use forest_taboo, open_harbor, monolith_tithe, or herd_sanctuary.`,
    }
  }
  if (!Array.isArray(tribe.laws)) tribe.laws = []
  const cleanRule = String(rule || spec.defaultRule).trim().slice(0, 140) || spec.defaultRule
  const existingIdx = tribe.laws.findIndex((l) => l.kind === safeKind)
  const mythSource = tribe.myths?.[0]?.title || `Oral Lore of ${tribe.name}`

  if (existingIdx >= 0) {
    const prev = tribe.laws[existingIdx]
    if (prev.rule === cleanRule) {
      return { ok: false, duplicate: true, law: prev }
    }
    prev.rule = cleanRule
    prev.epoch = planet.epoch
    prev.mythSource = mythSource
    return { ok: true, updated: true, law: prev }
  }

  if (tribe.lore < spec.loreCost) {
    return { ok: false, error: `Need ${spec.loreCost} Lore to compile ${spec.label} law.` }
  }
  tribe.lore -= spec.loreCost

  const law = {
    id: `law-${planet.nextId++}`,
    tribeId,
    kind: safeKind,
    label: spec.label,
    sigil: spec.sigil,
    color: spec.color,
    rule: cleanRule,
    effect: spec.effect,
    mythSource,
    epoch: planet.epoch,
  }
  tribe.laws.push(law)
  if (tribe.laws.length > 3) tribe.laws.shift()

  tribe.harmony = clamp(tribe.harmony + 4, 10, 100)
  tribe.telemetry.push(`Epoch ${planet.epoch}: compiled myth "${mythSource}" into law ${spec.label} (${spec.sigil}).`)
  if (tribe.telemetry.length > 10) tribe.telemetry.shift()

  const cap = planet.settlements.find((s) => s.tribeId === tribeId)
  if (cap) {
    pushEffect(planet, {
      type: 'law',
      x: cap.x,
      y: cap.y,
      radius: 2.3,
      color: spec.color,
      tribeId,
      sigil: spec.sigil,
      lawKind: safeKind,
      label: `${spec.sigil} ${spec.label} Enacted`,
    })
  }
  pushChronicle(planet, {
    kind: 'law',
    tribeId,
    title: `${tribe.name} Enacts ${spec.label} (${spec.sigil})`,
    text: `Compiled from "${mythSource}": ${cleanRule}`,
  })
  planet.ecosystemHealth = computeEcosystemHealth(planet)
  return { ok: true, updated: false, law }
}

export function computeClimateForecast(planet) {
  const wc = planet.worldCycle || {
    id: 'temperate_equilibrium',
    name: 'Temperate Harmony',
    sigil: '☉',
    color: '#4ade80',
    epochsRemaining: 8,
    phaseIndex: 0,
    nextId: 'monsoon_age',
    nextName: 'Monsoon Age',
    summary: WORLD_CYCLES[0].summary,
    iceBridgesCount: 0,
    tectonicIsletsCount: 0,
  }
  const advisories = {
    temperate_equilibrium:
      wc.epochsRemaining <= 2
        ? 'Monsoon Age approaches — fortify coastal terraces, canals, and harbors.'
        : 'Balanced climate favors settlement growth, domestication, and lexicon expansion.',
    monsoon_age:
      wc.epochsRemaining <= 2
        ? 'Volcanic Tectonic Surge imminent — raise stone shrines and prepare for new basalt islets.'
        : 'Heavy monsoon rains supercharge fertility and sea currents; expand trade and open harbors.',
    volcanic_surge:
      wc.epochsRemaining <= 2
        ? 'Ice Drift approaching — bolster coldTolerance and scout shallows for frozen land bridges.'
        : 'Emerging volcanic islets yield rich stone and new unclaimed shores amid elevated threat.',
    ice_drift:
      wc.epochsRemaining <= 2
        ? 'Ice bridges will soon thaw — finish overland crossings before Temperate Harmony returns.'
        : 'Frozen shallows form passable Ice Drift bridges connecting islands for overland scouts and herds.',
  }
  return {
    currentCycle: wc.id,
    cycleName: wc.name,
    sigil: wc.sigil,
    color: wc.color,
    season: planet.season,
    climate: planet.climate,
    epochsRemaining: wc.epochsRemaining,
    nextCycle: wc.nextId,
    nextCycleName: wc.nextName,
    tempOffset: Number((planet.globalTempOffset || 0).toFixed(3)),
    moistureOffset: Number((planet.globalMoistureOffset || 0).toFixed(3)),
    iceBridgesActive: planet.tiles.filter((t) => Boolean(t.iceBridge)).length,
    tectonicIsletsActive: planet.tiles.filter((t) => Boolean(t.tectonicIslet)).length,
    advisory: advisories[wc.id] || wc.summary,
  }
}

export function computeEcosystemHealth(planet, tribeId = null) {
  const landTiles = planet.tiles.filter((t) => !isWaterBiome(t.biome))
  const scopedTiles =
    tribeId && landTiles.some((t) => t.owner === tribeId)
      ? landTiles.filter((t) => t.owner === tribeId)
      : landTiles

  let floraSum = 0
  let moistSum = 0
  let deforestSum = 0
  let protectedCount = 0
  let volcanicCount = 0
  const biomeSet = new Set()

  for (const t of scopedTiles) {
    floraSum += t.flora || 0
    moistSum += t.moisture || 0
    deforestSum += t.deforestation || 0
    biomeSet.add(t.biome)
    if (t.biome === 'volcano') volcanicCount++
    const ownerHasTaboo = t.owner && hasTribeLaw(planet.tribes?.[t.owner], 'forest_taboo')
    if (t.terraform || ownerHasTaboo || (t.biome === 'forest' && t.flora >= 70 && (t.deforestation || 0) === 0)) {
      protectedCount++
    }
  }

  const tileDenom = Math.max(1, scopedTiles.length)
  const avgFlora = floraSum / tileDenom / 100
  const avgMoisture = moistSum / tileDenom
  const deforestationDebt = Number(clamp(deforestSum / tileDenom, 0, 1).toFixed(3))
  const sanctuaryCoverage = Number(clamp(protectedCount / tileDenom, 0, 1).toFixed(3))

  const speciesSet = new Set(planet.herds.map((h) => h.species))
  const herbivoreHerds = planet.herds.filter((h) => h.role === 'herbivore')
  const predatorHerds = planet.herds.filter((h) => h.role === 'predator')
  const domesticatedHerdsList = tribeId
    ? planet.herds.filter((h) => h.domesticatedBy === tribeId)
    : planet.herds.filter((h) => Boolean(h.domesticatedBy))
  const wildHerdsCount = planet.herds.filter((h) => !h.domesticatedBy).length
  const domesticatedStock = domesticatedHerdsList.reduce((acc, h) => acc + (h.size || 0), 0)
  const predatorPreyRatio = Number((predatorHerds.length / Math.max(1, herbivoreHerds.length)).toFixed(3))

  const biodiversityIndex = Number(
    clamp(
      (speciesSet.size / 5) * 0.36 +
        (biomeSet.size / 5) * 0.24 +
        avgFlora * 0.32 +
        sanctuaryCoverage * 0.16 -
        deforestationDebt * 0.35,
      0,
      1,
    ).toFixed(3),
  )

  const groveCanalCount = scopedTiles.filter((t) => t.terraform === 'grove' || t.terraform === 'canal' || t.terraform === 'terrace').length
  const carbonMoistureBalance = Number(
    clamp(
      (avgFlora - 0.38) * 1.1 +
        (avgMoisture - 0.48) * 0.9 +
        (groveCanalCount / tileDenom) * 0.8 -
        deforestationDebt * 1.3 -
        (volcanicCount / tileDenom) * 0.5 -
        Math.max(0, planet.globalTempOffset || 0) * 0.7,
      -1,
      1,
    ).toFixed(3),
  )

  const tabooCount = TRIBE_IDS.filter((id) => hasTribeLaw(planet.tribes?.[id], 'forest_taboo')).length
  const sanctuaryLawCount = TRIBE_IDS.filter((id) => hasTribeLaw(planet.tribes?.[id], 'herd_sanctuary')).length

  const symbiosisEdges = [
    {
      from: 'Canopy Flora',
      to: 'Herbivore Herds',
      relation: 'trophic_grazing',
      strength: Number(clamp(avgFlora * 0.7 + (herbivoreHerds.length / 12) * 0.3, 0, 1).toFixed(2)),
    },
    {
      from: 'Herbivore Herds',
      to: 'Apex Predators',
      relation: 'predator_prey',
      strength: Number(clamp(1 - Math.abs(predatorPreyRatio - 0.35), 0.1, 1).toFixed(2)),
    },
    {
      from: 'Sacred Groves & Canals',
      to: 'Regional Moisture',
      relation: 'hydrological_loop',
      strength: Number(clamp(sanctuaryCoverage * 0.65 + avgMoisture * 0.35, 0, 1).toFixed(2)),
    },
    {
      from: 'Pastoral Tribes',
      to: 'Domesticated Stock',
      relation: 'mutualism',
      strength: Number(clamp((domesticatedHerdsList.length * 0.25) + (sanctuaryLawCount * 0.15), 0, 1).toFixed(2)),
    },
    {
      from: 'Tribal Laws',
      to: 'Biosphere Equilibrium',
      relation: 'governance_feedback',
      strength: Number(clamp((tabooCount + sanctuaryLawCount) * 0.2 + (1 - deforestationDebt) * 0.4, 0, 1).toFixed(2)),
    },
  ]

  let status = 'balanced'
  if (biodiversityIndex >= 0.68 && deforestationDebt <= 0.12 && carbonMoistureBalance >= 0.05) status = 'thriving'
  else if (deforestationDebt >= 0.35 || biodiversityIndex < 0.35 || carbonMoistureBalance < -0.35) status = 'critical'
  else if (deforestationDebt >= 0.18 || carbonMoistureBalance < -0.1) status = 'stressed'

  return {
    biodiversityIndex,
    deforestationDebt,
    domesticatedStock,
    domesticatedHerds: domesticatedHerdsList.length,
    wildHerds: wildHerdsCount,
    predatorPreyRatio,
    carbonMoistureBalance,
    sanctuaryCoverage,
    symbiosisEdges,
    status,
  }
}

export function applyWorldCycleTransition(planet, forcedCycleId = null) {
  const rng = createRng(planet.seed * 73 + planet.epoch * 1301)
  const prevId = planet.worldCycle?.id || 'temperate_equilibrium'
  const prevIdx = Math.max(0, WORLD_CYCLES.findIndex((c) => c.id === prevId))
  const nextCycleObj = forcedCycleId
    ? WORLD_CYCLE_BY_ID[forcedCycleId] || WORLD_CYCLES[(prevIdx + 1) % WORLD_CYCLES.length]
    : WORLD_CYCLES[(prevIdx + 1) % WORLD_CYCLES.length]
  const nextIdx = WORLD_CYCLES.findIndex((c) => c.id === nextCycleObj.id)
  const followingObj = WORLD_CYCLES[(nextIdx + 1) % WORLD_CYCLES.length]

  // 1. Thaw existing Ice Drift bridges when leaving ice_drift
  if (prevId === 'ice_drift' && nextCycleObj.id !== 'ice_drift') {
    for (const tile of planet.tiles) {
      if (tile.iceBridge) tile.iceBridge = false
    }
    refreshTileFlags(planet)
    // Safely return any land band standing on a thawed shallows tile to nearest passable land
    for (const exp of planet.explorers) {
      if (exp.kind !== 'canoe') {
        const cur = getTile(planet, exp.x, exp.y)
        if (cur && !cur.passable) {
          const safe = planet.tiles
            .filter((t) => t.passable)
            .sort((a, b) => dist(a.x, a.y, exp.x, exp.y) - dist(b.x, b.y, exp.x, exp.y))[0]
          if (safe) {
            exp.x = safe.x
            exp.y = safe.y
          }
        }
      }
    }
    for (const herd of planet.herds) {
      if (herd.species !== 'Sea Turtle') {
        const cur = getTile(planet, herd.x, herd.y)
        if (cur && !cur.passable) {
          const safe = planet.tiles
            .filter((t) => t.passable)
            .sort((a, b) => dist(a.x, a.y, herd.x, herd.y) - dist(b.x, b.y, herd.x, herd.y))[0]
          if (safe) {
            herd.x = safe.x
            herd.y = safe.y
          }
        }
      }
    }
  }

  let raisedIslets = []
  let frozenCount = 0

  // 2. Apply topology-reshaping effects of the newly entered World Cycle
  if (nextCycleObj.id === 'ice_drift') {
    // Freeze shallows & inter-island narrow straits into shimmering passable Ice Drift land bridges
    for (const tile of planet.tiles) {
      if (tile.biome === 'shallows') {
        tile.iceBridge = true
        frozenCount++
      }
    }
    // Also freeze up to 10 deep-ocean strait tiles bridging between shallows/land so cross-island bridges visibly connect!
    const straitCandidates = planet.tiles.filter((t) => {
      if (t.biome !== 'deep_ocean' || t.x <= 1 || t.x >= COLS - 2 || t.y <= 1 || t.y >= ROWS - 2) return false
      let adjacentShallowOrLand = 0
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nb = getTile(planet, t.x + dx, t.y + dy)
        if (nb && (nb.biome === 'shallows' || !isWaterBiome(nb.biome))) adjacentShallowOrLand++
      }
      return adjacentShallowOrLand >= 2
    })
    for (const st of straitCandidates.slice(0, 12)) {
      st.iceBridge = true
      frozenCount++
    }
    refreshTileFlags(planet)
    pushEffect(planet, {
      type: 'ice_drift',
      x: Math.floor(COLS / 2),
      y: Math.floor(ROWS / 2),
      radius: 4.0,
      color: '#93c5fd',
      label: `❄ Ice Drift: ${frozenCount} Land Bridges Frozen`,
    })
    pushChronicle(planet, {
      kind: 'world_cycle',
      title: `World Age: Ice Drift Begins`,
      text: `A polar cold front froze ${frozenCount} coastal shallows and straits into shimmering Ice Drift land bridges across the archipelago!`,
    })
  } else if (nextCycleObj.id === 'volcanic_surge') {
    // Tectonic surge lifts 1-2 brand-new volcanic islets out of the open ocean!
    const oceanCandidates = planet.tiles.filter((t) => {
      if (!isWaterBiome(t.biome)) return false
      if (t.x < 3 || t.x > COLS - 4 || t.y < 3 || t.y > ROWS - 4) return false
      if (planet.settlements.some((s) => dist(s.x, s.y, t.x, t.y) < 3.5)) return false
      if (planet.monoliths.some((m) => dist(m.x, m.y, t.x, t.y) < 2.5)) return false
      if (t.tectonicIslet) return false
      return true
    })
    const pickCount = Math.min(2, oceanCandidates.length)
    for (let k = 0; k < pickCount; k++) {
      const idx = Math.floor(rng() * oceanCandidates.length)
      const core = oceanCandidates.splice(idx, 1)[0]
      if (!core) break
      if (raisedIslets.some((r) => dist(r.x, r.y, core.x, core.y) < 4.5)) continue
      core.elevation = 0.85
      core.temperature = 0.88
      core.volcanoHeat = 58
      core.flora = 8
      core.tectonicIslet = true
      core.plumeTimer = 8
      // Raise surrounding basalt/sand shore and shallow shoals
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nb = getTile(planet, core.x + dx, core.y + dy)
        if (nb && !nb.settlementId && !nb.monolithId && isWaterBiome(nb.biome)) {
          nb.elevation = Number(clamp(0.45 + rng() * 0.08, 0.44, 0.54).toFixed(3))
          nb.flora = 22
          nb.tectonicIslet = true
          nb.plumeTimer = 6
        }
      }
      raisedIslets.push({ x: core.x, y: core.y })
      pushEffect(planet, {
        type: 'tectonic_islet',
        x: core.x,
        y: core.y,
        radius: 3.2,
        color: '#fb7185',
        label: `▲ Volcanic Islet Emerged (${core.x},${core.y})`,
      })
    }
    // Heat existing volcanoes slightly
    for (const t of planet.tiles) {
      if (t.biome === 'volcano') t.volcanoHeat = clamp(t.volcanoHeat + 14, 0, 95)
    }
    refreshTileFlags(planet)
    pushChronicle(planet, {
      kind: 'world_cycle',
      title: `World Age: Volcanic Tectonic Surge`,
      text: `Deep magma surged beneath the seabed, lifting ${raisedIslets.length} steaming new volcanic islet${raisedIslets.length === 1 ? '' : 's'} at ${raisedIslets.map((r) => `(${r.x},${r.y})`).join(' & ')}!`,
    })
  } else if (nextCycleObj.id === 'monsoon_age') {
    // Supercharge monsoon storms & enrich moisture
    for (const st of planet.storms) {
      st.intensity = clamp(st.intensity + 0.22, 0.55, 1.0)
      st.radius = clamp(Number((st.radius + 0.5).toFixed(2)), 2.8, 4.4)
      st.rain = true
    }
    if (planet.storms.length < 4) {
      planet.storms.push({
        id: `w-${planet.nextId++}`,
        x: Math.floor(COLS * 0.5),
        y: Math.floor(ROWS * 0.5),
        vx: 0.65,
        vy: 0.18,
        radius: 3.6,
        intensity: 0.88,
        rain: true,
        lightning: true,
      })
    }
    pushEffect(planet, {
      type: 'monsoon_age',
      x: Math.floor(COLS / 2),
      y: Math.floor(ROWS / 2),
      radius: 4.0,
      color: '#38bdf8',
      label: `☔ Monsoon Age Arrives`,
    })
    pushChronicle(planet, {
      kind: 'world_cycle',
      title: `World Age: Monsoon Age`,
      text: `Cyclonic monsoon fronts sweep across the archipelago, drenching dry mesas and swelling ocean currents.`,
    })
  } else {
    pushChronicle(planet, {
      kind: 'world_cycle',
      title: `World Age: Temperate Harmony`,
      text: `Storms subside and frozen straits thaw as the archipelago enters a serene age of Temperate Harmony.`,
    })
  }

  planet.worldCycle = {
    id: nextCycleObj.id,
    name: nextCycleObj.name,
    sigil: nextCycleObj.sigil,
    color: nextCycleObj.color,
    startEpoch: planet.epoch,
    duration: nextCycleObj.duration,
    epochsRemaining: nextCycleObj.duration,
    phaseIndex: nextIdx,
    nextId: followingObj.id,
    nextName: followingObj.name,
    summary: nextCycleObj.summary,
    iceBridgesCount: planet.tiles.filter((t) => Boolean(t.iceBridge)).length,
    tectonicIsletsCount: planet.tiles.filter((t) => Boolean(t.tectonicIslet)).length,
  }

  // Apply cycle climate offsets immediately
  planet.globalTempOffset = Number(((planet.globalTempOffset || 0) * 0.35 + nextCycleObj.tempOffset).toFixed(3))
  planet.globalMoistureOffset = Number(((planet.globalMoistureOffset || 0) * 0.35 + nextCycleObj.moistureOffset).toFixed(3))

  refreshFieldLayers(planet)
  planet.ecosystemHealth = computeEcosystemHealth(planet)

  // Queue autonomous live-coding triggers so tribes adapt their TypeScript routines to the new World Age!
  if (nextCycleObj.id !== 'temperate_equilibrium') {
    for (const tribeId of TRIBE_IDS) {
      const tribe = planet.tribes[tribeId]
      if (!tribe) continue
      queueTrigger(planet, {
        kind: 'world_cycle',
        cycleId: nextCycleObj.id,
        tribeId,
        detail: `World Age shifted to ${nextCycleObj.name}: ${nextCycleObj.summary} Adapt via ctx.field.climateForecast(), ctx.field.ecosystemHealth(), and ctx.law.enact().`,
      })
    }
  }

  return {
    cycle: planet.worldCycle,
    raisedIslets,
    iceBridgesCount: planet.worldCycle.iceBridgesCount,
  }
}

export const GENOME_TRAITS = [
  'coldTolerance',
  'seafaring',
  'forageEfficiency',
  'craftsmanship',
  'diplomacyAffinity',
]

export const GENOME_BUDGET = 2.5
export const TRAIT_MIN = 0.05
export const TRAIT_MAX = 1.0
export const MAX_MUTATION_DELTA = 0.15

export const INITIAL_GENOMES = {
  solari: {
    coldTolerance: 0.35,
    seafaring: 0.35,
    forageEfficiency: 0.65,
    craftsmanship: 0.70,
    diplomacyAffinity: 0.45,
  },
  tideborn: {
    coldTolerance: 0.40,
    seafaring: 0.80,
    forageEfficiency: 0.45,
    craftsmanship: 0.35,
    diplomacyAffinity: 0.50,
  },
  mosskin: {
    coldTolerance: 0.45,
    seafaring: 0.30,
    forageEfficiency: 0.65,
    craftsmanship: 0.40,
    diplomacyAffinity: 0.70,
  },
  ashwalkers: {
    coldTolerance: 0.60,
    seafaring: 0.35,
    forageEfficiency: 0.45,
    craftsmanship: 0.75,
    diplomacyAffinity: 0.35,
  },
}

const DIALECT_PHONOLOGY = {
  solari: { onsets: ['hel', 'aur', 'sol', 'lum', 'rad', 'vel'], codas: ['or', 'ar', 'en', 'is', 'al', 'on'] },
  tideborn: { onsets: ['mar', 'kai', 'pel', 'cor', 'nal', 'vey'], codas: ['oa', 'ru', 'ai', 'in', 'ea', 'ul'] },
  mosskin: { onsets: ['syl', 'fer', 'bry', 'mos', 'lor', 'tha'], codas: ['va', 'en', 'il', 'om', 'ae', 'un'] },
  ashwalkers: { onsets: ['kar', 'pyr', 'bas', 'vul', 'cyn', 'tor'], codas: ['az', 'ok', 'ur', 'ek', 'ar', 'oth'] },
}

export const INITIAL_LEXICONS = {
  solari: [
    { word: 'hel-or', concept: 'sun', glyph: '☉', origin: 'solari', epoch: 1, loanword: false, borrowedFrom: null },
    { word: 'aur-en', concept: 'hearth', glyph: '⌂', origin: 'solari', epoch: 1, loanword: false, borrowedFrom: null },
  ],
  tideborn: [
    { word: 'mar-oa', concept: 'tide', glyph: '≈', origin: 'tideborn', epoch: 1, loanword: false, borrowedFrom: null },
    { word: 'kai-ru', concept: 'voyage', glyph: '⛵', origin: 'tideborn', epoch: 1, loanword: false, borrowedFrom: null },
  ],
  mosskin: [
    { word: 'syl-va', concept: 'canopy', glyph: '❖', origin: 'mosskin', epoch: 1, loanword: false, borrowedFrom: null },
    { word: 'lor-en', concept: 'harmony', glyph: '✦', origin: 'mosskin', epoch: 1, loanword: false, borrowedFrom: null },
  ],
  ashwalkers: [
    { word: 'kar-az', concept: 'caldera', glyph: '▲', origin: 'ashwalkers', epoch: 1, loanword: false, borrowedFrom: null },
    { word: 'pyr-ok', concept: 'ember', glyph: '⚡', origin: 'ashwalkers', epoch: 1, loanword: false, borrowedFrom: null },
  ],
}

export function synthesizeDialectWord(tribeId, concept) {
  const ph = DIALECT_PHONOLOGY[tribeId] || DIALECT_PHONOLOGY.solari
  const clean = String(concept || 'omen').toLowerCase().replace(/[^a-z0-9]/g, '') || 'omen'
  let h = 2166136261 >>> 0
  for (let i = 0; i < clean.length; i++) {
    h ^= clean.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  const onset = ph.onsets[h % ph.onsets.length]
  const coda = ph.codas[(h >>> 5) % ph.codas.length]
  return `${onset}-${coda}`
}

export function genomeSum(genome) {
  let s = 0
  for (const k of GENOME_TRAITS) s += Number(genome[k] || 0)
  return Number(s.toFixed(4))
}

export function normalizeGenome(genome, lockedTrait = null) {
  const g = {}
  for (const k of GENOME_TRAITS) {
    g[k] = clamp(Number(genome[k] ?? 0.5), TRAIT_MIN, TRAIT_MAX)
  }
  const others = GENOME_TRAITS.filter((k) => k !== lockedTrait)
  for (let pass = 0; pass < 8; pass++) {
    let total = 0
    for (const k of GENOME_TRAITS) total += g[k]
    const diff = GENOME_BUDGET - total
    if (Math.abs(diff) < 1e-4) break
    const adjustable = others.filter((k) => (diff > 0 ? g[k] < TRAIT_MAX - 1e-5 : g[k] > TRAIT_MIN + 1e-5))
    if (!adjustable.length) {
      if (lockedTrait) g[lockedTrait] = clamp(g[lockedTrait] + diff, TRAIT_MIN, TRAIT_MAX)
      break
    }
    const weights = adjustable.map((k) => (diff > 0 ? TRAIT_MAX - g[k] : g[k] - TRAIT_MIN))
    const weightSum = weights.reduce((a, b) => a + b, 0) || 1
    for (let i = 0; i < adjustable.length; i++) {
      const k = adjustable[i]
      g[k] = clamp(g[k] + diff * (weights[i] / weightSum), TRAIT_MIN, TRAIT_MAX)
    }
  }
  // Round to 3 decimals while guaranteeing sum <= GENOME_BUDGET
  let roundedSum = 0
  for (const k of GENOME_TRAITS) {
    g[k] = Number(g[k].toFixed(3))
    roundedSum += g[k]
  }
  if (roundedSum > GENOME_BUDGET) {
    const excess = Number((roundedSum - GENOME_BUDGET).toFixed(3))
    const donor = [...GENOME_TRAITS].sort((a, b) => g[b] - g[a])[0]
    g[donor] = Number(Math.max(TRAIT_MIN, g[donor] - excess).toFixed(3))
  }
  return g
}

export function mutateTribeGenome(tribe, trait, rawDelta, epoch = 1) {
  if (!GENOME_TRAITS.includes(trait)) {
    return { ok: false, error: `Unknown genome trait "${trait}".` }
  }
  const delta = clamp(Number(rawDelta) || 0, -MAX_MUTATION_DELTA, MAX_MUTATION_DELTA)
  if (Math.abs(delta) < 0.005) {
    return { ok: false, error: 'Mutation delta too small.' }
  }
  const prev = tribe.genome[trait]
  const nextRaw = { ...tribe.genome, [trait]: clamp(prev + delta, TRAIT_MIN, TRAIT_MAX) }
  const normalized = normalizeGenome(nextRaw, trait)
  const actualDelta = Number((normalized[trait] - prev).toFixed(3))
  tribe.genome = normalized
  tribe.genomeGeneration = (tribe.genomeGeneration || 1) + 1
  tribe.lastMutation = { trait, delta: actualDelta, epoch }
  return { ok: true, trait, delta: actualDelta, genome: normalized, sum: genomeSum(normalized) }
}

export function coinTribeWord(planet, tribeId, concept, glyph, customWord = null) {
  const tribe = planet.tribes[tribeId]
  if (!tribe) return { ok: false, error: `Unknown tribe "${tribeId}".` }
  const cleanConcept = String(concept || '').trim().toLowerCase().slice(0, 28)
  if (!cleanConcept) return { ok: false, error: 'Concept cannot be empty.' }
  const cleanGlyph = String(glyph || '✦').trim().slice(0, 4) || '✦'
  if (tribe.lexicon.some((e) => e.concept === cleanConcept)) {
    return { ok: false, duplicate: true, concept: cleanConcept }
  }
  const word = String(customWord || synthesizeDialectWord(tribeId, cleanConcept)).trim().slice(0, 24)
  const entry = {
    word,
    concept: cleanConcept,
    glyph: cleanGlyph,
    origin: tribeId,
    epoch: planet.epoch,
    loanword: false,
    borrowedFrom: null,
  }
  tribe.lexicon.push(entry)
  if (tribe.lexicon.length > 36) tribe.lexicon.shift()
  const loreBonus = tribe.inventions.includes('Writing') ? 5 : 3
  tribe.lore += loreBonus
  const cap = planet.settlements.find((s) => s.tribeId === tribeId)
  if (cap) {
    pushEffect(planet, {
      type: 'lexicon',
      x: cap.x,
      y: cap.y,
      radius: 1.8,
      color: tribe.accent || tribe.color,
      tribeId,
      glyph: cleanGlyph,
      word,
      concept: cleanConcept,
      label: `${cleanGlyph} ${word} (${cleanConcept})`,
    })
  }
  return { ok: true, entry, loreBonus }
}

export function exchangeLoanword(planet, donorId, receiverId) {
  const donor = planet.tribes[donorId]
  const receiver = planet.tribes[receiverId]
  if (!donor || !receiver || donorId === receiverId) return null
  const known = new Set(receiver.lexicon.map((e) => e.concept))
  const candidates = donor.lexicon.filter((e) => !known.has(e.concept))
  if (!candidates.length) return null
  const source = candidates[candidates.length - 1]
  const entry = {
    word: source.word,
    concept: source.concept,
    glyph: source.glyph,
    origin: source.origin,
    epoch: planet.epoch,
    loanword: true,
    borrowedFrom: donorId,
  }
  receiver.lexicon.push(entry)
  if (receiver.lexicon.length > 36) receiver.lexicon.shift()
  const diploBonus = Math.round(3 + (receiver.genome?.diplomacyAffinity || 0.5) * 4)
  receiver.lore += diploBonus
  const fromCap = planet.settlements.find((s) => s.tribeId === donorId)
  const toCap = planet.settlements.find((s) => s.tribeId === receiverId)
  if (toCap) {
    pushEffect(planet, {
      type: 'loanword',
      x: toCap.x,
      y: toCap.y,
      fromX: fromCap ? fromCap.x : toCap.x,
      fromY: fromCap ? fromCap.y : toCap.y,
      radius: 2.0,
      color: donor.color,
      fromTribeId: donorId,
      toTribeId: receiverId,
      glyph: entry.glyph,
      word: entry.word,
      concept: entry.concept,
      label: `${entry.glyph} ${entry.word} ⇄`,
    })
  }
  return entry
}

const MONOLITH_NAMES = [
  'Sunspire Pillar',
  'Tidal Obelisk',
  'Verdant Stele',
  'Cinder Monolith',
  'Starlight Dolmen',
  'Whispering Menhir',
  'Eclipsed Arch',
  'Aether Cairn',
]

const MONOLITH_RUNES = ['☉', '≈', '❖', '▲', '✦', '☥', '◈', '✵']

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

export function createRng(seed = 2026) {
  let s = (Number(seed) || 2026) >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function tileIndex(x, y) {
  return y * COLS + x
}

export function inBounds(x, y) {
  return x >= 0 && x < COLS && y >= 0 && y < ROWS
}

export function dist(x1, y1, x2, y2) {
  return Math.hypot(x1 - x2, y1 - y2)
}

function hash2d(ix, iy, seed) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function smoothNoise(x, y, seed) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const a = hash2d(ix, iy, seed)
  const b = hash2d(ix + 1, iy, seed)
  const c = hash2d(ix, iy + 1, seed)
  const d = hash2d(ix + 1, iy + 1, seed)
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy
}

function fbm(x, y, seed, octaves = 3) {
  let val = 0
  let amp = 0.55
  let freq = 1
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    val += smoothNoise(x * freq, y * freq, seed + i * 97) * amp
    norm += amp
    amp *= 0.5
    freq *= 2.03
  }
  return val / norm
}

export function classifyBiome(elevation, moisture, temperature) {
  if (elevation < 0.24) return 'deep_ocean'
  if (elevation < 0.36) return 'shallows'
  if (elevation < 0.43) return 'sand'
  if (elevation >= 0.81) return 'volcano'
  if (elevation >= 0.67) return 'mountain'
  if (moisture >= 0.54 && temperature >= 0.26) return 'forest'
  return 'meadow'
}

export function isWaterBiome(biome) {
  return biome === 'deep_ocean' || biome === 'shallows'
}

export function isHabitableBiome(biome) {
  return biome === 'sand' || biome === 'meadow' || biome === 'forest'
}

export function isPassableLand(biome) {
  return biome === 'sand' || biome === 'meadow' || biome === 'forest' || biome === 'mountain'
}

export function refreshTileFlags(planet) {
  const { tiles } = planet
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const tile = tiles[tileIndex(x, y)]
      tile.biome = classifyBiome(tile.elevation, tile.moisture, tile.temperature)
      tile.passable = isPassableLand(tile.biome) || Boolean(tile.iceBridge)
      tile.habitable = isHabitableBiome(tile.biome)
      let coastal = false
      if (!isWaterBiome(tile.biome)) {
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          if (inBounds(x + dx, y + dy) && isWaterBiome(tiles[tileIndex(x + dx, y + dy)].biome)) {
            coastal = true
            break
          }
        }
      }
      tile.coastal = coastal
      if (isWaterBiome(tile.biome)) {
        tile.flora = 0
      } else if (tile.biome === 'volcano') {
        tile.flora = Math.min(tile.flora, 12)
      }
    }
  }
}

export function refreshFieldLayers(planet) {
  const { tiles, herds, season, globalTempOffset } = planet
  const volcanoTiles = tiles.filter((t) => t.biome === 'volcano')

  // Pass 1: base fertility, fauna, and threat per cell
  const rawFertility = new Float32Array(tiles.length)
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i]
    if (isWaterBiome(t.biome)) {
      rawFertility[i] = 0
    } else {
      const biomeBias =
        t.biome === 'meadow' ? 0.16 : t.biome === 'forest' ? 0.12 : t.biome === 'sand' ? 0.02 : -0.18
      const blossom = t.blossomTimer > 0 ? 0.16 : 0
      const tfBonus = t.terraform ? TERRAFORM_SPECS[t.terraform]?.fertilityBonus || 0 : 0
      const deforestPenalty = (t.deforestation || 0) * 0.22
      rawFertility[i] = clamp((t.flora / 100) * 0.62 + t.moisture * 0.24 + biomeBias + blossom + tfBonus - deforestPenalty, 0, 1)
    }

    // Fauna density field from migrating herds
    let fauna = 0
    let predatorThreat = 0
    for (let h = 0; h < herds.length; h++) {
      const herd = herds[h]
      const d = dist(t.x, t.y, herd.x, herd.y)
      if (d <= 4.5) {
        const falloff = 1 - d / 4.5
        if (herd.role === 'herbivore') {
          fauna += falloff * (0.24 + (herd.size / 14) * 0.34)
        } else {
          fauna += falloff * 0.14
          if (d <= 3.5) predatorThreat += (1 - d / 3.5) * (0.22 + (herd.size / 6) * 0.24)
        }
      }
    }
    t.fauna = Number(clamp(fauna, 0, 1).toFixed(3))

    // Ecological threat field: volcano heat + storm intensity + predators + drought/deforestation stress - shrine/grove relief
    let volcThreat = 0
    for (let v = 0; v < volcanoTiles.length; v++) {
      const vt = volcanoTiles[v]
      const d = dist(t.x, t.y, vt.x, vt.y)
      if (d <= 4.2) {
        volcThreat = Math.max(volcThreat, (1 - d / 4.2) * (0.25 + (vt.volcanoHeat / 100) * 0.75))
      }
    }
    const stormThreat = (t.stormIntensity || 0) * 0.62
    const droughtThreat =
      season === 'Ember Drought' && !isWaterBiome(t.biome) && t.moisture < 0.45
        ? (0.45 - t.moisture) * 0.9
        : 0
    const heatStress =
      t.temperature + (globalTempOffset || 0) > 0.85 ? (t.temperature + (globalTempOffset || 0) - 0.85) * 1.4 : 0
    const aridThreat = (t.deforestation || 0) * 0.24
    const tfRelief = t.terraform ? TERRAFORM_SPECS[t.terraform]?.threatRelief || 0 : 0
    t.threat = Number(clamp(volcThreat + stormThreat + predatorThreat + droughtThreat + heatStress + aridThreat - tfRelief, 0, 1).toFixed(3))
  }

  // Pass 2: 1-step cellular spatial diffusion on land fertility so gradients flow smoothly across islands
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const idx = tileIndex(x, y)
      const t = tiles[idx]
      if (isWaterBiome(t.biome)) {
        t.fertility = 0
        continue
      }
      let nbSum = 0
      let nbCount = 0
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        if (inBounds(x + dx, y + dy)) {
          nbSum += rawFertility[tileIndex(x + dx, y + dy)]
          nbCount++
        }
      }
      const diffused = rawFertility[idx] * 0.76 + (nbCount ? (nbSum / nbCount) * 0.24 : 0)
      t.fertility = Number(clamp(diffused, 0, 1).toFixed(3))
    }
  }
}

export function getTileLayerValue(tile, layer, globalTempOffset = 0) {
  if (!tile) return 0
  if (layer === 'fertility') return Number(tile.fertility ?? 0)
  if (layer === 'moisture') return Number(tile.moisture ?? 0)
  if (layer === 'temperature') return clamp(Number(tile.temperature ?? 0.5) + globalTempOffset, 0, 1)
  if (layer === 'fauna') return Number(tile.fauna ?? 0)
  if (layer === 'threat') return Number(tile.threat ?? 0)
  return Number(tile.fertility ?? 0)
}

export function sampleFieldGradient(planet, x, y, layer = 'fertility', radius = null) {
  const safeLayer = FIELD_LAYERS.includes(layer) ? layer : 'fertility'
  const rx = clamp(Math.round(Number(x) || 0), 0, COLS - 1)
  const ry = clamp(Math.round(Number(y) || 0), 0, ROWS - 1)
  const tempOff = planet.globalTempOffset || 0
  const valAt = (cx, cy) => {
    const nx = clamp(cx, 0, COLS - 1)
    const ny = clamp(cy, 0, ROWS - 1)
    return getTileLayerValue(planet.tiles[tileIndex(nx, ny)], safeLayer, tempOff)
  }

  const value = Number(valAt(rx, ry).toFixed(3))
  // 8-neighbor Sobel-weighted cellular gradient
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
  for (let i = 0; i < planet.tiles.length; i++) {
    const t = planet.tiles[i]
    const d = dist(rx, ry, t.x, t.y)
    if (maxR !== null && d > maxR) continue
    const v = getTileLayerValue(t, safeLayer, tempOff)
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

export function findEcologicalNiche(planet, criteria = {}, refPoint = null) {
  const c = criteria && typeof criteria === 'object' ? criteria : {}
  const refX = typeof c.nearX === 'number' ? c.nearX : refPoint ? refPoint.x : Math.floor(COLS / 2)
  const refY = typeof c.nearY === 'number' ? c.nearY : refPoint ? refPoint.y : Math.floor(ROWS / 2)
  const biomesSet = Array.isArray(c.biomes) && c.biomes.length ? new Set(c.biomes) : null
  const prefer = FIELD_LAYERS.includes(c.prefer) ? c.prefer : 'fertility'
  const tempOff = planet.globalTempOffset || 0
  const limit = clamp(Number(c.limit) || 8, 1, 32)
  const matches = []

  for (let i = 0; i < planet.tiles.length; i++) {
    const t = planet.tiles[i]
    if (biomesSet && !biomesSet.has(t.biome)) continue
    if (c.coastal !== undefined && Boolean(t.coastal) !== Boolean(c.coastal)) continue
    if (c.habitable !== undefined && Boolean(t.habitable) !== Boolean(c.habitable)) continue
    if (c.unoccupied && (t.settlementId || planet.settlements.some((s) => dist(s.x, s.y, t.x, t.y) < 2.5))) continue
    if (typeof c.minElevation === 'number' && t.elevation < c.minElevation) continue
    if (typeof c.maxElevation === 'number' && t.elevation > c.maxElevation) continue
    if (typeof c.minFertility === 'number' && (t.fertility ?? 0) < c.minFertility) continue
    if (typeof c.maxFertility === 'number' && (t.fertility ?? 0) > c.maxFertility) continue
    if (typeof c.minMoisture === 'number' && t.moisture < c.minMoisture) continue
    if (typeof c.maxMoisture === 'number' && t.moisture > c.maxMoisture) continue
    const temp = getTileLayerValue(t, 'temperature', tempOff)
    if (typeof c.minTemperature === 'number' && temp < c.minTemperature) continue
    if (typeof c.maxTemperature === 'number' && temp > c.maxTemperature) continue
    if (typeof c.maxThreat === 'number' && (t.threat ?? 0) > c.maxThreat) continue
    if (typeof c.minFauna === 'number' && (t.fauna ?? 0) < c.minFauna) continue
    const d = dist(refX, refY, t.x, t.y)
    if (typeof c.maxDistance === 'number' && d > c.maxDistance) continue

    const prefVal = getTileLayerValue(t, prefer, tempOff)
    const prefSigned = prefer === 'threat' ? 1 - prefVal : prefVal
    const score = Number((prefSigned * 1.4 + (t.fertility ?? 0) * 0.6 - (t.threat ?? 0) * 0.5 - d * 0.035).toFixed(3))
    matches.push({
      x: t.x,
      y: t.y,
      biome: t.biome,
      elevation: t.elevation,
      moisture: t.moisture,
      temperature: Number(temp.toFixed(3)),
      fertility: t.fertility ?? 0,
      fauna: t.fauna ?? 0,
      threat: t.threat ?? 0,
      coastal: Boolean(t.coastal),
      habitable: Boolean(t.habitable),
      distance: Number(d.toFixed(2)),
      score,
    })
  }

  matches.sort((a, b) => b.score - a.score || a.distance - b.distance)
  return matches.slice(0, limit)
}

export function getTile(planet, x, y) {
  const rx = Math.round(x)
  const ry = Math.round(y)
  if (!inBounds(rx, ry)) return null
  return planet.tiles[tileIndex(rx, ry)]
}

function claimTerritory(planet, tribeId, cx, cy, radius = 2.3) {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const tile = planet.tiles[tileIndex(x, y)]
      if (!isWaterBiome(tile.biome) && dist(x, y, cx, cy) <= radius && !tile.owner) {
        tile.owner = tribeId
      }
    }
  }
}

export function computeTribeAge(tribe, planet = null) {
  const techs = new Set(tribe.inventions)
  if (planet?.syncreticPacts?.some((p) => p.wonderComplete && p.tribes.includes(tribe.id))) {
    return 'Syncretic Golden Age'
  }
  if (tribe.monumentsBuilt > 0 || techs.has('Solar Monument')) return 'Ascendant Era'
  const domesticated = planet ? planet.herds.filter((h) => h.domesticatedBy === tribe.id).length : 0
  if ((tribe.terraformsBuilt || 0) >= 3 && domesticated >= 1) return 'Verdant Ecological Age'
  if (techs.has('Masonry') || techs.has('Diplomacy')) return 'Monument Age'
  if ((tribe.splintersLaunched || 0) >= 1 && techs.has('Canoes')) return 'Age of Great Voyages'
  if (techs.has('Canoes') || techs.has('Writing')) return 'Maritime Age'
  if (techs.has('Fire') || techs.has('Agriculture')) return 'Bronze Dawn'
  return 'Stone Age'
}

export function applyTerraform(planet, tribeId, x, y, kind) {
  const tribe = planet.tribes[tribeId]
  if (!tribe) return { ok: false, error: `Unknown tribe "${tribeId}".` }
  const safeKind = String(kind || '').trim().toLowerCase()
  const spec = TERRAFORM_SPECS[safeKind]
  if (!spec) {
    return { ok: false, error: `Unknown terraform kind "${kind}". Use terrace, grove, canal, or shrine.` }
  }
  const rx = clamp(Math.round(Number(x) || 0), 0, COLS - 1)
  const ry = clamp(Math.round(Number(y) || 0), 0, ROWS - 1)
  const tile = getTile(planet, rx, ry)
  if (!tile) return { ok: false, error: 'Coordinates out of planet bounds.' }
  if (isWaterBiome(tile.biome) || tile.biome === 'volcano') {
    return { ok: false, error: `Cannot terraform ${tile.biome} tile at (${rx}, ${ry}).` }
  }
  if (tile.monolithId) {
    return { ok: false, error: `Cannot terraform over Ancient Monolith at (${rx}, ${ry}).` }
  }
  if (tile.terraform === safeKind) {
    return { ok: false, error: `Tile (${rx}, ${ry}) already has a ${safeKind}.` }
  }
  if (
    tribe.food < spec.food ||
    tribe.timber < spec.timber ||
    tribe.stone < spec.stone ||
    tribe.lore < spec.lore
  ) {
    return { ok: false, error: `Insufficient resources to build ${safeKind}.` }
  }

  tribe.food -= spec.food
  tribe.timber -= spec.timber
  tribe.stone -= spec.stone
  tribe.lore -= spec.lore

  tile.terraform = safeKind
  tile.terraformBy = tribeId
  tile.terraformEpoch = planet.epoch
  tile.deforestation = 0
  tile.loggingPressure = 0
  tile.moisture = clamp(Number((tile.moisture + spec.moistureBoost).toFixed(3)), 0.08, 0.98)
  tile.flora = clamp(Math.round(tile.flora + spec.floraBoost), 5, 100)
  if (safeKind === 'terrace' || safeKind === 'grove' || safeKind === 'canal') {
    tile.blossomTimer = Math.max(tile.blossomTimer || 0, 3)
  }
  if (!tile.owner) tile.owner = tribeId

  // Closed-loop regional moisture & soil restoration on adjacent land tiles
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const nb = getTile(planet, rx + dx, ry + dy)
    if (nb && !isWaterBiome(nb.biome)) {
      nb.moisture = clamp(Number((nb.moisture + spec.neighborMoisture).toFixed(3)), 0.08, 0.98)
      nb.deforestation = clamp(Number(((nb.deforestation || 0) - 0.25).toFixed(3)), 0, 1)
      if (safeKind === 'canal' || safeKind === 'grove') {
        nb.flora = clamp(nb.flora + 6, 4, 100)
      }
    }
  }

  tribe.terraformsBuilt = (tribe.terraformsBuilt || 0) + 1
  tribe.harmony = clamp(tribe.harmony + (safeKind === 'shrine' || safeKind === 'grove' ? 5 : 3), 10, 100)
  if (safeKind === 'shrine') tribe.lore += 4

  // Advance any active Syncretic Pact Wonder when terraforming
  for (const pact of planet.syncreticPacts || []) {
    if (!pact.wonderComplete && pact.tribes.includes(tribeId)) {
      pact.wonderProgress = Math.min(100, pact.wonderProgress + (safeKind === 'shrine' ? 18 : 12))
    }
  }

  tribe.age = computeTribeAge(tribe, planet)
  refreshTileFlags(planet)
  refreshFieldLayers(planet)
  planet.ecosystemHealth = computeEcosystemHealth(planet)

  pushEffect(planet, {
    type: 'terraform',
    kind: safeKind,
    x: rx,
    y: ry,
    radius: 2.0,
    color: safeKind === 'canal' ? '#38bdf8' : safeKind === 'grove' ? '#4ade80' : safeKind === 'shrine' ? '#c084fc' : '#f5c249',
    tribeId,
    label: `${spec.label} (${tribe.name})`,
  })
  return { ok: true, kind: safeKind, x: rx, y: ry, tile, label: spec.label }
}

export function countSharedLoanwords(tribeA, tribeB) {
  if (!tribeA || !tribeB) return 0
  const shared = new Set()
  const lexA = tribeA.lexicon || []
  const lexB = tribeB.lexicon || []
  for (const w of lexA) {
    if (w.loanword && (w.borrowedFrom === tribeB.id || w.origin === tribeB.id)) {
      shared.add(w.concept)
    }
  }
  for (const w of lexB) {
    if (w.loanword && (w.borrowedFrom === tribeA.id || w.origin === tribeA.id)) {
      shared.add(w.concept)
    }
  }
  // Also count concepts both tribes hold as borrowed loanwords from a common root
  const bLoanConcepts = new Set(lexB.filter((w) => w.loanword).map((w) => w.concept))
  for (const w of lexA) {
    if (w.loanword && bLoanConcepts.has(w.concept)) shared.add(w.concept)
  }
  return shared.size
}

export function evaluateSyncreticPacts(planet) {
  const newlyFormed = []
  if (!Array.isArray(planet.syncreticPacts)) planet.syncreticPacts = []

  for (let i = 0; i < TRIBE_IDS.length; i++) {
    for (let j = i + 1; j < TRIBE_IDS.length; j++) {
      const aId = TRIBE_IDS[i]
      const bId = TRIBE_IDS[j]
      const a = planet.tribes[aId]
      const b = planet.tribes[bId]
      const relA = a.relations[bId]
      const relB = b.relations[aId]
      if (!relA || !relB || relA.status === 'unknown' || relA.status === 'war' || relA.status === 'rival') continue

      const sharedLoanwords = countSharedLoanwords(a, b)
      const existing = planet.syncreticPacts.find((p) => p.tribes.includes(aId) && p.tribes.includes(bId))

      if (existing) {
        existing.sharedLoanwords = sharedLoanwords
        if (!existing.wonderComplete) {
          existing.wonderProgress = Math.min(100, existing.wonderProgress + 6)
          if (existing.wonderProgress >= 100) {
            existing.wonderComplete = true
            a.lore += 25
            b.lore += 25
            a.harmony = clamp(a.harmony + 15, 10, 100)
            b.harmony = clamp(b.harmony + 15, 10, 100)
            a.age = computeTribeAge(a, planet)
            b.age = computeTribeAge(b, planet)
            const capA = planet.settlements.find((s) => s.tribeId === aId)
            if (capA) {
              pushEffect(planet, {
                type: 'syncretic',
                x: capA.x,
                y: capA.y,
                radius: 3.4,
                color: '#fef08a',
                label: `${existing.wonderName} Completed!`,
              })
            }
            pushChronicle(planet, {
              kind: 'syncretic',
              tribeId: aId,
              title: `Shared Wonder: ${existing.wonderName}`,
              text: `${a.name} and ${b.name} completed the ${existing.wonderName}, entering a Syncretic Golden Age!`,
            })
            queueTrigger(planet, {
              kind: 'syncretic_wonder',
              tribeId: aId,
              partnerId: bId,
              detail: `${a.name} and ${b.name} completed their Shared Wonder "${existing.wonderName}", ushering in a Syncretic Golden Age.`,
            })
          }
        }
        continue
      }

      if (sharedLoanwords >= 3 && relA.trust >= 40 && relB.trust >= 40) {
        const pairKey = [aId, bId].sort().join('+')
        const wonderName = SHARED_WONDERS[pairKey] || 'Archipelago Syncretic Wonder'
        const pact = {
          id: `pact-${planet.nextId++}`,
          tribes: [aId, bId],
          epoch: planet.epoch,
          sharedLoanwords,
          wonderName,
          wonderProgress: 20,
          wonderComplete: false,
          sharedSnippets: [],
        }
        planet.syncreticPacts.push(pact)
        if (!a.syncreticPartners.includes(bId)) a.syncreticPartners.push(bId)
        if (!b.syncreticPartners.includes(aId)) b.syncreticPartners.push(aId)
        relA.status = 'alliance'
        relB.status = 'alliance'
        a.lore += 12
        b.lore += 12
        a.harmony = clamp(a.harmony + 10, 10, 100)
        b.harmony = clamp(b.harmony + 10, 10, 100)
        const capA = planet.settlements.find((s) => s.tribeId === aId)
        const capB = planet.settlements.find((s) => s.tribeId === bId)
        if (capA) {
          pushEffect(planet, {
            type: 'syncretic',
            x: capA.x,
            y: capA.y,
            fromX: capB ? capB.x : capA.x,
            fromY: capB ? capB.y : capA.y,
            radius: 3.0,
            color: '#c084fc',
            label: `Syncretic Pact: ${wonderName}`,
          })
        }
        pushChronicle(planet, {
          kind: 'syncretic',
          tribeId: aId,
          title: `Syncretic Pact: ${a.name} & ${b.name}`,
          text: `Sharing ${sharedLoanwords} loanwords and deep trust, ${a.name} and ${b.name} forged a Syncretic Pact to raise the ${wonderName} and cross-pollinate their codebases.`,
        })
        queueTrigger(planet, {
          kind: 'syncretic_pact',
          pactId: pact.id,
          tribeA: aId,
          tribeB: bId,
          wonderName,
          sharedLoanwords,
          detail: `${a.name} and ${b.name} forged a Syncretic Pact (${sharedLoanwords} shared loanwords), unlocking the ${wonderName} and cross-pollinating verified helper code.`,
        })
        newlyFormed.push(pact)
      }
    }
  }
  return newlyFormed
}

export function evaluateExpeditionSplinters(planet) {
  const launched = []
  for (const tribeId of TRIBE_IDS) {
    const tribe = planet.tribes[tribeId]
    const mySets = planet.settlements.filter((s) => s.tribeId === tribeId)
    if (!mySets.length || mySets.length >= 5) continue
    if (planet.explorers.some((e) => e.tribeId === tribeId && e.isSplinter)) continue

    const terraceCount = planet.tiles.filter((t) => t.terraformBy === tribeId && t.terraform === 'terrace').length
    const carryingCapacity = 24 + mySets.length * 16 + terraceCount * 6
    if (tribe.population < carryingCapacity || tribe.timber < 10) continue

    const cap = mySets[0]
    const niches = findEcologicalNiche(
      planet,
      { habitable: true, unoccupied: true, maxThreat: 0.6, prefer: 'fertility', limit: 24 },
      cap,
    )
    // Prefer a distant island niche (>= 5.2 tiles from all existing tribe settlements)
    const distant =
      niches.find((n) => mySets.every((s) => dist(s.x, s.y, n.x, n.y) >= 5.2)) ||
      niches.find((n) => mySets.every((s) => dist(s.x, s.y, n.x, n.y) >= 3.5))
    if (!distant) continue

    // Launch from a coastal settlement or nearest coastal water tile
    const launchSet = mySets.find((s) => getTile(planet, s.x, s.y)?.coastal) || cap
    let spawnX = launchSet.x
    let spawnY = launchSet.y
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nt = getTile(planet, launchSet.x + dx, launchSet.y + dy)
      if (nt && isWaterBiome(nt.biome)) {
        spawnX = nt.x
        spawnY = nt.y
        break
      }
    }

    const passengers = Math.min(10, Math.max(6, Math.floor(tribe.population * 0.2)))
    tribe.population = Math.max(12, tribe.population - passengers)
    tribe.timber -= 10
    tribe.splintersLaunched = (tribe.splintersLaunched || 0) + 1

    const splinter = {
      id: `e-${planet.nextId++}`,
      tribeId,
      kind: 'canoe',
      isSplinter: true,
      x: spawnX,
      y: spawnY,
      hp: 100,
      cargo: passengers,
      passengers,
      targetX: distant.x,
      targetY: distant.y,
      colonizeTarget: { x: distant.x, y: distant.y },
      label: `${tribe.name} Expedition Splinter`,
    }
    planet.explorers.push(splinter)
    pushEffect(planet, {
      type: 'splinter',
      x: spawnX,
      y: spawnY,
      radius: 2.2,
      color: tribe.accent || tribe.color,
      label: `${tribe.name} Splinter Sails!`,
    })
    pushChronicle(planet, {
      kind: 'splinter',
      tribeId,
      title: `${tribe.name} Expedition Splinter Sets Sail`,
      text: `Outgrowing island capacity (${carryingCapacity}), ${passengers} ${tribe.name} pioneers rode ocean currents toward (${distant.x}, ${distant.y}).`,
    })
    launched.push(splinter)
  }
  return launched
}

export function stepExpeditionSplinters(planet) {
  const landed = []
  for (let i = planet.explorers.length - 1; i >= 0; i--) {
    const exp = planet.explorers[i]
    if (!exp.isSplinter || !exp.colonizeTarget) continue
    const tribe = planet.tribes[exp.tribeId]
    if (!tribe) continue

    let target = exp.colonizeTarget
    const targetTile = getTile(planet, target.x, target.y)
    if (!targetTile || targetTile.settlementId || !targetTile.habitable) {
      const alt = findEcologicalNiche(
        planet,
        { habitable: true, unoccupied: true, maxThreat: 0.65, prefer: 'fertility', limit: 6 },
        { x: exp.x, y: exp.y },
      )[0]
      if (!alt) {
        planet.explorers.splice(i, 1)
        tribe.population += exp.passengers || 6
        continue
      }
      target = { x: alt.x, y: alt.y }
      exp.colonizeTarget = target
      exp.targetX = alt.x
      exp.targetY = alt.y
    }

    // Ride ocean current boost + sail toward distant ecological niche
    const curTile = getTile(planet, exp.x, exp.y)
    const currentBoost =
      curTile &&
      isWaterBiome(curTile.biome) &&
      (curTile.currentX * (target.x - exp.x) + curTile.currentY * (target.y - exp.y)) > 0
        ? 1
        : 0
    moveUnitStep(planet, exp, target.x, target.y, true, currentBoost)
    checkExplorerEncounters(planet, exp.tribeId, exp)

    if (dist(exp.x, exp.y, target.x, target.y) <= 1.5) {
      const landTile = getTile(planet, target.x, target.y)
      if (landTile && landTile.habitable && !landTile.settlementId) {
        const mySets = planet.settlements.filter((s) => s.tribeId === exp.tribeId)
        const pool = TRIBE_META[exp.tribeId].settlementNames
        const colonyName = pool[mySets.length % pool.length] || `${tribe.name} Haven`
        const sid = `s-${planet.nextId++}`
        const isSchism = tribe.harmony < 68 || dist(mySets[0]?.x ?? 0, mySets[0]?.y ?? 0, landTile.x, landTile.y) >= 8
        planet.settlements.push({
          id: sid,
          tribeId: exp.tribeId,
          name: colonyName,
          x: landTile.x,
          y: landTile.y,
          tier: tribe.inventions.includes('Masonry') ? 2 : 1,
          pop: exp.passengers || 8,
          campfire: true,
          hasMonument: false,
          foodStore: 16,
          isSplinterColony: true,
        })
        landTile.settlementId = sid
        landTile.owner = exp.tribeId
        claimTerritory(planet, exp.tribeId, landTile.x, landTile.y, 2.2)
        tribe.population = Math.min(260, tribe.population + (exp.passengers || 8))
        tribe.lore += 10
        tribe.age = computeTribeAge(tribe, planet)
        planet.explorers.splice(i, 1)

        pushEffect(planet, {
          type: 'settlement',
          x: landTile.x,
          y: landTile.y,
          radius: 2.4,
          color: tribe.color,
          label: `${colonyName} (${isSchism ? 'Schism Colony' : 'Splinter Colony'})`,
        })
        pushChronicle(planet, {
          kind: 'splinter',
          tribeId: exp.tribeId,
          title: `${colonyName} Founded Across the Sea`,
          text: `${tribe.name} splinter pioneers colonized (${landTile.x}, ${landTile.y})${isSchism ? ', sparking a bold maritime schism' : ''}.`,
        })
        queueTrigger(planet, {
          kind: 'splinter_colony',
          tribeId: exp.tribeId,
          detail: `${tribe.name} Expedition Splinter sailed across currents to found ${colonyName} at (${landTile.x}, ${landTile.y}).`,
        })
        landed.push({ tribeId: exp.tribeId, settlementId: sid, x: landTile.x, y: landTile.y, name: colonyName })
      }
    }
  }
  return landed
}

export function recordHistoryPoint(planet, totalCodeRevisions = null) {
  if (!Array.isArray(planet.history)) planet.history = []
  let landCount = 0
  let floraSum = 0
  let tempSum = 0
  let terraformCount = 0
  for (let i = 0; i < planet.tiles.length; i++) {
    const t = planet.tiles[i]
    if (!isWaterBiome(t.biome)) {
      landCount++
      floraSum += t.flora || 0
      tempSum += clamp((t.temperature || 0.5) + (planet.globalTempOffset || 0), 0, 1) * 100
    }
    if (t.terraform) terraformCount++
  }
  const concepts = new Set()
  for (const id of TRIBE_IDS) {
    for (const w of planet.tribes[id]?.lexicon || []) concepts.add(w.concept)
  }
  const prevRev = planet.history.length ? planet.history[planet.history.length - 1].totalCodeRevisions : 4
  const eco = planet.ecosystemHealth || computeEcosystemHealth(planet)
  const activeLaws = TRIBE_IDS.reduce((acc, id) => acc + (planet.tribes[id]?.laws?.length || 0), 0)
  const point = {
    epoch: planet.epoch,
    globalBiomass: landCount ? Number((floraSum / landCount).toFixed(1)) : 0,
    climateTemp: landCount ? Number((tempSum / landCount).toFixed(1)) : 50,
    lexiconDiversity: concepts.size,
    totalCodeRevisions: typeof totalCodeRevisions === 'number' ? totalCodeRevisions : prevRev,
    terraformCount,
    domesticatedHerds: planet.herds.filter((h) => Boolean(h.domesticatedBy)).length,
    biodiversityIndex: eco.biodiversityIndex,
    activeLaws,
    worldCycle: planet.worldCycle?.id || 'temperate_equilibrium',
  }
  const existingIdx = planet.history.findIndex((p) => p.epoch === planet.epoch)
  if (existingIdx >= 0) planet.history[existingIdx] = point
  else planet.history.push(point)
  if (planet.history.length > 60) planet.history.shift()
  return point
}

export const ASCENSION_SCENARIOS = [
  {
    id: 'age_of_wonders',
    title: 'Age of Wonders',
    sigil: '☀',
    subtitle: 'Raise 3 Syncretic or Solar Monuments across the archipelago.',
    targetLabel: '3 Monuments Built',
  },
  {
    id: 'first_contact_harmony',
    title: 'First Contact Harmony',
    sigil: '🕊',
    subtitle: 'Unite all 4 tribes in active treaties/pacts with high shared language (6+ borrowed loanwords).',
    targetLabel: '4/4 Allied Tribes + 6 Loanwords',
  },
  {
    id: 'volcanic_winter',
    title: 'Volcanic Winter Survival',
    sigil: '🌋',
    subtitle: 'Survive 40+ epochs through heightened volcanic storms with at least 3 thriving tribes (Pop ≥ 15).',
    targetLabel: 'Epoch 40 + 3 Thriving Tribes',
  },
]

export function evaluateAscensionScenario(planet) {
  const scenarioId = planet.scenarioId || 'age_of_wonders'
  const def = ASCENSION_SCENARIOS.find((s) => s.id === scenarioId) || ASCENSION_SCENARIOS[0]
  const tribes = Object.values(planet.tribes || {})
  const totalMonuments =
    tribes.reduce((acc, t) => acc + (t.monumentsBuilt || 0), 0) +
    (planet.syncreticPacts || []).filter((p) => p.wonderComplete).length
  const totalPop = tribes.reduce((acc, t) => acc + (t.population || 0), 0)
  const thrivingTribes = tribes.filter((t) => (t.population || 0) >= 15).length
  const totalMyths = tribes.reduce((acc, t) => acc + (t.myths?.length || 0), 0)
  const totalLoanwords = tribes.reduce(
    (acc, t) => acc + (t.lexicon || []).filter((w) => w.borrowedFrom || w.origin === 'loanword').length,
    0,
  )
  const totalWords = tribes.reduce((acc, t) => acc + (t.lexicon || []).length, 0)
  const tribesWithTreaty = tribes.filter((t) =>
    Object.values(t.relations || {}).some(
      (r) => r.status === 'peace' || r.status === 'allied' || (Array.isArray(r.treaties) && r.treaties.length > 0),
    ),
  ).length

  let objectives = []
  if (def.id === 'age_of_wonders') {
    objectives = [
      { label: 'Monuments Raised', current: totalMonuments, target: 3, done: totalMonuments >= 3 },
    ]
  } else if (def.id === 'first_contact_harmony') {
    const sharedMetric = Math.max(totalLoanwords, Math.floor(Math.max(0, totalWords - 12) / 3))
    objectives = [
      { label: 'Tribes in Active Treaties', current: tribesWithTreaty, target: 4, done: tribesWithTreaty >= 4 },
      { label: 'Shared Language & Loanwords', current: sharedMetric, target: 6, done: sharedMetric >= 6 },
    ]
  } else {
    objectives = [
      { label: 'Epochs Survived', current: planet.epoch, target: 40, done: planet.epoch >= 40 },
      { label: 'Thriving Tribes (Pop ≥ 15)', current: thrivingTribes, target: 3, done: thrivingTribes >= 3 },
    ]
  }

  const allDone = objectives.every((o) => o.done)
  const progressPct = Math.round(
    (objectives.reduce((acc, o) => acc + Math.min(1, o.current / Math.max(1, o.target)), 0) /
      Math.max(1, objectives.length)) *
      100,
  )

  if (!planet.ascension) {
    planet.ascension = { scenarioId: def.id, achieved: false, achievedEpoch: null, dismissed: false, summary: null }
  }
  planet.ascension.scenarioId = def.id

  if (allDone && !planet.ascension.achieved) {
    planet.ascension.achieved = true
    planet.ascension.achievedEpoch = planet.epoch
    const topTribe = [...tribes].sort((a, b) => (b.population + b.lore) - (a.population + a.lore))[0]
    const featuredMyths = tribes
      .flatMap((t) => (t.myths || []).slice(0, 2).map((m) => ({ tribe: t.name, color: t.color, title: m.title, myth: m.myth, epoch: m.epoch })))
      .slice(0, 6)
    planet.ascension.summary = {
      scenarioTitle: def.title,
      achievedEpoch: planet.epoch,
      totalPopulation: totalPop,
      totalMonuments,
      totalMyths,
      totalWords,
      totalLoanwords,
      tribesWithTreaty,
      thrivingTribes,
      topTribeName: topTribe?.name || 'Solari',
      featuredMyths,
    }
    pushChronicle(planet, {
      kind: 'ascension',
      title: `✦ World Ascension: ${def.title}!`,
      text: `At Epoch ${planet.epoch}, the archipelago achieved ${def.title} (${totalPop} souls, ${totalMonuments} monuments, ${totalMyths} myths).`,
    })
  }

  return {
    scenarioId: def.id,
    title: def.title,
    sigil: def.sigil,
    subtitle: def.subtitle,
    progressPct,
    objectives,
    achieved: Boolean(planet.ascension.achieved),
    achievedEpoch: planet.ascension.achievedEpoch,
    dismissed: Boolean(planet.ascension.dismissed),
    summary: planet.ascension.summary,
  }
}

export function createPlanet({ seed = 2026, scenarioId = 'age_of_wonders' } = {}) {
  const numericSeed = Number(seed) || 2026
  const rng = createRng(numericSeed)

  // 4 major archipelago islands + 2 central mystic islets so all 4 tribes have distinct homes
  const islandCenters = [
    { x: 6.5 + (rng() - 0.5) * 1.6, y: 5.2 + (rng() - 0.5) * 1.2, r: 4.5, peak: 0.72, wet: 0.52, temp: 0.65 }, // Solari
    { x: 20.8 + (rng() - 0.5) * 1.6, y: 5.0 + (rng() - 0.5) * 1.2, r: 4.3, peak: 0.66, wet: 0.64, temp: 0.58 }, // Tideborn
    { x: 6.8 + (rng() - 0.5) * 1.6, y: 12.6 + (rng() - 0.5) * 1.2, r: 4.6, peak: 0.71, wet: 0.76, temp: 0.54 }, // Mosskin
    { x: 20.6 + (rng() - 0.5) * 1.6, y: 12.7 + (rng() - 0.5) * 1.2, r: 4.5, peak: 0.87, wet: 0.44, temp: 0.74 }, // Ashwalkers (volcanic!)
    { x: 13.8 + (rng() - 0.5) * 1.4, y: 8.8 + (rng() - 0.5) * 1.2, r: 3.1, peak: 0.74, wet: 0.62, temp: 0.60 }, // Central Sanctuary Isle
    { x: 14.0 + (rng() - 0.5) * 2.0, y: 3.2 + (rng() - 0.5) * 0.8, r: 2.2, peak: 0.56, wet: 0.60, temp: 0.55 }, // Northern Atoll
  ]

  const tiles = []
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      let islandSignal = 0
      let moistureBias = 0.42
      let tempBias = 0.56 - Math.abs(y / (ROWS - 1) - 0.5) * 0.28
      for (const isl of islandCenters) {
        const d = dist(x, y, isl.x, isl.y)
        const falloff = Math.max(0, 1 - d / isl.r)
        const contribution = Math.pow(falloff, 1.45) * isl.peak
        if (contribution > islandSignal) {
          islandSignal = contribution
          moistureBias = isl.wet
          tempBias = isl.temp
        }
      }
      // Edge ocean fade so map always looks like an archipelago planet
      const edgeX = Math.min(x, COLS - 1 - x) / 3.2
      const edgeY = Math.min(y, ROWS - 1 - y) / 2.6
      const edgeMask = clamp(Math.min(edgeX, edgeY), 0, 1)

      const nElev = fbm(x * 0.22, y * 0.22, numericSeed + 11, 3)
      const nMoist = fbm(x * 0.24, y * 0.24, numericSeed + 53, 3)
      const nTemp = fbm(x * 0.18, y * 0.18, numericSeed + 91, 2)

      const elevation = clamp((islandSignal * 0.86 + nElev * 0.34 - 0.08) * (0.32 + 0.68 * edgeMask), 0.05, 0.96)
      const moisture = clamp(moistureBias * 0.55 + nMoist * 0.52, 0.08, 0.98)
      const temperature = clamp(tempBias * 0.6 + nTemp * 0.4, 0.12, 0.96)
      const biome = classifyBiome(elevation, moisture, temperature)

      // Smooth ocean gyre current
      const cx = (x - COLS / 2) / COLS
      const cy = (y - ROWS / 2) / ROWS
      const angle = Math.atan2(cy, cx) + Math.PI * 0.42 + (nTemp - 0.5) * 0.7
      const currentX = Number((Math.cos(angle) * 0.7).toFixed(2))
      const currentY = Number((Math.sin(angle) * 0.7).toFixed(2))

      let flora = 0
      if (biome === 'forest') flora = Math.round(62 + rng() * 32)
      else if (biome === 'meadow') flora = Math.round(45 + rng() * 30)
      else if (biome === 'sand') flora = Math.round(14 + rng() * 14)
      else if (biome === 'mountain') flora = Math.round(8 + rng() * 12)
      else if (biome === 'volcano') flora = 4

      tiles.push({
        x,
        y,
        elevation: Number(elevation.toFixed(3)),
        moisture: Number(moisture.toFixed(3)),
        temperature: Number(temperature.toFixed(3)),
        biome,
        flora,
        fertility: 0,
        fauna: 0,
        threat: 0,
        passable: isPassableLand(biome),
        coastal: false,
        habitable: isHabitableBiome(biome),
        owner: null,
        settlementId: null,
        monolithId: null,
        volcanoHeat: biome === 'volcano' ? 35 + Math.floor(rng() * 35) : 0,
        stormIntensity: 0,
        blossomTimer: 0,
        terraform: null,
        terraformBy: null,
        terraformEpoch: null,
        deforestation: 0,
        loggingPressure: 0,
        iceBridge: false,
        tectonicIslet: false,
        plumeTimer: 0,
        currentX,
        currentY,
      })
    }
  }

  // Guarantee at least one active volcano on Ashwalkers' island & one mountain
  const ashIsl = islandCenters[3]
  const vTile = tiles[tileIndex(clamp(Math.round(ashIsl.x + 1), 2, COLS - 3), clamp(Math.round(ashIsl.y), 2, ROWS - 3))]
  vTile.elevation = 0.87
  vTile.temperature = 0.88
  vTile.volcanoHeat = 48
  const mTile = tiles[tileIndex(clamp(Math.round(islandCenters[0].x), 2, COLS - 3), clamp(Math.round(islandCenters[0].y - 1), 2, ROWS - 3))]
  if (mTile.elevation < 0.69) mTile.elevation = 0.72

  const validScenarioId = ASCENSION_SCENARIOS.some((s) => s.id === scenarioId) ? scenarioId : 'age_of_wonders'

  const planet = {
    seed: numericSeed,
    scenarioId: validScenarioId,
    ascension: {
      scenarioId: validScenarioId,
      achieved: false,
      achievedEpoch: null,
      dismissed: false,
      summary: null,
    },
    epoch: 1,
    seasonIndex: 0,
    season: SEASONS[0],
    climate: 'Temperate Breeze',
    globalTempOffset: 0,
    globalMoistureOffset: 0,
    activeCrisis: null,
    worldCycle: {
      id: WORLD_CYCLES[0].id,
      name: WORLD_CYCLES[0].name,
      sigil: WORLD_CYCLES[0].sigil,
      color: WORLD_CYCLES[0].color,
      startEpoch: 1,
      duration: WORLD_CYCLES[0].duration,
      epochsRemaining: WORLD_CYCLES[0].duration,
      phaseIndex: 0,
      nextId: WORLD_CYCLES[1].id,
      nextName: WORLD_CYCLES[1].name,
      summary: WORLD_CYCLES[0].summary,
      iceBridgesCount: 0,
      tectonicIsletsCount: 0,
    },
    ecosystemHealth: null,
    width: COLS,
    height: ROWS,
    tiles,
    tribes: {},
    settlements: [],
    explorers: [],
    herds: [],
    monoliths: [],
    storms: [],
    effects: [],
    chronicle: [],
    pendingTriggers: [],
    syncreticPacts: [],
    history: [],
    nextId: 1,
  }

  refreshTileFlags(planet)

  // Spawn 4 autonomous tribes on their home islands
  TRIBE_IDS.forEach((tribeId, idx) => {
    const meta = TRIBE_META[tribeId]
    const center = islandCenters[idx]
    const candidates = tiles
      .filter((t) => t.habitable && !t.settlementId)
      .sort((a, b) => {
        const da = dist(a.x, a.y, center.x, center.y) - (a.coastal ? 0.8 : 0) - (a.biome === 'meadow' ? 0.4 : 0)
        const db = dist(b.x, b.y, center.x, center.y) - (b.coastal ? 0.8 : 0) - (b.biome === 'meadow' ? 0.4 : 0)
        return da - db
      })
    const home = candidates[0] || tiles.find((t) => !isWaterBiome(t.biome) && !t.settlementId)
    const settlementId = `s-${planet.nextId++}`
    const explorerId = `e-${planet.nextId++}`

    const relations = {}
    for (const other of TRIBE_IDS) {
      if (other !== tribeId) {
        relations[other] = { status: 'unknown', trust: 0, metEpoch: null, treaties: [] }
      }
    }

    const startTechs = tribeId === 'ashwalkers' ? ['Fire'] : tribeId === 'tideborn' ? ['Fire'] : []

    planet.tribes[tribeId] = {
      id: tribeId,
      name: meta.name,
      color: meta.color,
      accent: meta.accent,
      ethos: meta.ethos,
      epithet: 'Children of the First Shore',
      age: startTechs.length ? 'Bronze Dawn' : 'Stone Age',
      population: 22 + Math.floor(rng() * 6),
      food: 28 + Math.floor(rng() * 6),
      timber: 22 + Math.floor(rng() * 6),
      stone: 14 + (tribeId === 'ashwalkers' ? 8 : 0),
      lore: 8 + (tribeId === 'mosskin' ? 6 : 0),
      harmony: 74,
      inventions: [...startTechs],
      monumentsBuilt: 0,
      relations,
      myths: [
        {
          epoch: 1,
          title: `Awakening at ${meta.capitalName}`,
          myth: `Under the first dawn of the archipelago, the ${meta.name} kindled a hearth upon ${home.biome} shores and listened to the wind.`,
          ageName: 'Dawn of Shores',
          epithet: 'Children of the First Shore',
        },
      ],
      whispers: [],
      telemetry: [],
      lastAction: 'Kindled first hearth',
      lastDecision: null,
      famineStreak: 0,
      monolithsDiscovered: 0,
      evolutionCooldown: 0,
      genome: normalizeGenome(INITIAL_GENOMES[tribeId]),
      genomeGeneration: 1,
      lastMutation: null,
      lexicon: INITIAL_LEXICONS[tribeId].map((w) => ({ ...w })),
      laws: [],
      terraformsBuilt: 0,
      splintersLaunched: 0,
      syncreticPartners: [],
    }

    const settlement = {
      id: settlementId,
      tribeId,
      name: meta.capitalName,
      x: home.x,
      y: home.y,
      tier: 1,
      pop: planet.tribes[tribeId].population,
      campfire: true,
      hasMonument: false,
      foodStore: 20,
    }
    planet.settlements.push(settlement)
    home.settlementId = settlementId
    home.owner = tribeId
    claimTerritory(planet, tribeId, home.x, home.y, 2.3)

    // Give each tribe a roaming explorer band
    const expTile =
      tiles
        .filter((t) => t.passable && dist(t.x, t.y, home.x, home.y) >= 1 && dist(t.x, t.y, home.x, home.y) <= 2.2)
        .sort((a, b) => b.flora - a.flora)[0] || home

    planet.explorers.push({
      id: explorerId,
      tribeId,
      kind: 'band',
      x: expTile.x,
      y: expTile.y,
      hp: 100,
      cargo: 0,
      targetX: expTile.x,
      targetY: expTile.y,
      label: `${meta.name} Scouts`,
    })
  })

  // Place 5 Ancient Monoliths on intriguing islands (central sanctuary + near each quadrant)
  const monolithSpots = [
    { x: islandCenters[4].x, y: islandCenters[4].y },
    { x: islandCenters[0].x + 2.2, y: islandCenters[0].y + 1.4 },
    { x: islandCenters[1].x - 2.0, y: islandCenters[1].y + 1.5 },
    { x: islandCenters[2].x + 2.2, y: islandCenters[2].y - 1.5 },
    { x: islandCenters[3].x - 2.2, y: islandCenters[3].y - 1.5 },
  ]
  monolithSpots.forEach((spot, i) => {
    const candidate = tiles
      .filter((t) => !isWaterBiome(t.biome) && !t.settlementId && !t.monolithId)
      .sort((a, b) => dist(a.x, a.y, spot.x, spot.y) - dist(b.x, b.y, spot.x, spot.y))[0]
    if (!candidate) return
    const id = `m-${planet.nextId++}`
    candidate.monolithId = id
    planet.monoliths.push({
      id,
      name: MONOLITH_NAMES[i % MONOLITH_NAMES.length],
      rune: MONOLITH_RUNES[i % MONOLITH_RUNES.length],
      x: candidate.x,
      y: candidate.y,
      discoveredBy: [],
      active: true,
    })
  })

  // Seed migrating wildlife herds (herbivores & predators)
  const speciesDefs = [
    { species: 'Golden Stag', role: 'herbivore', preferred: ['meadow', 'forest'], count: 4 },
    { species: 'Wild Aurochs', role: 'herbivore', preferred: ['meadow', 'sand'], count: 3 },
    { species: 'Sea Turtle', role: 'herbivore', preferred: ['shallows', 'sand'], count: 3 },
    { species: 'Mist Wolf', role: 'predator', preferred: ['forest', 'mountain'], count: 2 },
    { species: 'Cinder Panther', role: 'predator', preferred: ['mountain', 'forest'], count: 2 },
  ]
  for (const def of speciesDefs) {
    const pool = tiles.filter((t) => def.preferred.includes(t.biome) && !t.settlementId)
    for (let i = 0; i < def.count && pool.length; i++) {
      const t = pool[Math.floor(rng() * pool.length)]
      planet.herds.push({
        id: `h-${planet.nextId++}`,
        species: def.species,
        role: def.role,
        x: t.x,
        y: t.y,
        size: def.role === 'herbivore' ? 5 + Math.floor(rng() * 6) : 2 + Math.floor(rng() * 3),
        energy: 70,
        huntingPressure: 0,
        domesticatedBy: null,
      })
    }
  }

  // Seed 3 drifting weather clouds / storms
  for (let i = 0; i < 3; i++) {
    planet.storms.push({
      id: `w-${planet.nextId++}`,
      x: Number((4 + rng() * (COLS - 8)).toFixed(2)),
      y: Number((3 + rng() * (ROWS - 6)).toFixed(2)),
      vx: Number((0.45 + rng() * 0.45).toFixed(2)),
      vy: Number(((rng() - 0.5) * 0.35).toFixed(2)),
      radius: Number((2.6 + rng() * 1.4).toFixed(2)),
      intensity: Number((0.45 + rng() * 0.45).toFixed(2)),
      rain: true,
      lightning: i === 2,
    })
  }

  refreshFieldLayers(planet)
  planet.ecosystemHealth = computeEcosystemHealth(planet)
  recordHistoryPoint(planet, 4)

  planet.chronicle.push({
    epoch: 1,
    kind: 'genesis',
    title: 'Genesis of the Archipelago',
    text: 'Four tribes awaken across the turquoise archipelago beside five dormant Ancient Monoliths.',
  })

  return planet
}

export function pushEffect(planet, effect) {
  planet.effects.unshift({
    id: `fx-${planet.nextId++}`,
    epoch: planet.epoch,
    at: Date.now(),
    ...effect,
  })
  if (planet.effects.length > 28) planet.effects.length = 28
}

export function pushChronicle(planet, entry) {
  planet.chronicle.unshift({
    id: `ch-${planet.nextId++}`,
    epoch: planet.epoch,
    ...entry,
  })
  if (planet.chronicle.length > 48) planet.chronicle.length = 48
}

export function queueTrigger(planet, trigger) {
  planet.pendingTriggers.push({ id: `tr-${planet.nextId++}`, epoch: planet.epoch, ...trigger })
}

export function drainTriggers(planet) {
  const out = planet.pendingTriggers.splice(0, planet.pendingTriggers.length)
  return out
}

export function stepBiosphere(planet) {
  const rng = createRng(planet.seed * 31 + planet.epoch * 997)
  const prevSeason = planet.season
  planet.epoch += 1
  planet.seasonIndex = Math.floor((planet.epoch - 1) / 6) % SEASONS.length
  planet.season = SEASONS[planet.seasonIndex]
  planet.activeCrisis = null

  // Climate modifiers by season + long-arc World Cycle (Monsoon Age, Volcanic Surge, Ice Drift)
  let seasonMoist = 0
  let seasonTemp = 0
  if (planet.season === 'Spring Tide') {
    seasonMoist = 0.08
    seasonTemp = 0.0
    planet.climate = 'Verdant Tides'
  } else if (planet.season === 'Golden Sun') {
    seasonMoist = 0.0
    seasonTemp = 0.06
    planet.climate = 'Radiant Warmth'
  } else if (planet.season === 'Monsoon Winds') {
    seasonMoist = 0.16
    seasonTemp = -0.02
    planet.climate = 'Monsoon Squalls'
  } else {
    seasonMoist = -0.14
    seasonTemp = 0.12
    planet.climate = 'Ember Drought'
    if (planet.epoch % 6 === 2) {
      planet.activeCrisis = 'Ember Drought parches dry highlands and slows wild flora regrowth.'
    }
  }

  // Advance periodic long-arc World Cycle
  if (planet.worldCycle) {
    planet.worldCycle.epochsRemaining -= 1
    if (planet.worldCycle.epochsRemaining <= 0) {
      applyWorldCycleTransition(planet)
    }
    const cycleSpec = WORLD_CYCLE_BY_ID[planet.worldCycle.id] || WORLD_CYCLES[0]
    planet.globalMoistureOffset = Number((seasonMoist + cycleSpec.moistureOffset).toFixed(3))
    planet.globalTempOffset = Number((seasonTemp + cycleSpec.tempOffset).toFixed(3))
    if (planet.worldCycle.id === 'volcanic_surge' && !planet.activeCrisis && planet.epoch % 4 === 0) {
      planet.activeCrisis = 'Volcanic Tectonic Surge elevates magma heat and lifts basalt islets!'
    } else if (planet.worldCycle.id === 'ice_drift' && !planet.activeCrisis && planet.epoch % 4 === 0) {
      planet.activeCrisis = 'Ice Drift chill freezes archipelago straits into temporary land bridges.'
    }
  } else {
    planet.globalMoistureOffset = seasonMoist
    planet.globalTempOffset = seasonTemp
  }

  // Clear transient tile storm intensity & tick blossom/plume timers
  for (const t of planet.tiles) {
    t.stormIntensity = 0
    if (t.blossomTimer > 0) t.blossomTimer -= 1
    if (t.plumeTimer > 0) t.plumeTimer -= 1
  }

  // Advance storms and apply rainfall/lightning
  for (const st of planet.storms) {
    st.x += st.vx
    st.y += st.vy + (rng() - 0.5) * 0.2
    if (st.x > COLS + 1) st.x = -1
    if (st.x < -1) st.x = COLS + 1
    if (st.y < 1) {
      st.y = 1
      st.vy = Math.abs(st.vy)
    }
    if (st.y > ROWS - 2) {
      st.y = ROWS - 2
      st.vy = -Math.abs(st.vy)
    }
    st.intensity = clamp(
      st.intensity + (planet.season === 'Monsoon Winds' ? 0.06 : planet.season === 'Ember Drought' ? -0.05 : (rng() - 0.5) * 0.08),
      0.25,
      1.0,
    )
    for (const tile of planet.tiles) {
      const d = dist(tile.x, tile.y, st.x, st.y)
      if (d <= st.radius) {
        const strength = (1 - d / st.radius) * st.intensity
        tile.stormIntensity = Math.max(tile.stormIntensity, Number(strength.toFixed(2)))
        if (st.rain) {
          tile.moisture = clamp(Number((tile.moisture + strength * 0.035).toFixed(3)), 0.08, 0.98)
          if (tile.biome === 'volcano') tile.volcanoHeat = Math.max(10, tile.volcanoHeat - 4)
        }
      }
    }
  }

  // Dynamic flora regrowth, closed-loop anthropogenic feedbacks, & volcano pressure
  for (const tile of planet.tiles) {
    if (!isWaterBiome(tile.biome)) {
      const rainBoost = tile.stormIntensity * 7 + (tile.blossomTimer > 0 ? 10 : 0)
      const isIrrigated = tile.terraform === 'canal' || tile.terraform === 'terrace' || tile.terraform === 'grove'
      const droughtDrag = planet.season === 'Ember Drought' ? (isIrrigated ? -1.0 : -3.5) : 0
      const deforestDrag = (tile.deforestation || 0) * -6.5
      const tfGrowth =
        tile.terraform === 'grove' ? 6.5 : tile.terraform === 'terrace' ? 5.2 : tile.terraform === 'canal' ? 3.5 : 0
      const baseGrowth =
        tile.biome === 'forest' ? 4.2 : tile.biome === 'meadow' ? 3.5 : tile.biome === 'sand' ? 1.2 : 0.6
      const maxFlora =
        tile.biome === 'forest' ? 100 : tile.biome === 'meadow' ? 88 : tile.biome === 'sand' ? 40 : tile.biome === 'mountain' ? 28 : 10
      const delta = baseGrowth * (0.5 + tile.moisture + planet.globalMoistureOffset) + rainBoost + droughtDrag + deforestDrag + tfGrowth
      tile.flora = clamp(Math.round(tile.flora + delta), 2, maxFlora)

      // Closed-loop anthropogenic deforestation -> regional aridification
      if ((tile.deforestation || 0) > 0.12 || (tile.biome === 'forest' && tile.flora < 26 && (tile.loggingPressure || 0) > 0)) {
        const stress = Math.max(tile.deforestation || 0, 0.25)
        tile.moisture = clamp(Number((tile.moisture - 0.055 * stress).toFixed(3)), 0.08, 0.98)
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nb = getTile(planet, tile.x + dx, tile.y + dy)
          if (nb && !isWaterBiome(nb.biome) && !nb.terraform) {
            nb.moisture = clamp(Number((nb.moisture - 0.024 * stress).toFixed(3)), 0.08, 0.98)
          }
        }
        // Slow natural recovery only if rainfall returns
        if (tile.stormIntensity > 0.35) {
          tile.deforestation = clamp(Number((tile.deforestation - 0.1).toFixed(3)), 0, 1)
        }
      }

      // Closed-loop sustainable terraforming -> regional moisture & fertility enrichment
      if (tile.terraform === 'grove' || tile.terraform === 'canal' || tile.terraform === 'terrace') {
        const selfMoist = tile.terraform === 'canal' ? 0.036 : tile.terraform === 'grove' ? 0.026 : 0.016
        const nbMoist = tile.terraform === 'canal' ? 0.018 : tile.terraform === 'grove' ? 0.014 : 0.008
        tile.moisture = clamp(Number((tile.moisture + selfMoist).toFixed(3)), 0.08, 0.98)
        tile.deforestation = clamp(Number(((tile.deforestation || 0) - 0.2).toFixed(3)), 0, 1)
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nb = getTile(planet, tile.x + dx, tile.y + dy)
          if (nb && !isWaterBiome(nb.biome)) {
            nb.moisture = clamp(Number((nb.moisture + nbMoist).toFixed(3)), 0.08, 0.98)
            nb.deforestation = clamp(Number(((nb.deforestation || 0) - 0.12).toFixed(3)), 0, 1)
          }
        }
      } else if (tile.terraform === 'shrine' && tile.terraformBy && planet.tribes[tile.terraformBy]) {
        const shrinePatron = planet.tribes[tile.terraformBy]
        shrinePatron.lore += hasTribeLaw(shrinePatron, 'monolith_tithe') ? 4 : 2
      }

      // Forest Taboo law actively heals deforestation debt on owned forest/land tiles
      if (tile.owner && hasTribeLaw(planet.tribes[tile.owner], 'forest_taboo') && (tile.deforestation || 0) > 0) {
        tile.deforestation = clamp(Number((tile.deforestation - 0.12).toFixed(3)), 0, 1)
      }

      // Gradual moisture equilibrium
      tile.moisture = clamp(
        Number((tile.moisture + planet.globalMoistureOffset * 0.03 - (tile.moisture - 0.52) * 0.025).toFixed(3)),
        0.08,
        0.98,
      )
      if ((tile.loggingPressure || 0) > 0) tile.loggingPressure = Math.max(0, tile.loggingPressure - 0.35)
    }

    // Volcanic eruption cycle (heightened under Volcanic Winter Survival scenario)
    if (tile.biome === 'volcano') {
      const scenarioHeatBoost = planet.scenarioId === 'volcanic_winter' ? 4 : 0
      tile.volcanoHeat = clamp(tile.volcanoHeat + 5 + scenarioHeatBoost + Math.floor(rng() * 5), 0, 100)
      if (tile.volcanoHeat >= 100) {
        triggerVolcanoEruption(planet, tile)
      }
    }
  }

  // Adaptive wildlife herd migration, hunting-pressure flight, sanctuary booms, and domestication
  const newHerds = []
  const sanctuaries = planet.tiles.filter(
    (t) => t.terraform === 'grove' || t.terraform === 'shrine' || (t.biome === 'forest' && t.flora >= 78 && (t.deforestation || 0) === 0),
  )

  for (const herd of planet.herds) {
    const cur = getTile(planet, herd.x, herd.y)
    const pressured = (herd.huntingPressure || 0) >= 0.45 && !herd.domesticatedBy

    const neighbors = []
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, -1],
      [1, -1],
      [-1, 1],
    ]) {
      const nt = getTile(planet, herd.x + dx, herd.y + dy)
      if (!nt) continue
      if (herd.species === 'Sea Turtle') {
        if (nt.biome === 'shallows' || nt.biome === 'sand') neighbors.push(nt)
      } else if (nt.passable || (pressured && nt.biome === 'shallows')) {
        // Under heavy hunting/raiding pressure, herds can ford shallows to migrate away from raided islands!
        neighbors.push(nt)
      }
    }

    if (herd.role === 'herbivore') {
      // Check wildlife domestication near qualifying tribes (Agriculture + high forageEfficiency, or accelerated by Herd Sanctuary law!)
      if (!herd.domesticatedBy && (herd.huntingPressure || 0) < 0.45) {
        for (const s of planet.settlements) {
          const patron = planet.tribes[s.tribeId]
          const hasHerdLaw = hasTribeLaw(patron, 'herd_sanctuary')
          const domRadius = hasHerdLaw ? 4.5 : 3.5
          const qualifies =
            patron &&
            ((patron.inventions.includes('Agriculture') && (patron.genome?.forageEfficiency || 0) >= 0.65) ||
              (hasHerdLaw && (patron.genome?.forageEfficiency || 0) >= 0.45))
          if (qualifies && dist(herd.x, herd.y, s.x, s.y) <= domRadius) {
            herd.domesticatedBy = patron.id
            herd.huntingPressure = 0
            patron.harmony = clamp(patron.harmony + (hasHerdLaw ? 8 : 6), 10, 100)
            patron.lore += 8
            patron.telemetry.push(`Epoch ${planet.epoch}: domesticated a ${herd.species} herd near ${s.name}!`)
            if (patron.telemetry.length > 10) patron.telemetry.shift()
            pushEffect(planet, {
              type: 'domestication',
              x: herd.x,
              y: herd.y,
              radius: 2.2,
              color: '#4ade80',
              label: `${patron.name} Domesticated ${herd.species}`,
            })
            pushChronicle(planet, {
              kind: 'domestication',
              tribeId: patron.id,
              title: `${herd.species} Domesticated by ${patron.name}`,
              text: `Guided by ${hasHerdLaw ? 'the Herd Sanctuary law' : 'Agriculture and foraging stewardship'}, ${patron.name} domesticated a ${herd.species} herd beside ${s.name}.`,
            })
            queueTrigger(planet, {
              kind: 'domestication',
              tribeId: patron.id,
              detail: `${patron.name} domesticated a ${herd.species} herd near ${s.name}, unlocking pastoral abundance.`,
            })
            break
          }
        }
      }

      // Herd Sanctuary law actively calms wild herds near patron settlements
      if (!herd.domesticatedBy && (herd.huntingPressure || 0) > 0) {
        const nearSanctuaryPatron = planet.settlements.some(
          (s) => hasTribeLaw(planet.tribes[s.tribeId], 'herd_sanctuary') && dist(herd.x, herd.y, s.x, s.y) <= 4.5,
        )
        if (nearSanctuaryPatron) {
          herd.huntingPressure = clamp(Number((herd.huntingPressure - 0.25).toFixed(3)), 0, 1)
          herd.energy = clamp(herd.energy + 8, 10, 100)
        }
      }

      if (herd.domesticatedBy) {
        // Domesticated herds stay close to their patron tribe's settlements & provide steady food
        const patronSets = planet.settlements.filter((s) => s.tribeId === herd.domesticatedBy)
        const home = patronSets[0]
        if (home && neighbors.length) {
          neighbors.sort((a, b) => {
            const da = dist(a.x, a.y, home.x, home.y)
            const db = dist(b.x, b.y, home.x, home.y)
            const scoreA = (da <= 2.4 ? 30 : -da * 12) + a.flora * 0.4
            const scoreB = (db <= 2.4 ? 30 : -db * 12) + b.flora * 0.4
            return scoreB - scoreA
          })
          const dest = neighbors[0]
          herd.x = dest.x
          herd.y = dest.y
        }
        herd.energy = clamp(herd.energy + 10, 20, 100)
        if (herd.energy >= 90 && herd.size < 14) {
          herd.size += 1
          herd.energy = 72
        }
        const patron = planet.tribes[herd.domesticatedBy]
        if (patron) patron.food += hasTribeLaw(patron, 'herd_sanctuary') ? 6 : 4
      } else if (pressured) {
        // Actively flee away from settlements & raided islands!
        const nearestSetDist = (tx, ty) =>
          planet.settlements.reduce((minD, s) => Math.min(minD, dist(tx, ty, s.x, s.y)), 99)
        neighbors.sort((a, b) => {
          const sa = nearestSetDist(a.x, a.y) * 14 + (a.terraform === 'grove' ? 18 : 0) + a.flora * 0.15
          const sb = nearestSetDist(b.x, b.y) * 14 + (b.terraform === 'grove' ? 18 : 0) + b.flora * 0.15
          return sb - sa
        })
        const dest = neighbors[0] || cur
        if (dest) {
          herd.x = dest.x
          herd.y = dest.y
        }
        if ((herd.huntingPressure || 0) > 0.78 && herd.size > 2) herd.size -= 1
        herd.energy = clamp(herd.energy - 5, 10, 100)
        herd.huntingPressure = clamp(Number((herd.huntingPressure - 0.08).toFixed(3)), 0, 1)
      } else {
        // Normal grazing + attraction to preserved sanctuaries (groves/shrines)
        const nearSanctuary = sanctuaries.some((st) => dist(herd.x, herd.y, st.x, st.y) <= 2.6)
        neighbors.sort((a, b) => {
          const sancA = a.terraform === 'grove' || a.terraform === 'shrine' ? 28 : 0
          const sancB = b.terraform === 'grove' || b.terraform === 'shrine' ? 28 : 0
          return b.flora + sancB - (a.flora + sancA) + (rng() - 0.5) * 14
        })
        const dest = neighbors[0] || cur
        if (dest) {
          herd.x = dest.x
          herd.y = dest.y
          if (dest.flora > 15) {
            dest.flora = Math.max(5, dest.flora - Math.min(5, Math.ceil(herd.size * 0.35)))
            herd.energy = clamp(herd.energy + (nearSanctuary ? 15 : 8), 10, 100)
          } else {
            herd.energy = clamp(herd.energy - 5, 10, 100)
          }
          if (nearSanctuary) {
            herd.huntingPressure = clamp(Number(((herd.huntingPressure || 0) - 0.25).toFixed(3)), 0, 1)
            if (herd.energy >= 80 && herd.size < 16) {
              herd.size += 1
              herd.energy = 68
            }
            if (herd.size >= 13 && planet.herds.length + newHerds.length < 24) {
              herd.size -= 5
              newHerds.push({
                id: `h-${planet.nextId++}`,
                species: herd.species,
                role: 'herbivore',
                x: dest.x,
                y: dest.y,
                size: 5,
                energy: 72,
                huntingPressure: 0,
                domesticatedBy: null,
              })
            }
          } else {
            herd.huntingPressure = clamp(Number(((herd.huntingPressure || 0) - 0.1).toFixed(3)), 0, 1)
            if (herd.energy >= 90 && herd.size < 14) {
              herd.size += 1
              herd.energy = 68
            }
          }
        }
      }
    } else {
      // Predator hunts nearest wild herbivore within 5 tiles or roams (avoids shrines)
      const prey = planet.herds
        .filter((h) => h.role === 'herbivore' && h.species !== 'Sea Turtle' && !h.domesticatedBy && h.size > 2)
        .sort((a, b) => dist(herd.x, herd.y, a.x, a.y) - dist(herd.x, herd.y, b.x, b.y))[0]
      if (prey && dist(herd.x, herd.y, prey.x, prey.y) <= 5) {
        neighbors.sort((a, b) => dist(a.x, a.y, prey.x, prey.y) - dist(b.x, b.y, prey.x, prey.y))
        const dest = neighbors[0]
        if (dest) {
          herd.x = dest.x
          herd.y = dest.y
        }
        if (dist(herd.x, herd.y, prey.x, prey.y) <= 1.2 && prey.size > 2) {
          prey.size -= 1
          herd.energy = clamp(herd.energy + 18, 10, 100)
        }
      } else if (neighbors.length) {
        const dest = neighbors[Math.floor(rng() * neighbors.length)]
        herd.x = dest.x
        herd.y = dest.y
      }
    }
  }
  if (newHerds.length) planet.herds.push(...newHerds)

  // Passive tribe upkeep, lore trickle, & drought survival tracking
  for (const tribeId of TRIBE_IDS) {
    const tribe = planet.tribes[tribeId]
    const mySettlements = planet.settlements.filter((s) => s.tribeId === tribeId)
    const techSet = new Set(tribe.inventions)
    const g = tribe.genome || INITIAL_GENOMES[tribeId]
    const coldMitigation = (planet.season === 'Monsoon Winds' || planet.season === 'Ember Drought') && g.coldTolerance >= 0.55 ? 1 : 0
    const forageMitigation = g.forageEfficiency >= 0.65 ? 1 : 0
    const upkeep = Math.max(2, Math.ceil(tribe.population * 0.24) - (techSet.has('Fire') ? 1 : 0) - coldMitigation - forageMitigation)
    tribe.food = Math.max(0, tribe.food - upkeep)

    // Passive lore from settlements, Writing, Monuments, and Monolith Tithe law
    const titheBonus = hasTribeLaw(tribe, 'monolith_tithe')
      ? 2 + Math.min(6, Math.floor(tribe.stone * 0.15)) + (tribe.monolithsDiscovered || 0) * 3
      : 0
    const loreGain =
      2 +
      mySettlements.length +
      (techSet.has('Writing') ? 3 : 0) +
      tribe.monumentsBuilt * 5 +
      titheBonus
    tribe.lore += loreGain

    // Forest Taboo law passively sustains tribal harmony
    if (hasTribeLaw(tribe, 'forest_taboo')) {
      tribe.harmony = clamp(tribe.harmony + 2, 10, 100)
    }

    // Population growth or famine
    if (tribe.food >= 16) {
      const growth = 1 + (techSet.has('Agriculture') ? 1 : 0) + (tribe.food > 40 ? 1 : 0)
      tribe.population = Math.min(240, tribe.population + growth)
      tribe.famineStreak = 0
      tribe.harmony = clamp(tribe.harmony + 1, 10, 100)
    } else if (tribe.food <= 2) {
      tribe.famineStreak += 1
      tribe.population = Math.max(8, tribe.population - 2)
      tribe.harmony = clamp(tribe.harmony - 4, 10, 100)
      tribe.telemetry.push(`Epoch ${planet.epoch}: food scarcity reduced ${tribe.name} reserves.`)
      if (tribe.telemetry.length > 10) tribe.telemetry.shift()
      if (tribe.famineStreak === 2 && tribe.evolutionCooldown <= 0) {
        queueTrigger(planet, {
          kind: 'crisis',
          tribeId,
          detail: `${tribe.name} survived a harsh famine during ${planet.season} and must prioritize sustainable food.`,
        })
        tribe.evolutionCooldown = 5
      }
    }

    if (tribe.evolutionCooldown > 0) tribe.evolutionCooldown -= 1

    // Distribute population across settlements
    if (mySettlements.length) {
      const base = Math.floor(tribe.population / mySettlements.length)
      mySettlements.forEach((s, idx) => {
        s.pop = base + (idx === 0 ? tribe.population - base * mySettlements.length : 0)
        s.tier = s.hasMonument ? 3 : techSet.has('Masonry') && s.pop >= 18 ? 2 : 1
      })
    }

    // Check drought survival milestone
    if (planet.season === 'Ember Drought' && planet.epoch % 6 === 5 && tribe.food >= 18 && tribe.evolutionCooldown <= 0) {
      queueTrigger(planet, {
        kind: 'drought_survived',
        tribeId,
        detail: `${tribe.name} endured the Ember Drought with ${tribe.food} food reserves intact.`,
      })
      tribe.evolutionCooldown = 6
    }

    // Check climate shift adaptation trigger on harsh season transitions
    if (
      prevSeason !== planet.season &&
      (planet.season === 'Ember Drought' || planet.season === 'Monsoon Winds') &&
      tribe.evolutionCooldown <= 0
    ) {
      queueTrigger(planet, {
        kind: 'climate_shift',
        tribeId,
        detail: `${planet.season} (${planet.climate}) swept across the archipelago; ${tribe.name} must adapt spatial niches, genetics, and dialect.`,
      })
      tribe.evolutionCooldown = 4
    }

    // Check anthropogenic aridification around settlements -> trigger terraforming adaptation
    if (mySettlements.length && tribe.evolutionCooldown <= 0) {
      let defSum = 0
      let cnt = 0
      for (const s of mySettlements) {
        for (const t of planet.tiles) {
          if (!isWaterBiome(t.biome) && dist(s.x, s.y, t.x, t.y) <= 2.2) {
            defSum += t.deforestation || 0
            cnt++
          }
        }
      }
      if (cnt > 0 && defSum / cnt >= 0.22) {
        queueTrigger(planet, {
          kind: 'aridification',
          tribeId,
          detail: `Over-logging around ${mySettlements[0].name} triggered regional aridification; ${tribe.name} must replant groves, dig canals, or terrace slopes with ctx.terraform.`,
        })
        tribe.evolutionCooldown = 4
      }
    }

    tribe.age = computeTribeAge(tribe, planet)
  }

  // Advance autonomous Expedition Splinters, check population carrying-capacity splinters, & Syncretic Pacts
  stepExpeditionSplinters(planet)
  evaluateExpeditionSplinters(planet)
  evaluateSyncreticPacts(planet)

  refreshTileFlags(planet)
  refreshFieldLayers(planet)
  if (planet.worldCycle) {
    planet.worldCycle.iceBridgesCount = planet.tiles.filter((t) => Boolean(t.iceBridge)).length
    planet.worldCycle.tectonicIsletsCount = planet.tiles.filter((t) => Boolean(t.tectonicIslet)).length
  }
  planet.ecosystemHealth = computeEcosystemHealth(planet)
  recordHistoryPoint(planet)
  evaluateAscensionScenario(planet)
}

export function triggerVolcanoEruption(planet, volcanoTile) {
  volcanoTile.volcanoHeat = 15
  planet.activeCrisis = `Volcanic eruption at (${volcanoTile.x}, ${volcanoTile.y}) showers the archipelago in glowing ash!`
  pushEffect(planet, {
    type: 'eruption',
    x: volcanoTile.x,
    y: volcanoTile.y,
    radius: 3.5,
    color: '#fb7185',
    label: 'Volcanic Eruption',
  })
  pushChronicle(planet, {
    kind: 'catastrophe',
    title: 'Caldera Awakens',
    text: `Volcano at (${volcanoTile.x}, ${volcanoTile.y}) erupted, scorching nearby flora and enriching highlands with basalt stone.`,
  })

  for (const tile of planet.tiles) {
    const d = dist(tile.x, tile.y, volcanoTile.x, volcanoTile.y)
    if (d <= 3.2 && !isWaterBiome(tile.biome)) {
      tile.flora = Math.max(4, Math.round(tile.flora * 0.55))
    }
  }

  // Nearby tribes gain stone/lore and may evolve from surviving the eruption
  for (const tribeId of TRIBE_IDS) {
    const near = planet.settlements.some((s) => s.tribeId === tribeId && dist(s.x, s.y, volcanoTile.x, volcanoTile.y) <= 6.5)
    if (near) {
      const t = planet.tribes[tribeId]
      t.stone += 12
      t.lore += 10
      t.food = Math.max(4, t.food - 5)
      t.telemetry.push(`Epoch ${planet.epoch}: endured volcanic eruption near (${volcanoTile.x},${volcanoTile.y}), harvesting obsidian stone.`)
      if (t.telemetry.length > 10) t.telemetry.shift()
      if (t.evolutionCooldown <= 0) {
        queueTrigger(planet, {
          kind: 'eruption_survived',
          tribeId,
          detail: `${t.name} survived a volcanic eruption, gathering obsidian stone and seeking fire-forged resilience.`,
        })
        t.evolutionCooldown = 5
      }
    }
  }
}

export function applyMiracle(planet, { type, x, y, tribeId } = {}) {
  const rx = clamp(Math.round(Number(x) || 0), 0, COLS - 1)
  const ry = clamp(Math.round(Number(y) || 0), 0, ROWS - 1)
  const target = getTile(planet, rx, ry)
  if (!target) return { ok: false, error: 'Coordinates out of planet bounds.' }

  if (type === 'sculpt') {
    let raised = 0
    for (const tile of planet.tiles) {
      const d = dist(tile.x, tile.y, rx, ry)
      if (d <= 2.3) {
        const boost = (1 - d / 2.6) * 0.24
        tile.elevation = clamp(Number((tile.elevation + boost).toFixed(3)), 0.05, 0.94)
        if (tile.elevation >= 0.37 && tile.flora < 24) tile.flora = 28
        raised++
      }
    }
    refreshTileFlags(planet)
    refreshFieldLayers(planet)
    pushEffect(planet, { type: 'sculpt', x: rx, y: ry, radius: 2.6, color: '#f5c249', label: 'Land Raised' })
    pushChronicle(planet, {
      kind: 'miracle',
      title: 'Islands Rise From the Deep',
      text: `A divine hand sculpted new land around (${rx}, ${ry}), reshaping ${raised} archipelago tiles.`,
    })
    return { ok: true, type, x: rx, y: ry, summary: `Raised new archipelago land at (${rx}, ${ry}).` }
  }

  if (type === 'rain') {
    let bloomed = 0
    for (const tile of planet.tiles) {
      const d = dist(tile.x, tile.y, rx, ry)
      if (d <= 3.2) {
        const power = 1 - d / 3.5
        tile.moisture = clamp(Number((tile.moisture + power * 0.28).toFixed(3)), 0.1, 0.98)
        tile.stormIntensity = Math.max(tile.stormIntensity, Number((power * 0.9).toFixed(2)))
        if (!isWaterBiome(tile.biome)) {
          tile.flora = clamp(Math.round(tile.flora + power * 36), 5, 100)
          tile.blossomTimer = 4
          bloomed++
        }
        if (tile.biome === 'volcano') tile.volcanoHeat = Math.max(10, tile.volcanoHeat - 30)
      }
    }
    // Spawn or pull a rainstorm cloud here
    planet.storms[0] = {
      id: planet.storms[0]?.id || `w-${planet.nextId++}`,
      x: rx,
      y: ry,
      vx: 0.45,
      vy: 0.1,
      radius: 3.4,
      intensity: 0.95,
      rain: true,
      lightning: false,
    }
    // Bless nearby tribes & sprout a herd if barren
    for (const s of planet.settlements) {
      if (dist(s.x, s.y, rx, ry) <= 3.8) {
        const t = planet.tribes[s.tribeId]
        t.food += 14
        t.harmony = clamp(t.harmony + 8, 10, 100)
        t.telemetry.push(`Epoch ${planet.epoch}: blessed by divine Rain & Bloom at (${rx},${ry}).`)
      }
    }
    if (!isWaterBiome(target.biome) && planet.herds.length < 22) {
      planet.herds.push({
        id: `h-${planet.nextId++}`,
        species: 'Golden Stag',
        role: 'herbivore',
        x: rx,
        y: ry,
        size: 6,
        energy: 85,
      })
    }
    refreshTileFlags(planet)
    refreshFieldLayers(planet)
    pushEffect(planet, { type: 'rain', x: rx, y: ry, radius: 3.4, color: '#38bdf8', label: 'Rain & Bloom' })
    pushChronicle(planet, {
      kind: 'miracle',
      title: 'Rain & Verdant Bloom',
      text: `Luminous clouds poured nourishing rain across (${rx}, ${ry}), reviving ${bloomed} land tiles and filling tribal granaries.`,
    })
    return { ok: true, type, x: rx, y: ry, summary: `Summoned Rain & Bloom across (${rx}, ${ry}).` }
  }

  if (type === 'lightning') {
    // Check if near volcano or mountain -> awaken volcano!
    const nearVolcano = planet.tiles
      .filter((t) => t.biome === 'volcano' && dist(t.x, t.y, rx, ry) <= 2.6)
      .sort((a, b) => dist(a.x, a.y, rx, ry) - dist(b.x, b.y, rx, ry))[0]

    pushEffect(planet, { type: 'lightning', x: rx, y: ry, radius: 2.8, color: '#f97316', label: 'Skyfire Bolt' })

    if (nearVolcano) {
      nearVolcano.volcanoHeat = 100
      triggerVolcanoEruption(planet, nearVolcano)
      return {
        ok: true,
        type,
        x: rx,
        y: ry,
        summary: `Skyfire awakened the volcano at (${nearVolcano.x}, ${nearVolcano.y})!`,
      }
    }

    if (target.biome === 'mountain') {
      target.elevation = 0.85
      target.volcanoHeat = 92
      refreshTileFlags(planet)
      triggerVolcanoEruption(planet, target)
      return {
        ok: true,
        type,
        x: rx,
        y: ry,
        summary: `Lightning split the peak at (${rx}, ${ry}) into an active volcano!`,
      }
    }

    // Strike scorches flora slightly, yields skyfire lore + stone, and inspires nearest tribe
    if (!isWaterBiome(target.biome)) target.flora = Math.max(4, Math.round(target.flora * 0.45))
    const nearestSettlement = [...planet.settlements].sort((a, b) => dist(a.x, a.y, rx, ry) - dist(b.x, b.y, rx, ry))[0]
    let inspiredTribe = null
    if (nearestSettlement && dist(nearestSettlement.x, nearestSettlement.y, rx, ry) <= 6) {
      const t = planet.tribes[nearestSettlement.tribeId]
      t.lore += 12
      t.stone += 8
      if (!t.inventions.includes('Fire')) t.inventions.push('Fire')
      t.telemetry.push(`Epoch ${planet.epoch}: witnessed Skyfire lightning at (${rx},${ry}) and gained flame lore.`)
      inspiredTribe = t.id
      queueTrigger(planet, {
        kind: 'skyfire',
        tribeId: t.id,
        detail: `A bolt of lightning struck near ${nearestSettlement.name}, gifting ${t.name} awe of skyfire and obsidian stone.`,
      })
    }
    pushChronicle(planet, {
      kind: 'miracle',
      title: 'Bolt of Skyfire',
      text: `Lightning struck (${rx}, ${ry})${inspiredTribe ? `, filling the ${planet.tribes[inspiredTribe].name} with sacred fire-lore` : ''}.`,
    })
    return { ok: true, type, x: rx, y: ry, summary: `Struck lightning at (${rx}, ${ry}).` }
  }

  if (type === 'monolith') {
    // If dropped in ocean, raise a small mystic sand/meadow islet beneath it!
    if (isWaterBiome(target.biome)) {
      target.elevation = 0.49
      target.flora = 35
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nt = getTile(planet, rx + dx, ry + dy)
        if (nt && nt.elevation < 0.34) nt.elevation = 0.34
      }
      refreshTileFlags(planet)
    }
    if (target.monolithId) {
      return { ok: false, error: 'An Ancient Monolith already stands on that tile.' }
    }
    const id = `m-${planet.nextId++}`
    const idx = planet.monoliths.length
    const mono = {
      id,
      name: MONOLITH_NAMES[idx % MONOLITH_NAMES.length],
      rune: MONOLITH_RUNES[idx % MONOLITH_RUNES.length],
      x: rx,
      y: ry,
      discoveredBy: [],
      active: true,
    }
    target.monolithId = id
    planet.monoliths.push(mono)
    refreshFieldLayers(planet)
    pushEffect(planet, { type: 'monolith', x: rx, y: ry, radius: 3.0, color: '#a78bfa', label: mono.name })
    pushChronicle(planet, {
      kind: 'miracle',
      title: `${mono.name} Descends`,
      text: `A radiant Ancient Monolith (${mono.rune}) materialized at (${rx}, ${ry}), beckoning explorers across the archipelago.`,
    })
    return { ok: true, type, x: rx, y: ry, monolith: mono, summary: `Dropped ${mono.name} at (${rx}, ${ry}).` }
  }

  return { ok: false, error: `Unknown miracle type "${type}". Use sculpt, rain, lightning, or monolith.` }
}

export function buildTechCatalog(tribe) {
  const unlocked = new Set(tribe.inventions)
  return TECH_TREE.map((t) => {
    const isUnlocked = unlocked.has(t.name)
    const prereqsMet = t.requires.every((r) => unlocked.has(r))
    const affordable =
      !isUnlocked &&
      prereqsMet &&
      tribe.lore >= t.loreCost &&
      tribe.food >= t.foodCost &&
      tribe.timber >= t.timberCost &&
      tribe.stone >= t.stoneCost
    return {
      name: t.name,
      requires: [...t.requires],
      loreCost: t.loreCost,
      foodCost: t.foodCost,
      timberCost: t.timberCost,
      stoneCost: t.stoneCost,
      unlocked: isUnlocked,
      affordable,
    }
  })
}

export function buildTribeObservation(planet, tribeId) {
  const tribe = planet.tribes[tribeId]
  const mySettlements = planet.settlements.filter((s) => s.tribeId === tribeId)
  const cap = mySettlements[0] || { x: Math.floor(COLS / 2), y: Math.floor(ROWS / 2) }
  const myExplorers = planet.explorers.filter((e) => e.tribeId === tribeId)

  const settlements = mySettlements.map((s) => {
    const t = getTile(planet, s.x, s.y)
    return {
      id: s.id,
      name: s.name,
      x: s.x,
      y: s.y,
      tier: s.tier,
      pop: s.pop,
      coastal: Boolean(t?.coastal),
      hasMonument: Boolean(s.hasMonument),
      biome: t?.biome || 'meadow',
      localFlora: t?.flora || 0,
    }
  })

  const explorers = myExplorers.map((e) => ({
    id: e.id,
    kind: e.kind,
    x: e.x,
    y: e.y,
    hp: e.hp,
    cargo: e.cargo,
    isSplinter: Boolean(e.isSplinter),
  }))

  const otherTribes = TRIBE_IDS.filter((id) => id !== tribeId).map((otherId) => {
    const o = planet.tribes[otherId]
    const oSets = planet.settlements.filter((s) => s.tribeId === otherId)
    const oCap = oSets[0] || { x: 0, y: 0 }
    const rel = tribe.relations[otherId] || { status: 'unknown', trust: 0 }
    return {
      id: otherId,
      name: o.name,
      age: o.age,
      population: o.population,
      settlementCount: oSets.length,
      capitalX: oCap.x,
      capitalY: oCap.y,
      distance: Number(dist(cap.x, cap.y, oCap.x, oCap.y).toFixed(1)),
      relation: rel.status,
      trust: rel.trust,
      inventions: [...o.inventions],
      food: o.food,
      timber: o.timber,
      stone: o.stone,
      lore: o.lore,
      laws: (o.laws || []).map((l) => ({ ...l })),
    }
  })

  const monoliths = planet.monoliths.map((m) => ({
    id: m.id,
    name: m.name,
    x: m.x,
    y: m.y,
    discovered: m.discoveredBy.includes(tribeId),
    distance: Number(dist(cap.x, cap.y, m.x, m.y).toFixed(1)),
  }))

  const fertileSites = planet.tiles
    .filter(
      (t) =>
        t.habitable &&
        !t.settlementId &&
        (!t.owner || t.owner === tribeId) &&
        planet.settlements.every((s) => dist(s.x, s.y, t.x, t.y) >= 2.8),
    )
    .map((t) => ({
      x: t.x,
      y: t.y,
      biome: t.biome,
      flora: t.flora,
      coastal: t.coastal,
      distance: Number(dist(cap.x, cap.y, t.x, t.y).toFixed(1)),
    }))
    .sort((a, b) => a.distance - b.distance - (a.flora - b.flora) * 0.04)
    .slice(0, 12)

  // Compact tile view for sandbox pathing & cellular field gradients
  const tiles = planet.tiles.map((t) => ({
    x: t.x,
    y: t.y,
    biome: t.biome,
    elevation: t.elevation,
    moisture: t.moisture,
    temperature: Number(clamp(t.temperature + (planet.globalTempOffset || 0), 0, 1).toFixed(3)),
    flora: t.flora,
    fertility: t.fertility ?? 0,
    fauna: t.fauna ?? 0,
    threat: t.threat ?? 0,
    passable: t.passable,
    coastal: t.coastal,
    habitable: t.habitable,
    owner: t.owner,
    hasMonolith: Boolean(t.monolithId),
    monolithId: t.monolithId,
    monolithDiscovered: t.monolithId
      ? Boolean(planet.monoliths.find((m) => m.id === t.monolithId)?.discoveredBy.includes(tribeId))
      : false,
    stormIntensity: t.stormIntensity,
    terraform: t.terraform || null,
    terraformBy: t.terraformBy || null,
    deforestation: Number((t.deforestation || 0).toFixed(3)),
    iceBridge: Boolean(t.iceBridge),
    tectonicIslet: Boolean(t.tectonicIslet),
  }))

  const myPacts = (planet.syncreticPacts || [])
    .filter((p) => p.tribes.includes(tribeId))
    .map((p) => ({
      id: p.id,
      partnerId: p.tribes.find((id) => id !== tribeId),
      wonderName: p.wonderName,
      wonderProgress: p.wonderProgress,
      wonderComplete: Boolean(p.wonderComplete),
      sharedLoanwords: p.sharedLoanwords,
    }))

  return {
    now: planet.epoch * 1000,
    epoch: planet.epoch,
    season: planet.season,
    climate: planet.climate,
    activeCrisis: planet.activeCrisis,
    width: COLS,
    height: ROWS,
    genomeBudget: GENOME_BUDGET,
    genomeGeneration: tribe.genomeGeneration || 1,
    climateForecast: computeClimateForecast(planet),
    ecosystemHealth: computeEcosystemHealth(planet, tribeId),
    tribe: {
      id: tribe.id,
      name: tribe.name,
      ethos: tribe.ethos,
      age: tribe.age,
      population: tribe.population,
      food: tribe.food,
      timber: tribe.timber,
      stone: tribe.stone,
      lore: tribe.lore,
      harmony: tribe.harmony,
      inventions: [...tribe.inventions],
      whispers: tribe.whispers.slice(-5),
      monumentsBuilt: tribe.monumentsBuilt,
      genome: { ...(tribe.genome || INITIAL_GENOMES[tribeId]) },
      lexicon: (tribe.lexicon || []).map((w) => ({ ...w })),
      laws: (tribe.laws || []).map((l) => ({ ...l })),
      terraformsBuilt: tribe.terraformsBuilt || 0,
      domesticatedHerds: planet.herds.filter((h) => h.domesticatedBy === tribeId).length,
      syncreticPacts: myPacts,
    },
    settlements,
    explorers,
    otherTribes,
    monoliths,
    herds: planet.herds.slice(0, 16).map((h) => ({
      id: h.id,
      species: h.species,
      role: h.role,
      x: h.x,
      y: h.y,
      size: h.size,
      domesticatedBy: h.domesticatedBy || null,
      huntingPressure: Number((h.huntingPressure || 0).toFixed(2)),
    })),
    tiles,
    fertileSites,
    techCatalog: buildTechCatalog(tribe),
  }
}

function moveUnitStep(planet, unit, targetX, targetY, canSail, extraSteps = 0) {
  const steps = (unit.kind === 'canoe' ? 2 : 1) + extraSteps
  for (let s = 0; s < steps; s++) {
    if (unit.x === targetX && unit.y === targetY) break
    let best = null
    let bestScore = Infinity
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      const nx = unit.x + dx
      const ny = unit.y + dy
      const tile = getTile(planet, nx, ny)
      if (!tile) continue
      const walkable = canSail ? tile.biome !== 'volcano' : tile.passable
      if (!walkable) continue
      const d = dist(nx, ny, targetX, targetY)
      if (d < bestScore) {
        bestScore = d
        best = tile
      }
    }
    if (!best || bestScore >= dist(unit.x, unit.y, targetX, targetY) + 0.05) break
    unit.x = best.x
    unit.y = best.y
  }
}

export function checkExplorerEncounters(planet, tribeId, explorer) {
  const tribe = planet.tribes[tribeId]

  // Check Ancient Monolith discovery
  for (const mono of planet.monoliths) {
    if (!mono.discoveredBy.includes(tribeId) && dist(explorer.x, explorer.y, mono.x, mono.y) <= 1.6) {
      mono.discoveredBy.push(tribeId)
      const monoLore = hasTribeLaw(tribe, 'monolith_tithe') ? 45 : 30
      tribe.lore += monoLore
      tribe.harmony = clamp(tribe.harmony + 10, 10, 100)
      tribe.monolithsDiscovered += 1
      tribe.telemetry.push(`Epoch ${planet.epoch}: discovered ${mono.name} (${mono.rune}), gaining +${monoLore} Lore!`)
      if (tribe.telemetry.length > 10) tribe.telemetry.shift()
      pushEffect(planet, {
        type: 'discovery',
        x: mono.x,
        y: mono.y,
        radius: 2.5,
        color: tribe.color,
        label: `${tribe.name} decoded ${mono.name}`,
      })
      pushChronicle(planet, {
        kind: 'monolith',
        tribeId,
        title: `${tribe.name} Decodes ${mono.name}`,
        text: `${tribe.name} scouts reached ${mono.name} at (${mono.x}, ${mono.y}), unlocking ancient planetary lore.`,
      })
      queueTrigger(planet, {
        kind: 'monolith',
        tribeId,
        monolithName: mono.name,
        detail: `${tribe.name} discovered the Ancient Monolith "${mono.name}" (${mono.rune}) and awakened new civilization insight.`,
      })
    }
  }

  // Check First Contact with other tribes
  for (const otherId of TRIBE_IDS) {
    if (otherId === tribeId) continue
    const rel = tribe.relations[otherId]
    if (rel && rel.status !== 'unknown') continue
    const nearSettlement = planet.settlements.find(
      (s) => s.tribeId === otherId && dist(explorer.x, explorer.y, s.x, s.y) <= 3.2,
    )
    const nearExplorer = planet.explorers.find(
      (e) => e.tribeId === otherId && dist(explorer.x, explorer.y, e.x, e.y) <= 3.0,
    )
    if (nearSettlement || nearExplorer) {
      // Mark provisional neutral immediately so we don't double-queue
      tribe.relations[otherId].status = 'neutral'
      tribe.relations[otherId].metEpoch = planet.epoch
      planet.tribes[otherId].relations[tribeId].status = 'neutral'
      planet.tribes[otherId].relations[tribeId].metEpoch = planet.epoch
      const spot = nearSettlement || nearExplorer
      exchangeLoanword(planet, tribeId, otherId)
      exchangeLoanword(planet, otherId, tribeId)
      pushEffect(planet, {
        type: 'contact',
        x: spot.x,
        y: spot.y,
        radius: 2.2,
        color: '#fef08a',
        label: `First Contact`,
      })
      queueTrigger(planet, {
        kind: 'first_contact',
        tribeA: tribeId,
        tribeB: otherId,
        x: spot.x,
        y: spot.y,
        detail: `${tribe.name} ${explorer.kind === 'canoe' ? 'voyagers' : 'scouts'} met the ${planet.tribes[otherId].name} near (${spot.x}, ${spot.y}).`,
      })
    }
  }
}

export function executeTribeActions(planet, tribeId, rawActions = []) {
  const tribe = planet.tribes[tribeId]
  const techSet = new Set(tribe.inventions)
  const genome = tribe.genome || INITIAL_GENOMES[tribeId]
  const actions = Array.isArray(rawActions) ? rawActions.slice(0, 10) : []
  const logs = []
  const usedTypes = new Set()
  let mutationsUsed = 0
  let wordsCoined = 0
  let terraformsUsed = 0
  let lawsEnacted = 0

  for (const act of actions) {
    if (!act || typeof act !== 'object') continue
    const type = String(act.type || '')

    if (type === 'enactLaw' && lawsEnacted < 1) {
      const l = enactTribalLaw(planet, tribeId, act.lawKind || act.kind, act.rule)
      if (l.ok) {
        lawsEnacted++
        logs.push(`${l.updated ? 'Amended' : 'Enacted'} law ${l.law.sigil} ${l.law.label}`)
      }
      continue
    }

    if (type === 'terraform' && terraformsUsed < 2) {
      const tf = applyTerraform(planet, tribeId, act.x, act.y, act.kind)
      if (tf.ok) {
        terraformsUsed++
        logs.push(`Terraformed ${tf.label} at (${tf.x},${tf.y})`)
      }
      continue
    }

    if (type === 'mutateGenome' && mutationsUsed < 2) {
      const m = mutateTribeGenome(tribe, act.trait, act.delta, planet.epoch)
      if (m.ok) {
        mutationsUsed++
        const sign = m.delta >= 0 ? '+' : ''
        logs.push(`Evolved ${m.trait} (${sign}${m.delta.toFixed(2)})`)
      }
      continue
    }

    if (type === 'coinWord' && wordsCoined < 2) {
      const c = coinTribeWord(planet, tribeId, act.concept, act.glyph, act.word)
      if (c.ok) {
        wordsCoined++
        logs.push(`Coined ${c.entry.glyph} "${c.entry.word}" (${c.entry.concept})`)
      }
      continue
    }

    if (type === 'forage' && !usedTypes.has('harvest')) {
      const s =
        planet.settlements.find((it) => it.id === act.settlementId && it.tribeId === tribeId) ||
        planet.settlements.find((it) => it.tribeId === tribeId)
      if (!s) continue
      const tile = getTile(planet, s.x, s.y)
      const floraBonus = Math.round((tile?.flora || 30) * 0.14)
      const hasSanctuaryNearby = planet.tiles.some(
        (t) => (t.terraform === 'grove' || t.terraform === 'shrine') && dist(t.x, t.y, s.x, s.y) <= 2.6,
      )
      const hasDomesticated = planet.herds.some((h) => h.domesticatedBy === tribeId && dist(h.x, h.y, s.x, s.y) <= 3.5)
      const wildHerdsNear = planet.herds.filter((h) => h.role === 'herbivore' && !h.domesticatedBy && dist(h.x, h.y, s.x, s.y) <= 3.2)
      const herdBonus = (wildHerdsNear.length ? 4 : 0) + (hasDomesticated ? 4 : 0)
      const baseFood = 8 + floraBonus + herdBonus + (techSet.has('Fire') ? 3 : 0)
      const foodGain = Math.round(baseFood * (0.78 + (genome.forageEfficiency || 0.5) * 0.5))
      const timberGain = (tile?.biome === 'forest' ? 6 : 3) + (genome.craftsmanship >= 0.65 ? 1 : 0)
      const stoneGain = (tile?.biome === 'mountain' ? 4 : 1) + (genome.craftsmanship >= 0.6 ? 1 : 0)
      tribe.food += foodGain
      tribe.timber += timberGain
      tribe.stone += stoneGain
      if (hasTribeLaw(tribe, 'monolith_tithe') && stoneGain > 0) {
        tribe.lore += Math.max(2, stoneGain * 2)
      }
      if (tile) {
        const hasForestTaboo = hasTribeLaw(tribe, 'forest_taboo')
        const hasConservation = tile.terraform === 'grove' || tile.terraform === 'terrace' || hasSanctuaryNearby || hasForestTaboo
        if (tile.flora > 14) tile.flora = Math.max(8, tile.flora - (hasConservation ? 2 : 6))
        if (hasForestTaboo) {
          tribe.harmony = clamp(tribe.harmony + 2, 10, 100)
        }
        // Over-logging forests without grove/terrace conservation or Forest Taboo reduces moisture & builds deforestation stress
        if (!hasConservation && (tile.biome === 'forest' || tile.flora < 38)) {
          tile.loggingPressure = (tile.loggingPressure || 0) + 1
          if (tile.loggingPressure >= 1.5 || tile.flora < 35) {
            tile.deforestation = clamp(Number(((tile.deforestation || 0) + 0.24).toFixed(3)), 0, 1)
            tile.moisture = clamp(Number((tile.moisture - 0.045).toFixed(3)), 0.08, 0.98)
          }
        }
      }
      // Hunting wild herds without sanctuary or Herd Sanctuary law raises hunting pressure -> herds adapt & migrate away
      if (!hasSanctuaryNearby && !hasTribeLaw(tribe, 'herd_sanctuary')) {
        for (const h of wildHerdsNear) {
          h.huntingPressure = clamp(Number(((h.huntingPressure || 0) + 0.35).toFixed(3)), 0, 1)
        }
      }
      usedTypes.add('harvest')
      logs.push(`Foraged +${foodGain} food, +${timberGain} timber at ${s.name}`)
      continue
    }

    if (type === 'farm' && !usedTypes.has('harvest')) {
      const s =
        planet.settlements.find((it) => it.id === act.settlementId && it.tribeId === tribeId) ||
        planet.settlements.find((it) => it.tribeId === tribeId)
      if (!s) continue
      const tile = getTile(planet, s.x, s.y)
      const agriBonus = techSet.has('Agriculture') ? 10 : 0
      const moistBonus = Math.round((tile?.moisture || 0.5) * 10)
      const tfFarmBonus = planet.tiles.some(
        (t) => (t.terraform === 'terrace' || t.terraform === 'canal') && dist(t.x, t.y, s.x, s.y) <= 2.5,
      )
        ? 5
        : 0
      const domBonus = planet.herds.some((h) => h.domesticatedBy === tribeId && dist(h.x, h.y, s.x, s.y) <= 3.5) ? 3 : 0
      const foodGain = Math.round((11 + agriBonus + moistBonus + tfFarmBonus + domBonus) * (0.8 + (genome.forageEfficiency || 0.5) * 0.45))
      const timberGain = 3
      tribe.food += foodGain
      tribe.timber += timberGain
      tribe.harmony = clamp(tribe.harmony + 2, 10, 100)
      usedTypes.add('harvest')
      logs.push(`Farmed +${foodGain} food at ${s.name}`)
      continue
    }

    if (type === 'buildSettlement' && !usedTypes.has('buildSettlement')) {
      const mySets = planet.settlements.filter((s) => s.tribeId === tribeId)
      if (mySets.length >= 4) continue
      const rx = clamp(Math.round(Number(act.x) || 0), 0, COLS - 1)
      const ry = clamp(Math.round(Number(act.y) || 0), 0, ROWS - 1)
      const tile = getTile(planet, rx, ry)
      if (!tile || !tile.habitable || tile.settlementId) continue
      if (planet.settlements.some((s) => dist(s.x, s.y, rx, ry) < 2.5)) continue
      const foodCost = 14
      const timberCost = 14
      const stoneCost = mySets.length >= 2 ? 8 : 0
      if (tribe.food < foodCost || tribe.timber < timberCost || tribe.stone < stoneCost) continue
      tribe.food -= foodCost
      tribe.timber -= timberCost
      tribe.stone -= stoneCost
      const pool = TRIBE_META[tribeId].settlementNames
      const name = String(act.name || pool[(mySets.length - 1) % pool.length] || `${tribe.name} Outpost`).slice(0, 26)
      const sid = `s-${planet.nextId++}`
      planet.settlements.push({
        id: sid,
        tribeId,
        name,
        x: rx,
        y: ry,
        tier: techSet.has('Masonry') ? 2 : 1,
        pop: 8,
        campfire: true,
        hasMonument: false,
        foodStore: 12,
      })
      tile.settlementId = sid
      tile.owner = tribeId
      claimTerritory(planet, tribeId, rx, ry, 2.2)
      usedTypes.add('buildSettlement')
      pushEffect(planet, { type: 'settlement', x: rx, y: ry, radius: 2.0, color: tribe.color, label: name })
      pushChronicle(planet, {
        kind: 'expansion',
        tribeId,
        title: `${name} Founded`,
        text: `${tribe.name} established the new settlement of ${name} on (${rx}, ${ry}).`,
      })
      logs.push(`Founded settlement ${name} at (${rx},${ry})`)
      continue
    }

    if (type === 'craftBoat' && !usedTypes.has('craftBoat')) {
      if (!techSet.has('Canoes')) continue
      const myBoats = planet.explorers.filter((e) => e.tribeId === tribeId && e.kind === 'canoe')
      const boatCost = Math.max(8, Math.round(14 - (genome.seafaring || 0.5) * 5))
      if (myBoats.length >= 2 || tribe.timber < boatCost) continue
      const coastalSet =
        planet.settlements.find((s) => s.id === act.settlementId && s.tribeId === tribeId && getTile(planet, s.x, s.y)?.coastal) ||
        planet.settlements.find((s) => s.tribeId === tribeId && getTile(planet, s.x, s.y)?.coastal) ||
        planet.settlements.find((s) => s.tribeId === tribeId)
      if (!coastalSet) continue
      // Find adjacent water tile if available
      let spawnX = coastalSet.x
      let spawnY = coastalSet.y
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nt = getTile(planet, coastalSet.x + dx, coastalSet.y + dy)
        if (nt && isWaterBiome(nt.biome)) {
          spawnX = nt.x
          spawnY = nt.y
          break
        }
      }
      tribe.timber -= boatCost
      const boatId = `e-${planet.nextId++}`
      planet.explorers.push({
        id: boatId,
        tribeId,
        kind: 'canoe',
        x: spawnX,
        y: spawnY,
        hp: 100,
        cargo: 0,
        targetX: spawnX,
        targetY: spawnY,
        label: `${tribe.name} Outrigger`,
      })
      usedTypes.add('craftBoat')
      pushEffect(planet, { type: 'boat', x: spawnX, y: spawnY, radius: 1.6, color: '#2dd4bf', label: 'Outrigger Launched' })
      logs.push(`Crafted outrigger canoe at ${coastalSet.name}`)
      continue
    }

    if (type === 'explore') {
      const exp =
        planet.explorers.find((e) => e.id === act.explorerId && e.tribeId === tribeId) ||
        planet.explorers.find((e) => e.tribeId === tribeId)
      if (!exp) continue
      const tx = clamp(Math.round(Number(act.x) || 0), 0, COLS - 1)
      const ty = clamp(Math.round(Number(act.y) || 0), 0, ROWS - 1)
      exp.targetX = tx
      exp.targetY = ty
      const canSail = exp.kind === 'canoe' || techSet.has('Canoes')
      if (canSail && exp.kind !== 'canoe' && isWaterBiome(getTile(planet, tx, ty)?.biome)) {
        // Land bands still need a canoe to cross deep water unless near coast
      }
      const extraSeaSteps =
        (exp.kind === 'canoe' && (genome.seafaring || 0) >= 0.72 ? 1 : 0) +
        (exp.kind === 'canoe' && hasTribeLaw(tribe, 'open_harbor') ? 1 : 0)
      moveUnitStep(planet, exp, tx, ty, exp.kind === 'canoe', extraSeaSteps)
      const stoneFound = getTile(planet, exp.x, exp.y)?.biome === 'mountain' ? 4 : 1
      tribe.lore +=
        (exp.kind === 'canoe' && (genome.seafaring || 0) >= 0.65 ? 3 : 2) +
        (hasTribeLaw(tribe, 'monolith_tithe') ? stoneFound + 1 : 0)
      tribe.stone += stoneFound
      checkExplorerEncounters(planet, tribeId, exp)
      logs.push(`${exp.kind === 'canoe' ? 'Sailed' : 'Explored'} toward (${tx},${ty}) -> (${exp.x},${exp.y})`)
      continue
    }

    if (type === 'tradeWith' && !usedTypes.has('diplomacy')) {
      const otherId = act.otherTribeId
      if (!otherId || !planet.tribes[otherId] || otherId === tribeId) continue
      const rel = tribe.relations[otherId]
      if (!rel || rel.status === 'unknown' || rel.status === 'war') continue
      const offer = ['food', 'timber', 'stone', 'lore'].includes(act.offer) ? act.offer : 'timber'
      const request = ['food', 'timber', 'stone', 'lore'].includes(act.request) ? act.request : 'food'
      if (offer === request || tribe[offer] < 8) continue
      const partner = planet.tribes[otherId]
      const amt = 8
      const diploBoost = Math.round((genome.diplomacyAffinity || 0.5) * 4)
      const hasOpenHarbor = hasTribeLaw(tribe, 'open_harbor') || hasTribeLaw(partner, 'open_harbor')
      const baseGain = (techSet.has('Diplomacy') ? 13 : 10) + diploBoost
      const gain = hasOpenHarbor ? baseGain * 2 : baseGain
      tribe[offer] -= amt
      partner[offer] += amt
      tribe[request] += gain
      partner[request] = Math.max(4, partner[request] - 4)
      tribe.lore += hasOpenHarbor ? 6 : 3
      const trustBoost = 5 + Math.round((genome.diplomacyAffinity || 0.5) * 5) + (hasOpenHarbor ? 4 : 0)
      rel.trust = clamp(rel.trust + trustBoost, -100, 100)
      partner.relations[tribeId].trust = clamp(partner.relations[tribeId].trust + trustBoost, -100, 100)
      const loanA = exchangeLoanword(planet, tribeId, otherId)
      const loanB = exchangeLoanword(planet, otherId, tribeId)
      let extraLoan = null
      if (hasOpenHarbor) {
        const extraA = exchangeLoanword(planet, tribeId, otherId)
        const extraB = exchangeLoanword(planet, otherId, tribeId)
        extraLoan = extraB || extraA
      }
      if (rel.trust >= 25 && rel.status === 'neutral') {
        rel.status = 'trade'
        partner.relations[tribeId].status = 'trade'
      }
      if (rel.trust >= 55 && techSet.has('Diplomacy')) {
        rel.status = 'alliance'
        partner.relations[tribeId].status = 'alliance'
      }
      // Advance existing Syncretic Pact wonder or check if >= 3 loanwords + high trust unlocks a new pact!
      for (const pact of planet.syncreticPacts || []) {
        if (!pact.wonderComplete && pact.tribes.includes(tribeId) && pact.tribes.includes(otherId)) {
          pact.wonderProgress = Math.min(100, pact.wonderProgress + (hasOpenHarbor ? 20 : 14))
        }
      }
      evaluateSyncreticPacts(planet)
      usedTypes.add('diplomacy')
      const loanNote = loanA || loanB || extraLoan ? ` (exchanged loanword "${(extraLoan || loanB || loanA).word}"${hasOpenHarbor ? ' ×2 Open Harbor' : ''})` : ''
      logs.push(`Traded ${offer} for ${request} (+${gain}) with ${partner.name}${loanNote}`)
      continue
    }

    if (type === 'raid' && !usedTypes.has('diplomacy')) {
      const otherId = act.otherTribeId
      if (!otherId || !planet.tribes[otherId] || otherId === tribeId) continue
      const rel = tribe.relations[otherId]
      if (!rel || rel.status === 'unknown' || rel.status === 'alliance') continue
      const victim = planet.tribes[otherId]
      const plunderFood = Math.min(10, Math.max(0, victim.food - 6))
      const plunderTimber = Math.min(8, Math.max(0, victim.timber - 4))
      victim.food -= plunderFood
      victim.timber -= plunderTimber
      tribe.food += plunderFood
      tribe.timber += plunderTimber
      tribe.stone += 3
      rel.trust = clamp(rel.trust - 22, -100, 100)
      victim.relations[tribeId].trust = clamp(victim.relations[tribeId].trust - 25, -100, 100)
      rel.status = rel.trust <= -30 ? 'war' : 'rival'
      victim.relations[tribeId].status = rel.status
      const vCap = planet.settlements.find((s) => s.tribeId === otherId)
      if (vCap) {
        pushEffect(planet, { type: 'raid', x: vCap.x, y: vCap.y, radius: 1.8, color: '#fb7185', label: `${tribe.name} Raid` })
        // Raids frighten wildlife herds on raided islands -> drives migration away
        for (const h of planet.herds) {
          if (h.role === 'herbivore' && !h.domesticatedBy && dist(h.x, h.y, vCap.x, vCap.y) <= 5.5) {
            h.huntingPressure = clamp(Number(((h.huntingPressure || 0) + 0.55).toFixed(3)), 0, 1)
          }
        }
      }
      victim.telemetry.push(`Epoch ${planet.epoch}: raided by ${tribe.name}, losing ${plunderFood} food and ${plunderTimber} timber.`)
      usedTypes.add('diplomacy')
      logs.push(`Raided ${victim.name} for +${plunderFood} food, +${plunderTimber} timber`)
      continue
    }

    if (type === 'invent' && !usedTypes.has('invent')) {
      const tech = TECH_BY_NAME[act.tech]
      if (!tech || techSet.has(tech.name)) continue
      if (!tech.requires.every((r) => techSet.has(r))) continue
      if (
        tribe.lore < tech.loreCost ||
        tribe.food < tech.foodCost ||
        tribe.timber < tech.timberCost ||
        tribe.stone < tech.stoneCost
      ) {
        continue
      }
      tribe.lore -= tech.loreCost
      tribe.food -= tech.foodCost
      tribe.timber -= tech.timberCost
      tribe.stone -= tech.stoneCost
      tribe.inventions.push(tech.name)
      techSet.add(tech.name)
      const prevAge = tribe.age
      tribe.age = computeTribeAge(tribe)
      tribe.harmony = clamp(tribe.harmony + 6, 10, 100)
      usedTypes.add('invent')
      const cap = planet.settlements.find((s) => s.tribeId === tribeId)
      if (cap) {
        pushEffect(planet, { type: 'invent', x: cap.x, y: cap.y, radius: 2.2, color: tribe.accent, label: tech.name })
      }
      pushChronicle(planet, {
        kind: 'invention',
        tribeId,
        title: `${tribe.name} Discovers ${tech.name}`,
        text: `${tribe.name} mastered ${tech.name}${tribe.age !== prevAge ? ` and entered the ${tribe.age}` : ''}.`,
      })
      if (tech.name === 'Canoes' || tech.name === 'Solar Monument' || tribe.age !== prevAge) {
        queueTrigger(planet, {
          kind: 'age_milestone',
          tribeId,
          tech: tech.name,
          detail: `${tribe.name} discovered ${tech.name} and entered the ${tribe.age}.`,
        })
      } else {
        queueTrigger(planet, {
          kind: 'tech_unlock',
          tribeId,
          tech: tech.name,
          detail: `${tribe.name} unlocked ${tech.name} and can integrate it into their civilization code.`,
        })
      }
      logs.push(`Invented ${tech.name}`)
      continue
    }

    if (type === 'buildMonument' && !usedTypes.has('monument')) {
      const s =
        planet.settlements.find((it) => it.id === act.settlementId && it.tribeId === tribeId && !it.hasMonument) ||
        planet.settlements.find((it) => it.tribeId === tribeId && !it.hasMonument)
      if (!s) continue
      if (!techSet.has('Masonry') && !techSet.has('Solar Monument')) continue
      if (tribe.stone < 18 || tribe.timber < 14 || tribe.lore < 14) continue
      tribe.stone -= 18
      tribe.timber -= 14
      tribe.lore -= 14
      s.hasMonument = true
      s.tier = 3
      tribe.monumentsBuilt += 1
      tribe.harmony = clamp(tribe.harmony + 15, 10, 100)
      for (const pact of planet.syncreticPacts || []) {
        if (!pact.wonderComplete && pact.tribes.includes(tribeId)) {
          pact.wonderProgress = Math.min(100, pact.wonderProgress + 25)
        }
      }
      tribe.age = computeTribeAge(tribe, planet)
      usedTypes.add('monument')
      pushEffect(planet, {
        type: 'monolith',
        x: s.x,
        y: s.y,
        radius: 3.0,
        color: '#fef08a',
        label: `Solar Monument at ${s.name}`,
      })
      pushChronicle(planet, {
        kind: 'monument',
        tribeId,
        title: `Wonder Raised at ${s.name}`,
        text: `${tribe.name} completed a radiant Solar Monument in ${s.name}, illuminating the archipelago.`,
      })
      queueTrigger(planet, {
        kind: 'monument_built',
        tribeId,
        detail: `${tribe.name} erected a radiant Solar Monument at ${s.name}, ascending into legend.`,
      })
      logs.push(`Built Solar Monument at ${s.name}`)
      continue
    }
  }

  // Fallback survival forage if routine queued nothing valid so tribes never freeze
  if (logs.length === 0) {
    const cap = planet.settlements.find((s) => s.tribeId === tribeId)
    if (cap) {
      tribe.food += 9
      tribe.timber += 3
      logs.push(`Gathered shoreline food at ${cap.name}`)
    }
  }

  tribe.lastAction = logs.join(' · ')
  return logs
}
