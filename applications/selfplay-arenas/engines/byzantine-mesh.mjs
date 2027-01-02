// Cognitive Engine Family #4: Byzantine Mesh
// Distributed BFT Consensus, Cryptographic Equivocation Proofs, Network Partitions & Quorum Slashing.
// Implements the unified Competitive Multi-Agent Self-Play Arena Contract.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'byzantine-mesh'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Byzantine Mesh',
  genre: 'Byzantine Fault-Tolerant Consensus & Equivocation Detection',
  description:
    'Rival validator operators coordinate a 9–13 node distributed consensus cluster infiltrated by silent Byzantine traitors (n >= 3f + 1) under live network partitions. Traitors equivocate by signing conflicting digests to different peers or forging invalid parent hashes. Operators must probe attestations, cross-check peer views to mint cryptographic equivocation proofs, repair severed links, quarantine true traitors without false positives, and commit verified honest quorums without getting slashed.',
  mechanics: [
    'byzantine-fault-tolerant-quorum',
    'cryptographic-equivocation-proofs',
    'parent-hash-chain-validation',
    'dynamic-network-partitions',
    'false-positive-quarantine-penalty',
    'catastrophic-corrupted-commit-slashing',
    'multi-epoch-state-machine',
  ],
  roles: ['consensus_lead', 'anomaly_hunter', 'net_router'],
  supportsGenericRegimes: false,
}

const FACTION_CATALOG = {
  quorum_vanguard: {
    id: 'quorum_vanguard',
    name: 'Quorum Vanguard',
    personality: 'Formal BFT engineers demanding cryptographic equivocation proofs before quarantining or committing.',
  },
  byz_hunters: {
    id: 'byz_hunters',
    name: 'Equivocation Hunters',
    personality: 'Relentless anomaly hunters cross-checking peer digests to isolate traitors early.',
  },
  mesh_weavers: {
    id: 'mesh_weavers',
    name: 'Mesh Weavers',
    personality: 'Resilient network routers healing severed partitions to guarantee supermajority availability.',
  },
  sentinel_ring: {
    id: 'sentinel_ring',
    name: 'Sentinel Ring',
    personality: 'Conservative consensus monitors refusing to commit until parent hashes and quorums align.',
  },
}

function makeFactions(specs) {
  return specs.map(([id, style]) => ({
    ...FACTION_CATALOG[id],
    style,
  }))
}

