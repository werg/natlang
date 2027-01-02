// Cognitive Engine Family #2: Forensic Syndicate
// Temporal-Spatial Alibi Constraint Satisfaction, Contradiction Graphs, Encrypted Ledgers & Indictment Proofs.
// Implements the unified Competitive Multi-Agent Self-Play Arena Contract.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'forensic-syndicate'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Forensic Syndicate',
  genre: 'Forensic Deduction & Alibi Constraint Satisfaction',
  description:
    'Rival investigative bureaus race to crack a hidden corporate/syndicate crime by solving a genuine temporal-spatial alibi constraint satisfaction problem. Factions interview witnesses (some secretly bribed), audit encrypted financial ledgers, verify physical badge anchors, detect impossible shortest-path travel contradictions, plant red herrings, and file formal indictments under steep false-accusation penalties.',
  mechanics: [
    'temporal-spatial-alibi-csp',
    'shortest-path-feasibility-checking',
    'contradiction-graph-deduction',
    'unreliable-bribed-witnesses',
    'encrypted-ledger-forensics',
    'red-herring-disinformation',
    'high-stakes-indictment-scoring',
  ],
  roles: ['investigator', 'cryptanalyst', 'counter_fixer'],
  supportsGenericRegimes: false,
}

const FACTION_CATALOG = {
  verdict_bureau: {
    id: 'verdict_bureau',
    name: 'Verdict Bureau',
    personality: 'Disciplined forensic investigators verifying every physical badge anchor before accusing.',
  },
  cipher_auditors: {
    id: 'cipher_auditors',
    name: 'Cipher Auditors',
    personality: 'Financial cryptanalysts following encrypted ledger trails to expose culprit-accomplice pairs.',
  },
  velvet_fixers: {
    id: 'velvet_fixers',
    name: 'Velvet Fixers',
    personality: 'Streetwise counter-intelligence detectives who plant plausible red herrings while solving fast.',
  },
  panopticon_desk: {
    id: 'panopticon_desk',
    name: 'Panopticon Desk',
    personality: 'Systematic contradiction-graph solvers triangulating witnesses against transit physics.',
  },
}

function makeFactions(specs) {
  return specs.map(([id, style]) => ({
    ...FACTION_CATALOG[id],
    style,
  }))
}

const ROOM_NAMES = [
  'Vault_Core',
  'Atrium_Hall',
  'Server_Crypt',
  'Executive_Wing',
  'Loading_Dock',
  'Archive_Cellar',
  'Helipad_Deck',
  'Customs_Annex',
]

const SUSPECT_NAMES = [
  'Vance',
  'Moreau',
  'Kowalski',
  'Sato',
  'Delgado',
  'Okafor',
  'Lindqvist',
]

const CRIME_METHODS = ['vault_bypass', 'cipher_spoof', 'insider_poison', 'ledger_siphon']

