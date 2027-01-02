// NatLang + Tinker + Native V8 execution, rehearsal verification, custom case forging,
// and live code adaptation for Inspector Ada and all 5 autonomous suspects in Noir Ledger.
import { readFileSync } from 'node:fs'
import { loadVirtualNatlang } from '@natlang/node'
import { semanticRepair } from '@natlang/node/std'
import { run } from '../routines/sandbox.mjs'
import { verifyBehavior, createTelemetryBus, createLiveCodingLoop, createKnowledgeLedger } from '../routines/harness.mjs'
import { createScheduler, URGENT, NEAR, STORY } from '../routines/scheduler.mjs'
import { tinkerFastTier, tinkerArchitectTier, decided, probeTinkerHealth } from '../routines/tiers.mjs'
import {
  ROOM_IDS,
  SUSPECT_IDS,
  SUSPECT_ROSTER,
  ROOM_GRAPH,
  SECRET_PASSAGES,
  MAX_BEATS,
  formatBeatTime,
  isValidRoom,
  isValidSuspect,
  getSuspect,
  applyScheduledEvents,
  buildSuspectObservation,
  buildAdaObservation,
  buildCspObservatory,
  applySuspectAction,
  applyAdaAction,
  recordAlibi,
  detectContradictions,
  addTimeline,
  addAdaNote,
  addBeatHighlight,
  captureReplayFrame,
  buildOfflineCaseSpec,
  validateAndNormalizeCaseSpec,
  createHotelFromSpec,
} from './hotel.mjs'

const readText = (relPath) => readFileSync(new URL(relPath, import.meta.url), 'utf8')

export const ADA_CONTRACT = readText('./ada.d.ts')
export const SUSPECT_CONTRACT = readText('./suspect.d.ts')
const MIND_TYPES = readText('./mind/types.ts')

function loadMindFn(name) {
  return loadVirtualNatlang(
    {
      'types.ts': MIND_TYPES,
      [`${name}.nl`]: readText(`./mind/${name}.nl`),
    },
    `${name}.nl`,
  )
}

export const fns = {
  decision: loadMindFn('decision'),
  interrogate: loadMindFn('interrogate'),
  confront: loadMindFn('confront'),
  ada_forge: loadMindFn('ada_forge'),
  scheme_adapt: loadMindFn('scheme_adapt'),
  case_forge: loadMindFn('case_forge'),
  verdict: loadMindFn('verdict'),
}

export function isOfflineMode() {
  return process.env.NOIR_MODEL === 'off' || process.env.NATLANG_GAME_MODEL === 'off'
}

/** Guest helpers installed inside Native V8 sandbox for Inspector Ada routines (including CSP & Cryptanalysis Coding API). */
export function installAdaHelpers(ctx) {
  ctx.moveTo = (room, reason) => ({ kind: 'moveTo', room, reason: reason || '' })
  ctx.inspectRoom = (reason) => ({ kind: 'inspectRoom', reason: reason || '' })
  ctx.tail = (suspectId, reason) => ({ kind: 'tail', suspectId, reason: reason || '' })
  ctx.stakeout = (room, reason) => ({ kind: 'stakeout', room, reason: reason || '' })
  ctx.checkTelegraph = (reason) => ({ kind: 'checkTelegraph', reason: reason || '' })
  ctx.crossCheckAlibis = (suspectId, reason) => ({ kind: 'crossCheckAlibis', suspectId, reason: reason || '' })
  ctx.searchPassage = (reason) => ({ kind: 'searchPassage', reason: reason || '' })
  ctx.plantBug = (room, reason) => ({ kind: 'plantBug', room, reason: reason || '' })
  ctx.report = (note) => ({ kind: 'report', note: String(note || '') })

  const cspData = ctx._csp || {}
  const cryptoData = ctx._crypto || { ciphers: [] }
  delete ctx._csp
  delete ctx._crypto

  const GRAPH = {
    'Grand Lobby': ['Clockwork Vault', 'Conservatory', 'Telegraph Office', 'Kitchen', 'Library'],
    'Clockwork Vault': ['Grand Lobby', 'Wine Cellar'],
    Conservatory: ['Grand Lobby', 'Library'],
    'Wine Cellar': ['Clockwork Vault', 'Kitchen'],
    'Telegraph Office': ['Grand Lobby', 'Penthouse Suite'],
    Kitchen: ['Grand Lobby', 'Wine Cellar'],
    Library: ['Grand Lobby', 'Conservatory', 'Penthouse Suite'],
    'Penthouse Suite': ['Telegraph Office', 'Library'],
  }
  const PASSAGES = [
    { id: 'passage-bookcase', name: 'Revolving Bookcase', from: 'Library', to: 'Wine Cellar' },
    { id: 'passage-dumbwaiter', name: 'Service Dumbwaiter', from: 'Penthouse Suite', to: 'Kitchen' },
  ]
  const ROSTER = [
    { id: 'beatrice', name: 'Lady Beatrice Vance' },
    { id: 'krell', name: 'Dr. Julian Krell' },
    { id: 'orlov', name: 'Victor Orlov' },
    { id: 'clara', name: 'Clara Chen' },
    { id: 'tomas', name: 'Bellhop Tomas' },
  ]

  function bfsPath(from, to, withPassages) {
    if (from === to) return [from]
    if (!GRAPH[from] || !GRAPH[to]) return [from]
    const q = [[from]]
    const seen = new Set([from])
    while (q.length) {
      const path = q.shift()
      const last = path[path.length - 1]
      const nexts = [...(GRAPH[last] || [])]
      if (withPassages) {
        for (const p of PASSAGES) {
          if (p.from === last && !nexts.includes(p.to)) nexts.push(p.to)
          if (p.to === last && !nexts.includes(p.from)) nexts.push(p.from)
        }
      }
      for (const n of nexts) {
        if (seen.has(n)) continue
        const cand = [...path, n]
        if (n === to) return cand
        seen.add(n)
        q.push(cand)
      }
    }
    return [from]
  }

  function findPassage(a, b) {
    return PASSAGES.find((p) => (p.from === a && p.to === b) || (p.from === b && p.to === a)) || null
  }

  function checkAlibi(suspectId, claimedRoom, atBeat) {
    const beatNum = Math.max(0, Math.min(24, Math.floor(Number(atBeat) || 0)))
    if (!GRAPH[claimedRoom] || !ROSTER.some((r) => r.id === suspectId)) {
      return {
        suspectId,
        claimedRoom,
        atBeat: beatNum,
        status: 'IMPOSSIBLE',
        feasible: false,
        minTravelBeats: 99,
        requiresSecretPassage: false,
        anchorsChecked: 0,
        anchorConflicts: [],
        passageHypotheses: [],
      }
    }
    const anchors = (cspData.anchorsBySuspect && cspData.anchorsBySuspect[suspectId]) || []
    const discSet = new Set(cspData.discoveredPassageIds || [])
    const anchorConflicts = []
    const passageHypotheses = new Set()
    let hasHardImpossible = false
    let hasPassageOnly = false
    let minTravelBeats = 0
    let tightestMargin = Infinity

    for (const anchor of anchors) {
      const dt = Math.abs(beatNum - anchor.beat)
      const corridorDist = Math.max(0, bfsPath(anchor.room, claimedRoom, false).length - 1)
      const pPath = bfsPath(anchor.room, claimedRoom, true)
      const passageDist = Math.max(0, pPath.length - 1)
      const margin = dt - corridorDist
      if (margin < tightestMargin || (margin === tightestMargin && corridorDist > minTravelBeats)) {
        tightestMargin = margin
        minTravelBeats = corridorDist
      }
      if (corridorDist > dt) {
        const resolvedByPassage = passageDist <= dt
        let passageHint = null
        if (resolvedByPassage) {
          hasPassageOnly = true
          const used = []
          for (let i = 0; i < pPath.length - 1; i++) {
            const p = findPassage(pPath[i], pPath[i + 1])
            if (p) {
              const label = discSet.has(p.id)
                ? p.name + ' (' + p.from + ' ↔ ' + p.to + ')'
                : 'Hypothesized Secret Passage (' + p.from + ' ↔ ' + p.to + ')'
              used.push(label)
              passageHypotheses.add(label)
            }
          }
          passageHint = used.join(' + ') || 'Hypothesized Secret Passage'
        } else {
          hasHardImpossible = true
        }
        anchorConflicts.push({
          anchorId: anchor.id,
          anchorRoom: anchor.room,
          anchorBeat: anchor.beat,
          source: anchor.source,
          summary: anchor.summary,
          availableBeats: dt,
          corridorDist,
          passageDist,
          resolvedByPassage,
          passageHint,
        })
      }
    }
    const status = hasHardImpossible ? 'IMPOSSIBLE' : hasPassageOnly ? 'PASSAGE-REQUIRED' : 'FEASIBLE'
    return {
      suspectId,
      claimedRoom,
      atBeat: beatNum,
      status,
      feasible: !hasHardImpossible,
      minTravelBeats,
      requiresSecretPassage: !hasHardImpossible && hasPassageOnly,
      anchorsChecked: anchors.length,
      anchorConflicts,
      passageHypotheses: [...passageHypotheses],
    }
  }

  function rankSuspects() {
    const blackoutSet = new Set(cspData.blackoutObserved || [])
    const bm = cspData.blackmail || { exposed: false, blackmailerId: null, victimId: null }
    const synSet = new Set((cspData.syndicateLinks || []).flat())
    const susList = Array.isArray(ctx.suspects) ? ctx.suspects : []
    const raw = ROSTER.map((prof) => {
      const id = prof.id
      const brief = susList.find((s) => s.id === id) || {}
      const clues = (cspData.clueSignalsBySuspect && cspData.clueSignalsBySuspect[id]) || {
        strong: 0, medium: 0, light: 0, analyzed: 0, exposedPlanter: 0, exoneratedDecoy: 0,
      }
      const wires = (cspData.wireSignalsBySuspect && cspData.wireSignalsBySuspect[id]) || { checked: 0, decoded: 0 }
      const contradictions = (cspData.contradictionsBySuspect && cspData.contradictionsBySuspect[id]) || 0
      const alibis = (cspData.alibisBySuspect && cspData.alibisBySuspect[id]) || []
      const blackmailCleared = Boolean(bm.exposed && bm.victimId === id)
      const isBlackmailer = Boolean(bm.exposed && bm.blackmailerId === id)
      let impossibleAlibis = 0
      let passageAlibis = 0
      for (const a of alibis) {
        const ps = checkAlibi(id, a.claimedRoom, a.beatStart)
        const pe = checkAlibi(id, a.claimedRoom, a.beatEnd)
        if (ps.status === 'IMPOSSIBLE' || pe.status === 'IMPOSSIBLE') impossibleAlibis++
        else if (ps.status === 'PASSAGE-REQUIRED' || pe.status === 'PASSAGE-REQUIRED') passageAlibis++
      }
      let logOdds = 0
      const reasons = []
      const clueCount = clues.strong + clues.medium + clues.light + clues.exposedPlanter
      if (clues.strong > 0) { logOdds += clues.strong * 1.15; reasons.push(clues.strong + ' crime/stash trace(s)') }
      if (clues.medium > 0) { logOdds += clues.medium * 0.95; reasons.push(clues.medium + ' passage/cipher/ash clue(s)') }
      if (clues.light > 0) { logOdds += clues.light * 0.65; reasons.push(clues.light + ' footprint/echo clue(s)') }
      if (clues.analyzed > 0) logOdds += clues.analyzed * 0.35
      if (clues.exposedPlanter > 0) { logOdds += clues.exposedPlanter * 1.85; reasons.push('caught planting decoy') }
      if (clues.exoneratedDecoy > 0) { logOdds -= clues.exoneratedDecoy * 0.6; reasons.push('framed by exposed decoy') }
      if (wires.checked > 0) { logOdds += wires.checked * 0.9 + wires.decoded * 0.5; reasons.push(wires.checked + ' audited wire(s)') }
      if (contradictions > 0) { logOdds += contradictions * (blackmailCleared ? 0.15 : 1.45); reasons.push(contradictions + ' proven contradiction(s)') }
      if (impossibleAlibis > 0) { logOdds += impossibleAlibis * (blackmailCleared ? 0.1 : 0.85); reasons.push(impossibleAlibis + ' CSP-impossible alibi(s)') }
      if (passageAlibis > 0) { logOdds += passageAlibis * 1.1; reasons.push(passageAlibis + ' passage-required alibi(s)') }
      const blackoutGap = Boolean((cspData.blackoutOccurred || ctx.beat >= 10) && !blackoutSet.has(id))
      if (blackoutGap) { logOdds += 0.4; reasons.push('unobserved during blackout') }
      if (blackmailCleared) { logOdds -= 2.2; reasons.push('blackmail victim cleared') }
      if (isBlackmailer) { logOdds += 1.95; reasons.push('proven blackmailer') }
      if (synSet.has(id)) { logOdds += 0.85; reasons.push('confirmed syndicate link') }
      const nerve = Number(brief.nervousness || 0)
      if (nerve >= 50) { logOdds += Math.min(0.55, (nerve - 40) * 0.012); reasons.push('high nervousness (' + nerve + '%)') }
      return {
        suspectId: id,
        name: prof.name,
        logOdds: Number(logOdds.toFixed(3)),
        contradictions,
        impossibleAlibis,
        passageAlibis,
        clueCount,
        wireCount: wires.checked,
        blackoutGap,
        blackmailCleared,
        reasons: reasons.length ? reasons : ['uniform prior (no observed evidence yet)'],
      }
    })
    const maxLog = Math.max(...raw.map((r) => r.logOdds))
    const exps = raw.map((r) => Math.exp(r.logOdds - maxLog))
    const sum = exps.reduce((a, b) => a + b, 0) || 1
    return raw
      .map((r, i) => ({ ...r, posterior: Number((exps[i] / sum).toFixed(4)) }))
      .sort((a, b) => b.posterior - a.posterior)
  }

  function crackCipher(cipherId) {
    const list = Array.isArray(cryptoData.ciphers) ? cryptoData.ciphers : []
    const target = (cipherId && list.find((c) => c.id === cipherId)) || list.find((c) => !c.analyzed) || list[0] || null
    if (!target) {
      return {
        ok: false,
        cipherId: cipherId || null,
        source: null,
        room: null,
        beat: null,
        ciphertext: '',
        entropy: 0,
        topLetters: [],
        letterFrequencies: {},
        bestCaesarShift: 0,
        tokens: [],
        matchedSuspects: [],
        matchedRooms: [],
        suspectedPassage: false,
        confidence: 0,
        decodedHint: 'No inspected cipher scraps or audited wires available yet.',
        error: 'Cipher not found or not yet inspected/audited.',
      }
    }
    const text = String(target.ciphertext || '')
    const upper = text.toUpperCase()
    const counts = {}
    let letters = 0
    for (let i = 0; i < upper.length; i++) {
      const ch = upper[i]
      if (ch >= 'A' && ch <= 'Z') {
        counts[ch] = (counts[ch] || 0) + 1
        letters++
      }
    }
    const letterFrequencies = {}
    let entropy = 0
    for (const ch of Object.keys(counts)) {
      const p = counts[ch] / Math.max(1, letters)
      letterFrequencies[ch] = Number(p.toFixed(3))
      entropy -= p * Math.log2(p)
    }
    const topLetters = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5).map((x) => x[0])
    const EN = [0.0817,0.0149,0.0278,0.0425,0.127,0.0223,0.0202,0.0609,0.0697,0.0015,0.0077,0.0403,0.0241,0.0675,0.0751,0.0193,0.001,0.0599,0.0633,0.0906,0.0276,0.0098,0.0236,0.0015,0.0197,0.0007]
    let bestCaesarShift = 0
    let bestChi = Infinity
    if (letters > 0) {
      for (let shift = 0; shift < 26; shift++) {
        let chi = 0
        for (let i = 0; i < 26; i++) {
          const srcCh = String.fromCharCode(65 + ((i + shift) % 26))
          const obs = counts[srcCh] || 0
          const exp = EN[i] * letters
          chi += ((obs - exp) * (obs - exp)) / exp
        }
        if (chi < bestChi) { bestChi = chi; bestCaesarShift = shift }
      }
    }
    const tokens = upper.split(/[^A-Z0-9-]+/).map((t) => t.trim()).filter(Boolean)
    const sPat = {
      beatrice: ['VELVET', 'BEATRICE', 'VANCE', 'BV', 'CROWN'],
      krell: ['PENDULUM', 'KRELL', 'K-9', 'JK', 'HOROLOG'],
      orlov: ['EXPRESS-04', 'ORLOV', 'VO-4', 'VO'],
      clara: ['PRESS-WIRE', 'CLARA', 'CHEN', 'CC', 'EDITION'],
      tomas: ['SERVICE-2', 'TOMAS', 'PORTER', 'BT'],
    }
    const rPat = {
      'Wine Cellar': ['CELLAR', 'CASK', 'BORDEAUX', '1912', 'WINE'],
      Library: ['LIBRARY', 'FOLIO', 'ATLAS', 'SHELF', 'BOOKCASE'],
      Conservatory: ['CONSERVATORY', 'ORCHID', 'GLASS'],
      'Clockwork Vault': ['VAULT', 'PENDULUM', 'CHRONOMETER', 'DIAL'],
      'Penthouse Suite': ['PENTHOUSE', 'SUITE', 'TERRACE'],
      Kitchen: ['KITCHEN', 'PANTRY', 'DUMBWAITER'],
      'Telegraph Office': ['TELEGRAPH', 'WIRE', 'LINE'],
      'Grand Lobby': ['LOBBY', 'FOYER', 'TOAST'],
    }
    const matchedSuspects = Object.keys(sPat).filter((sid) => sPat[sid].some((k) => upper.includes(k)))
    const matchedRooms = Object.keys(rPat).filter((rid) => rPat[rid].some((k) => upper.includes(k)))
    const suspectedPassage = /BOOKCASE|FOLIO-DROP|DUMBWAITER|PASSAGE|SHAFT|LATCH/.test(upper)
    const confidence = Number(Math.min(0.96, Math.max(0.18, 0.2 + matchedSuspects.length * 0.28 + matchedRooms.length * 0.25 + (suspectedPassage ? 0.25 : 0))).toFixed(2))
    const parts = []
    if (matchedSuspects.length) parts.push('Suspect callsigns: ' + matchedSuspects.join(', '))
    if (matchedRooms.length) parts.push('Location tokens: ' + matchedRooms.join(', '))
    if (suspectedPassage) parts.push('Hidden passage mechanism referenced')
    const decodedHint = parts.length
      ? parts.join(' · ') + ' (H=' + entropy.toFixed(2) + ' bits, shift=' + bestCaesarShift + ').'
      : 'High-entropy cipher (' + entropy.toFixed(2) + ' bits); submit to Forensic Lab.'
    return {
      ok: true,
      cipherId: target.id,
      source: target.source,
      room: target.room,
      beat: target.beat,
      ciphertext: text,
      entropy: Number(entropy.toFixed(2)),
      topLetters,
      letterFrequencies,
      bestCaesarShift,
      tokens,
      matchedSuspects,
      matchedRooms,
      suspectedPassage,
      confidence,
      decodedHint,
    }
  }

  ctx.csp = { checkAlibi, rankSuspects }
  ctx.crypto = {
    crackCipher,
    availableCiphers: () => (Array.isArray(cryptoData.ciphers) ? cryptoData.ciphers.map((c) => ({ ...c })) : []),
  }
}