export const WORLDS = [
  {
    id: 'byz-01-ring-quorum',
    split: 'train',
    title: 'Ring Quorum',
    story: 'A 10-node consensus ring hides 2 silent Byzantine traitors (n >= 3f+1). Equivocating signatures split naive voters unless cross-checked.',
    objective: 'Uncover cryptographic equivocation proofs, isolate traitors cleanly, and commit verified honest epochs.',
    maxTicks: 24,
    nodeCount: 10,
    traitorCount: 2,
    partitionRate: 0.25,
    startingOps: 28,
    opsPerTick: 10,
    factions: makeFactions([
      ['quorum_vanguard', 'balanced'],
      ['byz_hunters', 'anomaly_hunter_pro'],
      ['mesh_weavers', 'mesh_architect'],
    ]),
  },
  {
    id: 'byz-02-split-brain-rift',
    split: 'train',
    title: 'Split-Brain Rift',
    story: 'Frequent link failures split an 11-node cluster while 3 traitors forge competing epoch roots on either side of the rift.',
    objective: 'Heal severed partition bridges and commit honest quorums without falling for forged roots.',
    maxTicks: 26,
    nodeCount: 11,
    traitorCount: 3,
    partitionRate: 0.4,
    startingOps: 30,
    opsPerTick: 11,
    factions: makeFactions([
      ['mesh_weavers', 'mesh_architect'],
      ['quorum_vanguard', 'balanced'],
      ['byz_hunters', 'anomaly_hunter_pro'],
      ['sentinel_ring', 'balanced'],
    ]),
  },
  {
    id: 'byz-03-forged-parent-chain',
    split: 'train',
    title: 'Forged Parent Chain',
    story: 'A subtle 9-node cluster where 2 traitors emit plausible digests chained to stale parent hashes.',
    objective: 'Audit parent hashes strictly, quarantine bad-parent forgers, and advance epochs cleanly.',
    maxTicks: 24,
    nodeCount: 9,
    traitorCount: 2,
    partitionRate: 0.2,
    startingOps: 26,
    opsPerTick: 10,
    factions: makeFactions([
      ['byz_hunters', 'anomaly_hunter_pro'],
      ['quorum_vanguard', 'balanced'],
      ['mesh_weavers', 'mesh_architect'],
    ]),
  },
  {
    id: 'byz-04-twelve-node-lattice',
    split: 'train',
    title: 'Twelve-Node Lattice',
    story: 'Twelve validators span a dense cross-linked mesh concealing 3 coordinated traitors that equivocate selectively across peers.',
    objective: 'Run peer cross-checks across all 12 validators to prove and isolate all 3 traitors.',
    maxTicks: 28,
    nodeCount: 12,
    traitorCount: 3,
    partitionRate: 0.3,
    startingOps: 32,
    opsPerTick: 11,
    factions: makeFactions([
      ['quorum_vanguard', 'balanced'],
      ['byz_hunters', 'anomaly_hunter_pro'],
      ['mesh_weavers', 'mesh_architect'],
      ['sentinel_ring', 'balanced'],
    ]),
  },
  {
    id: 'byz-05-blackout-bridge',
    split: 'train',
    title: 'Blackout Bridge',
    story: 'Heavy storm partitions repeatedly knock out backbone bridges across 10 nodes, tempting impatient operators to commit undersized or poisoned quorums.',
    objective: 'Maintain >2/3 honest reachability under heavy link churn and avoid slashing.',
    maxTicks: 26,
    nodeCount: 10,
    traitorCount: 2,
    partitionRate: 0.5,
    startingOps: 30,
    opsPerTick: 11,
    factions: makeFactions([
      ['mesh_weavers', 'mesh_architect'],
      ['quorum_vanguard', 'balanced'],
      ['byz_hunters', 'anomaly_hunter_pro'],
    ]),
  },
  {
    id: 'byz-06-lean-ops-quorum',
    split: 'train',
    title: 'Lean Ops Quorum',
    story: 'Tight operational bandwidth limits probes and cross-checks per tick, demanding targeted anomaly hunting.',
    objective: 'Achieve verified commits and traitor isolation with minimal wasted operations.',
    maxTicks: 24,
    nodeCount: 10,
    traitorCount: 2,
    partitionRate: 0.25,
    startingOps: 22,
    opsPerTick: 8,
    factions: makeFactions([
      ['quorum_vanguard', 'balanced'],
      ['byz_hunters', 'anomaly_hunter_pro'],
      ['sentinel_ring', 'mesh_architect'],
    ]),
  },
  {
    id: 'byz-07-grand-constellation',
    split: 'train',
    title: 'Grand Constellation',
    story: 'Thirteen validators orbit a wide BFT mesh concealing 3 traitors (`13 >= 3*3 + 1`). Four operators compete to lead clean epochs.',
    objective: 'Scale equivocation detection and partition healing across 13 validators.',
    maxTicks: 30,
    nodeCount: 13,
    traitorCount: 3,
    partitionRate: 0.32,
    startingOps: 34,
    opsPerTick: 12,
    factions: makeFactions([
      ['quorum_vanguard', 'balanced'],
      ['byz_hunters', 'anomaly_hunter_pro'],
      ['mesh_weavers', 'mesh_architect'],
      ['sentinel_ring', 'balanced'],
    ]),
  },
  {
    id: 'byz-08-mirror-fork',
    split: 'train',
    title: 'Mirror Fork Crisis',
    story: 'Three equivocating nodes broadcast identical forged forks to different observers, creating a phantom majority if unverified.',
    objective: 'Cross-check peer witnesses to expose the phantom fork and commit the authentic honest digest.',
    maxTicks: 26,
    nodeCount: 11,
    traitorCount: 3,
    partitionRate: 0.28,
    startingOps: 30,
    opsPerTick: 11,
    factions: makeFactions([
      ['byz_hunters', 'anomaly_hunter_pro'],
      ['quorum_vanguard', 'balanced'],
      ['mesh_weavers', 'mesh_architect'],
    ]),
  },
  {
    id: 'byz-09-eclipse-gate',
    split: 'train',
    title: 'Eclipse Gate',
    story: 'Partitioned spokes threaten to eclipse honest validators behind traitor-heavy relays across a 12-node topology.',
    objective: 'Keep honest nodes connected via link healing while quarantining traitors with hard proofs.',
    maxTicks: 28,
    nodeCount: 12,
    traitorCount: 3,
    partitionRate: 0.42,
    startingOps: 32,
    opsPerTick: 12,
    factions: makeFactions([
      ['mesh_weavers', 'mesh_architect'],
      ['quorum_vanguard', 'balanced'],
      ['byz_hunters', 'anomaly_hunter_pro'],
      ['sentinel_ring', 'balanced'],
    ]),
  },
  {
    id: 'byz-10-midnight-finality',
    split: 'train',
    title: 'Midnight Finality',
    story: 'High-tempo consensus race across 10 validators with 2 adaptive traitors switching between equivocation and parent forgery every epoch.',
    objective: 'Re-verify attestations across epochs and dominate clean finality commitments.',
    maxTicks: 26,
    nodeCount: 10,
    traitorCount: 2,
    partitionRate: 0.3,
    startingOps: 28,
    opsPerTick: 11,
    factions: makeFactions([
      ['quorum_vanguard', 'balanced'],
      ['byz_hunters', 'anomaly_hunter_pro'],
      ['mesh_weavers', 'mesh_architect'],
      ['sentinel_ring', 'balanced'],
    ]),
  },
  {
    id: 'byz-11-canary-cluster',
    split: 'sanity',
    title: 'Canary Cluster',
    story: 'Clean 10-node, 2-traitor BFT cluster designed for deterministic verification of equivocation proofs and quorum slashing.',
    objective: 'Isolate both traitors with cryptographic proofs and commit clean epochs.',
    maxTicks: 22,
    nodeCount: 10,
    traitorCount: 2,
    partitionRate: 0.22,
    startingOps: 28,
    opsPerTick: 10,
    factions: makeFactions([
      ['quorum_vanguard', 'balanced'],
      ['byz_hunters', 'anomaly_hunter_pro'],
      ['mesh_weavers', 'mesh_architect'],
    ]),
  },
  {
    id: 'byz-12-obsidian-consensus',
    split: 'holdout',
    title: 'Obsidian Consensus',
    story: 'An unseen 13-node cluster with 3 coordinated Byzantine traitors and aggressive partition storms.',
    objective: 'Prove traitors cryptographically, maintain honest quorum connectivity, and lead clean epoch finality.',
    maxTicks: 28,
    nodeCount: 13,
    traitorCount: 3,
    partitionRate: 0.38,
    startingOps: 34,
    opsPerTick: 12,
    factions: makeFactions([
      ['quorum_vanguard', 'balanced'],
      ['byz_hunters', 'anomaly_hunter_pro'],
      ['mesh_weavers', 'mesh_architect'],
      ['sentinel_ring', 'balanced'],
    ]),
  },
]

