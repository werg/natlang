// Exact Living Clockwork Metropolis Simulation Engine for Aether Syndicate.
// Deterministic, self-contained urban economy, sky-rail freight, workshops, unrest/strikes,
// Watchman patrols, Council decrees, treaties/cartels, and 1,000 Civic Standing / Day 16 adjudication.

export const MAX_DAYS = 16
export const SHIFTS_PER_DAY = 4
export const SHIFT_NAMES = ['Dawn', 'High Noon', 'Dusk', 'Nightfall']
export const VICTORY_STANDING = 1000

export const DISTRICT_IDS = ['foundry', 'exchange', 'dockyards', 'spire', 'underworks', 'alchemist']
export const RESOURCE_IDS = ['aether', 'brass', 'clockwork', 'elixirs', 'influence']
export const GUILD_IDS = ['meridian', 'ironwrights', 'velvet', 'soot']
export const RIVAL_IDS = ['ironwrights', 'velvet', 'soot']

export const GUARD_COST = 28
export const SABOTAGE_COST = 48
export const AIRSHIP_COST = 16
export const WHISTLEBLOW_COST = 22
export const RAIL_INSURANCE_COST = 18
export const CARTEL_FEE = 24
export const FUTURE_MARGIN_RATE = 0.25
export const CENTRAL_BANK_SHIFT_INTERVAL = 4

export function getBankMarginRate(city) {
  return Number(city?.centralBank?.marginRate ?? FUTURE_MARGIN_RATE)
}

export function getBankMarginCallMultiple(city) {
  const rate = getBankMarginRate(city)
  if (rate >= 0.3) return 1.25
  if (rate <= 0.18) return 1.55
  return 1.45
}

export const RESOURCE_META = {
  aether: { id: 'aether', name: 'Raw Aether', short: 'AET', basePrice: 15, color: '#38e8c6', symbol: '⚡' },
  brass: { id: 'brass', name: 'Refined Brass', short: 'BRS', basePrice: 18, color: '#e5a94c', symbol: '⚙' },
  clockwork: { id: 'clockwork', name: 'Clockwork', short: 'CLK', basePrice: 34, color: '#f5cb6c', symbol: '⏱' },
  elixirs: { id: 'elixirs', name: 'Arcane Elixirs', short: 'ELX', basePrice: 40, color: '#a86ef7', symbol: '⚗' },
  influence: { id: 'influence', name: 'Council Writs', short: 'INF', basePrice: 48, color: '#61c8ff', symbol: '♛' },
}

export const WORKSHOP_SPECS = {
  aether_tap: {
    kind: 'aether_tap',
    name: 'Aether Siphon',
    cost: { crowns: 95, brass: 2, aether: 0 },
    input: null,
    inputQty: 0,
    output: 'aether',
    outputQty: 3,
    upkeep: 6,
    standingGain: 14,
    unrestDelta: 2,
    preferredDistricts: ['underworks', 'foundry'],
  },
  brass_foundry: {
    kind: 'brass_foundry',
    name: 'Brass Smelter',
    cost: { crowns: 105, brass: 1, aether: 1 },
    input: null,
    inputQty: 0,
    output: 'brass',
    outputQty: 3,
    upkeep: 7,
    standingGain: 16,
    unrestDelta: 3,
    preferredDistricts: ['foundry', 'dockyards'],
  },
  clockwork_mill: {
    kind: 'clockwork_mill',
    name: 'Clockwork Mill',
    cost: { crowns: 140, brass: 3, aether: 1 },
    input: 'brass',
    inputQty: 1,
    output: 'clockwork',
    outputQty: 2,
    upkeep: 9,
    standingGain: 26,
    unrestDelta: 2,
    preferredDistricts: ['foundry', 'exchange'],
  },
  elixir_alembic: {
    kind: 'elixir_alembic',
    name: 'Elixir Alembic',
    cost: { crowns: 145, brass: 2, aether: 2 },
    input: 'aether',
    inputQty: 1,
    output: 'elixirs',
    outputQty: 2,
    upkeep: 9,
    standingGain: 28,
    unrestDelta: 1,
    preferredDistricts: ['alchemist', 'underworks'],
  },
  guild_salon: {
    kind: 'guild_salon',
    name: 'Gilded Salon',
    cost: { crowns: 165, brass: 2, aether: 1 },
    input: null,
    inputQty: 0,
    output: 'influence',
    outputQty: 1,
    upkeep: 11,
    standingGain: 38,
    unrestDelta: -2,
    preferredDistricts: ['spire', 'exchange'],
  },
}

export const DISTRICT_META = {
  foundry: {
    id: 'foundry',
    name: 'Aether Foundry',
    tagline: 'Smelting furnaces, gear-mills & roaring steam stacks',
    specialty: 'clockwork',
    x: 0.21,
    y: 0.56,
    elevation: 0.42,
    neighbors: ['underworks', 'exchange', 'dockyards'],
    priceMult: { aether: 0.96, brass: 0.78, clockwork: 0.88, elixirs: 1.12, influence: 1.05 },
    baseStock: { aether: 18, brass: 28, clockwork: 14, elixirs: 8, influence: 6 },
    baseWatchmen: 2,
    baseUnrest: 24,
  },
  exchange: {
    id: 'exchange',
    name: 'Clockwork Exchange',
    tagline: 'Domed brass bourse, ticker telegraphs & syndicate ledgers',
    specialty: 'brass',
    x: 0.50,
    y: 0.45,
    elevation: 0.65,
    neighbors: ['foundry', 'dockyards', 'spire', 'alchemist', 'underworks'],
    priceMult: { aether: 1.05, brass: 1.08, clockwork: 1.24, elixirs: 1.08, influence: 1.18 },
    baseStock: { aether: 16, brass: 22, clockwork: 18, elixirs: 14, influence: 14 },
    baseWatchmen: 3,
    baseUnrest: 12,
  },
  dockyards: {
    id: 'dockyards',
    name: 'Sky-Dockyards',
    tagline: 'Zeppelin gantries, sky-rail switches & customs cranes',
    specialty: 'brass',
    x: 0.24,
    y: 0.23,
    elevation: 0.78,
    neighbors: ['foundry', 'exchange', 'spire'],
    priceMult: { aether: 1.02, brass: 0.86, clockwork: 1.12, elixirs: 1.04, influence: 0.98 },
    baseStock: { aether: 16, brass: 24, clockwork: 14, elixirs: 12, influence: 8 },
    baseWatchmen: 3,
    baseUnrest: 16,
  },
  spire: {
    id: 'spire',
    name: 'Gilded Spire',
    tagline: 'High Council chamber, cloud salons & Lord Mayor’s Seal',
    specialty: 'influence',
    x: 0.64,
    y: 0.19,
    elevation: 0.96,
    neighbors: ['dockyards', 'exchange', 'alchemist'],
    priceMult: { aether: 1.18, brass: 1.16, clockwork: 1.32, elixirs: 1.36, influence: 1.28 },
    baseStock: { aether: 10, brass: 12, clockwork: 12, elixirs: 10, influence: 18 },
    baseWatchmen: 4,
    baseUnrest: 6,
  },
  underworks: {
    id: 'underworks',
    name: 'Underworks',
    tagline: 'Abyssal aether wells, steam pipes & lantern-lit smugglers',
    specialty: 'aether',
    x: 0.44,
    y: 0.78,
    elevation: 0.16,
    neighbors: ['foundry', 'exchange', 'alchemist'],
    priceMult: { aether: 0.72, brass: 0.94, clockwork: 0.95, elixirs: 0.92, influence: 0.85 },
    baseStock: { aether: 34, brass: 16, clockwork: 8, elixirs: 10, influence: 5 },
    baseWatchmen: 2,
    baseUnrest: 34,
  },
  alchemist: {
    id: 'alchemist',
    name: 'Alchemist Row',
    tagline: 'Emerald distillation spires, tonic vaults & glowing coils',
    specialty: 'elixirs',
    x: 0.80,
    y: 0.56,
    elevation: 0.54,
    neighbors: ['spire', 'exchange', 'underworks'],
    priceMult: { aether: 1.26, brass: 1.04, clockwork: 1.06, elixirs: 0.82, influence: 1.08 },
    baseStock: { aether: 12, brass: 14, clockwork: 10, elixirs: 24, influence: 10 },
    baseWatchmen: 2,
    baseUnrest: 14,
  },
}

export const SKY_RAIL_EDGES = [
  ['foundry', 'exchange'],
  ['foundry', 'dockyards'],
  ['foundry', 'underworks'],
  ['exchange', 'dockyards'],
  ['exchange', 'spire'],
  ['exchange', 'alchemist'],
  ['exchange', 'underworks'],
  ['dockyards', 'spire'],
  ['spire', 'alchemist'],
  ['underworks', 'alchemist'],
]

export const GUILD_META = {
  meridian: {
    id: 'meridian',
    name: 'House Meridian',
    short: 'Meridian',
    leader: 'Lord Factor Aurelius',
    title: 'Grand Architect (You)',
    color: '#f2b84b',
    accent: '#ffe29c',
    homeDistrict: 'exchange',
    archetype: 'Adaptive sky-rail industrialist & civic strategist',
    temperament: 'Measured, enterprising, responsive to player standing orders and urban opportunities',
    operatives: {
      foreman: 'Maren Coil',
      broker: 'Tobias Sterling',
      fixer: 'Nyx Vesper',
    },
  },
  ironwrights: {
    id: 'ironwrights',
    name: 'The Ironwrights',
    short: 'Ironwrights',
    leader: 'Master Forgemaster Bramwell Thorne',
    title: 'Hammer of the Foundry',
    color: '#e06449',
    accent: '#ff9d85',
    homeDistrict: 'foundry',
    archetype: 'Heavy industrial titan & workshop monopolist',
    temperament: 'Blunt, proud, values brass & clockwork production and respects industrial strength',
    operatives: {
      foreman: 'Garrick Piston',
      broker: 'Hilda Rivet',
      fixer: 'Sable Hammer',
    },
  },
  velvet: {
    id: 'velvet',
    name: 'The Velvet Ledger',
    short: 'Velvet Ledger',
    leader: 'Lady Seraphina Vance',
    title: 'First Broker of the Spire',
    color: '#a97cff',
    accent: '#d6beff',
    homeDistrict: 'spire',
    archetype: 'Aristocratic financier, tariff broker & High Council lobbyist',
    temperament: 'Calculating, courteous, ruthless on margins, prizes Civic Standing and lucrative cartels',
    operatives: {
      foreman: 'Clarence Loom',
      broker: 'Evangeline Crown',
      fixer: 'Julian Quill',
    },
  },
  soot: {
    id: 'soot',
    name: 'The Soot Syndicate',
    short: 'Soot Syndicate',
    leader: '"Cinder" Vane',
    title: 'Lantern King of the Underworks',
    color: '#2fd8b4',
    accent: '#8cf5de',
    homeDistrict: 'underworks',
    archetype: 'Black-market aether smuggler, alchemical profiteer & covert saboteur',
    temperament: 'Wry, opportunistic, irreverent toward the Watch, deals pragmatically in secrets and crowns',
    operatives: {
      foreman: 'Kettles Brass',
      broker: 'Pippa Wick',
      fixer: 'Marrow Ash',
    },
  },
}

export const COUNCIL_DECREES = [
  {
    id: 'open_skies',
    title: 'Charter of Open Skies',
    tariffRate: 0.12,
    contrabandBan: false,
    skyRailSubsidy: true,
    note: 'Sky-rail freight costs reduced; moderate 12% bourse tariff.',
  },
  {
    id: 'iron_tariff',
    title: 'High Foundry Tariff Act',
    tariffRate: 0.24,
    contrabandBan: false,
    skyRailSubsidy: false,
    note: '24% customs tariff slows speculative trade; lobbying encouraged.',
  },
  {
    id: 'lantern_edict',
    title: 'Watchman Contraband Edict',
    tariffRate: 0.16,
    contrabandBan: true,
    skyRailSubsidy: false,
    note: 'Strict contraband ban doubles Watchman scrutiny on smugglers.',
  },
  {
    id: 'gilded_exposition',
    title: 'Grand Clockwork Exposition',
    tariffRate: 0.08,
    contrabandBan: false,
    skyRailSubsidy: true,
    note: 'Low 8% tariff and bonus Civic Standing on workshops and fine goods.',
  },
]

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

