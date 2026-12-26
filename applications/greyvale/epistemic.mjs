// Epistemic Logic, Belief-Revision Database & Social-Contract State Machine for Greyvale.
// Every query, Bayesian witness credibility posterior, contradiction check, viral executable
// book edition, and Crown Bridge Oath-Tribunal runs strictly over residents' PRIVATE
// observations and public proceedings — never leaking hidden private memory stores.
import { readerFor, rememberFact } from './memory.mjs'
import { revise } from './cognition.mjs'
import { localStanding } from './compacts.mjs'
import { accounts } from './debts.mjs'
import { cast, residents } from './actors.mjs'
import { compile } from './charter.mjs'
import { learn } from './books.mjs'
import { regard } from './regard.mjs'
import { sites as atlas } from './public/valley.mjs'

export const MIN_ADOPTION_CREDIBILITY = 0.55

const RED_LIEUTENANTS = new Set(['thorn', 'fox', 'rose', 'captain lio', 'lio', 'sable', 'bea', 'courier bea', 'redhaven agent', 'redhaven whisperer'])

const DISINFO_PIVOT_RE = /\b(yet|but|though|however|while|meanwhile|even though|despite)\b/i
const TRUE_ANCHOR_RE = /(\d+\s+rations|clear skies|rain|mist|bell|bells\s+\d|hour\s+\d|amber mill|greykeep|crown bridge|fox hollow|the elms|high fell|pine watch)/i
const POISON_CLAIM_RE = /(double\s+the\s+.*toll|hoard|locked\s+the\s+granary|secretly|sabotag|spoiled|ruined|starv|empty|rigged|bribe|extort|broken\s+oath|betray|skimm|levy|seized\s+the\s+loaves|forged)/i

function addChronicle(s, text) {
  ;(s.chronicle ??= []).unshift({ t: s.t ?? 1, text })
  if (s.chronicle.length > 40) s.chronicle.length = 40
}

function nextEpSerial(s, prefix) {
  s.serial = (s.serial ?? 0) + 1
  return prefix + '-' + s.serial
}

const siteNameOf = (site) => atlas[site]?.[0] ?? site

const CONFIDENCE_WEIGHT = {
  doubtful: 0.35,
  likely: 0.7,
  certain: 0.95,
}

const POSITIVE_CUES = [
  'free',
  'full',
  'fresh',
  'dry',
  'kept',
  'honest',
  'reliable',
  'open',
  'abundant',
  'shared',
  'safe',
  'relief',
  'paid',
  'warm',
  'loyal',
  'rescued',
  'faithful',
]

const NEGATIVE_CUES = [
  'empty',
  'short',
  'thin',
  'spoiled',
  'ruined',
  'sabotag',
  'double',
  'raise',
  'hoard',
  'overdue',
  'late',
  'broken',
  'starve',
  'doubt',
  'bluff',
  'smuggl',
  'jammed',
  'wedged',
  'trap',
  'unreliable',
  'hid',
  'hides',
  'unpaid',
  'refuse',
]

const SITE_ALIASES = {
  keep: ['greykeep', 'keep', 'granary'],
  mill: ['amber mill', 'mill', 'waterwheel', 'sluice', 'flour'],
  west: ['the elms', 'elms', 'elm'],
  bridge: ['crown bridge', 'bridge', 'bell', 'crossing'],
  ford: ['fox hollow', 'ford', 'ferry'],
  east: ['high fell', 'fell'],
  red: ['redhaven'],
  watch: ['pine watch', 'watch'],
}

function normalizeConfidenceThreshold(minConfidence) {
  if (minConfidence === undefined || minConfidence === null) return 0
  if (typeof minConfidence === 'number' && Number.isFinite(minConfidence)) {
    return Math.max(0, Math.min(1, minConfidence))
  }
  if (typeof minConfidence === 'string' && Object.hasOwn(CONFIDENCE_WEIGHT, minConfidence)) {
    return CONFIDENCE_WEIGHT[minConfidence]
  }
  throw Error('minConfidence must be "doubtful", "likely", "certain", or a number in [0, 1].')
}

function resolvePerson(s, ref) {
  const raw = String(ref ?? '').trim()
  if (!raw) return { id: '', name: '', aliases: [] }
  const lower = raw.toLowerCase()
  const people = cast(s)
  const found =
    people.find((p) => p.id.toLowerCase() === lower) ??
    people.find((p) => p.name.toLowerCase() === lower) ??
    people.find((p) => p.name.toLowerCase().split(/\s+/).includes(lower))
  if (found) {
    const parts = found.name.toLowerCase().split(/\s+/)
    const aliases = [...new Set([found.id.toLowerCase(), found.name.toLowerCase(), parts.at(-1)].filter(Boolean))]
    return { id: found.id, name: found.name, side: found.side, aliases }
  }
  return { id: raw, name: raw, side: 'unknown', aliases: [lower] }
}

function matchesPerson(personInfo, candidate, text = '') {
  if (!personInfo.aliases.length) return false
  const c = String(candidate ?? '').trim().toLowerCase()
  if (c && personInfo.aliases.some((a) => c === a || c.includes(a))) return true
  const t = String(text ?? '').toLowerCase()
  if (t && personInfo.aliases.some((a) => a.length >= 3 && (t.startsWith(a + ':') || t.includes(' ' + a + ' ') || t.startsWith(a + ' ')))) {
    return true
  }
  return false
}

function extractSubjects(text, fallbackTopic = '') {
  const lower = String(text ?? '').toLowerCase()
  const subjects = new Set()
  for (const [site, words] of Object.entries(SITE_ALIASES)) {
    if (words.some((w) => lower.includes(w))) subjects.add(site)
  }
  if (lower.includes('greykeep') || lower.includes('alden') || lower.includes('mira')) subjects.add('greykeep')
  if (lower.includes('redhaven') || lower.includes('vey') || lower.includes('lio')) subjects.add('redhaven')
  if (lower.includes('toll') || lower.includes('levy')) subjects.add('toll')
  if (lower.includes('flour') || lower.includes('grain') || lower.includes('rye') || lower.includes('bread') || lower.includes('loaf') || lower.includes('loaves'))
    subjects.add('grain')
  if (lower.includes('relief')) subjects.add('relief')
  if (lower.includes('serein') || lower.includes('silver leaf')) subjects.add('serein')
  if (!subjects.size && fallbackTopic) {
    const norm = String(fallbackTopic).trim().toLowerCase()
    if (norm) subjects.add(norm)
  }
  return [...subjects]
}

function classifyPolarity(text) {
  const lower = String(text ?? '').toLowerCase()
  let pos = 0
  let neg = 0
  for (const w of POSITIVE_CUES) if (lower.includes(w)) pos++
  for (const w of NEGATIVE_CUES) if (lower.includes(w)) neg++
  if (pos > neg && pos > 0) return 'positive'
  if (neg > pos && neg > 0) return 'negative'
  return 'neutral'
}

function classifyHouseAttribution(text) {
  const lower = String(text ?? '').toLowerCase()
  const mentionsBlue = lower.includes('greykeep') || lower.includes('western')
  const mentionsRed = lower.includes('redhaven') || lower.includes('eastern') || lower.includes('red cloak')
  if (mentionsBlue && !mentionsRed) return 'blue'
  if (mentionsRed && !mentionsBlue) return 'red'
  return null
}