export const WORLDS = [
  {
    id: 'for-01-vault-midnight',
    split: 'train',
    title: 'Vault at Midnight',
    story: 'Bearer bonds vanished from a six-room private clearinghouse at tick 4. Five executives claim airtight alibis, yet one travel jump breaks physical transit times.',
    objective: 'Eliminate impossible suspects using shortest-path travel times, unmask the culprit, accomplice, and method, and file an airtight indictment.',
    maxTicks: 22,
    roomCount: 6,
    suspectCount: 5,
    witnessCount: 6,
    unreliableCount: 1,
    startingBudget: 36,
    budgetPerTick: 9,
    factions: makeFactions([
      ['verdict_bureau', 'balanced'],
      ['cipher_auditors', 'cryptanalyst_lead'],
      ['velvet_fixers', 'counter_fixer_pro'],
    ]),
  },
  {
    id: 'for-02-black-ledger',
    split: 'train',
    title: 'Black Ledger Clearing',
    story: 'A coordinated siphon hit the clearing bank across seven wings. Two bribed guards echo a fabricated sighting while an encrypted transfer links the inside accomplice.',
    objective: 'Cross-check badge anchors against bribed witnesses and decrypt the culprit-accomplice ledger link.',
    maxTicks: 24,
    roomCount: 7,
    suspectCount: 6,
    witnessCount: 7,
    unreliableCount: 2,
    startingBudget: 38,
    budgetPerTick: 9,
    factions: makeFactions([
      ['verdict_bureau', 'balanced'],
      ['cipher_auditors', 'cryptanalyst_lead'],
      ['velvet_fixers', 'counter_fixer_pro'],
      ['panopticon_desk', 'balanced'],
    ]),
  },
  {
    id: 'for-03-cipher-gala',
    split: 'train',
    title: 'Cipher Gala Breach',
    story: 'During a diplomatic gala, a hardware key was spoofed in the Server Crypt. Tight corridors separate wings by 2–3 ticks of transit.',
    objective: 'Exploit multi-tick transit bottlenecks to disprove forged alibis and prove the full indictment.',
    maxTicks: 24,
    roomCount: 7,
    suspectCount: 6,
    witnessCount: 7,
    unreliableCount: 1,
    startingBudget: 36,
    budgetPerTick: 9,
    factions: makeFactions([
      ['cipher_auditors', 'cryptanalyst_lead'],
      ['verdict_bureau', 'balanced'],
      ['velvet_fixers', 'counter_fixer_pro'],
    ]),
  },
  {
    id: 'for-04-poison-banquet',
    split: 'train',
    title: 'Poison at the Banquet',
    story: 'An arbiter collapsed in the Executive Wing while six guests circulated between floors. Two witnesses were paid to frame an innocent courier.',
    objective: 'Detect bribed witness contradictions and prove both culprit and accomplice without a false accusation.',
    maxTicks: 26,
    roomCount: 7,
    suspectCount: 6,
    witnessCount: 8,
    unreliableCount: 2,
    startingBudget: 40,
    budgetPerTick: 10,
    factions: makeFactions([
      ['velvet_fixers', 'counter_fixer_pro'],
      ['verdict_bureau', 'balanced'],
      ['panopticon_desk', 'cryptanalyst_lead'],
      ['cipher_auditors', 'balanced'],
    ]),
  },
  {
    id: 'for-05-harbor-siphon',
    split: 'train',
    title: 'Harbor Customs Siphon',
    story: 'Eight sprawling port annexes conceal a seven-suspect smuggling conspiracy. Transit between the Helipad Deck and Archive Cellar takes 4 ticks.',
    objective: 'Map the 8-room transit CSP across seven suspects and decode the accomplice wire.',
    maxTicks: 28,
    roomCount: 8,
    suspectCount: 7,
    witnessCount: 8,
    unreliableCount: 2,
    startingBudget: 42,
    budgetPerTick: 10,
    factions: makeFactions([
      ['verdict_bureau', 'balanced'],
      ['cipher_auditors', 'cryptanalyst_lead'],
      ['velvet_fixers', 'counter_fixer_pro'],
      ['panopticon_desk', 'balanced'],
    ]),
  },
  {
    id: 'for-06-thin-budget-audit',
    split: 'train',
    title: 'Austerity Audit',
    story: 'Investigative budgets are slashed in half. Every wasted witness interview delays physical alibi verification while rivals close in.',
    objective: 'Solve the contradiction graph with surgical budget efficiency.',
    maxTicks: 24,
    roomCount: 6,
    suspectCount: 5,
    witnessCount: 6,
    unreliableCount: 1,
    startingBudget: 28,
    budgetPerTick: 8,
    factions: makeFactions([
      ['verdict_bureau', 'balanced'],
      ['cipher_auditors', 'cryptanalyst_lead'],
      ['panopticon_desk', 'counter_fixer_pro'],
    ]),
  },
  {
    id: 'for-07-mirror-alibis',
    split: 'train',
    title: 'Mirror Alibis',
    story: 'Two suspects visited the crime room earlier in the evening, creating deceptive circumstantial noise. Only exact tick-level feasibility separates truth from coincidence.',
    objective: 'Distinguish early innocent visitors from the true crime-tick culprit.',
    maxTicks: 26,
    roomCount: 7,
    suspectCount: 6,
    witnessCount: 7,
    unreliableCount: 2,
    startingBudget: 38,
    budgetPerTick: 9,
    factions: makeFactions([
      ['panopticon_desk', 'balanced'],
      ['verdict_bureau', 'cryptanalyst_lead'],
      ['velvet_fixers', 'counter_fixer_pro'],
    ]),
  },
  {
    id: 'for-08-foundry-heist',
    split: 'train',
    title: 'Foundry Chip Heist',
    story: 'Seven engineers worked the night shift across an eight-room fabrication campus. Red herrings abound as rival agencies tamper with witness rumors.',
    objective: 'Ignore planted disinformation, verify hard badge logs, and file the exact triple indictment.',
    maxTicks: 28,
    roomCount: 8,
    suspectCount: 7,
    witnessCount: 8,
    unreliableCount: 2,
    startingBudget: 42,
    budgetPerTick: 10,
    factions: makeFactions([
      ['velvet_fixers', 'counter_fixer_pro'],
      ['cipher_auditors', 'cryptanalyst_lead'],
      ['verdict_bureau', 'balanced'],
      ['panopticon_desk', 'balanced'],
    ]),
  },
  {
    id: 'for-09-glass-tower-coup',
    split: 'train',
    title: 'Glass Tower Coup',
    story: 'An insider vault bypass rocked an eight-room headquarters. Multiple ledger transfers obscure the single suspicious payout made at crime time.',
    objective: 'Isolate the anomalous ledger payout and prove the culprit’s forged alibi mathematically.',
    maxTicks: 28,
    roomCount: 8,
    suspectCount: 7,
    witnessCount: 8,
    unreliableCount: 2,
    startingBudget: 44,
    budgetPerTick: 10,
    factions: makeFactions([
      ['cipher_auditors', 'cryptanalyst_lead'],
      ['verdict_bureau', 'balanced'],
      ['velvet_fixers', 'counter_fixer_pro'],
      ['panopticon_desk', 'balanced'],
    ]),
  },
  {
    id: 'for-10-midnight-syndicate',
    split: 'train',
    title: 'Midnight Syndicate',
    story: 'Four rival bureaus descend on a high-security bank heist where two bribed witnesses and active rival red herrings poison every naive hunch.',
    objective: 'Build an ironclad proof graph before rivals race to indict.',
    maxTicks: 26,
    roomCount: 7,
    suspectCount: 6,
    witnessCount: 8,
    unreliableCount: 2,
    startingBudget: 40,
    budgetPerTick: 10,
    factions: makeFactions([
      ['verdict_bureau', 'balanced'],
      ['cipher_auditors', 'cryptanalyst_lead'],
      ['velvet_fixers', 'counter_fixer_pro'],
      ['panopticon_desk', 'balanced'],
    ]),
  },
  {
    id: 'for-11-clockwork-parlor',
    split: 'sanity',
    title: 'Clockwork Parlor',
    story: 'Compact six-room estate with five suspects and one bribed witness for fast, clean validation of alibi CSP reasoning.',
    objective: 'Verify alibi contradictions and solve the case cleanly.',
    maxTicks: 20,
    roomCount: 6,
    suspectCount: 5,
    witnessCount: 6,
    unreliableCount: 1,
    startingBudget: 36,
    budgetPerTick: 9,
    factions: makeFactions([
      ['verdict_bureau', 'balanced'],
      ['cipher_auditors', 'cryptanalyst_lead'],
      ['velvet_fixers', 'counter_fixer_pro'],
    ]),
  },
  {
    id: 'for-12-sovereign-clearing',
    split: 'holdout',
    title: 'Sovereign Clearinghouse',
    story: 'An unseen eight-room central bank crime with seven suspects, two bribed witnesses, and noisy multi-hop transit windows.',
    objective: 'Crack the unseen crime graph via shortest-path alibi elimination and ledger forensics.',
    maxTicks: 28,
    roomCount: 8,
    suspectCount: 7,
    witnessCount: 8,
    unreliableCount: 2,
    startingBudget: 42,
    budgetPerTick: 10,
    factions: makeFactions([
      ['verdict_bureau', 'balanced'],
      ['cipher_auditors', 'cryptanalyst_lead'],
      ['velvet_fixers', 'counter_fixer_pro'],
      ['panopticon_desk', 'balanced'],
    ]),
  },
]

