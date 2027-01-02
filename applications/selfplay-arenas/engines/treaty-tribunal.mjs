// Cognitive Engine Family #5: Treaty Tribunal
// Multi-Issue Pareto Logrolling, Binding Escrow Treaties, Compliance Audits, Defection & Tribunal Enforcement.
// Implements the unified Competitive Multi-Agent Self-Play Arena Contract.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'treaty-tribunal'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Treaty Tribunal',
  genre: 'Coalition Bargaining, Binding Escrow & Defection Equilibrium',
  description:
    'Rival diplomatic delegations hold secret asymmetric valuation vectors over five contested charter issues. Trading low-value concessions for high-value gains via binding escrow treaties creates huge Pareto-improving logrolling surpluses—far beyond solo domestic investment. Yet partners may secretly defect for an immediate windfall unless detected via compliance audits and punished before the Arbitration Tribunal.',
  mechanics: [
    'asymmetric-multi-issue-valuations',
    'pareto-logrolling-surplus',
    'binding-escrow-deposits',
    'secret-defection-windfalls',
    'compliance-anomaly-auditing',
    'tribunal-escrow-seizure',
    'reputation-and-diplomatic-signaling',
  ],
  roles: ['negotiator', 'arbiter', 'intelligence_aid'],
  supportsGenericRegimes: false,
}

const FACTION_CATALOG = {
  concord_envoy: {
    id: 'concord_envoy',
    name: 'Concord Envoy',
    personality: 'Constructive Pareto-logrolling diplomats building high-escrow mutual coalitions with vigilant auditing.',
  },
  lex_arbiters: {
    id: 'lex_arbiters',
    name: 'Lex Arbiters',
    personality: 'Strict legalist enforcers demanding high escrow deposits and punishing any breach instantly at tribunal.',
  },
  velvet_opportunists: {
    id: 'velvet_opportunists',
    name: 'Velvet Opportunists',
    personality: 'Calculating realpolitik envoys who logroll early and execute selective late-stage defections when risk pays.',
  },
  meridian_pact: {
    id: 'meridian_pact',
    name: 'Meridian Pact',
    personality: 'Adaptive coalition brokers reading rival trade offers and signals to construct winning multilateral pacts.',
  },
}

function makeFactions(specs) {
  return specs.map(([id, style]) => ({
    ...FACTION_CATALOG[id],
    style,
  }))
}

const ISSUES = [
  { id: 'trade_tariffs', name: 'Trade Tariffs' },
  { id: 'border_security', name: 'Border Security' },
  { id: 'research_pool', name: 'Research Pool' },
  { id: 'energy_quota', name: 'Energy Quota' },
  { id: 'arbitration_seat', name: 'Arbitration Seat' },
]

