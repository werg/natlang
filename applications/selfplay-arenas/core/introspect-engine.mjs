// Live Tick-0 Engine Introspector & Concise `API_REFERENCE.md` Generator for Self-Play Arenas.
// Eliminates blind API guessing by inspecting real tick-0 `observeFaction` payloads, parsing legal
// action types directly from each engine's `applyFactionActions`, and extracting parameter shapes
// from `baselineCodebase` and engine action handlers.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ENGINES_DIR = resolve(import.meta.dirname, '..', 'engines')
const DEFAULT_VERIFY_SCRIPT = resolve(import.meta.dirname, 'verify-match.mjs')

let externalBuildEngineContractDts = null
try {
  const engineTypesPath = join(import.meta.dirname, 'engine-types.mjs')
  if (existsSync(engineTypesPath)) {
    const mod = await import('./engine-types.mjs')
    if (typeof mod.buildEngineContractDts === 'function') {
      externalBuildEngineContractDts = mod.buildEngineContractDts
    }
  }
} catch {
  // Fallback to local introspect-based strict .d.ts generator when engine-types.mjs is not present
}

const ENGINE_SOURCE_CACHE = new Map()

function readEngineSource(familyId) {
  if (!familyId) return ''
  if (ENGINE_SOURCE_CACHE.has(familyId)) return ENGINE_SOURCE_CACHE.get(familyId)
  const filePath = join(ENGINES_DIR, `${familyId}.mjs`)
  let src = ''
  if (existsSync(filePath)) {
    try {
      src = readFileSync(filePath, 'utf8')
    } catch {
      src = ''
    }
  }
  ENGINE_SOURCE_CACHE.set(familyId, src)
  return src
}

function extractApplyFactionActionsBody(src) {
  if (!src) return ''
  const start = src.indexOf('export function applyFactionActions')
  if (start < 0) return ''
  const nextExport = src.indexOf('\nexport function ', start + 20)
  return src.slice(start, nextExport > start ? nextExport : src.length)
}

/**
 * Parse legal action type strings from an engine's `applyFactionActions` implementation.
 * Carefully ignores property checks like `node.type === 'astral_spire'` via negative lookbehind.
 */
function parseEngineActionTypesAndParams(src) {
  const body = extractApplyFactionActionsBody(src)
  const actionTypes = new Set()
  const inferredParams = new Map()
  if (!body) return { actionTypes: [], inferredParams }

  const branchRegex =
    /(?:case\s+|(?<![.\w])type\s*===\s*|\b(?:act|a|action|raw|proposal|cmd)\.type\s*===\s*)['"]([a-zA-Z0-9_-]+)['"]/g
  const matches = [...body.matchAll(branchRegex)]

  for (let i = 0; i < matches.length; i++) {
    const actionType = matches[i][1]
    actionTypes.add(actionType)
    const startIdx = matches[i].index
    const endIdx = i + 1 < matches.length ? Math.min(matches[i + 1].index, startIdx + 2400) : Math.min(body.length, startIdx + 2400)
    const slice = body.slice(startIdx, endIdx)

    const fields = inferredParams.get(actionType) || new Set()
    for (const m of slice.matchAll(/\b(?:act|a|action|raw|proposal|cmd)\.(actorId|target|to|from|x|y|amount|item|message|meta)\b/g)) {
      fields.add(m[1])
    }
    const metaKeys = new Set()
    for (const m of slice.matchAll(/\bmeta\.([a-zA-Z0-9_]+)\b/g)) {
      if (m[1] !== 'length' && m[1] !== 'toString') metaKeys.add(m[1])
    }
    if (metaKeys.size > 0) {
      fields.delete('meta')
      fields.add(`meta:{${[...metaKeys].slice(0, 4).join(',')}}`)
    }
    inferredParams.set(actionType, fields)
  }

  return {
    actionTypes: [...actionTypes].sort((a, b) => {
      if (a === 'message') return 1
      if (b === 'message') return -1
      return a.localeCompare(b)
    }),
    inferredParams,
  }
}

/**
 * Extract balanced object-literal argument following a call like `ctx.act('move', { ... })`
 * or helper call `pushAct('fund_relief', { ... })`.
 */
function extractBalancedObject(src, openBraceIdx) {
  if (src[openBraceIdx] !== '{') return null
  let depth = 0
  let inStr = null
  let escaped = false
  const limit = Math.min(src.length, openBraceIdx + 260)
  for (let i = openBraceIdx; i < limit; i++) {
    const ch = src[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (inStr) {
      if (ch === '\\') escaped = true
      else if (ch === inStr) inStr = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      inStr = ch
      continue
    }
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) {
        return src.slice(openBraceIdx, i + 1).replace(/\s+/g, ' ').trim()
      }
    }
  }
  return null
}