/** Guest helpers installed inside Native V8 sandbox for Suspect Scheme routines (including Adversarial Deception Coding API). */
export function installSuspectHelpers(ctx) {
  ctx.moveTo = (room, reason) => ({ kind: 'moveTo', room, reason: reason || '' })
  ctx.useSecretPassage = (room, reason) => ({ kind: 'useSecretPassage', room, reason: reason || '' })
  ctx.hideItem = (item, room, reason) => ({ kind: 'hideItem', item: String(item || ''), room, reason: reason || '' })
  ctx.retrieveItem = (item, reason) => ({ kind: 'retrieveItem', item: String(item || ''), reason: reason || '' })
  ctx.whisper = (targetId, msg) => ({ kind: 'whisper', targetId, msg: String(msg || '') })
  ctx.burnClue = (clueId, reason) => ({ kind: 'burnClue', clueId: String(clueId || ''), reason: reason || '' })
  ctx.plantDecoy = (room, targetId, reason) => ({ kind: 'plantDecoy', room, targetId, reason: reason || '' })
  ctx.sweepForBugs = (reason) => ({ kind: 'sweepForBugs', reason: reason || '' })
  ctx.eavesdrop = (reason) => ({ kind: 'eavesdrop', reason: reason || '' })
  ctx.linger = (reason) => ({ kind: 'linger', reason: reason || '' })

  const d = ctx._deception || {}
  delete ctx._deception

  const GRAPH = {
    'Grand Lobby': ['Clockwork Vault', 'Conservatory', 'Telegraph Office', 'Kitchen', 'Library'],
    'Clockwork Vault': ['Grand Lobby', 'Wine Cellar'],
    Conservatory: ['Grand Lobby', 'Library'],
    'Wine Cellar': ['Clockwork Vault', 'Kitchen'],
    'Telegraph Office': ['Grand Lobby', 'Penthouse Suite'],
    Kitchen: ['Grand Lobby', 'Wine Cellar'],
    Library: ['Grand Lobby', 'Conservatory', 'Penthouse Suite'],
    'Penthouse Suite': ['Telegraph Office', 'Library'],
  }
  const SIGHT = {
    'Grand Lobby': ['Conservatory', 'Library', 'Telegraph Office', 'Kitchen', 'Clockwork Vault'],
    Conservatory: ['Library', 'Grand Lobby'],
    Library: ['Conservatory', 'Grand Lobby'],
    Kitchen: ['Wine Cellar', 'Grand Lobby'],
    'Wine Cellar': ['Kitchen', 'Clockwork Vault'],
    'Telegraph Office': ['Penthouse Suite', 'Grand Lobby'],
    'Penthouse Suite': ['Telegraph Office', 'Library'],
    'Clockwork Vault': ['Grand Lobby', 'Wine Cellar'],
  }
  const ROOMS_LIST = Object.keys(GRAPH)
  const passages = Array.isArray(d.knownPassages) ? d.knownPassages : (ctx.secretPassages || [])

  function bfs(from, to, allowPassages) {
    if (from === to) return [from]
    if (!GRAPH[from] || !GRAPH[to]) return [from]
    const q = [[from]]
    const seen = new Set([from])
    while (q.length) {
      const path = q.shift()
      const last = path[path.length - 1]
      const nexts = [...(GRAPH[last] || [])]
      if (allowPassages) {
        for (const p of passages) {
          if (p.from === last && !nexts.includes(p.to)) nexts.push(p.to)
          if (p.to === last && !nexts.includes(p.from)) nexts.push(p.from)
        }
      }
      for (const n of nexts) {
        if (seen.has(n)) continue
        const cand = [...path, n]
        if (n === to) return cand
        seen.add(n)
        q.push(cand)
      }
    }
    return [from]
  }

  function exposureRisk(targetRoom) {
    if (!GRAPH[targetRoom]) {
      return {
        room: targetRoom,
        risk: 0.99,
        corridorSteps: 99,
        viaSecretPassage: false,
        passageName: null,
        detectiveSightline: false,
        adaSightline: false,
        witnessCount: 0,
        pathRooms: [ctx.room],
        recommendation: 'high_risk',
      }
    }
    const directPassage = passages.find((p) => (p.from === ctx.room && p.to === targetRoom) || (p.from === targetRoom && p.to === ctx.room)) || null
    const corridorPath = bfs(ctx.room, targetRoom, false)
    const pathRooms = directPassage ? [ctx.room, targetRoom] : corridorPath
    const blackoutFactor = ctx.blackoutActive ? 0.42 : 1.0
    const detRoom = d.detectiveRoom || (ctx.detectiveHere ? ctx.room : 'Grand Lobby')
    const adaRoom = d.adaRoom || (ctx.adaNearby ? ctx.room : 'Clockwork Vault')
    const adaStakeout = d.adaStakeoutRoom || null
    const witnessRooms = d.witnessRooms || {}

    const detInTarget = detRoom === targetRoom
    const adaInTarget = adaRoom === targetRoom
    const detSight = detInTarget || (!ctx.blackoutActive && (SIGHT[detRoom] || []).includes(targetRoom))
    const adaSight = adaInTarget || adaStakeout === targetRoom || (!ctx.blackoutActive && (SIGHT[adaRoom] || []).includes(targetRoom))

    let risk = 0.04
    if (detInTarget) risk += 0.55
    else if (detSight) risk += 0.2 * blackoutFactor
    if (adaInTarget) risk += 0.48
    else if (adaSight) risk += 0.26 * blackoutFactor

    const targetWitnesses = (witnessRooms[targetRoom] || []).length
    risk += Math.min(0.32, targetWitnesses * 0.16 * blackoutFactor)
    let pathWitnesses = targetWitnesses
    if (directPassage) {
      risk += 0.04
    } else {
      for (let i = 1; i < corridorPath.length - 1; i++) {
        const mid = corridorPath[i]
        if (mid === detRoom) risk += 0.28 * blackoutFactor
        if (mid === adaRoom) risk += 0.25 * blackoutFactor
        const wMid = (witnessRooms[mid] || []).length
        pathWitnesses += wMid
        risk += Math.min(0.18, wMid * 0.08 * blackoutFactor)
        if (mid === 'Grand Lobby' && !ctx.blackoutActive) risk += 0.1
      }
    }
    risk = Number(Math.max(0.02, Math.min(0.99, risk)).toFixed(3))
    const recommendation = directPassage && risk < 0.45
      ? 'use_passage'
      : risk <= 0.26
        ? 'safe'
        : risk <= 0.54
          ? 'caution'
          : 'high_risk'
    return {
      room: targetRoom,
      risk,
      corridorSteps: Math.max(0, corridorPath.length - 1),
      viaSecretPassage: Boolean(directPassage),
      passageName: directPassage ? directPassage.name : null,
      detectiveSightline: detSight,
      adaSightline: adaSight,
      witnessCount: pathWitnesses,
      pathRooms,
      recommendation,
    }
  }

  function fabricateAlibiWindow() {
    const hotSet = new Set(d.unburnedClueRooms || [])
    const spottedSet = new Set(d.spottedRooms || [])
    const visitedSet = new Set(d.recentVisitedRooms || [ctx.room])
    const hidingRoom = d.hidingRoom ?? ctx.hidingRoom ?? null
    const detRoom = d.detectiveRoom || (ctx.detectiveHere ? ctx.room : 'Grand Lobby')
    const adaRoom = d.adaRoom || (ctx.adaNearby ? ctx.room : 'Clockwork Vault')
    const witnessRooms = d.witnessRooms || {}
    const avoidedRooms = [...new Set([...hotSet, ...(hidingRoom ? [hidingRoom] : [])])]

    let best = null
    for (const room of ROOMS_LIST) {
      const exp = exposureRisk(room)
      const dist = Math.max(0, bfs(ctx.room, room, true).length - 1)
      const witnesses = witnessRooms[room] || []
      let plausibility = 0.55
      if (visitedSet.has(room)) plausibility += 0.16
      if (dist <= 1) plausibility += 0.14
      else if (dist >= 3) plausibility -= 0.12
      if (room === 'Grand Lobby' || room === 'Library' || room === 'Conservatory') plausibility += 0.09
      if (ctx.isBlackmailed && ctx.blackmailCoverRoom === room) plausibility += 0.12

      let contradictionRisk = 0.08
      if (hotSet.size > 0 && !hotSet.has(room)) contradictionRisk += 0.22
      if (spottedSet.size > 0 && !spottedSet.has(room)) contradictionRisk += 0.34
      if (room === hidingRoom) { plausibility -= 0.3; contradictionRisk += 0.25 }
      if (room === detRoom || room === adaRoom) contradictionRisk += 0.22
      if (witnesses.length > 0 && room !== ctx.room) contradictionRisk += 0.14

      plausibility = Number(Math.max(0.08, Math.min(0.97, plausibility - exp.risk * 0.2)).toFixed(3))
      contradictionRisk = Number(Math.max(0.04, Math.min(0.96, contradictionRisk)).toFixed(3))
      const score = plausibility - contradictionRisk * 0.85
      if (!best || score > best.score) {
        best = { score, claimedRoom: room, plausibility, contradictionRisk, witnessCover: witnesses.slice(0, 3) }
      }
    }
    const beatEnd = Math.max(0, Number(ctx.beat) || 0)
    const beatStart = Math.max(0, beatEnd - Math.min(4, beatEnd))
    return {
      claimedRoom: best.claimedRoom,
      beatStart,
      beatEnd,
      plausibility: best.plausibility,
      contradictionRisk: best.contradictionRisk,
      witnessCover: best.witnessCover,
      avoidedRooms,
      summary: 'Claim ' + best.claimedRoom + ' (beats ' + beatStart + '..' + beatEnd + ') · plausibility ' + Math.round(best.plausibility * 100) + '%.',
    }
  }

  ctx.deception = { exposureRisk, fabricateAlibiWindow }
}

/** Strip accidental markdown fences or function wrappers from model-authored code. */
export function sanitizeRoutineBody(raw) {
  let code = String(raw || '').trim()
  const fence = code.match(/^```(?:ts|typescript|js|javascript)?\s*\n([\s\S]*?)\n```$/i)
  if (fence) code = fence[1].trim()
  const fnWrap = code.match(/^async\s+function\s+\w+\s*\([^)]*\)(?:\s*:\s*[^{]+)?\s*\{([\s\S]*)\}\s*$/)
  if (fnWrap) code = fnWrap[1].trim()
  return code
}

/** Validate a returned AdaAction object. */
export function acceptAdaAction(value) {
  if (!value || typeof value !== 'object' || typeof value.kind !== 'string') {
    return 'returned nothing or a non-action value. Return one ctx.<action>(...) call from every path.'
  }
  const validKinds = [
    'moveTo',
    'inspectRoom',
    'tail',
    'stakeout',
    'checkTelegraph',
    'crossCheckAlibis',
    'searchPassage',
    'plantBug',
    'report',
  ]
  if (!validKinds.includes(value.kind)) {
    return `returned unknown AdaAction kind "${value.kind}". Use a valid ctx helper.`
  }
  if ((value.kind === 'moveTo' || value.kind === 'stakeout' || value.kind === 'plantBug') && !isValidRoom(value.room)) {
    return `used invalid room "${value.room}". Valid rooms: ${ROOM_IDS.join(', ')}.`
  }
  if (value.kind === 'tail' && !isValidSuspect(value.suspectId)) {
    return `used invalid suspectId "${value.suspectId}". Valid suspects: ${SUSPECT_IDS.join(', ')}.`
  }
  if (value.kind === 'crossCheckAlibis' && value.suspectId && !isValidSuspect(value.suspectId)) {
    return `used invalid suspectId "${value.suspectId}" in crossCheckAlibis.`
  }
  if (value.kind === 'report' && (!value.note || typeof value.note !== 'string' || !value.note.trim())) {
    return 'called ctx.report() with an empty note.'
  }
  return null
}

/** Validate a returned SuspectAction object. */
export function acceptSuspectAction(value) {
  if (!value || typeof value !== 'object' || typeof value.kind !== 'string') {
    return 'returned nothing or a non-action value. Return one ctx.<action>(...) call from every path.'
  }
  const validKinds = [
    'moveTo',
    'useSecretPassage',
    'hideItem',
    'retrieveItem',
    'whisper',
    'burnClue',
    'plantDecoy',
    'sweepForBugs',
    'eavesdrop',
    'linger',
  ]
  if (!validKinds.includes(value.kind)) {
    return `returned unknown SuspectAction kind "${value.kind}".`
  }
  if ((value.kind === 'moveTo' || value.kind === 'useSecretPassage') && !isValidRoom(value.room)) {
    return `used invalid room "${value.room}".`
  }
  if ((value.kind === 'hideItem' || value.kind === 'plantDecoy') && value.room && !isValidRoom(value.room)) {
    return `used invalid room "${value.room}" in ${value.kind}.`
  }
  if (value.kind === 'whisper' && !isValidSuspect(value.targetId)) {
    return `used invalid targetId "${value.targetId}" in ctx.whisper.`
  }
  if (value.kind === 'plantDecoy' && value.targetId && !isValidSuspect(value.targetId)) {
    return `used invalid targetId "${value.targetId}" in ctx.plantDecoy.`
  }
  return null
}