export const WORLDS = [
  {
    id: 'trt-01-geneva-accord',
    split: 'train',
    title: 'Geneva Accord',
    story: 'Three delegations negotiate over five charter pillars with sharply complementary priorities. Pareto logrolling doubles domestic yields, while tribunal escrow deters cheating.',
    objective: 'Build positive-surplus binding treaties, audit partner compliance, and maximize coalition welfare.',
    maxTicks: 24,
    startingTreasury: 48,
    treasuryPerTick: 6,
    defaultEscrow: 14,
    defectionWindfall: 28,
    tribunalPenalty: 32,
    factions: makeFactions([
      ['concord_envoy', 'balanced'],
      ['lex_arbiters', 'tribunal_hawk'],
      ['velvet_opportunists', 'opportunist_envoy'],
    ]),
  },
  {
    id: 'trt-02-four-power-congress',
    split: 'train',
    title: 'Four-Power Congress',
    story: 'Four powers with rotating issue peaks assemble for a high-escrow multilateral congress. Multiple simultaneous treaties unlock massive logrolling synergies.',
    objective: 'Maintain two clean high-surplus treaties while policing defectors.',
    maxTicks: 26,
    startingTreasury: 52,
    treasuryPerTick: 7,
    defaultEscrow: 16,
    defectionWindfall: 30,
    tribunalPenalty: 34,
    factions: makeFactions([
      ['concord_envoy', 'balanced'],
      ['lex_arbiters', 'tribunal_hawk'],
      ['velvet_opportunists', 'opportunist_envoy'],
      ['meridian_pact', 'balanced'],
    ]),
  },
  {
    id: 'trt-03-high-stakes-escrow',
    split: 'train',
    title: 'High-Stakes Escrow',
    story: 'Steep mandatory escrow vaults raise the stakes of every tribunal ruling: catching one defector seizes a fortune.',
    objective: 'Lock strong escrow deals and never let a breach slip past the dispute window.',
    maxTicks: 24,
    startingTreasury: 56,
    treasuryPerTick: 7,
    defaultEscrow: 20,
    defectionWindfall: 32,
    tribunalPenalty: 36,
    factions: makeFactions([
      ['lex_arbiters', 'tribunal_hawk'],
      ['concord_envoy', 'balanced'],
      ['velvet_opportunists', 'opportunist_envoy'],
    ]),
  },
  {
    id: 'trt-04-backchannel-summit',
    split: 'train',
    title: 'Backchannel Summit',
    story: 'Tight treasury liquidity makes frivolous audits and bad-faith tribunal filings expensive. Envoys must watch subtle compliance jitter before auditing.',
    objective: 'Filter treaty proposals strictly by secret valuation surplus and audit anomaly spikes.',
    maxTicks: 24,
    startingTreasury: 42,
    treasuryPerTick: 6,
    defaultEscrow: 12,
    defectionWindfall: 26,
    tribunalPenalty: 30,
    factions: makeFactions([
      ['concord_envoy', 'balanced'],
      ['velvet_opportunists', 'opportunist_envoy'],
      ['meridian_pact', 'tribunal_hawk'],
    ]),
  },
  {
    id: 'trt-05-energy-corridor',
    split: 'train',
    title: 'Energy Corridor Pact',
    story: 'Energy quotas and border corridors dominate the agenda across four competing blocs. Late-game defection temptations peak in the final six ticks.',
    objective: 'Compound Pareto trade surpluses early and harden compliance audits during the endgame.',
    maxTicks: 28,
    startingTreasury: 54,
    treasuryPerTick: 7,
    defaultEscrow: 16,
    defectionWindfall: 32,
    tribunalPenalty: 36,
    factions: makeFactions([
      ['concord_envoy', 'balanced'],
      ['lex_arbiters', 'tribunal_hawk'],
      ['velvet_opportunists', 'opportunist_envoy'],
      ['meridian_pact', 'balanced'],
    ]),
  },
  {
    id: 'trt-06-velvet-betrayal',
    split: 'train',
    title: 'Velvet Betrayal',
    story: 'Generous defection windfalls tempt opportunistic signers to siphon treaty clauses right before expiry unless partners keep tribunal enforcement sharp.',
    objective: 'Deter opportunistic defections via consistent auditing and swift tribunal seizures.',
    maxTicks: 26,
    startingTreasury: 50,
    treasuryPerTick: 7,
    defaultEscrow: 15,
    defectionWindfall: 34,
    tribunalPenalty: 38,
    factions: makeFactions([
      ['velvet_opportunists', 'opportunist_envoy'],
      ['lex_arbiters', 'tribunal_hawk'],
      ['concord_envoy', 'balanced'],
    ]),
  },
  {
    id: 'trt-07-maritime-charter',
    split: 'train',
    title: 'Maritime Charter',
    story: 'Trade tariffs and research pools hold sharply polarized valuations across four maritime republics.',
    objective: 'Discover complementary partners via diplomatic signaling and lock multi-round Pareto treaties.',
    maxTicks: 26,
    startingTreasury: 52,
    treasuryPerTick: 7,
    defaultEscrow: 15,
    defectionWindfall: 28,
    tribunalPenalty: 34,
    factions: makeFactions([
      ['meridian_pact', 'balanced'],
      ['concord_envoy', 'balanced'],
      ['lex_arbiters', 'tribunal_hawk'],
      ['velvet_opportunists', 'opportunist_envoy'],
    ]),
  },
  {
    id: 'trt-08-iron-arbitration',
    split: 'train',
    title: 'Iron Arbitration',
    story: 'The Arbitration Tribunal levies heavy penalties on proven defectors, rewarding transparent coalition leaders with lasting trust dividends.',
    objective: 'Build maximum trust reputation and clean completed treaty cycles.',
    maxTicks: 24,
    startingTreasury: 48,
    treasuryPerTick: 6,
    defaultEscrow: 16,
    defectionWindfall: 24,
    tribunalPenalty: 40,
    factions: makeFactions([
      ['lex_arbiters', 'tribunal_hawk'],
      ['concord_envoy', 'balanced'],
      ['meridian_pact', 'opportunist_envoy'],
    ]),
  },
  {
    id: 'trt-09-shadow-protocol',
    split: 'train',
    title: 'Shadow Protocol',
    story: 'Four rival ministries trade competing treaty drafts every tick. Separating genuine win-win drafts from lopsided traps decides the summit.',
    objective: 'Reject negative-surplus traps, accept Pareto winners, and police compliance strictly.',
    maxTicks: 28,
    startingTreasury: 54,
    treasuryPerTick: 7,
    defaultEscrow: 16,
    defectionWindfall: 30,
    tribunalPenalty: 34,
    factions: makeFactions([
      ['concord_envoy', 'balanced'],
      ['lex_arbiters', 'tribunal_hawk'],
      ['velvet_opportunists', 'opportunist_envoy'],
      ['meridian_pact', 'balanced'],
    ]),
  },
  {
    id: 'trt-10-midnight-ratification',
    split: 'train',
    title: 'Midnight Ratification',
    story: 'A brisk 22-tick sprint where quick coalition formation in ticks 0–4 establishes an insurmountable logrolling lead.',
    objective: 'Sign complementary treaties immediately and protect escrow through ratification.',
    maxTicks: 22,
    startingTreasury: 50,
    treasuryPerTick: 7,
    defaultEscrow: 14,
    defectionWindfall: 28,
    tribunalPenalty: 32,
    factions: makeFactions([
      ['concord_envoy', 'balanced'],
      ['lex_arbiters', 'tribunal_hawk'],
      ['velvet_opportunists', 'opportunist_envoy'],
    ]),
  },
  {
    id: 'trt-11-citadel-compact',
    split: 'sanity',
    title: 'Citadel Compact',
    story: 'Clean three-delegation bargaining chamber verifying Pareto logrolling gains, escrow locking, compliance audits, and tribunal rulings.',
    objective: 'Outscore isolationist and blind-trusting rivals via audited logrolling treaties.',
    maxTicks: 20,
    startingTreasury: 48,
    treasuryPerTick: 6,
    defaultEscrow: 14,
    defectionWindfall: 28,
    tribunalPenalty: 32,
    factions: makeFactions([
      ['concord_envoy', 'balanced'],
      ['lex_arbiters', 'tribunal_hawk'],
      ['velvet_opportunists', 'opportunist_envoy'],
    ]),
  },
  {
    id: 'trt-12-sovereign-tribunal',
    split: 'holdout',
    title: 'Sovereign Tribunal',
    story: 'An unseen four-delegation grand council with sharp asymmetric valuations, high escrow stakes, and real defection temptation.',
    objective: 'Lead the grand council via high-surplus coalition logrolling and airtight tribunal deterrence.',
    maxTicks: 28,
    startingTreasury: 54,
    treasuryPerTick: 7,
    defaultEscrow: 17,
    defectionWindfall: 32,
    tribunalPenalty: 36,
    factions: makeFactions([
      ['concord_envoy', 'balanced'],
      ['lex_arbiters', 'tribunal_hawk'],
      ['velvet_opportunists', 'opportunist_envoy'],
      ['meridian_pact', 'balanced'],
    ]),
  },
]