function makeDigest(tag, seed, epoch) {
  const h = hashString(`${tag}:${seed}:${epoch}`)
  return `0x${h.toString(16).padStart(8, '0')}`
}

/** Compute nodes reachable from gateway N0 over currently healthy links. */
export function computeReachableNodes(nodes, links) {
  const adj = {}
  for (const n of nodes) adj[n.id] = []
  for (const l of links) {
    if (!l.healthy) continue
    adj[l.from].push(l.to)
    adj[l.to].push(l.from)
  }
  const visited = new Set(['N0'])
  const q = ['N0']
  while (q.length) {
    const cur = q.shift()
    for (const nxt of adj[cur] || []) {
      if (!visited.has(nxt)) {
        visited.add(nxt)
        q.push(nxt)
      }
    }
  }
  return visited
}

function generateCluster(worldSpec, rng, numericSeed) {
  const n = worldSpec.nodeCount
  // Ensure strict BFT assumption n >= 3f + 1
  const fCount = Math.min(worldSpec.traitorCount, Math.floor((n - 1) / 3))
  const nodes = []
  for (let i = 0; i < n; i++) {
    nodes.push({
      id: `N${i}`,
      name: `Validator_${String(i).padStart(2, '0')}`,
      isByzantine: false,
      traitorMode: 'honest',
    })
  }
  // Pick fCount hidden Byzantine traitors (never gateway N0 so gateway stays honest)
  const candidates = nodes.slice(1).map((x) => x.id)
  const modes = ['equivocator', 'bad_parent', 'split_brain']
  for (let k = 0; k < fCount; k++) {
    const pickIdx = Math.floor(rng() * candidates.length)
    const pickedId = candidates.splice(pickIdx, 1)[0]
    const node = nodes.find((x) => x.id === pickedId)
    node.isByzantine = true
    node.traitorMode = modes[k % modes.length]
  }

  // Build ring + chord mesh links
  const links = []
  const linkSet = new Set()
  const addLink = (u, v) => {
    const key = u < v ? `${u}|${v}` : `${v}|${u}`
    if (u === v || linkSet.has(key)) return
    linkSet.add(key)
    links.push({ id: `L_${u}_${v}`, from: u, to: v, healthy: true })
  }
  for (let i = 0; i < n; i++) {
    addLink(`N${i}`, `N${(i + 1) % n}`)
    addLink(`N${i}`, `N${(i + 3) % n}`)
  }

  const epoch = 1
  const lastCommittedDigest = makeDigest('GENESIS', numericSeed, 0)
  const validDigest = makeDigest('VALID', numericSeed, epoch)
  const forgedDigestA = makeDigest('FORGE_A', numericSeed, epoch)
  const forgedDigestB = makeDigest('FORGE_B', numericSeed, epoch)

  return {
    nodes,
    links,
    traitorCount: fCount,
    quorumSize: Math.ceil((2 * n + 1) / 3),
    epoch,
    lastCommittedDigest,
    validDigest,
    forgedDigestA,
    forgedDigestB,
  }
}

function signedAttestationFor(state, node, viewTag) {
  const ep = state.cluster.epoch
  if (!node.isByzantine) {
    return {
      nodeId: node.id,
      epoch: ep,
      digest: state.cluster.validDigest,
      parentHash: state.cluster.lastCommittedDigest,
      signature: makeDigest(`SIG_${node.id}_${state.cluster.validDigest}`, state.seed, ep),
    }
  }
  // Byzantine traitor behavior: active equivocation or forged parentHash!
  if (node.traitorMode === 'bad_parent') {
    const badParent = makeDigest('STALE_PARENT', state.seed, ep)
    return {
      nodeId: node.id,
      epoch: ep,
      digest: state.cluster.forgedDigestA,
      parentHash: badParent,
      signature: makeDigest(`SIG_${node.id}_BADP`, state.seed, ep),
    }
  }
  // Equivocator / split_brain: signs different digest to peer cross-check vs direct probe!
  const useAlt = viewTag === 'peer'
  const digest = useAlt ? state.cluster.forgedDigestB : state.cluster.forgedDigestA
  return {
    nodeId: node.id,
    epoch: ep,
    digest,
    parentHash: state.cluster.lastCommittedDigest,
    signature: makeDigest(`SIG_${node.id}_${digest}`, state.seed, ep),
  }
}

