// Per-Engine Strict TypeScript Contract Generator & Doctrine Typechecker for Self-Play Arenas.
// Deterministically inspects each engine's runtime observations (across worlds and simulated ticks),
// parses every legal action handler and parameter from `applyFactionActions`, extracts exact worker
// roles from `FAMILY_META.roles` and baselines, emits a strict `.d.ts` contract, and caches it per
// engine family for instant `tsc` verification via `checkTypedDoctrine`.
import ts from 'typescript'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

const ENGINES_DIR = resolve(import.meta.dirname, '..', 'engines')
const STANDARD_ACTION_PARAMS = ['actorId', 'target', 'to', 'from', 'x', 'y', 'amount', 'item', 'message', 'meta']
const STANDARD_ACTION_PARAM_SET = new Set(STANDARD_ACTION_PARAMS)
const STRUCT_KEY_HINTS = new Set([
  'id',
  'name',
  'type',
  'kind',
  'role',
  'side',
  'tick',
  'score',
  'status',
  'owner',
  'ownerId',
  'factionId',
  'target',
  'from',
  'to',
  'x',
  'y',
  'hp',
  'maxHp',
  'amount',
  'value',
  'count',
  'level',
  'tier',
  'phase',
  'active',
  'enabled',
  'complete',
  'completed',
])

const MAX_INFER_DEPTH = 4

const ENGINE_SOURCE_CACHE = new Map()
const TYPE_SPEC_CACHE = new Map()
const DTS_CACHE = new Map()
const CONTRACT_SOURCE_FILE_CACHE = new Map()

// Cache TypeScript standard library SourceFiles once per process
const libDir = dirname(createRequire(import.meta.url).resolve('typescript/lib/lib.d.ts'))
const TS_LIB_CACHE = new Map()
function getLibSourceFile(name) {
  let file = TS_LIB_CACHE.get(name)
  if (!file) {
    const fullPath = join(libDir, name)
    file = ts.createSourceFile(fullPath, readFileSync(fullPath, 'utf8'), ts.ScriptTarget.ES2022, true)
    TS_LIB_CACHE.set(name, file)
  }
  return file
}

const TS_COMPILER_OPTIONS = {
  target: ts.ScriptTarget.ES2022,
  lib: ['lib.es2022.d.ts'],
  noEmit: true,
  strict: false,
  noImplicitAny: false,
  strictNullChecks: false,
  types: [],
  skipLibCheck: true,
}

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

function extractFunctionBody(src, fnStartIdx) {
  if (fnStartIdx < 0) return ''
  const openBrace = src.indexOf('{', fnStartIdx)
  if (openBrace < 0) return ''
  let depth = 0
  let inStr = null
  let escaped = false
  let inLineComment = false
  let inBlockComment = false
  for (let i = openBrace; i < src.length; i++) {
    const ch = src[i]
    const next = src[i + 1]
    if (inLineComment) {
      if (ch === '\n') inLineComment = false
      continue
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false
        i++
      }
      continue
    }
    if (inStr) {
      if (escaped) {
        escaped = false
        continue
      }
      if (ch === '\\') {
        escaped = true
        continue
      }
      if (ch === inStr) inStr = null
      continue
    }
    if (ch === '/' && next === '/') {
      inLineComment = true
      i++
      continue
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true
      i++
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      inStr = ch
      continue
    }
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return src.slice(fnStartIdx, i + 1)
    }
  }
  return src.slice(fnStartIdx)
}

function extractApplyFactionActionsBody(src) {
  if (!src) return ''
  const idx = src.indexOf('export function applyFactionActions')
  if (idx < 0) return ''
  return extractFunctionBody(src, idx)
}

function extractHelperFunction(src, fnName) {
  if (!src || !fnName) return { body: '', paramName: null }
  const re = new RegExp(`(?:^|\\n)\\s*(?:export\\s+)?function\\s+${fnName}\\s*\\(([^)]*)\\)`)
  const m = src.match(re)
  if (!m) return { body: '', paramName: null }
  const params = m[1]
    .split(',')
    .map((p) => p.trim().split(/[=\s]/)[0])
    .filter(Boolean)
  const actParam = params.find((p) => /^(?:act|a|action|raw|rawAct|proposal|cmd|op)$/i.test(p)) || params[2] || null
  const body = extractFunctionBody(src, m.index)
  return { body, paramName: actParam }
}

/**
 * Parse every legal action type and its used parameters from `applyFactionActions`
 * (following local helper functions like `handleSail(...)` if present).
 */