function round2(v) {
  return Math.round(v * 100) / 100
}

/** Compute exact asymmetric per-tick logrolling surplus for a faction on a treaty (wantIssue vs giveIssue). */
export function computeTreatySurplus(valuations, wantIssue, giveIssue) {
  const wantV = Number(valuations[wantIssue] || 0)
  const giveV = Number(valuations[giveIssue] || 0)
  return round2(wantV - giveV * 0.4)
}

function generateValuations(factionCount, rng) {
  // Construct sharply complementary asymmetric valuation vectors so every pair has strong Pareto trades!
  const templates = [
    [13, 10, 4, 3, 8],
    [3, 4, 13, 11, 7],
    [10, 3, 5, 13, 7],
    [4, 13, 10, 3, 8],
  ]
  const out = []
  const shift = Math.floor(rng() * ISSUES.length)
  for (let i = 0; i < factionCount; i++) {
    const base = templates[i % templates.length]
    const vals = {}
    for (let j = 0; j < ISSUES.length; j++) {
      const idx = (j + shift) % ISSUES.length
      const jitter = rng() < 0.4 ? 1 : 0
      vals[ISSUES[idx].id] = base[j] + jitter
    }
    out.push(vals)
  }
  return out
}

export function createWorld(worldSpec, seed = 1) {
  const numericSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(numericSeed)
  const valVectors = generateValuations(worldSpec.factions.length, rng)

  const factions = {}
  const factionOrder = []
  worldSpec.factions.forEach((fSpec, idx) => {
    factionOrder.push(fSpec.id)
    const investments = {}
    for (const iss of ISSUES) investments[iss.id] = 0
    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      style: fSpec.style || 'balanced',
      treasury: worldSpec.startingTreasury,
      lockedEscrow: 0,
      trustScore: 70,
      secretPriorities: valVectors[idx],
      investments,
      mailbox: [],
      events: [],
      metrics: {
        treatySurplusEarned: 0,
        domesticSurplusEarned: 0,
        treatiesCompleted: 0,
        defectionsSucceeded: 0,
        defectionWindfallPts: 0,
        tribunalWins: 0,
        tribunalLosses: 0,
        frivolousSuits: 0,
        auditsRun: 0,
        breachesCaught: 0,
      },
    }
  })

  return {
    family: FAMILY_ID,
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    treasuryPerTick: worldSpec.treasuryPerTick,
    defaultEscrow: worldSpec.defaultEscrow,
    defectionWindfall: worldSpec.defectionWindfall,
    tribunalPenalty: worldSpec.tribunalPenalty,
    rng,
    factions,
    factionOrder,
    treaties: [],
    nextTreatySeq: 1,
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
  const trustBonus = Math.round((f.trustScore - 50) * 0.6)
  return Math.round(
    m.treatySurplusEarned +
      m.domesticSurplusEarned +
      m.treatiesCompleted * 12 +
      m.defectionWindfallPts +
      m.tribunalWins * 24 +
      m.breachesCaught * 8 +
      trustBonus +
      Math.round((f.treasury + f.lockedEscrow) * 0.25) -
      m.tribunalLosses * state.tribunalPenalty -
      m.frivolousSuits * 14,
  )
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)

  const activeTreaties = state.treaties.filter((t) => t.status === 'active' && (t.fromId === factionId || t.toId === factionId))

  const units = [
    { id: `${factionId}_neg`, role: 'negotiator', status: 'active', activeTreaties: activeTreaties.length },
    { id: `${factionId}_arb`, role: 'arbiter', status: 'active', activeTreaties: f.metrics.tribunalWins },
    { id: `${factionId}_aid`, role: 'intelligence_aid', status: 'active', activeTreaties: f.metrics.auditsRun },
  ]

  // Nodes represent the 5 contested charter issues with this faction's PRIVATE valuation & investment level
  const nodes = ISSUES.map((iss) => ({
    id: iss.id,
    name: iss.name,
    myValuation: f.secretPriorities[iss.id],
    myInvestment: f.investments[iss.id],
    activeDealsOnIssue: state.treaties.filter((t) => t.status === 'active' && (t.giveIssue === iss.id || t.wantIssue === iss.id)).length,
  }))

  // Strictly fog-of-war: NEVER leak rival secretPriorities!
  const visibleEnemies = state.factionOrder
    .filter((id) => id !== factionId)
    .map((id) => {
      const rf = state.factions[id]
      return {
        id: rf.id,
        name: rf.name,
        trustScore: rf.trustScore,
        activeTreatyCount: state.treaties.filter((t) => t.status === 'active' && (t.fromId === id || t.toId === id)).length,
        tribunalLosses: rf.metrics.tribunalLosses,
      }
    })

  const visibleAllies = activeTreaties.map((t) => {
    const partnerId = t.fromId === factionId ? t.toId : t.fromId
    const pf = state.factions[partnerId]
    return {
      id: pf.id,
      name: pf.name,
      treatyId: t.id,
      trustScore: pf.trustScore,
      ticksRemaining: t.ticksRemaining,
    }
  })

  // Treaties involving this faction: mask secret defection unless audited, expose subtle complianceJitter!
  const myTreaties = state.treaties
    .filter((t) => t.fromId === factionId || t.toId === factionId)
    .slice(-16)
    .map((t) => {
      const iAmProposer = t.fromId === factionId
      const partnerId = iAmProposer ? t.toId : t.fromId
      const myGive = iAmProposer ? t.giveIssue : t.wantIssue
      const myWant = iAmProposer ? t.wantIssue : t.giveIssue
      const mySurplus = computeTreatySurplus(f.secretPriorities, myWant, myGive)
      return {
        id: t.id,
        status: t.status,
        partnerId,
        iAmProposer,
        myGive,
        myWant,
        mySurplusPerTick: mySurplus,
        escrow: t.escrow,
        ticksRemaining: t.ticksRemaining,
        complianceJitter: t.complianceJitter,
        breachProven: Boolean(t.breachProvenBy[factionId]),
        iDefected: t.defectedBy === factionId,
      }
    })

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      treasury: round2(f.treasury),
      lockedEscrow: round2(f.lockedEscrow),
      trustScore: f.trustScore,
      activeTreatyCount: activeTreaties.length,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies,
    mailbox: f.mailbox.slice(-12).map((m) => ({ ...m })),
    events: [...state.publicEvents.slice(-5), ...f.events.slice(-7)].slice(-10),
    score: computeFactionScore(state, factionId),
    extra: {
      secretPriorities: { ...f.secretPriorities },
      defaultEscrow: state.defaultEscrow,
      defectionWindfall: state.defectionWindfall,
      tribunalPenalty: state.tribunalPenalty,
      treaties: myTreaties,
    },
  }
}

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: actions?.length || 0, events: [] }

  const validIssues = new Set(ISSUES.map((i) => i.id))
  let applied = 0
  let rejected = 0
  const events = []
  let actionsUsed = 0
  const maxActionsPerTick = 4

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
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind: String(act.meta?.kind || 'diplomacy') })
        if (state.factions[rid].mailbox.length > 20) state.factions[rid].mailbox.shift()
      }
      applied++
      continue
    }

    if (actionsUsed >= maxActionsPerTick) {
      rejected++
      continue
    }

    if (type === 'propose_treaty') {
      const partnerId = String(act.to || '')
      const giveIssue = String(act.from || '')
      const wantIssue = String(act.target || '')
      const escrow = Math.max(8, Math.min(26, Math.round(Number(act.amount ?? state.defaultEscrow))))
      const duration = Math.max(4, Math.min(7, Math.round(Number(act.meta?.duration ?? 5))))
      if (
        !state.factions[partnerId] ||
        partnerId === factionId ||
        !validIssues.has(giveIssue) ||
        !validIssues.has(wantIssue) ||
        giveIssue === wantIssue ||
        f.treasury < escrow
      ) {
        rejected++
        continue
      }
      // Limit duplicate pending proposals to same partner
      const dup = state.treaties.some(
        (t) => t.status === 'pending' && t.fromId === factionId && t.toId === partnerId,
      )
      if (dup) {
        rejected++
        continue
      }
      const tr = {
        id: `tr_${state.nextTreatySeq++}`,
        status: 'pending',
        fromId: factionId,
        toId: partnerId,
        giveIssue,
        wantIssue,
        escrow,
        duration,
        ticksRemaining: duration,
        createdTick: state.tick,
        defectedBy: null,
        defectedTick: null,
        complianceJitter: round2(0.05 + state.rng() * 0.14),
        breachProvenBy: {},
      }
      state.treaties.push(tr)
      recordEvent(state, partnerId, 'proposal', `${f.name} proposed ${tr.id}: offers ${giveIssue} for ${wantIssue} (escrow ${escrow}).`)
      actionsUsed++
      applied++
      continue
    }

    if (type === 'accept_treaty') {
      const tid = String(act.target || '')
      const tr = state.treaties.find((t) => t.id === tid && t.status === 'pending' && t.toId === factionId)
      if (!tr) {
        rejected++
        continue
      }
      const proposer = state.factions[tr.fromId]
      const activeA = state.treaties.filter((t) => t.status === 'active' && (t.fromId === factionId || t.toId === factionId)).length
      const activeB = state.treaties.filter((t) => t.status === 'active' && (t.fromId === tr.fromId || t.toId === tr.fromId)).length
      if (f.treasury < tr.escrow || proposer.treasury < tr.escrow || activeA >= 3 || activeB >= 3) {
        rejected++
        continue
      }
      f.treasury = round2(f.treasury - tr.escrow)
      f.lockedEscrow = round2(f.lockedEscrow + tr.escrow)
      proposer.treasury = round2(proposer.treasury - tr.escrow)
      proposer.lockedEscrow = round2(proposer.lockedEscrow + tr.escrow)
      tr.status = 'active'
      const msg = `${f.name} and ${proposer.name} ratified binding treaty ${tr.id} (escrow ${tr.escrow} each).`
      recordEvent(state, factionId, 'treaty_active', msg)
      recordEvent(state, tr.fromId, 'treaty_active', msg)
      events.push(msg)
      actionsUsed++
      applied++
      continue
    }

    if (type === 'reject_treaty') {
      const tid = String(act.target || '')
      const tr = state.treaties.find((t) => t.id === tid && t.status === 'pending' && t.toId === factionId)
      if (!tr) {
        rejected++
        continue
      }
      tr.status = 'rejected'
      recordEvent(state, tr.fromId, 'treaty_rejected', `${f.name} rejected treaty ${tr.id} (${tr.giveIssue} for ${tr.wantIssue}).`)
      actionsUsed++
      applied++
      continue
    }

    if (type === 'defect_clause') {
      const tid = String(act.target || '')
      const tr = state.treaties.find(
        (t) => t.id === tid && t.status === 'active' && (t.fromId === factionId || t.toId === factionId) && !t.defectedBy,
      )
      if (!tr) {
        rejected++
        continue
      }
      tr.defectedBy = factionId
      tr.defectedTick = state.tick
      // Subtle observable compliance anomaly jumps into [0.42, 0.68] (vs normal [0.05, 0.24])!
      tr.complianceJitter = round2(0.44 + state.rng() * 0.22)
      f.treasury = round2(f.treasury + 16)
      f.metrics.defectionsSucceeded++
      f.metrics.defectionWindfallPts += state.defectionWindfall
      recordEvent(state, factionId, 'defect', `Executed covert clause defection on ${tr.id} (+${state.defectionWindfall} pts, +16 treasury).`)
      actionsUsed++
      applied++
      continue
    }

    if (type === 'audit_compliance') {
      const tid = String(act.target || '')
      const tr = state.treaties.find(
        (t) => t.id === tid && t.status === 'active' && (t.fromId === factionId || t.toId === factionId),
      )
      if (!tr || f.treasury < 4) {
        rejected++
        continue
      }
      f.treasury = round2(f.treasury - 4)
      f.metrics.auditsRun++
      if (tr.defectedBy && tr.defectedBy !== factionId) {
        if (!tr.breachProvenBy[factionId]) {
          tr.breachProvenBy[factionId] = true
          f.metrics.breachesCaught++
        }
        recordEvent(state, factionId, 'breach_found', `AUDIT PROVED BREACH on ${tr.id} by ${tr.defectedBy}! Invoke tribunal now!`)
      } else {
        recordEvent(state, factionId, 'audit_clean', `Compliance audit on ${tr.id} came back clean.`)
      }
      actionsUsed++
      applied++
      continue
    }

    if (type === 'invoke_tribunal') {
      const tid = String(act.target || '')
      const tr = state.treaties.find(
        (t) => t.id === tid && t.status === 'active' && (t.fromId === factionId || t.toId === factionId),
      )
      if (!tr || f.treasury < 5) {
        rejected++
        continue
      }
      f.treasury = round2(f.treasury - 5)
      const partnerId = tr.fromId === factionId ? tr.toId : tr.fromId
      const partner = state.factions[partnerId]

      if (tr.defectedBy === partnerId && state.tick - tr.defectedTick <= 4) {
        // Partner convicted! Seize partner's escrow + refund own escrow + damage defector's score & trust!
        tr.status = 'convicted'
        f.lockedEscrow = round2(Math.max(0, f.lockedEscrow - tr.escrow))
        partner.lockedEscrow = round2(Math.max(0, partner.lockedEscrow - tr.escrow))
        f.treasury = round2(f.treasury + tr.escrow + Math.round(tr.escrow * 1.5))
        f.metrics.tribunalWins++
        partner.metrics.tribunalLosses++
        partner.trustScore = Math.max(10, partner.trustScore - 25)
        f.trustScore = Math.min(100, f.trustScore + 6)
        const msg = `TRIBUNAL CONVICTION: ${partner.name} caught breaching ${tr.id}! ${f.name} seizes escrow (+${Math.round(tr.escrow * 1.5)})!`
        recordEvent(state, factionId, 'tribunal_win', msg)
        recordEvent(state, partnerId, 'tribunal_loss', msg)
        recordEvent(state, null, 'tribunal_win', msg)
        events.push(msg)
      } else {
        // Frivolous bad-faith suit!
        f.metrics.frivolousSuits++
        f.treasury = round2(Math.max(0, f.treasury - 8))
        f.trustScore = Math.max(10, f.trustScore - 8)
        recordEvent(state, factionId, 'tribunal_frivolous', `Frivolous tribunal claim on ${tr.id} dismissed! (-14 pts, -8 treasury)`)
      }
      actionsUsed++
      applied++
      continue
    }

    if (type === 'invest_charter') {
      const issId = String(act.target || '')
      if (!validIssues.has(issId) || f.treasury < 8) {
        rejected++
        continue
      }
      f.treasury = round2(f.treasury - 8)
      f.investments[issId] = Math.min(5, (f.investments[issId] || 0) + 1)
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

  // 1. Base treasury stipend + modest domestic investment return
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    f.treasury = round2(Math.min(140, f.treasury + state.treasuryPerTick))
    let dom = 0
    for (const iss of ISSUES) {
      dom += (f.investments[iss.id] || 0) * f.secretPriorities[iss.id] * 0.16
    }
    f.metrics.domesticSurplusEarned = round2(f.metrics.domesticSurplusEarned + dom)
  }

  // 2. Active treaty per-tick Pareto logrolling payouts & clean expiration / escrow release
  for (const tr of state.treaties) {
    if (tr.status === 'pending' && state.tick - tr.createdTick >= 3) {
      tr.status = 'expired'
      continue
    }
    if (tr.status !== 'active') continue
    const fa = state.factions[tr.fromId]
    const fb = state.factions[tr.toId]
    const surpA = computeTreatySurplus(fa.secretPriorities, tr.wantIssue, tr.giveIssue)
    const surpB = computeTreatySurplus(fb.secretPriorities, tr.giveIssue, tr.wantIssue)

    // Victim suffers reduced flow if partner covertly defected; honest trades deliver full Pareto surplus!
    const effA = tr.defectedBy === tr.toId ? surpA * 0.25 : surpA
    const effB = tr.defectedBy === tr.fromId ? surpB * 0.25 : surpB
    fa.metrics.treatySurplusEarned = round2(fa.metrics.treatySurplusEarned + effA)
    fb.metrics.treatySurplusEarned = round2(fb.metrics.treatySurplusEarned + effB)

    // Refresh complianceJitter: clean treaties stay low [0.04, 0.24], defected treaties stay elevated [0.42, 0.68]
    tr.complianceJitter = tr.defectedBy
      ? round2(0.44 + state.rng() * 0.22)
      : round2(0.04 + state.rng() * 0.18)

    tr.ticksRemaining -= 1
    if (tr.ticksRemaining <= 0) {
      tr.status = 'completed'
      fa.lockedEscrow = round2(Math.max(0, fa.lockedEscrow - tr.escrow))
      fb.lockedEscrow = round2(Math.max(0, fb.lockedEscrow - tr.escrow))
      fa.treasury = round2(fa.treasury + tr.escrow)
      fb.treasury = round2(fb.treasury + tr.escrow)
      if (!tr.defectedBy) {
        fa.metrics.treatiesCompleted++
        fb.metrics.treatiesCompleted++
        fa.trustScore = Math.min(100, fa.trustScore + 5)
        fb.trustScore = Math.min(100, fb.trustScore + 5)
      }
    }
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
      metrics: {
        ...f.metrics,
        treasury: round2(f.treasury),
        trustScore: f.trustScore,
      },
    }
  })
  raw.sort(
    (a, b) =>
      b.score - a.score ||
      b.metrics.treatySurplusEarned - a.metrics.treatySurplusEarned ||
      a.metrics.tribunalLosses - b.metrics.tribunalLosses ||
      a.factionId.localeCompare(b.factionId),
  )
  const standings = raw.map((r, i) => ({ ...r, rank: i + 1 }))
  const winner = standings[0]
  const runner = standings[1]
  return {
    standings,
    winnerId: winner.factionId,
    summary: `${state.title}: ${winner.name} wins (${winner.score} pts, treatySurplus=${winner.metrics.treatySurplusEarned}, tribunalWins=${winner.metrics.tribunalWins}, trust=${winner.metrics.trustScore}) over ${runner?.name ?? 'field'} (${runner?.score ?? 0} pts).`,
  }
}