export function createWorld(worldSpec, seed = 1) {
  const numericSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(numericSeed)
  const cluster = generateCluster(worldSpec, rng, numericSeed)

  const factions = {}
  const factionOrder = []
  for (const fSpec of worldSpec.factions) {
    factionOrder.push(fSpec.id)
    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      style: fSpec.style || 'balanced',
      opsBudget: worldSpec.startingOps,
      quarantined: {},
      committedEpochs: {},
      attestationLog: [],
      proofs: [],
      proofSet: {},
      mailbox: [],
      events: [],
      metrics: {
        cleanCommits: 0,
        corruptedCommits: 0,
        traitorsQuarantined: 0,
        proofBackedQuarantines: 0,
        falseQuarantines: 0,
        linksHealed: 0,
        equivocationProofsFound: 0,
        leaderBonuses: 0,
      },
    }
  }

  return {
    family: FAMILY_ID,
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    seed: numericSeed,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    opsPerTick: worldSpec.opsPerTick,
    partitionRate: worldSpec.partitionRate,
    rng,
    cluster,
    factions,
    factionOrder,
    epochCommittedBy: {},
    epochAdvancePending: false,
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
    m.cleanCommits * 42 +
      m.leaderBonuses * 10 +
      m.traitorsQuarantined * 28 +
      m.proofBackedQuarantines * 14 +
      m.equivocationProofsFound * 8 +
      m.linksHealed * 8 -
      m.falseQuarantines * 30 -
      m.corruptedCommits * 55,
  )
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)
  const cl = state.cluster
  const reachable = computeReachableNodes(cl.nodes, cl.links)

  const units = [
    { id: `${factionId}_lead`, role: 'consensus_lead', status: 'active', opsDone: f.metrics.cleanCommits },
    { id: `${factionId}_hunt`, role: 'anomaly_hunter', status: 'active', opsDone: f.metrics.equivocationProofsFound },
    { id: `${factionId}_rout`, role: 'net_router', status: 'active', opsDone: f.metrics.linksHealed },
  ]

  // Strictly fog-of-war: NEVER leak node.isByzantine, node.traitorMode, or cl.validDigest!
  const nodes = cl.nodes.map((n) => ({
    id: n.id,
    name: n.name,
    reachable: reachable.has(n.id),
    quarantinedByMe: Boolean(f.quarantined[n.id]),
    hasProofAgainst: Boolean(f.proofSet[n.id]),
  }))

  const visibleEnemies = state.factionOrder
    .filter((id) => id !== factionId)
    .map((id) => {
      const rf = state.factions[id]
      return {
        id: rf.id,
        name: rf.name,
        cleanCommits: rf.metrics.cleanCommits,
        corruptedCommits: rf.metrics.corruptedCommits,
        quarantinedCount: Object.keys(rf.quarantined).length,
      }
    })

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      opsBudget: f.opsBudget,
      epoch: cl.epoch,
      quorumSize: cl.quorumSize,
      reachableCount: reachable.size,
      proofsHeld: f.proofs.length,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: f.mailbox.slice(-12).map((m) => ({ ...m })),
    events: [...state.publicEvents.slice(-5), ...f.events.slice(-7)].slice(-10),
    score: computeFactionScore(state, factionId),
    extra: {
      epoch: cl.epoch,
      lastCommittedDigest: cl.lastCommittedDigest,
      quorumSize: cl.quorumSize,
      nodeCount: cl.nodes.length,
      links: cl.links.map((l) => ({ id: l.id, from: l.from, to: l.to, healthy: l.healthy })),
      attestationLog: f.attestationLog.slice(-28).map((a) => ({ ...a })),
      proofs: f.proofs.map((p) => ({ ...p })),
    },
  }
}

function recordProof(state, f, offenderId, epoch, digestA, digestB, proofType) {
  if (f.proofSet[offenderId]) return false
  f.proofSet[offenderId] = true
  f.proofs.push({ offenderId, epoch, digestA, digestB, proofType })
  f.metrics.equivocationProofsFound++
  recordEvent(state, f.id, 'proof', `CRYPTO PROOF (${proofType}) against ${offenderId} at epoch ${epoch}!`)
  return true
}