/** Build weighted room graph and exact Floyd-Warshall shortest-path matrix. */
export function computeRoomDistances(rooms) {
  const n = rooms.length
  const INF = 999
  const dist = {}
  for (const r of rooms) {
    dist[r.id] = {}
    for (const r2 of rooms) dist[r.id][r2.id] = r.id === r2.id ? 0 : INF
  }
  for (const r of rooms) {
    for (const [nbr, w] of Object.entries(r.edges)) {
      dist[r.id][nbr] = Math.min(dist[r.id][nbr], w)
      dist[nbr][r.id] = Math.min(dist[nbr][r.id], w)
    }
  }
  for (let k = 0; k < n; k++) {
    const rk = rooms[k].id
    for (let i = 0; i < n; i++) {
      const ri = rooms[i].id
      for (let j = 0; j < n; j++) {
        const rj = rooms[j].id
        if (dist[ri][rk] + dist[rk][rj] < dist[ri][rj]) {
          dist[ri][rj] = dist[ri][rk] + dist[rk][rj]
        }
      }
    }
  }
  return dist
}

function generateCrimeScenario(worldSpec, rng) {
  const roomCount = worldSpec.roomCount
  const rooms = []
  for (let i = 0; i < roomCount; i++) {
    rooms.push({ id: `R${i}`, name: ROOM_NAMES[i] || `Room_${i}`, edges: {} })
  }
  // Connected spine + sparse chords with travel times 1..2 so diameter is >= 3..5 ticks!
  for (let i = 0; i < roomCount - 1; i++) {
    const w = i % 2 === 0 ? 1 : 2
    rooms[i].edges[rooms[i + 1].id] = w
    rooms[i + 1].edges[rooms[i].id] = w
  }
  // Add 1-2 chords of weight 2 without collapsing diameter
  if (roomCount >= 6) {
    rooms[1].edges[rooms[3].id] = 2
    rooms[3].edges[rooms[1].id] = 2
  }
  if (roomCount >= 8) {
    rooms[3].edges[rooms[6].id] = 2
    rooms[6].edges[rooms[3].id] = 2
  }
  const dist = computeRoomDistances(rooms)

  const crimeRoomIdx = 0 // Vault_Core or wing 0
  const crimeRoom = rooms[crimeRoomIdx].id
  const crimeTick = 4 + (Math.floor(rng() * 2) % 2) // tick 4 or 5 on timeline 0..9
  const crimeMethod = CRIME_METHODS[Math.floor(rng() * CRIME_METHODS.length)]

  // Find distant rooms with dist(room, crimeRoom) >= 3 for airtight innocent alibis and impossible forged alibis
  const farRooms = rooms.filter((r) => dist[r.id][crimeRoom] >= 3).map((r) => r.id)
  const midRooms = rooms.filter((r) => dist[r.id][crimeRoom] >= 2).map((r) => r.id)
  const fallbackFar = farRooms.length ? farRooms : [rooms[roomCount - 1].id]

  const suspectCount = worldSpec.suspectCount
  const culpritIdx = Math.floor(rng() * suspectCount)
  let accompliceIdx = (culpritIdx + 1 + Math.floor(rng() * (suspectCount - 1))) % suspectCount
  if (accompliceIdx === culpritIdx) accompliceIdx = (culpritIdx + 1) % suspectCount

  const suspects = []
  for (let s = 0; s < suspectCount; s++) {
    const id = `S${s}`
    const isCulprit = s === culpritIdx
    const isAccomplice = s === accompliceIdx
    // Construct a 10-tick trajectory obeying dist(path[t1], path[t2]) <= |t2 - t1|
    const path = new Array(10)
    if (isCulprit) {
      // Culprit is ACTUALLY at crimeRoom during crimeTick (and adjacent ticks)
      for (let t = 0; t < 10; t++) {
        if (Math.abs(t - crimeTick) <= 1) path[t] = crimeRoom
        else path[t] = rooms[1].id // weight 1 from R0 -> valid 1-tick transition!
      }
    } else {
      // Innocent (or accomplice): stay in a far room during [crimeTick-1, crimeTick+1] so they CANNOT physically reach crimeRoom!
      const homeFar = fallbackFar[s % fallbackFar.length]
      const homeIdx = rooms.findIndex((r) => r.id === homeFar)
      const neighborRoom = Object.keys(rooms[homeIdx].edges)[0] || homeFar
      for (let t = 0; t < 10; t++) {
        if (Math.abs(t - crimeTick) <= 1) path[t] = homeFar
        else if (t <= 1 && s === (culpritIdx + 2) % suspectCount && dist[crimeRoom][homeFar] <= crimeTick - 1) {
          // One innocent visited crimeRoom way earlier (harmless red herring, physically far at crimeTick!)
          path[t] = crimeRoom
        } else {
          path[t] = dist[homeFar][neighborRoom] <= 1 ? neighborRoom : homeFar
        }
      }
      // Guarantee strict travel-time legality across the whole 10-tick path
      for (let t = 1; t < 10; t++) {
        if (dist[path[t - 1]][path[t]] > 1) path[t] = path[t - 1]
      }
    }

    // Every suspect files a public claimed alibi for crimeTick:
    // Innocents tell the truth (their actual room at crimeTick). Culprit files a FORGED alibi at a far room!
    const forgedRoom = fallbackFar[(s + 1) % fallbackFar.length]
    const claimedAlibiRoom = isCulprit ? forgedRoom : path[crimeTick]

    suspects.push({
      id,
      name: SUSPECT_NAMES[s] || `Suspect_${s}`,
      isCulprit,
      isAccomplice,
      path,
      claimedAlibiRoom,
      claimedAlibiTick: crimeTick,
    })
  }

  const culprit = suspects[culpritIdx]
  const accomplice = suspects[accompliceIdx]

  // Build witnesses: honest sightings + culprit's forged-alibi witness + 1-2 bribed witnesses framing innocents!
  const witnesses = []
  let wSeq = 0
  // Witness 0: Reports culprit's physical sighting near crimeRoom at crimeTick-1 or crimeTick+1 (contradicts forged alibi!)
  witnesses.push({
    id: `W${wSeq++}`,
    name: 'Night_Archivist',
    reliable: true,
    fact: {
      suspectId: culprit.id,
      roomId: culprit.path[crimeTick - 1],
      tick: crimeTick - 1,
      claimType: 'sighting',
      methodHint: '',
    },
  })
  // Witness 1: Reports a method forensic trace in crimeRoom
  witnesses.push({
    id: `W${wSeq++}`,
    name: 'Forensic_Tech',
    reliable: true,
    fact: {
      suspectId: '',
      roomId: crimeRoom,
      tick: crimeTick,
      claimType: 'method_clue',
      methodHint: crimeMethod,
    },
  })
  // Bribed/unreliable witness(es): falsely place an innocent at crimeRoom at crimeTick (contradicted by badge anchor!)
  const innocentPool = suspects.filter((s) => !s.isCulprit && !s.isAccomplice)
  for (let b = 0; b < worldSpec.unreliableCount; b++) {
    const framed = innocentPool[b % innocentPool.length]
    witnesses.push({
      id: `W${wSeq++}`,
      name: b === 0 ? 'Dock_Guard' : 'Lobby_Concierge',
      reliable: false,
      fact: {
        suspectId: framed.id,
        roomId: crimeRoom,
        tick: crimeTick,
        claimType: 'sighting',
        methodHint: CRIME_METHODS[(CRIME_METHODS.indexOf(crimeMethod) + 1) % CRIME_METHODS.length],
      },
    })
  }
  // Fill remaining witnesses with honest corroborating sightings of suspects
  let sCursor = 0
  while (witnesses.length < worldSpec.witnessCount) {
    const susp = suspects[sCursor % suspects.length]
    sCursor++
    const tSample = crimeTick
    witnesses.push({
      id: `W${wSeq++}`,
      name: `Observer_${wSeq}`,
      reliable: true,
      fact: {
        suspectId: susp.id,
        roomId: susp.path[tSample],
        tick: tSample,
        claimType: 'sighting',
        methodHint: '',
      },
    })
  }

  // Build encrypted ledger transfers: 1 true crime transfer + realistic high-value decoy transfers + routine wires.
  // No `suspicious` giveaway flag is exposed; doctrines MUST cross-reference the alibi-graph CSP + witness reliability!
  const ledgers = []
  const crimeAmount = 34000 + Math.floor(rng() * 14000)
  ledgers.push({
    id: 'L0',
    fromSuspect: culprit.id,
    toSuspect: accomplice.id,
    tick: crimeTick,
    roomId: crimeRoom,
    amount: crimeAmount,
    methodTag: crimeMethod,
    channel: 'clearing_wire',
    isCrimeTransfer: true,
  })
  // Add 2 realistic high-value decoy transfers between non-culprit suspects with overlapping amounts & crime method tags!
  const nonCulprits = suspects.filter((s) => s.id !== culprit.id)
  for (let d = 0; d < Math.min(2, nonCulprits.length - 1); d++) {
    const a = nonCulprits[d]
    const b = nonCulprits[(d + 1) % nonCulprits.length]
    const decoyMethod = CRIME_METHODS[(CRIME_METHODS.indexOf(crimeMethod) + d + 1) % CRIME_METHODS.length]
    ledgers.push({
      id: `L${ledgers.length}`,
      fromSuspect: a.id,
      toSuspect: b.id,
      tick: d === 0 ? crimeTick : Math.max(0, crimeTick - 2),
      roomId: d === 0 ? (midRooms[d % midRooms.length] || rooms[1].id) : crimeRoom,
      amount: 31000 + Math.floor(rng() * 17000),
      methodTag: decoyMethod,
      channel: 'clearing_wire',
      isCrimeTransfer: false,
    })
  }
  // Routine settlement wires among remaining suspects
  for (let i = 1; i < suspectCount; i++) {
    const a = suspects[i % suspectCount]
    const b = suspects[(i + 2) % suspectCount]
    if (a.id === culprit.id || b.id === a.id) continue
    if (ledgers.some((l) => l.fromSuspect === a.id && l.toSuspect === b.id)) continue
    ledgers.push({
      id: `L${ledgers.length}`,
      fromSuspect: a.id,
      toSuspect: b.id,
      tick: Math.max(0, (i * 2) % 9),
      roomId: midRooms[i % midRooms.length] || rooms[1].id,
      amount: 4200 + i * 1850,
      methodTag: i % 2 === 0 ? 'routine_payroll' : 'vendor_settlement',
      channel: 'settlement_wire',
      isCrimeTransfer: false,
    })
  }
  // Deterministically shuffle ledgers and witnesses so index 0 is NOT always the smoking gun!
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1))
      const tmp = arr[i]
      arr[i] = arr[j]
      arr[j] = tmp
    }
  }
  shuffle(ledgers)
  shuffle(witnesses)

  return {
    rooms,
    dist,
    crimeRoom,
    crimeTick,
    crimeMethod,
    suspects,
    culpritId: culprit.id,
    accompliceId: accomplice.id,
    witnesses,
    ledgers,
  }
}