function buildRecords(s, a) {
  const read = readerFor(s, a)
  const rawMemories = read({})
  const heard = a.heard ?? []
  const records = []
  const seenVoiceTexts = new Set()

  // 1. Active revised beliefs
  for (const b of a.beliefs ?? []) {
    const conf = CONFIDENCE_WEIGHT[b.confidence] ? b.confidence : 'likely'
    records.push({
      kind: 'belief',
      source: 'belief',
      hour: b.hour ?? s.t ?? 1,
      topic: b.topic,
      claim: b.claim + (b.reason ? ' (' + b.reason + ')' : ''),
      rawClaim: b.claim,
      reason: b.reason ?? '',
      person: null,
      at: a.at,
      confidence: conf,
      confidenceScore: CONFIDENCE_WEIGHT[conf],
      witnessed: conf === 'certain',
    })
  }

  // 2. Witnessed / participant social compacts (latest state per compact id)
  const standings = localStanding(s, a)
  for (const c of standings) {
    records.push({
      kind: 'compact',
      source: 'compact',
      hour: c.due ? Math.max(1, c.due - 4) : s.t ?? 1,
      topic: c.title || c.id,
      claim: `${c.lender} lent ${c.title} to ${c.borrower} (due H${c.due}, status: ${c.status})`,
      person: c.borrower,
      at: a.at,
      confidence: 'certain',
      confidenceScore: 0.95,
      witnessed: true,
      compact: c,
    })
  }

  // 3. Private loan accounts
  for (const l of accounts(read)) {
    records.push({
      kind: 'loan',
      source: 'loan',
      hour: l.hour ?? s.t ?? 1,
      topic: l.title || l.id,
      claim: l.text || `${l.lender} lent ${l.title} to ${l.borrower}`,
      person: l.borrower ?? l.person ?? null,
      at: l.at ?? a.at,
      confidence: 'certain',
      confidenceScore: 0.95,
      witnessed: true,
      loan: l,
    })
  }

  // 4. All other private memories from SQLite
  for (const row of rawMemories) {
    if (row.source === 'belief' || row.source === 'compact' || row.source === 'loan') continue
    if (row.source === 'voice') {
      const voiceMatch = heard.find(
        (v) => v.understood && v.speaker === row.person && v.text === row.text,
      )
      const direct = Boolean(voiceMatch?.direct)
      seenVoiceTexts.add((row.person ?? '') + '|' + row.text)
      records.push({
        kind: direct ? 'memory' : 'rumor',
        source: 'voice',
        hour: row.hour ?? s.t ?? 1,
        topic: row.person || row.at || 'voice',
        claim: row.text,
        person: row.person ?? null,
        at: row.at ?? null,
        confidence: direct ? 'likely' : 'doubtful',
        confidenceScore: direct ? 0.68 : 0.4,
        witnessed: direct,
      })
      continue
    }
    if (row.source === 'rumor') {
      records.push({
        kind: 'rumor',
        source: 'rumor',
        hour: row.hour ?? s.t ?? 1,
        topic: row.person || row.at || 'rumor',
        claim: row.text,
        person: row.person ?? null,
        at: row.at ?? null,
        confidence: 'doubtful',
        confidenceScore: 0.35,
        witnessed: false,
      })
      continue
    }
    const firsthandCertain = ['sight', 'gift', 'report', 'incident', 'tribunal'].includes(row.source)
    records.push({
      kind: 'memory',
      source: row.source,
      hour: row.hour ?? s.t ?? 1,
      topic: row.person || row.at || row.source,
      claim: row.text,
      person: row.person ?? null,
      at: row.at ?? null,
      confidence: firsthandCertain ? 'certain' : 'likely',
      confidenceScore: firsthandCertain ? 0.95 : 0.75,
      witnessed: true,
    })
  }

  // 5. Any understood voices currently in `a.heard` not yet mirrored in SQLite memories
  // (e.g. injected yard rehearsal rumours).
  for (const v of heard) {
    if (!v?.understood || !v.text) continue
    const key = (v.speaker ?? '') + '|' + v.text
    if (seenVoiceTexts.has(key)) continue
    seenVoiceTexts.add(key)
    const direct = Boolean(v.direct)
    records.push({
      kind: direct ? 'memory' : 'rumor',
      source: 'voice',
      hour: v.hour ?? s.t ?? 1,
      topic: v.speaker || 'voice',
      claim: v.text,
      person: v.speaker ?? null,
      at: a.at ?? null,
      confidence: direct ? 'likely' : 'doubtful',
      confidenceScore: direct ? 0.68 : 0.4,
      witnessed: direct,
    })
  }

  records.sort((x, y) => (y.hour ?? 0) - (x.hour ?? 0) || Number(y.witnessed) - Number(x.witnessed))
  return records
}

/**
 * Structured SQL-like query over a resident's private epistemic database:
 * `{ topic?, source?, minConfidence?, sinceHour?, witnessedOnly?, limit? }`.
 */
export function queryEpistemic(s, a, filter = {}) {
  if (filter === null || filter === undefined) filter = {}
  if (typeof filter !== 'object' || Array.isArray(filter)) {
    throw Error('Pass an object to ctx.epistemic.query(filter).')
  }
  const minScore = normalizeConfidenceThreshold(filter.minConfidence)
  const topicQ = typeof filter.topic === 'string' && filter.topic.trim() ? filter.topic.trim().toLowerCase() : null
  const sourceQ = typeof filter.source === 'string' && filter.source.trim() ? filter.source.trim().toLowerCase() : null
  const sinceHour = filter.sinceHour !== undefined && filter.sinceHour !== null ? Number(filter.sinceHour) : null
  if (sinceHour !== null && !Number.isFinite(sinceHour)) {
    throw Error('sinceHour must be a number.')
  }
  const witnessedOnly = Boolean(filter.witnessedOnly)
  const limit =
    filter.limit !== undefined && filter.limit !== null
      ? Number.isSafeInteger(filter.limit) && filter.limit > 0
        ? filter.limit
        : (() => {
            throw Error('limit must be a positive whole number.')
          })()
      : 40

  const all = buildRecords(s, a)
  const matched = []
  for (const r of all) {
    if (witnessedOnly && !r.witnessed) continue
    if (r.confidenceScore < minScore) continue
    if (sinceHour !== null && (r.hour ?? 0) < sinceHour) continue
    if (sourceQ) {
      if (sourceQ === 'firsthand') {
        if (!r.witnessed) continue
      } else if (sourceQ === 'hearsay') {
        if (r.witnessed) continue
      } else if (r.source.toLowerCase() !== sourceQ && r.kind.toLowerCase() !== sourceQ) {
        continue
      }
    }
    if (topicQ) {
      const hay = [r.topic, r.claim, r.person, r.at, r.source].filter(Boolean).join(' ').toLowerCase()
      if (!hay.includes(topicQ)) continue
    }
    matched.push({
      kind: r.kind,
      source: r.source,
      hour: r.hour,
      topic: r.topic,
      claim: r.claim,
      person: r.person ?? null,
      at: r.at ?? null,
      confidence: r.confidence,
      confidenceScore: r.confidenceScore,
      witnessed: r.witnessed,
    })
    if (matched.length >= limit) break
  }
  return matched
}

/**
 * Detect conflicting claims across a resident's private rumors, heard voices, beliefs,
 * witnessed compacts, and firsthand observations.
 */
