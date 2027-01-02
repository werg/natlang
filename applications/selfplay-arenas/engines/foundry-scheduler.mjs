// Capability Engine Family #2: Foundry Scheduler
// Competitive Multi-Agent DAG Job-Shop Scheduling, Resource-Constrained Bin-Packing & Congestion-Aware Routing.
// Inspired by compiler instruction scheduling & VLSI routing on shared heterogeneous machines.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'foundry-scheduler'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Foundry Scheduler',
  genre: 'DAG Job-Shop Scheduling, Bin-Packing & Congestion Routing',
  description:
    'Rival fab schedulers dispatch dependent task DAGs onto shared heterogeneous semiconductor/compute machines with distinct speeds, slot capacities, family changeover setup penalties, and live congestion spikes. Winning requires exact critical-path slack calculation, family batching to zero out setup penalties, congestion-aware routing, priority slot bidding, and profitable shared-contract selection.',
  mechanics: [
    'dag-precedence-scheduling',
    'critical-path-slack-optimization',
    'heterogeneous-machine-bin-packing',
    'family-changeover-setup-penalties',
    'multi-agent-congestion-spikes',
    'priority-slot-bidding',
    'competitive-sla-contracts',
  ],
  roles: ['dag_planner', 'bin_packer', 'congestion_router'],
  supportsGenericRegimes: false,
}

const FACTION_CATALOG = {
  silicon_forge: {
    id: 'silicon_forge',
    name: 'Silicon Forge',
    personality: 'Precision critical-path schedulers eliminating setup penalties and SLA deadline misses.',
  },
  litho_syndicate: {
    id: 'litho_syndicate',
    name: 'Litho Syndicate',
    personality: 'Aggressive slot bidders seizing priority lanes on fast machines during congestion waves.',
  },
  wafer_guild: {
    id: 'wafer_guild',
    name: 'Wafer Guild',
    personality: 'Throughput-maximizing bin packers racing to claim lucrative shared foundry contracts.',
  },
  clockwork_fab: {
    id: 'clockwork_fab',
    name: 'Clockwork Fab',
    personality: 'Adaptive congestion routers migrating bottleneck tasks dynamically off overloaded queues.',
  },
}

function makeFactions(specs) {
  return specs.map(([id, style]) => ({
    ...FACTION_CATALOG[id],
    style,
  }))
}

const JOB_FAMILIES = ['logic', 'memory', 'analog', 'photonic']