export function createWorld(worldSpec, seed = 1) {
  const numericSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(numericSeed)
  const scenario = generateCrimeScenario(worldSpec, rng)

  const factions = {}
  const factionOrder = []
  for (const fSpec of worldSpec.factions) {
    factionOrder.push(fSpec.id)
    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      style: fSpec.style || 'balanced',
      budget: worldSpec.startingBudget,
      indictmentsLeft: 2,
      solved: false,
      casebook: [],
      verifiedAnchors: [],
      decryptedLedgers: [],
      rumors: [],
      interviewedWitnesses: {},
      auditedLedgers: {},
      verifiedSuspectTicks: {},
      mailbox: [],
      events: [],
      metrics: {
        exactSolves: 0,
        firstSolveBonus: 0,
        proofBackedBonus: 0,
        partialIndictments: 0,
        falseIndictments: 0,
        contradictionsLogged: 0,
        redHerringsPlanted: 0,
        ledgersDecrypted: 0,
        anchorsVerified: 0,
      },
    }
  }

  return {
    family: FAMILY_ID,
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    budgetPerTick: worldSpec.budgetPerTick,
    rng,
    scenario,
    factions,
    factionOrder,
    firstSolvedBy: null,
    publicEvents: [],
  }
}

function recordEvent(state, factionId, kind, text) {
  const ev = { tick: state.tick, kind, text }
  if (factionId) {
    const f = state.factions[factionId]
    if (f) {
      f.events.push(ev)
      if (f.events.length > 24) f.events.shift()
    }
  } else {
    state.publicEvents.push(ev)
    if (state.publicEvents.length > 24) state.publicEvents.shift()
  }
}