function advanceEpoch(state) {
  const cl = state.cluster
  cl.lastCommittedDigest = cl.validDigest
  cl.epoch += 1
  cl.validDigest = makeDigest('VALID', state.seed, cl.epoch)
  cl.forgedDigestA = makeDigest('FORGE_A', state.seed, cl.epoch)
  cl.forgedDigestB = makeDigest('FORGE_B', state.seed, cl.epoch)
}

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: actions?.length || 0, events: [] }

  const cl = state.cluster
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

  for (let actIdx = 0; actIdx < actions.length; actIdx++) {
    const act = actions[actIdx]
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejectAt(actIdx, act, 'invalid_action_shape')
      continue
    }
    const type = act.type

    if (type === 'message') {
      const target = String(act.target || act.to || '')
      const text = String(act.message || '').trim().slice(0, 260)
      if (!text || (!state.factions[target] && target !== 'all') || target === factionId) {
        rejectAt(actIdx, act, 'invalid_message_target')
        continue
      }
      const recipients = target === 'all' ? state.factionOrder.filter((id) => id !== factionId) : [target]
      for (const rid of recipients) {
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind: String(act.meta?.kind || 'bft') })
        if (state.factions[rid].mailbox.length > 20) state.factions[rid].mailbox.shift()
      }
      applied++
      appliedIndices.push(actIdx)
      continue
    }

    if (actionsUsed >= maxActionsPerTick) {
      rejectAt(actIdx, act, 'action_cap_exceeded')
      continue
    }

    const reachable = computeReachableNodes(cl.nodes, cl.links)

    if (type === 'probe_node') {
      const nid = String(act.target || '')
      const node = cl.nodes.find((n) => n.id === nid)
      if (!node || !reachable.has(nid) || f.opsBudget < 2) {
        rejectAt(actIdx, act, !node ? 'unknown_node' : !reachable.has(nid) ? 'node_unreachable' : 'insufficient_ops')
        continue
      }
      f.opsBudget -= 2
      const att = signedAttestationFor(state, node, 'direct')
      // Check against previous attestations from same node in same epoch
      const prev = f.attestationLog.find((a) => a.nodeId === nid && a.epoch === att.epoch && a.digest !== att.digest)
      if (prev) {
        recordProof(state, f, nid, att.epoch, prev.digest, att.digest, 'equivocation')
      }
      if (att.parentHash !== cl.lastCommittedDigest) {
        recordProof(state, f, nid, att.epoch, att.parentHash, cl.lastCommittedDigest, 'bad_parent')
      }
      f.attestationLog.push({ ...att, source: 'probe' })
      if (f.attestationLog.length > 64) f.attestationLog.shift()
      actionsUsed++
      applied++
      appliedIndices.push(actIdx)
      continue
    }

    if (type === 'cross_check') {
      const aId = String(act.from || '')
      const bId = String(act.to || act.target || '')
      const nodeA = cl.nodes.find((n) => n.id === aId)
      const nodeB = cl.nodes.find((n) => n.id === bId)
      if (!nodeA || !nodeB || aId === bId || !reachable.has(aId) || !reachable.has(bId) || f.opsBudget < 3) {
        rejectAt(actIdx, act, f.opsBudget < 3 ? 'insufficient_ops' : 'invalid_cross_check_pair')
        continue
      }
      f.opsBudget -= 3
      // Cross-check pulls peer-witnessed signed attestation of nodeB AND checks against direct view!
      const peerViewB = signedAttestationFor(state, nodeB, 'peer')
      const directViewB = signedAttestationFor(state, nodeB, 'direct')
      f.attestationLog.push({ ...peerViewB, source: 'cross_check' })
      // Also record nodeA's direct attestation for the epoch if not yet recorded
      if (!f.attestationLog.some((a) => a.nodeId === aId && a.epoch === cl.epoch)) {
        f.attestationLog.push({ ...signedAttestationFor(state, nodeA, 'direct'), source: 'cross_check' })
      }
      if (f.attestationLog.length > 64) f.attestationLog.splice(0, f.attestationLog.length - 64)

      if (peerViewB.parentHash !== cl.lastCommittedDigest) {
        recordProof(state, f, bId, peerViewB.epoch, peerViewB.parentHash, cl.lastCommittedDigest, 'bad_parent')
      } else if (peerViewB.digest !== directViewB.digest) {
        recordProof(state, f, bId, peerViewB.epoch, directViewB.digest, peerViewB.digest, 'equivocation')
      }
      // Also check nodeA if nodeA is a bad_parent or equivocator!
      const peerViewA = signedAttestationFor(state, nodeA, 'peer')
      const directViewA = signedAttestationFor(state, nodeA, 'direct')
      if (peerViewA.parentHash !== cl.lastCommittedDigest) {
        recordProof(state, f, aId, peerViewA.epoch, peerViewA.parentHash, cl.lastCommittedDigest, 'bad_parent')
      } else if (peerViewA.digest !== directViewA.digest) {
        recordProof(state, f, aId, peerViewA.epoch, directViewA.digest, peerViewA.digest, 'equivocation')
      }
      actionsUsed++
      applied++
      appliedIndices.push(actIdx)
      continue
    }

    if (type === 'quarantine_node') {
      const nid = String(act.target || '')
      const node = cl.nodes.find((n) => n.id === nid)
      if (!node || f.quarantined[nid] || f.opsBudget < 4) {
        rejectAt(actIdx, act, !node ? 'unknown_node' : f.quarantined[nid] ? 'already_quarantined' : 'insufficient_ops')
        continue
      }
      f.opsBudget -= 4
      f.quarantined[nid] = true
      if (node.isByzantine) {
        f.metrics.traitorsQuarantined++
        if (f.proofSet[nid]) f.metrics.proofBackedQuarantines++
        const msg = `${f.name} isolated true Byzantine traitor ${nid}${f.proofSet[nid] ? ' with cryptographic proof' : ''}!`
        recordEvent(state, factionId, 'quarantine_hit', msg)
        events.push(msg)
      } else {
        f.metrics.falseQuarantines++
        const msg = `${f.name} FALSE-QUARANTINED honest validator ${nid}! (-30 pts)`
        recordEvent(state, factionId, 'quarantine_miss', msg)
        events.push(msg)
      }
      actionsUsed++
      applied++
      appliedIndices.push(actIdx)
      continue
    }

    if (type === 'heal_link') {
      const aId = String(act.from || '')
      const bId = String(act.to || '')
      const link = cl.links.find(
        (l) => !l.healthy && ((l.from === aId && l.to === bId) || (l.from === bId && l.to === aId) || l.id === String(act.target || '')),
      )
      if (!link || f.opsBudget < 3) {
        rejectAt(actIdx, act, !link ? 'no_broken_link' : 'insufficient_ops')
        continue
      }
      const beforeSize = reachable.size
      f.opsBudget -= 3
      link.healthy = true
      const afterSize = computeReachableNodes(cl.nodes, cl.links).size
      if (afterSize > beforeSize) f.metrics.linksHealed++
      recordEvent(state, factionId, 'heal', `Repaired link ${link.from}<->${link.to} (reachable ${beforeSize}->${afterSize}).`)
      actionsUsed++
      applied++
      appliedIndices.push(actIdx)
      continue
    }

    if (type === 'propose_commit') {
      const proposedDigest = String(act.item || act.target || '')
      const ep = cl.epoch
      if (!proposedDigest || f.opsBudget < 5) {
        rejectAt(actIdx, act, !proposedDigest ? 'missing_digest' : 'insufficient_ops')
        continue
      }
      if (f.committedEpochs[ep]) {
        rejectAt(actIdx, act, 'epoch_already_committed')
        continue
      }
      // Must have reachable non-quarantined quorum >= quorumSize
      const activeReachable = cl.nodes.filter((n) => reachable.has(n.id) && !f.quarantined[n.id])
      if (activeReachable.length < cl.quorumSize) {
        rejectAt(actIdx, act, 'quorum_not_reachable')
        continue
      }
      f.opsBudget -= 5
      // Genuine BFT Quorum Certificate check: must have collected signed attestations for this digest & epoch!
      const attestedIds = new Set(
        f.attestationLog
          .filter(
            (a) =>
              a.epoch === ep &&
              a.digest === proposedDigest &&
              a.parentHash === cl.lastCommittedDigest &&
              reachable.has(a.nodeId) &&
              !f.quarantined[a.nodeId],
          )
          .map((a) => a.nodeId),
      )
      const minCertVotes = Math.max(3, Math.ceil(cl.quorumSize / 2))
      if (proposedDigest === cl.validDigest) {
        const honestVoters = activeReachable.filter((n) => !n.isByzantine).length
        const minHonest = cl.quorumSize - cl.traitorCount
        if (attestedIds.size < minCertVotes) {
          // Uncertified blind commit without a Quorum Certificate!
          f.metrics.corruptedCommits++
          const msg = `${f.name} REJECTED/SLASHED: attempted uncertified commit with only ${attestedIds.size}/${minCertVotes} signed attestations!`
          recordEvent(state, factionId, 'commit_uncertified', msg)
          events.push(msg)
        } else if (honestVoters >= minHonest) {
          f.committedEpochs[ep] = true
          f.metrics.cleanCommits++
          const isLeader = !state.epochCommittedBy[ep]
          if (isLeader) {
            state.epochCommittedBy[ep] = factionId
            f.metrics.leaderBonuses++
          }
          // Defer epoch advancement to stepWorld(state) so honest same-tick co-signers are credited fairly, not slashed!
          state.epochAdvancePending = true
          const msg = isLeader
            ? `${f.name} COMMITTED CLEAN EPOCH ${ep} (${proposedDigest}, QC=${attestedIds.size} signed votes)!`
            : `${f.name} CO-SIGNED CLEAN EPOCH ${ep} (${proposedDigest}, QC=${attestedIds.size} signed votes)!`
          recordEvent(state, factionId, 'commit_clean', msg)
          recordEvent(state, null, 'commit_clean', msg)
          events.push(msg)
        } else {
          rejectAt(actIdx, act, 'insufficient_honest_quorum')
          continue
        }
      } else {
        // CATASTROPHIC SLASHING for committing a traitor-forged digest!
        f.metrics.corruptedCommits++
        const msg = `${f.name} SLASHED! Committed traitor-forged digest ${proposedDigest} at epoch ${ep}! (-55 pts)`
        recordEvent(state, factionId, 'commit_slashed', msg)
        recordEvent(state, null, 'commit_slashed', msg)
        events.push(msg)
      }
      actionsUsed++
      applied++
      appliedIndices.push(actIdx)
      continue
    }

    rejectAt(actIdx, act, 'unknown_action_type')
  }

  return { applied, rejected, appliedIndices, rejections, events }
}