export function createRng(seed = 2026) {
  let a = Number(seed) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function pairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

export function shortestPathLength(from, to) {
  if (from === to) return 0
  const queue = [{ id: from, d: 0 }]
  const seen = new Set([from])
  while (queue.length) {
    const cur = queue.shift()
    for (const n of DISTRICT_META[cur.id]?.neighbors || []) {
      if (n === to) return cur.d + 1
      if (!seen.has(n)) {
        seen.add(n)
        queue.push({ id: n, d: cur.d + 1 })
      }
    }
  }
  return 2
}

function makeMarketPrice(districtId, resourceId, stock, demand, tariffRate, skyRailSubsidy) {
  const base = RESOURCE_META[resourceId].basePrice
  const mult = DISTRICT_META[districtId].priceMult[resourceId]
  const scarcity = clamp(1 + (demand - stock) / 48, 0.62, 1.65)
  const rawMid = base * mult * scarcity
  const subsidyCut = skyRailSubsidy ? 0.96 : 1
  const buy = Math.max(5, Math.round(rawMid * (1 + tariffRate * 0.45) * subsidyCut))
  const sell = Math.max(4, Math.round(rawMid * (0.94 - tariffRate * 0.25)))
  return { buy, sell }
}

function computeVwap6(tape, fallbackPrice) {
  if (!Array.isArray(tape) || tape.length === 0) return Number((fallbackPrice || 0).toFixed(2))
  const slice = tape.slice(-6)
  let pv = 0
  let v = 0
  for (const row of slice) {
    const vol = Math.max(1, Number(row.volume) || 1)
    pv += Number(row.price || fallbackPrice) * vol
    v += vol
  }
  return Number((v > 0 ? pv / v : fallbackPrice).toFixed(2))
}

function computeMomentumSlope(history) {
  if (!Array.isArray(history) || history.length < 2) return 0
  const ys = history.slice(-6)
  const n = ys.length
  const meanX = (n - 1) / 2
  let meanY = 0
  for (let i = 0; i < n; i++) meanY += ys[i]
  meanY /= n
  let num = 0
  let den = 0
  for (let i = 0; i < n; i++) {
    const dx = i - meanX
    num += dx * (ys[i] - meanY)
    den += dx * dx
  }
  return den > 0 ? Number((num / den).toFixed(3)) : 0
}

export function recomputeMarketPrices(city) {
  for (const id of DISTRICT_IDS) {
    const d = city.districts[id]
    for (const r of RESOURCE_IDS) {
      const m = d.market[r]
      const prevBuy = m.buy
      const { buy, sell } = makeMarketPrice(id, r, m.stock, m.demand, city.council.tariffRate, city.council.skyRailSubsidy)
      m.buy = buy
      m.sell = sell
      m.trend = prevBuy ? buy - prevBuy : 0
      const midPrice = Number(((buy + sell) / 2).toFixed(2))
      m.midPrice = midPrice
      m.spreadBps = Math.round(((buy - sell) / Math.max(1, midPrice)) * 10000)
      m.history.push(midPrice)
      if (m.history.length > 16) m.history.shift()
      if (!Array.isArray(m.tape)) m.tape = []
      const vol = Math.max(2, (m.pendingVolume || 0) + Math.round((m.stock + m.demand) * 0.14))
      m.pendingVolume = 0
      m.tape.push({ tick: city.tick, price: midPrice, volume: vol })
      if (m.tape.length > 12) m.tape.shift()
      m.vwap6 = computeVwap6(m.tape, midPrice)
      m.slope = computeMomentumSlope(m.history)
    }
  }
}

export function createCity({ seed = 2026 } = {}) {
  const rng = createRng(seed)
  const districts = {}

  for (const id of DISTRICT_IDS) {
    const meta = DISTRICT_META[id]
    const market = {}
    for (const r of RESOURCE_IDS) {
      const stock = meta.baseStock[r] + Math.round((rng() - 0.5) * 4)
      const demand = meta.baseStock[r] + (meta.priceMult[r] > 1.05 ? 6 : meta.priceMult[r] < 0.9 ? -5 : 1)
      const { buy, sell } = makeMarketPrice(id, r, stock, demand, 0.12, true)
      const midPrice = Number(((buy + sell) / 2).toFixed(2))
      const spreadBps = Math.round(((buy - sell) / Math.max(1, midPrice)) * 10000)
      const histSeed = [
        Number((midPrice * (0.93 + rng() * 0.09)).toFixed(2)),
        Number((midPrice * (1.03 - rng() * 0.08)).toFixed(2)),
        Number((midPrice * (0.95 + rng() * 0.08)).toFixed(2)),
        Number((midPrice * (1.02 - rng() * 0.07)).toFixed(2)),
        Number((midPrice * (0.97 + rng() * 0.05)).toFixed(2)),
        midPrice,
      ]
      const tapeSeed = histSeed.map((p, i) => ({
        tick: i - 5,
        price: p,
        volume: Math.max(3, Math.round((stock + demand) * (0.13 + ((i % 3) * 0.03)))),
      }))
      market[r] = {
        stock,
        demand,
        buy,
        sell,
        trend: 0,
        midPrice,
        spreadBps,
        vwap6: computeVwap6(tapeSeed, midPrice),
        slope: computeMomentumSlope(histSeed),
        history: histSeed,
        tape: tapeSeed,
        pendingVolume: 0,
      }
    }
    districts[id] = {
      id,
      name: meta.name,
      tagline: meta.tagline,
      specialty: meta.specialty,
      x: meta.x,
      y: meta.y,
      elevation: meta.elevation,
      neighbors: [...meta.neighbors],
      unrest: meta.baseUnrest,
      strike: false,
      watchmen: meta.baseWatchmen,
      prosperity: 56 + Math.round(rng() * 14),
      guardsByGuild: { meridian: 0, ironwrights: 0, velvet: 0, soot: 0 },
      market,
      lastEvent: null,
    }
  }

  const guilds = {}
  for (const id of GUILD_IDS) {
    const meta = GUILD_META[id]
    guilds[id] = {
      id,
      name: meta.name,
      short: meta.short,
      leader: meta.leader,
      title: meta.title,
      color: meta.color,
      accent: meta.accent,
      homeDistrict: meta.homeDistrict,
      operatives: { ...meta.operatives },
      crowns: id === 'meridian' ? 280 : id === 'velvet' ? 300 : 270,
      standing: id === 'meridian' ? 140 : id === 'velvet' ? 155 : id === 'ironwrights' ? 145 : 125,
      heat: id === 'soot' ? 22 : 6,
      councilFavor: id === 'velvet' ? 16 : 8,
      marginLocked: 0,
      futuresPnl: 0,
      squeezesTriggered: 0,
      squeezesSuffered: 0,
      inventory: {
        aether: id === 'soot' ? 6 : 3,
        brass: id === 'ironwrights' ? 6 : 3,
        clockwork: id === 'meridian' ? 2 : 1,
        elixirs: id === 'soot' ? 2 : 1,
        influence: id === 'velvet' ? 2 : 1,
      },
      lastActions: [],
      profitToday: 0,
      recentHighlights: [],
      doctrineVersion: 1,
    }
  }

  // Starting workshops (1 per guild in their signature district)
  let nextWorkshopId = 1
  const workshops = [
    { id: `ws-${nextWorkshopId++}`, guildId: 'meridian', districtId: 'exchange', kind: 'clockwork_mill', level: 1, active: true },
    { id: `ws-${nextWorkshopId++}`, guildId: 'ironwrights', districtId: 'foundry', kind: 'brass_foundry', level: 1, active: true },
    { id: `ws-${nextWorkshopId++}`, guildId: 'velvet', districtId: 'spire', kind: 'guild_salon', level: 1, active: true },
    { id: `ws-${nextWorkshopId++}`, guildId: 'soot', districtId: 'underworks', kind: 'aether_tap', level: 1, active: true },
  ]

  // Pairwise diplomacy & pacts
  const diplomacy = {}
  for (let i = 0; i < GUILD_IDS.length; i++) {
    for (let j = i + 1; j < GUILD_IDS.length; j++) {
      const a = GUILD_IDS[i]
      const b = GUILD_IDS[j]
      const key = pairKey(a, b)
      diplomacy[key] = {
        a,
        b,
        pact: 'none',
        relation: key.includes('velvet') && key.includes('soot') ? -18 : key.includes('ironwrights') && key.includes('meridian') ? 6 : 0,
        history: [],
      }
    }
  }

  // Ambient sky-rail freight trams for lively metropolis feel
  const trams = SKY_RAIL_EDGES.slice(0, 6).map(([from, to], idx) => ({
    id: `tram-${idx + 1}`,
    from,
    to,
    progress: (idx * 0.17) % 1,
    dir: idx % 2 === 0 ? 1 : -1,
    cargo: RESOURCE_IDS[idx % RESOURCE_IDS.length],
  }))

  // Live Sky-Rail Corridor status & Guild Freight Insurance registry
  const railCorridors = {}
  for (const [a, b] of SKY_RAIL_EDGES) {
    const id = pairKey(a, b)
    railCorridors[id] = {
      id,
      from: a,
      to: b,
      status: 'clear',
      delayMult: 1,
      cause: 'none',
      shiftsLeft: 0,
      insuredBy: [],
    }
  }

  const city = {
    seed,
    rngState: seed,
    tick: 0,
    day: 1,
    shiftIndex: 0,
    shiftName: SHIFT_NAMES[0],
    maxDays: MAX_DAYS,
    victoryStanding: VICTORY_STANDING,
    districts,
    guilds,
    workshops,
    nextWorkshopId,
    airships: [],
    nextAirshipId: 1,
    limitOrders: [],
    nextLimitOrderId: 1,
    recentFills: [],
    futures: [],
    nextFutureId: 1,
    recentSettlements: [],
    shortSqueezes: [],
    hostileTakeovers: [],
    nextTakeoverId: 1,
    cartelPacts: {},
    centralBank: {
      name: 'Grand Clockwork Bank',
      marginRate: 0.25,
      interestRate: 0.06,
      regime: 'neutral',
      regimeLabel: 'Balanced Reserve',
      lastShiftDay: 1,
      nextShiftDay: 4,
      daysUntilShift: 3,
      marginCallMultiple: 1.45,
      history: [{ day: 1, marginRate: 0.25, regime: 'neutral', label: 'Balanced Reserve' }],
    },
    railCorridors,
    tickerEvents: [
      {
        id: 'tkr-0',
        tick: 0,
        day: 1,
        shift: SHIFT_NAMES[0],
        kind: 'system',
        text: 'BOURSE OPEN · Grand Clockwork Bank 25% Margin · Futures, Quant Backtest & M&A Desk ONLINE',
        color: '#38e8c6',
      },
    ],
    nextTickerId: 1,
    trams,
    diplomacy,
    council: {
      decreeId: 'open_skies',
      decreeTitle: COUNCIL_DECREES[0].title,
      decreeNote: COUNCIL_DECREES[0].note,
      tariffRate: COUNCIL_DECREES[0].tariffRate,
      contrabandBan: COUNCIL_DECREES[0].contrabandBan,
      skyRailSubsidy: COUNCIL_DECREES[0].skyRailSubsidy,
      daysLeft: 3,
      mayorLeader: 'velvet',
      monopolyFreezeDays: 0,
      monopolyFreezeSponsor: null,
      upcomingBill: {
        decreeId: 'iron_tariff',
        title: COUNCIL_DECREES[1].title,
        proposedTariffRate: COUNCIL_DECREES[1].tariffRate,
        proposedContrabandBan: COUNCIL_DECREES[1].contrabandBan,
        proposedSkyRailSubsidy: COUNCIL_DECREES[1].skyRailSubsidy,
        lobbyShift: 0,
      },
    },
    gazettes: [
      {
        day: 1,
        headline: 'SKY-RAILS HUM AS FOUR GUILDS VIE FOR THE SEAL',
        subline: 'The High Council opens the 16-day Civic Charter under low sky-rail tariffs while raw aether floods Underworks.',
        rumor: 'Dockyard brokers whisper that Alchemist Row is desperate for cheap Underworks aether.',
        eventKind: 'skyrail_boom',
        focusDistrict: 'exchange',
        spotlightGuild: 'meridian',
        source: 'seed',
      },
    ],
    floatingEvents: [],
    activityLog: [
      {
        id: 1,
        day: 1,
        shift: 'Dawn',
        guildId: 'meridian',
        kind: 'system',
        text: 'House Meridian opens its Exchange ledger. Reach 1,000 Civic Standing or hold the Lord Mayor’s Seal at Day 16.',
      },
    ],
    nextLogId: 2,
    winner: null,
    winReason: null,
    playerStrategyNotes: [],
  }

  recomputeStandingLeader(city)
  return city
}

function nextRand(city) {
  city.rngState = ((city.rngState || 1) + 0x6d2b79f5) >>> 0
  let t = city.rngState
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export function pushLog(city, { guildId = null, kind = 'event', text }) {
  const entry = {
    id: city.nextLogId++,
    day: city.day,
    shift: city.shiftName,
    guildId,
    kind,
    text: String(text || '').slice(0, 220),
  }
  city.activityLog.unshift(entry)
  if (city.activityLog.length > 80) city.activityLog.length = 80
  return entry
}

export function pushFloatingEvent(city, { districtId, text, color = '#f2b84b', guildId = null }) {
  city.floatingEvents.unshift({
    id: `${city.tick}-${city.floatingEvents.length}-${Math.round(nextRand(city) * 9999)}`,
    tick: city.tick,
    districtId,
    text,
    color,
    guildId,
  })
  if (city.floatingEvents.length > 24) city.floatingEvents.length = 24
}

export function pushTickerEvent(city, { kind = 'fill', text, color = '#38e8c6', guildId = null }) {
  if (!Array.isArray(city.tickerEvents)) city.tickerEvents = []
  city.tickerEvents.unshift({
    id: `tkr-${city.nextTickerId = (city.nextTickerId || 0) + 1}`,
    tick: city.tick,
    day: city.day,
    shift: city.shiftName,
    kind,
    guildId,
    color,
    text: String(text || '').slice(0, 140),
  })
  if (city.tickerEvents.length > 28) city.tickerEvents.length = 28
}

export function getRailCorridor(city, a, b) {
  if (!city?.railCorridors || !a || !b || a === b) return null
  return city.railCorridors[pairKey(a, b)] || null
}

export function disruptRailCorridor(city, a, b, { cause = 'storm', shifts = 4 } = {}) {
  const corr = getRailCorridor(city, a, b)
  if (!corr) return null
  corr.status = 'congested'
  corr.delayMult = 3
  corr.cause = cause
  corr.shiftsLeft = Math.max(corr.shiftsLeft || 0, clamp(Math.round(shifts), 1, 8))
  const labelA = DISTRICT_META[corr.from]?.name?.split(' ')[0] || corr.from
  const labelB = DISTRICT_META[corr.to]?.name?.split(' ')[0] || corr.to
  pushTickerEvent(city, {
    kind: 'rail',
    color: '#ff944d',
    text: `⚠ SKY-RAIL CONGESTED: ${labelA}↔${labelB} (3× delay · ${String(cause).toUpperCase()})`,
  })
  pushFloatingEvent(city, {
    districtId: corr.from,
    text: `⚠ Rail ${cause.toUpperCase()} 3×`,
    color: '#ff944d',
  })
  pushLog(city, {
    kind: 'rail',
    text: `Sky-Rail corridor ${DISTRICT_META[corr.from].name} ↔ ${DISTRICT_META[corr.to].name} congested by ${cause} (3× freight delay for ${corr.shiftsLeft} shifts).`,
  })
  return corr
}

export function repairAllCongestedRails(city, byGuildId = null) {
  let repaired = 0
  for (const corr of Object.values(city.railCorridors || {})) {
    if (corr.status === 'congested') {
      corr.status = 'clear'
      corr.delayMult = 1
      corr.cause = 'none'
      corr.shiftsLeft = 0
      repaired += 1
    }
  }
  if (repaired > 0) {
    const byName = byGuildId && city.guilds[byGuildId] ? city.guilds[byGuildId].short : 'Council'
    pushTickerEvent(city, {
      kind: 'rail_clear',
      color: '#5be09b',
      guildId: byGuildId,
      text: `✓ SKY-RAILS REPAIRED: ${byName} subsidy cleared ${repaired} congested corridor(s)`,
    })
  }
  return repaired
}

export function computeRailStatus(city, guildId = 'meridian') {
  const list = Object.values(city.railCorridors || {}).map((c) => ({
    id: c.id,
    from: c.from,
    to: c.to,
    status: c.status,
    delayMult: c.delayMult,
    cause: c.cause,
    shiftsLeft: c.shiftsLeft,
    insured: Array.isArray(c.insuredBy) && c.insuredBy.includes(guildId),
    insuredBy: [...(c.insuredBy || [])],
    insuranceCost: RAIL_INSURANCE_COST,
  }))
  list.sort((a, b) => (b.status === 'congested' ? 1 : 0) - (a.status === 'congested' ? 1 : 0) || a.id.localeCompare(b.id))
  return list
}

export function computeRouteTransitShifts(city, from, to, guildId = null) {
  if (from === to) return { hops: 0, shifts: 0, congested: false, insured: false }
  const baseHops = Math.max(1, shortestPathLength(from, to))
  const direct = getRailCorridor(city, from, to)
  if (direct) {
    const isCongested = direct.status === 'congested'
    const isInsured = Boolean(guildId && Array.isArray(direct.insuredBy) && direct.insuredBy.includes(guildId))
    if (!isCongested) return { hops: 1, shifts: 1, congested: false, insured: isInsured }
    if (isInsured) return { hops: 1, shifts: 1, congested: true, insured: true }
    return { hops: 1, shifts: direct.delayMult || 3, congested: true, insured: false }
  }

  // Weighted shortest path across sky-rail graph (clear/insured edge = 1, congested = 3)
  const dist = Object.fromEntries(DISTRICT_IDS.map((id) => [id, Infinity]))
  const usedCongested = Object.fromEntries(DISTRICT_IDS.map((id) => [id, false]))
  const usedInsured = Object.fromEntries(DISTRICT_IDS.map((id) => [id, false]))
  dist[from] = 0
  const unvisited = new Set(DISTRICT_IDS)

  while (unvisited.size > 0) {
    let cur = null
    let best = Infinity
    for (const id of unvisited) {
      if (dist[id] < best) {
        best = dist[id]
        cur = id
      }
    }
    if (!cur || cur === to) break
    unvisited.delete(cur)
    for (const n of DISTRICT_META[cur]?.neighbors || []) {
      if (!unvisited.has(n)) continue
      const corr = getRailCorridor(city, cur, n)
      const cong = corr?.status === 'congested'
      const ins = Boolean(guildId && corr?.insuredBy?.includes(guildId))
      const weight = cong && !ins ? corr.delayMult || 3 : 1
      const cand = dist[cur] + weight
      if (cand < dist[n]) {
        dist[n] = cand
        usedCongested[n] = usedCongested[cur] || Boolean(cong)
        usedInsured[n] = usedInsured[cur] || Boolean(cong && ins)
      }
    }
  }
  const shifts = Number.isFinite(dist[to]) ? dist[to] : baseHops
  return {
    hops: baseHops,
    shifts: Math.max(1, shifts),
    congested: Boolean(usedCongested[to]),
    insured: Boolean(usedInsured[to]),
  }
}

export function computeResourceSpotRef(city, resource) {
  const exch = city.districts.exchange?.market?.[resource]
  let maxSell = exch ? exch.sell : 15
  for (const id of DISTRICT_IDS) {
    const s = city.districts[id]?.market?.[resource]?.sell || 0
    if (s > maxSell) maxSell = s
  }
  return Math.max(exch ? exch.buy : 15, maxSell)
}

export function computeFuturesViews(city, viewerGuildId = 'meridian') {
  const bankRate = getBankMarginRate(city)
  const bankRiskBoost = bankRate >= 0.3 ? 0.16 : bankRate <= 0.18 ? -0.06 : 0
  return (city.futures || []).map((f) => {
    const writer = city.guilds[f.writerGuildId]
    const markPrice = computeResourceSpotRef(city, f.resource)
    const writerInv = writer?.inventory?.[f.resource] || 0
    const coveredByInventory = writerInv >= f.qty
    const shortfall = Math.max(0, f.qty - writerInv)
    const unrealizedPnl = Math.round((f.strikePrice - markPrice) * f.qty)
    const priceStress = clamp((markPrice - f.strikePrice) / Math.max(8, f.strikePrice), 0, 1.5)
    const shortSqueezeRisk = coveredByInventory
      ? 0
      : Number(clamp(0.25 + priceStress * 0.65 + (shortfall / Math.max(1, f.qty)) * 0.25 + bankRiskBoost, 0, 1).toFixed(3))
    return {
      id: f.id,
      writerGuildId: f.writerGuildId,
      holderGuildId: f.holderGuildId,
      resource: f.resource,
      qty: f.qty,
      strikePrice: f.strikePrice,
      dueDay: f.dueDay,
      daysLeft: Math.max(0, f.dueDay - city.day),
      postedMargin: f.postedMargin,
      markPrice,
      unrealizedPnl,
      coveredByInventory,
      shortfall,
      shortSqueezeRisk,
      isMine: f.writerGuildId === viewerGuildId,
      status: f.status || 'open',
    }
  })
}

/**
 * Deterministic 6-shift historical quant replay over a district's rolling price/volume history.
 * Returns mean-reversion score, Sharpe proxy, and optimal statistical-arbitrage buy/sell bands.
 */
export function computeSpreadBacktest(city, resource, districtId = null) {
  const r = RESOURCE_IDS.includes(resource) ? resource : 'clockwork'
  const dId = districtId && city.districts[districtId] ? districtId : 'exchange'
  const dist = city.districts[dId] || city.districts.exchange
  const m = dist?.market?.[r]
  if (!m) {
    return {
      resource: r,
      districtId: dId,
      sampleShifts: 6,
      meanPrice: 0,
      stdDev: 0,
      currentMid: 0,
      zScore: 0,
      meanReversionScore: 0.5,
      sharpeProxy: 0,
      optimalBuyBand: 5,
      optimalSellBand: 7,
      simulatedPnl: 0,
      winRate: 0.5,
      signal: 'neutral',
    }
  }

  const currentMid = Number((m.midPrice ?? (m.buy + m.sell) / 2).toFixed(2))
  const rawTape = Array.isArray(m.tape) && m.tape.length > 0
    ? m.tape.slice(-6).map((row) => ({ price: Number(row.price || currentMid), volume: Math.max(1, Number(row.volume || 4)) }))
    : (m.history || [currentMid]).slice(-6).map((p) => ({ price: Number(p || currentMid), volume: 4 }))

  // Ensure a full deterministic 6-shift replay window
  const series = rawTape.slice()
  while (series.length < 6) {
    series.unshift({ price: series[0]?.price ?? currentMid, volume: series[0]?.volume ?? 4 })
  }

  const prices = series.map((s) => s.price)
  const vols = series.map((s) => s.volume)
  let pvSum = 0
  let vSum = 0
  let pSum = 0
  for (let i = 0; i < prices.length; i++) {
    pvSum += prices[i] * vols[i]
    vSum += vols[i]
    pSum += prices[i]
  }
  const meanPrice = Number((pSum / prices.length).toFixed(2))
  const vwMean = vSum > 0 ? pvSum / vSum : meanPrice

  let varSum = 0
  for (let i = 0; i < prices.length; i++) {
    const diff = prices[i] - meanPrice
    varSum += diff * diff
  }
  const rawStd = Math.sqrt(varSum / prices.length)
  const stdDev = Number(rawStd.toFixed(3))
  const bandStd = Math.max(0.9, rawStd, meanPrice * 0.035)

  // Lag-1 return autocorrelation & sign-reversal rate for meanReversionScore
  const returns = []
  for (let i = 1; i < prices.length; i++) returns.push(prices[i] - prices[i - 1])
  let reversals = 0
  let pairs = 0
  let cov = 0
  let v0 = 0
  let v1 = 0
  for (let i = 1; i < returns.length; i++) {
    const a = returns[i - 1]
    const b = returns[i]
    if (a * b < 0) reversals += 1
    pairs += 1
    cov += a * b
    v0 += a * a
    v1 += b * b
  }
  const rho1 = v0 > 0 && v1 > 0 ? clamp(cov / Math.sqrt(v0 * v1), -1, 1) : 0
  const reversalRate = pairs > 0 ? reversals / pairs : 0.5
  const spreadRatio = clamp((m.buy - m.sell) / Math.max(1, currentMid), 0.02, 0.35)
  const meanReversionScore = Number(
    clamp(0.42 + (-rho1) * 0.32 + reversalRate * 0.28 - spreadRatio * 0.15, 0.05, 0.99).toFixed(3),
  )

  // Deterministic 6-shift grid replay across mean-reversion band multipliers
  const candidateKs = [0.55, 0.85, 1.2]
  let best = null
  for (const k of candidateKs) {
    const buyBand = Math.max(4, Math.floor(vwMean - k * bandStd))
    const sellBand = Math.max(buyBand + 2, Math.ceil(vwMean + k * bandStd))
    let position = 0
    let entry = vwMean
    let totalPnl = 0
    let wins = 0
    let trades = 0
    const shiftPnls = []

    for (let i = 0; i < prices.length; i++) {
      const px = prices[i]
      const nextPx = i + 1 < prices.length ? prices[i + 1] : currentMid
      let stepPnl = 0
      if (position === 0 && px <= buyBand) {
        position = 1
        entry = px
        // Immediate mark-to-next-shift mean reversion edge
        stepPnl = (nextPx - px) * 0.75
        trades += 1
        if (nextPx >= px) wins += 1
      } else if (position === 1 && px >= sellBand) {
        stepPnl = px - entry
        position = 0
        trades += 1
        if (stepPnl > 0) wins += 1
      } else if (position === 1) {
        stepPnl = (nextPx - px) * 0.5
      } else if (px >= sellBand) {
        // Short/sell-high band edge
        stepPnl = (px - nextPx) * 0.65
        trades += 1
        if (px >= nextPx) wins += 1
      } else {
        // Band-capture baseline when prices oscillate near mean
        stepPnl = (meanReversionScore - 0.45) * (bandStd * 0.35)
      }
      totalPnl += stepPnl
      shiftPnls.push(stepPnl)
    }

    const avgRet = shiftPnls.reduce((s, x) => s + x, 0) / shiftPnls.length
    const retVar = shiftPnls.reduce((s, x) => s + (x - avgRet) * (x - avgRet), 0) / shiftPnls.length
    const retStd = Math.sqrt(retVar)
    const sharpe = Number(clamp((avgRet / Math.max(0.35, retStd)) * Math.sqrt(6), -3.5, 4.5).toFixed(3))
    const winRate = Number((trades > 0 ? wins / trades : clamp(meanReversionScore, 0.25, 0.85)).toFixed(2))
    const cand = {
      buyBand,
      sellBand,
      sharpeProxy: sharpe,
      simulatedPnl: Number(totalPnl.toFixed(2)),
      winRate,
    }
    if (!best || cand.sharpeProxy > best.sharpeProxy || (cand.sharpeProxy === best.sharpeProxy && cand.simulatedPnl > best.simulatedPnl)) {
      best = cand
    }
  }

  const zScore = Number(((currentMid - vwMean) / Math.max(0.75, bandStd)).toFixed(3))
  const signal = currentMid <= best.buyBand ? 'buy' : currentMid >= best.sellBand ? 'sell' : 'neutral'

  return {
    resource: r,
    districtId: dId,
    sampleShifts: 6,
    meanPrice,
    stdDev,
    currentMid,
    zScore,
    meanReversionScore,
    sharpeProxy: best.sharpeProxy,
    optimalBuyBand: best.buyBand,
    optimalSellBand: best.sellBand,
    simulatedPnl: best.simulatedPnl,
    winRate: best.winRate,
    signal,
  }
}

export function computeAllBacktests(city, districtId = 'exchange') {
  const out = {}
  for (const r of RESOURCE_IDS) {
    out[r] = computeSpreadBacktest(city, r, districtId)
  }
  return out
}

/** Inventory all hostile workshop takeover targets with valuations & vulnerability flags. */
export function computeTakeoverTargets(city, guildId = 'meridian') {
  const freezeActive = (city.council?.monopolyFreezeDays || 0) > 0
  const targets = []
  for (const ws of city.workshops || []) {
    if (ws.guildId === guildId) continue
    const rival = city.guilds[ws.guildId]
    const dist = city.districts[ws.districtId]
    const spec = WORKSHOP_SPECS[ws.kind]
    if (!rival || !dist || !spec) continue
    const districtStrike = Boolean(dist.strike)
    const underCapitalized = rival.crowns < 130
    const baseValuation = Math.round(spec.cost.crowns * (districtStrike ? 0.55 : underCapitalized ? 0.7 : 0.85))
    const recommendedPremium = districtStrike ? 30 : underCapitalized ? 40 : 65
    const defenseCost = Math.round(recommendedPremium * 1.15 + (districtStrike ? 55 : 20))
    const rivalCanDefend = (!districtStrike && rival.crowns >= defenseCost + 95) || (districtStrike && rival.crowns >= defenseCost + 180)
    targets.push({
      rivalId: ws.guildId,
      districtId: ws.districtId,
      workshopId: ws.id,
      kind: ws.kind,
      workshopName: spec.name,
      baseValuation,
      minTotalCost: baseValuation + 20,
      recommendedPremium,
      rivalCrowns: rival.crowns,
      districtStrike,
      underCapitalized,
      vulnerable: !freezeActive && !rivalCanDefend,
      monopolyFreezeActive: freezeActive,
    })
  }
  targets.sort((a, b) => Number(b.vulnerable) - Number(a.vulnerable) || a.minTotalCost - b.minTotalCost)
  return targets
}

/**
 * Grand Clockwork Bank Aether-Reserve rate shift (every 4 days):
 * Adjusts interest/margin rates across 0.15 (easy credit) -> 0.25 (balanced) -> 0.35 (tight crunch).
 */
export function shiftCentralBankRate(city, forcedRate = null) {
  const cb = city.centralBank
  const prevRate = cb.marginRate

  let nextRate
  if (typeof forcedRate === 'number' && Number.isFinite(forcedRate)) {
    nextRate = clamp(Number(forcedRate.toFixed(2)), 0.15, 0.35)
  } else {
    // Macro policy reaction: overheat / heavy futures -> tighten to 0.35; tight crunch -> ease to 0.15
    const openFutures = (city.futures || []).length
    const avgUnrest = DISTRICT_IDS.reduce((s, id) => s + city.districts[id].unrest, 0) / DISTRICT_IDS.length
    if (prevRate >= 0.3) {
      nextRate = 0.15
    } else if (prevRate <= 0.18) {
      nextRate = 0.35
    } else {
      // From neutral 0.25, shift decisively to either 0.35 (crunch) or 0.15 (easy credit)
      nextRate = openFutures >= 2 || avgUnrest < 22 ? 0.35 : 0.15
    }
  }

  let regime = 'neutral'
  let regimeLabel = 'Balanced Reserve'
  let interestRate = 0.06
  if (nextRate <= 0.18) {
    regime = 'easy_credit'
    regimeLabel = 'Easy Credit Stimulus'
    interestRate = 0.03
  } else if (nextRate >= 0.3) {
    regime = 'tight_crunch'
    regimeLabel = 'Tight Credit Crunch'
    interestRate = 0.11
  }

  cb.marginRate = nextRate
  cb.interestRate = interestRate
  cb.regime = regime
  cb.regimeLabel = regimeLabel
  cb.lastShiftDay = city.day
  cb.nextShiftDay = city.day + CENTRAL_BANK_SHIFT_INTERVAL
  cb.daysUntilShift = CENTRAL_BANK_SHIFT_INTERVAL
  cb.marginCallMultiple = getBankMarginCallMultiple(city)
  cb.history = cb.history || []
  cb.history.unshift({ day: city.day, marginRate: nextRate, regime, label: regimeLabel })
  if (cb.history.length > 10) cb.history.length = 10

  const pct = Math.round(nextRate * 100)
  const prevPct = Math.round(prevRate * 100)
  const dir = nextRate > prevRate ? 'HIKE ▲' : nextRate < prevRate ? 'CUT ▼' : 'HOLD'
  const col = regime === 'tight_crunch' ? '#ff6b6b' : regime === 'easy_credit' ? '#38e8c6' : '#f5cc78'

  pushFloatingEvent(city, {
    districtId: 'exchange',
    text: `🏦 BANK ${dir} ${pct}% Margin`,
    color: col,
  })
  pushTickerEvent(city, {
    kind: 'central_bank',
    color: col,
    text: `🏦 GRAND CLOCKWORK BANK ${dir}: Margin ${prevPct}%→${pct}% (${regimeLabel.toUpperCase()} · Call ${cb.marginCallMultiple}×)`,
  })
  pushLog(city, {
    kind: 'central_bank',
    text: `Grand Clockwork Bank adjusted Aether-Reserve margin rate from ${prevPct}% to ${pct}% (${regimeLabel}; futures margin-call at ${cb.marginCallMultiple}× strike).`,
  })

  return { previousRate: prevRate, marginRate: nextRate, regime, regimeLabel, shifted: prevRate !== nextRate }
}

export function getDiplomacy(city, a, b) {
  if (a === b) return { pact: 'none', relation: 100, history: [] }
  return city.diplomacy[pairKey(a, b)]
}

export function setPact(city, a, b, pact, relationDelta = 0, note = '') {
  if (a === b) return null
  const dip = city.diplomacy[pairKey(a, b)]
  if (!dip) return null
  if (pact && pact !== 'keep') dip.pact = pact
  dip.relation = clamp(dip.relation + Math.round(relationDelta || 0), -100, 100)
  if (note) {
    dip.history.unshift(`Day ${city.day}: ${note}`)
    if (dip.history.length > 12) dip.history.length = 12
  }
  return dip
}

export function recomputeStandingLeader(city) {
  const ranked = [...GUILD_IDS].sort((a, b) => {
    const ga = city.guilds[a]
    const gb = city.guilds[b]
    const sa = ga.standing + ga.councilFavor * 1.5
    const sb = gb.standing + gb.councilFavor * 1.5
    return sb - sa || gb.crowns - ga.crowns
  })
  city.council.mayorLeader = ranked[0]
  return ranked
}

export function checkVictory(city) {
  if (city.winner) return { winner: city.winner, reason: city.winReason }
  const ranked = recomputeStandingLeader(city)
  const top = city.guilds[ranked[0]]
  if (top.standing >= city.victoryStanding) {
    city.winner = top.id
    city.winReason = `${top.name} reached ${Math.round(top.standing)} Civic Standing and claimed the Lord Mayor’s Seal on Day ${city.day}!`
    pushLog(city, { guildId: top.id, kind: 'victory', text: city.winReason })
    return { winner: city.winner, reason: city.winReason }
  }
  if (city.day > city.maxDays) {
    city.winner = top.id
    city.winReason = `Day ${city.maxDays} concluded! ${top.name} holds the Lord Mayor’s Seal with ${Math.round(top.standing)} Civic Standing.`
    pushLog(city, { guildId: top.id, kind: 'victory', text: city.winReason })
    return { winner: city.winner, reason: city.winReason }
  }
  return { winner: null, reason: null }
}

/**
 * Execute a single validated GuildAction for guildId against exact metropolis rules.
 * Returns { ok, role, summary, deltaCrowns, deltaStanding, reason? }.
 */
export function executeGuildAction(city, guildId, rawAction) {
  const guild = city.guilds[guildId]
  if (!guild || !rawAction || typeof rawAction !== 'object') {
    return { ok: false, reason: 'Invalid guild or action.' }
  }
  const type = String(rawAction.type || '')
  const color = guild.color

  if (type === 'buy') {
    const districtId = String(rawAction.districtId || '')
    const resource = String(rawAction.resource || '')
    const qty = clamp(Math.floor(Number(rawAction.qty) || 1), 1, 12)
    const dist = city.districts[districtId]
    if (!dist || !RESOURCE_IDS.includes(resource)) return { ok: false, reason: 'Invalid district or resource.' }
    const m = dist.market[resource]
    const actualQty = Math.min(qty, Math.max(0, Math.floor(m.stock)))
    if (actualQty <= 0) return { ok: false, reason: `No ${resource} stock available in ${dist.name}.` }
    // Cartel discount if allied with a guild that owns workshops here
    let discount = 1
    for (const ws of city.workshops) {
      if (ws.districtId === districtId && ws.guildId !== guildId && getDiplomacy(city, guildId, ws.guildId)?.pact === 'cartel') {
        discount = 0.92
        break
      }
    }
    const unitCost = Math.max(4, Math.round(m.buy * discount))
    const totalCost = unitCost * actualQty
    if (guild.crowns < totalCost) return { ok: false, reason: `Need ${totalCost} crowns (have ${guild.crowns}).` }
    guild.crowns -= totalCost
    guild.inventory[resource] += actualQty
    m.stock = Math.max(1, m.stock - actualQty)
    m.demand = clamp(m.demand + Math.ceil(actualQty * 0.4), 6, 44)
    m.pendingVolume = (m.pendingVolume || 0) + actualQty
    guild.profitToday -= totalCost
    const standingGain = Math.min(8, Math.ceil(actualQty * 0.6))
    guild.standing += standingGain
    const summary = `${guild.operatives.broker} bought ${actualQty} ${resource} in ${dist.name} for ${totalCost}cr`
    pushFloatingEvent(city, { districtId, text: `-${totalCost}cr · +${actualQty} ${RESOURCE_META[resource].short}`, color, guildId })
    return { ok: true, role: 'broker', summary, deltaCrowns: -totalCost, deltaStanding: standingGain }
  }

  if (type === 'sell') {
    const districtId = String(rawAction.districtId || '')
    const resource = String(rawAction.resource || '')
    const qty = clamp(Math.floor(Number(rawAction.qty) || 1), 1, 12)
    const dist = city.districts[districtId]
    if (!dist || !RESOURCE_IDS.includes(resource)) return { ok: false, reason: 'Invalid district or resource.' }
    const avail = guild.inventory[resource] || 0
    const actualQty = Math.min(qty, avail)
    if (actualQty <= 0) return { ok: false, reason: `Guild holds no ${resource} to sell.` }
    const m = dist.market[resource]
    let cartelBonus = 1
    for (const other of GUILD_IDS) {
      if (other !== guildId && getDiplomacy(city, guildId, other)?.pact === 'cartel') {
        const pactInfo = city.cartelPacts?.[pairKey(guildId, other)]
        if (pactInfo && pactInfo.resource === resource) {
          cartelBonus = 1.12
          break
        }
        cartelBonus = Math.max(cartelBonus, 1.07)
      }
    }
    const unitPrice = Math.max(4, Math.round(m.sell * cartelBonus))
    const revenue = unitPrice * actualQty
    guild.inventory[resource] -= actualQty
    guild.crowns += revenue
    guild.profitToday += revenue
    m.stock = clamp(m.stock + actualQty, 2, 50)
    m.demand = Math.max(5, m.demand - Math.ceil(actualQty * 0.35))
    m.pendingVolume = (m.pendingVolume || 0) + actualQty
    const standingGain = Math.min(14, Math.round(revenue / 22) + (resource === 'clockwork' || resource === 'elixirs' ? 2 : 1))
    guild.standing += standingGain
    dist.prosperity = clamp(dist.prosperity + 2, 10, 100)
    const summary = `${guild.operatives.broker} sold ${actualQty} ${resource} in ${dist.name} (+${revenue}cr, +${standingGain} St)`
    pushFloatingEvent(city, { districtId, text: `+${revenue}cr (${RESOURCE_META[resource].short})`, color, guildId })
    return { ok: true, role: 'broker', summary, deltaCrowns: revenue, deltaStanding: standingGain }
  }

  if (type === 'placeLimitOrder') {
    const districtId = String(rawAction.districtId || '')
    const resource = String(rawAction.resource || '')
    const side = String(rawAction.side || '').toLowerCase()
    const qty = clamp(Math.floor(Number(rawAction.qty) || 1), 1, 12)
    const limitPrice = Math.max(4, Math.round(Number(rawAction.limitPrice) || 0))
    const dist = city.districts[districtId]
    if (!dist || !RESOURCE_IDS.includes(resource) || (side !== 'buy' && side !== 'sell')) {
      return { ok: false, reason: 'Invalid limit order district, resource, or side.' }
    }
    const openByGuild = (city.limitOrders || []).filter((o) => o.guildId === guildId)
    if (openByGuild.length >= 8) {
      return { ok: false, reason: 'Max 8 active resting limit orders per guild.' }
    }
    const m = dist.market[resource]
    if (side === 'buy') {
      if (guild.crowns < limitPrice * qty) {
        return { ok: false, reason: `Need ${limitPrice * qty}cr to back limit BUY ${qty} ${resource} @ ${limitPrice}cr.` }
      }
      // Immediate marketable fill if ask already <= limitPrice
      if (m.buy <= limitPrice && m.stock > 0) {
        const execPrice = Math.min(limitPrice, m.buy)
        const actualQty = Math.min(qty, Math.floor(m.stock), Math.floor(guild.crowns / execPrice))
        if (actualQty > 0) {
          const totalCost = execPrice * actualQty
          guild.crowns -= totalCost
          guild.inventory[resource] += actualQty
          m.stock = Math.max(1, m.stock - actualQty)
          m.demand = clamp(m.demand + Math.ceil(actualQty * 0.35), 6, 44)
          m.pendingVolume = (m.pendingVolume || 0) + actualQty
          guild.profitToday -= totalCost
          const stGain = Math.min(8, Math.ceil(actualQty * 0.6))
          guild.standing += stGain
          const fill = {
            id: `fill-${city.tick}-${city.nextLimitOrderId++}`,
            tick: city.tick,
            day: city.day,
            shift: city.shiftName,
            guildId,
            districtId,
            resource,
            side: 'buy',
            qty: actualQty,
            execPrice,
            limitPrice,
            immediate: true,
          }
          city.recentFills.unshift(fill)
          if (city.recentFills.length > 24) city.recentFills.length = 24
          pushTickerEvent(city, {
            kind: 'fill',
            color,
            guildId,
            text: `⚡ FILL BUY ${actualQty} ${RESOURCE_META[resource].short} @ ${execPrice}cr · ${guild.short} (${dist.name.split(' ')[0]})`,
          })
          const summary = `${guild.operatives.broker} filled LIMIT BUY ${actualQty} ${resource} @ ${execPrice}cr in ${dist.name}`
          pushFloatingEvent(city, { districtId, text: `⚡ LMT BUY ${actualQty} ${RESOURCE_META[resource].short}@${execPrice}`, color, guildId })
          return { ok: true, role: 'broker', summary, deltaCrowns: -totalCost, deltaStanding: stGain, filledImmediately: true }
        }
      }
    } else {
      const avail = guild.inventory[resource] || 0
      if (avail <= 0) return { ok: false, reason: `Guild holds no ${resource} to back limit SELL.` }
      // Immediate marketable fill if bid already >= limitPrice
      if (m.sell >= limitPrice) {
        const execPrice = Math.max(limitPrice, m.sell)
        const actualQty = Math.min(qty, avail)
        const revenue = execPrice * actualQty
        guild.inventory[resource] -= actualQty
        guild.crowns += revenue
        guild.profitToday += revenue
        m.stock = clamp(m.stock + actualQty, 2, 50)
        m.demand = Math.max(5, m.demand - Math.ceil(actualQty * 0.3))
        m.pendingVolume = (m.pendingVolume || 0) + actualQty
        const stGain = Math.min(24, Math.round(revenue / 14) + 2)
        guild.standing += stGain
        const fill = {
          id: `fill-${city.tick}-${city.nextLimitOrderId++}`,
          tick: city.tick,
          day: city.day,
          shift: city.shiftName,
          guildId,
          districtId,
          resource,
          side: 'sell',
          qty: actualQty,
          execPrice,
          limitPrice,
          immediate: true,
        }
        city.recentFills.unshift(fill)
        if (city.recentFills.length > 24) city.recentFills.length = 24
        pushTickerEvent(city, {
          kind: 'fill',
          color,
          guildId,
          text: `⚡ FILL SELL ${actualQty} ${RESOURCE_META[resource].short} @ ${execPrice}cr · ${guild.short} (${dist.name.split(' ')[0]})`,
        })
        const summary = `${guild.operatives.broker} filled LIMIT SELL ${actualQty} ${resource} @ ${execPrice}cr in ${dist.name}`
        pushFloatingEvent(city, { districtId, text: `⚡ LMT SELL ${actualQty} ${RESOURCE_META[resource].short}@${execPrice}`, color, guildId })
        return { ok: true, role: 'broker', summary, deltaCrowns: revenue, deltaStanding: stGain, filledImmediately: true }
      }
    }

    // Rest on the order book (replace older duplicate from same guild on same book/side to keep book crisp)
    const dupIdx = city.limitOrders.findIndex(
      (o) => o.guildId === guildId && o.districtId === districtId && o.resource === resource && o.side === side,
    )
    if (dupIdx !== -1) city.limitOrders.splice(dupIdx, 1)

    const order = {
      id: `lo-${city.nextLimitOrderId++}`,
      guildId,
      districtId,
      resource,
      side,
      qty,
      remainingQty: side === 'sell' ? Math.min(qty, guild.inventory[resource] || qty) : qty,
      limitPrice,
      placedDay: city.day,
      placedTick: city.tick,
      ttlShifts: 6,
      status: 'open',
    }
    city.limitOrders.push(order)
    const summary = `${guild.operatives.broker} posted LIMIT ${side.toUpperCase()} ${order.remainingQty} ${resource} @ ${limitPrice}cr in ${dist.name}`
    pushFloatingEvent(city, { districtId, text: `📋 ${side.toUpperCase()} ${order.remainingQty} ${RESOURCE_META[resource].short}@${limitPrice}`, color, guildId })
    return { ok: true, role: 'broker', summary, deltaCrowns: 0, deltaStanding: 1, orderId: order.id }
  }

  if (type === 'buildWorkshop') {
    const districtId = String(rawAction.districtId || '')
    const kind = String(rawAction.kind || '')
    const dist = city.districts[districtId]
    const spec = WORKSHOP_SPECS[kind]
    if (!dist || !spec) return { ok: false, reason: 'Invalid district or workshop kind.' }
    const existingHere = city.workshops.filter((w) => w.districtId === districtId && w.guildId === guildId)
    if (existingHere.length >= 2) return { ok: false, reason: `Already at workshop cap (2) in ${dist.name}.` }
    if (guild.crowns < spec.cost.crowns) return { ok: false, reason: `Need ${spec.cost.crowns}cr to build ${spec.name}.` }
    if (guild.inventory.brass < spec.cost.brass) return { ok: false, reason: `Need ${spec.cost.brass} brass for ${spec.name}.` }
    if (guild.inventory.aether < spec.cost.aether) return { ok: false, reason: `Need ${spec.cost.aether} aether for ${spec.name}.` }

    guild.crowns -= spec.cost.crowns
    guild.inventory.brass -= spec.cost.brass
    guild.inventory.aether -= spec.cost.aether
    const ws = {
      id: `ws-${city.nextWorkshopId++}`,
      guildId,
      districtId,
      kind,
      level: 1,
      active: !dist.strike,
    }
    city.workshops.push(ws)
    const bonusStanding = spec.standingGain + (city.council.decreeId === 'gilded_exposition' ? 12 : 0)
    guild.standing += bonusStanding
    dist.prosperity = clamp(dist.prosperity + 6, 10, 100)
    dist.unrest = clamp(dist.unrest + spec.unrestDelta, 0, 100)
    const summary = `${guild.operatives.foreman} built ${spec.name} in ${dist.name} (+${bonusStanding} Standing)`
    pushFloatingEvent(city, { districtId, text: `Built ${spec.name} (+${bonusStanding} St)`, color, guildId })
    pushLog(city, { guildId, kind: 'build', text: `${guild.name} erected a ${spec.name} in ${dist.name}.` })
    return { ok: true, role: 'foreman', summary, deltaCrowns: -spec.cost.crowns, deltaStanding: bonusStanding }
  }

  if (type === 'dispatchAirship') {
    const from = String(rawAction.fromDistrict || guild.homeDistrict)
    const to = String(rawAction.toDistrict || '')
    const resource = String(rawAction.resource || '')
    const qty = clamp(Math.floor(Number(rawAction.qty) || 2), 1, 8)
    if (!city.districts[from] || !city.districts[to] || from === to || !RESOURCE_IDS.includes(resource)) {
      return { ok: false, reason: 'Invalid airship route or cargo.' }
    }
    const avail = guild.inventory[resource] || 0
    const actualQty = Math.min(qty, avail)
    if (actualQty <= 0) return { ok: false, reason: `No ${resource} on hand for airship cargo.` }
    const fee = city.council.skyRailSubsidy ? Math.round(AIRSHIP_COST * 0.5) : AIRSHIP_COST
    if (guild.crowns < fee) return { ok: false, reason: `Need ${fee}cr for sky-freight dispatch.` }
    const activeGuildShips = city.airships.filter((a) => a.guildId === guildId).length
    if (activeGuildShips >= 3) return { ok: false, reason: 'Max 3 courier airships in flight per guild.' }

    guild.crowns -= fee
    guild.inventory[resource] -= actualQty
    const transit = computeRouteTransitShifts(city, from, to, guildId)
    let indemnity = 0
    if (transit.congested && transit.insured) {
      indemnity = 14
      guild.crowns += indemnity
      guild.profitToday += indemnity
      pushTickerEvent(city, {
        kind: 'rail_clear',
        color: '#5be09b',
        guildId,
        text: `🛡 GUILD INSURANCE: ${guild.short} bypassed ${DISTRICT_META[from].name.split(' ')[0]}→${DISTRICT_META[to].name.split(' ')[0]} congestion (+${indemnity}cr indemnity)`,
      })
    }
    const ship = {
      id: `ship-${city.nextAirshipId++}`,
      guildId,
      from,
      to,
      resource,
      qty: actualQty,
      shiftsLeft: Math.max(1, transit.shifts),
      totalShifts: Math.max(1, transit.shifts),
      congestedDelay: transit.congested && !transit.insured,
      insured: transit.insured,
      contraband: false,
    }
    city.airships.push(ship)
    const delayNote = ship.congestedDelay ? ` [CONGESTED ${ship.shiftsLeft}sh]` : transit.insured && transit.congested ? ` [INSURED +${indemnity}cr]` : ''
    const summary = `${guild.operatives.broker} dispatched airship (${actualQty} ${resource}) ${DISTRICT_META[from].name} → ${DISTRICT_META[to].name}${delayNote}`
    pushFloatingEvent(city, { districtId: from, text: `✈ ${actualQty} ${RESOURCE_META[resource].short} → ${DISTRICT_META[to].name.split(' ')[0]}${ship.congestedDelay ? ' ⚠3×' : ''}`, color, guildId })
    return { ok: true, role: 'broker', summary, deltaCrowns: indemnity - fee, deltaStanding: 4, shiftsLeft: ship.shiftsLeft, congestedDelay: ship.congestedDelay }
  }

  if (type === 'lobbyCouncil') {
    const proposal = String(rawAction.proposal || 'civic_charter')
    const spend = clamp(Math.round(Number(rawAction.spend) || 55), 35, 180)
    if (guild.crowns < spend) return { ok: false, reason: `Need ${spend}cr to lobby the High Council.` }
    guild.crowns -= spend
    const favorGain = Math.round(spend / 10) + (guild.inventory.influence > 0 ? 4 : 0)
    if (guild.inventory.influence > 0) guild.inventory.influence -= 1
    guild.councilFavor += favorGain
    let standingGain = Math.round(spend * 0.16) + favorGain
    let effectText = ''

    if (proposal === 'lower_tariffs') {
      city.council.tariffRate = Math.max(0.05, Number((city.council.tariffRate - 0.08).toFixed(2)))
      city.council.decreeTitle = 'Merchant Tariff Relief'
      effectText = `tariffs cut to ${Math.round(city.council.tariffRate * 100)}%`
    } else if (proposal === 'lift_ban') {
      city.council.contrabandBan = false
      guild.heat = Math.max(0, guild.heat - 14)
      effectText = 'contraband ban lifted & heat eased'
    } else if (proposal === 'skyrail_subsidy') {
      city.council.skyRailSubsidy = true
      city.council.decreeTitle = 'Sky-Rail Freight Subsidy'
      const repaired = repairAllCongestedRails(city, guildId)
      effectText = repaired > 0 ? `sky-rail subsidy enacted & ${repaired} congested line(s) repaired` : 'sky-rail subsidy enacted'
    } else if (proposal === 'bribe_council') {
      city.council.tariffRate = Math.max(0.06, Number((city.council.tariffRate - 0.07).toFixed(2)))
      guild.heat = Math.max(0, guild.heat - 20)
      standingGain += 12
      effectText = `council swayed; tariffs ${Math.round(city.council.tariffRate * 100)}% & heat -20`
    } else if (proposal === 'monopoly_freeze') {
      city.council.monopolyFreezeDays = 3
      city.council.monopolyFreezeSponsor = guildId
      standingGain += 14
      effectText = 'Council Monopoly Freeze enacted for 3 days (hostile bids blocked)'
      pushTickerEvent(city, {
        kind: 'council',
        color: '#61c8ff',
        guildId,
        text: `🏛 MONOPOLY FREEZE: ${guild.short} secured a 3-day High Council ban on hostile workshop takeovers`,
      })
    } else {
      standingGain += 10
      effectText = 'Civic Charter acclaim granted'
    }
    guild.standing += standingGain
    if (city.council.upcomingBill) {
      const votePower = Math.max(1, Math.round(spend / 28) + (favorGain >= 8 ? 1 : 0))
      const bill = city.council.upcomingBill
      // Lobbying pushes restrictive bills toward NO and pro-trade bills toward YES
      const opposesBill =
        (proposal === 'lower_tariffs' && bill.proposedTariffRate > 0.16) ||
        (proposal === 'lift_ban' && bill.proposedContrabandBan) ||
        (proposal === 'bribe_council' && (bill.proposedTariffRate > 0.16 || bill.proposedContrabandBan))
      const supportsBill = proposal === 'skyrail_subsidy' && bill.proposedSkyRailSubsidy
      if (opposesBill) bill.lobbyShift = clamp((bill.lobbyShift || 0) - votePower, -6, 6)
      else if (supportsBill) bill.lobbyShift = clamp((bill.lobbyShift || 0) + votePower, -6, 6)
    }
    recomputeMarketPrices(city)
    const summary = `${guild.operatives.fixer} lobbied High Council (${spend}cr): ${effectText} (+${standingGain} St)`
    pushFloatingEvent(city, { districtId: 'spire', text: `♛ Council: +${standingGain} St`, color, guildId })
    pushLog(city, { guildId, kind: 'council', text: `${guild.name} lobbied the High Council (${proposal}): ${effectText}.` })
    return { ok: true, role: 'fixer', summary, deltaCrowns: -spend, deltaStanding: standingGain }
  }

  if (type === 'smuggle') {
    const districtId = String(rawAction.districtId || 'underworks')
    const resource = String(rawAction.resource || 'aether')
    const qty = clamp(Math.floor(Number(rawAction.qty) || 3), 1, 8)
    const dist = city.districts[districtId]
    if (!dist || !RESOURCE_IDS.includes(resource)) return { ok: false, reason: 'Invalid smuggling district or resource.' }
    const avail = guild.inventory[resource] || 0
    const useStock = Math.min(qty, avail)
    // Can either smuggle existing inventory at 1.48x black-market price, or run covert Underworks acquisition
    const risk = clamp(
      0.12 + dist.watchmen * 0.06 + guild.heat * 0.004 + (city.council.contrabandBan ? 0.22 : 0) - dist.guardsByGuild[guildId] * 0.08,
      0.06,
      0.78,
    )
    const caught = nextRand(city) < risk
    guild.heat = clamp(guild.heat + (city.council.contrabandBan ? 18 : 11), 0, 100)
    dist.unrest = clamp(dist.unrest + 3, 0, 100)

    if (caught) {
      const fine = Math.min(guild.crowns, 35 + Math.round(qty * 8))
      guild.crowns -= fine
      if (useStock > 0) guild.inventory[resource] -= Math.min(useStock, 2)
      const pen = 18
      guild.standing = Math.max(0, guild.standing - pen)
      dist.watchmen = clamp(dist.watchmen + 1, 1, 7)
      const summary = `Watchmen intercepted ${guild.operatives.fixer}'s contraband in ${dist.name} (-${fine}cr, -${pen} St)`
      pushFloatingEvent(city, { districtId, text: `⚠ Watch Raid! -${fine}cr`, color: '#ff6b6b', guildId })
      pushLog(city, { guildId, kind: 'watch', text: `City Watch seized contraband from ${guild.name} in ${dist.name}!` })
      return { ok: true, role: 'fixer', summary, deltaCrowns: -fine, deltaStanding: -pen }
    }

    if (useStock > 0) {
      const unitBlack = Math.round(dist.market[resource].sell * 1.48)
      const haul = unitBlack * useStock
      guild.inventory[resource] -= useStock
      guild.crowns += haul
      guild.profitToday += haul
      const stGain = Math.round(haul / 24)
      guild.standing += stGain
      const summary = `${guild.operatives.fixer} smuggled ${useStock} ${resource} via ${dist.name} (+${haul}cr, heat ${guild.heat})`
      pushFloatingEvent(city, { districtId, text: `🗝 +${haul}cr Smuggled`, color: '#2fd8b4', guildId })
      return { ok: true, role: 'fixer', summary, deltaCrowns: haul, deltaStanding: stGain }
    } else {
      // Covert black-market acquisition at 65% of buy price
      const blackUnit = Math.max(5, Math.round(dist.market[resource].buy * 0.65))
      const cost = blackUnit * qty
      if (guild.crowns < cost) return { ok: false, reason: `Need ${cost}cr for covert ${resource} purchase.` }
      guild.crowns -= cost
      guild.inventory[resource] += qty
      const summary = `${guild.operatives.fixer} acquired ${qty} untaxed ${resource} in ${dist.name} for ${cost}cr`
      pushFloatingEvent(city, { districtId, text: `🗝 +${qty} ${RESOURCE_META[resource].short} (-${cost}cr)`, color: '#2fd8b4', guildId })
      return { ok: true, role: 'fixer', summary, deltaCrowns: -cost, deltaStanding: 2 }
    }
  }

  if (type === 'hireGuard') {
    const districtId = String(rawAction.districtId || guild.homeDistrict)
    const count = clamp(Math.floor(Number(rawAction.count) || 1), 1, 3)
    const dist = city.districts[districtId]
    if (!dist) return { ok: false, reason: 'Invalid district for guard deployment.' }
    const cost = GUARD_COST * count
    if (guild.crowns < cost) return { ok: false, reason: `Need ${cost}cr to hire ${count} guild guard(s).` }
    guild.crowns -= cost
    dist.guardsByGuild[guildId] = clamp((dist.guardsByGuild[guildId] || 0) + count, 0, 8)
    dist.unrest = clamp(dist.unrest - 16 * count, 0, 100)
    if (dist.strike && dist.unrest < 45) {
      dist.strike = false
      for (const ws of city.workshops) if (ws.districtId === districtId) ws.active = true
    }
    const stGain = 10 * count
    guild.standing += stGain
    const summary = `${guild.operatives.foreman} stationed ${count} guard(s) in ${dist.name} (unrest ${dist.unrest}%)`
    pushFloatingEvent(city, { districtId, text: `🛡 Calm +${16 * count}%`, color, guildId })
    return { ok: true, role: 'foreman', summary, deltaCrowns: -cost, deltaStanding: stGain }
  }

  if (type === 'sabotage') {
    const targetGuildId = String(rawAction.targetGuildId || '')
    const districtId = String(rawAction.districtId || '')
    const target = city.guilds[targetGuildId]
    const dist = city.districts[districtId]
    if (!target || targetGuildId === guildId || !dist) return { ok: false, reason: 'Invalid sabotage target or district.' }
    if (guild.crowns < SABOTAGE_COST) return { ok: false, reason: `Need ${SABOTAGE_COST}cr to fund sabotage.` }
    guild.crowns -= SABOTAGE_COST
    guild.heat = clamp(guild.heat + 16, 0, 100)

    const targetGuards = dist.guardsByGuild[targetGuildId] || 0
    const successChance = clamp(0.72 - targetGuards * 0.16 - dist.watchmen * 0.05, 0.15, 0.85)
    const succeeded = nextRand(city) < successChance
    setPact(city, guildId, targetGuildId, 'rivalry', -22, `Sabotage incident in ${dist.name}`)

    if (!succeeded) {
      const pen = 14
      guild.standing = Math.max(0, guild.standing - pen)
      const summary = `${guild.operatives.fixer}'s sabotage on ${target.short} in ${dist.name} was foiled by guards`
      pushFloatingEvent(city, { districtId, text: `✖ Sabotage Foiled`, color: '#ff6b6b', guildId })
      return { ok: true, role: 'fixer', summary, deltaCrowns: -SABOTAGE_COST, deltaStanding: -pen }
    }

    dist.unrest = clamp(dist.unrest + 18, 0, 100)
    if (dist.unrest >= 65) dist.strike = true
    const targetWs = city.workshops.find((w) => w.guildId === targetGuildId && w.districtId === districtId && w.active)
    if (targetWs) targetWs.active = false
    const hitStanding = 26
    target.standing = Math.max(0, target.standing - hitStanding)
    // Sabotage also disrupts a sky-rail corridor attached to this district
    const adj = DISTRICT_META[districtId]?.neighbors?.[0]
    if (adj) disruptRailCorridor(city, districtId, adj, { cause: 'sabotage', shifts: 4 })
    const summary = `${guild.operatives.fixer} sabotaged ${target.short} in ${dist.name} (-${hitStanding} rival Standing)`
    pushFloatingEvent(city, { districtId, text: `💥 ${target.short} -${hitStanding} St`, color: '#ff7b54', guildId })
    pushLog(city, { guildId, kind: 'intrigue', text: `${guild.name} disrupted ${target.name}'s operations in ${dist.name}!` })
    return { ok: true, role: 'fixer', summary, deltaCrowns: -SABOTAGE_COST, deltaStanding: 8 }
  }

  if (type === 'writeFuture') {
    const resource = String(rawAction.resource || '')
    const qty = clamp(Math.floor(Number(rawAction.qty) || 2), 1, 10)
    const strikePrice = Math.max(5, Math.round(Number(rawAction.strikePrice) || computeResourceSpotRef(city, resource) || 20))
    const rawDue = Math.floor(Number(rawAction.dueDay) || city.day + 2)
    const minDue = Math.min(city.maxDays, city.day + 1)
    const dueDay = clamp(rawDue, minDue, Math.min(city.maxDays, city.day + 6))
    if (!RESOURCE_IDS.includes(resource)) return { ok: false, reason: 'Invalid futures resource.' }
    const openByGuild = (city.futures || []).filter((f) => f.writerGuildId === guildId)
    if (openByGuild.length >= 6) return { ok: false, reason: 'Max 6 open exchange futures contracts per guild.' }

    const bankRate = getBankMarginRate(city)
    const postedMargin = Math.max(12, Math.round(strikePrice * qty * bankRate))
    if (guild.crowns < postedMargin) {
      return { ok: false, reason: `Need ${postedMargin}cr initial credit margin (${Math.round(bankRate * 100)}% bank rate) to write ${qty} ${resource} future @ ${strikePrice}cr.` }
    }
    guild.crowns -= postedMargin
    guild.marginLocked = (guild.marginLocked || 0) + postedMargin

    // Assign counterparty rival (prefer rival holding stock who could squeeze, else Velvet / Ironwrights)
    const rivalsByInv = GUILD_IDS.filter((id) => id !== guildId).sort(
      (a, b) => (city.guilds[b].inventory[resource] || 0) - (city.guilds[a].inventory[resource] || 0) || city.guilds[b].crowns - city.guilds[a].crowns,
    )
    const holderGuildId = rivalsByInv[0] || 'exchange'

    const contract = {
      id: `fut-${city.nextFutureId++}`,
      writerGuildId: guildId,
      holderGuildId,
      resource,
      qty,
      strikePrice,
      dueDay,
      writtenDay: city.day,
      postedMargin,
      status: 'open',
    }
    city.futures.push(contract)
    const covered = (guild.inventory[resource] || 0) >= qty
    const stGain = covered ? 6 : 3
    guild.standing += stGain
    const shortTag = covered ? 'HEDGED' : 'NAKED SHORT'
    const summary = `${guild.operatives.broker} wrote ${shortTag} future: ${qty} ${resource} @ ${strikePrice}cr (due D${dueDay}, margin ${postedMargin}cr)`
    pushFloatingEvent(city, {
      districtId: 'exchange',
      text: `📜 FUT ${qty} ${RESOURCE_META[resource].short}@${strikePrice} D${dueDay}`,
      color,
      guildId,
    })
    pushTickerEvent(city, {
      kind: 'future',
      color,
      guildId,
      text: `📜 FUTURE WRITTEN (${shortTag}): ${guild.short} ${qty} ${RESOURCE_META[resource].short} @ ${strikePrice}cr due D${dueDay}`,
    })
    pushLog(city, {
      guildId,
      kind: 'future',
      text: `${guild.name} wrote ${shortTag} Exchange Future (${qty} ${resource} @ ${strikePrice}cr, due Day ${dueDay}, counterparty ${city.guilds[holderGuildId]?.short || 'Exchange'}).`,
    })
    return { ok: true, role: 'broker', summary, deltaCrowns: -postedMargin, deltaStanding: stGain, futureId: contract.id }
  }

  if (type === 'insureCorridor') {
    const from = String(rawAction.fromDistrict || '')
    const to = String(rawAction.toDistrict || '')
    if (!city.districts[from] || !city.districts[to] || from === to) {
      return { ok: false, reason: 'Invalid districts for sky-rail corridor insurance.' }
    }
    let corr = getRailCorridor(city, from, to)
    if (!corr) {
      // Fall back to first direct neighbor edge from `from`
      const firstNbr = DISTRICT_META[from]?.neighbors?.[0]
      corr = firstNbr ? getRailCorridor(city, from, firstNbr) : null
    }
    if (!corr) return { ok: false, reason: `No sky-rail corridor connecting ${from} and ${to}.` }
    if (corr.insuredBy.includes(guildId)) {
      return { ok: false, reason: `Corridor ${corr.from}↔${corr.to} is already insured by ${guild.short}.` }
    }
    if (guild.crowns < RAIL_INSURANCE_COST) {
      return { ok: false, reason: `Need ${RAIL_INSURANCE_COST}cr to insure sky-rail corridor.` }
    }
    guild.crowns -= RAIL_INSURANCE_COST
    corr.insuredBy.push(guildId)
    const stGain = 5
    guild.standing += stGain
    const summary = `${guild.operatives.broker} insured sky-rail ${DISTRICT_META[corr.from].name} ↔ ${DISTRICT_META[corr.to].name} (${RAIL_INSURANCE_COST}cr)`
    pushFloatingEvent(city, { districtId: corr.from, text: `🛡 Rail Insured`, color: '#5be09b', guildId })
    pushTickerEvent(city, {
      kind: 'rail_clear',
      color: '#5be09b',
      guildId,
      text: `🛡 RAIL INSURED: ${guild.short} covered ${DISTRICT_META[corr.from].name.split(' ')[0]}↔${DISTRICT_META[corr.to].name.split(' ')[0]}`,
    })
    return { ok: true, role: 'broker', summary, deltaCrowns: -RAIL_INSURANCE_COST, deltaStanding: stGain, corridorId: corr.id }
  }

  if (type === 'whistleblow') {
    const targetGuildId = String(rawAction.targetGuildId || '')
    const target = city.guilds[targetGuildId]
    if (!target || targetGuildId === guildId) {
      return { ok: false, reason: 'Invalid rival guild for High Council whistleblowing.' }
    }
    if (guild.crowns < WHISTLEBLOW_COST) {
      return { ok: false, reason: `Need ${WHISTLEBLOW_COST}cr to compile and leak an Audit Dossier.` }
    }
    guild.crowns -= WHISTLEBLOW_COST
    const exposedHeat = target.heat

    if (exposedHeat >= 25) {
      const standingSlash = Math.min(65, 20 + Math.round(exposedHeat * 0.65))
      const auditFine = Math.min(target.crowns, 25 + Math.round(exposedHeat * 0.9))
      target.standing = Math.max(0, target.standing - standingSlash)
      target.crowns -= auditFine
      target.heat = Math.max(8, target.heat - 15)
      const targetDist = city.districts[target.homeDistrict]
      if (targetDist) targetDist.watchmen = clamp(targetDist.watchmen + 2, 1, 7)
      if (exposedHeat >= 45) city.council.contrabandBan = true

      const stGain = 16
      guild.standing += stGain
      guild.councilFavor += 6
      setPact(city, guildId, targetGuildId, 'rivalry', -28, `Whistleblower audit leak exposed heat ${exposedHeat}`)

      // Retaliation risk from exposed rival
      const retaliationRisk = clamp(0.35 + (target.crowns >= 140 ? 0.2 : 0), 0.2, 0.7)
      const retaliated = nextRand(city) < retaliationRisk
      if (retaliated) {
        guild.heat = clamp(guild.heat + 10, 0, 100)
        const homeDist = city.districts[guild.homeDistrict]
        if (homeDist) homeDist.unrest = clamp(homeDist.unrest + 10, 0, 100)
      }

      const retNote = retaliated ? ' (rival counter-leaked: +10 heat!)' : ''
      const summary = `${guild.operatives.fixer} leaked ${target.short}'s smuggling audit (heat ${exposedHeat}): -${standingSlash} rival St, -${auditFine}cr Watch crackdown${retNote}`
      pushFloatingEvent(city, { districtId: target.homeDistrict, text: `🚨 AUDIT -${standingSlash} St!`, color: '#ff5263', guildId: targetGuildId })
      pushFloatingEvent(city, { districtId: 'spire', text: `📜 Whistleblow +${stGain} St`, color, guildId })
      pushTickerEvent(city, {
        kind: 'whistleblow',
        color: '#ff5263',
        guildId,
        text: `🚨 AUDIT LEAK: ${guild.short} exposed ${target.short} (Heat ${exposedHeat}) → -${standingSlash} St & Watch Crackdown!`,
      })
      pushLog(city, {
        guildId,
        kind: 'watch',
        text: `AUDIT LEAK: ${guild.name} whistleblew on ${target.name} (heat ${exposedHeat}), triggering a Watchman crackdown (-${standingSlash} St, -${auditFine}cr).`,
      })
      return {
        ok: true,
        role: 'fixer',
        summary,
        deltaCrowns: -WHISTLEBLOW_COST,
        deltaStanding: stGain,
        exposed: true,
        standingSlash,
        auditFine,
        retaliated,
      }
    } else {
      // Weak dossier against low-heat rival backfires modestly
      const minorHit = 6
      target.standing = Math.max(0, target.standing - minorHit)
      guild.standing = Math.max(0, guild.standing - minorHit)
      setPact(city, guildId, targetGuildId, 'keep', -14, `Weak audit leak rejected by Council`)
      const summary = `${guild.operatives.fixer}'s audit leak on ${target.short} lacked proof (heat ${exposedHeat} < 25): -${minorHit} St each`
      pushFloatingEvent(city, { districtId: 'spire', text: `⚠ Weak Leak -${minorHit} St`, color: '#ff9d85', guildId })
      return {
        ok: true,
        role: 'fixer',
        summary,
        deltaCrowns: -WHISTLEBLOW_COST,
        deltaStanding: -minorHit,
        exposed: false,
      }
    }
  }

  if (type === 'hostileBid') {
    const targetGuildId = String(rawAction.targetGuildId || '')
    const districtId = String(rawAction.districtId || '')
    const premiumCrowns = clamp(Math.round(Number(rawAction.premiumCrowns) || 40), 20, 220)
    const rival = city.guilds[targetGuildId]
    const dist = city.districts[districtId]
    if (!rival || targetGuildId === guildId || !dist) {
      return { ok: false, reason: 'Invalid rival guild or district for hostile workshop tender.' }
    }
    const targetWs = city.workshops.find((w) => w.guildId === targetGuildId && w.districtId === districtId)
    if (!targetWs) {
      return { ok: false, reason: `${rival.short} owns no workshop in ${dist.name} to bid on.` }
    }
    const ownHere = city.workshops.filter((w) => w.guildId === guildId && w.districtId === districtId).length
    if (ownHere >= 3) {
      return { ok: false, reason: `Already at hostile acquisition cap (3 workshops) in ${dist.name}.` }
    }
    const spec = WORKSHOP_SPECS[targetWs.kind]
    const distressedStrike = Boolean(dist.strike)
    const underCap = rival.crowns < 130
    const baseVal = Math.round(spec.cost.crowns * (distressedStrike ? 0.55 : underCap ? 0.7 : 0.85))
    const totalTenderCost = baseVal + premiumCrowns

    // Defense 1: High Council Monopoly Freeze blocks all hostile bids!
    if ((city.council.monopolyFreezeDays || 0) > 0) {
      const filingFee = Math.min(guild.crowns, 18)
      guild.crowns -= filingFee
      const summary = `Council Monopoly Freeze blocked ${guild.short}'s hostile tender for ${rival.short}'s ${spec.name} in ${dist.name} (-${filingFee}cr fee)`
      pushFloatingEvent(city, { districtId, text: `🏛 FREEZE BLOCKED BID`, color: '#61c8ff', guildId })
      pushTickerEvent(city, {
        kind: 'council',
        color: '#61c8ff',
        guildId,
        text: `🏛 MONOPOLY FREEZE BLOCKED: ${guild.short}'s tender on ${rival.short} (${dist.name.split(' ')[0]}) rejected by Council`,
      })
      pushLog(city, { guildId, kind: 'council', text: summary })
      return { ok: true, role: 'fixer', summary, deltaCrowns: -filingFee, deltaStanding: 0, acquired: false, blockedByFreeze: true }
    }

    if (guild.crowns < totalTenderCost) {
      return { ok: false, reason: `Need ${totalTenderCost}cr (${baseVal}cr valuation + ${premiumCrowns}cr premium) for hostile bid.` }
    }

    // Defense 2: Rival emergency cash reserve defense (poison-pill buyback)
    const defenseCost = Math.round(premiumCrowns * 1.15 + (distressedStrike ? 55 : 20))
    const rivalCanDefend = (!distressedStrike && rival.crowns >= defenseCost + 95) || (distressedStrike && rival.crowns >= defenseCost + 180)
    if (rivalCanDefend) {
      const breakupFee = Math.min(guild.crowns, Math.round(premiumCrowns * 0.35))
      guild.crowns -= breakupFee
      rival.crowns = Math.max(0, rival.crowns - defenseCost)
      rival.standing = Math.max(0, rival.standing - 6)
      setPact(city, guildId, targetGuildId, 'rivalry', -20, `Repelled hostile workshop tender in ${dist.name}`)
      const summary = `${rival.short} deployed ${defenseCost}cr emergency cash reserves to repel ${guild.short}'s hostile bid on ${spec.name} in ${dist.name}!`
      pushFloatingEvent(city, { districtId, text: `🛡 DEFENDED -${defenseCost}cr`, color: rival.color, guildId: targetGuildId })
      pushTickerEvent(city, {
        kind: 'takeover_defended',
        color: '#61c8ff',
        guildId: targetGuildId,
        text: `🛡 POISON PILL: ${rival.short} burned ${defenseCost}cr reserves to block ${guild.short}'s raid in ${dist.name.split(' ')[0]}`,
      })
      pushLog(city, { guildId, kind: 'takeover', text: summary })
      return {
        ok: true,
        role: 'fixer',
        summary,
        deltaCrowns: -breakupFee,
        deltaStanding: 0,
        acquired: false,
        defended: true,
        defenseCost,
      }
    }

    // Hostile Takeover Succeeds!
    guild.crowns -= totalTenderCost
    const buyoutPayout = Math.round(baseVal * 0.55)
    rival.crowns += buyoutPayout
    targetWs.guildId = guildId
    targetWs.active = !dist.strike
    const wasLeader = city.council.mayorLeader === targetGuildId
    const stGain = wasLeader ? 38 : 32
    const rivalStLoss = 24
    guild.standing += stGain
    rival.standing = Math.max(0, rival.standing - rivalStLoss)
    guild.heat = clamp(guild.heat + 8, 0, 100)
    setPact(city, guildId, targetGuildId, 'rivalry', -30, `Hostile takeover of ${spec.name} in ${dist.name}`)

    const distressedReason = distressedStrike ? 'strike-hit distress' : underCap ? 'under-capitalized treasury' : 'premium buyout'
    const takeoverRecord = {
      id: `to-${city.nextTakeoverId++}`,
      tick: city.tick,
      day: city.day,
      shift: city.shiftName,
      acquirerId: guildId,
      acquirerName: guild.name,
      acquirerShort: guild.short,
      acquirerColor: guild.color,
      targetId: targetGuildId,
      targetName: rival.name,
      targetShort: rival.short,
      districtId,
      districtName: dist.name,
      workshopId: targetWs.id,
      workshopKind: targetWs.kind,
      workshopName: spec.name,
      totalCost: totalTenderCost,
      premiumCrowns,
      distressedReason,
    }
    city.hostileTakeovers.unshift(takeoverRecord)
    if (city.hostileTakeovers.length > 16) city.hostileTakeovers.length = 16

    const summary = `HOSTILE TAKEOVER: ${guild.short} seized ${rival.short}'s ${spec.name} in ${dist.name} for ${totalTenderCost}cr (${distressedReason}, +${stGain} St)!`
    pushFloatingEvent(city, { districtId, text: `👑 TAKEOVER! ${spec.name}`, color: '#ffd966', guildId })
    pushTickerEvent(city, {
      kind: 'takeover',
      color: '#ffd966',
      guildId,
      text: `👑 HOSTILE TAKEOVER: ${guild.short} seized ${rival.short}'s ${spec.name} in ${dist.name.split(' ')[0]} (${totalTenderCost}cr · ${distressedReason})!`,
    })
    pushLog(city, { guildId, kind: 'takeover', text: summary })
    return {
      ok: true,
      role: 'fixer',
      summary,
      deltaCrowns: -totalTenderCost,
      deltaStanding: stGain,
      acquired: true,
      takeover: takeoverRecord,
    }
  }

  if (type === 'proposeCartel') {
    const targetGuildId = String(rawAction.targetGuildId || '')
    const resource = String(rawAction.resource || 'clockwork')
    const rival = city.guilds[targetGuildId]
    if (!rival || targetGuildId === guildId || !RESOURCE_IDS.includes(resource)) {
      return { ok: false, reason: 'Invalid rival guild or resource for programmatic cartel.' }
    }
    if (guild.crowns < CARTEL_FEE) {
      return { ok: false, reason: `Need ${CARTEL_FEE}cr charter fee to coordinate a cartel.` }
    }
    const dip = getDiplomacy(city, guildId, targetGuildId)
    if (dip.relation < -15) {
      return { ok: false, reason: `${rival.short} is too hostile (relation ${dip.relation}) for a price cartel.` }
    }
    guild.crowns -= CARTEL_FEE
    guild.heat = clamp(guild.heat + 6, 0, 100)
    const bt = computeSpreadBacktest(city, resource, 'exchange')
    const key = pairKey(guildId, targetGuildId)
    city.cartelPacts[key] = {
      resource,
      floorPrice: bt.optimalSellBand,
      formedDay: city.day,
      members: [guildId, targetGuildId],
    }
    setPact(city, guildId, targetGuildId, 'cartel', 10, `Programmatic ${resource} price cartel (floor ${bt.optimalSellBand}cr)`)
    const stGain = 10
    guild.standing += stGain
    const summary = `${guild.operatives.fixer} formed programmatic ${resource.toUpperCase()} cartel with ${rival.short} (floor ${bt.optimalSellBand}cr, +12% sell margin)`
    pushFloatingEvent(city, { districtId: 'exchange', text: `🤝 CARTEL ${RESOURCE_META[resource].short}@${bt.optimalSellBand}cr`, color: '#38e8c6', guildId })
    pushTickerEvent(city, {
      kind: 'cartel',
      color: '#38e8c6',
      guildId,
      text: `🤝 CARTEL FORMED: ${guild.short} + ${rival.short} fixed ${RESOURCE_META[resource].short} floor @ ${bt.optimalSellBand}cr (+12% margin)`,
    })
    pushLog(city, { guildId, kind: 'parley', text: summary })
    return { ok: true, role: 'fixer', summary, deltaCrowns: -CARTEL_FEE, deltaStanding: stGain, resource, floorPrice: bt.optimalSellBand }
  }

  return { ok: false, reason: `Unknown action type: ${type}` }
}

/** Advance workshops, courier airships, freight trams, unrest/strikes, Watchman heat decay, and day rollover. */
export function advanceCityShift(city) {
  city.tick += 1

  // 1. Move ambient sky-rail trams
  for (const tram of city.trams) {
    tram.progress += 0.24 * tram.dir
    if (tram.progress >= 1) {
      tram.progress = 1
      tram.dir = -1
    } else if (tram.progress <= 0) {
      tram.progress = 0
      tram.dir = 1
    }
  }

  // 2. Advance courier airships & settle arrivals
  const remainingShips = []
  for (const ship of city.airships) {
    ship.shiftsLeft -= 1
    if (ship.shiftsLeft <= 0) {
      const guild = city.guilds[ship.guildId]
      const dest = city.districts[ship.to]
      if (guild && dest) {
        // Airships auto-deliver & sell at a 12% express-freight premium
        const unitSell = Math.round(dest.market[ship.resource].sell * 1.12)
        const revenue = unitSell * ship.qty
        guild.crowns += revenue
        guild.profitToday += revenue
        const stGain = Math.min(30, Math.round(revenue / 12) + 5)
        guild.standing += stGain
        dest.market[ship.resource].stock = clamp(dest.market[ship.resource].stock + ship.qty, 2, 50)
        dest.prosperity = clamp(dest.prosperity + 3, 10, 100)
        pushFloatingEvent(city, {
          districtId: ship.to,
          text: `✈ Delivered +${revenue}cr (+${stGain} St)`,
          color: guild.color,
          guildId: guild.id,
        })
      }
    } else {
      remainingShips.push(ship)
    }
  }
  city.airships = remainingShips

  // 3. Workshops produce resources & Civic Standing each shift
  for (const ws of city.workshops) {
    const dist = city.districts[ws.districtId]
    const guild = city.guilds[ws.guildId]
    const spec = WORKSHOP_SPECS[ws.kind]
    if (!dist || !guild || !spec) continue
    if (dist.strike) {
      ws.active = false
      continue
    }
    ws.active = true
    if (spec.input && (guild.inventory[spec.input] || 0) < spec.inputQty) {
      continue
    }
    if (spec.input) guild.inventory[spec.input] -= spec.inputQty
    const bonusQty = spec.preferredDistricts.includes(ws.districtId) ? 1 : 0
    const qty = spec.outputQty + bonusQty
    guild.inventory[spec.output] += qty
    guild.crowns = Math.max(0, guild.crowns - spec.upkeep)
    const shiftStanding = Math.round(spec.standingGain * 0.28)
    guild.standing += shiftStanding
    dist.market[spec.output].stock = clamp(dist.market[spec.output].stock + 1, 2, 50)
  }

  // 4. Natural urban supply/demand drift, unrest/strike evolution, and heat cooling
  for (const id of DISTRICT_IDS) {
    const dist = city.districts[id]
    const meta = DISTRICT_META[id]
    for (const r of RESOURCE_IDS) {
      const m = dist.market[r]
      // Gently mean-revert stock and demand with urban pulse
      const drift = Math.round((meta.baseStock[r] - m.stock) * 0.25 + (nextRand(city) - 0.5) * 3)
      m.stock = clamp(m.stock + drift, 3, 46)
      const targetDemand = meta.baseStock[r] + (meta.priceMult[r] > 1.08 ? 6 : meta.priceMult[r] < 0.88 ? -5 : 1)
      m.demand = clamp(m.demand + Math.round((targetDemand - m.demand) * 0.2 + (nextRand(city) - 0.5) * 3), 5, 46)
    }
    const totalGuards = GUILD_IDS.reduce((s, g) => s + (dist.guardsByGuild[g] || 0), 0)
    if (totalGuards > 0) dist.unrest = clamp(dist.unrest - totalGuards * 2, 0, 100)
    if (dist.unrest >= 68 && !dist.strike) {
      dist.strike = true
      pushLog(city, { kind: 'strike', text: `Workers struck in ${dist.name}! Workshops halted until unrest drops below 45%.` })
      pushFloatingEvent(city, { districtId: id, text: '⚠ Strike Declared!', color: '#ff6b6b' })
      // Underworks/district strike congests an adjacent sky-rail corridor
      const adj = DISTRICT_META[id]?.neighbors?.[0]
      if (adj) disruptRailCorridor(city, id, adj, { cause: 'strike', shifts: 4 })
    } else if (dist.strike && dist.unrest < 45) {
      dist.strike = false
      for (const ws of city.workshops) if (ws.districtId === id) ws.active = true
      pushLog(city, { kind: 'strike', text: `Order restored in ${dist.name}; workshops resumed production.` })
    }
  }

  // 4b. Sky-rail disruption timers & organic Aether Storm shocks
  let congestedCount = 0
  for (const corr of Object.values(city.railCorridors || {})) {
    if (corr.status === 'congested') {
      corr.shiftsLeft -= 1
      if (corr.shiftsLeft <= 0) {
        corr.status = 'clear'
        corr.delayMult = 1
        corr.cause = 'none'
        corr.shiftsLeft = 0
      } else {
        congestedCount += 1
      }
    }
  }
  if (congestedCount < 2 && nextRand(city) < 0.14) {
    const edges = SKY_RAIL_EDGES
    const pick = edges[Math.floor(nextRand(city) * edges.length)]
    if (pick && getRailCorridor(city, pick[0], pick[1])?.status === 'clear') {
      disruptRailCorridor(city, pick[0], pick[1], { cause: 'storm', shifts: 4 })
    }
  }

  for (const gId of GUILD_IDS) {
    const g = city.guilds[gId]
    // Passive heat decay and Watchman audit if heat is extreme
    if (g.heat >= 70 && nextRand(city) < 0.35) {
      const fine = Math.min(g.crowns, 30)
      g.crowns -= fine
      g.standing = Math.max(0, g.standing - 15)
      g.heat = Math.max(20, g.heat - 20)
      pushLog(city, { guildId: gId, kind: 'watch', text: `High Council Watch audited ${g.name} for excess heat (-${fine}cr, -15 St).` })
    } else {
      g.heat = Math.max(0, g.heat - 3)
    }
    // Cartel passive Civic Standing bonus
    const hasCartel = GUILD_IDS.some((other) => other !== gId && getDiplomacy(city, gId, other)?.pact === 'cartel')
    if (hasCartel) g.standing += 4
  }

  // 5. Advance shift & day clock
  let newDay = false
  city.shiftIndex += 1
  if (city.shiftIndex >= SHIFTS_PER_DAY) {
    city.shiftIndex = 0
    city.day += 1
    newDay = true
    for (const gId of GUILD_IDS) city.guilds[gId].profitToday = 0

    // Decay High Council Monopoly Freeze timer
    if ((city.council.monopolyFreezeDays || 0) > 0) {
      city.council.monopolyFreezeDays = Math.max(0, city.council.monopolyFreezeDays - 1)
      if (city.council.monopolyFreezeDays === 0) city.council.monopolyFreezeSponsor = null
    }

    // Apply Grand Clockwork Bank daily interest carry on open futures
    const carryRate = city.centralBank?.interestRate ?? 0.06
    for (const f of city.futures || []) {
      const w = city.guilds[f.writerGuildId]
      if (!w) continue
      const carryFee = Math.max(1, Math.round(f.postedMargin * carryRate * 0.5))
      const paid = Math.min(w.crowns, carryFee)
      w.crowns -= paid
      w.futuresPnl = (w.futuresPnl || 0) - paid
    }

    // Grand Clockwork Bank Aether-Reserve Rate Shift every 4 days (Day 4, 8, 12, 16)
    if (city.centralBank) {
      city.centralBank.daysUntilShift = Math.max(0, city.centralBank.nextShiftDay - city.day)
      if (city.day >= city.centralBank.nextShiftDay && city.day <= city.maxDays) {
        shiftCentralBankRate(city)
      }
    }

    city.council.daysLeft -= 1
    if (city.council.daysLeft <= 0 && city.day <= city.maxDays) {
      const forecast = computeCouncilBillForecast(city, 'meridian')
      const billDecree = COUNCIL_DECREES.find((d) => d.id === city.council.upcomingBill?.decreeId)
      const nextDecree =
        forecast.likelyToPass && billDecree
          ? billDecree
          : COUNCIL_DECREES[0]
      city.council.decreeId = nextDecree.id
      city.council.decreeTitle = nextDecree.title
      city.council.decreeNote = nextDecree.note
      city.council.tariffRate = nextDecree.tariffRate
      city.council.contrabandBan = nextDecree.contrabandBan
      city.council.skyRailSubsidy = nextDecree.skyRailSubsidy
      city.council.daysLeft = 3
      // Queue next upcoming bill for Council docket
      const nextBillDecree = COUNCIL_DECREES[(city.day + 1 + Math.floor(nextRand(city) * COUNCIL_DECREES.length)) % COUNCIL_DECREES.length]
      city.council.upcomingBill = {
        decreeId: nextBillDecree.id,
        title: nextBillDecree.title,
        proposedTariffRate: nextBillDecree.tariffRate,
        proposedContrabandBan: nextBillDecree.contrabandBan,
        proposedSkyRailSubsidy: nextBillDecree.skyRailSubsidy,
        lobbyShift: 0,
      }
      pushLog(city, {
        kind: 'council',
        text: forecast.likelyToPass
          ? `High Council passed "${nextDecree.title}" (${forecast.yesVotes}-${forecast.noVotes}, ${Math.round(nextDecree.tariffRate * 100)}% tariff).`
          : `High Council defeated "${forecast.billTitle}" (${forecast.yesVotes}-${forecast.noVotes}); "${nextDecree.title}" stands.`,
      })
    }
  }
  city.shiftName = SHIFT_NAMES[city.shiftIndex]

  recomputeMarketPrices(city)
  matchRestingLimitOrders(city)
  settleDueFutures(city)
  const victory = checkVictory(city)
  return { newDay, victory }
}

/** Settle due Exchange Futures Contracts and trigger Short Squeezes on uncovered / margin-stressed shorts. */
export function settleDueFutures(city) {
  if (!Array.isArray(city.futures) || city.futures.length === 0) return []
  const settledNow = []
  const openNext = []

  for (const f of city.futures) {
    const writer = city.guilds[f.writerGuildId]
    if (!writer) continue
    const markPrice = computeResourceSpotRef(city, f.resource)
    const avail = writer.inventory[f.resource] || 0
    const dueNow = city.day >= f.dueDay
    const callMult = getBankMarginCallMultiple(city)
    const forcedMarginCall = !dueNow && avail < f.qty && markPrice >= Math.round(f.strikePrice * callMult)

    if (!dueNow && !forcedMarginCall) {
      openNext.push(f)
      continue
    }

    writer.marginLocked = Math.max(0, (writer.marginLocked || 0) - f.postedMargin)
    const holder = f.holderGuildId && city.guilds[f.holderGuildId] ? city.guilds[f.holderGuildId] : null

    if (avail >= f.qty) {
      // Physical hedge delivery honored cleanly!
      writer.inventory[f.resource] -= f.qty
      const payout = f.strikePrice * f.qty + f.postedMargin
      writer.crowns += payout
      writer.profitToday += f.strikePrice * f.qty
      const pnl = Math.round((f.strikePrice - markPrice) * f.qty)
      writer.futuresPnl = (writer.futuresPnl || 0) + pnl
      const stGain = Math.min(20, Math.max(5, Math.round(f.qty * 3)))
      writer.standing += stGain

      if (holder && markPrice > f.strikePrice) {
        const holderGain = Math.round((markPrice - f.strikePrice) * f.qty * 0.5)
        holder.crowns += holderGain
        holder.standing += Math.min(10, Math.round(holderGain / 15))
      }

      const rec = {
        id: `settle-${city.tick}-${f.id}`,
        futureId: f.id,
        day: city.day,
        shift: city.shiftName,
        writerGuildId: f.writerGuildId,
        holderGuildId: f.holderGuildId,
        resource: f.resource,
        qty: f.qty,
        strikePrice: f.strikePrice,
        settlementPrice: markPrice,
        shortSqueeze: false,
        forcedMarginCall: false,
        writerPnl: pnl,
        payout,
      }
      settledNow.push(rec)
      city.recentSettlements.unshift(rec)
      if (city.recentSettlements.length > 24) city.recentSettlements.length = 24

      pushFloatingEvent(city, {
        districtId: 'exchange',
        text: `📜 FUT DELIVERED +${f.strikePrice * f.qty}cr`,
        color: writer.color,
        guildId: writer.id,
      })
      pushTickerEvent(city, {
        kind: 'future',
        color: writer.color,
        guildId: writer.id,
        text: `📜 FUTURE SETTLED: ${writer.short} delivered ${f.qty} ${RESOURCE_META[f.resource].short} @ ${f.strikePrice}cr (+${stGain} St)`,
      })
      pushLog(city, {
        guildId: writer.id,
        kind: 'future',
        text: `Exchange Future settled: ${writer.name} delivered ${f.qty} ${f.resource} @ ${f.strikePrice}cr (+${stGain} St).`,
      })
    } else {
      // Uncovered short -> SHORT SQUEEZE liquidation!
      const delivered = Math.min(avail, f.qty)
      const shortfall = f.qty - delivered
      writer.inventory[f.resource] -= delivered
      const squeezePrice = Math.max(markPrice, Math.round(markPrice * (1.18 + 0.08 * (shortfall / Math.max(1, f.qty)))))
      const squeezeLoss = Math.max(12, Math.max(0, (squeezePrice - f.strikePrice) * shortfall) + shortfall * 7)
      const deliveredProceeds = f.strikePrice * delivered
      const netMarginRemainder = f.postedMargin + deliveredProceeds - squeezeLoss

      let unpaidDeficit = 0
      if (netMarginRemainder >= 0) {
        writer.crowns += netMarginRemainder
      } else {
        const extraDebit = Math.abs(netMarginRemainder)
        const paidFromCrowns = Math.min(writer.crowns, extraDebit)
        writer.crowns -= paidFromCrowns
        unpaidDeficit = extraDebit - paidFromCrowns
      }

      const standingPenalty = Math.min(36, 12 + shortfall * 4 + Math.round(unpaidDeficit / 12))
      writer.standing = Math.max(0, writer.standing - standingPenalty)
      writer.futuresPnl = (writer.futuresPnl || 0) - squeezeLoss
      writer.squeezesSuffered = (writer.squeezesSuffered || 0) + 1

      // Short-squeeze buying frenzy spikes Exchange demand!
      const exMarket = city.districts.exchange?.market?.[f.resource]
      if (exMarket) {
        exMarket.demand = clamp(exMarket.demand + shortfall * 2, 6, 46)
        exMarket.stock = Math.max(2, exMarket.stock - Math.min(shortfall, 3))
        exMarket.pendingVolume = (exMarket.pendingVolume || 0) + shortfall * 2
      }

      if (holder) {
        const windfall = Math.round(squeezeLoss * 0.75)
        holder.crowns += windfall
        holder.profitToday += windfall
        holder.futuresPnl = (holder.futuresPnl || 0) + windfall
        holder.standing += 14
        holder.squeezesTriggered = (holder.squeezesTriggered || 0) + 1
      }

      const rec = {
        id: `sqz-${city.tick}-${f.id}`,
        futureId: f.id,
        day: city.day,
        shift: city.shiftName,
        writerGuildId: f.writerGuildId,
        holderGuildId: f.holderGuildId,
        resource: f.resource,
        qty: f.qty,
        shortfall,
        strikePrice: f.strikePrice,
        settlementPrice: squeezePrice,
        shortSqueeze: true,
        forcedMarginCall,
        writerPnl: -squeezeLoss,
        standingPenalty,
      }
      settledNow.push(rec)
      city.recentSettlements.unshift(rec)
      if (city.recentSettlements.length > 24) city.recentSettlements.length = 24
      city.shortSqueezes.unshift(rec)
      if (city.shortSqueezes.length > 16) city.shortSqueezes.length = 16

      pushFloatingEvent(city, {
        districtId: 'exchange',
        text: `🔥 SHORT SQUEEZE! ${writer.short} -${squeezeLoss}cr`,
        color: '#ff4d6d',
        guildId: writer.id,
      })
      pushTickerEvent(city, {
        kind: 'short_squeeze',
        color: '#ff4d6d',
        guildId: writer.id,
        text: `🔥 SHORT SQUEEZE! ${writer.short} short ${shortfall} ${RESOURCE_META[f.resource].short} @ ${squeezePrice}cr (-${squeezeLoss}cr, -${standingPenalty} St)${holder ? ` → ${holder.short} windfall!` : ''}`,
      })
      pushLog(city, {
        guildId: writer.id,
        kind: 'short_squeeze',
        text: `SHORT SQUEEZE: ${writer.name} failed to cover ${shortfall} ${f.resource} future @ ${f.strikePrice}cr (settled ${squeezePrice}cr: -${squeezeLoss}cr, -${standingPenalty} St).`,
      })
    }
  }

  city.futures = openNext
  if (settledNow.some((r) => r.shortSqueeze)) recomputeMarketPrices(city)
  return settledNow
}

/** Automatically match resting guild limit orders whenever district prices cross limitPrice. */
export function matchRestingLimitOrders(city) {
  if (!Array.isArray(city.limitOrders) || city.limitOrders.length === 0) return []
  const filledNow = []
  const survivors = []

  for (const order of city.limitOrders) {
    const guild = city.guilds[order.guildId]
    const dist = city.districts[order.districtId]
    if (!guild || !dist || !RESOURCE_IDS.includes(order.resource)) continue
    const m = dist.market[order.resource]
    let filledQty = 0
    let execPrice = order.limitPrice

    if (order.side === 'buy' && m.buy <= order.limitPrice && m.stock > 0) {
      execPrice = Math.min(order.limitPrice, m.buy)
      const maxAfford = Math.floor(guild.crowns / execPrice)
      filledQty = Math.min(order.remainingQty, Math.floor(m.stock), maxAfford)
      if (filledQty > 0) {
        const totalCost = execPrice * filledQty
        guild.crowns -= totalCost
        guild.inventory[order.resource] += filledQty
        guild.profitToday -= totalCost
        m.stock = Math.max(1, m.stock - filledQty)
        m.demand = clamp(m.demand + Math.ceil(filledQty * 0.35), 6, 44)
        m.pendingVolume = (m.pendingVolume || 0) + filledQty
        guild.standing += Math.min(8, Math.ceil(filledQty * 0.6))
      }
    } else if (order.side === 'sell' && m.sell >= order.limitPrice) {
      execPrice = Math.max(order.limitPrice, m.sell)
      const avail = guild.inventory[order.resource] || 0
      filledQty = Math.min(order.remainingQty, avail)
      if (filledQty > 0) {
        const revenue = execPrice * filledQty
        guild.inventory[order.resource] -= filledQty
        guild.crowns += revenue
        guild.profitToday += revenue
        m.stock = clamp(m.stock + filledQty, 2, 50)
        m.demand = Math.max(5, m.demand - Math.ceil(filledQty * 0.3))
        m.pendingVolume = (m.pendingVolume || 0) + filledQty
        const stGain = Math.min(24, Math.round(revenue / 14) + 2)
        guild.standing += stGain
      }
    }

    if (filledQty > 0) {
      order.remainingQty -= filledQty
      const fill = {
        id: `fill-${city.tick}-${order.id}`,
        orderId: order.id,
        tick: city.tick,
        day: city.day,
        shift: city.shiftName,
        guildId: order.guildId,
        districtId: order.districtId,
        resource: order.resource,
        side: order.side,
        qty: filledQty,
        execPrice,
        limitPrice: order.limitPrice,
        immediate: false,
      }
      filledNow.push(fill)
      city.recentFills.unshift(fill)
      if (city.recentFills.length > 24) city.recentFills.length = 24
      pushFloatingEvent(city, {
        districtId: order.districtId,
        text: `⚡ FILL ${order.side.toUpperCase()} ${filledQty} ${RESOURCE_META[order.resource].short}@${execPrice}`,
        color: guild.color,
        guildId: guild.id,
      })
      pushTickerEvent(city, {
        kind: 'fill',
        color: guild.color,
        guildId: guild.id,
        text: `⚡ FILL ${order.side.toUpperCase()} ${filledQty} ${RESOURCE_META[order.resource].short} @ ${execPrice}cr · ${guild.short} (${dist.name.split(' ')[0]})`,
      })
      pushLog(city, {
        guildId: order.guildId,
        kind: 'fill',
        text: `Limit ${order.side.toUpperCase()} filled for ${guild.short}: ${filledQty} ${order.resource} @ ${execPrice}cr in ${dist.name}.`,
      })
    }

    order.ttlShifts -= 1
    if (order.remainingQty > 0 && order.ttlShifts > 0) {
      survivors.push(order)
    }
  }

  city.limitOrders = survivors
  return filledNow
}

/** Real-time Limit Order Book microstructure view (3 bid/ask depth levels + resting guild orders + VWAP-6 + slope). */
export function computeOrderBook(city, districtId, resource) {
  const dist = city.districts[districtId]
  const m = dist?.market?.[resource]
  if (!dist || !m) {
    return {
      districtId,
      resource,
      bestBid: 0,
      bestAsk: 0,
      midPrice: 0,
      spread: 0,
      spreadBps: 0,
      vwap6: 0,
      slope: 0,
      imbalance: 0,
      bidDepth: 0,
      askDepth: 0,
      bids: [],
      asks: [],
      history: [],
    }
  }

  const resting = (city.limitOrders || []).filter((o) => o.districtId === districtId && o.resource === resource)
  const bidMap = new Map()
  const askMap = new Map()

  // Market-maker base liquidity ladders derived from live district demand & stock
  const baseBidQty = Math.max(2, Math.round(m.demand * 0.32))
  const baseAskQty = Math.max(2, Math.round(m.stock * 0.34))
  for (let lvl = 0; lvl < 3; lvl++) {
    const bp = Math.max(3, m.sell - lvl)
    const ap = Math.max(4, m.buy + lvl)
    bidMap.set(bp, { price: bp, qty: Math.max(1, Math.round(baseBidQty * (1 - lvl * 0.22))), guildQty: 0 })
    askMap.set(ap, { price: ap, qty: Math.max(1, Math.round(baseAskQty * (1 - lvl * 0.22))), guildQty: 0 })
  }

  // Merge live resting guild limit orders directly into the book depth
  for (const o of resting) {
    const map = o.side === 'buy' ? bidMap : askMap
    const existing = map.get(o.limitPrice) || { price: o.limitPrice, qty: 0, guildQty: 0 }
    existing.qty += o.remainingQty
    existing.guildQty += o.remainingQty
    map.set(o.limitPrice, existing)
  }

  const bids = [...bidMap.values()].sort((a, b) => b.price - a.price).slice(0, 4)
  const asks = [...askMap.values()].sort((a, b) => a.price - b.price).slice(0, 4)
  const bestBid = bids[0]?.price ?? m.sell
  const bestAsk = asks[0]?.price ?? m.buy
  const midPrice = Number(((bestBid + bestAsk) / 2).toFixed(2))
  const spread = Math.max(0, bestAsk - bestBid)
  const spreadBps = Math.round((spread / Math.max(1, midPrice)) * 10000)
  const bidDepth = bids.reduce((s, l) => s + l.qty, 0)
  const askDepth = asks.reduce((s, l) => s + l.qty, 0)
  const imbalance = Number(((bidDepth - askDepth) / Math.max(1, bidDepth + askDepth)).toFixed(3))

  return {
    districtId,
    resource,
    bestBid,
    bestAsk,
    midPrice,
    spread,
    spreadBps,
    vwap6: m.vwap6 ?? midPrice,
    slope: m.slope ?? 0,
    imbalance,
    bidDepth,
    askDepth,
    bids,
    asks,
    history: [...(m.history || [midPrice])],
  }
}

/** Compute exact net profit-per-crown across all district pairs after tariffs, airship transit time, and Watchman risk. */
export function computeArbitrageRoutes(city, guildId = 'meridian') {
  const guild = city.guilds[guildId] || city.guilds.meridian
  const airshipFee = city.council.skyRailSubsidy ? Math.round(AIRSHIP_COST * 0.5) : AIRSHIP_COST
  const hasCartel = GUILD_IDS.some((other) => other !== guildId && getDiplomacy(city, guildId, other)?.pact === 'cartel')
  const lotQty = 2
  const routes = []

  for (const r of RESOURCE_IDS) {
    for (const fromId of DISTRICT_IDS) {
      const fromDist = city.districts[fromId]
      const fm = fromDist.market[r]
      if (!fm || fm.stock < 2) continue
      let buyDiscount = 1
      for (const ws of city.workshops) {
        if (ws.districtId === fromId && ws.guildId !== guildId && getDiplomacy(city, guildId, ws.guildId)?.pact === 'cartel') {
          buyDiscount = 0.92
          break
        }
      }
      const buyPrice = Math.max(4, Math.round(fm.buy * buyDiscount))

      for (const toId of DISTRICT_IDS) {
        if (fromId === toId) continue
        const toDist = city.districts[toId]
        const tm = toDist.market[r]
        if (!tm) continue

        const transit = computeRouteTransitShifts(city, fromId, toId, guildId)
        const hops = Math.max(1, transit.hops)
        const effectiveShifts = Math.max(1, transit.shifts)
        const spotSell = Math.max(4, Math.round(tm.sell * (hasCartel ? 1.07 : 1)))
        const airshipSell = Math.round(tm.sell * 1.12)

        const spotNet = (spotSell - buyPrice) * lotQty
        const airshipNet = (airshipSell - buyPrice) * lotQty - airshipFee

        // Exact Watchman smuggling detection probability & risk-adjusted EV
        const smuggleRisk = Number(
          clamp(
            0.12 +
              toDist.watchmen * 0.06 +
              guild.heat * 0.004 +
              (city.council.contrabandBan ? 0.22 : 0) -
              (toDist.guardsByGuild[guildId] || 0) * 0.08,
            0.06,
            0.78,
          ).toFixed(3),
        )
        const blackSell = Math.round(tm.sell * 1.48)
        const expectedFine = 35 + Math.round(lotQty * 8)
        const smuggleGrossWin = (blackSell - buyPrice) * lotQty
        const smuggleLossIfCaught = buyPrice * Math.min(lotQty, 2) + expectedFine
        const smuggleRiskAdjustedEV = Number(((1 - smuggleRisk) * smuggleGrossWin - smuggleRisk * smuggleLossIfCaught).toFixed(2))

        const bestLegalNet = Math.max(spotNet, airshipNet)
        let mode = airshipNet > spotNet ? 'airship' : 'spot'
        let chosenNet = bestLegalNet
        let sellPrice = mode === 'airship' ? airshipSell : spotSell
        if (smuggleRiskAdjustedEV > bestLegalNet && !city.council.contrabandBan && guild.heat < 45) {
          mode = 'smuggle'
          chosenNet = smuggleRiskAdjustedEV
          sellPrice = blackSell
        }

        const capital = Math.max(1, buyPrice * lotQty + (mode === 'airship' ? airshipFee : 0))
        const profitPerCrown = Number((chosenNet / capital).toFixed(4))
        const profitPerShift = Number((chosenNet / (mode === 'airship' ? effectiveShifts : 1)).toFixed(2))

        routes.push({
          fromDistrict: fromId,
          toDistrict: toId,
          resource: r,
          buyPrice,
          sellPrice,
          hops,
          effectiveShifts,
          corridorCongested: transit.congested && !transit.insured,
          airshipFee,
          tariffRate: city.council.tariffRate,
          lotQty,
          netProfit: Number(chosenNet.toFixed(2)),
          profitPerCrown,
          profitPerShift,
          smuggleRisk,
          smuggleRiskAdjustedEV,
          mode,
        })
      }
    }
  }

  routes.sort((a, b) => b.profitPerCrown - a.profitPerCrown || b.netProfit - a.netProfit)
  return routes
}

/** Real-time multi-stage Manufacturing DAG conversion margins across workshop pipelines. */
export function computeFactoryDagMargins(city, guildId = 'meridian') {
  const guild = city.guilds[guildId] || city.guilds.meridian

  const bestBuyPrice = (res) => {
    let best = 9999
    for (const id of DISTRICT_IDS) {
      const p = city.districts[id].market[res].buy
      if (p < best) best = p
    }
    return best
  }
  const bestSellPrice = (res) => {
    let best = 0
    for (const id of DISTRICT_IDS) {
      const p = city.districts[id].market[res].sell
      if (p > best) best = p
    }
    return best
  }

  const margins = []
  const stageLabels = {
    aether_tap: ['underworks_well', 'aether'],
    brass_foundry: ['smelter_ore', 'brass'],
    clockwork_mill: ['aether', 'brass', 'clockwork', 'influence'],
    elixir_alembic: ['aether', 'elixirs'],
    guild_salon: ['clockwork', 'influence'],
  }

  for (const spec of Object.values(WORKSHOP_SPECS)) {
    // Pick best preferred district not on strike and under guild cap
    const candidates = [...spec.preferredDistricts, ...DISTRICT_IDS.filter((d) => !spec.preferredDistricts.includes(d))]
    let bestDistrictId = spec.preferredDistricts[0] || 'exchange'
    for (const dId of candidates) {
      const d = city.districts[dId]
      const ownCount = city.workshops.filter((w) => w.districtId === dId && w.guildId === guildId).length
      if (!d.strike && ownCount < 2) {
        bestDistrictId = dId
        break
      }
    }
    const dist = city.districts[bestDistrictId]
    const bonusQty = spec.preferredDistricts.includes(bestDistrictId) ? 1 : 0
    const outputQty = spec.outputQty + bonusQty
    const inputCost = spec.input ? bestBuyPrice(spec.input) * spec.inputQty : 0
    const unitOutSell = bestSellPrice(spec.output)
    const outputRevenue = unitOutSell * outputQty
    const netMarginPerTick = Number((outputRevenue - inputCost - spec.upkeep).toFixed(2))
    const marginPerCrown = Number((netMarginPerTick / Math.max(1, spec.cost.crowns)).toFixed(4))
    const standingPerTick = Math.round(spec.standingGain * 0.28)
    const paybackTicks = netMarginPerTick > 0 ? Number((spec.cost.crowns / netMarginPerTick).toFixed(1)) : 999
    const ownHere = city.workshops.filter((w) => w.districtId === bestDistrictId && w.guildId === guildId).length
    const canAffordBuild =
      ownHere < 2 &&
      guild.crowns >= spec.cost.crowns &&
      guild.inventory.brass >= spec.cost.brass &&
      guild.inventory.aether >= spec.cost.aether

    margins.push({
      pipelineId: `dag:${spec.kind}:${bestDistrictId}`,
      kind: spec.kind,
      name: spec.name,
      bestDistrictId,
      stages: stageLabels[spec.kind] || [spec.output],
      inputResource: spec.input,
      inputCost,
      upkeep: spec.upkeep,
      outputResource: spec.output,
      outputQty,
      outputRevenue,
      netMarginPerTick,
      marginPerCrown,
      standingPerTick,
      buildCostCrowns: spec.cost.crowns,
      paybackTicks,
      canAffordBuild,
      strikeBlocked: Boolean(dist?.strike),
    })
  }

  margins.sort((a, b) => b.netMarginPerTick - a.netMarginPerTick || b.standingPerTick - a.standingPerTick)
  return margins
}

/** Project upcoming High Council decree vote margins & exact minimum lobby spend to swing the vote. */
export function computeCouncilBillForecast(city, guildId = 'meridian') {
  const guild = city.guilds[guildId] || city.guilds.meridian
  const bill = city.council.upcomingBill || {
    decreeId: 'iron_tariff',
    title: COUNCIL_DECREES[1].title,
    proposedTariffRate: COUNCIL_DECREES[1].tariffRate,
    proposedContrabandBan: COUNCIL_DECREES[1].contrabandBan,
    proposedSkyRailSubsidy: COUNCIL_DECREES[1].skyRailSubsidy,
    lobbyShift: 0,
  }

  const totalSeats = 11
  const avgHeat = GUILD_IDS.reduce((s, id) => s + city.guilds[id].heat, 0) / GUILD_IDS.length
  const totalUnrest = DISTRICT_IDS.reduce((s, id) => s + city.districts[id].unrest, 0) / DISTRICT_IDS.length

  // Deterministic Council chamber vote model based on city conditions + guild favor + lobbying
  let baseYes = 6
  if (bill.proposedContrabandBan) {
    baseYes = 5 + (avgHeat >= 15 ? 2 : 1)
  } else if (bill.proposedTariffRate >= 0.2) {
    baseYes = 6 + (city.guilds.velvet.councilFavor >= 14 ? 1 : 0)
  } else if (bill.proposedSkyRailSubsidy) {
    baseYes = 6 + (totalUnrest < 30 ? 1 : -1)
  }
  const yesVotes = clamp(Math.round(baseYes + (bill.lobbyShift || 0)), 1, totalSeats - 1)
  const noVotes = totalSeats - yesVotes
  const voteMargin = yesVotes - noVotes
  const likelyToPass = yesVotes > noVotes

  // Each 28 crowns of lobbying swings ~1 vote; holding an influence writ saves 15cr
  const votesNeededToFlip = likelyToPass ? Math.max(1, yesVotes - 5) : Math.max(1, 6 - yesVotes)
  const writDiscount = (guild.inventory.influence || 0) > 0 ? 15 : 0
  const minLobbySpendToSwing = clamp(votesNeededToFlip * 28 - writDiscount, 35, 180)

  let recommendedProposal = 'civic_charter'
  if (bill.proposedContrabandBan) recommendedProposal = 'lift_ban'
  else if (bill.proposedTariffRate >= 0.2) recommendedProposal = 'lower_tariffs'
  else if (bill.proposedSkyRailSubsidy && !likelyToPass) recommendedProposal = 'skyrail_subsidy'

  return {
    billId: bill.decreeId,
    billTitle: bill.title,
    daysUntilVote: Math.max(0, city.council.daysLeft),
    yesVotes,
    noVotes,
    totalSeats,
    voteMargin,
    likelyToPass,
    proposedTariffRate: bill.proposedTariffRate,
    proposedContrabandBan: Boolean(bill.proposedContrabandBan),
    proposedSkyRailSubsidy: Boolean(bill.proposedSkyRailSubsidy),
    minLobbySpendToSwing,
    recommendedProposal,
    estimatedTariffDelta: Number((bill.proposedTariffRate - city.council.tariffRate).toFixed(2)),
    swayableWithBudget: guild.crowns >= minLobbySpendToSwing,
  }
}

/** Apply the mechanical city effect of a newly published City Gazette edition. */
export function applyGazetteEvent(city, edition) {
  const dist = city.districts[edition.focusDistrict] || city.districts.exchange
  const kind = edition.eventKind

  if (kind === 'aether_surge') {
    city.districts.underworks.market.aether.stock = clamp(city.districts.underworks.market.aether.stock + 14, 5, 48)
    city.districts.alchemist.market.aether.demand = clamp(city.districts.alchemist.market.aether.demand + 10, 8, 46)
    pushFloatingEvent(city, { districtId: 'underworks', text: '⚡ Aether Surge!', color: '#38e8c6' })
  } else if (kind === 'brass_shortage') {
    city.districts.foundry.market.brass.stock = Math.max(4, city.districts.foundry.market.brass.stock - 10)
    city.districts.exchange.market.clockwork.demand = clamp(city.districts.exchange.market.clockwork.demand + 10, 8, 46)
    pushFloatingEvent(city, { districtId: 'foundry', text: '⚙ Brass Shortage!', color: '#e5a94c' })
  } else if (kind === 'foundry_unrest') {
    dist.unrest = clamp(dist.unrest + 26, 0, 100)
    if (dist.unrest >= 65) {
      dist.strike = true
      const adj = DISTRICT_META[dist.id]?.neighbors?.[0]
      if (adj) disruptRailCorridor(city, dist.id, adj, { cause: 'strike', shifts: 4 })
    }
    pushFloatingEvent(city, { districtId: dist.id, text: '🔥 Workers Agitate!', color: '#ff6b6b' })
  } else if (kind === 'watchman_sweep') {
    dist.watchmen = clamp(dist.watchmen + 2, 1, 7)
    city.council.contrabandBan = true
    pushFloatingEvent(city, { districtId: dist.id, text: '🛡 Watch Sweep!', color: '#61c8ff' })
  } else if (kind === 'skyrail_boom') {
    city.council.skyRailSubsidy = true
    repairAllCongestedRails(city)
    dist.prosperity = clamp(dist.prosperity + 10, 10, 100)
    pushFloatingEvent(city, { districtId: dist.id, text: '🚄 Sky-Rail Boom!', color: '#f2b84b' })
  } else if (kind === 'tariff_hike') {
    city.council.tariffRate = clamp(Number((city.council.tariffRate + 0.08).toFixed(2)), 0.05, 0.34)
    pushFloatingEvent(city, { districtId: 'spire', text: `📜 Tariff ${Math.round(city.council.tariffRate * 100)}%`, color: '#ff9d85' })
  } else if (kind === 'alchemical_craze') {
    city.districts.spire.market.elixirs.demand = clamp(city.districts.spire.market.elixirs.demand + 12, 10, 46)
    city.districts.alchemist.market.elixirs.stock = Math.max(4, city.districts.alchemist.market.elixirs.stock - 6)
    pushFloatingEvent(city, { districtId: 'spire', text: '⚗ Elixir Craze!', color: '#a86ef7' })
  } else if (kind === 'grand_exposition') {
    dist.prosperity = clamp(dist.prosperity + 12, 10, 100)
    const g = city.guilds[edition.spotlightGuild]
    if (g) g.standing += 18
    pushFloatingEvent(city, { districtId: dist.id, text: '♛ Grand Exposition!', color: '#ffe29c' })
  }

  recomputeMarketPrices(city)
  city.gazettes.unshift({ ...edition, day: city.day })
  if (city.gazettes.length > 16) city.gazettes.length = 16
  pushLog(city, { kind: 'gazette', text: `GAZETTE: ${edition.headline} — ${edition.subline}` })
}

/** Build the plain JSON observation handed into a Guild's Native V8 sandbox doctrine. */
export function buildGuildObservation(city, guildId, standingOrders = []) {
  const g = city.guilds[guildId]
  const pacts = {}
  const relations = {}
  for (const other of GUILD_IDS) {
    const d = getDiplomacy(city, guildId, other)
    pacts[other] = d?.pact ?? 'none'
    relations[other] = d?.relation ?? 0
  }

  const workshopsByDistrict = Object.fromEntries(DISTRICT_IDS.map((id) => [id, []]))
  for (const ws of city.workshops) {
    const spec = WORKSHOP_SPECS[ws.kind]
    workshopsByDistrict[ws.districtId].push({
      id: ws.id,
      guildId: ws.guildId,
      districtId: ws.districtId,
      kind: ws.kind,
      level: ws.level,
      active: ws.active,
      output: spec.output,
      input: spec.input,
    })
  }

  const districts = DISTRICT_IDS.map((id) => {
    const d = city.districts[id]
    const market = {}
    for (const r of RESOURCE_IDS) {
      market[r] = {
        buy: d.market[r].buy,
        sell: d.market[r].sell,
        stock: d.market[r].stock,
        demand: d.market[r].demand,
        trend: d.market[r].trend,
        midPrice: d.market[r].midPrice ?? Number(((d.market[r].buy + d.market[r].sell) / 2).toFixed(2)),
        spreadBps: d.market[r].spreadBps ?? 0,
        vwap6: d.market[r].vwap6 ?? d.market[r].buy,
        slope: d.market[r].slope ?? 0,
        history: [...(d.market[r].history || [d.market[r].buy])],
      }
    }
    return {
      id: d.id,
      name: d.name,
      specialty: d.specialty,
      unrest: d.unrest,
      strike: d.strike,
      watchmen: d.watchmen,
      prosperity: d.prosperity,
      guardsByGuild: { ...d.guardsByGuild },
      neighbors: [...d.neighbors],
      market,
      workshops: workshopsByDistrict[id],
    }
  })

  const orderBooks = {}
  for (const id of DISTRICT_IDS) {
    orderBooks[id] = {}
    for (const r of RESOURCE_IDS) {
      orderBooks[id][r] = computeOrderBook(city, id, r)
    }
  }

  return {
    now: city.tick,
    day: city.day,
    maxDays: city.maxDays,
    shiftIndex: city.shiftIndex,
    shiftName: city.shiftName,
    victoryStanding: city.victoryStanding,
    me: {
      id: g.id,
      name: g.name,
      crowns: g.crowns,
      standing: Math.round(g.standing),
      heat: g.heat,
      councilFavor: g.councilFavor,
      marginLocked: g.marginLocked || 0,
      futuresPnl: g.futuresPnl || 0,
      inventory: { ...g.inventory },
      workshopCount: city.workshops.filter((w) => w.guildId === guildId).length,
      airshipCount: city.airships.filter((a) => a.guildId === guildId).length,
      pacts,
      relations,
    },
    rivals: GUILD_IDS.filter((id) => id !== guildId).map((id) => ({
      id,
      name: city.guilds[id].name,
      standing: Math.round(city.guilds[id].standing),
      crowns: city.guilds[id].crowns,
      heat: city.guilds[id].heat,
      workshopCount: city.workshops.filter((w) => w.guildId === id).length,
      pact: pacts[id],
      relation: relations[id],
    })),
    districts,
    council: {
      decreeTitle: city.council.decreeTitle,
      tariffRate: city.council.tariffRate,
      contrabandBan: city.council.contrabandBan,
      skyRailSubsidy: city.council.skyRailSubsidy,
      daysLeft: city.council.daysLeft,
      mayorLeader: city.council.mayorLeader,
      monopolyFreezeDays: city.council.monopolyFreezeDays || 0,
      monopolyFreezeActive: (city.council.monopolyFreezeDays || 0) > 0,
    },
    centralBank: {
      name: city.centralBank?.name || 'Grand Clockwork Bank',
      marginRate: getBankMarginRate(city),
      interestRate: city.centralBank?.interestRate ?? 0.06,
      regime: city.centralBank?.regime || 'neutral',
      regimeLabel: city.centralBank?.regimeLabel || 'Balanced Reserve',
      lastShiftDay: city.centralBank?.lastShiftDay || 1,
      nextShiftDay: city.centralBank?.nextShiftDay || 4,
      daysUntilShift: Math.max(0, (city.centralBank?.nextShiftDay || 4) - city.day),
      marginCallMultiple: getBankMarginCallMultiple(city),
    },
    airships: city.airships.map((s) => ({
      id: s.id,
      guildId: s.guildId,
      from: s.from,
      to: s.to,
      resource: s.resource,
      qty: s.qty,
      shiftsLeft: s.shiftsLeft,
      contraband: s.contraband,
    })),
    limitOrders: (city.limitOrders || []).map((o) => ({
      id: o.id,
      guildId: o.guildId,
      districtId: o.districtId,
      resource: o.resource,
      side: o.side,
      qty: o.qty,
      remainingQty: o.remainingQty,
      limitPrice: o.limitPrice,
      ttlShifts: o.ttlShifts,
    })),
    _quant: {
      orderBooks,
      backtests: computeAllBacktests(city, 'exchange'),
      backtestsByDistrict: Object.fromEntries(DISTRICT_IDS.map((id) => [id, computeAllBacktests(city, id)])),
      takeoverTargets: computeTakeoverTargets(city, guildId),
      arbitrageRoutes: computeArbitrageRoutes(city, guildId).slice(0, 24),
      dagMargins: computeFactoryDagMargins(city, guildId),
      billForecast: computeCouncilBillForecast(city, guildId),
      futures: computeFuturesViews(city, guildId),
      railStatus: computeRailStatus(city, guildId),
    },
    workshopCosts: Object.fromEntries(Object.values(WORKSHOP_SPECS).map((s) => [s.kind, { ...s.cost }])),
    guardCost: GUARD_COST,
    sabotageCost: SABOTAGE_COST,
    airshipCost: AIRSHIP_COST,
    whistleblowCost: WHISTLEBLOW_COST,
    railInsuranceCost: RAIL_INSURANCE_COST,
    cartelFee: CARTEL_FEE,
    standingOrders: [...standingOrders],
    latestHeadline: city.gazettes[0]?.headline || '',
    state: {},
  }
}