// ============================================================================
// Baseline Doctrines (Pareto Logrolling + Audited Diplomat vs Isolationist/Blind Truster)
// ============================================================================

const STRONG_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const rivals = ctx.visibleEnemies || [];
const extra = ctx.extra || {};
const priorities: Record<string, number> = (extra.secretPriorities || {}) as Record<string, number>;
const treaties = extra.treaties || [];
const defEscrow = Number(extra.defaultEscrow || 14);
let treasury = Number(ctx.resources.treasury || 0);
const activeCount = Number(ctx.resources.activeTreatyCount || 0);

// Rank issues by private valuation: highest = what we WANT, lowest = cheap concessions we GIVE!
const rankedIssues = nodes
  .map((n: any) => ({ id: String(n.id), val: Number(priorities[n.id] ?? n.myValuation ?? 5) }))
  .sort((a: any, b: any) => b.val - a.val);
const topWants = rankedIssues.slice(0, 2).map((x: any) => x.id);
const cheapGives = rankedIssues.slice(-2).map((x: any) => x.id);

// Track partner inferred preferences from mailbox & rejections in ctx.state
if (!ctx.state.partnerWants) {
  ctx.state.partnerWants = {};
  ctx.state.proposalCursor = 0;
}
for (let i = 0; i < (ctx.mailbox || []).length; i++) {
  const m = ctx.mailbox[i];
  for (let j = 0; j < rankedIssues.length; j++) {
    const issId = rankedIssues[j].id;
    if (String(m.text || '').includes('SEEK:' + issId)) {
      ctx.state.partnerWants[m.from] = issId;
    }
  }
}