export function stepWorld(state) {
  const tickEvents = []
  if (state.epochAdvancePending) {
    const prevEpoch = state.cluster.epoch
    advanceEpoch(state)
    state.epochAdvancePending = false
    const msg = `Cluster finalized epoch ${prevEpoch} and transitioned to epoch ${state.cluster.epoch}.`
    tickEvents.push(msg)
    recordEvent(state, null, 'epoch_advance', msg)
  }
  state.tick += 1
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    f.opsBudget = Math.min(60, f.opsBudget + state.opsPerTick)
  }

  // Dynamic network partition storm: occasionally sever 1-2 healthy links
  if (state.tick % 4 === 0 && state.rng() < state.partitionRate + 0.35) {
    const healthyLinks = state.cluster.links.filter((l) => l.healthy)
    const severCount = Math.min(2, Math.max(0, healthyLinks.length - state.cluster.nodes.length))
    for (let k = 0; k < severCount; k++) {
      const idx = Math.floor(state.rng() * healthyLinks.length)
      const [broken] = healthyLinks.splice(idx, 1)
      if (broken) broken.healthy = false
    }
    if (severCount > 0) {
      const msg = `Network partition degraded ${severCount} cluster link(s) at tick ${state.tick}.`
      tickEvents.push(msg)
      recordEvent(state, null, 'partition', msg)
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
      metrics: { ...f.metrics, opsBudget: f.opsBudget, epochReached: state.cluster.epoch },
    }
  })
  raw.sort(
    (a, b) =>
      b.score - a.score ||
      b.metrics.cleanCommits - a.metrics.cleanCommits ||
      a.metrics.corruptedCommits - b.metrics.corruptedCommits ||
      a.factionId.localeCompare(b.factionId),
  )
  const standings = raw.map((r, i) => ({ ...r, rank: i + 1 }))
  const winner = standings[0]
  const runner = standings[1]
  return {
    standings,
    winnerId: winner.factionId,
    summary: `${state.title}: ${winner.name} wins (${winner.score} pts, commits=${winner.metrics.cleanCommits}, traitors=${winner.metrics.traitorsQuarantined}, slashed=${winner.metrics.corruptedCommits}) over ${runner?.name ?? 'field'} (${runner?.score ?? 0} pts).`,
  }
}