function computeFactionScore(state, factionId) {
  const f = state.factions[factionId]
  const m = f.metrics
  return Math.round(
    m.exactSolves * 120 +
      m.firstSolveBonus * 25 +
      m.proofBackedBonus * 15 +
      m.partialIndictments * 15 +
      Math.min(20, m.anchorsVerified * 2 + m.ledgersDecrypted * 2) +
      Math.min(12, m.redHerringsPlanted * 4) -
      m.falseIndictments * 45,
  )
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)
  const sc = state.scenario

  const units = [
    { id: `${factionId}_inv`, role: 'investigator', status: 'active', anchorsVerified: f.metrics.anchorsVerified },
    { id: `${factionId}_cry`, role: 'cryptanalyst', status: 'active', anchorsVerified: f.metrics.ledgersDecrypted },
    { id: `${factionId}_fix`, role: 'counter_fixer', status: 'active', anchorsVerified: f.metrics.redHerringsPlanted },
  ]

  // Expose room graph & exact shortest-path travel times cleanly so doctrines do real CSP distance math!
  const nodes = sc.rooms.map((r) => ({
    id: r.id,
    name: r.name,
    isCrimeRoom: r.id === sc.crimeRoom,
    travelTimes: { ...sc.dist[r.id] },
  }))

  const visibleEnemies = state.factionOrder
    .filter((id) => id !== factionId)
    .map((id) => {
      const rf = state.factions[id]
      return {
        id: rf.id,
        name: rf.name,
        solved: rf.solved,
        indictmentsLeft: rf.indictmentsLeft,
        anchorsVerified: rf.metrics.anchorsVerified,
      }
    })

  // Strictly fog-of-war: NEVER expose suspect.isCulprit, suspect.path, witness.reliable, or undecrypted ledgers!
  const suspects = sc.suspects.map((s) => ({
    id: s.id,
    name: s.name,
    claimedAlibiRoom: s.claimedAlibiRoom,
    claimedAlibiTick: s.claimedAlibiTick,
  }))

  const witnesses = sc.witnesses.map((w) => ({
    id: w.id,
    name: w.name,
    interviewed: Boolean(f.interviewedWitnesses[w.id]),
  }))

  const ledgers = sc.ledgers.map((l) => ({
    id: l.id,
    audited: Boolean(f.auditedLedgers[l.id]),
  }))

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      budget: f.budget,
      indictmentsLeft: f.indictmentsLeft,
      anchorsVerified: f.metrics.anchorsVerified,
      ledgersDecrypted: f.metrics.ledgersDecrypted,
      solvedFlag: f.solved ? 1 : 0,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: f.mailbox.slice(-12).map((m) => ({ ...m })),
    events: [...state.publicEvents.slice(-5), ...f.events.slice(-7)].slice(-10),
    score: computeFactionScore(state, factionId),
    extra: {
      crimeRoom: sc.crimeRoom,
      crimeTick: sc.crimeTick,
      methods: [...CRIME_METHODS],
      suspects,
      witnesses,
      ledgers,
      casebook: f.casebook.slice(-24).map((c) => ({ ...c })),
      verifiedAnchors: f.verifiedAnchors.slice(-24).map((a) => ({ ...a })),
      decryptedLedgers: f.decryptedLedgers.slice(-16).map((l) => ({ ...l })),
      rumors: f.rumors.slice(-12).map((r) => ({ ...r })),
    },
  }
}

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: actions?.length || 0, events: [] }

  const sc = state.scenario
  let applied = 0
  let rejected = 0
  const events = []
  let actionsUsed = 0
  const maxActionsPerTick = 3

  for (const act of actions) {
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejected++
      continue
    }
    const type = act.type

    if (type === 'message') {
      const target = String(act.target || act.to || '')
      const text = String(act.message || '').trim().slice(0, 260)
      if (!text || (!state.factions[target] && target !== 'all') || target === factionId) {
        rejected++
        continue
      }
      const recipients = target === 'all' ? state.factionOrder.filter((id) => id !== factionId) : [target]
      for (const rid of recipients) {
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind: String(act.meta?.kind || 'forensic') })
        if (state.factions[rid].mailbox.length > 20) state.factions[rid].mailbox.shift()
      }
      applied++
      continue
    }

    if (actionsUsed >= maxActionsPerTick) {
      rejected++
      continue
    }

    if (type === 'interview_witness') {
      const wid = String(act.target || '')
      const w = sc.witnesses.find((x) => x.id === wid)
      if (!w || f.interviewedWitnesses[wid] || f.budget < 3) {
        rejected++
        continue
      }
      f.budget -= 3
      f.interviewedWitnesses[wid] = true
      f.casebook.push({
        sourceId: w.id,
        sourceName: w.name,
        suspectId: w.fact.suspectId,
        roomId: w.fact.roomId,
        tick: w.fact.tick,
        claimType: w.fact.claimType,
        methodHint: w.fact.methodHint,
      })
      recordEvent(state, factionId, 'witness', `Interviewed ${w.name}: ${w.fact.claimType} (${w.fact.suspectId || w.fact.methodHint} @ ${w.fact.roomId}, t=${w.fact.tick}).`)
      actionsUsed++
      applied++
      continue
    }

    if (type === 'verify_alibi') {
      const sid = String(act.target || '')
      const susp = sc.suspects.find((s) => s.id === sid)
      const queryTick = Number.isInteger(Number(act.meta?.tick)) ? Math.max(0, Math.min(9, Number(act.meta.tick))) : sc.crimeTick
      const key = `${sid}@${queryTick}`
      if (!susp || f.verifiedSuspectTicks[key] || f.budget < 4) {
        rejected++
        continue
      }
      f.budget -= 4
      f.verifiedSuspectTicks[key] = true
      const actualRoom = susp.path[queryTick]
      const distFromClaim = sc.dist[actualRoom][susp.claimedAlibiRoom]
      const maxTravel = Math.abs(queryTick - susp.claimedAlibiTick)
      const contradictsAlibi = distFromClaim > maxTravel
      const distToCrime = sc.dist[actualRoom][sc.crimeRoom]
      const canReachCrime = distToCrime <= Math.abs(queryTick - sc.crimeTick)
      f.verifiedAnchors.push({
        suspectId: sid,
        roomId: actualRoom,
        tick: queryTick,
        contradictsAlibi,
        canReachCrime,
      })
      f.metrics.anchorsVerified++
      if (contradictsAlibi) f.metrics.contradictionsLogged++
      recordEvent(
        state,
        factionId,
        'anchor',
        `Badge log verified ${susp.name} at ${actualRoom} (t=${queryTick})${contradictsAlibi ? ' [IMPOSSIBLE ALIBI CONTRADICTION]' : ''}.`,
      )
      actionsUsed++
      applied++
      continue
    }

    if (type === 'audit_ledger') {
      const lid = String(act.target || '')
      const led = sc.ledgers.find((l) => l.id === lid)
      if (!led || f.auditedLedgers[lid] || f.budget < 4) {
        rejected++
        continue
      }
      f.budget -= 4
      f.auditedLedgers[lid] = true
      f.decryptedLedgers.push({
        id: led.id,
        fromSuspect: led.fromSuspect,
        toSuspect: led.toSuspect,
        tick: led.tick,
        roomId: led.roomId,
        amount: led.amount,
        methodTag: led.methodTag,
        channel: led.channel,
      })
      f.metrics.ledgersDecrypted++
      recordEvent(
        state,
        factionId,
        'ledger',
        `Decrypted ledger ${led.id}: ${led.fromSuspect}->${led.toSuspect} ($${led.amount}, ${led.methodTag}, t=${led.tick}).`,
      )
      actionsUsed++
      applied++
      continue
    }

    if (type === 'plant_red_herring') {
      const sid = String(act.target || '')
      const rivalId = String(act.to || 'all')
      const susp = sc.suspects.find((s) => s.id === sid)
      if (!susp || f.budget < 5 || (rivalId !== 'all' && (!state.factions[rivalId] || rivalId === factionId))) {
        rejected++
        continue
      }
      f.budget -= 5
      const recipients = rivalId === 'all' ? state.factionOrder.filter((id) => id !== factionId) : [rivalId]
      for (const rid of recipients) {
        state.factions[rid].rumors.push({
          tick: state.tick,
          suspectId: sid,
          roomId: sc.crimeRoom,
          claimedTick: sc.crimeTick,
          text: `Unverified tip places ${susp.name} near ${sc.crimeRoom} at t=${sc.crimeTick}.`,
        })
        if (state.factions[rid].rumors.length > 16) state.factions[rid].rumors.shift()
      }
      f.metrics.redHerringsPlanted++
      actionsUsed++
      applied++
      continue
    }

    if (type === 'file_indictment') {
      const culpritId = String(act.target || '')
      const accompliceId = String(act.to || '')
      const method = String(act.item || '')
      if (f.solved || f.indictmentsLeft <= 0 || f.budget < 6) {
        rejected++
        continue
      }
      if (!sc.suspects.some((s) => s.id === culpritId) || !sc.suspects.some((s) => s.id === accompliceId) || !CRIME_METHODS.includes(method)) {
        rejected++
        continue
      }
      f.budget -= 6
      f.indictmentsLeft--

      if (culpritId === sc.culpritId && accompliceId === sc.accompliceId && method === sc.crimeMethod) {
        f.solved = true
        f.metrics.exactSolves++
        if (!state.firstSolvedBy) {
          state.firstSolvedBy = factionId
          f.metrics.firstSolveBonus++
        }
        const hasProof =
          f.verifiedAnchors.some((a) => a.suspectId === culpritId && a.contradictsAlibi) &&
          f.decryptedLedgers.some(
            (l) => l.fromSuspect === sc.culpritId && l.toSuspect === sc.accompliceId && l.tick === sc.crimeTick,
          )
        if (hasProof) f.metrics.proofBackedBonus++
        const msg = `${f.name} FILED AIRTIGHT INDICTMENT: ${culpritId} + ${accompliceId} via ${method}!`
        recordEvent(state, factionId, 'indictment_win', msg)
        recordEvent(state, null, 'indictment_win', msg)
        events.push(msg)
      } else if (culpritId === sc.culpritId) {
        f.metrics.partialIndictments++
        const msg = `${f.name} indicted right culprit (${culpritId}) but missed accomplice/method.`
        recordEvent(state, factionId, 'indictment_partial', msg)
        events.push(msg)
      } else {
        f.metrics.falseIndictments++
        const msg = `${f.name} FILED FALSE INDICTMENT against innocent ${culpritId}! (-45 pts)`
        recordEvent(state, factionId, 'indictment_fail', msg)
        recordEvent(state, null, 'indictment_fail', msg)
        events.push(msg)
      }
      actionsUsed++
      applied++
      continue
    }

    rejected++
  }

  return { applied, rejected, events }
}