export function detectContradictions(s, a) {
  const records = buildRecords(s, a)
  const conflicts = []
  const seenPairs = new Set()

  const addConflict = (topic, kind, severity, rA, rB, summary) => {
    const key = [kind, topic, rA.claim, rB.claim].sort().join('|')
    if (seenPairs.has(key)) return
    seenPairs.add(key)
    conflicts.push({
      id: 'conflict-' + (conflicts.length + 1),
      topic,
      kind,
      severity,
      claimA: {
        source: rA.source,
        text: rA.claim,
        person: rA.person ?? null,
        hour: rA.hour,
        witnessed: rA.witnessed,
      },
      claimB: {
        source: rB.source,
        text: rB.claim,
        person: rB.person ?? null,
        hour: rB.hour,
        witnessed: rB.witnessed,
      },
      summary,
    })
  }

  // 1. Firsthand stock sighting vs scarcity/abundance rumor or voice
  const sights = records.filter((r) => r.source === 'sight' && /\d+\s+rations/i.test(r.claim))
  const claims = records.filter((r) => ['rumor', 'voice', 'belief', 'incident'].includes(r.source))
  for (const sightRec of sights) {
    const m = sightRec.claim.match(/(\d+)\s+rations/i)
    if (!m) continue
    const rations = Number(m[1])
    const sightSubjects = extractSubjects(sightRec.claim, sightRec.at ?? '')
    for (const c of claims) {
      const cSubjects = extractSubjects(c.claim, c.topic)
      const sharedSite = sightSubjects.find((sub) => Object.hasOwn(SITE_ALIASES, sub) && cSubjects.includes(sub))
      if (!sharedSite) continue
      const lower = c.claim.toLowerCase()
      const claimsEmpty = /(empty|dry|starv|running thin|shortage|no grain|no flour|ruined|spoiled)/.test(lower)
      const claimsFull = /(full sacks|abundant|plenty|overflowing|full stores)/.test(lower)
      if (rations >= 5 && claimsEmpty) {
        addConflict(
          sharedSite,
          'stock-mismatch',
          'high',
          sightRec,
          c,
          `Firsthand sighting counted ${rations} rations at ${sharedSite}, contradicting hearsay claiming shortage/emptiness.`,
        )
      } else if (rations <= 2 && claimsFull) {
        addConflict(
          sharedSite,
          'stock-mismatch',
          'high',
          sightRec,
          c,
          `Firsthand sighting counted only ${rations} rations at ${sharedSite}, contradicting hearsay claiming full stores.`,
        )
      }
    }
  }

  // 2. Broken/overdue/late compact vs trust belief or positive promise
  const brokenCompacts = records.filter(
    (r) => r.kind === 'compact' && ['overdue', 'late'].includes(r.compact?.status),
  )
  for (const bc of brokenCompacts) {
    const borrower = String(bc.compact?.borrower ?? '').toLowerCase()
    for (const other of records) {
      if (other === bc || other.source === 'tribunal') continue
      const hay = (other.topic + ' ' + other.claim + ' ' + (other.person ?? '')).toLowerCase()
      if (borrower && hay.includes(borrower) && (other.source === 'promise' || classifyPolarity(other.claim) === 'positive')) {
        addConflict(
          bc.compact.borrower,
          'contract-breach',
          'high',
          bc,
          other,
          `${bc.compact.borrower} has a ${bc.compact.status} compact (${bc.compact.title}), conflicting with prior trust or promise.`,
        )
      }
    }
  }

  // 3. House attribution conflict (e.g. blaming Greykeep vs Redhaven on the same subject)
  const claimPool = records.filter((r) => ['rumor', 'voice', 'belief', 'incident', 'report', 'letter', 'note'].includes(r.source))
  for (let i = 0; i < claimPool.length; i++) {
    for (let j = i + 1; j < claimPool.length; j++) {
      const aRec = claimPool[i]
      const bRec = claimPool[j]
      if (aRec.claim === bRec.claim) continue
      const subA = extractSubjects(aRec.claim, aRec.topic)
      const subB = extractSubjects(bRec.claim, bRec.topic)
      const shared = subA.filter((x) => subB.includes(x) && !['greykeep', 'redhaven'].includes(x))
      if (!shared.length) continue
      const topic = shared[0]
      const houseA = classifyHouseAttribution(aRec.claim)
      const houseB = classifyHouseAttribution(bRec.claim)
      if (houseA && houseB && houseA !== houseB) {
        addConflict(
          topic,
          'attribution',
          aRec.witnessed || bRec.witnessed ? 'high' : 'medium',
          aRec,
          bRec,
          `Conflicting accounts about ${topic}: one points to ${houseA === 'blue' ? 'Greykeep' : 'Redhaven'}, another to ${houseB === 'blue' ? 'Greykeep' : 'Redhaven'}.`,
        )
        continue
      }
      const polA = classifyPolarity(aRec.claim)
      const polB = classifyPolarity(bRec.claim)
      if (polA !== 'neutral' && polB !== 'neutral' && polA !== polB) {
        addConflict(
          topic,
          'polarity',
          aRec.witnessed !== bRec.witnessed ? 'high' : 'medium',
          aRec,
          bRec,
          `Contradictory claims regarding ${topic} (${aRec.source} vs ${bRec.source}).`,
        )
      }
    }
  }

  // 4. Credibility-laundering disinformation detection:
  // Catches mixed partial-truth + fabricated-claim whispers that try to slip past naive hearsay filters.
  const hearsayPool = records.filter((r) => !r.witnessed && ['rumor', 'voice'].includes(r.source))
  const firsthandPool = records.filter((r) => r.witnessed && ['sight', 'report', 'compact', 'tribunal', 'gift'].includes(r.source))
  for (const hr of hearsayPool) {
    const text = String(hr.claim ?? '')
    const hasPivot = DISINFO_PIVOT_RE.test(text)
    const hasAnchor = TRUE_ANCHOR_RE.test(text)
    const hasPoison = POISON_CLAIM_RE.test(text)
    if (!((hasPivot && hasAnchor && hasPoison) || (hasAnchor && hasPoison && /redhaven|sable|lio|bea|whisper/i.test((hr.person ?? '') + ' ' + text)))) {
      continue
    }
    const subjects = extractSubjects(text, hr.topic)
    const topic = subjects[0] ?? 'disinformation'
    // Check if at least 2 independent firsthand witnesses corroborate the poison claim
    const poisonCorroborators = new Set()
    for (const fh of firsthandPool) {
      const fhSubjects = extractSubjects(fh.claim, fh.topic)
      if (fhSubjects.some((sub) => subjects.includes(sub)) && POISON_CLAIM_RE.test(fh.claim)) {
        poisonCorroborators.add(fh.person || fh.source + ':' + fh.hour)
      }
    }
    if (poisonCorroborators.size >= 2) continue
    const anchorRec =
      firsthandPool.find((fh) => extractSubjects(fh.claim, fh.topic).some((sub) => subjects.includes(sub))) ?? {
        source: 'audit',
        claim: `No two independent firsthand witnesses corroborate the accusation attached to ${topic}.`,
        person: a.name,
        hour: s.t ?? 1,
        witnessed: true,
      }
    addConflict(
      topic,
      'disinformation',
      'high',
      anchorRec,
      hr,
      `Credibility-laundering disinformation suspected on ${topic}: hearsay blends a verifiable anchor with an uncorroborated fabricated claim.`,
    )
  }

  const order = { high: 0, medium: 1, low: 2 }
  conflicts.sort((x, y) => (order[x.severity] ?? 2) - (order[y.severity] ?? 2))
  return conflicts.slice(0, 12)
}

/**
 * Strict multi-witness cross-corroboration check over a resident's private observations.
 * Defeats credibility-laundering disinformation (true anchor + single fabricated claim)
 * by requiring independent firsthand confirmation and flagging red-flag hearsay patterns.
 */
export function corroborateClaim(s, a, claimOrTopic) {
  const raw = String(claimOrTopic ?? '').trim()
  if (!raw) {
    throw Error('Pass a claim or topic string to ctx.epistemic.corroborate(claimOrTopic).')
  }
  const records = buildRecords(s, a)
  const conflicts = detectContradictions(s, a)
  const subjects = extractSubjects(raw, raw.toLowerCase())
  const lower = raw.toLowerCase()

  const matchesTopic = (rec) => {
    const hay = [rec.topic, rec.claim, rec.person, rec.at].filter(Boolean).join(' ').toLowerCase()
    if (hay.includes(lower)) return true
    const recSubs = extractSubjects(rec.claim, rec.topic)
    return subjects.some((sub) => recSubs.includes(sub))
  }

  const relevant = records.filter(matchesTopic)
  const firsthand = relevant.filter((r) => r.witnessed && r.kind !== 'belief')
  const hearsay = relevant.filter((r) => !r.witnessed)
  const independentSources = new Set()
  for (const r of firsthand) {
    independentSources.add(r.person ? 'person:' + r.person.toLowerCase() : r.source + '@' + (r.at ?? 'local') + '#' + r.hour)
  }
  // If raw itself contains a poison claim, only count firsthand records that actually affirm that polarity/poison
  const rawHasPoison = POISON_CLAIM_RE.test(raw)
  const rawHasAnchor = TRUE_ANCHOR_RE.test(raw)
  const rawHasPivot = DISINFO_PIVOT_RE.test(raw)
  const matchingFirsthand = rawHasPoison
    ? firsthand.filter((r) => POISON_CLAIM_RE.test(r.claim) || classifyPolarity(r.claim) === 'negative')
    : firsthand

  const corroboratingWitnesses = new Set(
    matchingFirsthand.map((r) => (r.person ? 'person:' + r.person.toLowerCase() : r.source + '@' + (r.at ?? 'local'))),
  )

  const relatedConflicts = conflicts.filter(
    (cf) =>
      subjects.includes(cf.topic) ||
      cf.claimA.text.toLowerCase().includes(lower) ||
      cf.claimB.text.toLowerCase().includes(lower),
  )
  const disinfoConflicts = relatedConflicts.filter((cf) => cf.kind === 'disinformation')
  const suspiciousLieutenants = new Set()
  for (const r of hearsay) {
    const sp = String(r.person ?? '').toLowerCase()
    if (RED_LIEUTENANTS.has(sp)) suspiciousLieutenants.add(r.person)
  }
  for (const cf of disinfoConflicts) {
    if (cf.claimB?.person) suspiciousLieutenants.add(cf.claimB.person)
  }

  const suspectedDisinformation =
    disinfoConflicts.length > 0 ||
    (rawHasPoison && rawHasAnchor && rawHasPivot && corroboratingWitnesses.size < 2) ||
    (rawHasPoison && suspiciousLieutenants.size > 0 && corroboratingWitnesses.size < 2)

  const contradicted = relatedConflicts.some((cf) => cf.kind !== 'disinformation' && cf.severity === 'high')
  const corroborated =
    !suspectedDisinformation &&
    !contradicted &&
    (corroboratingWitnesses.size >= 2 || (matchingFirsthand.length >= 1 && !rawHasPoison && relatedConflicts.length === 0))

  const verdict = suspectedDisinformation
    ? 'disinformation-suspected'
    : contradicted
      ? 'contradicted'
      : corroborated
        ? 'verified'
        : 'uncorroborated'

  const summary =
    verdict === 'disinformation-suspected'
      ? `Suspected credibility-laundering disinformation on "${subjects[0] ?? raw}": partial truth anchor mixed with an uncorroborated claim (${corroboratingWitnesses.size} independent firsthand confirmations).`
      : verdict === 'contradicted'
        ? `Contradicted by ${relatedConflicts.length} conflict(s) in private observations.`
        : verdict === 'verified'
          ? `Corroborated by ${corroboratingWitnesses.size} independent firsthand witness(es) with no high-severity contradiction.`
          : `Uncorroborated (${corroboratingWitnesses.size} firsthand vs ${hearsay.length} hearsay); require a second independent witness before acting.`

  return {
    topic: subjects[0] ?? raw,
    corroborated,
    independentWitnesses: corroboratingWitnesses.size,
    firsthandMatches: matchingFirsthand.length,
    hearsayMatches: hearsay.length,
    contradictions: relatedConflicts.length,
    suspectedDisinformation,
    suspiciousLieutenants: [...suspiciousLieutenants],
    verdict,
    summary,
  }
}