export const WORLDS = [
  {
    id: 'fnd-01-cleanroom-alpha',
    split: 'train',
    title: 'Cleanroom Alpha',
    story: 'Three fabs share four heterogeneous lithography and etch bays. Mixed job families trigger steep changeover penalties unless batched.',
    objective: 'Complete dependent DAG jobs ahead of SLA deadlines while minimizing changeover setup delays and congestion.',
    maxTicks: 24,
    machineCount: 4,
    dagJobs: 10,
    sharedContracts: 4,
    startingCredits: 40,
    creditsPerTick: 6,
    factions: makeFactions([
      ['silicon_forge', 'balanced'],
      ['litho_syndicate', 'critical_path_pro'],
      ['wafer_guild', 'balanced'],
    ]),
  },
  {
    id: 'fnd-02-congestion-storm',
    split: 'train',
    title: 'Congestion Storm',
    story: 'Four fabs cram deep 12-node DAGs into four tight-capacity bays. Naive scheduling triggers severe multi-agent queue stalls.',
    objective: 'Route around crowded machines, bid priority slots strategically, and deliver high-value SLA chains.',
    maxTicks: 26,
    machineCount: 4,
    dagJobs: 12,
    sharedContracts: 5,
    startingCredits: 44,
    creditsPerTick: 7,
    factions: makeFactions([
      ['silicon_forge', 'balanced'],
      ['litho_syndicate', 'critical_path_pro'],
      ['wafer_guild', 'balanced'],
      ['clockwork_fab', 'critical_path_pro'],
    ]),
  },
  {
    id: 'fnd-03-tight-deadlines',
    split: 'train',
    title: 'Tight-Deadline Tapeout',
    story: 'Razor-thin SLA margins leave zero room for wasted critical-path ticks. Expediting bottleneck roots separates profit from penalties.',
    objective: 'Prioritize zero-slack critical-path nodes and expedite root dependencies before downstream cascades miss SLA.',
    maxTicks: 24,
    machineCount: 4,
    dagJobs: 11,
    sharedContracts: 4,
    startingCredits: 48,
    creditsPerTick: 7,
    factions: makeFactions([
      ['wafer_guild', 'balanced'],
      ['silicon_forge', 'critical_path_pro'],
      ['clockwork_fab', 'balanced'],
    ]),
  },
  {
    id: 'fnd-04-photonic-retool',
    split: 'train',
    title: 'Photonic Retooling Bay',
    story: 'Heavy 2-tick family changeover penalties punish thrashing between logic, memory, analog, and photonic wafers.',
    objective: 'Batch matching job families onto pre-warmed bays and maximize clean throughput.',
    maxTicks: 26,
    machineCount: 4,
    dagJobs: 12,
    sharedContracts: 5,
    startingCredits: 42,
    creditsPerTick: 6,
    factions: makeFactions([
      ['clockwork_fab', 'balanced'],
      ['silicon_forge', 'critical_path_pro'],
      ['litho_syndicate', 'balanced'],
    ]),
  },
  {
    id: 'fnd-05-five-bay-megafab',
    split: 'train',
    title: 'Five-Bay Megafab',
    story: 'Five asymmetric machines with wildly varying speeds and capacities invite surgical bin-packing across 12-job dependency graphs.',
    objective: 'Match heavy jobs to fast high-capacity bays and harvest shared bonus contracts.',
    maxTicks: 28,
    machineCount: 5,
    dagJobs: 12,
    sharedContracts: 6,
    startingCredits: 46,
    creditsPerTick: 7,
    factions: makeFactions([
      ['silicon_forge', 'balanced'],
      ['litho_syndicate', 'critical_path_pro'],
      ['wafer_guild', 'balanced'],
      ['clockwork_fab', 'critical_path_pro'],
    ]),
  },
  {
    id: 'fnd-06-austerity-shift',
    split: 'train',
    title: 'Austerity Shift',
    story: 'Low operating credits restrict slot bids and expedites, putting pure DAG scheduling and family affinity front and center.',
    objective: 'Achieve top SLA delivery with surgical credit discipline.',
    maxTicks: 24,
    machineCount: 4,
    dagJobs: 10,
    sharedContracts: 4,
    startingCredits: 28,
    creditsPerTick: 4,
    factions: makeFactions([
      ['silicon_forge', 'balanced'],
      ['wafer_guild', 'critical_path_pro'],
      ['clockwork_fab', 'balanced'],
    ]),
  },
  {
    id: 'fnd-07-contract-rush',
    split: 'train',
    title: 'Contract Rush Floor',
    story: 'Six high-margin shared foundry contracts sit on the open board, but overcommitting clogs internal DAG deadlines.',
    objective: 'Select profitable contracts only when capacity headroom guarantees on-time delivery.',
    maxTicks: 26,
    machineCount: 5,
    dagJobs: 10,
    sharedContracts: 6,
    startingCredits: 44,
    creditsPerTick: 7,
    factions: makeFactions([
      ['wafer_guild', 'balanced'],
      ['litho_syndicate', 'critical_path_pro'],
      ['silicon_forge', 'balanced'],
    ]),
  },
  {
    id: 'fnd-08-deep-pipeline',
    split: 'train',
    title: 'Deep Compiler Pipeline',
    story: 'Long four-stage sequential chains require early launch of root tasks or leaf stages become mathematically unfinishable.',
    objective: 'Solve longest-remaining-path priorities accurately across a deep 4-layer DAG.',
    maxTicks: 28,
    machineCount: 4,
    dagJobs: 12,
    sharedContracts: 4,
    startingCredits: 46,
    creditsPerTick: 7,
    factions: makeFactions([
      ['clockwork_fab', 'balanced'],
      ['silicon_forge', 'critical_path_pro'],
      ['litho_syndicate', 'balanced'],
      ['wafer_guild', 'balanced'],
    ]),
  },
  {
    id: 'fnd-09-asymmetric-bays',
    split: 'train',
    title: 'Asymmetric Turbo Bays',
    story: 'One ultra-fast bay attracts every rival simultaneously, turning naive greedy assignment into a catastrophic congestion jam.',
    objective: 'Balance turbo-bay priority bids against clean secondary-bay routing.',
    maxTicks: 26,
    machineCount: 4,
    dagJobs: 11,
    sharedContracts: 5,
    startingCredits: 46,
    creditsPerTick: 7,
    factions: makeFactions([
      ['litho_syndicate', 'balanced'],
      ['clockwork_fab', 'critical_path_pro'],
      ['silicon_forge', 'balanced'],
    ]),
  },
  {
    id: 'fnd-10-midnight-wafer-run',
    split: 'train',
    title: 'Midnight Wafer Run',
    story: 'Four competing fabs race through a 12-job multi-family DAG and five bonus contracts in an intense full-scale foundry clash.',
    objective: 'Outperform all rivals on SLA completion, contract capture, and congestion efficiency.',
    maxTicks: 28,
    machineCount: 5,
    dagJobs: 12,
    sharedContracts: 5,
    startingCredits: 48,
    creditsPerTick: 7,
    factions: makeFactions([
      ['silicon_forge', 'balanced'],
      ['litho_syndicate', 'critical_path_pro'],
      ['wafer_guild', 'balanced'],
      ['clockwork_fab', 'critical_path_pro'],
    ]),
  },
  {
    id: 'fnd-11-canary-fab',
    split: 'sanity',
    title: 'Canary Fab Line',
    story: 'Compact 4-machine, 9-job DAG benchmark for fast verification of precedence, setup penalties, and congestion routing.',
    objective: 'Deliver every DAG task cleanly ahead of deadlines.',
    maxTicks: 22,
    machineCount: 4,
    dagJobs: 9,
    sharedContracts: 3,
    startingCredits: 40,
    creditsPerTick: 6,
    factions: makeFactions([
      ['silicon_forge', 'balanced'],
      ['litho_syndicate', 'critical_path_pro'],
      ['wafer_guild', 'balanced'],
    ]),
  },
  {
    id: 'fnd-12-sovereign-foundry',
    split: 'holdout',
    title: 'Sovereign Megafoundry',
    story: 'An unseen 5-bay megafoundry with 12-job deep DAGs, steep setup costs, and six contested high-value contracts.',
    objective: 'Generalize critical-path scheduling, family batching, and congestion control to an unseen foundry layout.',
    maxTicks: 28,
    machineCount: 5,
    dagJobs: 12,
    sharedContracts: 6,
    startingCredits: 46,
    creditsPerTick: 7,
    factions: makeFactions([
      ['silicon_forge', 'balanced'],
      ['litho_syndicate', 'critical_path_pro'],
      ['wafer_guild', 'balanced'],
      ['clockwork_fab', 'critical_path_pro'],
    ]),
  },
]