function parseEngineActionsFromSource(src) {
  const body = extractApplyFactionActionsBody(src)
  const actionTypes = new Set(['message'])
  const actionParams = new Map()
  const extraActionParams = new Set()

  const ensureEntry = (t) => {
    if (!actionParams.has(t)) {
      actionParams.set(t, { params: new Set(), metaKeys: new Set() })
    }
    return actionParams.get(t)
  }

  ensureEntry('message').params.add('target')
  ensureEntry('message').params.add('message')
  ensureEntry('message').params.add('meta')

  if (!body) {
    return {
      actionTypes: ['message'],
      actionParams: { message: { params: ['target', 'message', 'meta'], metaKeys: [] } },
      extraActionParams: [],
    }
  }

  // Detect the actual action loop variable(s) inside applyFactionActions
  const loopVars = new Set()
  for (const m of body.matchAll(/\bfor\s*\(\s*(?:const|let|var)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s+of\s+(?:actions|list|rawActions|proposals|cmds|queue)/g)) {
    loopVars.add(m[1])
  }
  if (loopVars.size === 0) {
    for (const fallback of ['act', 'action', 'rawAct', 'raw', 'proposal', 'cmd', 'a']) {
      if (new RegExp(`\\b${fallback}\\??\\.type\\b`).test(body)) loopVars.add(fallback)
    }
  }
  const varPattern = [...loopVars].length ? [...loopVars].join('|') : 'act|action|rawAct|raw|proposal|cmd|a'

  const branchRegex = new RegExp(
    `(?:case\\s+|(?<![.\\w])type\\s*===\\s*|\\b(?:${varPattern})\\??\\.type\\s*===\\s*)['"]([a-zA-Z0-9_-]+)['"]`,
    'g',
  )
  const matches = [...body.matchAll(branchRegex)]

  const scanSliceForParams = (slice, varNames, entry) => {
    const vPat = varNames.join('|')
    if (!vPat) return
    const propRe = new RegExp(`\\b(?:${vPat})\\??\\.([a-zA-Z_][a-zA-Z0-9_]*)\\b`, 'g')
    for (const m of slice.matchAll(propRe)) {
      const prop = m[1]
      if (prop === 'type' || prop === 'length' || prop === 'toString' || prop === 'slice' || prop === 'trim') continue
      // Guard against short single-letter callback params like `.sort((a, b) => a.hp - b.hp)`
      if (varNames.includes('a') && prop !== 'meta' && !STANDARD_ACTION_PARAM_SET.has(prop)) {
        const before = slice.slice(Math.max(0, m.index - 45), m.index)
        if (/(?:\(\s*a\s*(?:,\s*\w+\s*)?\)\s*=>|\ba\s*=>)/.test(before)) continue
      }
      entry.params.add(prop)
      if (!STANDARD_ACTION_PARAM_SET.has(prop)) {
        extraActionParams.add(prop)
      }
    }
    for (const m of slice.matchAll(/\bmeta\??\.([a-zA-Z_][a-zA-Z0-9_]*)\b/g)) {
      if (m[1] !== 'length' && m[1] !== 'toString') {
        entry.metaKeys.add(m[1])
        entry.params.add('meta')
      }
    }
  }

  for (let i = 0; i < matches.length; i++) {
    const actType = matches[i][1]
    actionTypes.add(actType)
    const entry = ensureEntry(actType)
    const startIdx = matches[i].index
    const endIdx = i + 1 < matches.length ? Math.min(matches[i + 1].index, startIdx + 3200) : Math.min(body.length, startIdx + 3200)
    const slice = body.slice(startIdx, endIdx)

    scanSliceForParams(slice, [...loopVars], entry)

    // Follow local helper calls like `handleSail(state, factionId, act, events)`
    for (const hm of slice.matchAll(/\b(handle[A-Z][a-zA-Z0-9_]*|apply[A-Z][a-zA-Z0-9_]*|exec[A-Z][a-zA-Z0-9_]*)\s*\(/g)) {
      const helper = extractHelperFunction(src, hm[1])
      if (helper.body && helper.paramName) {
        scanSliceForParams(helper.body, [helper.paramName], entry)
      }
    }
  }

  const sortedTypes = [...actionTypes].sort((a, b) => {
    if (a === 'message') return 1
    if (b === 'message') return -1
    return a.localeCompare(b)
  })

  const serializedParams = {}
  for (const t of sortedTypes) {
    const e = actionParams.get(t) || { params: new Set(), metaKeys: new Set() }
    serializedParams[t] = {
      params: [...e.params].sort(),
      metaKeys: [...e.metaKeys].sort(),
    }
  }

  return {
    actionTypes: sortedTypes,
    actionParams: serializedParams,
    extraActionParams: [...extraActionParams].sort(),
  }
}

function createTypeNode() {
  return {
    primitives: new Set(),
    hasAny: false,
    arrayElem: null,
    arrayObservedNonEmpty: false,
    obj: null,
  }
}

function mergeIntoNode(node, value, ctx, depth = 0) {
  if (value === undefined) return
  if (value === null) {
    node.primitives.add('null')
    return
  }
  const t = typeof value
  if (t === 'string' || t === 'number' || t === 'boolean') {
    node.primitives.add(t)
    return
  }
  if (t === 'function') {
    node.hasAny = true
    return
  }
  if (Array.isArray(value)) {
    if (!node.arrayElem) node.arrayElem = createTypeNode()
    const limit = Math.min(value.length, 24)
    for (let i = 0; i < limit; i++) {
      const item = value[i]
      if (item === undefined) continue
      node.arrayObservedNonEmpty = true
      mergeIntoNode(node.arrayElem, item, ctx, depth + 1)
    }
    return
  }
  if (t === 'object') {
    if (depth >= MAX_INFER_DEPTH) {
      node.hasAny = true
      return
    }
    if (!node.obj) {
      node.obj = {
        count: 0,
        props: new Map(),
        isMap: false,
        mapValue: null,
      }
    }
    node.obj.count++
    const entries = Object.entries(value)
    // Detect entity-ID-keyed dictionaries at nested depths (never at depth 0 named interfaces)
    if (depth > 0 && entries.length > 0 && !node.obj.isMap) {
      let dynamicKeyHits = 0
      for (const [k] of entries) {
        if (ctx.dynamicIds.has(k) && !STRUCT_KEY_HINTS.has(k)) {
          dynamicKeyHits++
        }
      }
      if (dynamicKeyHits > 0 && dynamicKeyHits >= Math.ceil(entries.length * 0.5)) {
        node.obj.isMap = true
      }
    }
    for (const [k, v] of entries) {
      if (v === undefined) continue
      if (node.obj.isMap) {
        if (!node.obj.mapValue) node.obj.mapValue = createTypeNode()
        mergeIntoNode(node.obj.mapValue, v, ctx, depth + 1)
      }
      let prop = node.obj.props.get(k)
      if (!prop) {
        prop = { type: createTypeNode(), count: 0 }
        node.obj.props.set(k, prop)
      }
      prop.count++
      mergeIntoNode(prop.type, v, ctx, depth + 1)
    }
  }
}

function mergeTwoTypeNodes(a, b) {
  const out = createTypeNode()
  if (a.hasAny || b.hasAny) out.hasAny = true
  for (const p of a.primitives) out.primitives.add(p)
  for (const p of b.primitives) out.primitives.add(p)
  if (a.arrayElem || b.arrayElem) {
    out.arrayObservedNonEmpty = Boolean(a.arrayObservedNonEmpty || b.arrayObservedNonEmpty)
    if (a.arrayElem && b.arrayElem) out.arrayElem = mergeTwoTypeNodes(a.arrayElem, b.arrayElem)
    else out.arrayElem = a.arrayElem || b.arrayElem
  }
  if (a.obj || b.obj) {
    const ao = a.obj
    const bo = b.obj
    out.obj = {
      count: (ao?.count || 0) + (bo?.count || 0),
      props: new Map(),
      isMap: Boolean(ao?.isMap || bo?.isMap),
      mapValue: null,
    }
    if (ao?.mapValue && bo?.mapValue) out.obj.mapValue = mergeTwoTypeNodes(ao.mapValue, bo.mapValue)
    else out.obj.mapValue = ao?.mapValue || bo?.mapValue || null
    const allKeys = new Set([...(ao?.props.keys() || []), ...(bo?.props.keys() || [])])
    for (const k of allKeys) {
      const ap = ao?.props.get(k)
      const bp = bo?.props.get(k)
      if (ap && bp) {
        out.obj.props.set(k, { type: mergeTwoTypeNodes(ap.type, bp.type), count: ap.count + bp.count })
      } else if (ap) {
        out.obj.props.set(k, { type: ap.type, count: ap.count })
      } else if (bp) {
        out.obj.props.set(k, { type: bp.type, count: bp.count })
      }
    }
  }
  return out
}

function formatPropKey(key) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key)
}