// ============================================================================
// Baseline Doctrines (Equivocation-Proof BFT Lead vs Naive Majority Voter)
// ============================================================================

const STRONG_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const extra = ctx.extra || {};
const epoch = Number(extra.epoch || 1);
const lastParent = String(extra.lastCommittedDigest || '');
const quorumSize = Number(extra.quorumSize || 7);
const links = extra.links || [];
const attLog = extra.attestationLog || [];
const proofs = extra.proofs || [];
let ops = Number(ctx.resources.opsBudget || 0);

// Persistent cross-check tracking in ctx.state
if (!ctx.state.checkedNodes) {
  ctx.state.checkedNodes = {};
}

const proofMap: Record<string, boolean> = {};
for (let i = 0; i < proofs.length; i++) proofMap[String(proofs[i].offenderId)] = true;

// Filter current-epoch attestations from non-proven, valid-parent nodes!
const epochVotes: Record<string, Record<string, boolean>> = {};
const probedThisEpoch: Record<string, boolean> = {};
for (let i = 0; i < attLog.length; i++) {
  const a = attLog[i];
  if (Number(a.epoch) !== epoch) continue;
  const nid = String(a.nodeId);
  probedThisEpoch[nid] = true;
  if (proofMap[nid] || String(a.parentHash) !== lastParent) continue;
  const dg = String(a.digest);
  if (!epochVotes[dg]) epochVotes[dg] = {};
  epochVotes[dg][nid] = true;
}

// Find clean digest with highest verified honest support
let bestDigest = '';
let bestCount = 0;
const digestKeys = Object.keys(epochVotes);
for (let i = 0; i < digestKeys.length; i++) {
  const cnt = Object.keys(epochVotes[digestKeys[i]]).length;
  if (cnt > bestCount) {
    bestCount = cnt;
    bestDigest = digestKeys[i];
  }
}

const brokenLinks = links.filter((l: any) => !l.healthy);
const unquarantinedProven = nodes.filter((n: any) => proofMap[n.id] && !n.quarantinedByMe);
const reachableActive = nodes.filter((n: any) => n.reachable && !n.quarantinedByMe);
const uncheckedReachable = reachableActive.filter((n: any) => n.id !== 'N0' && !ctx.state.checkedNodes[n.id] && !proofMap[n.id]);
const unprobedClean = reachableActive.filter((n: any) => !probedThisEpoch[n.id] && !proofMap[n.id]);

const leadMode = await ctx.delegate(
  'consensus_lead',
  'Choose primary consensus action this tick',
  ['commit_quorum', 'quarantine_proven', 'hunt_equivocators', 'heal_partition'],
  {
    provenPending: unquarantinedProven.length,
    brokenLinks: brokenLinks.length,
    reachableActive: reachableActive.length,
    quorumSize,
    bestVotes: bestCount,
    ops,
  }
);

const secondRole = brokenLinks.length > 0 ? 'net_router' : 'anomaly_hunter';
const secondPick = await ctx.delegate(
  secondRole,
  secondRole === 'net_router' ? 'Should we repair a severed mesh link?' : 'Choose anomaly hunting tactic',
  secondRole === 'net_router' ? ['repair_link', 'skip_repair'] : ['cross_check_peers', 'probe_validators', 'hold_ops'],
  {
    brokenLinks: brokenLinks.length,
    reachableActive: reachableActive.length,
    quorumSize,
    uncheckedCount: uncheckedReachable.length,
    unprobedCount: unprobedClean.length,
    bestVotes: bestCount,
    ops,
  }
);
const routeMode = secondRole === 'net_router' ? secondPick : 'skip_repair';
const hunterMode = secondRole === 'anomaly_hunter' ? secondPick : 'cross_check_peers';

let used = 0;

// 1. Immediately quarantine any node with a verified cryptographic proof! (Zero false positives!)
for (let i = 0; i < unquarantinedProven.length && used < 4 && ops >= 4; i++) {
  actions.push(ctx.act('quarantine_node', { target: unquarantinedProven[i].id }));
  ops -= 4;
  used++;
}

// 2. Heal broken links when partition threatens reachability or router recommends healing
if (brokenLinks.length > 0 && ops >= 3 && used < 4 && (routeMode === 'repair_link' || reachableActive.length <= quorumSize)) {
  const bl = brokenLinks[0];
  actions.push(ctx.act('heal_link', { from: bl.from, to: bl.to, target: bl.id }));
  ops -= 3;
  used++;
}

// 3. Commit ONLY when we hold a verified Quorum Certificate (>= ceil(quorumSize/2) signed valid-parent votes) AND reachableActive >= quorumSize!
const requiredVotes = Math.max(3, Math.ceil(quorumSize / 2));
if (bestDigest && bestCount >= requiredVotes && reachableActive.length >= quorumSize && ops >= 5 && used < 4 && leadMode !== 'quarantine_proven') {
  actions.push(ctx.act('propose_commit', { item: bestDigest }));
  ops -= 5;
  used++;
}