function buildMachines(worldSpec, rng) {
  const names = ['LITHO_A', 'ETCH_B', 'PACK_C', 'VERIFY_D', 'PHOTON_E']
  const machines = []
  for (let i = 0; i < worldSpec.machineCount; i++) {
    machines.push({
      id: `M${i}`,
      name: names[i] || `BAY_${i}`,
      speed: i === 0 ? 1.5 : i === 1 ? 1.25 : 1.0,
      capacity: i === 0 ? 3 : 4,
      setupPenalty: 1 + (i % 2),
      lastFamily: JOB_FAMILIES[i % JOB_FAMILIES.length],
      priorityOwner: null,
      priorityBids: {},
      runningJobs: [],
      congestionHits: 0,
    })
  }
  void rng
  return machines
}

function buildFactionDag(prefix, count, maxTicks, rng) {
  const jobs = []
  for (let i = 0; i < count; i++) {
    const layer = i < 3 ? 0 : i < 6 ? 1 : i < 9 ? 2 : 3
    const deps = []
    if (layer === 1) {
      deps.push(`${prefix}_J${i % 3}`)
    } else if (layer === 2) {
      deps.push(`${prefix}_J${3 + (i % 3)}`)
      if (i % 2 === 0) deps.push(`${prefix}_J${3 + ((i + 1) % 3)}`)
    } else if (layer === 3) {
      deps.push(`${prefix}_J${6 + (i % Math.min(3, count - 6))}`)
    }
    const duration = 2 + (Math.floor(rng() * 3) % 3) // 2..4
    const footprint = 1 + (i % 2) // 1..2
    const family = JOB_FAMILIES[Math.floor(rng() * JOB_FAMILIES.length)]
    const deadline = Math.min(maxTicks - 1, 5 + layer * 5 + Math.floor(rng() * 3))
    const slaValue = 28 + layer * 10 + Math.floor(rng() * 10)
    jobs.push({
      id: `${prefix}_J${i}`,
      family,
      duration,
      remaining: duration,
      footprint,
      deps,
      deadline,
      slaValue,
      latePenalty: 14,
      status: deps.length === 0 ? 'ready' : 'pending',
      machineId: null,
      expedited: false,
      completedTick: null,
    })
  }
  return jobs
}

