import { absorb } from './replies.mjs'
import { startKnowledge, closeKnowledge } from './knowledge.mjs'
import { openMemory, readerFor } from './memory.mjs'
import { synthesize, closeSpeech } from './speech.mjs'
import { advance, field, council, atYard, authorize, envision, outlook } from './adventure.mjs'
import { initialize } from './life.mjs'
import { createServer } from 'node:http'
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { embody, fresh, view, chat, seal, rehearse, atlas, log } from './world.mjs'
import { compile, manual, loopManual, programFiles } from './charter.mjs'
import { regard } from './regard.mjs'
import { createLife } from './living.mjs'
import {
  createMinds,
  frontierTier,
  localTier,
  probeTinkerHealth,
  isModelOff,
  attend,
  priorityOf,
  PLAYER,
  SUGGEST,
} from './minds.mjs'
import { diffLines } from '../routines/harness.mjs'
import { residents } from './actors.mjs'
import { point } from './public/paths.mjs'
import { sight } from './public/valley.mjs'
import {
  ensureRumorNetwork,
  triggerValleyIncident,
  runVeyCounterStrategy,
  propagateRumors,
  buildRumorGraph,
} from './incidents.mjs'
import {
  epistemicSnapshot,
  publishEdition,
  circulateEdition,
  buildCodeLineage,
  conveneTribunal,
  maybeAutoConveneTribunal,
  pendingTribunalCases,
  detectContradictions,
} from './epistemic.mjs'
import { createGreyvaleCodingFleet } from './live-coding.mjs'

const root = import.meta.dirname
const assets = {
  '/': 'adventure.html',
  '/papers.mjs': 'papers.mjs',
  '/bonds.mjs': 'bonds.mjs',
  '/adventure.css': 'adventure.css',
  '/chart.mjs': 'chart.mjs',
  '/journey.mjs': 'journey.mjs',
  '/scenery.mjs': 'scenery.mjs',
  '/paths.mjs': 'paths.mjs',
  '/valley.mjs': 'valley.mjs',
  '/audio.mjs': 'audio.mjs',
  '/inspector.mjs': 'inspector.mjs',
  '/mira.webp': 'mira.webp',
}
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
}
function asset(url) {
  if (['/three.module.min.js', '/three.core.min.js'].includes(url))
    return join(root, 'node_modules/three/build', url.slice(1))
  if (Object.hasOwn(assets, url)) return join(root, 'public', assets[url])
  if (/^\/icons\/[a-z0-9-]+\.svg$/.test(url)) return join(root, 'node_modules/lucide-static', url)
  const font = url.match(/^\/(cinzel|lora|inter)-(400|500|600|700)\.woff2$/)
  if (font)
    return join(
      root,
      'node_modules/@fontsource',
      font[1],
      'files',
      font[1] + '-latin-' + font[2] + '-normal.woff2',
    )
}

function summarizeGoal(a) {
  if (a.training) return 'Training at the yard'
  if (a.doing?.kind === 'claim') return 'Claiming Crown Bell'
  if (a.doing?.kind === 'travelTo' && a.motion?.sites?.length) {
    const dest = a.motion.sites.at(-1)
    return 'Heading to ' + (atlas[dest]?.[0] ?? dest)
  }
  if (a.doing?.kind === 'follow') return 'Following companion'
  if (a.doing?.kind === 'drill') return 'Drilling at the yard'
  if (a.doing?.kind === 'load') return 'Loading rations'
  if (a.doing?.kind === 'rest') return 'Resting'
  if (a.thinking?.question) return 'Weighing: ' + a.thinking.question.slice(0, 46)
  if (a.order) return a.order.slice(0, 52)
  if (a.state?.destination && atlas[a.state.destination])
    return 'Duty · ' + atlas[a.state.destination][0]
  if (a.state?.site && atlas[a.state.site]) return 'Muster · ' + atlas[a.state.site][0]
  if (a.side === 'vale') return (a.rank || 'Villager') + ' of ' + (atlas[a.at]?.[0] ?? a.at)
  return (a.rank || 'Guard') + ' · ' + (atlas[a.at]?.[0] ?? a.at)
}

function summarizeAllegiance(s, a) {
  if (a.side === 'blue') return { label: 'Greykeep', side: 'blue', basis: 'Sworn to Greykeep' }
  if (a.side === 'red') return { label: 'Redhaven', side: 'red', basis: 'Sworn to Redhaven' }
  if (a.state?.standing === 'Greykeep') {
    return {
      label: 'Leans Greykeep',
      side: 'blue',
      basis: a.state.tribunalHour ? 'Crown Bridge Oath-Tribunal (Hour ' + a.state.tribunalHour + ')' : 'Recent judgment',
    }
  }
  if (a.state?.standing === 'Redhaven') {
    return {
      label: 'Leans Redhaven',
      side: 'red',
      basis: a.state.tribunalHour ? 'Crown Bridge Oath-Tribunal (Hour ' + a.state.tribunalHour + ')' : 'Recent judgment',
    }
  }
  const lastClaim = (a.thoughts ?? [])
    .slice()
    .reverse()
    .find((t) => t.chosen && ['blue', 'red', 'greykeep', 'redhaven', 'stay'].includes(String(t.chosen).toLowerCase()))
  const reg = regard(s, a)
  if (lastClaim) {
    const c = String(lastClaim.chosen).toLowerCase()
    if (c === 'blue' || c === 'greykeep') return { label: 'Leans Greykeep', side: 'blue', basis: reg.digest || 'Recent judgment' }
    if (c === 'red' || c === 'redhaven') return { label: 'Leans Redhaven', side: 'red', basis: reg.digest || 'Recent judgment' }
  }
  if (reg.digest) {
    const lower = reg.digest.toLowerCase()
    if (lower.includes('greykeep') && !lower.includes('redhaven'))
      return { label: 'Leans Greykeep', side: 'blue', basis: reg.digest }
    if (lower.includes('redhaven') && !lower.includes('greykeep'))
      return { label: 'Leans Redhaven', side: 'red', basis: reg.digest }
  }
  return { label: 'Undecided', side: 'vale', basis: reg.digest || 'Watching both banks' }
}