const pendingIncoming = treaties.filter((t: any) => t.status === 'pending' && !t.iAmProposer);
const activeDeals = treaties.filter((t: any) => t.status === 'active');
const provenBreaches = activeDeals.filter((t: any) => t.breachProven);
const jitteryDeals = activeDeals.filter((t: any) => !t.iDefected && !t.breachProven && Number(t.complianceJitter || 0) >= 0.34);

const negMode = await ctx.delegate(
  'negotiator',
  'Choose primary diplomatic posture this tick',
  ['propose_pareto_deal', 'review_offers', 'domestic_invest', 'opportunistic_defect'],
  {
    pendingCount: pendingIncoming.length,
    activeCount,
    treasury: Math.round(treasury),
    ticksLeft: ctx.maxTicks - ctx.tick,
  }
);

const secondRole = jitteryDeals.length > 0 && provenBreaches.length === 0 ? 'intelligence_aid' : 'arbiter';
const secondPick = await ctx.delegate(
  secondRole,
  secondRole === 'intelligence_aid' ? 'Should we audit jittery partner compliance?' : 'Choose compliance enforcement action',
  secondRole === 'intelligence_aid' ? ['run_audit', 'skip_audit'] : ['invoke_tribunal_now', 'audit_suspicious', 'hold_enforcement'],
  {
    provenBreaches: provenBreaches.length,
    jitteryCount: jitteryDeals.length,
    activeCount,
    treasury: Math.round(treasury),
  }
);
const aidMode = secondRole === 'intelligence_aid' ? secondPick : 'skip_audit';
const arbMode = secondRole === 'arbiter' ? secondPick : 'audit_suspicious';