function extractBaselineActionExamples(doctrines, knownActionTypes) {
  const examples = {}
  const knownSet = new Set(knownActionTypes)

  for (const doc of doctrines) {
    if (!doc || typeof doc !== 'string') continue
    // Match `ctx.act('type', ...)` AND local helper wrappers like `pushAct('type', ...)`
    const callRegex = /\b(?:ctx\.act|pushAct|addAct|issueAct|emitAct|queueAct|makeAct)\(\s*['"]([a-zA-Z0-9_-]+)['"]\s*(?:,\s*)?/g
    for (const m of doc.matchAll(callRegex)) {
      const actionType = m[1]
      if (!knownSet.size || knownSet.has(actionType)) {
        if (examples[actionType]) continue
        const after = m.index + m[0].length
        const obj = doc[after] === '{' ? extractBalancedObject(doc, after) : null
        if (obj) {
          const compactObj = obj.length > 120 ? obj.slice(0, 117) + '...}' : obj
          examples[actionType] = `ctx.act('${actionType}', ${compactObj})`
        } else if (doc[after] === ')') {
          examples[actionType] = `ctx.act('${actionType}')`
        } else {
          // Non-object expression passed as params
          const endParen = doc.indexOf(')', after)
          const snippet = endParen > after && endParen - after <= 60 ? doc.slice(after, endParen).replace(/\s+/g, ' ').trim() : '{ ... }'
          examples[actionType] = `ctx.act('${actionType}', ${snippet})`
        }
      }
    }
    // Also detect literal `{ type: '<actionType>', ... }` objects if an engine emits them directly
    for (const m of doc.matchAll(/\{\s*type\s*:\s*['"]([a-zA-Z0-9_-]+)['"]/g)) {
      const actionType = m[1]
      if ((!knownSet.size || knownSet.has(actionType)) && !examples[actionType]) {
        const obj = extractBalancedObject(doc, m.index)
        if (obj) {
          const compactObj = obj.length > 120 ? obj.slice(0, 117) + '...}' : obj
          examples[actionType] = `ctx.act('${actionType}', ${compactObj})`
        }
      }
    }
  }

  return examples
}

function summarizeValue(val, depth = 0) {
  if (val === null || val === undefined) return val
  if (typeof val === 'number' || typeof val === 'boolean') return val
  if (typeof val === 'string') return val.length > 48 ? val.slice(0, 45) + '...' : val
  if (Array.isArray(val)) {
    if (val.length === 0) return []
    if (depth >= 1) return `[${val.length} items]`
    const sample = val.slice(0, 2).map((x) => summarizeValue(x, depth + 1))
    if (val.length > 2) sample.push(`...(+${val.length - 2})`)
    return sample
  }
  if (typeof val === 'object') {
    const keys = Object.keys(val)
    if (depth >= 2) return `{${keys.slice(0, 4).join(',')}${keys.length > 4 ? ',...' : ''}}`
    const out = {}
    for (const k of keys.slice(0, depth === 0 ? 12 : 6)) {
      out[k] = summarizeValue(val[k], depth + 1)
    }
    if (keys.length > (depth === 0 ? 12 : 6)) {
      out._moreKeys = keys.length - (depth === 0 ? 12 : 6)
    }
    return out
  }
  return String(val)
}

function buildScoringHint(engine, worldSpec) {
  const parts = []
  if (worldSpec?.objective) parts.push(String(worldSpec.objective).trim())
  if (worldSpec?.scoringWeights && typeof worldSpec.scoringWeights === 'object') {
    const weights = Object.entries(worldSpec.scoringWeights)
      .filter(([, v]) => typeof v === 'number')
      .map(([k, v]) => `${k}=${v}`)
      .join(', ')
    if (weights) parts.push(`Scoring weights: ${weights}.`)
  }
  if (Array.isArray(engine?.FAMILY_META?.mechanics) && engine.FAMILY_META.mechanics.length) {
    parts.push(`Key mechanics: ${engine.FAMILY_META.mechanics.slice(0, 6).join(', ')}.`)
  }
  return parts.join(' ').trim() || `Maximize faction score under ${engine?.FAMILY_META?.title || engine?.FAMILY_ID} rules.`
}

/**
 * Run a live tick-0 observation and static+baseline action introspection for any engine + worldSpec.
 *
 * @param {object} engine - Registered engine family module.
 * @param {object} worldSpec - WorldSpec object.
 * @param {string|null} [factionId=null] - Faction to observe (defaults to `worldSpec.factions[0].id`).
 * @returns {object} Structured introspection manual.
 */
export function introspectEngine(engine, worldSpec, factionId = null) {
  if (!engine || typeof engine.createWorld !== 'function' || typeof engine.observeFaction !== 'function') {
    throw new Error('introspectEngine requires a valid engine module with createWorld and observeFaction.')
  }
  if (!worldSpec || !Array.isArray(worldSpec.factions) || worldSpec.factions.length === 0) {
    throw new Error('introspectEngine requires a valid worldSpec with factions[].')
  }

  const family = engine.FAMILY_ID
  const title = engine.FAMILY_META?.title || family
  const roles = Array.isArray(engine.FAMILY_META?.roles) ? [...engine.FAMILY_META.roles] : []
  const targetFaction = factionId || worldSpec.factions[0].id

  const state = engine.createWorld(worldSpec, 11)
  const obs = engine.observeFaction(state, targetFaction) || {}

  const resourcesSample = obs.resources && typeof obs.resources === 'object' ? { ...obs.resources } : {}
  const firstNode = Array.isArray(obs.nodes) && obs.nodes.length > 0 ? obs.nodes[0] : null
  const nodeFields = firstNode && typeof firstNode === 'object' ? Object.keys(firstNode) : []
  const nodeSample = firstNode ? summarizeValue(firstNode, 0) : null

  const firstUnit = Array.isArray(obs.units) && obs.units.length > 0 ? obs.units[0] : null
  const unitFields = firstUnit && typeof firstUnit === 'object' ? Object.keys(firstUnit) : []
  const unitSample = firstUnit ? summarizeValue(firstUnit, 0) : null

  const extraObj = obs.extra && typeof obs.extra === 'object' ? obs.extra : {}
  const extraKeys = Object.keys(extraObj)
  const extraSample = summarizeValue(extraObj, 0)

  // Parse legal action types from engine source
  const src = readEngineSource(family)
  const { actionTypes: parsedTypes, inferredParams } = parseEngineActionTypesAndParams(src)

  // Gather baseline doctrines (balanced + weak_baseline for targetFaction, plus one rival for asymmetric engines)
  const baselineDoctrines = []
  try {
    const bal = engine.baselineCodebase(worldSpec, targetFaction, 'balanced')
    if (bal?.doctrine) baselineDoctrines.push(bal.doctrine)
  } catch {
    // ignore
  }
  try {
    const wk = engine.baselineCodebase(worldSpec, targetFaction, 'weak_baseline')
    if (wk?.doctrine) baselineDoctrines.push(wk.doctrine)
  } catch {
    // ignore
  }
  for (const f of worldSpec.factions) {
    if (f.id === targetFaction) continue
    const distinctRole = f.side !== worldSpec.factions[0].side || f.role !== worldSpec.factions[0].role
    if (distinctRole || baselineDoctrines.length < 3) {
      try {
        const rivalCb = engine.baselineCodebase(worldSpec, f.id, f.style || 'balanced')
        if (rivalCb?.doctrine) baselineDoctrines.push(rivalCb.doctrine)
      } catch {
        // ignore
      }
      if (baselineDoctrines.length >= 4) break
    }
  }

  const baselineExamples = extractBaselineActionExamples(baselineDoctrines, parsedTypes)
  const mergedActionTypes = [...new Set([...parsedTypes, ...Object.keys(baselineExamples)])].sort((a, b) => {
    if (a === 'message') return 1
    if (b === 'message') return -1
    return a.localeCompare(b)
  })

  // Ensure every legal action type has a concrete parameter example
  const actionExamples = {}
  for (const actType of mergedActionTypes) {
    if (baselineExamples[actType]) {
      actionExamples[actType] = baselineExamples[actType]
    } else if (actType === 'message') {
      actionExamples[actType] = `ctx.send(rivalId, 'proposal text', 'diplomacy')`
    } else {
      const fields = inferredParams.get(actType)
      if (fields && fields.size > 0) {
        const paramSpec = [...fields]
          .slice(0, 5)
          .map((f) => (f.includes(':') ? f : `${f}: ...`))
          .join(', ')
        actionExamples[actType] = `ctx.act('${actType}', { ${paramSpec} })`
      } else {
        actionExamples[actType] = `ctx.act('${actType}', { target: nodeId })`
      }
    }
  }

  return {
    family,
    title,
    worldId: worldSpec.id,
    factionId: targetFaction,
    roles,
    resourcesSample,
    nodeFields,
    nodeSample,
    unitFields,
    unitSample,
    extraKeys,
    extraSample,
    actionTypes: mergedActionTypes,
    actionExamples,
    scoringHint: buildScoringHint(engine, worldSpec),
  }
}

function compactJson(obj, maxChars = 220) {
  if (obj === null || obj === undefined) return 'null'
  const str = JSON.stringify(obj)
  if (str.length <= maxChars) return str
  return str.slice(0, maxChars - 3) + '...'
}

/**
 * Render a crisp, ~60-90 line `API_REFERENCE.md` tailored to `engine` + `worldSpec`.
 */
export function renderApiReferenceMarkdown(
  engine,
  worldSpec,
  { factionId = null, verifyScript = DEFAULT_VERIFY_SCRIPT, worldFile = null } = {},
) {
  const info = introspectEngine(engine, worldSpec, factionId)
  const inspectCmd = worldFile
    ? `node ${verifyScript} --world ${worldSpec.id} --world-file ${worldFile} --inspect-obs`
    : `node ${verifyScript} --world ${worldSpec.id} --inspect-obs`

  const lines = [
    `# API Reference — ${worldSpec.title} (\`${info.family}\`)`,
    '',
    `> **Family**: ${info.title} | **World**: \`${worldSpec.id}\` | **Faction**: \`${info.factionId}\` | **Ticks**: ${worldSpec.maxTicks}`,
    `> **Scoring**: ${info.scoringHint}`,
    '',
    '## 1. Live Tick-0 Observation Schema (`ctx`)',
    `- **\`ctx.resources\`**: \`${compactJson(info.resourcesSample, 260)}\``,
    `- **\`ctx.nodes[0]\` fields** (${info.nodeFields.length}): \`${info.nodeFields.join(', ') || '(none)'}\``,
    `  - Sample: \`${compactJson(info.nodeSample, 240)}\``,
    `- **\`ctx.units[0]\` fields** (${info.unitFields.length}): \`${info.unitFields.join(', ') || '(none)'}\``,
    `  - Sample: \`${compactJson(info.unitSample, 240)}\``,
    `- **\`ctx.extra\` keys** (${info.extraKeys.length}): \`${info.extraKeys.join(', ') || '(none)'}\``,
    `  - Sample: \`${compactJson(info.extraSample, 240)}\``,
    '- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.',
    '',
    `## 2. Legal \`ctx.act(type, params)\` Actions (${info.actionTypes.length})`,
  ]

  for (const actType of info.actionTypes) {
    lines.push(`- \`${actType}\`: \`${info.actionExamples[actType]}\``)
  }

  lines.push(
    '',
    '## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)',
    `- **Roles**: ${info.roles.length ? info.roles.map((r) => `\`${r}\``).join(', ') : '`commander`, `scout`'}`,
    '- Keep **every role directive strictly under 360 chars** and use `await ctx.delegate(role, question, options, evidence)` (max 2 delegations/tick; zero delegations fails verification).',
    '- **Conditional playbook syntax** (evaluated against numeric/boolean keys in `evidence` + specialist-only intel cues like `hazard_imminent`, `pivot_soon`, `leader_gap`, `rival_posture`, `spam_risk`, `regime_hint`):',
    '  - `if <key> >= <num> prioritize <option>` (supports `>=`, `<=`, `==`, `!=`, `>`, `<`, `=`)',
    '  - `when <signal> avoid <option>` / `when <signal> prioritize <option>` / `when !signal ...`',
    '  - Always pair `prioritize`/`prefer` anchors with `avoid`/`never` guards matching exact option tokens.',
    '  - Example directive: `"if tick >= 18 prioritize endgame_push; when hazard_imminent prioritize defend; when spam_risk avoid repeat; prefer scout_frontier."`',
    '',
    '## 4. Shared Tactical Library (`ctx.lib`)',
    '- `ctx.lib.phase(ctx.tick, ctx.maxTicks)` — returns `"early" | "mid" | "late"` progress phase for timing builds vs endgame pivots.',
    '- `ctx.lib.trackFog(ctx.state, ctx.nodes, ctx.visibleEnemies, ctx.tick)` — persists `seenNodes`, `lastSeenEnemies`, and `unexploredAdj` across fog-of-war ticks.',
    '- `ctx.lib.rankTargets(items, scorer, limit?)` — deterministic top-K target ranking with stable tie-breaking.',
    '- `ctx.lib.profileRivals(ctx.state, ctx.events, ctx.mailbox, ctx.factionId)` — tracks rival `{ actions, aggression, economy, lastTick }` profiles.',
    '- `ctx.lib.safeAct(ctx, acts, proposal, maxActions?)` — guarded action push with cap, affordability (`meta.cost`), and same-tick deduplication.',
    '- `ctx.lib.compactEvidence(obj, maxKeys?)` — trims delegation `evidence` to small high-signal numeric/boolean keys for weak workers.',
    '- `ctx.lib.chooseDiverseAction(ctx.state, candidates, maxStreak?)` — penalizes single-action streaks to avoid hidden-regime spam decay.',
    '',
    '## 5. Typed Runtime & Live Forensics',
    '- `doctrine.ts` executes in NatLang\'s native TypeScript runtime and is strictly type-checked against **`types.d.ts`** (exact `Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, and `ctx.lib`).',
    '- Return `ActionProposal[]` (max **12 actions/tick**); max **2 `ctx.delegate(...)` calls/tick**; guard array lookups to keep `runtimeErrors === 0`.',
    '```sh',
    '# Print live tick-0 observation & legal action manual JSON:',
    inspectCmd,
    '```',
    '- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.',
  )

  return lines.join('\n') + '\n'
}

function inferTsType(val) {
  if (val === null || val === undefined) return 'any'
  if (typeof val === 'number') return 'number'
  if (typeof val === 'boolean') return 'boolean'
  if (typeof val === 'string') return 'string'
  if (Array.isArray(val)) {
    if (!val.length) return 'any[]'
    const elemType = typeof val[0]
    if (elemType === 'string' || elemType === 'number' || elemType === 'boolean') return `${elemType}[]`
    return 'Array<Record<string, any>>'
  }
  return 'Record<string, any>'
}

function quoteKey(k) {
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? k : JSON.stringify(k)
}

/**
 * Emit a strict per-engine TypeScript contract (`types.d.ts`) for `doctrine.ts`.
 * Automatically delegates to `engine-types.mjs#buildEngineContractDts` when available,
 * and otherwise synthesizes a strict contract from tick-0 introspection.
 */
export function renderEngineContractDts(engine, worldSpec, { factionId = null } = {}) {
  if (externalBuildEngineContractDts) {
    return externalBuildEngineContractDts(engine, worldSpec)
  }
  const info = introspectEngine(engine, worldSpec, factionId)
  const state = engine.createWorld(worldSpec, 11)
  const obs = engine.observeFaction(state, info.factionId) || {}

  const resEntries = Object.entries(obs.resources || {}).map(([k]) => `  ${quoteKey(k)}: number;`)
  const nodeSampleObj = Array.isArray(obs.nodes) && obs.nodes[0] ? obs.nodes[0] : {}
  const nodeEntries = Object.entries(nodeSampleObj).map(([k, v]) => `  ${quoteKey(k)}?: ${inferTsType(v)};`)
  const unitSampleObj = Array.isArray(obs.units) && obs.units[0] ? obs.units[0] : {}
  const unitEntries = Object.entries(unitSampleObj).map(([k, v]) => `  ${quoteKey(k)}?: ${inferTsType(v)};`)
  const extraSampleObj = obs.extra && typeof obs.extra === 'object' ? obs.extra : {}
  const extraEntries = Object.entries(extraSampleObj).map(([k, v]) => `  ${quoteKey(k)}?: ${inferTsType(v)};`)

  const actionUnion = info.actionTypes.length ? info.actionTypes.map((a) => JSON.stringify(a)).join(' | ') : 'string'
  const roleUnion = info.roles.length ? info.roles.map((r) => JSON.stringify(r)).join(' | ') : 'string'

  return [
    `// Strict TypeScript Contract for ${info.title} (${info.family}) — generated for NatLang native TypeScript runtime`,
    `export type ActionType = ${actionUnion};`,
    `export type WorkerRole = ${roleUnion};`,
    '',
    'export interface Resources {',
    ...(resEntries.length ? resEntries : ['  [key: string]: number;']),
    '  [key: string]: number;',
    '}',
    '',
    'export interface NodeInfo {',
    ...(nodeEntries.length ? nodeEntries : ['  id: string;']),
    '  [key: string]: any;',
    '}',
    '',
    'export interface UnitInfo {',
    ...(unitEntries.length ? unitEntries : ['  id: string;']),
    '  [key: string]: any;',
    '}',
    '',
    'export interface ExtraState {',
    ...(extraEntries.length ? extraEntries : []),
    '  [key: string]: any;',
    '}',
    '',
    'export interface ActionProposal {',
    '  type: ActionType;',
    '  actorId?: string;',
    '  target?: string;',
    '  to?: string;',
    '  from?: string;',
    '  x?: number;',
    '  y?: number;',
    '  amount?: number;',
    '  item?: string;',
    '  message?: string;',
    '  meta?: Record<string, any>;',
    '  [key: string]: any;',
    '}',
    '',
    'export interface SharedTacticalLib {',
    "  phase(tick: number, maxTicks: number): 'early' | 'mid' | 'late';",
    '  trackFog(state: Record<string, any>, nodes: NodeInfo[], visibleEnemies: Array<Record<string, any>>, tick: number): { seenNodes: Record<string, any>; lastSeenEnemies: Record<string, any>; unexploredAdj: string[] };',
    '  rankTargets<T>(items: T[], scorer: (item: T) => number, limit?: number): T[];',
    '  profileRivals(state: Record<string, any>, events: Array<Record<string, any>>, mailbox: Array<Record<string, any>>, selfId: string): Record<string, { actions: number; aggression: number; economy: number; lastTick: number }>;',
    '  safeAct(ctx: Record<string, any>, acts: ActionProposal[], proposal: ActionProposal | null | undefined, maxActions?: number): boolean;',
    '  compactEvidence(obj: Record<string, any>, maxKeys?: number): Record<string, any>;',
    '  chooseDiverseAction<T extends string | { type: string; score?: number; [key: string]: any }>(state: Record<string, any>, candidates: T[], maxStreak?: number): T | null;',
    '  [key: string]: any;',
    '}',
    '',
    'export interface FactionCtx {',
    '  tick: number;',
    '  maxTicks: number;',
    '  worldId: string;',
    `  family: ${JSON.stringify(info.family)};`,
    '  factionId: string;',
    '  personality: string;',
    '  objective: string;',
    '  resources: Resources;',
    '  units: UnitInfo[];',
    '  nodes: NodeInfo[];',
    '  visibleEnemies: Array<Record<string, any>>;',
    '  visibleAllies: Array<Record<string, any>>;',
    '  mailbox: Array<{ from: string; text: string; tick: number; kind?: string }>;',
    '  events: Array<Record<string, any>>;',
    '  score: number;',
    '  directives: Partial<Record<WorkerRole, string>> & Record<string, string>;',
    '  extra: ExtraState;',
    '  state: Record<string, any>;',
    '  teamNotes?: Record<string, any>;',
    '  lib?: SharedTacticalLib;',
    '  note?(key: string, value: any): void;',
    '  act(type: ActionType, params?: Omit<Partial<ActionProposal>, "type"> & Record<string, any>): ActionProposal;',
    '  send(toFactionId: string, text: string, kind?: string): ActionProposal;',
    '  delegate(role: WorkerRole | string, question: string, options: string[], evidence?: any): Promise<string>;',
    '}',
    '',
  ].join('\n')
}