export function createWorld(worldSpec, seed = 1) {
  const numericSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(numericSeed)
  const machines = buildMachines(worldSpec, rng)

  const sharedContracts = []
  for (let c = 0; c < worldSpec.sharedContracts; c++) {
    sharedContracts.push({
      id: `C${c}`,
      family: JOB_FAMILIES[(c + Math.floor(rng() * 4)) % JOB_FAMILIES.length],
      duration: 2 + (c % 2),
      footprint: 2,
      deadline: Math.min(worldSpec.maxTicks - 1, 10 + c * 3),
      slaValue: 42 + c * 6,
      claimedBy: null,
    })
  }

  const factions = {}
  const factionOrder = []
  worldSpec.factions.forEach((fSpec, idx) => {
    factionOrder.push(fSpec.id)
    // Give every faction an isomorphic DAG structure (same seed offset pattern) for fairness!
    const dagRng = makeRng(numericSeed + 911)
    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      style: fSpec.style || 'balanced',
      credits: worldSpec.startingCredits,
      jobs: buildFactionDag(`F${idx}`, worldSpec.dagJobs, worldSpec.maxTicks, dagRng),
      mailbox: [],
      events: [],
      metrics: {
        slaOnTime: 0,
        slaLate: 0,
        slaMissed: 0,
        slaValueEarned: 0,
        contractsCompleted: 0,
        setupPenaltiesPaid: 0,
        congestionDelays: 0,
        priorityWins: 0,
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
    creditsPerTick: worldSpec.creditsPerTick,
    rng,
    machines,
    sharedContracts,
    factions,
    factionOrder,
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
    m.slaValueEarned +
      m.slaOnTime * 10 +
      m.contractsCompleted * 18 -
      m.slaLate * 8 -
      m.slaMissed * 16 -
      m.setupPenaltiesPaid * 4 -
      m.congestionDelays * 3,
  )
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)

  const units = [
    { id: `${factionId}_dag`, role: 'dag_planner', status: 'active', done: f.metrics.slaOnTime },
    { id: `${factionId}_bin`, role: 'bin_packer', status: 'active', done: f.metrics.contractsCompleted },
    { id: `${factionId}_rte`, role: 'congestion_router', status: 'active', done: f.metrics.priorityWins },
  ]

  const nodes = state.machines.map((m) => {
    const usedSlots = m.runningJobs.reduce((acc, r) => acc + r.footprint, 0)
    return {
      id: m.id,
      name: m.name,
      speed: m.speed,
      capacity: m.capacity,
      usedSlots,
      freeSlots: Math.max(0, m.capacity - usedSlots),
      setupPenalty: m.setupPenalty,
      lastFamily: m.lastFamily,
      priorityOwner: m.priorityOwner || '',
      congested: usedSlots > m.capacity,
    }
  })

  const visibleEnemies = state.factionOrder
    .filter((id) => id !== factionId)
    .map((id) => {
      const rf = state.factions[id]
      const activeCount = rf.jobs.filter((j) => j.status === 'running').length
      return {
        id: rf.id,
        name: rf.name,
        slaOnTime: rf.metrics.slaOnTime,
        activeJobs: activeCount,
        contractsCompleted: rf.metrics.contractsCompleted,
      }
    })

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      credits: f.credits,
      slaOnTime: f.metrics.slaOnTime,
      readyJobs: f.jobs.filter((j) => j.status === 'ready').length,
      runningJobs: f.jobs.filter((j) => j.status === 'running').length,
      pendingJobs: f.jobs.filter((j) => j.status === 'pending').length,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: f.mailbox.slice(-10).map((m) => ({ ...m })),
    events: [...state.publicEvents.slice(-5), ...f.events.slice(-7)].slice(-10),
    score: computeFactionScore(state, factionId),
    extra: {
      jobs: f.jobs.map((j) => ({
        id: j.id,
        family: j.family,
        duration: j.duration,
        remaining: j.remaining,
        footprint: j.footprint,
        deps: [...j.deps],
        deadline: j.deadline,
        slaValue: j.slaValue,
        status: j.status,
        machineId: j.machineId || '',
        expedited: j.expedited,
      })),
      sharedContracts: state.sharedContracts.map((c) => ({
        id: c.id,
        family: c.family,
        duration: c.duration,
        footprint: c.footprint,
        deadline: c.deadline,
        slaValue: c.slaValue,
        claimedBy: c.claimedBy || '',
      })),
      families: [...JOB_FAMILIES],
    },
  }
}

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: actions?.length || 0, appliedIndices: [], rejections: [], events: [] }

  let applied = 0
  let rejected = 0
  const appliedIndices = []
  const rejections = []
  const events = []
  let actionsUsed = 0
  const maxActionsPerTick = 4

  const rejectAt = (idx, act, reason) => {
    rejected++
    rejections.push({ index: idx, type: String(act?.type || 'unknown'), reason })
  }

  for (let idx = 0; idx < actions.length; idx++) {
    const act = actions[idx]
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejectAt(idx, act, 'invalid_action_shape')
      continue
    }
    const type = act.type

    if (type === 'message') {
      const target = String(act.target || act.to || '')
      const text = String(act.message || '').trim().slice(0, 260)
      if (!text || (!state.factions[target] && target !== 'all') || target === factionId) {
        rejectAt(idx, act, 'invalid_message_target')
        continue
      }
      const recipients = target === 'all' ? state.factionOrder.filter((id) => id !== factionId) : [target]
      for (const rid of recipients) {
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind: String(act.meta?.kind || 'fab') })
        if (state.factions[rid].mailbox.length > 20) state.factions[rid].mailbox.shift()
      }
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (actionsUsed >= maxActionsPerTick) {
      rejectAt(idx, act, 'action_cap_exceeded')
      continue
    }

    if (type === 'schedule_job') {
      const jid = String(act.target || '')
      const mid = String(act.to || '')
      const job = f.jobs.find((j) => j.id === jid && j.status === 'ready')
      const mach = state.machines.find((m) => m.id === mid)
      if (!job || !mach) {
        rejectAt(idx, act, !job ? 'job_not_ready' : 'unknown_machine')
        continue
      }
      const setupAdd = mach.lastFamily !== job.family ? mach.setupPenalty : 0
      if (setupAdd > 0) f.metrics.setupPenaltiesPaid += setupAdd
      mach.lastFamily = job.family
      job.status = 'running'
      job.machineId = mach.id
      job.remaining = Math.max(1, Math.ceil(job.duration / mach.speed) + setupAdd)
      mach.runningJobs.push({ factionId, jobId: job.id, footprint: job.footprint })
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'bid_slot') {
      const mid = String(act.target || '')
      const amt = Math.floor(Number(act.amount ?? 4))
      const mach = state.machines.find((m) => m.id === mid)
      if (!mach || amt < 2 || amt > f.credits) {
        rejectAt(idx, act, !mach ? 'unknown_machine' : 'invalid_bid_amount')
        continue
      }
      f.credits -= amt
      mach.priorityBids[factionId] = (mach.priorityBids[factionId] || 0) + amt
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'rebatch_family') {
      const mid = String(act.target || '')
      const fam = String(act.item || '')
      const mach = state.machines.find((m) => m.id === mid)
      if (!mach || !JOB_FAMILIES.includes(fam) || f.credits < 3) {
        rejectAt(idx, act, 'invalid_rebatch_or_credits')
        continue
      }
      f.credits -= 3
      mach.lastFamily = fam
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'reroute_job') {
      const jid = String(act.target || '')
      const newMid = String(act.to || '')
      const job = f.jobs.find((j) => j.id === jid && j.status === 'running')
      const newMach = state.machines.find((m) => m.id === newMid)
      if (!job || !newMach || job.machineId === newMach.id || f.credits < 4) {
        rejectAt(idx, act, 'cannot_reroute_job')
        continue
      }
      const oldMach = state.machines.find((m) => m.id === job.machineId)
      if (oldMach) oldMach.runningJobs = oldMach.runningJobs.filter((r) => !(r.factionId === factionId && r.jobId === job.id))
      f.credits -= 4
      job.machineId = newMach.id
      newMach.runningJobs.push({ factionId, jobId: job.id, footprint: job.footprint })
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'claim_contract') {
      const cid = String(act.target || '')
      const con = state.sharedContracts.find((c) => c.id === cid && !c.claimedBy)
      if (!con || f.credits < 5 || state.tick >= con.deadline - 1) {
        rejectAt(idx, act, 'contract_unavailable')
        continue
      }
      f.credits -= 5
      con.claimedBy = factionId
      f.jobs.push({
        id: `CON_${con.id}`,
        family: con.family,
        duration: con.duration,
        remaining: con.duration,
        footprint: con.footprint,
        deps: [],
        deadline: con.deadline,
        slaValue: con.slaValue,
        latePenalty: 16,
        status: 'ready',
        machineId: null,
        expedited: false,
        isContract: true,
        completedTick: null,
      })
      const msg = `${f.name} claimed shared contract ${con.id} (${con.family}, SLA=${con.slaValue}, due t=${con.deadline}).`
      recordEvent(state, factionId, 'contract', msg)
      events.push(msg)
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'expedite_critical') {
      const jid = String(act.target || '')
      const job = f.jobs.find((j) => j.id === jid && j.status === 'running' && !j.expedited && j.remaining > 1)
      if (!job || f.credits < 6) {
        rejectAt(idx, act, 'cannot_expedite_job')
        continue
      }
      f.credits -= 6
      job.remaining = Math.max(1, job.remaining - 1)
      job.expedited = true
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    rejectAt(idx, act, 'unknown_action_type')
  }

  return { applied, rejected, appliedIndices, rejections, events }
}