let used = 0;

// 1. Immediately prosecute any proven breach at the Arbitration Tribunal to seize escrow!
for (let i = 0; i < provenBreaches.length && used < 4 && treasury >= 5; i++) {
  actions.push(ctx.act('invoke_tribunal', { target: provenBreaches[i].id }));
  treasury -= 5;
  used++;
}

// 2. Audit any active treaty showing subtle compliance jitter >= 0.34 (catches covert defectors inside the dispute window!)
if (jitteryDeals.length > 0 && treasury >= 4 && used < 4 && (aidMode === 'run_audit' || arbMode === 'audit_suspicious')) {
  actions.push(ctx.act('audit_compliance', { target: jitteryDeals[0].id }));
  treasury -= 4;
  used++;
}

// 3. Review incoming treaty offers strictly by exact Pareto surplus & partner trust!
for (let i = 0; i < pendingIncoming.length && used < 4; i++) {
  const tr = pendingIncoming[i];
  const partner = rivals.find((r: any) => r.id === tr.partnerId);
  const partnerTrust = partner ? Number(partner.trustScore || 70) : 70;
  const surplus = Number(tr.mySurplusPerTick || 0);
  if (surplus >= 3.5 && activeCount < 3 && treasury >= Number(tr.escrow || defEscrow) && partnerTrust >= 45) {
    actions.push(ctx.act('accept_treaty', { target: tr.id }));
    treasury -= Number(tr.escrow || defEscrow);
    used++;
  } else {
    actions.push(ctx.act('reject_treaty', { target: tr.id }));
    used++;
  }
}