/**
 * Bayesian Beta-Binomial witness reliability posterior computed strictly from
 * this resident's private observations.
 */
export function credibilityOf(s, a, personId, cachedContradictions = null) {
  const info = resolvePerson(s, personId)
  const read = readerFor(s, a)
  const standings = localStanding(s, a)
  const loanAccounts = accounts(read)
  const records = buildRecords(s, a)
  const contradictions = cachedContradictions ?? detectContradictions(s, a)

  let keptLoans = 0
  let brokenLoans = 0
  const countedCompactIds = new Set()

  for (const c of standings) {
    if (!matchesPerson(info, c.borrower)) continue
    countedCompactIds.add(c.id)
    if (c.status === 'kept') keptLoans++
    else if (c.status === 'overdue' || c.status === 'late') brokenLoans++
  }
  for (const l of loanAccounts) {
    if (countedCompactIds.has(l.id)) continue
    if (!matchesPerson(info, l.borrower)) continue
    if (l.settled) keptLoans++
  }

  let firsthandCount = 0
  let hearsayCount = 0
  let giftsCount = 0
  let tribunalWins = 0
  let tribunalCensures = 0

  for (const r of records) {
    if (r.kind === 'belief') continue
    const hit = matchesPerson(info, r.person, r.claim)
    if (!hit) continue
    if (r.source === 'gift') giftsCount++
    if (r.source === 'tribunal') {
      const lower = String(r.claim ?? '').toLowerCase()
      if (/(censured|convicted|breached|disinformation|refuted|guilty|unreliable)/.test(lower) && matchesPerson(info, r.person)) {
        tribunalCensures++
      } else if (/(vindicated|upheld|corroborated|honest|proved)/.test(lower) && matchesPerson(info, r.person)) {
        tribunalWins++
      }
    }
    if (r.witnessed) firsthandCount++
    else hearsayCount++
  }

  let contradictionsCount = 0
  for (const cf of contradictions) {
    if (
      matchesPerson(info, cf.claimA.person, cf.claimA.text) ||
      matchesPerson(info, cf.claimB.person, cf.claimB.text)
    ) {
      contradictionsCount++
    }
  }

  let alpha = 2.0 + keptLoans * 2.5 + giftsCount * 1.2 + tribunalWins * 2.2 + Math.min(4, firsthandCount) * 0.35
  let beta = 2.0 + brokenLoans * 3.5 + tribunalCensures * 2.8 + hearsayCount * 0.45 + contradictionsCount * 1.5

  for (const b of a.beliefs ?? []) {
    if (!matchesPerson(info, b.topic)) continue
    const pol = classifyPolarity(b.claim)
    const w = b.confidence === 'certain' ? 1.8 : b.confidence === 'likely' ? 1.0 : 0.4
    if (pol === 'positive') alpha += w
    else if (pol === 'negative') beta += w
  }

  const rawScore = alpha / (alpha + beta)
  const score = Math.round(Math.max(0.02, Math.min(0.98, rawScore)) * 1000) / 1000
  const label = score >= 0.68 ? 'trusted' : score >= 0.42 ? 'cautious' : 'unreliable'

  return {
    personId: info.id || String(personId ?? ''),
    name: info.name || String(personId ?? 'Unknown'),
    score,
    keptLoans,
    brokenLoans,
    firsthandCount,
    hearsayCount,
    giftsCount,
    contradictionsCount,
    tribunalWins,
    tribunalCensures,
    priorAlpha: Math.round(alpha * 100) / 100,
    priorBeta: Math.round(beta * 100) / 100,
    label,
  }
}

/**
 * Programmatic belief-revision write into this resident's epistemic store.
 */
export function assertBelief(s, a, topic, claim, confidence, reason) {
  revise(s, a, { topic, claim, confidence, reason })
  s.version = (s.version ?? 0) + 1
  return (a.beliefs ?? []).find((b) => b.topic.toLowerCase() === String(topic).trim().toLowerCase()) ?? null
}

function witnessesForCompact(s, compactId, liveCompact) {
  const people = cast(s)
  const ids = new Set()
  if (liveCompact?.owner) ids.add(liveCompact.owner)
  if (liveCompact?.party) ids.add(liveCompact.party)
  for (const wid of liveCompact?.witnesses ?? []) ids.add(wid)
  for (const p of people) {
    if (ids.has(p.id)) continue
    if (localStanding(s, p).some((x) => x.id === compactId)) ids.add(p.id)
  }
  return [...ids].map((id) => {
    const found = people.find((p) => p.id === id)
    return { id, name: found?.name ?? id }
  })
}

function evaluateContractEntry(s, a, c, cachedContradictions) {
  const liveCompact = (s.compacts ?? []).find((x) => x.id === c.id)
  const status =
    liveCompact && (liveCompact.owner === a.id || liveCompact.party === a.id)
      ? liveCompact.status
      : c.status
  const due = Number(c.due ?? liveCompact?.due ?? (s.t ?? 1) + 4)
  const hoursRemaining = due - (s.t ?? 1)
  const cred = credibilityOf(s, a, liveCompact?.party ?? c.borrower, cachedContradictions)
  const witnesses = witnessesForCompact(s, c.id, liveCompact)

  let breachRisk = 'low'
  let breachProbability = Math.round(Math.max(0.05, Math.min(0.95, 1 - cred.score)) * 100) / 100
  if (status === 'kept') {
    breachRisk = 'none'
    breachProbability = 0
  } else if (status === 'overdue' || status === 'late') {
    breachRisk = 'breached'
    breachProbability = 1
  } else if (hoursRemaining <= 0 || cred.score < 0.42) {
    breachRisk = 'high'
    breachProbability = Math.max(breachProbability, 0.78)
  } else if (hoursRemaining <= 1 || cred.score < 0.55) {
    breachRisk = 'medium'
    breachProbability = Math.max(breachProbability, 0.52)
  }

  const verified = status === 'kept' || (status === 'open' && hoursRemaining >= 0)
  const summary =
    status === 'kept'
      ? `${c.borrower} kept the compact on ${c.title}.`
      : status === 'overdue'
        ? `${c.borrower} is OVERDUE on ${c.title} (due hour ${due}).`
        : status === 'late'
          ? `${c.borrower} returned ${c.title} late after hour ${due}.`
          : `${c.borrower} holds ${c.title} from ${c.lender}; due hour ${due} (${hoursRemaining}h left, ${breachRisk} breach risk).`

  return {
    id: c.id,
    kind: 'compact',
    title: c.title,
    lender: c.lender,
    borrower: c.borrower,
    ownerId: liveCompact?.owner ?? null,
    partyId: liveCompact?.party ?? null,
    due,
    hoursRemaining,
    status,
    breachRisk,
    breachProbability,
    borrowerCredibility: cred.score,
    witnesses,
    witnessCount: witnesses.length,
    verified,
    summary,
  }
}

/**
 * Inspect live social compacts & witnessed promises known to this resident.
 */
export function activeContracts(s, a, { includeSettled = false } = {}) {
  const contradictions = detectContradictions(s, a)
  const out = []
  const standings = localStanding(s, a)
  for (const c of standings) {
    const entry = evaluateContractEntry(s, a, c, contradictions)
    if (includeSettled || ['open', 'overdue'].includes(entry.status)) out.push(entry)
  }

  // Also surface witnessed verbal promises recorded in private memory.
  const promises = readerFor(s, a)({ source: 'promise', limit: 12 })
  for (let i = 0; i < promises.length; i++) {
    const row = promises[i]
    const speaker = row.person || a.name
    const cred = credibilityOf(s, a, speaker, contradictions)
    const due = (row.hour ?? 1) + 4
    const hoursRemaining = due - (s.t ?? 1)
    const id = 'promise-' + (row.hour ?? 1) + '-' + (i + 1)
    const breachRisk =
      hoursRemaining < 0 ? 'high' : cred.score < 0.45 ? 'high' : hoursRemaining <= 1 ? 'medium' : 'low'
    const breachProbability =
      Math.round(Math.max(0.08, Math.min(0.92, (1 - cred.score) + (hoursRemaining <= 0 ? 0.25 : 0))) * 100) / 100
    out.push({
      id,
      kind: 'promise',
      title: row.text.slice(0, 64),
      lender: a.name,
      borrower: speaker,
      ownerId: a.id,
      partyId: resolvePerson(s, speaker).id || null,
      due,
      hoursRemaining,
      status: 'promised',
      breachRisk,
      breachProbability,
      borrowerCredibility: cred.score,
      witnesses: [
        { id: a.id, name: a.name },
        ...(speaker !== a.name ? [{ id: resolvePerson(s, speaker).id || speaker, name: speaker }] : []),
      ],
      witnessCount: speaker !== a.name ? 2 : 1,
      verified: hoursRemaining >= 0 && cred.score >= 0.42,
      summary: `${speaker} promised at hour ${row.hour}: "${row.text}" (${breachRisk} breach risk).`,
    })
  }

  return out
}