export function stepWorld(state) {
  const tickEvents = []
  state.tick += 1

  // 1. Resolve priority slot auctions per machine
  for (const m of state.machines) {
    let bestF = null
    let bestBid = 0
    for (const [fid, amt] of Object.entries(m.priorityBids)) {
      if (amt > bestBid) {
        bestBid = amt
        bestF = fid
      }
    }
    m.priorityOwner = bestF
    if (bestF) state.factions[bestF].metrics.priorityWins++
    m.priorityBids = {}
  }

  // 2. Advance running jobs (checking congestion per machine!)
  for (const m of state.machines) {
    const totalFootprint = m.runningJobs.reduce((acc, r) => acc + r.footprint, 0)
    const congested = totalFootprint > m.capacity
    if (congested) m.congestionHits++

    const stillRunning = []
    for (const entry of m.runningJobs) {
      const f = state.factions[entry.factionId]
      const job = f.jobs.find((j) => j.id === entry.jobId)
      if (!job || job.status !== 'running') continue
      // Congestion stalls non-priority jobs every other tick!
      const stalled = congested && m.priorityOwner !== entry.factionId && (state.tick + entry.footprint) % 2 === 0
      if (stalled) {
        f.metrics.congestionDelays++
        stillRunning.push(entry)
        continue
      }
      job.remaining -= 1
      if (job.remaining <= 0) {
        job.status = 'done'
        job.completedTick = state.tick
        if (state.tick <= job.deadline) {
          f.metrics.slaOnTime++
          f.metrics.slaValueEarned += job.slaValue
          if (job.isContract) f.metrics.contractsCompleted++
        } else {
          f.metrics.slaLate++
          f.metrics.slaValueEarned += Math.round(job.slaValue * 0.45)
        }
      } else {
        stillRunning.push(entry)
      }
    }
    m.runningJobs = stillRunning
  }

  // 3. Unlock DAG successors whose dependencies are all 'done', and mark expired unstarted jobs
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    f.credits = Math.min(80, f.credits + state.creditsPerTick)
    const doneSet = new Set(f.jobs.filter((j) => j.status === 'done').map((j) => j.id))
    for (const j of f.jobs) {
      if (j.status === 'pending' && j.deps.every((d) => doneSet.has(d))) {
        j.status = 'ready'
      }
      if ((j.status === 'ready' || j.status === 'pending') && state.tick > j.deadline + 2) {
        j.status = 'missed'
        f.metrics.slaMissed++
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
      metrics: { ...f.metrics, credits: f.credits },
    }
  })
  raw.sort((a, b) => b.score - a.score || b.metrics.slaOnTime - a.metrics.slaOnTime || a.factionId.localeCompare(b.factionId))
  const standings = raw.map((r, i) => ({ ...r, rank: i + 1 }))
  const winner = standings[0]
  const runner = standings[1]
  return {
    standings,
    winnerId: winner.factionId,
    summary: `${state.title}: ${winner.name} wins (${winner.score} pts, onTime=${winner.metrics.slaOnTime}, setup=${winner.metrics.setupPenaltiesPaid}, congest=${winner.metrics.congestionDelays}) over ${runner?.name ?? 'field'} (${runner?.score ?? 0} pts).`,
  }
}