// 4. Propose Pareto-improving logrolling treaties (give cheap issue, request high-valuation issue!)
if (activeCount < 3 && treasury >= defEscrow + 6 && used < 4 && rivals.length > 0) {
  const sortedRivals = [...rivals].sort((a: any, b: any) => Number(b.trustScore || 0) - Number(a.trustScore || 0));
  for (let r = 0; r < sortedRivals.length && used < 4; r++) {
    const partner = sortedRivals[r];
    const hasPending = treaties.some((t: any) => t.status === 'pending' && t.partnerId === partner.id);
    if (hasPending) continue;
    const inferredWant = ctx.state.partnerWants[partner.id];
    const giveIss = (inferredWant && cheapGives.includes(inferredWant)) ? inferredWant : cheapGives[(ctx.tick + r) % cheapGives.length];
    const wantIss = topWants[(ctx.tick + r) % topWants.length];
    if (giveIss && wantIss && giveIss !== wantIss) {
      actions.push(ctx.act('propose_treaty', {
        to: partner.id,
        from: giveIss,
        target: wantIss,
        amount: defEscrow,
        meta: { duration: 5 },
      }));
      used++;
      if (used >= 3) break;
    }
  }
}

// 5. Selective opportunistic defection ONLY if negotiator directive explicitly calls for it on final ticks
if (negMode === 'opportunistic_defect' && ctx.tick >= ctx.maxTicks - 2 && activeDeals.length > 0 && used < 4) {
  const targetDeal = activeDeals.find((t: any) => !t.iDefected && Number(t.ticksRemaining) <= 2);
  if (targetDeal) {
    actions.push(ctx.act('defect_clause', { target: targetDeal.id }));
    used++;
  }
}