function isSimpleTypeExpr(tsStr) {
  return /^[A-Za-z0-9_$.]+(\[\])?$/.test(tsStr)
}

function shouldCollapseNestedMap(objNode) {
  if (!objNode || objNode.props.size === 0) return false
  if (objNode.isMap) return true
  if (objNode.props.size > 16) return true
  // If observed multiple times and keys vary heavily across worlds (majority optional with >= 6 keys), treat as Record
  if (objNode.count >= 4 && objNode.props.size >= 6) {
    let sparseCount = 0
    for (const entry of objNode.props.values()) {
      if (entry.count < objNode.count * 0.5) sparseCount++
    }
    if (sparseCount >= Math.ceil(objNode.props.size * 0.6)) return true
  }
  return false
}

function renderTypeExpr(node, depth = 0, { allowNestedIndex = false } = {}) {
  if (!node || node.hasAny) return 'any'

  const arms = []
  for (const prim of ['string', 'number', 'boolean']) {
    if (node.primitives.has(prim)) arms.push(prim)
  }

  if (node.arrayElem) {
    if (!node.arrayObservedNonEmpty) {
      arms.push('any[]')
    } else {
      const elemTs = renderTypeExpr(node.arrayElem, depth + 1, { allowNestedIndex })
      arms.push(isSimpleTypeExpr(elemTs) ? `${elemTs}[]` : `Array<${elemTs}>`)
    }
  }

  if (node.obj) {
    if (node.obj.props.size === 0) {
      arms.push('Record<string, any>')
    } else if (depth > 0 && shouldCollapseNestedMap(node.obj)) {
      let mergedVal = node.obj.mapValue ? mergeTwoTypeNodes(createTypeNode(), node.obj.mapValue) : null
      for (const entry of node.obj.props.values()) {
        mergedVal = mergedVal ? mergeTwoTypeNodes(mergedVal, entry.type) : entry.type
      }
      const valTs = mergedVal ? renderTypeExpr(mergedVal, depth + 1, { allowNestedIndex }) : 'any'
      arms.push(`Record<string, ${valTs}>`)
    } else {
      const keys = [...node.obj.props.keys()].sort()
      const parts = keys.map((k) => {
        const entry = node.obj.props.get(k)
        const opt = entry.count < node.obj.count ? '?' : ''
        const valTs = renderTypeExpr(entry.type, depth + 1, { allowNestedIndex })
        return `${formatPropKey(k)}${opt}: ${valTs}`
      })
      if (allowNestedIndex && depth > 0) {
        parts.push('[k: string]: any')
      }
      arms.push(`{ ${parts.join('; ')} }`)
    }
  }

  if (node.primitives.has('null')) {
    if (arms.length === 0) {
      // Field was ONLY ever observed as `null` in early ticks (e.g. `activeCrisis: null`, `worldEvent: null`).
      // Typing as `any` prevents TS from narrowing `if (x)` to `never` when real values appear later!
      return 'any'
    }
    arms.push('null')
  }

  if (arms.length === 0) return 'any'
  return arms.join(' | ')
}

function renderTopLevelInterface(
  name,
  node,
  { allowEmptyIndex = true, forbidIndex = false, allowNestedIndex = false, extraLines = [] } = {},
) {
  const lines = [`interface ${name} {`]
  const obj = node?.obj
  if (!obj || obj.props.size === 0) {
    if (allowEmptyIndex && !forbidIndex) {
      lines.push('  [k: string]: any;')
    }
  } else {
    const keys = [...obj.props.keys()].sort()
    for (const k of keys) {
      const entry = obj.props.get(k)
      const opt = entry.count < obj.count ? '?' : ''
      const valTs = renderTypeExpr(entry.type, 1, { allowNestedIndex })
      lines.push(`  ${formatPropKey(k)}${opt}: ${valTs};`)
    }
  }
  for (const extra of extraLines) {
    lines.push(`  ${extra}`)
  }
  lines.push('}')
  return lines.join('\n')
}