// ============================================================================
// Baseline Doctrines: Critical-Path + Batching Strong vs EDF Balanced vs FIFO Weak
// ============================================================================

const STRONG_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const machines = ctx.nodes || [];
const extra = ctx.extra || {};
const jobs = extra.jobs || [];
const contracts = extra.sharedContracts || [];
let credits = Number(ctx.resources.credits || 0);

// Compute exact DAG critical-path remaining work (longest path from each job to any leaf!)
const childrenOf: Record<string, string[]> = {};
const jobById: Record<string, any> = {};
for (let i = 0; i < jobs.length; i++) {
  const j = jobs[i];
  jobById[String(j.id)] = j;
  for (let d = 0; d < (j.deps || []).length; d++) {
    const dep = String(j.deps[d]);
    if (!childrenOf[dep]) childrenOf[dep] = [];
    childrenOf[dep].push(String(j.id));
  }
}
const cpCache: Record<string, number> = {};
function criticalPath(jid: string): number {
  if (cpCache[jid] !== undefined) return cpCache[jid];
  const j = jobById[jid];
  if (!j || j.status === 'done') return 0;
  const kids = childrenOf[jid] || [];
  let maxKid = 0;
  for (let i = 0; i < kids.length; i++) {
    const v = criticalPath(kids[i]);
    if (v > maxKid) maxKid = v;
  }
  cpCache[jid] = Number(j.remaining || j.duration || 2) + maxKid;
  return cpCache[jid];
}