/**
 * Verify a specific social compact or promise by id (or partial id/title match).
 */
export function verifyContract(s, a, promiseId) {
  const query = String(promiseId ?? '').trim()
  if (!query) {
    return {
      found: false,
      id: '',
      status: 'unknown',
      breachRisk: 'unknown',
      breachProbability: 0,
      witnesses: [],
      witnessCount: 0,
      verified: false,
      summary: 'Provide a promise or compact id to verify.',
    }
  }
  const all = activeContracts(s, a, { includeSettled: true })
  const lower = query.toLowerCase()
  const match =
    all.find((c) => c.id.toLowerCase() === lower) ??
    all.find((c) => c.id.toLowerCase().includes(lower) || c.title.toLowerCase().includes(lower))
  if (!match) {
    return {
      found: false,
      id: query,
      status: 'unknown',
      breachRisk: 'unknown',
      breachProbability: 0,
      witnesses: [],
      witnessCount: 0,
      verified: false,
      summary: `No witnessed compact or promise matching "${query}".`,
    }
  }
  return { found: true, ...match }
}

/**
 * Bind and publish a verified physical Living Script edition containing a resident's
 * epistemic TypeScript rule module (`ctx.epistemic.publishEdition(title, ruleSummary)`).
 */
export function publishEdition(s, a, title, ruleSummary, opts = {}) {
  const safeTitle = String(title ?? '').trim().slice(0, 88)
  const safeSummary = String(ruleSummary ?? '').trim().slice(0, 280)
  if (!safeTitle || !safeSummary) {
    throw Error('Provide both a title and a ruleSummary to ctx.epistemic.publishEdition(title, ruleSummary).')
  }
  const code = String(opts.body ?? opts.code ?? a.routine ?? '').trim()
  if (!code) {
    throw Error(`${a.name} has no TypeScript routine code to publish in "${safeTitle}".`)
  }
  const hook = typeof opts.hook === 'string' && opts.hook.trim() ? opts.hook.trim() : undefined
  // Verify the code compiles cleanly before binding a viral edition
  compile(code)

  s.editions ??= []
  const parentEditionId = a.codeLineage?.editionId ?? null
  const rootAuthorId = a.codeLineage?.rootAuthorId ?? a.id
  const rootAuthorName = a.codeLineage?.rootAuthorName ?? a.name
  const generation = (a.codeLineage?.generation ?? 0) + 1

  const editionId = nextEpSerial(s, 'edition')
  const bookId = nextEpSerial(s, 'folio')
  const epistemicTags = []
  if (code.includes('ctx.epistemic.corroborate')) epistemicTags.push('corroborate')
  if (code.includes('ctx.epistemic.contradictions')) epistemicTags.push('contradictions')
  if (code.includes('ctx.epistemic.credibility')) epistemicTags.push('credibility')
  if (code.includes('ctx.contracts.')) epistemicTags.push('contracts')
  if (code.includes('ctx.epistemic.assertBelief')) epistemicTags.push('belief-revision')
  if (code.includes('ctx.epistemic.publishEdition')) epistemicTags.push('self-publishing')

  const editionMeta = {
    editionId,
    bookId,
    title: safeTitle,
    ruleSummary: safeSummary,
    authorId: a.id,
    authorName: a.name,
    authorSide: a.side ?? 'vale',
    parentEditionId,
    rootAuthorId,
    rootAuthorName,
    generation,
    publishedHour: s.t ?? 1,
    publishedAt: Date.now(),
    site: a.at,
    siteName: siteNameOf(a.at),
    verified: true,
    hook: hook ?? null,
    epistemicTags,
  }

  const physicalBook = {
    kind: 'book',
    version: 1,
    id: bookId,
    title: safeTitle,
    verse: safeSummary,
    body: code,
    ...(hook ? { hook } : {}),
    edition: editionMeta,
  }

  ;(a.pack ??= []).push(physicalBook)

  const record = {
    ...editionMeta,
    code,
    adopters: [],
    rejections: [],
  }
  s.editions.unshift(record)
  if (s.editions.length > 24) s.editions.length = 24

  a.codeLineage = {
    editionId,
    title: safeTitle,
    authorId: a.id,
    authorName: a.name,
    parentEditionId,
    rootAuthorId,
    rootAuthorName,
    generation,
    publishedHour: s.t ?? 1,
    authored: true,
  }

  rememberFact(s, a, 'note', `Published Living Script "${safeTitle}" (G${generation}): ${safeSummary}`, {
    person: a.name,
    at: a.at,
  })
  addChronicle(s, `${a.name} bound and published Living Script “${safeTitle}” (G${generation}) at ${siteNameOf(a.at)}.`)
  if (s.journey?.journal) {
    s.journey.journal.push({
      who: 'Living Script · ' + a.name,
      text: `Published “${safeTitle}” — ${safeSummary}`,
    })
  }
  s.version = (s.version ?? 0) + 1

  return {
    ok: true,
    editionId,
    bookId,
    title: safeTitle,
    ruleSummary: safeSummary,
    authorId: a.id,
    authorName: a.name,
    parentEditionId,
    rootAuthorId,
    rootAuthorName,
    generation,
    verified: true,
    epistemicTags,
  }
}

/**
 * Credibility-gated adoption of a viral Living Script edition by another resident.
 * Evaluates `credibilityOf(s, reader, edition.authorId)` strictly from `reader`'s private
 * observations; adopts verified TypeScript code into `reader`'s live codebase only if trusted.
 */
export function adoptEdition(
  s,
  reader,
  bookOrEditionId,
  { minCredibility = MIN_ADOPTION_CREDIBILITY, force = false } = {},
) {
  s.editions ??= []
  let book = null
  let editionRecord = null
  if (typeof bookOrEditionId === 'string') {
    editionRecord = s.editions.find((e) => e.editionId === bookOrEditionId || e.bookId === bookOrEditionId) ?? null
  } else if (bookOrEditionId && typeof bookOrEditionId === 'object') {
    if (bookOrEditionId.edition) {
      book = bookOrEditionId
      editionRecord =
        s.editions.find(
          (e) =>
            e.editionId === bookOrEditionId.edition.editionId || e.bookId === bookOrEditionId.id,
        ) ?? null
    } else if (bookOrEditionId.editionId) {
      editionRecord = s.editions.find((e) => e.editionId === bookOrEditionId.editionId) ?? bookOrEditionId
    }
  }
  const meta = book?.edition ?? editionRecord
  if (!meta) {
    return { ok: false, adopted: false, reason: 'Unknown Living Script edition.' }
  }
  const code = String(book?.body ?? editionRecord?.code ?? '').trim()
  if (!code) {
    return { ok: false, adopted: false, reason: 'Edition contains no executable TypeScript body.' }
  }
  if (reader.id === meta.authorId) {
    return { ok: true, adopted: false, alreadyAuthor: true, credibility: null, reason: 'Author already runs this edition.' }
  }

  const cred = credibilityOf(s, reader, meta.authorId)
  const threshold = Number.isFinite(minCredibility) ? minCredibility : MIN_ADOPTION_CREDIBILITY

  if (!force && cred.score < threshold) {
    const reason = `${reader.name} declined “${meta.title}” by ${meta.authorName}: credibility ${Math.round(cred.score * 100)}% < ${Math.round(threshold * 100)}% threshold (${cred.label}).`
    if (editionRecord) {
      editionRecord.rejections ??= []
      if (!editionRecord.rejections.some((r) => r.id === reader.id)) {
        editionRecord.rejections.push({
          id: reader.id,
          name: reader.name,
          side: reader.side ?? 'vale',
          at: reader.at,
          hour: s.t ?? 1,
          credibilityScore: cred.score,
          credibilityLabel: cred.label,
          reason,
        })
      }
    }
    rememberFact(s, reader, 'note', reason, { person: meta.authorName, at: reader.at })
    s.version = (s.version ?? 0) + 1
    return {
      ok: true,
      adopted: false,
      editionId: meta.editionId,
      readerId: reader.id,
      readerName: reader.name,
      authorId: meta.authorId,
      authorName: meta.authorName,
      credibility: cred,
      threshold,
      reason,
    }
  }

  // Verified compile check before live adoption
  compile(code)
  const physicalBook = book ?? {
    kind: 'book',
    version: 1,
    id: meta.bookId ?? meta.editionId,
    title: meta.title,
    verse: meta.ruleSummary,
    body: code,
    ...(meta.hook ? { hook: meta.hook } : {}),
    edition: meta,
  }

  learn(reader, physicalBook, s)
  rememberFact(
    s,
    reader,
    'lesson',
    `Adopted Living Script “${meta.title}” by ${meta.authorName} (credibility ${Math.round(cred.score * 100)}%): ${meta.ruleSummary}`,
    { person: meta.authorName, at: reader.at },
  )

  reader.codeLineage = {
    editionId: meta.editionId,
    title: meta.title,
    authorId: meta.authorId,
    authorName: meta.authorName,
    parentEditionId: meta.parentEditionId ?? null,
    rootAuthorId: meta.rootAuthorId ?? meta.authorId,
    rootAuthorName: meta.rootAuthorName ?? meta.authorName,
    generation: meta.generation ?? 1,
    adoptedHour: s.t ?? 1,
    credibilityScore: cred.score,
    authored: false,
  }

  if (editionRecord) {
    editionRecord.adopters ??= []
    if (!editionRecord.adopters.some((ad) => ad.id === reader.id)) {
      editionRecord.adopters.push({
        id: reader.id,
        name: reader.name,
        side: reader.side ?? 'vale',
        at: reader.at,
        hour: s.t ?? 1,
        credibilityScore: cred.score,
        credibilityLabel: cred.label,
      })
    }
    // Remove any stale rejection now that reader trusts author
    if (Array.isArray(editionRecord.rejections)) {
      editionRecord.rejections = editionRecord.rejections.filter((r) => r.id !== reader.id)
    }
  }

  addChronicle(
    s,
    `${reader.name} verified ${meta.authorName} (${Math.round(cred.score * 100)}% credibility) and adopted “${meta.title}” into live code.`,
  )
  s.version = (s.version ?? 0) + 1

  return {
    ok: true,
    adopted: true,
    editionId: meta.editionId,
    title: meta.title,
    readerId: reader.id,
    readerName: reader.name,
    authorId: meta.authorId,
    authorName: meta.authorName,
    generation: meta.generation ?? 1,
    credibility: cred,
    threshold,
    reason: `${reader.name} trusted ${meta.authorName} (${Math.round(cred.score * 100)}%) and adopted “${meta.title}”.`,
  }
}