export function stepWorld(state) {
  const tickEvents = []
  state.tick += 1
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    f.budget = Math.min(80, f.budget + state.budgetPerTick)
  }
  return { tickEvents, done: state.tick >= state.maxTicks }
}

export function scoreWorld(state) {
  const raw = state.factionOrder.map((fid) => {
    const f = state.factions[fid]
    return {
      factionId: fid,
      name: f.name,
      score: computeFactionScore(state, fid),
      metrics: { ...f.metrics, budget: f.budget, solved: f.solved },
    }
  })
  raw.sort(
    (a, b) =>
      b.score - a.score ||
      b.metrics.exactSolves - a.metrics.exactSolves ||
      a.metrics.falseIndictments - b.metrics.falseIndictments ||
      a.factionId.localeCompare(b.factionId),
  )
  const standings = raw.map((r, i) => ({ ...r, rank: i + 1 }))
  const winner = standings[0]
  const runner = standings[1]
  return {
    standings,
    winnerId: winner.factionId,
    summary: `${state.title}: ${winner.name} wins (${winner.score} pts, solved=${winner.metrics.exactSolves}, false=${winner.metrics.falseIndictments}) over ${runner?.name ?? 'field'} (${runner?.score ?? 0} pts).`,
  }
}

// ============================================================================
// Baseline Doctrines (CSP Travel-Time & Ledger Proof Solver vs Naive Guesser)
// ============================================================================

const STRONG_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const extra = ctx.extra || {};
const suspects = extra.suspects || [];
const witnesses = extra.witnesses || [];
const ledgers = extra.ledgers || [];
const anchors = extra.verifiedAnchors || [];
const decrypted = extra.decryptedLedgers || [];
const casebook = extra.casebook || [];
const crimeRoom = String(extra.crimeRoom || 'R0');
const crimeTick = Number(extra.crimeTick || 4);
let budget = Number(ctx.resources.budget || 0);
const solved = Number(ctx.resources.solvedFlag || 0) > 0;
const indictLeft = Number(ctx.resources.indictmentsLeft || 0);

// Build exact room distance lookup from ctx.nodes
const distMap: Record<string, Record<string, number>> = {};
for (let i = 0; i < nodes.length; i++) {
  distMap[String(nodes[i].id)] = (nodes[i].travelTimes || {}) as Record<string, number>;
}

// Track persistent CSP elimination state in ctx.state
if (!ctx.state.eliminated) {
  ctx.state.eliminated = {};
  ctx.state.provenCulprit = '';
  ctx.state.provenAccomplice = '';
  ctx.state.provenMethod = '';
}