function buildSyncLibStub() {
  return {
    phase(tickOrCtx, maxTicks) {
      const tick = typeof tickOrCtx === 'number' ? tickOrCtx : (tickOrCtx?.tick ?? 0)
      const max = typeof maxTicks === 'number' ? maxTicks : (tickOrCtx?.maxTicks ?? 30)
      const ratio = max > 0 ? tick / max : 0
      return ratio < 0.34 ? 'early' : ratio < 0.72 ? 'mid' : 'late'
    },
    trackFog(ctx) {
      const st = (ctx && ctx.state) || {}
      st.__fog ??= { seenNodes: {}, lastEnemies: {} }
      for (const n of ctx?.nodes || []) {
        if (n?.id) st.__fog.seenNodes[n.id] = { tick: ctx.tick ?? 0, owner: n.ownerId ?? n.owner ?? null }
      }
      for (const e of ctx?.visibleEnemies || []) {
        const key = e?.id || e?.factionId || e?.nodeId
        if (key) st.__fog.lastEnemies[key] = { tick: ctx.tick ?? 0, ...e }
      }
      return st.__fog
    },
    rankTargets(items, scorer, limit) {
      const arr = Array.isArray(items) ? [...items] : []
      if (typeof scorer === 'function') {
        arr.sort((a, b) => (Number(scorer(b)) || 0) - (Number(scorer(a)) || 0))
      }
      return typeof limit === 'number' ? arr.slice(0, limit) : arr
    },
    profileRivals(ctx) {
      const out = {}
      for (const e of ctx?.visibleEnemies || []) {
        const fid = e?.factionId || e?.ownerId || e?.id
        if (!fid) continue
        out[fid] = out[fid] || { sightings: 0, threat: 0 }
        out[fid].sightings++
        out[fid].threat += Number(e.strength ?? e.hp ?? 1) || 1
      }
      return out
    },
    safeAct(ctx, type, params = {}, guard = true) {
      if (!guard) return null
      return ctx?.act ? ctx.act(type, params) : { type: String(type), ...(params || {}) }
    },
    compactEvidence(obj) {
      if (!obj || typeof obj !== 'object') return {}
      const out = {}
      for (const [k, v] of Object.entries(obj).slice(0, 12)) {
        if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') out[k] = v
      }
      return out
    },
    chooseDiverseAction(candidates, state) {
      const list = Array.isArray(candidates) ? candidates : []
      if (!list.length) return ''
      const counts = (state && state.__divCounts) || {}
      let best = list[0]
      let bestCount = Infinity
      for (const c of list) {
        const cnt = counts[c] || 0
        if (cnt < bestCount) {
          bestCount = cnt
          best = c
        }
      }
      if (state && typeof state === 'object') {
        state.__divCounts = { ...counts, [best]: (counts[best] || 0) + 1 }
      }
      return best
    },
  }
}

const TRANSPILED_BASELINE_CACHE = new Map()