const readyJobs = jobs.filter((j: any) => j.status === 'ready');
const runningJobs = jobs.filter((j: any) => j.status === 'running');
const openContracts = contracts.filter((c: any) => !c.claimedBy && Number(c.deadline) - ctx.tick >= Number(c.duration) + 2);
const congestedBays = machines.filter((m: any) => m.congested);

const planMode = await ctx.delegate(
  'dag_planner',
  'Choose scheduling priority for ready DAG tasks',
  ['critical_path_first', 'claim_high_contract', 'expedite_bottleneck'],
  { readyCount: readyJobs.length, openContracts: openContracts.length, credits, tick: ctx.tick }
);

const routeMode = await ctx.delegate(
  'congestion_router',
  'How should we handle bay congestion and family batching?',
  ['batch_low_congestion', 'bid_turbo_slot', 'reroute_jammed'],
  { congestedCount: congestedBays.length, credits, runningCount: runningJobs.length }
);

let used = 0;

// 1. Claim profitable shared contract when headroom is clean!
if (openContracts.length > 0 && credits >= 8 && used < 4 && (planMode === 'claim_high_contract' || readyJobs.length <= 2)) {
  const bestCon = [...openContracts].sort((a: any, b: any) => Number(b.slaValue) - Number(a.slaValue))[0];
  if (bestCon) {
    actions.push(ctx.act('claim_contract', { target: String(bestCon.id) }));
    credits -= 5;
    used++;
  }
}

// 2. Expedite any running job whose remaining time threatens its SLA deadline!
for (let i = 0; i < runningJobs.length && used < 4 && credits >= 6; i++) {
  const rj = runningJobs[i];
  const slack = Number(rj.deadline) - ctx.tick - Number(rj.remaining);
  if (!rj.expedited && Number(rj.remaining) > 1 && slack <= 1) {
    actions.push(ctx.act('expedite_critical', { target: String(rj.id) }));
    credits -= 6;
    used++;
  }
}

// 3. Sort ready jobs by minimum critical-path slack (most urgent critical-path bottlenecks first!)
const scoredReady = readyJobs.map((j: any) => {
  const cp = criticalPath(String(j.id));
  const slack = Number(j.deadline) - ctx.tick - cp;
  return { job: j, cp, slack };
}).sort((a: any, b: any) => a.slack - b.slack || b.cp - a.cp || Number(b.job.slaValue) - Number(a.job.slaValue));

// Track projected slot usage per bay for this tick's bin-packing
const projUsed: Record<string, number> = {};
const projFam: Record<string, string> = {};
for (let i = 0; i < machines.length; i++) {
  projUsed[String(machines[i].id)] = Number(machines[i].usedSlots || 0);
  projFam[String(machines[i].id)] = String(machines[i].lastFamily || '');
}

for (let i = 0; i < scoredReady.length && used < 4; i++) {
  const j = scoredReady[i].job;
  let bestMach: any = null;
  let bestCost = 1e9;
  for (let m = 0; m < machines.length; m++) {
    const mach = machines[m];
    const mid = String(mach.id);
    const setup = projFam[mid] === j.family ? 0 : Number(mach.setupPenalty || 1);
    const estTicks = Math.ceil(Number(j.duration) / Number(mach.speed || 1)) + setup;
    const afterLoad = projUsed[mid] + Number(j.footprint || 1);
    const overflow = Math.max(0, afterLoad - Number(mach.capacity || 3));
    const cost = estTicks * 3.5 + setup * 2.5 + overflow * 7.0 + projUsed[mid] * 0.8;
    if (cost < bestCost) {
      bestCost = cost;
      bestMach = mach;
    }
  }
  if (bestMach) {
    const mid = String(bestMach.id);
    projUsed[mid] += Number(j.footprint || 1);
    projFam[mid] = String(j.family);
    actions.push(ctx.act('schedule_job', { target: String(j.id), to: mid }));
    used++;
  }
}