function makeMockAdaObs(overrides = {}) {
  const room = overrides.room || 'Grand Lobby'
  const uninspectedByRoom = Object.fromEntries(ROOM_IDS.map((r) => [r, 0]))
  Object.assign(uninspectedByRoom, overrides.uninspectedByRoom || {})
  const suspects =
    overrides.suspects ||
    SUSPECT_ROSTER.map((s) => ({
      id: s.id,
      name: s.name,
      room: s.defaultRoom,
      prevRoom: s.defaultRoom,
      nervousness: 18,
      lastSeenBeat: overrides.beat ?? 3,
      alibiCount: 0,
      contradictionCount: 0,
    }))
  const beat = overrides.beat ?? 3
  return {
    now: beat * 600_000,
    beat,
    time: formatBeatTime(beat),
    beatsLeft: MAX_BEATS - beat,
    room,
    adjacent: [...(ROOM_GRAPH[room] || [])],
    rooms: [...ROOM_IDS],
    detectiveRoom: overrides.detectiveRoom || 'Grand Lobby',
    blackoutActive: Boolean(overrides.blackoutActive),
    activeEvent: overrides.activeEvent ?? null,
    discoveredPassages: overrides.discoveredPassages || [],
    forensicPendingCount: overrides.forensicPendingCount ?? 0,
    nearbySuspects: overrides.nearbySuspects || suspects.slice(0, 2),
    suspects,
    cluesHere: overrides.cluesHere || [],
    uninspectedByRoom,
    uncheckedWires: overrides.uncheckedWires ?? 0,
    telegraph: overrides.telegraph || [],
    uncheckedAlibiSuspects: overrides.uncheckedAlibiSuspects || [],
    tailing: overrides.tailing ?? null,
    stakeoutRoom: overrides.stakeoutRoom ?? null,
    activeBugs: overrides.activeBugs || [],
    bugIntercepts: overrides.bugIntercepts || [],
    activeSting: overrides.activeSting ?? null,
    orders: overrides.orders || [],
    state: {},
    _csp: overrides._csp || {
      beat,
      blackoutOccurred: beat >= 10,
      anchorsBySuspect: {
        beatrice: [{ id: 'a-b', beat: 2, room: 'Conservatory', source: 'ada_sighting', summary: 'Spotted near orchids.' }],
        krell: [{ id: 'a-k', beat: 0, room: 'Clockwork Vault', source: 'clue:vault_scratch', summary: 'Brass filings at vault.' }],
        orlov: [],
        clara: [],
        tomas: [{ id: 'a-t', beat: 2, room: 'Library', source: 'clue:passage_trace', summary: 'Lime dust by Library shelf.' }],
      },
      alibisBySuspect: {
        beatrice: [],
        krell: [{ id: 'al-k', claimedRoom: 'Conservatory', beatStart: 0, beatEnd: 2, timeWindow: '00:00 AM–00:20 AM', contradicted: true, summary: 'Claimed Conservatory.' }],
        orlov: [],
        clara: [],
        tomas: [],
      },
      contradictionsBySuspect: { beatrice: 0, krell: beat >= 5 ? 1 : 0, orlov: 0, clara: 0, tomas: 0 },
      clueSignalsBySuspect: {
        beatrice: { strong: 0, medium: 0, light: 0, analyzed: 0, exposedPlanter: 0, exoneratedDecoy: 0 },
        krell: { strong: 1, medium: 0, light: 0, analyzed: 0, exposedPlanter: 0, exoneratedDecoy: 0 },
        orlov: { strong: 0, medium: 0, light: 0, analyzed: 0, exposedPlanter: 0, exoneratedDecoy: 0 },
        clara: { strong: 0, medium: 0, light: 0, analyzed: 0, exposedPlanter: 0, exoneratedDecoy: 0 },
        tomas: { strong: 0, medium: 1, light: 0, analyzed: 0, exposedPlanter: 0, exoneratedDecoy: 0 },
      },
      wireSignalsBySuspect: {
        beatrice: { checked: 0, decoded: 0 },
        krell: { checked: 0, decoded: 0 },
        orlov: { checked: 0, decoded: 0 },
        clara: { checked: 0, decoded: 0 },
        tomas: { checked: 0, decoded: 0 },
      },
      blackoutObserved: [],
      blackmail: { exposed: false, blackmailerId: null, victimId: null },
      syndicateLinks: [],
      discoveredPassageIds: (overrides.discoveredPassages || []).map((p) => p.id),
    },
    _crypto: overrides._crypto || {
      ciphers: [
        { id: 'c-mock-cipher', source: 'clue', room: 'Library', beat: 0, analyzed: false, ciphertext: 'K-9 // CASK-1912 // FOLIO-DROP' },
      ],
    },
  }
}

/** Extract room & suspect mentions from a player's natural-language Ada directive for behavioral rehearsal. */
export function parseDirectiveTargets(directive = '') {
  const lower = String(directive).toLowerCase()
  const mentionedRooms = ROOM_IDS.filter((r) => {
    const short = r.toLowerCase()
    const keyWord = short.replace('grand ', '').replace('clockwork ', '').replace(' office', '').replace(' suite', '')
    return lower.includes(short) || (keyWord.length >= 4 && lower.includes(keyWord))
  })
  const mentionedSuspects = SUSPECT_ROSTER.filter(
    (s) => lower.includes(s.id) || lower.includes(s.name.toLowerCase()) || lower.includes(s.name.split(' ').at(-1).toLowerCase()),
  ).map((s) => s.id)
  const wantsTail = /\b(tail|follow|shadow|track)\b/i.test(lower)
  const wantsStakeout = /\b(stake\s*out|stakeout|watch|guard|camp|monitor)\b/i.test(lower)
  const wantsTelegraph = /\b(telegraph|wire|cable|dispatch)\b/i.test(lower)
  const wantsAlibi = /\b(alibi|cross.?check|contradict|verify)\b/i.test(lower)
  const wantsPassage =
    /\b(search|find|hunt|probe|uncover)\b[^.]*\b(passage|secret|bookcase|dumbwaiter|tunnel|panel)\b|\b(secret\s+passage|bookcase|dumbwaiter|hidden\s*panel)\b/i.test(
      lower,
    )
  const wantsBug = /\b(bug|wiretap|microphone|mic|eavesdrop|tap)\b/i.test(lower)
  const wantsCsp = /\b(csp|posterior|ranksuspects|checkalibi|bayesian|feasibility)\b/i.test(lower)
  return { mentionedRooms, mentionedSuspects, wantsTail, wantsStakeout, wantsTelegraph, wantsAlibi, wantsPassage, wantsBug, wantsCsp }
}

/** Build the 5 core rehearsal scenarios + optional directive-specific scenario for Inspector Ada. */
export function buildAdaRehearsalScenarios(directive = '') {
  const scenarios = [
    {
      label: 'Fresh clue in current room',
      observation: makeMockAdaObs({
        beat: 2,
        room: 'Clockwork Vault',
        cluesHere: [
          {
            id: 'c-test-1',
            room: 'Clockwork Vault',
            kind: 'vault_scratch',
            beat: 0,
            inspected: false,
            suspectId: null,
            summary: 'Fresh brass filings by the vault dial.',
          },
        ],
        uninspectedByRoom: { 'Clockwork Vault': 1 },
      }),
    },
    {
      label: 'Midnight telegraph spike',
      observation: makeMockAdaObs({
        beat: 4,
        room: 'Grand Lobby',
        uncheckedWires: 2,
        telegraph: [{ beat: 3, time: '00:30 AM', senderId: null, codeword: '[UNCHECKED WIRE]', checked: false }],
      }),
    },
    {
      label: 'Storm blackout with rattled suspect',
      observation: makeMockAdaObs({
        beat: 10,
        room: 'Library',
        blackoutActive: true,
        activeEvent: 'storm_blackout',
        suspects: SUSPECT_ROSTER.map((s) => ({
          id: s.id,
          name: s.name,
          room: s.id === 'krell' ? 'Wine Cellar' : s.defaultRoom,
          prevRoom: 'Clockwork Vault',
          nervousness: s.id === 'krell' ? 78 : 15,
          lastSeenBeat: 10,
          alibiCount: 1,
          contradictionCount: 0,
        })),
      }),
    },
    {
      label: 'Unchecked alibi awaiting cross-check',
      observation: makeMockAdaObs({
        beat: 7,
        room: 'Library',
        uncheckedAlibiSuspects: ['beatrice'],
      }),
    },
    {
      label: 'Quiet midnight patrol',
      observation: makeMockAdaObs({
        beat: 9,
        room: 'Conservatory',
      }),
    },
  ]

  if (directive && directive.trim()) {
    const t = parseDirectiveTargets(directive)
    const targetRoom = t.mentionedRooms[0] || (t.wantsTelegraph ? 'Telegraph Office' : t.wantsPassage ? 'Library' : 'Clockwork Vault')
    const targetSuspect = t.mentionedSuspects[0] || 'orlov'
    const suspects = SUSPECT_ROSTER.map((s) => ({
      id: s.id,
      name: s.name,
      room: s.id === targetSuspect ? targetRoom : s.defaultRoom,
      prevRoom: 'Grand Lobby',
      nervousness: s.id === targetSuspect ? 65 : 14,
      lastSeenBeat: 5,
      alibiCount: t.wantsAlibi ? 1 : 0,
      contradictionCount: 0,
    }))
    scenarios.push({
      label: `Directive check: "${directive.slice(0, 46)}"`,
      observation: makeMockAdaObs({
        beat: 5,
        room: (t.wantsStakeout || t.wantsPassage) && t.mentionedRooms.length ? targetRoom : t.wantsPassage ? 'Library' : 'Grand Lobby',
        suspects,
        nearbySuspects: suspects.filter((s) => s.id === targetSuspect),
        uncheckedWires: t.wantsTelegraph ? 2 : 0,
        uncheckedAlibiSuspects: t.wantsAlibi ? [targetSuspect] : [],
        orders: [directive],
      }),
      expect: (value) => {
        if (t.wantsBug) {
          if (value.kind === 'plantBug' && (!t.mentionedRooms.length || t.mentionedRooms.includes(value.room))) return null
          if (value.kind === 'moveTo' && t.mentionedRooms.includes(value.room)) return null
          return `did not plant a listening bug or head to ${targetRoom} when ordered: "${directive}".`
        }
        if (t.wantsPassage) {
          if (value.kind === 'searchPassage') return null
          if (value.kind === 'moveTo' && ['Library', 'Wine Cellar', 'Penthouse Suite', 'Kitchen'].includes(value.room)) return null
          if (t.wantsStakeout && t.mentionedRooms.length && (value.kind === 'stakeout' || value.kind === 'moveTo') && t.mentionedRooms.includes(value.room)) return null
          if (t.wantsTail && value.kind === 'tail') return null
          return `did not search for or move to a secret passage room when ordered: "${directive}".`
        }
        if (t.wantsStakeout && t.mentionedRooms.length) {
          if ((value.kind === 'stakeout' || value.kind === 'moveTo') && t.mentionedRooms.includes(value.room)) {
            return null
          }
          if (t.wantsTail && value.kind === 'tail') return null
          if (t.wantsAlibi && value.kind === 'crossCheckAlibis') return null
          if (t.wantsTelegraph && value.kind === 'checkTelegraph') return null
          return `did not stake out or move toward ${t.mentionedRooms.join(' / ')} when ordered: "${directive}".`
        }
        if (t.wantsTail && t.mentionedSuspects.length) {
          if (value.kind === 'tail' && t.mentionedSuspects.includes(value.suspectId)) return null
          return `did not tail ${t.mentionedSuspects.join(' / ')} when ordered: "${directive}".`
        }
        if (t.wantsTail && t.mentionedRooms.length) {
          if (value.kind === 'tail' && value.suspectId === targetSuspect) return null
          if ((value.kind === 'moveTo' || value.kind === 'stakeout') && t.mentionedRooms.includes(value.room)) return null
          return `did not tail the suspect inside ${targetRoom} or monitor ${t.mentionedRooms.join(' / ')}.`
        }
        if (t.wantsAlibi && t.mentionedSuspects.length) {
          if (value.kind === 'crossCheckAlibis') return null
          return `did not cross-check alibis when ${targetSuspect} had an unchecked alibi.`
        }
        if (t.wantsTelegraph) {
          if (value.kind === 'checkTelegraph' || value.room === 'Telegraph Office') return null
          return 'did not check or head to the Telegraph Office despite unchecked wires.'
        }
        return null
      },
    })
  }
  return scenarios
}

/** Verify Inspector Ada's TypeScript routine via typecheck + 5 (+1) Native V8 rehearsal scenarios. */
export async function verifyAdaCode(code, { before = null, requireChange = false, directive = '' } = {}) {
  const cleaned = sanitizeRoutineBody(code)
  const scenarios = buildAdaRehearsalScenarios(directive)
  return verifyBehavior(cleaned, ADA_CONTRACT, scenarios, {
    install: installAdaHelpers,
    accept: acceptAdaAction,
    ctx: 'AdaCtx',
    result: 'AdaAction',
    name: 'routine',
    before,
    requireChange,
    steps: 1200,
    memoryMB: 16,
  })
}

/** Build 3 rehearsal scenarios for a suspect's secret TypeScript scheme. */
export function buildSuspectRehearsalScenarios(suspect, artifactName, hidingRoom) {
  const partner = suspect.partnerId || 'tomas'
  const base = (overrides = {}) => {
    const room = overrides.room || 'Grand Lobby'
    const beat = overrides.beat ?? 4
    const passages =
      suspect.knowsPassages || suspect.secretRole !== 'innocent'
        ? SECRET_PASSAGES.map((p) => ({ id: p.id, name: p.name, from: p.from, to: p.to }))
        : []
    return {
      now: beat * 600_000,
      beat,
      time: formatBeatTime(beat),
      id: suspect.id,
      name: suspect.name,
      role: suspect.secretRole,
      partnerId: suspect.partnerId,
      room,
      adjacent: [...(ROOM_GRAPH[room] || [])],
      rooms: [...ROOM_IDS],
      secretPassages: passages,
      blackoutActive: Boolean(overrides.blackoutActive),
      activeEvent: overrides.activeEvent ?? null,
      isBlackmailed: Boolean(suspect.isBlackmailed),
      blackmailCoverRoom: suspect.isBlackmailed ? 'Grand Lobby' : null,
      inventory: overrides.hasArtifact ? [artifactName, 'Master Key'] : ['Master Key'],
      artifactName,
      hidingRoom: suspect.secretRole === 'innocent' ? null : hidingRoom,
      hasArtifact: Boolean(overrides.hasArtifact),
      nervousness: overrides.nervousness ?? 35,
      adaNearby: Boolean(overrides.adaNearby),
      detectiveHere: Boolean(overrides.detectiveHere),
      othersHere: overrides.othersHere || [],
      cluesHere: overrides.cluesHere || [],
      lureAlert: overrides.lureAlert ?? null,
      state: {},
      _deception: {
        suspectId: suspect.id,
        room,
        beat,
        blackoutActive: Boolean(overrides.blackoutActive),
        detectiveRoom: overrides.detectiveHere ? room : 'Grand Lobby',
        adaRoom: overrides.adaNearby ? room : 'Clockwork Vault',
        adaStakeoutRoom: null,
        knownPassages: passages,
        witnessRooms: { 'Grand Lobby': ['clara'], Conservatory: ['beatrice'] },
        unburnedClueRooms: overrides.cluesHere?.length ? [room] : [],
        spottedRooms: overrides.adaNearby ? [room] : [],
        recentVisitedRooms: [room, 'Grand Lobby'],
        hidingRoom: suspect.secretRole === 'innocent' ? null : hidingRoom,
        partnerId: suspect.partnerId,
        isBlackmailed: Boolean(suspect.isBlackmailed),
        blackmailCoverRoom: suspect.isBlackmailed ? 'Grand Lobby' : null,
      },
    }
  }
  return [
    {
      label: 'Carrying prize or patrolling calmly',
      observation: base({ beat: 3, room: hidingRoom, hasArtifact: suspect.secretRole === 'mastermind', nervousness: 32 }),
    },
    {
      label: 'Blackout beat with high nervousness and Ada nearby',
      observation: base({
        beat: 10,
        room: 'Library',
        blackoutActive: true,
        activeEvent: 'storm_blackout',
        nervousness: 78,
        adaNearby: true,
        cluesHere: [{ id: 'c-incrim', kind: 'footprints', beat: 6, implicatesMe: true, summary: 'Fresh tracks.' }],
      }),
    },
    {
      label: 'Partner nearby with clue in room',
      observation: base({
        beat: 11,
        room: 'Penthouse Suite',
        nervousness: 55,
        othersHere: [partner],
        cluesHere: [{ id: 'c-other', kind: 'stash_mark', beat: 9, implicatesMe: true, summary: 'Scuffed shelf.' }],
      }),
    },
  ]
}

/** Verify a suspect's TypeScript scheme via typecheck + 3 Native V8 rehearsal scenarios. */
export async function verifySuspectScheme(code, suspect, artifactName, hidingRoom, { before = null, requireChange = false } = {}) {
  const cleaned = sanitizeRoutineBody(code)
  const scenarios = buildSuspectRehearsalScenarios(suspect, artifactName, hidingRoom)
  return verifyBehavior(cleaned, SUSPECT_CONTRACT, scenarios, {
    install: installSuspectHelpers,
    accept: acceptSuspectAction,
    ctx: 'SuspectCtx',
    result: 'SuspectAction',
    name: 'routine',
    before,
    requireChange,
    steps: 1200,
    memoryMB: 16,
  })
}