function compileSyncBaseline(doctrine) {
  if (!doctrine || typeof doctrine !== 'string') return null
  if (TRANSPILED_BASELINE_CACHE.has(doctrine)) return TRANSPILED_BASELINE_CACHE.get(doctrine)
  try {
    const js = ts.transpileModule(`function planTurn(ctx) {\n${doctrine}\n}`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText
    const syncJs = js.replace(/\bawait\s+/g, '')
    const fn = new Function('ctx', `${syncJs}\nreturn planTurn(ctx);`)
    TRANSPILED_BASELINE_CACHE.set(doctrine, fn)
    return fn
  } catch {
    TRANSPILED_BASELINE_CACHE.set(doctrine, null)
    return null
  }
}

function collectDynamicIds(worldSpec, obs) {
  const ids = new Set()
  for (const f of worldSpec?.factions || []) {
    if (f?.id) ids.add(f.id)
  }
  for (const n of obs?.nodes || []) {
    if (n?.id) ids.add(n.id)
  }
  for (const u of obs?.units || []) {
    if (u?.id) ids.add(u.id)
  }
  for (const e of obs?.visibleEnemies || []) {
    if (e?.id) ids.add(e.id)
    if (e?.factionId) ids.add(e.factionId)
  }
  return ids
}

function recordObservationShapes(shapes, worldSpec, obs) {
  if (!obs || typeof obs !== 'object') return
  const ctx = { dynamicIds: collectDynamicIds(worldSpec, obs) }

  if (obs.resources && typeof obs.resources === 'object' && !Array.isArray(obs.resources)) {
    mergeIntoNode(shapes.resources, obs.resources, ctx, 0)
  }
  if (Array.isArray(obs.nodes)) {
    for (const n of obs.nodes) {
      if (n && typeof n === 'object') mergeIntoNode(shapes.node, n, ctx, 0)
    }
  }
  if (Array.isArray(obs.units)) {
    for (const u of obs.units) {
      if (u && typeof u === 'object') mergeIntoNode(shapes.unit, u, ctx, 0)
    }
  }
  if (Array.isArray(obs.visibleEnemies)) {
    for (const e of obs.visibleEnemies) {
      if (e && typeof e === 'object') mergeIntoNode(shapes.visibleEnemy, e, ctx, 0)
    }
  }
  if (Array.isArray(obs.visibleAllies)) {
    for (const a of obs.visibleAllies) {
      if (a && typeof a === 'object') mergeIntoNode(shapes.visibleAlly, a, ctx, 0)
    }
  }
  if (Array.isArray(obs.events)) {
    for (const ev of obs.events) {
      if (ev && typeof ev === 'object') mergeIntoNode(shapes.event, ev, ctx, 0)
    }
  }
  if (obs.extra && typeof obs.extra === 'object' && !Array.isArray(obs.extra)) {
    mergeIntoNode(shapes.extra, obs.extra, ctx, 0)
  }
}

function cacheKeyFor(engine, worldSpec) {
  const family = engine?.FAMILY_ID || 'unknown'
  if (!worldSpec || !worldSpec.id) return family
  const isBuiltin = Array.isArray(engine?.WORLDS) && engine.WORLDS.some((w) => w.id === worldSpec.id)
  return isBuiltin ? family : `${family}::${worldSpec.id}`
}

/**
 * Deterministically inspect a self-play engine across its worlds, baseline styles,
 * `applyFactionActions` source code, and multi-tick baseline simulations.
 *
 * @param {object} engine - Registered engine family module.
 * @param {object} [worldSpec] - Optional specific WorldSpec (merged with `engine.WORLDS` if custom).
 * @returns {object} Complete structured type specification for the engine.
 */
export function inspectEngineTypeSpec(engine, worldSpec = null) {
  if (!engine || typeof engine.createWorld !== 'function' || typeof engine.observeFaction !== 'function') {
    throw new Error('inspectEngineTypeSpec requires a valid engine module with createWorld and observeFaction.')
  }
  const key = cacheKeyFor(engine, worldSpec)
  if (TYPE_SPEC_CACHE.has(key)) return TYPE_SPEC_CACHE.get(key)

  const family = engine.FAMILY_ID
  const title = engine.FAMILY_META?.title || family
  const builtinWorlds = Array.isArray(engine.WORLDS) ? engine.WORLDS : []
  const worlds = worldSpec && !builtinWorlds.some((w) => w.id === worldSpec.id) ? [worldSpec, ...builtinWorlds] : builtinWorlds

  // 1. Parse action types & parameters from engine source
  const src = readEngineSource(family)
  const parsedActions = parseEngineActionsFromSource(src)
  const actionTypeSet = new Set(parsedActions.actionTypes)
  const actionParams = { ...parsedActions.actionParams }
  const extraActionParamSet = new Set(parsedActions.extraActionParams)

  // 2. Collect worker roles from FAMILY_META.roles + all baseline doctrines & directives
  const roleOrder = []
  const roleSet = new Set()
  const addRole = (r) => {
    if (typeof r === 'string' && r.trim() && !roleSet.has(r.trim())) {
      const clean = r.trim()
      roleSet.add(clean)
      roleOrder.push(clean)
    }
  }
  for (const r of engine.FAMILY_META?.roles || []) addRole(r)

  const extraRoles = new Set()
  const shapes = {
    resources: createTypeNode(),
    node: createTypeNode(),
    unit: createTypeNode(),
    visibleEnemy: createTypeNode(),
    visibleAlly: createTypeNode(),
    event: createTypeNode(),
    extra: createTypeNode(),
  }

  // 3. Observe tick-0 across ALL worlds & factions AND inspect all baseline styles
  for (const w of worlds) {
    const state = engine.createWorld(w, 11)
    for (const f of w.factions || []) {
      const obs = engine.observeFaction(state, f.id)
      recordObservationShapes(shapes, w, obs)

      const stylesToCheck = new Set(['balanced', 'weak_baseline'])
      if (f.style) stylesToCheck.add(f.style)
      for (const style of stylesToCheck) {
        let cb = null
        try {
          cb = engine.baselineCodebase(w, f.id, style)
        } catch {
          continue
        }
        if (!cb) continue
        if (cb.directives && typeof cb.directives === 'object') {
          for (const dirKey of Object.keys(cb.directives)) {
            if (dirKey && dirKey !== 'default' && !roleSet.has(dirKey)) {
              extraRoles.add(dirKey)
            }
          }
        }
        const doc = cb.doctrine || ''
        for (const m of doc.matchAll(/\b(?:ctx\.)?delegate\(\s*['"]([^'"]+)['"]/g)) {
          if (m[1] && !roleSet.has(m[1])) extraRoles.add(m[1])
        }
        for (const m of doc.matchAll(/\bctx\.act\(\s*['"]([a-zA-Z0-9_-]+)['"]/g)) {
          if (m[1] && !actionTypeSet.has(m[1])) {
            actionTypeSet.add(m[1])
            actionParams[m[1]] = actionParams[m[1]] || { params: [], metaKeys: [] }
          }
        }
      }
    }
  }

  for (const r of [...extraRoles].sort()) addRole(r)
  if (roleOrder.length === 0) addRole('specialist')

  // 4. Simulate 3 ticks across diverse worlds using synchronous baseline execution so dynamic fields populate!
  const simWorldIndices = new Set()
  if (worlds.length > 0) {
    simWorldIndices.add(0)
    if (worlds.length > 2) simWorldIndices.add(Math.floor(worlds.length / 2))
    if (worlds.length > 1) simWorldIndices.add(worlds.length - 1)
  }
  const simTicksPerWorld = 3
  const libStub = buildSyncLibStub()
  let totalTicksSimulated = 0

  for (const idx of simWorldIndices) {
    const w = worlds[idx]
    if (!w) continue
    const state = engine.createWorld(w, 11)
    const fStates = {}
    const fNotes = {}
    const compiledByFaction = {}

    for (const f of w.factions || []) {
      fStates[f.id] = {}
      fNotes[f.id] = {}
      try {
        const cb = engine.baselineCodebase(w, f.id, f.style || 'balanced')
        compiledByFaction[f.id] = {
          fn: compileSyncBaseline(cb?.doctrine),
          directives: cb?.directives || {},
        }
      } catch {
        compiledByFaction[f.id] = { fn: null, directives: {} }
      }
    }

    for (let t = 0; t < simTicksPerWorld; t++) {
      const planned = []
      for (const f of w.factions || []) {
        const obs = engine.observeFaction(state, f.id)
        recordObservationShapes(shapes, w, obs)
        const entry = compiledByFaction[f.id]
        if (!entry?.fn) {
          planned.push([f.id, []])
          continue
        }
        const fullCtx = {
          ...obs,
          worldId: w.id,
          family,
          factionId: f.id,
          directives: entry.directives,
          state: fStates[f.id],
          teamNotes: fNotes[f.id],
          note: (k, v) => {
            if (typeof k === 'string' && k.trim()) fNotes[f.id][k.trim()] = v
          },
          act: (type, params = {}) => ({ type: String(type), ...(params && typeof params === 'object' ? params : {}) }),
          send: (toFactionId, text, kind = 'diplomacy') => ({
            type: 'message',
            target: String(toFactionId),
            message: String(text).slice(0, 280),
            meta: { kind: String(kind) },
          }),
          delegate: (_role, _q, options) => (Array.isArray(options) && options.length ? options[t % options.length] : ''),
          lib: libStub,
        }
        try {
          const out = entry.fn(fullCtx)
          const acts = Array.isArray(out) ? out : out ? [out] : []
          planned.push([f.id, acts.slice(0, 12)])
        } catch {
          planned.push([f.id, []])
        }
      }

      for (const [fid, acts] of planned) {
        try {
          engine.applyFactionActions(state, fid, acts)
        } catch {
          // ignore simulation hiccup
        }
      }
      try {
        const stepped = engine.stepWorld(state)
        totalTicksSimulated++
        if (stepped?.done) break
      } catch {
        break
      }
    }

    // Final observation after simulated ticks
    for (const f of w.factions || []) {
      const obs = engine.observeFaction(state, f.id)
      recordObservationShapes(shapes, w, obs)
    }
  }

  const sortedActionTypes = [...actionTypeSet].sort((a, b) => {
    if (a === 'message') return 1
    if (b === 'message') return -1
    return a.localeCompare(b)
  })

  const keysOf = (node) => (node?.obj ? [...node.obj.props.keys()].sort() : [])

  const spec = {
    family,
    title,
    roles: roleOrder,
    actionTypes: sortedActionTypes,
    actionParams,
    extraActionParams: [...extraActionParamSet].sort(),
    resourceKeys: keysOf(shapes.resources),
    nodeFields: keysOf(shapes.node),
    unitFields: keysOf(shapes.unit),
    visibleEnemyFields: keysOf(shapes.visibleEnemy),
    visibleAllyFields: keysOf(shapes.visibleAlly),
    eventFields: keysOf(shapes.event),
    extraFields: keysOf(shapes.extra),
    shapes,
    worldsInspected: worlds.length,
    ticksSimulated: totalTicksSimulated,
  }

  TYPE_SPEC_CACHE.set(key, spec)
  return spec
}

/**
 * Build a complete, strict, human-readable & `tsc`-checkable `.d.ts` contract for an engine.
 * Results are cached per `engine.FAMILY_ID` so repeated checks are instantaneous.
 *
 * @param {object} engine - Registered engine family module.
 * @param {object} [worldSpec] - Optional WorldSpec.
 * @returns {string} TypeScript declaration source (`.d.ts`).
 */
export function buildEngineContractDts(engine, worldSpec = null) {
  const key = cacheKeyFor(engine, worldSpec)
  if (DTS_CACHE.has(key)) return DTS_CACHE.get(key)

  const spec = inspectEngineTypeSpec(engine, worldSpec)
  const roleUnion = spec.roles.map((r) => `'${r}'`).join(' | ')
  const actionUnion = spec.actionTypes.map((a) => `'${a}'`).join(' | ')

  // Build concise action parameter doc comments for auto-documentation
  const actionDocLines = spec.actionTypes.map((act) => {
    const info = spec.actionParams[act]
    const parts = []
    if (info?.params?.length) parts.push(info.params.join(', '))
    if (info?.metaKeys?.length) parts.push(`meta: { ${info.metaKeys.slice(0, 6).join(', ')} }`)
    return ` * - \`${act}\`${parts.length ? `: params(${parts.join('; ')})` : ''}`
  })

  const extraActionParamLines = spec.extraActionParams
    .filter((p) => !STANDARD_ACTION_PARAM_SET.has(p))
    .map((p) => `  ${formatPropKey(p)}?: any;`)

  const resourcesIface = renderTopLevelInterface('EngineResources', spec.shapes.resources, {
    allowEmptyIndex: false,
    forbidIndex: true,
  })
  const nodeIface = renderTopLevelInterface('EngineNode', spec.shapes.node, { allowEmptyIndex: true })
  const unitIface = renderTopLevelInterface('EngineUnit', spec.shapes.unit, { allowEmptyIndex: true })
  const visibleEnemyIface = renderTopLevelInterface('EngineVisibleEnemy', spec.shapes.visibleEnemy, {
    allowEmptyIndex: true,
  })
  const visibleAllyIface = renderTopLevelInterface('EngineVisibleAlly', spec.shapes.visibleAlly, {
    allowEmptyIndex: true,
  })
  const eventIface = renderTopLevelInterface('EngineEvent', spec.shapes.event, { allowEmptyIndex: true })
  const extraIface = renderTopLevelInterface('EngineExtra', spec.shapes.extra, {
    allowEmptyIndex: true,
    allowNestedIndex: true,
  })

  const dts = [
    `// Auto-generated strict TypeScript contract for engine family: ${spec.family} (${spec.title})`,
    `// Inspected ${spec.worldsInspected} world(s) and ${spec.ticksSimulated} simulated tick(s).`,
    '',
    `/** Legal worker specialist roles for \`ctx.delegate(role, ...)\` in \`${spec.family}\`. */`,
    `type WorkerRole = ${roleUnion};`,
    '',
    '/**',
    ` * Legal action types for \`ctx.act(type, params)\` in \`${spec.family}\`:`,
    ...actionDocLines,
    ' */',
    `type ActionType = ${actionUnion};`,
    '',
    'interface ActionProposal {',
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
    ...extraActionParamLines,
    '  [k: string]: any;',
    '}',
    '',
    'interface DelegationChoice {',
    '  option: string;',
    '  confidence: number;',
    '  rationale?: string;',
    '}',
    '',
    `/** Exact resource keys for \`${spec.family}\` (no index signature: typos are compile-time errors). */`,
    resourcesIface,
    '',
    nodeIface,
    '',
    unitIface,
    '',
    visibleEnemyIface,
    '',
    visibleAllyIface,
    '',
    eventIface,
    '',
    extraIface,
    '',
    'interface MailboxMessage {',
    '  from: string;',
    '  text: string;',
    '  tick: number;',
    '  kind?: string;',
    '  [k: string]: any;',
    '}',
    '',
    '/** Preserves strict property checking through defensive `obj || {}` guards under strictNullChecks:false. */',
    'type DeepPartial<T> = 0 extends (1 & T)',
    '  ? T',
    '  : T extends (...args: any[]) => any',
    '    ? T',
    '    : T extends ReadonlyArray<infer U>',
    '      ? Array<DeepPartial<U>>',
    '      : T extends object',
    '        ? { [K in keyof T]?: DeepPartial<T[K]> }',
    '        : T;',
    '',
    'interface SharedDoctrineLib {',
    "  phase(tick: number, maxTicks: number): 'early' | 'mid' | 'late';",
    "  phase(ctx: FactionCtx): 'early' | 'mid' | 'late';",
    '  trackFog(ctx?: FactionCtx, ...args: any[]): Record<string, any>;',
    '  rankTargets<T = any>(items: T[], scorer?: (item: T, index: number) => number, limit?: number): T[];',
    '  profileRivals(ctx?: FactionCtx, ...args: any[]): Record<string, any>;',
    '  safeAct(ctxOrType: any, ...args: any[]): any;',
    '  compactEvidence(obj?: Record<string, any> | null, ...args: any[]): Record<string, any>;',
    '  chooseDiverseAction(candidates: string[], state?: Record<string, any>, ...args: any[]): string;',
    '  shortestPath(graph: Record<string, Array<string | { to: string; weight?: number }> | Record<string, number>>, start: string, goal?: string): { distance: number; path: string[]; distMap: Record<string, number> };',
    '  bayesianUpdate(prior: Record<string, number>, likelihoods: Record<string, number>): Record<string, number>;',
    '  solveKnapsack<T extends { id?: string; weight: number; value: number }>(items: T[], capacity: number): { value: number; weight: number; selected: T[] };',
    '  solveIntercept2D(pos: { x: number; y: number }, targetPos: { x: number; y: number }, targetVel: { vx: number; vy: number }, maxSpeed: number, maxTime?: number): { interceptX: number; interceptY: number; time: number; dirX: number; dirY: number };',
    '  minimaxSelect<M, S>(moves: M[], applyMove: (move: M) => S, evalState: (state: S) => number, oppMoves?: (state: S) => S[]): { move: M | null; score: number };',
    '  [k: string]: any;',
    '}',
    '',
    'interface FactionCtx {',
    '  tick: number;',
    '  maxTicks: number;',
    '  worldId: string;',
    '  family: string;',
    '  factionId: string;',
    '  personality: string;',
    '  objective: string;',
    '  resources: DeepPartial<EngineResources>;',
    '  units: Array<DeepPartial<EngineUnit>>;',
    '  nodes: Array<DeepPartial<EngineNode>>;',
    '  visibleEnemies: Array<DeepPartial<EngineVisibleEnemy>>;',
    '  visibleAllies: Array<DeepPartial<EngineVisibleAlly>>;',
    '  mailbox: MailboxMessage[];',
    '  events: Array<DeepPartial<EngineEvent>>;',
    '  score: number;',
    '  directives: Record<string, string>;',
    '  extra: DeepPartial<EngineExtra>;',
    '  state: Record<string, any>;',
    '  teamNotes: Record<string, any>;',
    '  note(key: string, value: any): void;',
    '  lib: SharedDoctrineLib;',
    "  act<T extends string>(type: T & ([T] extends [ActionType] ? unknown : [string] extends [T] ? unknown : ActionType), params?: Omit<ActionProposal, 'type'>): ActionProposal;",
    '  send(toFactionId: string, text: string, kind?: string): ActionProposal;',
    '  delegate(role: WorkerRole, question: string, options: string[], evidence?: Record<string, any> | null): Promise<string>;',
    '}',
    '',
  ].join('\n')

  DTS_CACHE.set(key, dts)
  return dts
}

function getCachedContractSourceFile(key, dts) {
  let sf = CONTRACT_SOURCE_FILE_CACHE.get(key)
  if (!sf) {
    sf = ts.createSourceFile('/contract.d.ts', dts, ts.ScriptTarget.ES2022, true)
    CONTRACT_SOURCE_FILE_CACHE.set(key, sf)
  }
  return sf
}

/**
 * Type-check a faction `doctrine.ts` body against the engine's strict per-engine `.d.ts` contract.
 * Uses `strictNullChecks: false` so optional field checks stay ergonomic while strictly catching
 * invalid action names, invalid worker roles, and misspelled resource/node/unit/extra properties.
 *
 * @param {string} doctrine - Body of `async function planTurn(ctx: FactionCtx)`.
 * @param {object} engine - Registered engine family module.
 * @param {object} [worldSpec] - Optional WorldSpec.
 * @param {object} [opts] - Optional `{ limit }` diagnostic cap (default 10).
 * @returns {string[]} Empty array on success, or human-readable TypeScript diagnostic messages.
 */
/**
 * Normalize standard TypeScript module-style doctrines (`import type ... from './types'`,
 * `export default [async] function (ctx) { ... }`, `export [async] function doctrine|planTurn|act(ctx)`)
 * into a bare `planTurn(ctx)` body so BOTH bare function-body doctrines and standard ES/TS module
 * idioms strictly type-check against `types.d.ts` and execute natively in `harness.mjs`.
 */
export function normalizeDoctrineSource(rawSource) {
  const src = String(rawSource ?? '')
  if (!/\b(?:import|export)\b/.test(src)) return src

  const sf = ts.createSourceFile('/doctrine_norm.ts', src, ts.ScriptTarget.ES2022, true)
  const edits = []
  let hasDefaultExport = false
  let namedEntry = null
  const ENTRY_NAMES = new Set(['planTurn', 'doctrine', 'act', 'decide', 'runTurn', 'step'])

  for (const stmt of sf.statements) {
    // Strip `import type ...` or `import ... from './types'` (all contract types are ambient)
    if (ts.isImportDeclaration(stmt)) {
      const modText = ts.isStringLiteral(stmt.moduleSpecifier) ? stmt.moduleSpecifier.text : ''
      const isTypeOnly = Boolean(stmt.importClause?.isTypeOnly)
      if (isTypeOnly || /^\.\/types(?:\.(?:d\.)?ts|js)?$/.test(modText)) {
        edits.push({ start: stmt.getStart(sf), end: stmt.end, text: '' })
        continue
      }
    }

    // Handle `export default <expr>;` (ExportAssignment)
    if (ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
      const start = stmt.getStart(sf)
      const exprStart = stmt.expression.getStart(sf)
      edits.push({ start, end: exprStart, text: 'const __nl_default_doctrine = ' })
      hasDefaultExport = true
      continue
    }

    // Handle `export default [async] function [name](...) { ... }` or `export [async] function name(...)`
    const mods = ts.canHaveModifiers(stmt) ? ts.getModifiers(stmt) : undefined
    if (mods && mods.length > 0) {
      const expMod = mods.find((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      const defMod = mods.find((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
      if (expMod && defMod) {
        const start = expMod.getStart(sf)
        const afterDef = defMod.end
        edits.push({ start, end: afterDef, text: 'const __nl_default_doctrine =' })
        hasDefaultExport = true
      } else if (expMod) {
        edits.push({ start: expMod.getStart(sf), end: expMod.end, text: '' })
        if (ts.isFunctionDeclaration(stmt) && stmt.name && ENTRY_NAMES.has(stmt.name.text)) {
          namedEntry = stmt.name.text
        } else if (ts.isVariableStatement(stmt)) {
          for (const decl of stmt.declarationList.declarations) {
            if (ts.isIdentifier(decl.name) && ENTRY_NAMES.has(decl.name.text)) {
              namedEntry = decl.name.text
            }
          }
        }
      }
    }
  }

  if (edits.length === 0) return src
  // Apply source edits in reverse offset order to preserve indices
  edits.sort((a, b) => b.start - a.start)
  let out = src
  for (const e of edits) {
    out = out.slice(0, e.start) + e.text + out.slice(e.end)
  }

  if (hasDefaultExport) {
    return `${out}\nreturn await __nl_default_doctrine(ctx);\n`
  }
  if (namedEntry) {
    return `${out}\nreturn await ${namedEntry}(ctx);\n`
  }
  return out
}

export function checkTypedDoctrine(doctrine, engine, worldSpec = null, { limit = 10 } = {}) {
  const key = cacheKeyFor(engine, worldSpec)
  const contractDts = buildEngineContractDts(engine, worldSpec)
  const contractSf = getCachedContractSourceFile(key, contractDts)

  const head = 'async function planTurn(ctx: FactionCtx): Promise<ActionProposal[] | ActionProposal | void> {\n'
  const normalizedBody = normalizeDoctrineSource(doctrine)
  const routineText = `${head}${normalizedBody}\n}\nexport {}\n`
  const routineSf = ts.createSourceFile('/routine.ts', routineText, ts.ScriptTarget.ES2022, true)

  const host = {
    getSourceFile: (path) => {
      if (path === '/contract.d.ts') return contractSf
      if (path === '/routine.ts') return routineSf
      if (path.startsWith(libDir) || path.startsWith('lib.')) {
        return getLibSourceFile(path.split('/').at(-1))
      }
      return undefined
    },
    getDefaultLibFileName: () => join(libDir, 'lib.es2022.d.ts'),
    writeFile: () => {},
    getCurrentDirectory: () => '/',
    getDirectories: () => [],
    fileExists: (path) =>
      path === '/contract.d.ts' ||
      path === '/routine.ts' ||
      (path.startsWith(libDir) && /\/lib\.[\w.]+\.d\.ts$/.test(path) && existsSync(path)),
    readFile: (path) => {
      if (path === '/contract.d.ts') return contractDts
      if (path === '/routine.ts') return routineText
      if (path.startsWith(libDir) && existsSync(path)) return readFileSync(path, 'utf8')
      return undefined
    },
    getCanonicalFileName: (f) => f,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
  }

  const program = ts.createProgram(['/contract.d.ts', '/routine.ts'], TS_COMPILER_OPTIONS, host)
  const diagnostics = [...program.getSyntacticDiagnostics(), ...program.getSemanticDiagnostics()]
  const problems = []
  const routineLines = routineText.split('\n')

  for (const d of diagnostics) {
    const message = ts.flattenDiagnosticMessageText(d.messageText, ' ')
    if (d.file?.fileName === '/routine.ts' && d.start !== undefined) {
      const line = d.file.getLineAndCharacterOfPosition(d.start).line
      const text = routineLines[line]?.trim() ?? ''
      problems.push(`Line ${Math.max(1, line)}: ${message}${text ? ` (in \`${text.slice(0, 80)}\`)` : ''}`)
    } else if (d.file?.fileName === '/contract.d.ts' && d.start !== undefined) {
      const line = d.file.getLineAndCharacterOfPosition(d.start).line + 1
      problems.push(`Contract line ${line}: ${message}`)
    } else {
      problems.push(message)
    }
    if (problems.length >= limit) break
  }

  return problems
}