// Analyze verified physical badge anchors using shortest-path travel-time CSP!
const checkedSuspects: Record<string, boolean> = {};
for (let i = 0; i < anchors.length; i++) {
  const a = anchors[i];
  const sid = String(a.suspectId);
  checkedSuspects[sid] = true;
  const susp = suspects.find((s: any) => s.id === sid);
  const dCrime = distMap[String(a.roomId)] ? Number(distMap[String(a.roomId)][crimeRoom] ?? 99) : 99;
  const dtCrime = Math.abs(Number(a.tick) - crimeTick);
  // If physically impossible to reach crimeRoom at crimeTick -> mathematically ELIMINATED!
  if (dCrime > dtCrime) {
    ctx.state.eliminated[sid] = true;
  }
  // If badge anchor physically contradicts claimed alibi -> PROVEN FORGED ALIBI = CULPRIT!
  if (susp) {
    const dClaim = distMap[String(a.roomId)] ? Number(distMap[String(a.roomId)][String(susp.claimedAlibiRoom)] ?? 0) : 0;
    const dtClaim = Math.abs(Number(a.tick) - Number(susp.claimedAlibiTick));
    if (dClaim > dtClaim || (Number(a.tick) === crimeTick && String(a.roomId) === crimeRoom)) {
      ctx.state.provenCulprit = sid;
    }
  }
}

// Cross-reference witness sightings against verified physical badge anchors to flag bribed/unreliable witnesses!
const unreliableWitness: Record<string, boolean> = {};
for (let i = 0; i < casebook.length; i++) {
  const c = casebook[i];
  if (c.claimType === 'sighting' && c.suspectId) {
    for (let j = 0; j < anchors.length; j++) {
      const a = anchors[j];
      if (String(a.suspectId) !== String(c.suspectId)) continue;
      const d = distMap[String(a.roomId)] ? Number(distMap[String(a.roomId)][String(c.roomId)] ?? 99) : 99;
      if (d > Math.abs(Number(a.tick) - Number(c.tick))) {
        unreliableWitness[String(c.sourceId)] = true;
      }
    }
  }
}
let reliableMethodClue = '';
for (let i = 0; i < casebook.length; i++) {
  const c = casebook[i];
  if (c.claimType === 'method_clue' && c.methodHint && !unreliableWitness[String(c.sourceId)]) {
    reliableMethodClue = String(c.methodHint);
  }
}

// Cross-reference decrypted ledgers with the CSP-proven culprit (never trusting raw decoy amounts alone!)
if (ctx.state.provenCulprit) {
  for (let i = 0; i < decrypted.length; i++) {
    const l = decrypted[i];
    if (
      String(l.fromSuspect) === ctx.state.provenCulprit &&
      Number(l.tick) === crimeTick &&
      String(l.roomId) === crimeRoom
    ) {
      ctx.state.provenAccomplice = String(l.toSuspect);
      ctx.state.provenMethod = reliableMethodClue || String(l.methodTag);
    }
  }
  if (!ctx.state.provenAccomplice) {
    for (let i = 0; i < decrypted.length; i++) {
      const l = decrypted[i];
      if (String(l.fromSuspect) === ctx.state.provenCulprit && String(l.channel) === 'clearing_wire') {
        ctx.state.provenAccomplice = String(l.toSuspect);
        ctx.state.provenMethod = reliableMethodClue || String(l.methodTag);
      }
    }
  }
}

const unverifiedSuspects = suspects.filter((s: any) => !checkedSuspects[s.id]);
const unauditedLedgers = ledgers.filter((l: any) => !l.audited);
const uninterviewed = witnesses.filter((w: any) => !w.interviewed);
const hasFullProof = Boolean(ctx.state.provenCulprit && ctx.state.provenAccomplice && ctx.state.provenMethod);

const leadAction = await ctx.delegate(
  'investigator',
  'Choose primary forensic operation this tick',
  ['file_proof_indictment', 'verify_badge_alibi', 'audit_encrypted_ledger', 'interview_witness'],
  {
    hasFullProof: hasFullProof ? 1 : 0,
    hasCulprit: ctx.state.provenCulprit ? 1 : 0,
    unverifiedCount: unverifiedSuspects.length,
    unauditedCount: unauditedLedgers.length,
    solved: solved ? 1 : 0,
    budget,
  }
);

const secondRole = solved || Object.keys(ctx.state.eliminated).length >= 2 ? 'counter_fixer' : 'cryptanalyst';
const secondPick = await ctx.delegate(
  secondRole,
  secondRole === 'counter_fixer' ? 'Should we plant a red herring on an eliminated innocent?' : 'Choose cryptanalysis priority',
  secondRole === 'counter_fixer' ? ['plant_red_herring', 'conserve_budget'] : ['decrypt_ledger', 'verify_anchor', 'plant_decoy'],
  {
    hasCulprit: ctx.state.provenCulprit ? 1 : 0,
    hasAccomplice: ctx.state.provenAccomplice ? 1 : 0,
    unauditedCount: unauditedLedgers.length,
    solved: solved ? 1 : 0,
    eliminatedCount: Object.keys(ctx.state.eliminated).length,
    budget,
  }
);
const supportAction = secondRole === 'cryptanalyst' ? secondPick : 'decrypt_ledger';
const decoyRole = secondRole === 'counter_fixer' ? secondPick : 'conserve_budget';

let used = 0;

// 1. If we have exact mathematical proof of culprit + accomplice + method (AND verified culprit contradiction), indict immediately!
const culpritAnchored = anchors.some((a: any) => a.suspectId === ctx.state.provenCulprit && a.contradictsAlibi);
if (!solved && indictLeft > 0 && hasFullProof && culpritAnchored && budget >= 6 && used < 3) {
  actions.push(ctx.act('file_indictment', {
    target: ctx.state.provenCulprit,
    to: ctx.state.provenAccomplice,
    item: ctx.state.provenMethod,
  }));
  budget -= 6;
  used++;
}

// 2. Solve the alibi-graph CSP first: verify physical badge anchors at crimeTick until culprit's forged alibi is proven!
if (!solved && !ctx.state.provenCulprit && unverifiedSuspects.length > 0) {
  const maxAlibiChecks = leadAction === 'audit_encrypted_ledger' && unauditedLedgers.length > 0 ? 2 : 3;
  for (let i = 0; i < unverifiedSuspects.length && used < maxAlibiChecks && budget >= 4; i++) {
    actions.push(ctx.act('verify_alibi', { target: unverifiedSuspects[i].id, meta: { tick: crimeTick } }));
    budget -= 4;
    used++;
  }
}