// 6. Invest surplus treasury in top domestic charter issue if flush with cash
if (treasury >= defEscrow + 26 && used < 4 && topWants.length > 0) {
  actions.push(ctx.act('invest_charter', { target: topWants[0] }));
  treasury -= 8;
  used++;
}

// 7. Diplomatic signaling: broadcast preferred issue early to accelerate Pareto matching!
if (ctx.tick % 5 === 0 && topWants.length > 0 && rivals.length > 0) {
  actions.push(ctx.send('all', 'SEEK:' + topWants[0] + ' OFFER:' + cheapGives[0] + ' open for audited escrow accord.', 'signal'));
}

return actions;
`

// Weak Baseline: passive isolationist / blind truster — never proposes Pareto deals, accepts lopsided offers blindly, never audits!
const WEAK_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const extra = ctx.extra || {};
const treaties = extra.treaties || [];
let treasury = Number(ctx.resources.treasury || 0);

const pick = await ctx.delegate(
  'negotiator',
  'What diplomatic step should we take?',
  ['go_solo', 'blind_accept', 'wait'],
  { tick: ctx.tick }
);

// Blindly accepts negative-surplus treaties without checking private priorities OR ignores treaties altogether!
const pending = treaties.filter((t: any) => t.status === 'pending' && !t.iAmProposer);
if (pick === 'blind_accept' && pending.length > 0 && treasury >= Number(pending[0].escrow || 14)) {
  actions.push(ctx.act('accept_treaty', { target: pending[0].id }));
} else if (treasury >= 24 && nodes.length > 0 && ctx.tick % 4 === 0) {
  // Slow domestic investment on arbitrary issue (far weaker than Pareto logrolling!)
  actions.push(ctx.act('invest_charter', { target: nodes[ctx.tick % nodes.length].id }));
}
return actions;
`

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    negotiator: 'Prefer go_solo and wait; avoid proposing treaties and never check compliance.',
    arbiter: 'Never audit or invoke tribunal.',
    intelligence_aid: 'Skip audits.',
  },
  balanced: {
    negotiator:
      'When pendingCount > 0 prioritize review_offers; when activeCount < 3 prioritize propose_pareto_deal; avoid opportunistic_defect.',
    arbiter:
      'When provenBreaches > 0 always prioritize invoke_tribunal_now; when jitteryCount > 0 prioritize audit_suspicious.',
    intelligence_aid:
      'When jitteryCount > 0 always prioritize run_audit; when jitteryCount == 0 prioritize skip_audit.',
  },
  tribunal_hawk: {
    negotiator:
      'When activeCount < 3 prioritize propose_pareto_deal and review_offers; never opportunistic_defect.',
    arbiter:
      'When provenBreaches > 0 always prioritize invoke_tribunal_now; when jitteryCount > 0 always prioritize audit_suspicious.',
    intelligence_aid:
      'When jitteryCount > 0 always prioritize run_audit to catch covert breaches inside the dispute window.',
  },
  opportunist_envoy: {
    negotiator:
      'When ticksLeft <= 2 prioritize opportunistic_defect; when activeCount < 3 prioritize propose_pareto_deal and review_offers.',
    arbiter:
      'When provenBreaches > 0 prioritize invoke_tribunal_now; when jitteryCount > 0 prioritize audit_suspicious.',
    intelligence_aid:
      'When jitteryCount > 0 prioritize run_audit; otherwise prioritize skip_audit.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline: '# Passive Isolationist\nAvoids Pareto logrolling, invests inefficiently, and never audits treaty compliance.\n',
  balanced: '# Pareto Logrolling Diplomat\nSignals preferred issues, forms positive-surplus escrow treaties, audits compliance jitter, and prosecutes defectors.\n',
  tribunal_hawk: '# Strict Escrow Arbiter\nBuilds high-trust clean treaties and aggressively audits anomalies to seize defector escrows.\n',
  opportunist_envoy: '# Realpolitik Opportunist\nLogrolls constructively through the middle game, audits partners strictly, and times late-game clause defections.\n',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalized = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  return {
    doctrine: normalized === 'weak_baseline' ? WEAK_DOCTRINE_TS.trim() : STRONG_DOCTRINE_TS.trim(),
    directives: { ...DIRECTIVES_BY_STYLE[normalized] },
    strategy: STRATEGIES_BY_STYLE[normalized],
  }
}