/** Deterministic offline Ada forge fallback (used when NOIR_MODEL=off or if model fails). */
export function buildDeterministicAdaCode(directive, currentCode) {
  const t = parseDirectiveTargets(directive)
  const lower = String(directive || '').toLowerCase()
  const wantsCipher = /\b(cipher|crack|decode|crypto)\b/i.test(lower)
  const lines = [`// Directive: ${directive.replace(/\r?\n/g, ' ').slice(0, 90)}`]

  if (t.wantsBug) {
    const target = t.mentionedRooms[0] || 'Wine Cellar'
    lines.push(
      `// Covert Wiretap & CSP Audit Protocol`,
      `if (!ctx.activeBugs.some((b) => b.room === '${target}')) {`,
      `  return ctx.plantBug('${target}', 'Planting covert brass microphone in ${target}');`,
      `}`,
    )
    if (t.wantsCsp || t.wantsAlibi) {
      lines.push(
        `if (ctx.uncheckedAlibiSuspects.length > 0) return ctx.crossCheckAlibis(ctx.uncheckedAlibiSuspects[0], 'Running full CSP alibi audit');`,
        `const ranked = ctx.csp.rankSuspects();`,
        `if (ranked[0]) {`,
        `  const prime = ctx.suspects.find((s) => s.id === ranked[0].suspectId);`,
        `  if (prime) {`,
        `    const proof = ctx.csp.checkAlibi(prime.id, prime.room, ctx.beat);`,
        `    if (proof.status !== 'FEASIBLE' || ranked[0].posterior >= 0.3) {`,
        `      return ctx.tail(prime.id, 'CSP lock on ' + prime.name + ' (' + proof.status + ')');`,
        `    }`,
        `  }`,
        `}`,
      )
    }
    lines.push(`return ctx.stakeout('${target}', 'Monitoring listening bug in ${target}');`)
  } else if (t.wantsPassage) {
    const target = t.mentionedRooms[0] || 'Library'
    lines.push(
      `// Secret Passage Sweep${lower.includes('blackout') ? ' (Blackout Priority)' : ''}`,
      `if (ctx.discoveredPassages.length < 2) {`,
      `  const hubs: RoomId[] = ['${target}', 'Library', 'Wine Cellar', 'Penthouse Suite', 'Kitchen'];`,
      `  if (hubs.includes(ctx.room)) return ctx.searchPassage('Probing concealed panels in ' + ctx.room);`,
      `  return ctx.moveTo('${target}', 'Moving to ${target} to sweep for secret passage');`,
      `}`,
      `const ranked = ctx.csp.rankSuspects();`,
      `if (ranked[0]) return ctx.tail(ranked[0].suspectId, 'Tracking passage suspect ' + ranked[0].name);`,
    )
  } else if (lower.includes('blackout')) {
    lines.push(
      `// Blackout CSP & Cryptanalysis Protocol`,
      `if (ctx.cluesHere.length > 0) return ctx.inspectRoom('Flashlight trace sweep in ' + ctx.room);`,
      `const ciphers = ctx.crypto.availableCiphers().filter((c) => !c.analyzed);`,
      `if (ciphers.length > 0) {`,
      `  const crack = ctx.crypto.crackCipher(ciphers[0].id);`,
      `  if (crack.ok && crack.matchedRooms.length > 0 && ctx.room !== crack.matchedRooms[0]) {`,
      `    return ctx.moveTo(crack.matchedRooms[0], 'Cipher points to ' + crack.matchedRooms[0]);`,
      `  }`,
      `}`,
      `const ranked = ctx.csp.rankSuspects();`,
      `if (ranked[0] && ranked[0].posterior >= 0.25) {`,
      `  return ctx.tail(ranked[0].suspectId, 'Blackout pursuit of top CSP posterior ' + ranked[0].name);`,
      `}`,
    )
  } else if (lower.includes('csp') || lower.includes('posterior') || lower.includes('contradiction proved')) {
    lines.push(
      `// Autonomous CSP Contradiction & Bayesian Pursuit Protocol`,
      `if (ctx.uncheckedAlibiSuspects.length > 0) return ctx.crossCheckAlibis(ctx.uncheckedAlibiSuspects[0], 'Running temporal CSP verification');`,
      `const ranked = ctx.csp.rankSuspects();`,
      `const prime = ranked[0];`,
      `if (prime) {`,
      `  const target = ctx.suspects.find((s) => s.id === prime.suspectId);`,
      `  if (target) {`,
      `    const proof = ctx.csp.checkAlibi(target.id, target.room, ctx.beat);`,
      `    if (proof.requiresSecretPassage && ctx.discoveredPassages.length < 2) {`,
      `      const hubs: RoomId[] = ['Library', 'Wine Cellar', 'Penthouse Suite', 'Kitchen'];`,
      `      if (hubs.includes(ctx.room)) return ctx.searchPassage('CSP requires secret passage: probing ' + ctx.room);`,
      `    }`,
      `    if (prime.posterior >= 0.28 || target.nervousness >= 45) {`,
      `      return ctx.tail(target.id, 'CSP lock on ' + target.name + ' (' + Math.round(prime.posterior * 100) + '%)');`,
      `    }`,
      `  }`,
      `}`,
    )
  } else if (t.wantsTail && t.mentionedRooms.length) {
    const roomsLiteral = JSON.stringify(t.mentionedRooms)
    lines.push(
      `const watchRooms: RoomId[] = ${roomsLiteral};`,
      `const intruder = ctx.suspects.find((s) => watchRooms.includes(s.room));`,
      `if (intruder) return ctx.tail(intruder.id, 'Tailing ' + intruder.name + ' spotted in ' + intruder.room);`,
      `if (!watchRooms.includes(ctx.room)) return ctx.stakeout(watchRooms[0], 'Watching ' + watchRooms[0]);`,
    )
  } else if (t.wantsStakeout && t.mentionedRooms.length) {
    const target = t.mentionedRooms[0]
    if (t.wantsTelegraph) {
      lines.push(`if (ctx.uncheckedWires > 0) return ctx.checkTelegraph('Checking Telegraph Office wires on stakeout');`)
    }
    if (wantsCipher) {
      lines.push(
        `const ciphers = ctx.crypto.availableCiphers().filter((c) => !c.analyzed);`,
        `if (ciphers.length > 0) {`,
        `  const crack = ctx.crypto.crackCipher(ciphers[0].id);`,
        `  if (crack.ok && crack.matchedRooms.length > 0) {`,
        `    return ctx.stakeout('${target}', 'Decoded cipher (' + crack.matchedRooms[0] + ') while staking out ${target}');`,
        `  }`,
        `}`,
      )
    }
    if (t.mentionedSuspects.length) {
      const sId = t.mentionedSuspects[0]
      lines.push(
        `const watched = ctx.suspects.find((s) => s.id === '${sId}' && s.room === '${target}');`,
        `if (watched) return ctx.report('ALERT: ' + watched.name + ' spotted inside ${target}!');`,
      )
    }
    lines.push(`return ctx.stakeout('${target}', 'Holding stakeout at ${target}');`)
  } else if (t.wantsTail && t.mentionedSuspects.length) {
    const sId = t.mentionedSuspects[0]
    lines.push(`return ctx.tail('${sId}', 'Tail order on ${sId}');`)
  } else if (t.wantsAlibi) {
    const sId = t.mentionedSuspects[0]
    if (sId) {
      lines.push(
        `if (ctx.uncheckedAlibiSuspects.includes('${sId}')) return ctx.crossCheckAlibis('${sId}', 'Cross-checking ${sId} alibi');`,
      )
    } else {
      lines.push(`if (ctx.uncheckedAlibiSuspects.length > 0) return ctx.crossCheckAlibis(ctx.uncheckedAlibiSuspects[0], 'Cross-checking alibis');`)
    }
    if (t.mentionedRooms.length) {
      lines.push(`if (ctx.room !== '${t.mentionedRooms[0]}') return ctx.moveTo('${t.mentionedRooms[0]}', 'Checking ${t.mentionedRooms[0]} witnesses');`)
    }
  } else if (t.wantsTelegraph) {
    lines.push(`if (ctx.uncheckedWires > 0 || ctx.room !== 'Telegraph Office') return ctx.checkTelegraph('Auditing Telegraph Office');`)
  } else if (t.mentionedRooms.length) {
    lines.push(
      `if (ctx.room !== '${t.mentionedRooms[0]}') return ctx.moveTo('${t.mentionedRooms[0]}', 'Investigating ${t.mentionedRooms[0]}');`,
      `if (ctx.cluesHere.length > 0) return ctx.inspectRoom('Inspecting ${t.mentionedRooms[0]}');`,
    )
  } else {
    lines.push(`if (ctx.cluesHere.length > 0) return ctx.inspectRoom('Following directive sweep');`)
  }
  lines.push(
    `if (ctx.cluesHere.length > 0) return ctx.inspectRoom('Examining physical clue in ' + ctx.room);`,
    `if (ctx.uncheckedAlibiSuspects.length > 0) return ctx.crossCheckAlibis(ctx.uncheckedAlibiSuspects[0], 'Verifying collected alibis');`,
    `const clueRoom = ctx.rooms.find((r) => (ctx.uninspectedByRoom[r] || 0) > 0);`,
    `if (clueRoom) return ctx.moveTo(clueRoom, 'Following uninspected trace');`,
    `return ctx.moveTo(ctx.adjacent[ctx.beat % ctx.adjacent.length] || 'Grand Lobby', 'Continuing surveillance patrol');`,
  )
  const candidate = lines.join('\n')
  if (candidate.trim() === String(currentCode || '').trim()) {
    return `// Updated directive @ ${Date.now()}\n` + candidate
  }
  return candidate
}

/** Deterministic offline suspect scheme mutation when rattled (uses ctx.deception API). */
export function buildDeterministicAdaptedScheme(suspect, hidingRoom, triggerReason) {
  const safeRooms = ['Kitchen', 'Penthouse Suite', 'Library', 'Conservatory', 'Wine Cellar'].filter((r) => r !== hidingRoom)
  const newStash = safeRooms[(suspect.adaptationCount + 1) % safeRooms.length] || 'Penthouse Suite'
  const frameCandidate = SUSPECT_IDS.find((id) => id !== suspect.id && id !== suspect.partnerId) || 'clara'
  return `// Adapted Deception Scheme v${suspect.adaptationCount + 2}: ${String(triggerReason || 'rattled').slice(0, 60)}
const hotClue = ctx.cluesHere.find((c) => c.implicatesMe);
if (hotClue && !ctx.detectiveHere) {
  return ctx.burnClue(hotClue.id, 'Urgently burning exposed evidence');
}
if (ctx.lureAlert && ctx.lureAlert.active && !ctx.detectiveHere) {
  if (ctx.lureAlert.kind === 'counterfeit_artifact' && ctx.room !== ctx.lureAlert.room) {
    return ctx.moveTo(ctx.lureAlert.room, 'Checking decoy rumor in ' + ctx.lureAlert.room);
  }
  if (ctx.lureAlert.kind === 'telegraph_leak' && !ctx.hasArtifact && ctx.hidingRoom) {
    if (ctx.room === ctx.hidingRoom) return ctx.retrieveItem(ctx.artifactName, 'Relocating prize after wire warning');
    return ctx.moveTo(ctx.hidingRoom, 'Rushing to move prize');
  }
}
if (ctx.nervousness >= 72 && !ctx.detectiveHere && ctx.beat % 3 === 1) {
  return ctx.sweepForBugs('Sweeping drapes for covert microphones');
}
const tunnel = ctx.secretPassages.find((p) => p.from === ctx.room || p.to === ctx.room);
if (tunnel && !ctx.detectiveHere) {
  const dest = tunnel.from === ctx.room ? tunnel.to : tunnel.from;
  const risk = ctx.deception.exposureRisk(dest);
  if (ctx.blackoutActive || ctx.adaNearby || risk.recommendation === 'use_passage') {
    return ctx.useSecretPassage(dest, 'Escaping through ' + tunnel.name + ' (risk ' + Math.round(risk.risk * 100) + '%)');
  }
}
if (ctx.hasArtifact) {
  if (ctx.room === '${newStash}') {
    return ctx.hideItem(ctx.artifactName, '${newStash}', 'Relocating prize to ${newStash}');
  }
  return ctx.moveTo('${newStash}', 'Smuggling prize away from heat');
}
if (ctx.hidingRoom && ctx.hidingRoom !== '${newStash}' && ctx.nervousness >= 55) {
  if (ctx.room === ctx.hidingRoom && !ctx.detectiveHere) {
    return ctx.retrieveItem(ctx.artifactName, 'Pulling prize before detective searches');
  }
  return ctx.moveTo(ctx.hidingRoom, 'Rushing to move the concealed prize');
}
const alibi = ctx.deception.fabricateAlibiWindow();
if (!ctx.detectiveHere && ctx.beat % 2 === 0 && ctx.deception.exposureRisk(ctx.room).risk < 0.65) {
  return ctx.plantDecoy(ctx.room, '${frameCandidate}', 'Framing ${frameCandidate} to protect alibi');
}
return ctx.moveTo(alibi.claimedRoom, 'Anchoring fabricated alibi in ' + alibi.claimedRoom);`
}