function lastDecisionOf(a) {
  const latest = (a.thoughts ?? []).at(-1)
  if (!latest) return null
  const match = (latest.options ?? []).find((o) => o.value === latest.chosen)
  return {
    hour: latest.hour,
    question: latest.question,
    chosen: latest.chosen,
    confidence: typeof match?.p === 'number' ? match.p : null,
    options: latest.options ?? [],
  }
}

export async function startGreyvaleServer({
  port = Number(process.env.PORT || 4173),
  saveFile,
  tiers,
  quiet = false,
} = {}) {
  const save = join(root, '.save')
  const file = saveFile || process.env.GREYVALE_SAVE || join(save, 'river.json')
  mkdirSync(save, { recursive: true })
  const knowledgeMode = await startKnowledge()
  if (!quiet) console.log('Public knowledge · ' + knowledgeMode)

  const minds = createMinds({
    tiers: tiers ?? { frontier: frontierTier, local: localTier },
  })
  let state
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'))
      if (parsed && parsed.player && Array.isArray(parsed.units)) state = parsed
      else {
        if (!quiet) console.warn('Greyvale · save file missing expected fields, starting fresh valley.')
        state = fresh()
      }
    } catch (err) {
      if (!quiet) console.warn('Greyvale · corrupted save file, falling back to fresh valley:', err?.message || err)
      state = fresh()
    }
  } else {
    state = fresh()
  }
  const memories = openMemory(file + '.memory.sqlite')
  memories.restore(state)
  embody(state)
  initialize(state)
  ensureRumorNetwork(state)
  const mindRevisions = new Map()
  // The commander's thoughts in flight, by who answers: 'animus', 'mira' or a person's id.
  const thoughts = new Map()
  let lastWalk = 0,
    busy = false,
    suggesting = null,
    lastTurnHour = state.t,
    veyInFlight = false,
    incidentInFlight = false
  // Everyone in the valley lives in one live state: their programs run while the clock runs.
  const live = (s) =>
    createLife(s, {
      think: isModelOff()
        ? null
        : (o, input) =>
            minds.run('judgment', input, {
              tier: o.frontier ? 'frontier' : 'local',
              priority: priorityOf(s, o),
              owner: o.id,
            }),
      log: quiet ? () => {} : console.error,
    })
  let life = live(state)
  const codingFleet = createGreyvaleCodingFleet({
    getState: () => state,
    getLife: () => life,
    minds,
    mindRevisions,
    onCommitted: () => saveState(),
    quiet,
  })
  // The clock runs while a page that wants it running has been heard from recently.
  const clock = { running: false, seen: 0, last: performance.now(), stepping: false, stopped: false, lastCodeScan: 0 }
  function onHourTurn() {
    if (state.end || state.t <= lastTurnHour) return
    lastTurnHour = state.t
    propagateRumors(state)
    if (maybeAutoConveneTribunal(state)) saveState()
    codingFleet.observeAndTrigger()
    if (!veyInFlight) {
      veyInFlight = true
      runVeyCounterStrategy(state, minds)
        .then((move) => {
          maybeAutoConveneTribunal(state)
          saveState()
          if (move) codingFleet.observeAndTrigger({ kind: 'vey', move })
        })
        .catch((err) => !quiet && console.error('Greyvale · vey · ' + err.message))
        .finally(() => {
          veyInFlight = false
        })
    }
    if (state.t % 2 === 0 && !incidentInFlight) {
      incidentInFlight = true
      triggerValleyIncident(state, minds)
        .then((incident) => {
          maybeAutoConveneTribunal(state)
          saveState()
          if (incident) codingFleet.observeAndTrigger({ kind: 'incident', incident })
        })
        .catch((err) => !quiet && console.error('Greyvale · incident · ' + err.message))
        .finally(() => {
          incidentInFlight = false
        })
    }
  }
  const ticking = setInterval(async () => {
    const now = performance.now(),
      seconds = Math.min(0.5, (now - clock.last) / 1000)
    clock.last = now
    if (clock.stopped || clock.stepping || state.end || !clock.running || now - clock.seen > 8000) return
    clock.stepping = true
    try {
      await life.advance(seconds)
      if (state.t > lastTurnHour) onHourTurn()
      if (now - clock.lastCodeScan > 4000) {
        clock.lastCodeScan = now
        codingFleet.observeAndTrigger()
      }
      attend(state, minds)
      suggest()
    } catch (error) {
      if (!quiet) console.error('Greyvale · clock · ' + error.message)
    } finally {
      clock.stepping = false
    }
  }, 100)
  const saving = setInterval(() => saveState(), 5000)
  function saveState() {
    life.save()
    state.rev = (state.rev ?? 0) + 1
    memories.publish(state, (snapshot) => {
      writeFileSync(file + '.tmp', JSON.stringify(snapshot), { mode: 0o600 })
      renameSync(file + '.tmp', file)
    })
  }
  function think(who, label, run, extra = {}) {
    const thought = { label, ...extra }
    thoughts.set(who, thought)
    run().then(
      (answer) => (thought.answer = answer),
      (error) => (thought.error = error),
    )
  }
  // Suggestions are the frontier model's own idea of what to try next, regenerated when the scene
  // changes. They wait behind everything the commander or the people in sight are doing.
  const sceneKey = (s) => [s.player.at, s.player.inside, s.t, s.journey.journal.length, council(s)].join('|')
  function suggest() {
    if (isModelOff()) return
    const s = state,
      seen = sceneKey(s)
    if (suggesting || s.end || s.journey.suggestedFor === seen) return
    const world = { ...outlook(s), council: council(s) }
    const recent = s.journey.journal.slice(-6).map((l) => l.who + ': ' + l.text)
    const request = minds.run('suggest', { world, recent }, { tier: 'frontier', priority: SUGGEST })
    suggesting = request
    const finish = (result) => {
      if (suggesting !== request) return
      suggesting = null
      if (sceneKey(state) !== seen) return
      state.journey.suggestions = (result?.suggestions ?? []).slice(0, 4)
      state.journey.suggestedFor = seen
    }
    request.then(finish, () => finish(null))
  }

  let healthCache = { at: 0, value: null }
  async function cachedTinkerHealth(force = false) {
    const now = Date.now()
    if (!force && healthCache.value && now - healthCache.at < 3000) return healthCache.value
    const value = await probeTinkerHealth()
    healthCache = { at: now, value }
    return value
  }

  // The commander's view: their own observation plus what the people in sight are doing.
  function outside() {
    const s = state,
      p = s.player,
      f = field(s)
    const lineage = buildCodeLineage(s)
    const people = f.people.map((b) => {
      const a = residents(s).find((x) => x.id === b.id)
      const line = a && p.heard.filter((v) => v.speaker === a.name && v.understood).at(-1)
      const allegiance = a ? summarizeAllegiance(s, a) : { label: 'Undecided', side: 'vale', basis: '' }
      const codeStatus = a ? codingFleet.statusFor(a.id) : null
      const contradictionsCount = a ? detectContradictions(s, a).length : 0
      return {
        ...b,
        thinking: !!(a?.thinking || thoughts.has(b.id)),
        thinkingQuestion: a?.thinking?.question ?? null,
        doing: a?.doing?.kind ?? null,
        goal: a ? summarizeGoal(a) : null,
        allegiance,
        lastDecision: a ? lastDecisionOf(a) : null,
        tier: a?.frontier ? 'architect' : 'fast',
        oath: a?.oath ?? '',
        listenersCount: Object.keys(a?.methods ?? {}).length,
        beliefsCount: (a?.beliefs ?? []).length,
        contradictionsCount,
        food: a?.food ?? 0,
        morale: a?.morale ?? 0,
        fatigue: a?.fatigue ?? 0,
        said: line ? { text: line.text, tone: line.tone ?? 'plain', clock: line.clock ?? 0 } : null,
        claiming: a?.doing?.kind === 'claim' ? a.doing.for : null,
        codeLineage: a?.codeLineage ?? null,
        spreadCount: lineage.spreadByAuthor[b.id] ?? 0,
        liveCoding: codeStatus
          ? { active: codeStatus.active, stage: codeStatus.stage, version: codeStatus.version }
          : null,
      }
    })
    const own = [...thoughts].find(([, t]) => !t.job)
    const tel = minds.telemetry()
    const visibleIds = new Set(['commander', ...people.map((b) => b.id)])
    const graph = buildRumorGraph(s)
    const socialArcs = graph.edges.filter((e) => visibleIds.has(e.from) && visibleIds.has(e.to))
    return {
      ...f,
      people,
      socialArcs,
      lastBell: s.lastBell ?? null,
      latestIncident: (s.incidents ?? [])[0] ?? null,
      veyLatest: (s.veyMoves ?? [])[0] ?? null,
      latestTribunal: (s.tribunals ?? [])[0] ?? null,
      tribunalCount: (s.tribunals ?? []).length,
      pendingTribunalCount: pendingTribunalCases(s).filter((c) => !c.adjudicated).length,
      codeLineage: {
        totalEditions: lineage.totalEditions,
        totalAdoptions: lineage.totalAdoptions,
        totalRejections: lineage.totalRejections,
      },
      rumorCount: (s.rumors ?? []).length,
      liveCoding: codingFleet.streamSnapshot(8),
      knowledge: codingFleet.knowledgeSnapshot(16),
      thinking: own?.[1].label,
      asking: [...thoughts].filter(([, t]) => t.job).map(([who]) => who),
      suggesting: !!suggesting,
      suggestions:
        s.journey.suggestedFor === sceneKey(s)
          ? (s.journey.suggestions ?? []).filter((c) =>
              c.mode === 'say'
                ? f.people.some((b) => b.id === c.to)
                : c.mode === 'mira'
                  ? f.council
                  : c.mode === 'animus',
            )
          : [],
      guide: guide(s),
      tinker: {
        provider: tel.provider,
        modelOff: tel.modelOff,
        inFlight: tel.inFlight.total,
        calls: tel.totals.calls,
        decisions: tel.totals.decisions,
        avgMs: tel.totals.avgMs,
        fastModel: tel.tiers.local.model,
        archModel: tel.tiers.frontier.model,
        scored: tel.tiers.local.scored ?? true,
      },
    }
  }
  // The opening steps, then the open game.
  function guide(s) {
    const j = s.journey,
      steps = [
        [() => j.hasWalked || s.player.at !== 'keep', 'Walk with WASD or click the ground. Mira is beside you.'],
        [() => s.chat.length, 'Choose Counsel with Mira at Greykeep to ask what the valley needs.'],
        [() => j.journal.some((l) => l.who === 'Animus'), 'Ask your Animus to fetch a book at the Listening Arch.'],
        [() => j.lights.length, 'Find a lantern stone and kindle it.'],
        [() => s.t > 2 || s.player.claim, 'At the bridge, claim the bell before the hour ends.'],
      ]
    const step = steps.findIndex(([done]) => !done())
    if (step < 0) return null
    return { text: steps[step][1], step: step + 1, total: steps.length }
  }
  function askAnimus(next, words, phase) {
    const snapshot = memories.attach(structuredClone(next))
    think(
      'animus',
      'Animus',
      () =>
        envision(
          snapshot,
          words,
          (input) => minds.run(phase, input, { tier: 'frontier', priority: PLAYER }),
          phase,
        ),
      { generation: next.journey.generation },
    )
  }
  async function journey(input, words) {
    clock.running = !!input.running && !state.end
    clock.seen = performance.now()
    // A quiet poll collects the scene without acting.
    if (
      input.poll &&
      !input.dx &&
      !input.dz &&
      !input.cancel &&
      !input.action &&
      !input.destination &&
      !words &&
      !input.petition &&
      !state.journey.plan.length &&
      ![...thoughts.values()].some((t) => 'answer' in t || t.error)
    )
      return outside()
    const next = state,
      j = next.journey
    const replies = absorb(next, thoughts)
    if (input.petition) {
      authorize(next, 'chat')
      if (replies.waiting('mira')) throw Error('Mira is still thinking.')
      const petition = input.petition
      const draft = memories.attach(structuredClone(next))
      think('mira', 'Mira', async () => {
        await chat(draft, petition, (room) => minds.run('counsel', room, { tier: 'frontier', priority: PLAYER }))
        return { chat: draft.chat, draft: draft.draft }
      })
    } else if (words) {
      if (replies.waiting('animus')) throw Error('The Animus is still thinking.')
      j.generation = (j.generation ?? 0) + 1
      j.plan = []
      delete next.player.walk
      j.journal.push({ who: 'Private', text: words })
      askAnimus(next, words, 'plan')
    } else {
      const now = performance.now()
      const manual = input.action || input.dx || input.dz || input.destination || input.cancel
      const action = manual ? input.action : j.plan[0]
      const pending = ['say', 'pledge', 'release', 'seminar'].includes(action?.op) && replies.waiting(action.id)
      if (pending && manual) throw Error('Wait for their reply first.')
      const job =
        !pending &&
        (await advance(next, {
          ...input,
          seconds: Math.min((now - lastWalk) / 1000, Math.max(0, Number(input.seconds) || 0)),
        }))
      lastWalk = now
      if (job?.phase === 'arrive') askAnimus(next, job.words, job.phase)
      else if (job) {
        const person = residents(next).find((a) => a.id === job.id)
        think(
          job.id,
          job.input.name,
          () =>
            minds.run('converse', job.input, {
              tier: person?.frontier ? 'frontier' : 'local',
              priority: PLAYER,
            }),
          { job },
        )
      }
    }
    replies.published()
    attend(state, minds)
    suggest()
    return outside()
  }
  // What one person in sight weighed recently: each question, the options and how likely each was.
  function why(id) {
    const a = residents(state).find((x) => x.id === id)
    const p = state.player
    if (!a || a.inside !== p.inside || !sight(p, a, state.t, state.weather)) return null
    return { name: a.name, thoughts: (a.thoughts ?? []).slice().reverse() }
  }
  // Complete Mind Inspector snapshot for any resident (or commander).
  function mindSnapshot(id) {
    const a = id === 'commander' ? state.player : residents(state).find((x) => x.id === id)
    if (!a) return null
    const read = readerFor(state, a)
    const tel = minds.telemetry()
    const tierName = a.frontier ? 'frontier' : 'local'
    const coords = point(a)
    return {
      id: a.id,
      name: a.name,
      rank: a.rank ?? 'Resident',
      side: a.side ?? 'vale',
      at: a.at,
      x: Number.isFinite(coords?.x) ? coords.x : null,
      z: Number.isFinite(coords?.z) ? coords.z : null,
      placeName: atlas[a.at]?.[0] ?? a.at,
      superior: a.superior ?? null,
      tier: a.frontier ? 'architect' : 'fast',
      tierMeta: tel.tiers[tierName],
      oath: a.oath ?? '',
      order: a.order ?? '',
      goal: summarizeGoal(a),
      allegiance: summarizeAllegiance(state, a),
      regard: a.side === 'vale' ? regard(state, a) : null,
      routine: a.routine ?? '',
      methods: a.methods ?? {},
      listeners: Object.keys(a.methods ?? {}),
      files: programFiles(a),
      state: a.state ?? {},
      status: life.status(a.id) ?? null,
      doing: a.doing?.kind ?? null,
      thinking: a.thinking ? { question: a.thinking.question, since: a.thinking.since } : null,
      fault: a.fault ?? null,
      stats: {
        food: a.food ?? 0,
        morale: a.morale ?? 0,
        fatigue: a.fatigue ?? 0,
        wetness: a.wetness ?? 0,
        skill: a.skill ?? 1,
        version: a.version ?? 1,
        training: !!a.training,
      },
      beliefs: a.beliefs ?? [],
      memories: read({ limit: 14 }),
      promises: read({ source: 'promise', limit: 8 }),
      lessons: a.lessons ?? [],
      learned: Object.values(a.learned ?? {}).map((b) => ({
        id: b.id,
        title: b.title,
        hook: b.hook ?? null,
        verse: b.verse ?? '',
        body: b.body ?? '',
      })),
      pack: (a.pack ?? []).map((b) => ({
        id: b.id,
        kind: b.kind,
        title: b.title,
        presence: b.presence ?? null,
      })),
      thoughts: (a.thoughts ?? []).slice().reverse(),
      revisions: mindRevisions.get(a.id) ?? [],
      epistemic: epistemicSnapshot(state, a),
      codeLineage: a.codeLineage ?? null,
      liveCoding: codingFleet.statusFor(a.id),
    }
  }

  async function evolveMind(id, body = {}) {
    const a = residents(state).find((x) => x.id === id)
    if (!a) throw Error('Unknown resident: ' + id)
    const mode = body.mode || 'rehearse'
    const scenario = ['quiet', 'hungry', 'rumour'].includes(body.scenario) ? body.scenario : 'quiet'
    if (mode === 'rehearse') {
      const candidate = typeof body.routine === 'string' && body.routine.trim() ? body.routine : a.routine
      if (!candidate?.trim()) throw Error(a.name + ' has no routine body to rehearse.')
      compile(candidate)
      const result = await rehearse(state, null, scenario, candidate)
      return {
        ok: true,
        mode: 'rehearse',
        id: a.id,
        name: a.name,
        scenario,
        result,
        diff: diffLines(a.routine ?? '', candidate),
      }
    }
    if (mode === 'draft') {
      const instruction = String(body.prompt || '').trim()
      if (!instruction) throw Error('Describe how you want to evolve this resident’s routine.')
      const person = {
        id: a.id,
        name: a.name,
        rank: a.rank,
        side: a.side,
        oath: a.oath,
        routine: a.routine ?? '',
        listeners: Object.keys(a.methods ?? {}),
      }
      const guideText = loopManual + '\n' + manual
      let proposal = await minds.run(
        'evolve',
        { person, instruction, manual: guideText, retry: '' },
        { tier: 'frontier', priority: PLAYER, owner: a.id },
      )
      let rehearsal
      try {
        compile(proposal.routine)
        rehearsal = await rehearse(state, null, scenario, proposal.routine)
      } catch (err) {
        proposal = await minds.run(
          'evolve',
          { person, instruction, manual: guideText, retry: err.message },
          { tier: 'frontier', priority: PLAYER, owner: a.id },
        )
        compile(proposal.routine)
        rehearsal = await rehearse(state, null, scenario, proposal.routine)
      }
      return {
        ok: true,
        mode: 'draft',
        id: a.id,
        name: a.name,
        before: a.routine ?? '',
        after: proposal.routine,
        oath: proposal.oath || a.oath,
        note: proposal.note || 'Drafted by Tinker Architect.',
        diff: diffLines(a.routine ?? '', proposal.routine),
        rehearsal,
      }
    }
    if (mode === 'apply') {
      const nextRoutine = String(body.routine ?? '').trim()
      if (!nextRoutine) throw Error('Provide a TypeScript routine body to apply.')
      compile(nextRoutine)
      const rehearsal = await rehearse(state, null, scenario, nextRoutine)
      const before = a.routine ?? ''
      const diff = diffLines(before, nextRoutine)
      codingFleet.ensureAgent(a.id)
      life.release(a)
      a.routine = nextRoutine
      if (typeof body.oath === 'string' && body.oath.trim()) a.oath = body.oath.trim()
      a.version = (a.version ?? 1) + 1
      delete a.fault
      const history = mindRevisions.get(a.id) ?? []
      history.unshift({
        version: a.version,
        at: Date.now(),
        note: String(body.note || 'Updated from Mind Inspector'),
        diff,
      })
      if (history.length > 10) history.length = 10
      mindRevisions.set(a.id, history)
      codingFleet.recordExternalCommit(a.id, nextRoutine, String(body.note || 'Updated from Mind Inspector'))
      log(state, a.name + ' adopted revised routine v' + a.version + '.')
      await life.sync()
      saveState()
      return {
        ok: true,
        mode: 'apply',
        id: a.id,
        name: a.name,
        version: a.version,
        diff,
        rehearsal,
        mind: mindSnapshot(a.id),
      }
    }
    throw Error('Unsupported evolve mode: ' + mode)
  }

  let actualPort = port
  const allowedHosts = () => new Set(['127.0.0.1:' + actualPort, 'localhost:' + actualPort])
  const allowedOrigins = () => new Set(['http://127.0.0.1:' + actualPort, 'http://localhost:' + actualPort])

  const server = createServer(async (req, res) => {
    const send = (v, code = 200) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(v))
    }
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    )
    if (!allowedHosts().has(req.headers.host)) return send({}, 403)
    const rawUrl = typeof req.url === 'string' ? req.url : ''
    if (!rawUrl.startsWith('/') || rawUrl.startsWith('//') || rawUrl.includes('\0')) {
      return send({ error: 'Malformed request URL.' }, 400)
    }
    let parsedUrl
    try {
      parsedUrl = new URL(rawUrl, 'http://127.0.0.1:' + actualPort)
    } catch {
      return send({ error: 'Malformed request URL.' }, 400)
    }
    const pathname = parsedUrl.pathname

    if (req.method === 'GET') {
      try {
        if (pathname === '/api/health') {
          const tinker = await cachedTinkerHealth(parsedUrl.searchParams.get('fresh') === '1')
          return send({
            ok: true,
            game: 'greyvale',
            port: actualPort,
            modelOff: isModelOff(),
            tinker,
            telemetry: minds.telemetry(),
          })
        }
        if (pathname === '/api/telemetry') {
          return send(minds.telemetry())
        }
        if (pathname === '/api/rumors') {
          return send(buildRumorGraph(state))
        }
        if (pathname === '/api/coding-stream') {
          const limit = Math.max(1, Math.min(40, Number(parsedUrl.searchParams.get('limit')) || 24))
          const wantsSse =
            parsedUrl.searchParams.get('stream') === '1' ||
            String(req.headers.accept || '').includes('text/event-stream')
          if (wantsSse) {
            res.writeHead(200, {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
              Connection: 'keep-alive',
            })
            const push = (evName, payload) => {
              if (!res.writableEnded) res.write(`event: ${evName}\ndata: ${JSON.stringify(payload)}\n\n`)
            }
            push('snapshot', codingFleet.streamSnapshot(limit))
            const unsub = codingFleet.subscribeStream((ev) => {
              push('code', { event: ev, snapshot: codingFleet.streamSnapshot(limit) })
            })
            const hb = setInterval(() => {
              if (!res.writableEnded) res.write(': ping\n\n')
            }, 15000)
            req.on('close', () => {
              clearInterval(hb)
              unsub()
            })
            return
          }
          return send(codingFleet.streamSnapshot(limit))
        }
        if (pathname === '/api/state' || pathname === '/api/field') {
          return send(outside())
        }
        if (pathname.startsWith('/api/mind/')) {
          let targetId
          try {
            targetId = decodeURIComponent(pathname.slice('/api/mind/'.length))
          } catch {
            return send({ error: 'Malformed request URL.' }, 400)
          }
          if (!targetId || targetId.includes('/') || targetId.includes('\0')) {
            return send({ error: 'Malformed resident id.' }, 400)
          }
          const snap = mindSnapshot(targetId)
          return snap ? send(snap) : send({ error: 'Unknown resident.' }, 404)
        }
        if (/^\/voice\/\d+$/.test(pathname)) {
          const line = state.player.heard.find((v) => v.audio?.id === Number(pathname.slice(7)))
          if (!line?.understood) return send({}, 404)
          const audio = await synthesize(line)
          if (!audio.length) return send({ error: 'Install the local voices.' }, 503)
          res.writeHead(200, { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' })
          return res.end(audio)
        }
        if (pathname === '/field') return send(outside())
        if (pathname.startsWith('/why/')) {
          let targetId
          try {
            targetId = decodeURIComponent(pathname.slice(5))
          } catch {
            return send({ error: 'Malformed request URL.' }, 400)
          }
          if (!targetId || targetId.includes('/') || targetId.includes('\0')) {
            return send({ error: 'Malformed request URL.' }, 400)
          }
          const found = why(targetId)
          return found ? send(found) : send({ error: 'They are out of sight.' }, 404)
        }
        if (pathname === '/roll') {
          if (!atYard(state)) return send({ error: 'Read the roll at the parade yard.' }, 403)
          const { local, books, workshops, chronicle, gold, food, levy } = view(state)
          return send({ local, books, workshops, chronicle, gold, food, levy })
        }
        const path = asset(pathname)
        if (!path || !existsSync(path)) return send({}, 404)
        res.setHeader('Content-Type', mime[extname(path)])
        return res.end(readFileSync(path))
      } catch (e) {
        if (!quiet) console.error('Greyvale · GET · ' + (e instanceof Error ? e.message : String(e)))
        return send({ error: 'Malformed request.' }, 400)
      }
    }

    if (req.method === 'POST' && pathname === '/api/coding-stream/trigger') {
      if (req.headers.origin && !allowedOrigins().has(req.headers.origin)) return send({}, 403)
      if (req.headers['content-type'] && !String(req.headers['content-type']).startsWith('application/json'))
        return send({}, 403)
      try {
        let raw = ''
        for await (const part of req) raw += part
        const body = raw ? JSON.parse(raw) : {}
        const targetId =
          typeof body.id === 'string' && body.id.trim()
            ? body.id.trim()
            : codingFleet.LIVE_CODER_IDS.find((cid) => {
                const resObj = residents(state).find((r) => r.id === cid)
                return resObj && epistemicSnapshot(state, resObj).summary.contradictionsCount > 0
              }) ?? 'mira'
        const reason =
          typeof body.reason === 'string' && body.reason.trim()
            ? body.reason.trim()
            : 'Live epistemic & social-contract audit triggered'
        const result = await codingFleet.triggerResident(
          targetId,
          reason,
          {
            detail: typeof body.detail === 'string' ? body.detail : '',
            scenario: ['quiet', 'hungry', 'rumour'].includes(body.scenario) ? body.scenario : 'rumour',
          },
          { force: body.force !== false },
        )
        return send({ ok: Boolean(result?.ok), skipped: Boolean(result?.skipped), result, stream: codingFleet.streamSnapshot(20) })
      } catch (e) {
        if (!quiet) console.error('Greyvale · coding-stream trigger · ' + e.message)
        return send({ ok: false, error: e.message.slice(0, 280) }, 422)
      }
    }

    if (req.method === 'POST' && (pathname === '/api/incident/trigger' || pathname === '/api/vey/counter')) {
      if (req.headers.origin && !allowedOrigins().has(req.headers.origin)) return send({}, 403)
      if (req.headers['content-type'] && !String(req.headers['content-type']).startsWith('application/json'))
        return send({}, 403)
      try {
        let raw = ''
        for await (const part of req) raw += part
        const body = raw ? JSON.parse(raw) : {}
        if (pathname === '/api/incident/trigger') {
          const incident = await triggerValleyIncident(state, minds, body)
          propagateRumors(state)
          const autoTribunal = maybeAutoConveneTribunal(state)
          saveState()
          codingFleet.observeAndTrigger({ kind: 'incident', incident })
          return send({
            ok: true,
            incident,
            autoTribunal,
            rumors: buildRumorGraph(state),
            liveCoding: codingFleet.streamSnapshot(8),
          })
        } else {
          const move = await runVeyCounterStrategy(state, minds, body)
          propagateRumors(state)
          const autoTribunal = maybeAutoConveneTribunal(state)
          saveState()
          codingFleet.observeAndTrigger({ kind: 'vey', move })
          return send({
            ok: true,
            move,
            autoTribunal,
            rumors: buildRumorGraph(state),
            liveCoding: codingFleet.streamSnapshot(8),
          })
        }
      } catch (e) {
        if (!quiet) console.error('Greyvale · ' + pathname + ' · ' + e.message)
        return send({ ok: false, error: e.message.slice(0, 280) }, 422)
      }
    }

    if (req.method === 'POST' && pathname === '/api/tribunal/convene') {
      if (req.headers.origin && !allowedOrigins().has(req.headers.origin)) return send({}, 403)
      if (req.headers['content-type'] && !String(req.headers['content-type']).startsWith('application/json'))
        return send({}, 403)
      try {
        let raw = ''
        for await (const part of req) raw += part
        const body = raw ? JSON.parse(raw) : {}
        const tribunal = conveneTribunal(state, {
          topic: typeof body.topic === 'string' ? body.topic : undefined,
          compactId: typeof body.compactId === 'string' ? body.compactId : undefined,
          accusedId: typeof body.accusedId === 'string' ? body.accusedId : undefined,
          accusedName: typeof body.accusedName === 'string' ? body.accusedName : undefined,
          witnessIds: Array.isArray(body.witnessIds) ? body.witnessIds : undefined,
          reason: typeof body.reason === 'string' ? body.reason : undefined,
          auto: false,
        })
        await life.sync()
        saveState()
        codingFleet.observeAndTrigger()
        return send({
          ok: true,
          tribunal,
          rumors: buildRumorGraph(state),
          liveCoding: codingFleet.streamSnapshot(8),
        })
      } catch (e) {
        if (!quiet) console.error('Greyvale · tribunal · ' + e.message)
        return send({ ok: false, error: e.message.slice(0, 280) }, 422)
      }
    }

    if (req.method === 'POST' && /^\/api\/mind\/[^/]+\/publish-book$/.test(pathname)) {
      if (req.headers.origin && !allowedOrigins().has(req.headers.origin)) return send({}, 403)
      if (req.headers['content-type'] && !String(req.headers['content-type']).startsWith('application/json'))
        return send({}, 403)
      let targetId
      try {
        targetId = decodeURIComponent(pathname.slice('/api/mind/'.length, -'/publish-book'.length))
      } catch {
        return send({ error: 'Malformed resident id.' }, 400)
      }
      try {
        const author =
          targetId === 'commander' ? state.player : residents(state).find((x) => x.id === targetId)
        if (!author) return send({ ok: false, error: 'Unknown resident: ' + targetId }, 404)
        let raw = ''
        for await (const part of req) raw += part
        const body = raw ? JSON.parse(raw) : {}
        const defaultCode =
          author.routine?.trim() ||
          `const conflicts = ctx.epistemic.contradictions()
if (conflicts.length) ctx.epistemic.assertBelief('Epistemic Canon', conflicts[0].summary, 'likely', 'Published Living Script audit')
await this.wait(6)`
        const code = typeof body.code === 'string' && body.code.trim() ? body.code.trim() : defaultCode
        const title =
          typeof body.title === 'string' && body.title.trim()
            ? body.title.trim()
            : `${author.name}’s Epistemic Canon v${author.version ?? 1}`
        const ruleSummary =
          typeof body.ruleSummary === 'string' && body.ruleSummary.trim()
            ? body.ruleSummary.trim()
            : `Verified epistemic cross-corroboration routine bound by ${author.name} at Hour ${state.t}.`
        const published = publishEdition(state, author, title, ruleSummary, {
          body: code,
          hook: typeof body.hook === 'string' ? body.hook : undefined,
        })
        const spread =
          body.circulate === false
            ? { adoptions: [], rejections: [] }
            : circulateEdition(state, published.editionId, {
                readerIds: Array.isArray(body.readerIds) ? body.readerIds : null,
                minCredibility:
                  typeof body.minCredibility === 'number' ? body.minCredibility : undefined,
                includeAdjacent: body.includeAdjacent !== false,
              })
        for (const ad of spread.adoptions) {
          codingFleet.recordExternalCommit(
            ad.readerId,
            code,
            `Adopted Living Script "${title}" by ${author.name}`,
          )
        }
        await life.sync()
        saveState()
        return send({
          ok: true,
          edition: published,
          adoptions: spread.adoptions,
          rejections: spread.rejections,
          lineageTree: buildCodeLineage(state),
          mind: mindSnapshot(author.id),
          stream: codingFleet.streamSnapshot(20),
          rumors: buildRumorGraph(state),
        })
      } catch (e) {
        if (!quiet) console.error('Greyvale · publish-book · ' + e.message)
        return send({ ok: false, error: e.message.slice(0, 280) }, 422)
      }
    }

    if (req.method === 'POST' && /^\/api\/mind\/[^/]+\/rollback$/.test(pathname)) {
      if (req.headers.origin && !allowedOrigins().has(req.headers.origin)) return send({}, 403)
      if (req.headers['content-type'] && !String(req.headers['content-type']).startsWith('application/json'))
        return send({}, 403)
      let targetId
      try {
        targetId = decodeURIComponent(pathname.slice('/api/mind/'.length, -'/rollback'.length))
      } catch {
        return send({ error: 'Malformed resident id.' }, 400)
      }
      try {
        let raw = ''
        for await (const part of req) raw += part
        const body = raw ? JSON.parse(raw) : {}
        const targetVersion = body.version !== undefined && body.version !== null ? Number(body.version) : undefined
        const rolled = await codingFleet.rollbackResident(targetId, targetVersion)
        if (!rolled) return send({ ok: false, error: 'Already at the initial routine revision.' }, 409)
        return send({
          ...rolled,
          mind: mindSnapshot(targetId),
          stream: codingFleet.streamSnapshot(20),
        })
      } catch (e) {
        if (!quiet) console.error('Greyvale · rollback · ' + e.message)
        return send({ ok: false, error: e.message.slice(0, 280) }, 422)
      }
    }

    if (req.method === 'POST' && /^\/api\/mind\/[^/]+\/evolve$/.test(pathname)) {
      if (req.headers.origin && !allowedOrigins().has(req.headers.origin)) return send({}, 403)
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send({}, 403)
      let targetId
      try {
        targetId = decodeURIComponent(pathname.slice('/api/mind/'.length, -'/evolve'.length))
      } catch {
        return send({ error: 'Malformed resident id.' }, 400)
      }
      try {
        let raw = ''
        for await (const part of req) raw += part
        const body = raw ? JSON.parse(raw) : {}
        const result = await evolveMind(targetId, body)
        return send(result)
      } catch (e) {
        if (!quiet) console.error('Greyvale · evolve · ' + e.message)
        return send({ ok: false, error: e.message.slice(0, 280) }, 422)
      }
    }

    if (
      req.method !== 'POST' ||
      pathname !== '/play' ||
      !allowedOrigins().has(req.headers.origin) ||
      req.headers['content-type'] !== 'application/json'
    )
      return send({}, 403)
    let locked = false
    try {
      let raw = ''
      for await (const part of req) raw += part
      const { rev, action, message, setting } = JSON.parse(raw)
      if (action === 'journey') {
        if (busy) return send({ error: 'Refresh the scene.', world: outside() }, 409)
        busy = locked = true
        return send(await journey(setting ?? {}, message))
      }
      authorize(state, action)
      if (busy) return send({ error: 'Look again in a moment.', world: outside() }, 409)
      if (action === 'rehearse') {
        const [id, scenario] = setting.split(':')
        return send(await rehearse(state, id, scenario))
      }
      if (thoughts.has('mira') && action !== 'new') throw Error('Let the ink dry first.')
      busy = locked = true
      switch (action) {
        case 'seal':
          seal(state)
          break
        case 'discard':
          state.draft = null
          break
        case 'new':
          await life.close()
          state = memories.attach(fresh())
          ensureRumorNetwork(state)
          lastTurnHour = state.t
          life = live(state)
          suggesting = null
          thoughts.clear()
          mindRevisions.clear()
          codingFleet.reset()
          break
        default:
          throw Error('Unknown action')
      }
      saveState()
      attend(state, minds)
      send(outside())
    } catch (e) {
      if (!quiet) console.error(e.message)
      send(
        {
          world: outside(),
          error: e.message.startsWith('codex-cli-failed')
            ? 'Codex backend is unavailable. Switch to default Tinker API or check Codex sign-in.'
            : e.message.slice(0, 240),
        },
        422,
      )
    } finally {
      if (locked) busy = false
    }
  })

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  actualPort = server.address().port
  const origin = 'http://127.0.0.1:' + actualPort
  if (!quiet) console.log('Greyvale · ' + origin)

  let stopping = false
  async function stop() {
    if (stopping) return
    stopping = true
    clock.stopped = true
    clearInterval(ticking)
    clearInterval(saving)
    await new Promise((resolve) => server.close(() => resolve()))
    for (let n = 0; clock.stepping && n < 100; n++) await new Promise((resolve) => setTimeout(resolve, 20))
    saveState()
    await life.close()
    closeSpeech()
    closeKnowledge()
    await minds.close()
    memories.close()
  }

  return { server, port: actualPort, origin, stop, minds, codingFleet }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = await startGreyvaleServer()
  for (const event of ['SIGINT', 'SIGTERM'])
    process.once(event, async () => {
      await app.stop()
      process.exit(0)
    })
}