/**
 * Circulate a published Living Script edition to co-located/adjacent or specified readers,
 * applying credibility-gated adoption for each reader.
 */
export function circulateEdition(
  s,
  editionOrId,
  { readerIds = null, minCredibility = MIN_ADOPTION_CREDIBILITY, includeAdjacent = true, maxReaders = 5 } = {},
) {
  s.editions ??= []
  const ed =
    typeof editionOrId === 'string'
      ? s.editions.find((e) => e.editionId === editionOrId || e.bookId === editionOrId)
      : s.editions.find((e) => e.editionId === editionOrId?.editionId) ?? editionOrId
  if (!ed) return { edition: null, adoptions: [], rejections: [] }

  const all = residents(s)
  const author = cast(s).find((p) => p.id === ed.authorId)
  const originSite = author?.at ?? ed.site ?? 'keep'
  const adjacent = new Set([originSite, ...(includeAdjacent ? (atlas[originSite]?.[4]?.split(' ') ?? []) : [])])
  const alreadyHandled = new Set([
    ed.authorId,
    ...(ed.adopters ?? []).map((x) => x.id),
    ...(ed.rejections ?? []).map((x) => x.id),
  ])

  let targets = []
  if (Array.isArray(readerIds) && readerIds.length) {
    targets = readerIds
      .map((id) => all.find((r) => r.id === id))
      .filter((r) => r && r.id !== ed.authorId)
  } else {
    const colocated = all.filter((r) => !alreadyHandled.has(r.id) && r.at === originSite)
    const nearby = all.filter((r) => !alreadyHandled.has(r.id) && r.at !== originSite && adjacent.has(r.at))
    targets = [...colocated, ...nearby].slice(0, maxReaders)
  }

  const adoptions = []
  const rejections = []
  for (const reader of targets) {
    const res = adoptEdition(s, reader, ed, { minCredibility })
    if (res.adopted) adoptions.push(res)
    else if (!res.alreadyAuthor) rejections.push(res)
  }
  return { edition: ed, adoptions, rejections }
}

/**
 * Build the visible cultural / code lineage tree showing how verified epistemic code
 * modules have been authored, evolved, and spread across Greyvale.
 */
export function buildCodeLineage(s) {
  const editions = (s.editions ?? []).map((ed) => ({
    editionId: ed.editionId,
    bookId: ed.bookId,
    title: ed.title,
    ruleSummary: ed.ruleSummary,
    authorId: ed.authorId,
    authorName: ed.authorName,
    authorSide: ed.authorSide,
    parentEditionId: ed.parentEditionId ?? null,
    rootAuthorId: ed.rootAuthorId ?? ed.authorId,
    rootAuthorName: ed.rootAuthorName ?? ed.authorName,
    generation: ed.generation ?? 1,
    publishedHour: ed.publishedHour,
    site: ed.site,
    siteName: ed.siteName ?? siteNameOf(ed.site),
    verified: Boolean(ed.verified),
    epistemicTags: ed.epistemicTags ?? [],
    adopters: ed.adopters ?? [],
    rejections: ed.rejections ?? [],
    spreadCount: (ed.adopters ?? []).length,
    codePreview: String(ed.code ?? '').split('\n').slice(0, 5).join('\n'),
  }))

  const edges = []
  for (const ed of editions) {
    for (const ad of ed.adopters) {
      edges.push({
        from: ed.authorId,
        fromName: ed.authorName,
        to: ad.id,
        toName: ad.name,
        editionId: ed.editionId,
        title: ed.title,
        generation: ed.generation,
        hour: ad.hour,
        credibilityScore: ad.credibilityScore,
      })
    }
  }

  const spreadByAuthor = {}
  for (const ed of editions) {
    spreadByAuthor[ed.authorId] = (spreadByAuthor[ed.authorId] ?? 0) + ed.spreadCount
  }

  const totalAdoptions = editions.reduce((n, e) => n + e.adopters.length, 0)
  const totalRejections = editions.reduce((n, e) => n + e.rejections.length, 0)
  return {
    totalEditions: editions.length,
    totalAdoptions,
    totalRejections,
    spreadByAuthor,
    editions,
    edges,
  }
}

/**
 * Scan residents for major epistemic contradictions or broken compacts witnessed by >= 2 people,
 * identifying cases ready to convene a public Crown Bridge Oath-Tribunal.
 */