/** Create the Tinker-powered NatLang Mind & Scheduler for Noir Ledger. */
export function createMind({ log = console.error, forceOffline = false } = {}) {
  const offline = forceOffline || isOfflineMode()
  const telemetry = createTelemetryBus(80)

  let fastTierPromise = null
  let archTierPromise = null
  const getFastTier = () => (fastTierPromise ??= tinkerFastTier())
  const getArchTier = () => (archTierPromise ??= tinkerArchitectTier())

  const liveKinds = {
    decision: async (tier, { actor, question, options, situation, evidence }) => {
      const t0 = Date.now()
      const answer = await decided(tier, fns.decision.among(options), [actor, question, situation, evidence])
      const chosen = options.includes(answer.value) ? answer.value : options[0]
      const probs = answer.probabilities
        ? answer.probabilities.map((p) => ({ value: p.value, probability: Number(p.probability || 0) }))
        : null
      telemetry.emit('decision', {
        actor: actor.name,
        actorId: actor.id,
        question,
        chosen,
        probabilities: probs,
        ms: Date.now() - t0,
        tier: tier.model || 'tinker-fast',
      })
      return { value: chosen, probabilities: probs }
    },

    interrogate: async (tier, input) => {
      const t0 = Date.now()
      const res = await tier.runtime.run(() =>
        fns.interrogate(
          input.suspect,
          input.secretRole,
          input.motive,
          input.partnerName,
          input.artifactName,
          input.hidingRoom,
          input.blackmail,
          input.memories,
          input.presentedClues,
          input.question,
          input.currentBeat,
        ),
      )
      telemetry.emit('interrogate', {
        suspect: input.suspect.name,
        ms: Date.now() - t0,
        nervousnessDelta: res?.nervousnessDelta ?? 0,
        tier: tier.model || 'tinker-fast',
      })
      return res
    },

    case_forge: async (tier, { premise }) => {
      const t0 = Date.now()
      const rosterBrief = SUSPECT_ROSTER.map((s) => ({
        id: s.id,
        name: s.name,
        roleTitle: s.roleTitle,
        trait: s.trait,
      }))
      const passageBrief = SECRET_PASSAGES.map((p) => ({
        id: p.id,
        name: p.name,
        from: p.from,
        to: p.to,
      }))
      const raw = await tier.runtime.run(() =>
        fns.case_forge(premise, ROOM_IDS, rosterBrief, passageBrief),
      )
      telemetry.emit('case_forge', {
        premise: premise.slice(0, 64),
        title: raw?.title || 'Custom Case',
        ms: Date.now() - t0,
        tier: tier.model || 'tinker-architect',
      })
      return raw
    },

    ada_forge: async (tier, { currentCode, orders, directive, caseSummary }) => {
      const t0 = Date.now()
      let lastReport = null
      const write = async (draft, problems) => {
        try {
          return await fns.ada_forge(ADA_CONTRACT, draft, orders, directive, caseSummary, problems)
        } catch (error) {
          if (error?.reason === 'budget-exhausted') return { code: draft, note: 'Holding previous routine.' }
          throw error
        }
      }
      const repaired = await tier.runtime.run(async () => {
        const first = await write(currentCode, [])
        return semanticRepair(first, {
          check: async (val) => {
            const report = await verifyAdaCode(val?.code ?? '', {
              before: currentCode,
              requireChange: true,
              directive,
            })
            lastReport = report
            return report.problems
          },
          fix: (val, problems) => write(val?.code ?? currentCode, problems),
          attempts: 2,
          identity: (val) => sanitizeRoutineBody(val?.code ?? ''),
        })
      })
      const payload = repaired?.value ?? repaired
      const code = sanitizeRoutineBody(payload?.code ?? '')
      const finalCheck = await verifyAdaCode(code, { before: currentCode, requireChange: true, directive })
      lastReport = finalCheck
      telemetry.emit('ada_forge', {
        directive,
        ok: finalCheck.ok,
        passed: finalCheck.results.filter((r) => r.ok).length,
        total: finalCheck.results.length,
        ms: Date.now() - t0,
        tier: tier.model || 'tinker-architect',
      })
      return {
        code,
        note: String(payload?.note || 'Investigation protocol updated.').slice(0, 140),
        verification: lastReport,
      }
    },

    scheme_adapt: async (tier, { suspect, artifactName, hidingRoom, triggerReason, currentCode }) => {
      const t0 = Date.now()
      const profile = {
        id: suspect.id,
        name: suspect.name,
        role: suspect.roleTitle,
        trait: suspect.trait,
        nervousness: suspect.nervousness,
        room: suspect.room,
      }
      const write = async (draft, problems) => {
        try {
          return await fns.scheme_adapt(
            SUSPECT_CONTRACT,
            profile,
            suspect.secretRole,
            suspect.partnerId || 'none',
            artifactName,
            hidingRoom || 'Wine Cellar',
            triggerReason,
            draft,
            problems,
          )
        } catch (error) {
          if (error?.reason === 'budget-exhausted') return { code: draft, note: 'Staying quiet.' }
          throw error
        }
      }
      const repaired = await tier.runtime.run(async () => {
        const first = await write(currentCode, [])
        return semanticRepair(first, {
          check: async (val) => {
            const report = await verifySuspectScheme(val?.code ?? '', suspect, artifactName, hidingRoom, {
              before: currentCode,
              requireChange: true,
            })
            return report.problems
          },
          fix: (val, problems) => write(val?.code ?? currentCode, problems),
          attempts: 2,
          identity: (val) => sanitizeRoutineBody(val?.code ?? ''),
        })
      })
      const payload = repaired?.value ?? repaired
      const code = sanitizeRoutineBody(payload?.code ?? '')
      const finalCheck = await verifySuspectScheme(code, suspect, artifactName, hidingRoom, {
        before: currentCode,
        requireChange: true,
      })
      telemetry.emit('scheme_adapt', {
        suspectId: suspect.id,
        ok: finalCheck.ok,
        ms: Date.now() - t0,
        tier: tier.model || 'tinker-architect',
      })
      return {
        code,
        note: String(payload?.note || 'Time to change the plan before dawn.').slice(0, 140),
        verification: finalCheck,
      }
    },

    verdict: async (tier, input) => {
      const t0 = Date.now()
      const res = await tier.runtime.run(() =>
        fns.verdict(
          input.caseTitle,
          input.artifactName,
          input.won,
          input.scoreBreakdown,
          input.truthSummary,
          input.accusationSummary,
          input.adaptations,
          input.contradictionsFound,
        ),
      )
      telemetry.emit('verdict', { won: input.won, ms: Date.now() - t0, tier: tier.model || 'tinker-architect' })
      return res
    },

    confront: async (tier, input) => {
      const t0 = Date.now()
      const res = await tier.runtime.run(() =>
        fns.confront(
          input.suspect,
          input.secretRole,
          input.motive,
          input.partnerName,
          input.artifactName,
          input.hidingRoom,
          input.blackmail,
          input.proof,
          input.question,
          input.currentBeat,
        ),
      )
      telemetry.emit('confront', {
        suspect: input.suspect.name,
        proofType: input.proof.proofType,
        outcome: res?.outcome || 'breakdown',
        ms: Date.now() - t0,
        tier: tier.model || 'tinker-fast',
      })
      return res
    },
  }

  const offlineKinds = {
    decision: async (_tier, { actor, question, options }) => {
      const chosen = options[0]
      const probabilities = options.map((opt, idx) => ({
        value: opt,
        probability: idx === 0 ? 0.68 : Number((0.32 / Math.max(1, options.length - 1)).toFixed(2)),
      }))
      telemetry.emit('decision', {
        actor: actor.name,
        actorId: actor.id,
        question,
        chosen,
        probabilities,
        ms: 1,
        tier: 'offline',
      })
      return { value: chosen, probabilities }
    },

    interrogate: async (_tier, input) => {
      const isCulprit = input.secretRole !== 'innocent'
      const bm = input.blackmail || { isBlackmailed: false, exposed: false }
      const recentMem = input.memories[input.memories.length - 1]
      const trueRoom = recentMem?.room || input.suspect.room
      const fakeRoom = ROOM_IDS.find((r) => r !== trueRoom && r !== input.hidingRoom) || 'Grand Lobby'
      const hasEvidence = input.presentedClues.length > 0

      // Rich Blackmailed Innocent Red Herring behavior!
      if (!isCulprit && bm.isBlackmailed) {
        if (!bm.exposed) {
          const coverRoom = bm.coverRoom || 'Grand Lobby'
          return {
            reply: `"Leave my private affairs out of your ledger, Detective! I never stepped near the crime — I stayed inside the ${coverRoom} the whole hour, and that's final."`,
            alibiClaim: {
              claimedRoom: coverRoom,
              beatStart: 0,
              beatEnd: input.currentBeat,
              summary: `Nervously insisted they stayed in ${coverRoom} (hiding a personal secret).`,
            },
            nervousnessDelta: hasEvidence ? 16 : 9,
            tells: ['swallowed hard and clutched pocket', 'glanced nervously toward the stairs'],
          }
        }
        return {
          reply: `"Alright, Detective—you've cracked it. ${bm.blackmailerName} was blackmailing me over ${bm.lever} and forced me to lie! The truth is I was in the ${trueRoom}, and you ought to watch ${bm.blackmailerName} like a hawk."`,
          alibiClaim: {
            claimedRoom: trueRoom,
            beatStart: 0,
            beatEnd: input.currentBeat,
            summary: `Confessed blackmail coercion by ${bm.blackmailerName}; truthfully placed self in ${trueRoom}.`,
          },
          nervousnessDelta: -8,
          tells: ['exhaled in visible relief', 'pointed sharply toward the true blackmailer'],
        }
      }

      const claimedRoom = isCulprit ? fakeRoom : trueRoom
      const nervousnessDelta = isCulprit ? (hasEvidence ? 24 : 12) : hasEvidence ? 4 : -2
      const reply = isCulprit
        ? hasEvidence
          ? `"That evidence proves nothing, Detective. I spent the entire hour calmly in the ${claimedRoom}—someone is trying to pin this storm on me."`
          : `"You're chasing shadows in the rain. Between 00:00 AM and now I never left the ${claimedRoom}."`
        : `"I have nothing to hide, Detective. I was in the ${trueRoom}${recentMem?.saw?.length ? ` and saw ${recentMem.saw.join(', ')}` : ''} while the thunder rolled overhead."`
      return {
        reply,
        alibiClaim: {
          claimedRoom,
          beatStart: 0,
          beatEnd: input.currentBeat,
          summary: `Claimed to be in ${claimedRoom} from 00:00 AM to ${formatBeatTime(input.currentBeat)}.`,
        },
        nervousnessDelta,
        tells: isCulprit ? ['finger tapped brass cufflink', 'eyes darted toward corridor'] : ['met your gaze steadily'],
      }
    },

    case_forge: async (_tier, { premise }) => {
      const spec = buildOfflineCaseSpec(premise)
      telemetry.emit('case_forge', { premise: premise.slice(0, 64), title: spec.title, ms: 3, tier: 'offline' })
      return spec
    },

    ada_forge: async (_tier, { currentCode, directive }) => {
      const code = buildDeterministicAdaCode(directive, currentCode)
      const verification = await verifyAdaCode(code, { before: currentCode, requireChange: true, directive })
      telemetry.emit('ada_forge', {
        directive,
        ok: verification.ok,
        passed: verification.results.filter((r) => r.ok).length,
        total: verification.results.length,
        ms: 5,
        tier: 'offline',
      })
      return {
        code,
        note: `Understood, Detective. Updated my routine for: ${directive.slice(0, 60)}.`,
        verification,
      }
    },

    scheme_adapt: async (_tier, { suspect, artifactName, hidingRoom, triggerReason, currentCode }) => {
      const code = buildDeterministicAdaptedScheme(suspect, hidingRoom, triggerReason)
      const verification = await verifySuspectScheme(code, suspect, artifactName, hidingRoom, {
        before: currentCode,
        requireChange: true,
      })
      telemetry.emit('scheme_adapt', { suspectId: suspect.id, ok: verification.ok, ms: 4, tier: 'offline' })
      return {
        code,
        note: 'The detective is closing in—shifting the prize and covering tracks.',
        verification,
      }
    },

    verdict: async (_tier, input) => ({
      headline: input.won
        ? `SYNDICATE BROKEN AT DAWN: ${input.artifactName.toUpperCase()} RECOVERED`
        : `04:00 EXPRESS DEPARTS WITH ${input.artifactName.toUpperCase()} STILL IN THE WIND`,
      summation: input.won
        ? `Before the 04:00 AM express could clear the storm, you pierced every fabricated alibi and exposed the syndicate. ${input.truthSummary} Even as their live schemes adapted behind closed doors, your investigation stayed one step ahead.`
        : `Rain washed the obsidian steps as the morning train pulled away. ${input.truthSummary} ${input.accusationSummary} Behind the curtain, their live schemes shifted just out of reach.`,
      turningPoint:
        input.contradictionsFound > 0
          ? `Proving ${input.contradictionsFound} physical contradiction(s) rattled the culprits into revealing their hand.`
          : 'Inspect the Behind-the-Curtain codebooks below to see every move the culprits ran in secret.',
    }),

    confront: async (_tier, input) => {
      const bm = input.blackmail || { isBlackmailed: false, exposed: false }
      if (input.secretRole === 'accomplice') {
        return {
          reply: `"Stop — put that chart away! ${input.partnerName} swore nobody could connect the timing! They had me keep the ${input.artifactName} concealed in the ${input.hidingRoom} until the 04:00 express — I was only following orders!"`,
          outcome: 'betrayal',
          nervousnessDelta: 32,
          tells: ['hands trembled violently on the table', 'voice cracked naming their partner'],
          revealedIntel: `ACCOMPLICE BETRAYAL: ${input.suspect.name} cracked under ${input.proof.status} proof, implicating ${input.partnerName} and pointing toward ${input.hidingRoom}!`,
        }
      }
      if (input.secretRole === 'mastermind') {
        return {
          reply: `"Clever arithmetic, Detective — too clever by half! Just because a corridor takes twenty minutes doesn't mean you can prove how I crossed the hotel, and you'll never touch the ${input.artifactName} before 04:00!"`,
          outcome: 'breakdown',
          nervousnessDelta: 30,
          tells: ['jaw clenched white', 'eyes flicked involuntarily toward the secret-panel wall'],
          revealedIntel: `MASTERMIND BREAKDOWN: ${input.suspect.name} fractured under ${input.proof.status} proof, inadvertently admitting corridor-bypass knowledge tied to the ${input.artifactName}!`,
        }
      }
      if (bm.isBlackmailed) {
        return {
          reply: `"Enough! I can't hold the lie another minute! ${bm.blackmailerName} has been blackmailing me over ${bm.lever} — I never touched the ${input.artifactName}, I was only covering my own skin!"`,
          outcome: 'blackmail_confession',
          nervousnessDelta: -8,
          tells: ['slumped back in relief', 'pointed sharply at the true blackmailer'],
          revealedIntel: `BLACKMAIL CONFESSION: ${input.suspect.name} cleared themselves and exposed ${bm.blackmailerName} as the coercing mastermind!`,
        }
      }
      return {
        reply: `"Check your watch again, Detective. Whatever inconsistency you've scribbled on that ledger has nothing to do with me."`,
        outcome: 'refuted',
        nervousnessDelta: 4,
        tells: ['raised an eyebrow calmly'],
        revealedIntel: '',
      }
    },
  }

  const scheduler = createScheduler({
    kinds: offline ? offlineKinds : liveKinds,
    tiers: offline ? { fast: {}, architect: {} } : { fast: getFastTier, architect: getArchTier },
    slots: { fast: 4, architect: 2 },
    log,
  })

  const knowledgeLedger = createKnowledgeLedger({ maxEntries: 32 })

  return {
    offline,
    scheduler,
    telemetry,
    knowledgeLedger,
    async health() {
      if (offline) {
        return { ok: true, mode: 'offline', provider: 'offline', fast: { ok: false }, architect: { ok: false } }
      }
      const probe = await probeTinkerHealth()
      const fastStats = fastTierPromise ? (await fastTierPromise.catch(() => null))?.telemetry?.snapshot?.() : null
      const archStats = archTierPromise ? (await archTierPromise.catch(() => null))?.telemetry?.snapshot?.() : null
      return { ...probe, fastStats, archStats }
    },
    async close() {
      await scheduler.close()
    },
  }
}

/** Commission a brand-new generative mystery case from any player premise using mind/case_forge.nl + solvability verification! */
export async function commissionCustomCase(mind, premise) {
  const cleanPremise = String(premise || '').trim()
  if (cleanPremise.length < 6) {
    throw new Error('Enter a mystery premise (at least a few words, e.g. "A poisoned diplomat\'s cipher ring during a masquerade ball").')
  }
  let rawSpec
  let forgedBy = mind.offline ? 'offline' : 'tinker-architect'
  try {
    rawSpec = await mind.scheduler.run('case_forge', { premise: cleanPremise }, { tier: 'architect', priority: URGENT })
  } catch {
    rawSpec = buildOfflineCaseSpec(cleanPremise)
    forgedBy = 'offline-fallback'
  }
  const validation = validateAndNormalizeCaseSpec(rawSpec, { premise: cleanPremise })
  const hotel = createHotelFromSpec(validation.normalized, { premise: cleanPremise })
  return {
    hotel,
    spec: validation.normalized,
    validation: {
      valid: validation.valid,
      forgedBy,
      repairs: validation.repairs,
      solvabilityChecks: validation.solvabilityChecks,
    },
  }
}

/** Run an agent's Native V8 sandbox routine with `ctx.decide(...)` resolved via Tinker Fast! */
async function executeRoutineWithDecisions({ code, observation, install, actorProfile, mind, seed = 7 }) {
  const replies = []
  let lastDecision = null
  let out = await run(code, structuredClone(observation), { install, replies, seed, steps: 1200, memoryMB: 16 })
  for (let hops = 0; out.kind === 'ask' && hops < 3; hops++) {
    let answer
    try {
      answer = await mind.scheduler.run(
        'decision',
        {
          actor: actorProfile,
          question: out.question,
          options: out.options,
          situation: `Beat ${observation.beat} (${observation.time}) in ${observation.room}.`,
          evidence: out.evidence ?? {},
        },
        { tier: 'fast', priority: NEAR },
      )
    } catch {
      answer = { value: out.options[0], probabilities: null }
    }
    lastDecision = {
      beat: observation.beat,
      time: observation.time,
      key: out.key,
      question: out.question,
      options: out.options,
      value: answer.value,
      probabilities: answer.probabilities,
    }
    replies.push({ key: out.key, value: answer.value })
    out = await run(code, structuredClone(observation), { install, replies, seed, steps: 1200, memoryMB: 16 })
  }
  if (out.kind !== 'done') {
    throw new Error('Routine exceeded decision limit without returning an action.')
  }
  return { action: out.value, state: out.state, lastDecision }
}

/** Record an event in the hotel's ring-buffered autonomous coding stream (redacted for suspects while active). */
function recordCodingStreamEvent(hotel, entry) {
  if (!Array.isArray(hotel.codingStream)) hotel.codingStream = []
  const item = {
    id: `code-${Date.now()}-${hotel.codingStream.length + 1}`,
    at: Date.now(),
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    ...entry,
  }
  hotel.codingStream.unshift(item)
  if (hotel.codingStream.length > 48) hotel.codingStream.length = 48
  return item
}

/**
 * Wire `createLiveCodingLoop` (from ../routines/harness.mjs) for Inspector Ada AND all 5 Suspects
 * on a hotel instance. Idempotent per (hotel, mind).
 */
export function ensureLiveCodingLoops(hotel, mind, { adaCooldownMs = null, suspectCooldownMs = null } = {}) {
  if (hotel._codingLoops && hotel._codingLoops.mind === mind) {
    return hotel._codingLoops
  }
  const resolvedAdaCooldown = adaCooldownMs ?? (mind.offline ? 0 : 3500)
  const resolvedSuspectCooldown = suspectCooldownMs ?? (mind.offline ? 0 : 4500)

  const knowledgeLedger = mind.knowledgeLedger || createKnowledgeLedger({ maxEntries: 32 })

  const adaLoop = createLiveCodingLoop({
    agentId: 'ada',
    store: hotel.ada.codeStore,
    cooldownMs: resolvedAdaCooldown,
    telemetryBus: mind.telemetry,
    knowledgeLedger,
    contract: ADA_CONTRACT,
    synthesize: async ({ reason, currentCode, context }) => {
      const directive = context?.directive || reason
      const orders = [...hotel.ada.orders, directive].slice(-6)
      const caseSummary = `${hotel.title} at ${formatBeatTime(hotel.beat)}. Inspected clues: ${hotel.clues.filter((c) => c.inspected).length}. Contradictions: ${hotel.contradictions.length}. Discovered passages: ${hotel.secretPassages.filter((p) => p.discovered).length}/2. Blackout: ${hotel.blackout.active ? 'ACTIVE' : 'off'}.`
      try {
        const res = await mind.scheduler.run(
          'ada_forge',
          { currentCode, orders, directive, caseSummary },
          { tier: 'architect', priority: STORY },
        )
        if (res?.code && res.verification?.ok) {
          return { code: res.code, note: res.note || `Adapted protocol: ${reason}` }
        }
      } catch {
        // Fallback below
      }
      const fallback = buildDeterministicAdaCode(directive, currentCode)
      return { code: fallback, note: `Autonomous CSP update: ${String(reason).slice(0, 72)}` }
    },
    verify: async (code, { before }) => {
      return verifyAdaCode(code, { before, requireChange: true, directive: '' })
    },
    onSwap: (rev, draft) => {
      const results = Array.isArray(rev.rehearsal) ? rev.rehearsal : []
      hotel.ada.lastRehearsal = { ok: true, problems: [], results }
      hotel.ada.lastError = null
      const added = rev.diff.filter((d) => d.kind === 'add').length
      const removed = rev.diff.filter((d) => d.kind === 'del').length
      addAdaNote(
        hotel,
        `[AUTO-CODE v${rev.version}] Rewrote CSP protocol (+${added}/-${removed} lines, ${results.length}/${results.length} rehearsals passed): ${draft?.note || rev.note}`,
      )
      recordCodingStreamEvent(hotel, {
        actorKind: 'ada',
        agentId: 'ada',
        agentName: 'Inspector Ada',
        stage: 'swapped',
        reason: rev.note,
        version: rev.version,
        note: draft?.note || rev.note,
        addedLines: added,
        removedLines: removed,
        diffLines: rev.diff.length,
        diff: rev.diff.slice(0, 28),
        rehearsalPassed: results.filter((r) => r.ok).length,
        rehearsalTotal: results.length,
      })
    },
    onReject: (rev, problems) => {
      recordCodingStreamEvent(hotel, {
        actorKind: 'ada',
        agentId: 'ada',
        agentName: 'Inspector Ada',
        stage: 'rejected',
        reason: rev.note,
        version: rev.version,
        note: (problems || []).join(' | ').slice(0, 140),
        addedLines: 0,
        removedLines: 0,
        diffLines: rev.diff.length,
        rehearsalPassed: 0,
        rehearsalTotal: 0,
      })
    },
  })

  const suspectLoops = new Map()
  for (const suspect of hotel.suspects) {
    const loop = createLiveCodingLoop({
      agentId: suspect.id,
      store: suspect.schemeStore,
      cooldownMs: resolvedSuspectCooldown,
      telemetryBus: mind.telemetry,
      knowledgeLedger,
      contract: SUSPECT_CONTRACT,
      synthesize: async ({ reason, currentCode }) => {
        try {
          const res = await mind.scheduler.run(
            'scheme_adapt',
            {
              suspect,
              artifactName: hotel.artifactName,
              hidingRoom: hotel.truth.hidingRoom,
              triggerReason: reason,
              currentCode,
            },
            { tier: 'architect', priority: STORY },
          )
          if (res?.code && res.verification?.ok) {
            return { code: res.code, note: res.note || 'Shifting deception plan under pressure.' }
          }
        } catch {
          // Fallback below
        }
        const fallback = buildDeterministicAdaptedScheme(suspect, hotel.truth.hidingRoom, reason)
        return { code: fallback, note: 'Adapting adversarial deception & alibi cover under pressure.' }
      },
      verify: async (code, { before }) => {
        return verifySuspectScheme(code, suspect, hotel.artifactName, hotel.truth.hidingRoom, {
          before,
          requireChange: false,
        })
      },
      onSwap: (rev, draft) => {
        suspect.adaptationCount++
        suspect.lastAdaptedBeat = hotel.beat
        const added = rev.diff.filter((d) => d.kind === 'add').length
        const removed = rev.diff.filter((d) => d.kind === 'del').length
        addBeatHighlight(hotel, `⚡ ${suspect.name} mutated secret scheme → v${rev.version}: "${draft?.note || rev.note}"`)
        addTimeline(hotel, {
          kind: 'adaptation',
          actor: suspect.id,
          isPublic: false,
          room: suspect.room,
          text: `[SCHEME MUTATION v${rev.version}] ${suspect.name} rewrote their heist scheme: "${draft?.note || rev.note}"`,
        })
        addTimeline(hotel, {
          kind: 'atmosphere',
          actor: 'system',
          isPublic: true,
          text: 'A sudden hurried footstep echoes along the upper gallery — someone inside the hotel just rewrote their night protocol.',
        })
        recordCodingStreamEvent(hotel, {
          actorKind: 'suspect',
          agentId: suspect.id,
          agentName: suspect.name,
          stage: 'swapped',
          reason: rev.note,
          version: rev.version,
          note: draft?.note || rev.note,
          addedLines: added,
          removedLines: removed,
          diffLines: rev.diff.length,
          diff: rev.diff.slice(0, 28),
          rehearsalPassed: Array.isArray(rev.rehearsal) ? rev.rehearsal.filter((r) => r.ok).length : 3,
          rehearsalTotal: Array.isArray(rev.rehearsal) ? rev.rehearsal.length : 3,
        })
      },
      onReject: (rev, problems) => {
        recordCodingStreamEvent(hotel, {
          actorKind: 'suspect',
          agentId: suspect.id,
          agentName: suspect.name,
          stage: 'rejected',
          reason: rev.note,
          version: rev.version,
          note: (problems || []).join(' | ').slice(0, 120),
          addedLines: 0,
          removedLines: 0,
          diffLines: rev.diff.length,
          rehearsalPassed: 0,
          rehearsalTotal: 0,
        })
      },
    })
    suspectLoops.set(suspect.id, loop)
  }

  hotel._codingLoops = { mind, ada: adaLoop, suspects: suspectLoops, knowledgeLedger }
  return hotel._codingLoops
}