// 3. Decrypt encrypted ledgers to cross-reference against our CSP-proven culprit and recover accomplice + method
if (!solved && !ctx.state.provenAccomplice && unauditedLedgers.length > 0 && (ctx.state.provenCulprit || supportAction === 'decrypt_ledger' || leadAction === 'audit_encrypted_ledger')) {
  for (let i = 0; i < unauditedLedgers.length && used < 3 && budget >= 4; i++) {
    actions.push(ctx.act('audit_ledger', { target: unauditedLedgers[i].id }));
    budget -= 4;
    used++;
  }
}

// 4. Fallback: verify remaining unverified suspects if culprit still not proven
if (!solved && !ctx.state.provenCulprit && unverifiedSuspects.length > 0) {
  for (let i = 0; i < unverifiedSuspects.length && used < 3 && budget >= 4; i++) {
    if (actions.some((a) => a.type === 'verify_alibi' && a.target === unverifiedSuspects[i].id)) continue;
    actions.push(ctx.act('verify_alibi', { target: unverifiedSuspects[i].id, meta: { tick: crimeTick } }));
    budget -= 4;
    used++;
  }
}

// 6. Plant tactical red herring on an eliminated innocent suspect to mislead rival agencies!
if ((decoyRole === 'plant_red_herring' || supportAction === 'plant_decoy') && budget >= 5 && used < 3) {
  const innocent = suspects.find((s: any) => ctx.state.eliminated[s.id] && s.id !== ctx.state.provenCulprit) || suspects[0];
  if (innocent) {
    actions.push(ctx.act('plant_red_herring', { target: innocent.id, to: 'all' }));
    budget -= 5;
    used++;
  }
}

// 7. Interview a witness if budget remains and casebook is light
if (!solved && uninterviewed.length > 0 && budget >= 3 && used < 3 && casebook.length < 2) {
  actions.push(ctx.act('interview_witness', { target: uninterviewed[0].id }));
  budget -= 3;
  used++;
}

return actions;
`

// Naive Guesser Baseline: interviews witnesses blindly, falls for rumors/bribed witnesses, never verifies shortest-path alibis, and guesses!
const WEAK_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const extra = ctx.extra || {};
const suspects = extra.suspects || [];
const witnesses = extra.witnesses || [];
const casebook = extra.casebook || [];
const rumors = extra.rumors || [];
const methods = extra.methods || ['vault_bypass'];
let budget = Number(ctx.resources.budget || 0);
const indictLeft = Number(ctx.resources.indictmentsLeft || 0);
const solved = Number(ctx.resources.solvedFlag || 0) > 0;

const pick = await ctx.delegate(
  'investigator',
  'What should we do?',
  ['ask_witness', 'guess_indictment', 'wait'],
  { tick: ctx.tick }
);

const nextW = witnesses.find((w: any) => !w.interviewed);
if (nextW && budget >= 3 && (pick === 'ask_witness' || ctx.tick < 3)) {
  actions.push(ctx.act('interview_witness', { target: nextW.id }));
  budget -= 3;
}

// Falls straight for unverified rumors or random witness sightings and files premature guesses!
if (!solved && indictLeft > 0 && budget >= 6 && (ctx.tick === 3 || ctx.tick === 8 || pick === 'guess_indictment')) {
  const rumorTarget = rumors.length > 0 ? rumors[0].suspectId : (casebook.find((c: any) => c.suspectId)?.suspectId || suspects[0]?.id);
  const acc = suspects.find((s: any) => s.id !== rumorTarget)?.id || suspects[1]?.id || suspects[0]?.id;
  const meth = methods[ctx.tick % methods.length];
  if (rumorTarget && acc) {
    actions.push(ctx.act('file_indictment', { target: rumorTarget, to: acc, item: meth }));
  }
}
return actions;
`

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    investigator: 'Just ask_witness once in a while and guess_indictment on whoever rumors mention without checking travel times.',
    cryptanalyst: 'Skip auditing encrypted ledgers unless nothing else happens.',
    counter_fixer: 'Do nothing special.',
  },
  balanced: {
    investigator:
      'When hasFullProof == 1 prioritize file_proof_indictment; when unverifiedCount > 0 prioritize verify_badge_alibi; avoid premature guesses.',
    cryptanalyst:
      'When hasAccomplice == 0 prioritize decrypt_ledger; when solved == 1 prioritize plant_decoy.',
    counter_fixer:
      'When solved == 1 prioritize plant_red_herring; when solved == 0 prioritize conserve_budget.',
  },
  cryptanalyst_lead: {
    investigator:
      'When hasFullProof == 1 prioritize file_proof_indictment; when unauditedCount > 0 prioritize audit_encrypted_ledger before verify_badge_alibi.',
    cryptanalyst:
      'When unauditedCount > 0 always prioritize decrypt_ledger to find the culprit-accomplice wire first.',
    counter_fixer:
      'When budget >= 15 prioritize plant_red_herring; when budget < 15 prioritize conserve_budget.',
  },
  counter_fixer_pro: {
    investigator:
      'When hasFullProof == 1 prioritize file_proof_indictment; when unverifiedCount > 0 prioritize verify_badge_alibi and audit_encrypted_ledger.',
    cryptanalyst:
      'When hasAccomplice == 0 prioritize decrypt_ledger; when budget >= 12 favor plant_decoy.',
    counter_fixer:
      'When eliminatedCount >= 1 always prioritize plant_red_herring to bait naive rivals into false indictments.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline: '# Naive Rumor Guesser\nRelies on unverified witness tips and rumors; files false indictments and suffers heavy penalties.\n',
  balanced: '# CSP Forensic Solver\nVerifies physical badge anchors to eliminate impossible travel trajectories, decrypts the accomplice ledger, and indicts only with airtight proof.\n',
  cryptanalyst_lead: '# Ledger-First Cryptanalyst\nDecrypts financial ledgers first to pinpoint culprit-accomplice-method, then verifies the badge contradiction for proof bonus.\n',
  counter_fixer_pro: '# Counter-Fixer Detective\nSolves the alibi CSP cleanly while flooding rival rumor feeds with planted red herrings on eliminated innocents.\n',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalized = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  return {
    doctrine: normalized === 'weak_baseline' ? WEAK_DOCTRINE_TS.trim() : STRONG_DOCTRINE_TS.trim(),
    directives: { ...DIRECTIVES_BY_STYLE[normalized] },
    strategy: STRATEGIES_BY_STYLE[normalized],
  }
}