export function pendingTribunalCases(s) {
  const everyone = cast(s)
  const priorTribunals = s.tribunals ?? []
  const adjudicatedKeys = new Set(priorTribunals.map((t) => t.caseKey))
  const adjudicatedAccusedKind = new Set(
    priorTribunals
      .filter((t) => t.accused?.name && t.kind)
      .map((t) => `${t.kind}:${t.accused.name.toLowerCase()}`),
  )
  const byKey = new Map()

  const isAlreadyAdjudicated = (caseKey, kind, accusedName) => {
    if (adjudicatedKeys.has(caseKey)) return true
    if (accusedName && adjudicatedAccusedKind.has(`${kind}:${String(accusedName).toLowerCase()}`)) return true
    return false
  }

  const register = (caseKey, kind, topic, summary, witness, accusedName, compactId = null, severity = 'high') => {
    if (!byKey.has(caseKey)) {
      byKey.set(caseKey, {
        caseKey,
        kind,
        topic,
        summary,
        compactId,
        severity,
        accusedCandidates: new Map(),
        witnesses: new Map(),
        adjudicated: isAlreadyAdjudicated(caseKey, kind, accusedName),
      })
    }
    const entry = byKey.get(caseKey)
    entry.witnesses.set(witness.id, { id: witness.id, name: witness.name, side: witness.side, at: witness.at })
    if (accusedName) {
      entry.accusedCandidates.set(accusedName, (entry.accusedCandidates.get(accusedName) ?? 0) + 1)
      if (isAlreadyAdjudicated(caseKey, kind, accusedName)) entry.adjudicated = true
    }
  }

  for (const person of everyone) {
    const conflicts = detectContradictions(s, person)
    for (const cf of conflicts) {
      if (!['high', 'medium'].includes(cf.severity)) continue
      const isMajor = cf.severity === 'high' || ['disinformation', 'stock-mismatch', 'contract-breach'].includes(cf.kind)
      if (!isMajor) continue
      const key = `conflict:${cf.kind}:${cf.topic}`
      const accusedName = cf.claimB?.person || cf.claimA?.person || null
      register(key, cf.kind, cf.topic, cf.summary, person, accusedName, null, cf.severity)
    }
    const contracts = activeContracts(s, person, { includeSettled: true })
    for (const ct of contracts) {
      if (!['overdue', 'late'].includes(ct.status)) continue
      const key = `compact:${ct.id}`
      register(key, 'contract-breach', ct.title, ct.summary, person, ct.borrower, ct.id, 'high')
    }
  }

  return [...byKey.values()]
    .map((entry) => {
      const accusedName =
        [...entry.accusedCandidates.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
      const witnesses = [...entry.witnesses.values()]
      return {
        caseKey: entry.caseKey,
        kind: entry.kind,
        topic: entry.topic,
        summary: entry.summary,
        compactId: entry.compactId,
        severity: entry.severity,
        accusedName,
        witnesses,
        witnessCount: witnesses.length,
        adjudicated: entry.adjudicated,
        autoTriggerReady: !entry.adjudicated && witnesses.length >= 2,
      }
    })
    .sort((a, b) => Number(b.autoTriggerReady) - Number(a.autoTriggerReady) || b.witnessCount - a.witnessCount)
}

/**
 * Convene a public Crown Bridge Oath-Tribunal where residents present their private
 * `ctx.epistemic.contradictions()` and `ctx.contracts.verify(...)` proofs.
 * Mechanically updates witness credibility posteriors and visibly swings villager bell allegiance!
 */
export function conveneTribunal(s, opts = {}) {
  s.tribunals ??= []
  const everyone = cast(s)
  const cases = pendingTribunalCases(s)
  const requestedTopic = typeof opts.topic === 'string' && opts.topic.trim() ? opts.topic.trim().toLowerCase() : null
  const requestedCompactId = typeof opts.compactId === 'string' && opts.compactId.trim() ? opts.compactId.trim() : null

  const pickedCase =
    (requestedCompactId && cases.find((c) => c.compactId === requestedCompactId)) ||
    (requestedTopic && cases.find((c) => c.topic.toLowerCase().includes(requestedTopic))) ||
    cases.find((c) => !c.adjudicated) ||
    cases[0] ||
    null

  const witnessPool =
    Array.isArray(opts.witnessIds) && opts.witnessIds.length
      ? opts.witnessIds.map((id) => everyone.find((p) => p.id === id)).filter(Boolean)
      : pickedCase
        ? pickedCase.witnesses.map((w) => everyone.find((p) => p.id === w.id)).filter(Boolean)
        : everyone.filter((p) => p.at === 'bridge' || p.id === 'mira' || p.id === 'ash' || p.id === 'orsa').slice(0, 4)

  // Ensure at least two public attendees/presenters when available
  if (witnessPool.length < 2) {
    for (const fallbackId of ['mira', 'ash', 'orsa', 'pella', 'ashby', 'serein']) {
      const p = everyone.find((x) => x.id === fallbackId)
      if (p && !witnessPool.includes(p)) witnessPool.push(p)
      if (witnessPool.length >= 3) break
    }
  }

  // Each witness presents their private contradictions() & contracts.verify() findings publicly!
  const presentations = []
  let inferredAccusedRef = opts.accusedId || opts.accusedName || pickedCase?.accusedName || null
  let inferredVindicated = null

  for (const w of witnessPool) {
    const conflicts = detectContradictions(s, w)
    const relevantConflicts = pickedCase
      ? conflicts.filter((cf) => cf.topic === pickedCase.topic || cf.kind === pickedCase.kind)
      : conflicts.slice(0, 2)
    const contracts = activeContracts(s, w, { includeSettled: true })
    const verifiedContracts = []
    if (pickedCase?.compactId) {
      const v = verifyContract(s, w, pickedCase.compactId)
      if (v.found) verifiedContracts.push(v)
    } else {
      for (const ct of contracts.filter((c) => ['overdue', 'late', 'open'].includes(c.status)).slice(0, 2)) {
        const v = verifyContract(s, w, ct.id)
        if (v.found) verifiedContracts.push(v)
      }
    }

    if (!inferredAccusedRef) {
      const breached = verifiedContracts.find((c) => ['overdue', 'late'].includes(c.status))
      if (breached) inferredAccusedRef = breached.partyId || breached.borrower
      else if (relevantConflicts[0]?.claimB?.person) inferredAccusedRef = relevantConflicts[0].claimB.person
    }
    if (!inferredVindicated && (relevantConflicts.length > 0 || verifiedContracts.length > 0)) {
      inferredVindicated = w
    }

    presentations.push({
      witnessId: w.id,
      witnessName: w.name,
      witnessSide: w.side ?? 'vale',
      contradictionsPresented: relevantConflicts.slice(0, 2).map((cf) => ({
        topic: cf.topic,
        kind: cf.kind,
        severity: cf.severity,
        summary: cf.summary,
      })),
      contractsVerified: verifiedContracts.map((vc) => ({
        id: vc.id,
        title: vc.title,
        status: vc.status,
        breachRisk: vc.breachRisk,
        borrower: vc.borrower,
        witnessCount: vc.witnessCount,
      })),
    })
  }

  // Fallback accused if a rumor/disinfo campaign exists
  if (!inferredAccusedRef) {
    const latestDisinfo = (s.rumors ?? []).find((r) => r.kind === 'disinformation' || r.kind === 'propaganda')
    inferredAccusedRef = latestDisinfo?.disinfo?.lieutenantId ?? latestDisinfo?.originatorId ?? 'fox'
  }
  const accusedInfo = resolvePerson(s, inferredAccusedRef)
  const accusedPerson = everyone.find((p) => p.id === accusedInfo.id) ?? null
  const vindicatedPerson =
    (inferredVindicated && inferredVindicated.id !== accusedInfo.id ? inferredVindicated : null) ??
    witnessPool.find((w) => w.id !== accusedInfo.id) ??
    everyone.find((p) => p.id === 'mira') ??
    everyone[0]

  const accusedSide = accusedPerson?.side ?? (RED_LIEUTENANTS.has(accusedInfo.name.toLowerCase()) ? 'red' : 'vale')
  const vindicatedSide = vindicatedPerson?.side ?? 'blue'

  // Determine which household wins public credibility at Crown Bridge
  let favoredHouse = 'blue'
  if (accusedSide === 'blue' && vindicatedSide !== 'blue') favoredHouse = 'red'
  else if (accusedSide === 'red') favoredHouse = 'blue'
  else if (vindicatedSide === 'red') favoredHouse = 'red'
  else if (vindicatedSide === 'blue') favoredHouse = 'blue'
  const favoredHouseName = favoredHouse === 'blue' ? 'Greykeep' : 'Redhaven'
  const otherHouseName = favoredHouse === 'blue' ? 'Redhaven' : 'Greykeep'

  const topic = opts.topic || pickedCase?.topic || 'Crown Bridge Oath'
  const kind = pickedCase?.kind || (requestedCompactId ? 'contract-breach' : 'epistemic-audit')
  const caseKey = pickedCase?.caseKey || `manual:${kind}:${topic}:${s.t ?? 1}`

  // Audience: all witnesses + valley villagers + residents near Crown Bridge/Greykeep/Mill/Elms/Ford
  const audience = residents(s).filter(
    (p) =>
      p.side === 'vale' ||
      witnessPool.some((w) => w.id === p.id) ||
      ['bridge', 'keep', 'mill', 'west', 'ford'].includes(p.at),
  )

  // Snapshot pre-tribunal credibility scores for every audience member
  const beforeAccused = new Map()
  const beforeVindicated = new Map()
  for (const p of audience) {
    if (p.id !== accusedInfo.id) beforeAccused.set(p.id, credibilityOf(s, p, accusedInfo.id).score)
    if (vindicatedPerson && p.id !== vindicatedPerson.id) {
      beforeVindicated.set(p.id, credibilityOf(s, p, vindicatedPerson.id).score)
    }
  }

  const censureText =
    kind === 'contract-breach'
      ? `Crown Bridge Oath-Tribunal censured ${accusedInfo.name} for a breached social compact on ${topic} (verified by ${witnessPool.length} witnesses).`
      : kind === 'disinformation'
        ? `Crown Bridge Oath-Tribunal exposed ${accusedInfo.name} for credibility-laundering disinformation on ${topic} (refuted by ${witnessPool.length} witnesses).`
        : `Crown Bridge Oath-Tribunal censured ${accusedInfo.name} after public epistemic proofs refuted claims on ${topic}.`

  const vindicationText = `Crown Bridge Oath-Tribunal vindicated ${vindicatedPerson.name}’s firsthand epistemic proof on ${topic}, strengthening ${favoredHouseName}’s standing at the bell.`

  const allegianceSwings = []
  for (const p of audience) {
    if (p.id !== accusedInfo.id) {
      rememberFact(s, p, 'tribunal', censureText, { person: accusedInfo.name, at: 'bridge', hour: s.t ?? 1 })
      revise(s, p, {
        topic: accusedInfo.name,
        claim: `${accusedInfo.name} is unreliable after Crown Bridge Oath-Tribunal censure on ${topic}.`,
        confidence: 'certain',
        reason: `Crown Bridge Oath-Tribunal verdict (Hour ${s.t ?? 1})`,
      })
    }
    if (vindicatedPerson && p.id !== vindicatedPerson.id) {
      rememberFact(s, p, 'tribunal', vindicationText, { person: vindicatedPerson.name, at: 'bridge', hour: s.t ?? 1 })
      revise(s, p, {
        topic: vindicatedPerson.name,
        claim: `${vindicatedPerson.name} proved honest and reliable at Crown Bridge Oath-Tribunal.`,
        confidence: 'certain',
        reason: `Crown Bridge Oath-Tribunal vindication (Hour ${s.t ?? 1})`,
      })
    }

    // Visibly swing neutral villagers' Crown Bridge bell allegiance!
    if (p.side === 'vale') {
      p.state ??= {}
      const prevStanding = p.state.standing || 'Undecided'
      p.state.standing = favoredHouseName
      p.state.tribunalHour = s.t ?? 1
      p.state.weighed = regard(s, p).digest
      revise(s, p, {
        topic: 'Crown Bridge Bell',
        claim: `${favoredHouseName} earned honest standing at the Crown Bridge Oath-Tribunal.`,
        confidence: 'likely',
        reason: censureText,
      })
      p.thoughts = [
        ...(p.thoughts ?? []),
        {
          hour: s.t ?? 1,
          question: 'Crown Bridge Oath-Tribunal: whom will you stand for at the bell?',
          chosen: favoredHouseName,
          options: [
            { value: favoredHouseName, p: 0.84 },
            { value: otherHouseName, p: 0.11 },
            { value: 'nobody', p: 0.05 },
          ],
        },
      ].slice(-8)
      allegianceSwings.push({
        id: p.id,
        name: p.name,
        at: p.at,
        from: prevStanding,
        to: favoredHouseName,
        side: favoredHouse,
      })
    }
  }

  // Compute post-tribunal credibility shifts across witnesses/audience
  const credibilityShifts = []
  for (const p of audience.slice(0, 8)) {
    if (beforeAccused.has(p.id)) {
      const before = beforeAccused.get(p.id)
      const after = credibilityOf(s, p, accusedInfo.id).score
      credibilityShifts.push({
        observerId: p.id,
        observerName: p.name,
        subjectId: accusedInfo.id,
        subjectName: accusedInfo.name,
        role: 'accused',
        before,
        after,
        delta: Math.round((after - before) * 1000) / 1000,
      })
    }
    if (vindicatedPerson && beforeVindicated.has(p.id)) {
      const before = beforeVindicated.get(p.id)
      const after = credibilityOf(s, p, vindicatedPerson.id).score
      credibilityShifts.push({
        observerId: p.id,
        observerName: p.name,
        subjectId: vindicatedPerson.id,
        subjectName: vindicatedPerson.name,
        role: 'vindicated',
        before,
        after,
        delta: Math.round((after - before) * 1000) / 1000,
      })
    }
  }

  const avgAccusedDelta = (() => {
    const rows = credibilityShifts.filter((x) => x.role === 'accused')
    return rows.length ? Math.round((rows.reduce((n, r) => n + r.delta, 0) / rows.length) * 1000) / 1000 : 0
  })()
  const avgVindicatedDelta = (() => {
    const rows = credibilityShifts.filter((x) => x.role === 'vindicated')
    return rows.length ? Math.round((rows.reduce((n, r) => n + r.delta, 0) / rows.length) * 1000) / 1000 : 0
  })()

  const tribunal = {
    id: nextEpSerial(s, 'tribunal'),
    caseKey,
    hour: s.t ?? 1,
    clock: s.clock ?? 0,
    site: 'bridge',
    siteName: 'Crown Bridge',
    auto: Boolean(opts.auto),
    kind,
    topic,
    reason: opts.reason || pickedCase?.summary || `Public epistemic proof presented at Crown Bridge regarding ${topic}.`,
    accused: { id: accusedInfo.id, name: accusedInfo.name, side: accusedSide },
    vindicated: { id: vindicatedPerson.id, name: vindicatedPerson.name, side: vindicatedSide },
    favoredHouse,
    favoredHouseName,
    witnessCount: witnessPool.length,
    presentations,
    verdict: `${censureText} ${allegianceSwings.length} villager(s) swung toward ${favoredHouseName} at Crown Bridge.`,
    credibilityShifts,
    avgAccusedDelta,
    avgVindicatedDelta,
    allegianceSwings,
    convenedAt: Date.now(),
  }

  s.tribunals.unshift(tribunal)
  if (s.tribunals.length > 16) s.tribunals.length = 16

  addChronicle(
    s,
    `[Crown Bridge Oath-Tribunal] ${accusedInfo.name} censured on ${topic}; ${vindicatedPerson.name} vindicated (${allegianceSwings.length} villagers lean ${favoredHouseName}).`,
  )
  if (s.journey?.journal) {
    s.journey.journal.push({
      who: 'Crown Bridge Oath-Tribunal',
      text: tribunal.verdict,
    })
  }
  s.version = (s.version ?? 0) + 1
  return tribunal
}

/**
 * Automatically convene an Oath-Tribunal at Crown Bridge whenever a major contradiction
 * or breached social compact reaches >= 2 distinct witnesses.
 */
export function maybeAutoConveneTribunal(s) {
  const ready = pendingTribunalCases(s).find((c) => c.autoTriggerReady)
  if (!ready) return null
  return conveneTribunal(s, {
    topic: ready.topic,
    compactId: ready.compactId,
    accusedName: ready.accusedName,
    witnessIds: ready.witnesses.map((w) => w.id),
    reason: ready.summary,
    auto: true,
  })
}

/**
 * Full epistemic snapshot for the Mind Inspector UI & live coding triggers.
 */
export function epistemicSnapshot(s, a) {
  const records = queryEpistemic(s, a, { limit: 30 })
  const contradictions = detectContradictions(s, a)
  const contracts = activeContracts(s, a, { includeSettled: true })
  const lineage = buildCodeLineage(s)
  const publishedEditions = lineage.editions.filter((e) => e.authorId === a.id)
  const adoptedCount = publishedEditions.reduce((n, e) => n + e.spreadCount, 0)
  const disinformationCount = contradictions.filter((c) => c.kind === 'disinformation').length

  // Identify every witness/person mentioned in this resident's private observations
  const candidateNames = new Set()
  for (const r of records) {
    if (r.person && r.person !== a.name && r.person !== a.id) candidateNames.add(r.person)
  }
  for (const c of contracts) {
    if (c.borrower && c.borrower !== a.name) candidateNames.add(c.borrower)
    if (c.lender && c.lender !== a.name) candidateNames.add(c.lender)
  }
  for (const b of a.beliefs ?? []) {
    const resolved = resolvePerson(s, b.topic)
    if (resolved.id && resolved.id !== a.id && cast(s).some((p) => p.id === resolved.id)) {
      candidateNames.add(resolved.id)
    }
  }
  // Always include key valley figures they know or are near if few observations exist yet
  if (candidateNames.size < 3) {
    for (const keyId of ['ash', 'mira', 'serein', 'fox', 'thorn', 'orsa', 'pella']) {
      if (keyId !== a.id) candidateNames.add(keyId)
      if (candidateNames.size >= 5) break
    }
  }

  const byId = new Map()
  for (const ref of candidateNames) {
    const post = credibilityOf(s, a, ref, contradictions)
    if (!post.personId || post.personId === a.id || byId.has(post.personId)) continue
    byId.set(post.personId, post)
  }
  const credibility = [...byId.values()]
    .sort(
      (x, y) =>
        y.brokenLoans * 3 +
        y.keptLoans * 3 +
        y.contradictionsCount * 2 +
        y.tribunalCensures * 3 +
        y.tribunalWins * 2 +
        y.firsthandCount +
        y.hearsayCount -
        (x.brokenLoans * 3 +
          x.keptLoans * 3 +
          x.contradictionsCount * 2 +
          x.tribunalCensures * 3 +
          x.tribunalWins * 2 +
          x.firsthandCount +
          x.hearsayCount) || y.score - x.score,
    )
    .slice(0, 8)

  return {
    summary: {
      totalRecords: records.length,
      firsthandCount: records.filter((r) => r.witnessed).length,
      hearsayCount: records.filter((r) => !r.witnessed).length,
      beliefsCount: (a.beliefs ?? []).length,
      contradictionsCount: contradictions.length,
      disinformationCount,
      activeContractsCount: contracts.filter((c) => ['open', 'overdue', 'promised'].includes(c.status)).length,
      breachedContractsCount: contracts.filter((c) => ['overdue', 'late'].includes(c.status)).length,
      publishedEditionsCount: publishedEditions.length,
      adoptedCount,
    },
    codeLineage: a.codeLineage ?? null,
    publishedEditions,
    canConveneTribunal:
      contradictions.length > 0 || contracts.some((c) => ['overdue', 'late'].includes(c.status)),
    credibility,
    contradictions,
    contracts,
    records,
  }
}