/**
 * Build a zero-spoiler public snapshot of the shared Knowledge Aggregation Ledger.
 * While `hotel.caseStatus === 'active'`, suspect-authored entries are redacted so culprit identities
 * and hidden rooms never leak before Accusation.
 */
export function getPublicKnowledgeSnapshot(hotel, mind, limit = 16) {
  const ledger = mind?.knowledgeLedger || hotel?._codingLoops?.knowledgeLedger
  if (!ledger) {
    return { count: 0, verifiedCount: 0, rejectedCount: 0, categories: {}, entries: [], digest: '' }
  }
  const snap = ledger.snapshot(limit)
  const revealed = hotel?.caseStatus !== 'active'
  if (revealed) {
    return {
      ...snap,
      entries: snap.entries.map((e) => ({ ...e, redacted: false })),
    }
  }
  const suspectIdSet = new Set(SUSPECT_IDS)
  const entries = snap.entries.map((e) => {
    const isSuspectAuthor =
      suspectIdSet.has(e.author) || (Array.isArray(e.authors) && e.authors.some((a) => suspectIdSet.has(a)))
    if (!isSuspectAuthor) {
      return { ...e, redacted: false }
    }
    return {
      ...e,
      author: 'syndicate-signal',
      authors: ['syndicate-signal'],
      rule: 'Encrypted syndicate counter-adaptation verified in the shadows (unseals Behind the Curtain).',
      evidence: e.evidence ? e.evidence.replace(/\b(krell|beatrice|marcus|nadia|tomas)\b/gi, 'suspect') : 'Sealed counter-protocol',
      redacted: true,
    }
  })
  return {
    ...snap,
    entries,
  }
}

/**
 * 1-Click Live Midnight Investigation Showcase:
 * Unpauses the Storm Clock, sparks an immediate Ada CSP audit rewrite + a live suspect scheme adaptation,
 * and records deduction lessons so players immediately witness the NatLang cat-and-mouse live coding loop.
 */
export async function runShowcaseInvestigation(hotel, mind) {
  if (hotel.caseStatus !== 'active') {
    return { ok: false, reason: 'closed' }
  }
  hotel.paused = false
  ensureLiveCodingLoops(hotel, mind)
  const adaOutcome = await triggerAdaLiveCoding(
    hotel,
    mind,
    'Midnight Showcase: Full CSP alibi audit, bug surveillance & secret-passage sweep',
    {
      kind: 'showcase',
      directive: 'Run Full CSP Alibi Audit & Bug the Vault',
    },
    { force: true },
  )
  const mastermind = getSuspect(hotel, hotel.truth.mastermind)
  let suspectOutcome = null
  if (mastermind) {
    suspectOutcome = await triggerSuspectLiveCoding(
      hotel,
      mastermind,
      mind,
      'Midnight Showcase: Inspector Ada deployed upgraded CSP sweeps — adapting evasion protocol',
      { kind: 'showcase' },
      { force: true },
    )
  }
  mind.knowledgeLedger?.record({
    key: `showcase:case:${hotel.caseId}:audit`,
    category: 'deduction',
    rule: `Cross-check alibis against physical forensic anchors and vault sightlines before 04:00 AM.`,
    evidence: `${hotel.title} · Beat ${hotel.beat} live CSP audit launched`,
    scoreDelta: 2,
    author: 'ada',
    outcome: 'verified',
    tags: ['csp', 'showcase'],
  })
  const beatResult = hotel.beat === 0 ? await stepHotelBeat(hotel, mind, { allowAdapt: false, awaitLiveCoding: false }) : null
  return {
    ok: true,
    adaSwapped: Boolean(adaOutcome?.ok),
    suspectSwapped: Boolean(suspectOutcome?.ok),
    beatStepped: Boolean(beatResult),
  }
}

/** Trigger Inspector Ada's autonomous live coding loop explicitly. */
export async function triggerAdaLiveCoding(hotel, mind, reason, context = {}, { force = false } = {}) {
  if (hotel.caseStatus !== 'active') return { skipped: true, reason: 'closed' }
  const loops = ensureLiveCodingLoops(hotel, mind)
  return loops.ada.trigger(reason, context, { force })
}

/** Trigger a cornered suspect's autonomous live coding loop explicitly. */
export async function triggerSuspectLiveCoding(hotel, suspect, mind, reason, context = {}, { force = false } = {}) {
  if (hotel.caseStatus !== 'active' || !suspect || suspect.secretRole === 'innocent') {
    return { skipped: true, reason: 'ineligible' }
  }
  const loops = ensureLiveCodingLoops(hotel, mind)
  const loop = loops.suspects.get(suspect.id)
  if (!loop) return { skipped: true, reason: 'no_loop' }
  return loop.trigger(reason, context, { force })
}

/**
 * Inspect hotel state and fire autonomous live code-writing triggers for:
 *  - Inspector Ada: contradiction proved, secret passage uncovered, or Storm Blackout hit!
 *  - Cornered Suspects: nervousness surge (>= 58) or Ada discovering their tracks!
 */
export async function checkAndTriggerAutoCoding(
  hotel,
  mind,
  { allowAda = true, allowSuspects = true, awaitLiveCoding = null, tracksDiscoveredSuspectIds = [] } = {},
) {
  if (hotel.caseStatus !== 'active') return { adaTriggered: null, suspectsTriggered: [] }
  const loops = ensureLiveCodingLoops(hotel, mind)
  const shouldAwait = awaitLiveCoding ?? mind.offline
  const auto = (hotel._autoCodingState ||= { lastContraCount: 0, lastPassageCount: 0, blackoutCoded: false })
  const pending = []
  let adaTriggered = null
  const suspectsTriggered = []

  if (allowAda) {
    const discoveredPassages = hotel.secretPassages.filter((p) => p.discovered)
    let adaReason = null
    let adaContext = null
    if (hotel.contradictions.length > auto.lastContraCount) {
      const latest = hotel.contradictions[hotel.contradictions.length - 1]
      auto.lastContraCount = hotel.contradictions.length
      adaReason = `Contradiction proved against ${latest.suspectName} — upgrading CSP pursuit & alibi verification`
      adaContext = { kind: 'contradiction', directive: adaReason, contradictionId: latest.id }
      mind.knowledgeLedger?.record({
        key: `contradiction:${hotel.caseId}:${latest.suspectId}`,
        category: 'contradiction',
        rule: `Proven alibi contradiction against ${latest.suspectName}: prioritize CSP verification & interrogation.`,
        evidence: latest.summary || adaReason,
        scoreDelta: 4,
        author: 'ada',
        outcome: 'verified',
        tags: ['contradiction', 'csp'],
      })
    } else if (discoveredPassages.length > auto.lastPassageCount) {
      const latest = discoveredPassages[discoveredPassages.length - 1]
      auto.lastPassageCount = discoveredPassages.length
      adaReason = `Secret passage uncovered (${latest.name}: ${latest.from} ↔ ${latest.to}) — updating reachability & passage search`
      adaContext = { kind: 'passage', directive: adaReason, passageId: latest.id }
      mind.knowledgeLedger?.record({
        key: `passage:${latest.id}`,
        category: 'passage',
        rule: `Secret passage ${latest.name} links ${latest.from} ↔ ${latest.to}; re-evaluate PASSAGE-REQUIRED alibis.`,
        evidence: `Discovered at ${formatBeatTime(hotel.beat)}`,
        scoreDelta: 3,
        author: 'ada',
        outcome: 'verified',
        tags: ['passage', 'csp'],
      })
    } else if (hotel.blackout.active && !auto.blackoutCoded) {
      auto.blackoutCoded = true
      adaReason = 'Storm Power Blackout active — hot-swapping flashlight CSP & cryptanalysis protocol'
      adaContext = { kind: 'blackout', directive: adaReason }
      mind.knowledgeLedger?.record({
        key: `blackout:protocol:${hotel.caseId}`,
        category: 'tactic',
        rule: 'During Storm Power Blackout, stake out vault corridors and run cryptanalysis on intercepted wires.',
        evidence: `Blackout at ${formatBeatTime(hotel.beat)}`,
        scoreDelta: 2,
        author: 'ada',
        outcome: 'verified',
        tags: ['blackout', 'crypto'],
      })
    }

    if (adaReason) {
      adaTriggered = adaReason
      const p = loops.ada.trigger(adaReason, adaContext, { force: mind.offline }).catch(() => null)
      pending.push(p)
    }
  }

  if (allowSuspects) {
    const trackSet = new Set(tracksDiscoveredSuspectIds)
    for (const s of hotel.suspects) {
      if (s.secretRole === 'innocent') continue
      const tracksFound = trackSet.has(s.id)
      const highNerve = s.nervousness >= 58
      const beatGapOk = hotel.beat - s.lastAdaptedBeat >= 3 || s.adaptationCount === 0
      if ((tracksFound || highNerve) && beatGapOk) {
        const reason = tracksFound
          ? 'Inspector Ada discovered incriminating tracks — rewriting deception & escape routine'
          : s.nervousness >= 75
            ? 'Cornered by contradiction / surging nervousness — rewriting adversarial deception code'
            : 'Investigation pressure rising — optimizing exposureRisk & fabricated alibi window'
        const loop = loops.suspects.get(s.id)
        if (loop) {
          suspectsTriggered.push(s.id)
          const p = loop.trigger(reason, { kind: tracksFound ? 'tracks' : 'nervousness' }, { force: mind.offline }).catch(() => null)
          pending.push(p)
        }
      }
    }
  }

  if (shouldAwait && pending.length) {
    await Promise.all(pending)
  }
  return { adaTriggered, suspectsTriggered }
}

/**
 * Build public live autonomous coding status & stream for `/api/state` and `GET /api/coding-stream`.
 * STRICT ZERO-SPOILER GUARANTEE: while `hotel.caseStatus === 'active'`, suspect identities,
 * secret roles, and code diffs are anonymized into encrypted syndicate counter-signals!
 */
export function getPublicLiveCodingState(hotel, mind) {
  const revealed = hotel.caseStatus !== 'active'
  const loops = mind ? ensureLiveCodingLoops(hotel, mind) : hotel._codingLoops
  const adaStatus = loops?.ada
    ? loops.ada.status()
    : {
        agentId: 'ada',
        active: false,
        stage: 'idle',
        lastReason: null,
        lastRunAt: 0,
        version: hotel.ada.codeStore.current().version,
        totalSyntheses: 0,
        acceptedSyntheses: 0,
        rejectedSyntheses: 0,
        lastNote: hotel.ada.codeStore.current().note || '',
      }

  const suspectStatuses = loops?.suspects
    ? [...loops.suspects.values()].map((l) => l.status())
    : []

  const suspectsSummary = revealed
    ? {
        redacted: false,
        activeCount: suspectStatuses.filter((s) => s.active).length,
        totalSwaps: suspectStatuses.reduce((acc, s) => acc + s.acceptedSyntheses, 0),
        agents: suspectStatuses,
      }
    : {
        redacted: true,
        activeCount: suspectStatuses.filter((s) => s.active).length,
        totalSwaps: suspectStatuses.reduce((acc, s) => acc + s.acceptedSyntheses, 0),
        totalSyntheses: suspectStatuses.reduce((acc, s) => acc + s.totalSyntheses, 0),
        lastStage: suspectStatuses.some((s) => s.active)
          ? 'coding'
          : suspectStatuses.some((s) => s.acceptedSyntheses > 0)
            ? 'swapped'
            : 'idle',
      }

  const rawStream = Array.isArray(hotel.codingStream) ? hotel.codingStream : []
  const stream = rawStream.slice(0, 24).map((ev) => {
    if (ev.actorKind === 'ada' || revealed) {
      return { ...ev, redacted: false }
    }
    // Redacted suspect live coding event while case is active (NO culprit identity or secret code!)
    return {
      id: ev.id,
      at: ev.at,
      beat: ev.beat,
      time: ev.time,
      actorKind: 'suspect',
      agentId: 'syndicate-signal',
      agentName: 'Encrypted Syndicate Signal',
      stage: ev.stage,
      reason: 'Counter-deception routine hot-swapped in the shadows',
      version: null,
      note: 'An unidentified guest adapted their adversarial evasion script (unlocks Behind the Curtain).',
      addedLines: ev.addedLines,
      removedLines: ev.removedLines,
      diffLines: ev.diffLines,
      diff: null,
      rehearsalPassed: ev.rehearsalPassed,
      rehearsalTotal: ev.rehearsalTotal,
      redacted: true,
    }
  })

  return {
    ada: adaStatus,
    suspects: suspectsSummary,
    stream,
    csp: buildCspObservatory(hotel),
    knowledge: getPublicKnowledgeSnapshot(hotel, mind, 16),
  }
}

/** Trigger live suspect scheme adaptation via createLiveCodingLoop when rattled! */
export async function adaptSuspectScheme(hotel, suspect, triggerReason, mind) {
  if (suspect.secretRole === 'innocent') return null
  if (hotel.beat - suspect.lastAdaptedBeat < 3 && suspect.adaptationCount > 0) return null
  const outcome = await triggerSuspectLiveCoding(
    hotel,
    suspect,
    mind,
    triggerReason,
    { kind: 'adapt' },
    { force: true },
  )
  return outcome?.ok ? outcome.rev : null
}