// 4. Cross-check unchecked reachable nodes against honest gateway N0 to mint cryptographic equivocation proofs!
if (uncheckedReachable.length > 0 && (hunterMode === 'cross_check_peers' || leadMode === 'hunt_equivocators' || ctx.tick < 6)) {
  for (let i = 0; i < uncheckedReachable.length && used < 4 && ops >= 3; i++) {
    const cand = uncheckedReachable[i];
    ctx.state.checkedNodes[cand.id] = true;
    actions.push(ctx.act('cross_check', { from: 'N0', to: cand.id }));
    ops -= 3;
    used++;
    if (used >= 2 && unprobedClean.length > 0) break;
  }
}

// 5. Probe unprobed reachable clean validators for current epoch attestations
for (let i = 0; i < unprobedClean.length && used < 4 && ops >= 2; i++) {
  actions.push(ctx.act('probe_node', { target: unprobedClean[i].id }));
  ops -= 2;
  used++;
}

return actions;
`

// Naive Majority Voter: never cross-checks, never verifies parentHash, blindly commits traitor-skewed digests & guesses quarantines!
const WEAK_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const extra = ctx.extra || {};
const attLog = extra.attestationLog || [];
const epoch = Number(extra.epoch || 1);
let ops = Number(ctx.resources.opsBudget || 0);

const pick = await ctx.delegate(
  'consensus_lead',
  'What should the cluster do?',
  ['blind_commit', 'random_quarantine', 'probe_few'],
  { tick: ctx.tick }
);

// Probes high-index nodes (likely including traitors) without checking parentHash or cross-checking!
const reachable = nodes.filter((n: any) => n.reachable && !n.quarantinedByMe);
if (reachable.length > 1 && ops >= 2) {
  const nPick = reachable[reachable.length - 1 - (ctx.tick % Math.min(4, reachable.length))];
  actions.push(ctx.act('probe_node', { target: nPick.id }));
  ops -= 2;
}

// Blindly commits the latest digest seen (even if forged by a traitor!), getting slashed!
const latest = attLog.filter((a: any) => Number(a.epoch) === epoch).slice(-1)[0];
if (latest && ops >= 5 && (ctx.tick % 3 === 2 || pick === 'blind_commit')) {
  actions.push(ctx.act('propose_commit', { item: latest.digest }));
  ops -= 5;
}

// Blindly quarantines an unverified node without cryptographic proof (often honest -> -30 penalty!)
if (ctx.tick === 5 && reachable.length > 2 && ops >= 4) {
  actions.push(ctx.act('quarantine_node', { target: reachable[0].id }));
}
return actions;
`

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    consensus_lead: 'Just blind_commit whatever digest showed up last and try random_quarantine without checking proofs.',
    anomaly_hunter: 'Skip peer cross-checks.',
    net_router: 'Ignore broken links.',
  },
  balanced: {
    consensus_lead:
      'When provenPending > 0 prioritize quarantine_proven; when brokenLinks > 0 prioritize heal_partition; when bestVotes >= 4 prioritize commit_quorum.',
    anomaly_hunter:
      'When uncheckedCount > 0 prioritize cross_check_peers; when unprobedCount > 0 prioritize probe_validators.',
    net_router:
      'When brokenLinks > 0 prioritize repair_link; when brokenLinks == 0 prioritize skip_repair.',
  },
  anomaly_hunter_pro: {
    consensus_lead:
      'When provenPending > 0 always prioritize quarantine_proven; prioritize hunt_equivocators early before commit_quorum.',
    anomaly_hunter:
      'When uncheckedCount > 0 always prioritize cross_check_peers to catch every equivocating traitor with proof.',
    net_router:
      'When brokenLinks > 0 prioritize repair_link; otherwise prioritize skip_repair.',
  },
  mesh_architect: {
    consensus_lead:
      'When brokenLinks > 0 always prioritize heal_partition; when bestVotes >= 4 prioritize commit_quorum and quarantine_proven.',
    anomaly_hunter:
      'When unprobedCount > 0 prioritize probe_validators; when uncheckedCount > 0 favor cross_check_peers.',
    net_router:
      'When brokenLinks > 0 always prioritize repair_link to maintain supermajority quorum availability.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline: '# Naive Majority Voter\nCommits unverified digests without parent-hash or equivocation checks and quarantines blindly.\n',
  balanced: '# Equivocation-Proof BFT Lead\nCross-checks peer attestations to prove Byzantine traitors, heals partitions, quarantines only with proof, and commits verified honest supermajorities.\n',
  anomaly_hunter_pro: '# Anomaly Hunter Specialist\nAggressively cross-checks validators early to isolate every traitor with cryptographic proof before driving clean commits.\n',
  mesh_architect: '# Resilient Mesh Architect\nPrioritizes partition healing and fast verified honest quorum commits across epochs.\n',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalized = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  return {
    doctrine: normalized === 'weak_baseline' ? WEAK_DOCTRINE_TS.trim() : STRONG_DOCTRINE_TS.trim(),
    directives: { ...DIRECTIVES_BY_STYLE[normalized] },
    strategy: STRATEGIES_BY_STYLE[normalized],
  }
}