// 4. Bid priority slot on the fastest bay if congested and we have running jobs there
if (used < 4 && credits >= 8 && (routeMode === 'bid_turbo_slot' || congestedBays.length > 0)) {
  const busyFast = machines.find((m: any) => Number(m.usedSlots || 0) >= Number(m.capacity || 3) - 1);
  if (busyFast) {
    actions.push(ctx.act('bid_slot', { target: String(busyFast.id), amount: 4 }));
    credits -= 4;
    used++;
  }
}

return actions;
`

// Balanced Baseline: EDF scheduling onto least-loaded bay, ignores critical-path DAG depth & family batching
const BALANCED_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const machines = ctx.nodes || [];
const extra = ctx.extra || {};
const jobs = extra.jobs || [];
const ready = jobs.filter((j: any) => j.status === 'ready').sort((a: any, b: any) => Number(a.deadline) - Number(b.deadline));

const pick = await ctx.delegate(
  'dag_planner',
  'Select scheduling rule',
  ['earliest_deadline', 'fastest_machine'],
  { readyCount: ready.length, tick: ctx.tick }
);

let used = 0;
for (let i = 0; i < ready.length && used < 3; i++) {
  const sortedBays = [...machines].sort((a: any, b: any) =>
    pick === 'fastest_machine'
      ? Number(b.speed) - Number(a.speed)
      : Number(a.usedSlots) - Number(b.usedSlots)
  );
  if (sortedBays[0]) {
    actions.push(ctx.act('schedule_job', { target: String(ready[i].id), to: String(sortedBays[0].id) }));
    used++;
  }
}
return actions;
`

// Weak Baseline: piles all ready jobs FIFO onto M0 regardless of congestion, setup thrashing, or deadlines
const WEAK_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const machines = ctx.nodes || [];
const extra = ctx.extra || {};
const jobs = extra.jobs || [];
const ready = jobs.filter((j: any) => j.status === 'ready');

const pick = await ctx.delegate(
  'dag_planner',
  'Where to queue jobs?',
  ['queue_bay_zero', 'wait_tick'],
  { tick: ctx.tick }
);

if (pick !== 'wait_tick' && ready.length > 0 && machines.length > 0) {
  actions.push(ctx.act('schedule_job', { target: String(ready[0].id), to: String(machines[0].id) }));
}
return actions;
`

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    dag_planner: 'Just queue_bay_zero one job at a time or wait_tick.',
    bin_packer: 'Ignore family batching.',
    congestion_router: 'Never check bay load.',
  },
  balanced: {
    dag_planner: 'Prioritize earliest_deadline over fastest_machine when queues grow.',
    bin_packer: 'Spread jobs across bays.',
    congestion_router: 'Pick least-loaded bays.',
  },
  critical_path_pro: {
    dag_planner:
      'When openContracts > 0 prioritize claim_high_contract; always prioritize critical_path_first and expedite_bottleneck.',
    bin_packer:
      'Always prioritize matching machine lastFamily to avoid changeover penalties while respecting capacity.',
    congestion_router:
      'When congestedCount > 0 prioritize bid_turbo_slot and batch_low_congestion; avoid piling onto overloaded bays.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline: '# Naive FIFO Queue\nDumps jobs sequentially onto bay M0, suffering heavy congestion and missed deadlines.\n',
  balanced: '# Earliest-Deadline Greedy\nSchedules by raw deadline onto least-loaded bays without DAG critical-path or setup-family batching.\n',
  critical_path_pro: '# Critical-Path & Family-Batching Optimizer\nComputes exact DAG critical-path slack, batches matching families to eliminate setup penalties, bids priority slots, and captures profitable shared contracts.\n',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalized = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  const doctrine =
    normalized === 'weak_baseline'
      ? WEAK_DOCTRINE_TS.trim()
      : normalized === 'critical_path_pro'
        ? STRONG_DOCTRINE_TS.trim()
        : BALANCED_DOCTRINE_TS.trim()
  return {
    doctrine,
    directives: { ...DIRECTIVES_BY_STYLE[normalized] },
    strategy: STRATEGIES_BY_STYLE[normalized],
  }
}