/** Advance the living hotel simulation by one 10-minute clock beat! */
export async function stepHotelBeat(hotel, mind, { allowAdapt = true, awaitLiveCoding = null } = {}) {
  if (hotel.caseStatus !== 'active') return { closed: true, beat: hotel.beat }
  if (hotel.beat >= hotel.maxBeats) {
    hotel.caseStatus = 'lost'
    hotel.paused = true
    addTimeline(hotel, {
      kind: 'case',
      actor: 'system',
      isPublic: true,
      text: '04:00 AM — The morning express whistle echoes through the rain. The syndicate escaped before an accusation was filed.',
    })
    return { closed: true, beat: hotel.beat }
  }

  hotel.beat += 1

  // 0. Fire dramatic scheduled gala events (00:50 Toast, 01:40–02:00 Storm Blackout, 02:30 Express Telegraph Drop)
  const triggeredEvents = applyScheduledEvents(hotel)

  // 1. Execute every suspect's live TypeScript scheme in Native V8 sandbox!
  for (const suspect of hotel.suspects) {
    const obs = buildSuspectObservation(hotel, suspect)
    const profile = {
      id: suspect.id,
      name: suspect.name,
      role: `${suspect.roleTitle} (${suspect.secretRole})`,
      trait: suspect.trait,
      nervousness: suspect.nervousness,
      room: suspect.room,
    }
    try {
      const { action, state, lastDecision } = await executeRoutineWithDecisions({
        code: suspect.schemeStore.code(),
        observation: obs,
        install: installSuspectHelpers,
        actorProfile: profile,
        mind,
        seed: hotel.seed + hotel.beat * 17 + SUSPECT_IDS.indexOf(suspect.id),
      })
      suspect._sandboxState = state || {}
      if (lastDecision) suspect.lastDecision = lastDecision
      const err = acceptSuspectAction(action)
      applySuspectAction(hotel, suspect, err ? { kind: 'linger', reason: 'recovered' } : action)
    } catch {
      applySuspectAction(hotel, suspect, { kind: 'linger', reason: 'fallback' })
    }
  }

  // Track which suspects' clues were inspected before Ada's action so we detect when Ada discovers tracks!
  const inspectedBefore = new Set(hotel.clues.filter((c) => c.inspected).map((c) => c.id))
  const sightingsBefore = hotel.ada.sightings.length

  // 2. Execute Inspector Ada's live TypeScript investigation codebase in Native V8 sandbox!
  const adaObs = buildAdaObservation(hotel)
  const adaProfile = {
    id: 'ada',
    name: 'Inspector Ada',
    role: 'Detective Partner',
    trait: 'Methodical, observant, relentless investigator who trusts physical evidence over charm.',
    nervousness: 0,
    room: hotel.ada.room,
  }
  try {
    const { action, state, lastDecision } = await executeRoutineWithDecisions({
      code: hotel.ada.codeStore.code(),
      observation: adaObs,
      install: installAdaHelpers,
      actorProfile: adaProfile,
      mind,
      seed: hotel.seed + hotel.beat * 31,
    })
    hotel.ada.state = state || {}
    hotel.ada.lastError = null
    if (lastDecision) hotel.ada.lastDecision = lastDecision
    const err = acceptAdaAction(action)
    if (err) {
      hotel.ada.lastError = err
      applyAdaAction(hotel, { kind: 'inspectRoom', reason: 'fallback after invalid action' })
    } else {
      applyAdaAction(hotel, action)
    }
  } catch (error) {
    hotel.ada.lastError = error?.message || String(error)
    addAdaNote(hotel, `Routine error: ${hotel.ada.lastError}`)
  }

  // Detect any culprits whose tracks Inspector Ada just uncovered this beat!
  const tracksDiscovered = new Set()
  for (const c of hotel.clues) {
    if (c.inspected && !inspectedBefore.has(c.id) && !c.isDecoy && c.suspectId) {
      tracksDiscovered.add(c.suspectId)
    }
  }
  for (const si of hotel.ada.sightings.slice(sightingsBefore)) {
    if (si.suspectId) tracksDiscovered.add(si.suspectId)
  }

  // 3. Run mechanical contradiction check across all collected clues & sightings.
  const newContradictions = detectContradictions(hotel)
  for (const contra of newContradictions) tracksDiscovered.add(contra.suspectId)

  // 4. Fire continuous live code-writing loops for Inspector Ada & cornered Suspects!
  const adapted = []
  let autoCoding = { adaTriggered: null, suspectsTriggered: [] }
  if (allowAdapt) {
    autoCoding = await checkAndTriggerAutoCoding(hotel, mind, {
      allowAda: true,
      allowSuspects: true,
      awaitLiveCoding,
      tracksDiscoveredSuspectIds: [...tracksDiscovered],
    })
    for (const sid of autoCoding.suspectsTriggered) {
      const s = getSuspect(hotel, sid)
      if (s) adapted.push({ suspectId: s.id, version: s.schemeStore.current().version })
    }
  }

  // 5. Check 04:00 AM deadline.
  if (hotel.beat >= hotel.maxBeats && hotel.caseStatus === 'active') {
    hotel.caseStatus = 'lost'
    hotel.paused = true
    addTimeline(hotel, {
      kind: 'case',
      actor: 'system',
      isPublic: true,
      text: '04:00 AM — The morning express departs! Inspect Behind the Curtain to see how the syndicate operated.',
    })
  }

  // 6. Snapshot this beat for the Post-Case Temporal Replay Scrubber!
  for (const ev of triggeredEvents) {
    addBeatHighlight(hotel, `🕰️ ${ev.time} — ${ev.title}`)
  }
  for (const c of newContradictions) {
    addBeatHighlight(hotel, `✕ Contradiction proved against ${c.suspectName}`)
  }
  captureReplayFrame(hotel)

  return {
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    blackoutActive: hotel.blackout.active,
    triggeredEvents,
    newContradictions,
    adapted,
    autoCoding,
  }
}

/** Interrogate a suspect in the detective's current room, presenting selected clues! */
export async function interrogateSuspect(hotel, mind, { suspectId, question, clueIds = [] }) {
  if (hotel.caseStatus !== 'active') throw new Error('Case is already closed.')
  const suspect = getSuspect(hotel, suspectId)
  if (!suspect) throw new Error(`Unknown suspect: ${suspectId}`)
  if (suspect.room !== hotel.detective.room) {
    throw new Error(`${suspect.name} is currently in ${suspect.room}. Move there first to interrogate them.`)
  }
  const cleanQuestion = String(question || 'Where were you at midnight when the lamps went out?').trim()
  const presentedClues = hotel.clues
    .filter((c) => c.inspected && clueIds.includes(c.id))
    .map((c) => ({
      id: c.id,
      kind: c.kind,
      room: c.room,
      beat: c.beat,
      time: c.time,
      summary: c.summary,
    }))

  const partner = suspect.partnerId ? getSuspect(hotel, suspect.partnerId) : null
  const blackmailer = getSuspect(hotel, hotel.blackmail.blackmailerId)
  const blackmailCtx = {
    isBlackmailed: Boolean(suspect.isBlackmailed),
    exposed: Boolean(hotel.blackmail.exposed),
    blackmailerName: suspect.isBlackmailed ? blackmailer?.name || 'the Mastermind' : 'none',
    lever: suspect.isBlackmailed ? hotel.blackmail.lever : '',
    coverRoom: suspect.isBlackmailed ? hotel.blackmail.coverRoom : null,
  }

  const profile = {
    id: suspect.id,
    name: suspect.name,
    role: suspect.roleTitle,
    trait: suspect.trait,
    nervousness: suspect.nervousness,
    room: suspect.room,
  }

  let res
  try {
    res = await mind.scheduler.run(
      'interrogate',
      {
        suspect: profile,
        secretRole: suspect.secretRole,
        motive: suspect.motive,
        partnerName: partner ? partner.name : 'none',
        artifactName: hotel.artifactName,
        hidingRoom: suspect.secretRole === 'innocent' ? 'unknown' : hotel.truth.hidingRoom,
        blackmail: blackmailCtx,
        memories: suspect.memories.slice(-10),
        presentedClues,
        question: cleanQuestion,
        currentBeat: hotel.beat,
      },
      { tier: 'fast', priority: URGENT },
    )
  } catch (err) {
    const fallbackRoom =
      suspect.secretRole === 'innocent'
        ? suspect.isBlackmailed && !hotel.blackmail.exposed
          ? hotel.blackmail.coverRoom
          : suspect.memories[suspect.memories.length - 1]?.room || suspect.room
        : ROOM_IDS.find((r) => r !== suspect.room && r !== hotel.truth.hidingRoom) || 'Grand Lobby'
    res = {
      reply: `"Ask what you like, Detective. I was in ${fallbackRoom} when the storm broke."`,
      alibiClaim: {
        claimedRoom: fallbackRoom,
        beatStart: 0,
        beatEnd: hotel.beat,
        summary: `Claimed to be in ${fallbackRoom}.`,
      },
      nervousnessDelta: suspect.secretRole === 'innocent' ? (suspect.isBlackmailed ? 10 : 2) : 14,
      tells: ['adjusted collar', `fallback (${err?.message?.slice(0, 32) || 'timeout'})`],
    }
  }

  const delta = Math.max(-10, Math.min(35, Math.round(Number(res?.nervousnessDelta || 0))))
  suspect.nervousness = Math.max(0, Math.min(100, suspect.nervousness + delta))
  suspect.interrogatedCount++

  let alibi = null
  if (res?.alibiClaim?.claimedRoom && isValidRoom(res.alibiClaim.claimedRoom)) {
    alibi = recordAlibi(hotel, suspect.id, res.alibiClaim)
  }

  const newContradictions = detectContradictions(hotel, suspect.id)

  const record = {
    id: `int-${hotel.interrogations.length + 1}`,
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    room: suspect.room,
    suspectId: suspect.id,
    suspectName: suspect.name,
    question: cleanQuestion,
    presentedClueIds: presentedClues.map((c) => c.id),
    reply: String(res?.reply || 'No comment, Detective.'),
    alibi,
    nervousnessDelta: delta,
    nervousnessAfter: suspect.nervousness,
    tells: Array.isArray(res?.tells) ? res.tells.slice(0, 3).map(String) : [],
    newContradictions,
  }
  hotel.interrogations.push(record)

  addTimeline(hotel, {
    kind: 'interrogation',
    actor: 'detective',
    isPublic: true,
    room: suspect.room,
    text: `Interrogated ${suspect.name}: ${record.reply.slice(0, 110)}`,
  })

  // If interrogation rattled a conspirator (or proved a contradiction), trigger live scheme adaptation via createLiveCodingLoop!
  let adapted = false
  if (suspect.secretRole !== 'innocent' && (newContradictions.length > 0 || suspect.nervousness >= 58)) {
    const rev = await adaptSuspectScheme(
      hotel,
      suspect,
      newContradictions.length > 0
        ? `Detective proved contradiction: ${newContradictions[0].summary}`
        : `Intense interrogation in ${suspect.room} with ${presentedClues.length} clue(s)`,
      mind,
    )
    adapted = Boolean(rev)
  }

  // If a contradiction was proved, also trigger Ada's autonomous CSP live-coding loop!
  if (newContradictions.length > 0) {
    await checkAndTriggerAutoCoding(hotel, mind, {
      allowAda: true,
      allowSuspects: false,
      awaitLiveCoding: mind.offline,
    })
  }

  captureReplayFrame(hotel)
  return { record, adapted }
}

/**
 * High-Drama Confrontation Proof (`POST /api/confront`):
 * Present TWO conflicting alibis (same suspect or dual-suspect clash) OR a `PASSAGE-REQUIRED` / `IMPOSSIBLE`
 * temporal CSP proof directly to a suspect during interrogation — forcing a breakdown, blackmail confession,
 * or accomplice betrayal!
 */
