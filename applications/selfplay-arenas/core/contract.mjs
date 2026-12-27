// Unified Contract for the 120-World Competitive Multi-Agent Self-Play Arena Suite.
// Every one of the 10 complex world-game engine families exports:
//   - FAMILY_ID: string
//   - FAMILY_META: { id, title, genre, description, mechanics: string[], roles: string[] }
//   - WORLDS: WorldSpec[]  (at least 12 distinct, richly authored worlds per family)
//   - createWorld(worldSpec, seed): WorldState
//   - observeFaction(state, factionId): FactionObservation   (strictly fog-of-war filtered!)
//   - applyFactionActions(state, factionId, actions): { applied, rejected, events }
//   - stepWorld(state): { tickEvents, done }
//   - scoreWorld(state): { standings: FactionScore[], winnerId, summary }
//   - baselineCodebase(worldSpec, factionId, style?): FactionCodebase
//
// Each FactionCodebase has:
//   - doctrine.ts: TypeScript program running inside a clean native VM realm with access to
//       `ctx` (fog-of-war observation, private memory, squad state, mailbox, shared `ctx.lib`) and
//       `ctx.delegate(role, question, options, evidence)` which directs a WEAKER worker model!
//   - worker_directives.json: Role-specific natural-language rubrics / heuristics authored by
//       the evolving Commander agent to make weaker tactical worker models play well!
//   - strategy.md: Concise faction playbook & adaptation notes.

export const CONTRACT_VERSION = 'natlang.selfplay-arena/v1'

/** Deterministic Mulberry32 PRNG */
export function makeRng(seed = 1) {
  let a = (Number(seed) || 1) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Stable string hash for deterministic per-world seeds */
export function hashString(str) {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

/** Validate that an engine family module implements the exact self-play contract. */
export function validateEngineFamily(mod) {
  const errors = []
  if (!mod || typeof mod !== 'object') return ['Engine module must export an object']
  for (const fn of ['createWorld', 'observeFaction', 'applyFactionActions', 'stepWorld', 'scoreWorld', 'baselineCodebase']) {
    if (typeof mod[fn] !== 'function') errors.push(`Missing required export function: ${fn}`)
  }
  if (typeof mod.FAMILY_ID !== 'string' || !mod.FAMILY_ID) errors.push('Missing FAMILY_ID string')
  if (!mod.FAMILY_META || typeof mod.FAMILY_META !== 'object') errors.push('Missing FAMILY_META object')
  if (!Array.isArray(mod.WORLDS) || mod.WORLDS.length < 12) {
    errors.push(`Expected at least 12 worlds in WORLDS, found ${mod.WORLDS?.length ?? 0}`)
  } else {
    const ids = new Set()
    for (const w of mod.WORLDS) {
      if (!w.id || !w.title || !w.story || !Array.isArray(w.factions) || w.factions.length < 2) {
        errors.push(`World ${w?.id || '(unnamed)'} missing required fields (id, title, story, factions>=2)`)
      }
      if (ids.has(w.id)) errors.push(`Duplicate world id: ${w.id}`)
      ids.add(w.id)
      if (!w.objective || typeof w.objective !== 'string') errors.push(`World ${w.id} missing objective`)
      if (!Number.isInteger(w.maxTicks) || w.maxTicks < 10) errors.push(`World ${w.id} invalid maxTicks`)
    }
  }
  return errors
}

/**
 * Shared TypeScript global contract that every faction `doctrine.ts` is type-checked against.
 * Individual engines may also extend `observation` with rich typed domain fields.
 */
export const FACTION_DOCTRINE_CONTRACT = `
interface ActionProposal {
  type: string;
  actorId?: string;
  target?: string;
  to?: string;
  from?: string;
  x?: number;
  y?: number;
  amount?: number;
  item?: string;
  message?: string;
  meta?: Record<string, any>;
}
interface DelegationChoice {
  option: string;
  confidence: number;
  rationale?: string;
}
interface FactionCtx {
  tick: number;
  maxTicks: number;
  worldId: string;
  family: string;
  factionId: string;
  personality: string;
  objective: string;
  resources: Record<string, number>;
  units: Array<Record<string, any>>;
  nodes: Array<Record<string, any>>;
  visibleEnemies: Array<Record<string, any>>;
  visibleAllies: Array<Record<string, any>>;
  mailbox: Array<{ from: string; text: string; tick: number; kind?: string }>;
  events: Array<Record<string, any>>;
  score: number;
  directives: Record<string, string>;
  extra: Record<string, any>;
  state: Record<string, any>;
  lib?: Record<string, any>;
  act(type: string, params?: Record<string, any>): ActionProposal;
  send(toFactionId: string, text: string, kind?: string): ActionProposal;
  delegate(role: string, question: string, options: string[], evidence?: any): Promise<string>;
}
`