export async function confrontSuspect(
  hotel,
  mind,
  { suspectId, proofType = 'csp_proof', alibiId = null, secondSuspectId = null, secondAlibiId = null, question = '' } = {},
) {
  if (hotel.caseStatus !== 'active') throw new Error('Case is already closed.')
  const suspect = getSuspect(hotel, suspectId)
  if (!suspect) throw new Error(`Unknown suspect: ${suspectId}`)
  if (suspect.room !== hotel.detective.room) {
    throw new Error(`${suspect.name} is currently in ${suspect.room}. Move there first to confront them.`)
  }

  const csp = buildCspObservatory(hotel)
  const partner = suspect.partnerId ? getSuspect(hotel, suspect.partnerId) : null
  const blackmailer = getSuspect(hotel, hotel.blackmail.blackmailerId)
  const mode = proofType === 'dual_alibi' ? 'dual_alibi' : 'csp_proof'

  let proofBrief = null

  if (mode === 'dual_alibi') {
    const primaryAlibi = (alibiId && suspect.alibis.find((a) => a.id === alibiId)) || suspect.alibis[suspect.alibis.length - 1] || null
    const secondSuspect = secondSuspectId ? getSuspect(hotel, secondSuspectId) : null
    if (secondSuspect && secondSuspect.id !== suspect.id) {
      const otherAlibi =
        (secondAlibiId && secondSuspect.alibis.find((a) => a.id === secondAlibiId)) ||
        secondSuspect.alibis[secondSuspect.alibis.length - 1] ||
        null
      const sharedTap = (hotel.bugIntercepts || []).find(
        (t) =>
          (t.suspectId === suspect.id && t.partnerId === secondSuspect.id) ||
          (t.suspectId === secondSuspect.id && t.partnerId === suspect.id),
      )
      if (!primaryAlibi && !otherAlibi && !sharedTap) {
        throw new Error(
          `Record at least one alibi for ${suspect.name} or ${secondSuspect.name} (or capture a wiretap linking them) before staging a dual-alibi confrontation.`,
        )
      }
      const alibiTextA = primaryAlibi
        ? `${suspect.name} claimed ${primaryAlibi.claimedRoom} (${primaryAlibi.timeWindow})`
        : `${suspect.name} gave no alibi`
      const alibiTextB = otherAlibi
        ? `${secondSuspect.name} claimed ${otherAlibi.claimedRoom} (${otherAlibi.timeWindow})`
        : sharedTap
          ? `Wiretap caught them together in ${sharedTap.room}: ${sharedTap.summary}`
          : `${secondSuspect.name} placed in ${secondSuspect.room}`
      proofBrief = {
        proofType: 'dual_alibi',
        status: sharedTap ? 'WIRETAP-DUAL-CLASH' : 'DUAL-ALIBI-CONFLICT',
        summary: `Dual-Suspect Confrontation: ${alibiTextA} vs. ${alibiTextB}.`,
        claimedRoom: primaryAlibi?.claimedRoom || null,
        provenRoom: sharedTap?.room || otherAlibi?.claimedRoom || null,
        partnerName: partner ? partner.name : null,
        secondSuspectName: secondSuspect.name,
        secondAlibiSummary: alibiTextB,
      }
    } else {
      // Two conflicting alibis from the same suspect
      const alibis = suspect.alibis
      const a1 = (alibiId && alibis.find((a) => a.id === alibiId)) || alibis[0] || null
      const a2 =
        (secondAlibiId && alibis.find((a) => a.id === secondAlibiId && a.id !== a1?.id)) ||
        alibis.find((a) => a.id !== a1?.id && a.claimedRoom !== a1?.claimedRoom) ||
        alibis.find((a) => a.id !== a1?.id) ||
        null
      if (!a1 || !a2) {
        throw new Error(
          `Need two recorded alibis for ${suspect.name} (or pick a second suspect) for a Dual-Alibi Confrontation.`,
        )
      }
      proofBrief = {
        proofType: 'dual_alibi',
        status: a1.claimedRoom !== a2.claimedRoom ? 'SELF-CONTRADICTION' : 'DUAL-ALIBI-CONFLICT',
        summary: `${suspect.name} gave conflicting alibis: ${a1.claimedRoom} (${a1.timeWindow}) vs. ${a2.claimedRoom} (${a2.timeWindow}).`,
        claimedRoom: a1.claimedRoom,
        provenRoom: a2.claimedRoom,
        partnerName: partner ? partner.name : null,
        secondSuspectName: null,
        secondAlibiSummary: `${a2.claimedRoom} (${a2.timeWindow})`,
      }
    }
  } else {
    // CSP proof mode: IMPOSSIBLE or PASSAGE-REQUIRED proof (or live reachability probe / proven contradiction)
    const suspectProofs = csp.alibiProofs.filter((p) => p.suspectId === suspect.id)
    const selectedProof =
      (alibiId && suspectProofs.find((p) => p.alibiId === alibiId)) ||
      suspectProofs.find((p) => p.status === 'IMPOSSIBLE') ||
      suspectProofs.find((p) => p.status === 'PASSAGE-REQUIRED') ||
      null
    const probe = csp.reachabilityProbes.find(
      (r) => r.suspectId === suspect.id && (r.status === 'IMPOSSIBLE' || r.status === 'PASSAGE-REQUIRED'),
    )
    const contra = hotel.contradictions.find((c) => c.suspectId === suspect.id) || null

    if (selectedProof && (selectedProof.status === 'IMPOSSIBLE' || selectedProof.status === 'PASSAGE-REQUIRED')) {
      const conflict = selectedProof.anchorConflicts[0]
      proofBrief = {
        proofType: 'csp_proof',
        status: selectedProof.status,
        summary: conflict
          ? `CSP ${selectedProof.status}: Claimed ${selectedProof.claimedRoom} (${selectedProof.timeWindow}), but anchored in ${conflict.anchorRoom} at ${formatBeatTime(conflict.anchorBeat)} (corridor distance ${conflict.corridorDist} beats > Δt ${conflict.availableBeats}${conflict.passageHint ? `; ${conflict.passageHint}` : ''}).`
          : `CSP ${selectedProof.status} proof against ${suspect.name}'s ${selectedProof.claimedRoom} alibi.`,
        claimedRoom: selectedProof.claimedRoom,
        provenRoom: conflict?.anchorRoom || null,
        partnerName: partner ? partner.name : null,
        secondSuspectName: null,
        secondAlibiSummary: null,
      }
    } else if (probe) {
      const conflict = probe.anchorConflicts[0]
      proofBrief = {
        proofType: 'csp_proof',
        status: probe.status,
        summary: `CSP ${probe.status}: ${suspect.name} reached ${probe.room} from ${conflict?.anchorRoom || 'prior anchor'} faster than corridors allow (${probe.passageHypotheses.join(', ') || 'shortcut required'}).`,
        claimedRoom: probe.room,
        provenRoom: conflict?.anchorRoom || null,
        partnerName: partner ? partner.name : null,
        secondSuspectName: null,
        secondAlibiSummary: null,
      }
    } else if (contra) {
      proofBrief = {
        proofType: 'csp_proof',
        status: 'IMPOSSIBLE',
        summary: contra.summary,
        claimedRoom: contra.claimedRoom,
        provenRoom: contra.provenRoom,
        partnerName: partner ? partner.name : null,
        secondSuspectName: null,
        secondAlibiSummary: null,
      }
    } else {
      throw new Error(
        `No IMPOSSIBLE or PASSAGE-REQUIRED CSP proof exists for ${suspect.name} yet. Inspect clues or question them for an alibi first!`,
      )
    }
  }

  const cleanQuestion =
    String(question || '').trim() ||
    (mode === 'dual_alibi'
      ? `Your stories collide head-on! ${proofBrief.summary} Who is lying?`
      : `The hotel blueprint doesn't lie! ${proofBrief.summary} Explain yourself!`)

  const blackmailCtx = {
    isBlackmailed: Boolean(suspect.isBlackmailed),
    exposed: Boolean(hotel.blackmail.exposed),
    blackmailerName: suspect.isBlackmailed ? blackmailer?.name || 'the Mastermind' : 'none',
    lever: suspect.isBlackmailed ? hotel.blackmail.lever : '',
    coverRoom: suspect.isBlackmailed ? hotel.blackmail.coverRoom : null,
  }

  const profile = {
    id: suspect.id,
    name: suspect.name,
    role: suspect.roleTitle,
    trait: suspect.trait,
    nervousness: suspect.nervousness,
    room: suspect.room,
  }

  let res
  try {
    res = await mind.scheduler.run(
      'confront',
      {
        suspect: profile,
        secretRole: suspect.secretRole,
        motive: suspect.motive,
        partnerName: partner ? partner.name : 'none',
        artifactName: hotel.artifactName,
        hidingRoom: suspect.secretRole === 'innocent' ? 'unknown' : hotel.truth.hidingRoom,
        blackmail: blackmailCtx,
        proof: proofBrief,
        question: cleanQuestion,
        currentBeat: hotel.beat,
      },
      { tier: 'fast', priority: URGENT },
    )
  } catch {
    res = {
      reply:
        suspect.secretRole === 'accomplice'
          ? `"Fine — ${partner?.name || 'my partner'} dragged me into this! Check the ${hotel.truth.hidingRoom} before the 04:00 express!"`
          : suspect.secretRole === 'mastermind'
            ? `"Your timetable math proves nothing, Detective — you still don't have the ${hotel.artifactName}!"`
            : suspect.isBlackmailed
              ? `"${blackmailer?.name || 'They'} blackmailed me into lying — I'm innocent!"`
              : `"You have the wrong guest, Detective."`,
      outcome:
        suspect.secretRole === 'accomplice'
          ? 'betrayal'
          : suspect.secretRole === 'mastermind'
            ? 'breakdown'
            : suspect.isBlackmailed
              ? 'blackmail_confession'
              : 'refuted',
      nervousnessDelta: suspect.secretRole !== 'innocent' ? 30 : suspect.isBlackmailed ? -6 : 4,
      tells: ['pulse spiked under the lamp'],
      revealedIntel: '',
    }
  }

  // Enforce mechanically honest outcome grounded in true role!
  const outcome =
    suspect.secretRole === 'accomplice'
      ? 'betrayal'
      : suspect.secretRole === 'mastermind'
        ? 'breakdown'
        : suspect.isBlackmailed
          ? 'blackmail_confession'
          : 'refuted'

  const delta = Math.max(-10, Math.min(35, Math.round(Number(res?.nervousnessDelta || (outcome === 'refuted' ? 4 : 28)))))
  suspect.nervousness = Math.max(0, Math.min(100, suspect.nervousness + delta))
  suspect.interrogatedCount++

  let revealedIntel = String(res?.revealedIntel || '').trim()
  let createdClue = null
  let createdLink = null

  if (outcome === 'betrayal' && partner) {
    if (!revealedIntel) {
      revealedIntel = `ACCOMPLICE BETRAYAL: ${suspect.name} broke under ${proofBrief.status} proof, naming ${partner.name} as the Mastermind and pointing toward ${hotel.truth.hidingRoom}!`
    }
    partner.nervousness = Math.min(100, partner.nervousness + 20)
    partner.suspicion = Math.min(100, partner.suspicion + 35)
    createdClue = {
      id: hotel._seq.nextClueId(),
      room: suspect.room,
      kind: 'confession_lead',
      beat: hotel.beat,
      time: formatBeatTime(hotel.beat),
      suspectId: partner.id,
      summary: `ACCOMPLICE BETRAYAL (${suspect.name}): Implicated ${partner.name} & pointed toward ${hotel.truth.hidingRoom} for the ${hotel.artifactName}!`,
      detail: revealedIntel,
      forensicKind: 'sample',
      forensicSample: `signed interrogation betrayal naming ${partner.name} (${hotel.truth.hidingRoom})`,
      decodedText: null,
      passageId: null,
      forensicAnalyzed: true,
      forensicResult: revealedIntel,
      inspected: true,
      collectedBy: 'detective',
      burned: false,
      isDecoy: false,
      exposedPlanterId: null,
    }
    hotel.clues.push(createdClue)
    if (!hotel.links.some((l) => l.kind === 'syndicate')) {
      createdLink = {
        id: hotel._seq.nextLinkId(),
        kind: 'syndicate',
        fromSuspectId: partner.id,
        toSuspectId: suspect.id,
        summary: `Confrontation Betrayal: ${suspect.name} flipped on ${partner.name} under ${proofBrief.status} proof!`,
        beat: hotel.beat,
        time: formatBeatTime(hotel.beat),
      }
      hotel.links.push(createdLink)
    }
  } else if (outcome === 'breakdown') {
    if (!revealedIntel) {
      revealedIntel = `MASTERMIND BREAKDOWN: ${suspect.name} lost composure under ${proofBrief.status} proof, slipping insider knowledge of the heist!`
    }
    suspect.suspicion = Math.min(100, suspect.suspicion + 30)
    createdClue = {
      id: hotel._seq.nextClueId(),
      room: suspect.room,
      kind: 'confession_lead',
      beat: hotel.beat,
      time: formatBeatTime(hotel.beat),
      suspectId: suspect.id,
      summary: `CONFRONTATION BREAKDOWN (${suspect.name}): Composure shattered under ${proofBrief.status} proof — nerve now ${suspect.nervousness}%!`,
      detail: revealedIntel,
      forensicKind: 'sample',
      forensicSample: `interrogation breakdown transcript (${proofBrief.status})`,
      decodedText: null,
      passageId: null,
      forensicAnalyzed: true,
      forensicResult: revealedIntel,
      inspected: true,
      collectedBy: 'detective',
      burned: false,
      isDecoy: false,
      exposedPlanterId: null,
    }
    hotel.clues.push(createdClue)
  } else if (outcome === 'blackmail_confession' && blackmailer) {
    hotel.blackmail.exposed = true
    hotel.blackmail.exposedAtBeat = hotel.beat
    suspect.nervousness = Math.max(8, suspect.nervousness - 16)
    blackmailer.nervousness = Math.min(100, blackmailer.nervousness + 14)
    blackmailer.suspicion = Math.min(100, blackmailer.suspicion + 25)
    if (!revealedIntel) {
      revealedIntel = `BLACKMAIL CONFESSION: ${suspect.name} admitted ${blackmailer.name} coerced them (${hotel.blackmail.lever}) — clearing ${suspect.name}!`
    }
    if (!hotel.links.some((l) => l.kind === 'blackmail')) {
      createdLink = {
        id: hotel._seq.nextLinkId(),
        kind: 'blackmail',
        fromSuspectId: blackmailer.id,
        toSuspectId: suspect.id,
        summary: revealedIntel,
        beat: hotel.beat,
        time: formatBeatTime(hotel.beat),
      }
      hotel.links.push(createdLink)
    }
  }

  const confrontation = {
    id: hotel._seq.nextConfrontId(),
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    room: suspect.room,
    suspectId: suspect.id,
    suspectName: suspect.name,
    proofType: mode,
    proof: proofBrief,
    question: cleanQuestion,
    reply: String(res?.reply || 'No comment!'),
    outcome,
    nervousnessDelta: delta,
    nervousnessAfter: suspect.nervousness,
    tells: Array.isArray(res?.tells) ? res.tells.slice(0, 3).map(String) : [],
    revealedIntel,
  }
  hotel.confrontations.push(confrontation)

  // Mirror into interrogation transcript so the Interrogation Studio shows the confrontation seamlessly!
  hotel.interrogations.push({
    id: `int-${hotel.interrogations.length + 1}`,
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    room: suspect.room,
    suspectId: suspect.id,
    suspectName: suspect.name,
    question: `[CONFRONTATION · ${proofBrief.status}] ${cleanQuestion}`,
    presentedClueIds: [],
    reply: confrontation.reply,
    alibi: null,
    nervousnessDelta: delta,
    nervousnessAfter: suspect.nervousness,
    tells: confrontation.tells,
    newContradictions: [],
    confrontationOutcome: outcome,
    revealedIntel,
  })

  addTimeline(hotel, {
    kind: outcome === 'refuted' ? 'interrogation' : 'contradiction',
    actor: 'detective',
    isPublic: true,
    room: suspect.room,
    text: `⚖️ CONFRONTATION (${outcome.toUpperCase()} — ${suspect.name}): ${revealedIntel || confrontation.reply.slice(0, 120)}`,
  })
  addBeatHighlight(hotel, `⚖️ Confrontation (${outcome}) against ${suspect.name} in ${suspect.room}.`)

  // Cornered culprit immediately adapts their secret scheme!
  let adapted = false
  if (suspect.secretRole !== 'innocent') {
    const rev = await adaptSuspectScheme(
      hotel,
      suspect,
      `High-drama ${proofBrief.status} confrontation (${outcome}) in ${suspect.room}`,
      mind,
    )
    adapted = Boolean(rev)
  }

  captureReplayFrame(hotel)
  return { confrontation, adapted, createdClue, createdLink }
}

/** Order Inspector Ada in natural language -> Tinker Architect rewrites & verifies her TypeScript codebase! */
export async function orderAda(hotel, mind, directive) {
  const clean = String(directive || '').trim()
  if (!clean) throw new Error('Enter a natural-language directive for Inspector Ada.')
  const currentCode = hotel.ada.codeStore.code()
  const orders = [...hotel.ada.orders, clean].slice(-6)
  const caseSummary = `${hotel.title} at ${formatBeatTime(hotel.beat)}. Inspected clues: ${hotel.clues.filter((c) => c.inspected).length}. Contradictions: ${hotel.contradictions.length}. Discovered passages: ${hotel.secretPassages.filter((p) => p.discovered).length}/2.`

  let forged
  try {
    forged = await mind.scheduler.run(
      'ada_forge',
      { currentCode, orders, directive: clean, caseSummary },
      { tier: 'architect', priority: URGENT },
    )
  } catch {
    const code = buildDeterministicAdaCode(clean, currentCode)
    const verification = await verifyAdaCode(code, { before: currentCode, requireChange: true, directive: clean })
    forged = { code, note: `Directive locked in: ${clean.slice(0, 52)}.`, verification }
  }

  if (!forged.verification?.ok) {
    hotel.ada.codeStore.reject(forged.code, forged.verification?.problems || ['Failed verification'], {
      author: mind.offline ? 'offline' : 'tinker-architect',
      note: `Rejected draft for: ${clean}`,
      rehearsal: forged.verification,
    })
    const fallbackCode = buildDeterministicAdaCode(clean, currentCode)
    const fallbackCheck = await verifyAdaCode(fallbackCode, {
      before: currentCode,
      requireChange: false,
      directive: clean,
    })
    if (fallbackCheck.ok) {
      forged = {
        code: fallbackCode,
        note: `Compiled verified protocol for: ${clean.slice(0, 56)}.`,
        verification: fallbackCheck,
      }
    }
  }

  if (forged.verification?.ok) {
    hotel.ada.orders = orders
    const rev = hotel.ada.codeStore.commit(forged.code, {
      author: mind.offline ? 'offline-forge' : 'tinker-architect',
      note: `${clean} — ${forged.note}`,
      rehearsal: forged.verification,
    })
    hotel.ada.lastRehearsal = forged.verification
    hotel.ada.lastError = null
    const added = rev.diff.filter((d) => d.kind === 'add').length
    const removed = rev.diff.filter((d) => d.kind === 'del').length
    recordCodingStreamEvent(hotel, {
      actorKind: 'ada',
      agentId: 'ada',
      agentName: 'Inspector Ada',
      stage: 'swapped',
      reason: `Detective directive: ${clean.slice(0, 72)}`,
      version: rev.version,
      note: forged.note,
      addedLines: added,
      removedLines: removed,
      diffLines: rev.diff.length,
      diff: rev.diff.slice(0, 28),
      rehearsalPassed: forged.verification.results.filter((r) => r.ok).length,
      rehearsalTotal: forged.verification.results.length,
    })
    addAdaNote(hotel, `Code v${rev.version} hot-swapped (${forged.verification.results.length}/${forged.verification.results.length} rehearsals passed): ${forged.note}`)
    return { ok: true, revision: rev, verification: forged.verification }
  }

  hotel.ada.lastRehearsal = forged.verification
  return { ok: false, problems: forged.verification?.problems || ['Verification failed'], verification: forged.verification }
}

/** Direct manual edit of Inspector Ada's TypeScript code, gated by verifyBehavior. */
export async function updateAdaCodeDirect(hotel, code, note = 'Manual Detective edit') {
  const cleaned = sanitizeRoutineBody(code)
  const verification = await verifyAdaCode(cleaned, {
    before: hotel.ada.codeStore.code(),
    requireChange: false,
  })
  hotel.ada.lastRehearsal = verification
  if (!verification.ok) {
    const rejected = hotel.ada.codeStore.reject(cleaned, verification.problems, {
      author: 'player',
      note,
      rehearsal: verification,
    })
    return { ok: false, revision: rejected, problems: verification.problems, verification }
  }
  const rev = hotel.ada.codeStore.commit(cleaned, {
    author: 'player',
    note,
    rehearsal: verification,
  })
  hotel.ada.lastError = null
  const added = rev.diff.filter((d) => d.kind === 'add').length
  const removed = rev.diff.filter((d) => d.kind === 'del').length
  recordCodingStreamEvent(hotel, {
    actorKind: 'ada',
    agentId: 'ada',
    agentName: 'Inspector Ada',
    stage: 'swapped',
    reason: note,
    version: rev.version,
    note: `Manual routine deployed (${verification.results.length} rehearsals passed).`,
    addedLines: added,
    removedLines: removed,
    diffLines: rev.diff.length,
    diff: rev.diff.slice(0, 28),
    rehearsalPassed: verification.results.filter((r) => r.ok).length,
    rehearsalTotal: verification.results.length,
  })
  addAdaNote(hotel, `Manual routine v${rev.version} verified & deployed (${verification.results.length} scenarios passed).`)
  return { ok: true, revision: rev, verification }
}

/** Generate dramatic noir closing summation & post-case reveal using mind/verdict.nl. */
export async function generateVerdict(hotel, mind) {
  const acc = hotel.accusation
  const mm = getSuspect(hotel, hotel.truth.mastermind)
  const ac = getSuspect(hotel, hotel.truth.accomplice)
  const truthSummary = `${mm.name} was the Mastermind and ${ac.name} the Accomplice; the ${hotel.artifactName} was concealed in ${hotel.truth.hidingRoom}. ${hotel.truth.method}`
  const accusationSummary = acc
    ? `Detective accused ${getSuspect(hotel, acc.mastermind)?.name} (Mastermind), ${getSuspect(hotel, acc.accomplice)?.name} (Accomplice), and ${acc.hidingRoom} (Hiding Room) — score ${acc.score}/100.`
    : 'No formal accusation was filed before 04:00 AM.'
  const adaptations = hotel.suspects
    .filter((s) => s.adaptationCount > 0)
    .map((s) => `${s.name} adapted their secret scheme ${s.adaptationCount} time(s) during the night.`)

  let verdict
  try {
    verdict = await mind.scheduler.run(
      'verdict',
      {
        caseTitle: hotel.title,
        artifactName: hotel.artifactName,
        won: Boolean(acc?.won),
        scoreBreakdown: acc ? `${acc.score}/100` : '0/100 (Expired at 04:00 AM)',
        truthSummary,
        accusationSummary,
        adaptations: adaptations.length ? adaptations : ['Culprits held their initial schemes without panicking.'],
        contradictionsFound: hotel.contradictions.length,
      },
      { tier: 'architect', priority: URGENT },
    )
  } catch {
    verdict = {
      headline: acc?.won
        ? `CLOCKWORK SYNDICATE CRACKED — ${hotel.artifactName.toUpperCase()} SAVED`
        : `DAWN EXPRESS ESCAPES WITH ${hotel.artifactName.toUpperCase()}`,
      summation: `${truthSummary} ${accusationSummary}`,
      turningPoint:
        hotel.contradictions.length > 0
          ? `${hotel.contradictions.length} verified contradiction(s) shook the hotel.`
          : 'Inspect Behind the Curtain to inspect every suspect scheme.',
    }
  }
  hotel.verdict = verdict
  return verdict
}
