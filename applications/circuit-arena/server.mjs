// Circuit Arena: Code-Bot Colosseum — HTTP Server & Live Match Coordinator.
// Serves the zero-dependency Cyber-Colosseum UI on PORT (default 4176) and runs the
// 20 Hz tactical physics + staggered Native V8 bot execution + async Tinker orchestration,
// including Modular Mech Loadouts, 5 Dynamic Arenas, and Generative Custom Arena Forge.
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ARENA_W, ARENA_H, TICK_HZ, TIERS, ROLES, MODULES, MODULE_IDS, DEFAULT_LOADOUTS,
  getArenaPreset, listArenaPresets,
  createMatchState, stepPhysics, buildTelemetry, botProfile, pushFx, getBehaviorPattern,
} from './engine.mjs'
import {
  BOT_CONTRACT, createSquadCodebases, resetRivalCodebasesForTier,
  verifyBotCode, evaluateBot,
} from './bots.mjs'
import { createArenaMind, createSquadLiveCodingLoops, detectLiveCodingTriggers, URGENT, NEAR, STORY } from './mind.mjs'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const PUBLIC_DIR = join(__dirname, 'public')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

export function createArenaController({ offline, seed = 1337, tier = 1, mode = 'player', arena = 'classic-colosseum', autoStart = false, autoLiveCoding = true, liveCodeCooldownMs, idleAutoPauseMs = 15000 } = {}) {
  const mind = createArenaMind({ offline })
  const codebases = createSquadCodebases(tier)
  const loadouts = { ...DEFAULT_LOADOUTS }
  const customArenas = []
  let currentArena = typeof arena === 'string' ? getArenaPreset(arena) : arena?.pillars ? arena : getArenaPreset('classic-colosseum')
  const recentBlueOrders = []

  let state = createMatchState({ round: 1, tier, seed, mode, arena: currentArena, loadouts, blueStrategyNotes: recentBlueOrders })
  let waitingForClient = !autoStart
  let seenAt = autoStart ? Date.now() : 0
  if (!autoStart) state.phase = 'paused'

  let speed = 1
  let stepping = false
  let closed = false
  let loopTimer = null
  let spectateNextTimer = null
  let lastCommentTick = -100
  let roundCounter = 1
  let unlockedTier = Math.max(1, tier)
  let autoCodeEnabled = Boolean(autoLiveCoding)
  const liveCodeTracker = { bots: {}, stormSeenForRound: 0 }
  const inFlightLiveTriggers = new Set()

  const announcer = [
    {
      id: 1,
      at: Date.now(),
      round: 1,
      tick: 0,
      tone: 'hype',
      line: `Welcome to Circuit Arena (${currentArena.name})! Loadouts locked, portals live — let the code battle begin!`,
    },
  ]
  let announcerSeq = 1

  const forgeJobs = new Map()
  let lastRoundEvolution = {
    round: 0,
    rival: null,
    blue: [],
    telemetry: null,
  }
  const roundHistory = []
  const decideCaches = new Map()

  const BOT_IDS = ['blue-vanguard', 'blue-striker', 'blue-tactician', 'red-vanguard', 'red-striker', 'red-tactician']
  const liveCoding = createSquadLiveCodingLoops({
    botIds: BOT_IDS,
    getStore: (botId) => codebases[botId],
    getBot: (botId) => getBot(botId),
    getState: () => state,
    getTelemetry: () => buildTelemetry(state),
    mind,
    cooldownMs: liveCodeCooldownMs ?? (mind.offline ? 3500 : 12000),
    onSwap: (botId, rev, draft) => {
      if (closed) return
      const bot = getBot(botId)
      decideCaches.delete(botId)
      if (bot) {
        bot.action = null
        bot.intentText = `Live-coded v${rev.version}: ${rev.note}`
        pushFx(state, 'hotswap', {
          botId: bot.id,
          team: bot.team,
          x: bot.x,
          y: bot.y,
          version: rev.version,
          summary: rev.note,
        })
      }
      addAnnouncer(`LIVE CODE SWAP · ${bot?.name || botId} → v${rev.version}: "${draft?.voiceLine || rev.note}"`, 'hype')
    },
    onReject: (botId, rev, problems) => {
      if (closed) return
      const bot = getBot(botId)
      addAnnouncer(`LIVE CODE REJECTED · ${bot?.name || botId} failed sparring check (${problems?.[0] || 'invalid'})`, 'tactical')
    },
  })

  function dispatchLiveCoding(botId, reason, context = {}, opts = {}) {
    if (closed) return Promise.resolve({ skipped: true, reason: 'closed' })
    const p = liveCoding
      .trigger(botId, reason, context, opts)
      .catch(() => ({ ok: false, skipped: true }))
      .finally(() => inFlightLiveTriggers.delete(p))
    inFlightLiveTriggers.add(p)
    return p
  }

  function addAnnouncer(line, tone = 'tactical') {
    if (!line) return
    announcer.unshift({
      id: ++announcerSeq,
      at: Date.now(),
      round: state.round,
      tick: state.tick,
      tone,
      line: String(line).slice(0, 190),
    })
    if (announcer.length > 24) announcer.length = 24
  }

  function getBot(id) {
    return state.bots.find((b) => b.id === id)
  }

  function getCache(botId) {
    let m = decideCaches.get(botId)
    if (!m) {
      m = new Map()
      decideCaches.set(botId, m)
    }
    return m
  }

  function activeReplies(bot) {
    const cache = getCache(bot.id)
    const out = []
    for (const [key, entry] of cache.entries()) {
      if (state.tick <= entry.expiresAtTick) {
        out.push({ key, value: entry.value })
      } else {
        cache.delete(key)
      }
    }
    return out
  }

  function drainAsyncMindResults() {
    const tactics = mind.scheduler.take((k) => k.startsWith('tactic:'))
    for (const [key, outcome] of tactics.entries()) {
      const parts = key.split(':')
      const botId = parts[1]
      const decKey = parts.slice(2).join(':')
      const bot = getBot(botId)
      if (!bot) continue
      bot.pendingDecide = null
      if (outcome.answer) {
        const { value, probabilities } = outcome.answer
        getCache(botId).set(decKey, {
          value,
          probabilities,
          expiresAtTick: state.tick + 75,
        })
        bot.lastDecide = { key: decKey, value, probabilities, tick: state.tick }
        bot.stats.decideCalls++
        pushFx(state, 'decide', {
          botId: bot.id,
          team: bot.team,
          x: bot.x,
          y: bot.y,
          choice: value,
          probabilities,
        })
      }
    }

    const comms = mind.scheduler.take((k) => k.startsWith('comm:'))
    for (const [, outcome] of comms.entries()) {
      if (outcome.answer?.line) {
        addAnnouncer(outcome.answer.line, outcome.answer.tone)
      }
    }
  }

  function requestCommentary(eventKind, detail, force = false) {
    if (!force && state.tick - lastCommentTick < 32) return
    lastCommentTick = state.tick
    const key = `comm:${state.round}:${state.tick}:${eventKind}`
    mind.scheduler.request(
      key,
      'commentator',
      {
        eventKind,
        detail,
        score: {
          blue: Math.round(state.score.blue),
          red: Math.round(state.score.red),
          goal: state.score.goal,
        },
        round: state.round,
      },
      { tier: 'fast', priority: STORY, since: state.tick },
    )
  }

  async function evaluateDueBots() {
    const due = state.bots.filter(
      (b) => b.alive && (state.tick % 4 === b.slot % 4 || !b.action),
    )
    for (const bot of due) {
      const store = codebases[bot.id]
      if (!store) continue
      const code = store.code()
      const replies = activeReplies(bot)
      const res = await evaluateBot(state, bot, code, { replies })

      if (res.kind === 'done') {
        bot.action = res.action
        bot.memory = res.state
        if (res.geom) {
          bot.geomTelemetry = { tick: state.tick, ...res.geom }
          if (res.geom.threats?.length && (res.action?.kind === 'move' || res.action?.kind === 'dash' || res.action?.kind === 'reflect')) {
            bot.stats.dodgesTriggered++
          }
        }
        if (res.pings?.length) {
          for (const p of res.pings) {
            state.signals.push({
              team: bot.team,
              fromId: bot.id,
              fromName: bot.name,
              tag: p.tag,
              x: p.x,
              y: p.y,
              tick: state.tick,
            })
            pushFx(state, 'ping', { team: bot.team, botId: bot.id, tag: p.tag, x: p.x, y: p.y })
          }
        }
      } else if (res.kind === 'ask') {
        const reqKey = `tactic:${bot.id}:${res.key}`
        bot.pendingDecide = { key: res.key, question: res.question, options: res.options }
        const situation = `Arena ${state.arenaName}, Round ${state.round}, tick ${state.tick}/${state.maxTicks}. HP ${Math.round(bot.hp)}/${bot.maxHp}. Module: ${bot.module || 'none'} (cd ${bot.moduleCd}). Score Blue ${Math.round(state.score.blue)} vs Red ${Math.round(state.score.red)}. Beacon: ${state.beacon.owner || 'neutral'} (${Math.round(state.beacon.control)}). Storm: ${state.storm.active ? Math.round(state.storm.radius) + 'u' : 'inactive'}.`
        mind.scheduler.request(
          reqKey,
          'tactic',
          {
            bot: botProfile(bot),
            question: res.question,
            options: res.options,
            situation,
            evidence: res.evidence,
          },
          { tier: 'fast', priority: NEAR, since: state.tick },
        )
      } else if (res.kind === 'error') {
        if (!bot.stats.errors.includes(res.message)) {
          bot.stats.errors.push(res.message)
          if (bot.stats.errors.length > 6) bot.stats.errors.shift()
        }
      }
    }
  }

  async function onRoundEnded() {
    const telemetry = buildTelemetry(state)
    roundHistory.unshift({
      round: state.round,
      tier: state.tier,
      tierName: state.tierName,
      arenaName: state.arenaName,
      winner: state.winner,
      reason: state.endReason,
      score: { ...telemetry.score },
      ticks: state.tick,
    })
    if (roundHistory.length > 12) roundHistory.length = 12

    if (state.winner === 'blue' && state.tier < TIERS.length) {
      unlockedTier = Math.max(unlockedTier, state.tier + 1)
    }

    const topBlue = [...telemetry.blue].sort((a, b) => b.damageDealt - a.damageDealt)[0]
    const topRed = [...telemetry.red].sort((a, b) => b.damageDealt - a.damageDealt)[0]
    const totalBankShots = state.bots.reduce((s, b) => s + (b.stats.bankShots || 0), 0)
    const totalCrossfires = state.bots.reduce((s, b) => s + (b.stats.crossfireHits || 0), 0)
    liveCoding.recordLesson({
      key: `round:${state.round}:outcome`,
      category: state.winner === 'blue' ? 'victory' : 'counter',
      rule:
        state.winner === 'blue'
          ? `Blue won Round ${state.round} (${state.endReason}); keep feeding ${topBlue?.name || 'Blue Squad'} with crossfire angles and relay control.`
          : `Crimson took Round ${state.round} (${state.endReason}); neutralize ${topRed?.name || 'Crimson'} early and contest the center relay.`,
      evidence: `R${state.round} · ${Math.round(telemetry.score.blue)}–${Math.round(telemetry.score.red)}${totalBankShots ? ` · ${totalBankShots} bank-shots` : ''}${totalCrossfires ? ` · ${totalCrossfires} crossfires` : ''}`,
      scoreDelta: state.winner === 'blue' ? 5 : 2,
      author: state.winner === 'blue' ? topBlue?.name || 'Blue' : topRed?.name || 'Crimson',
      outcome: 'verified',
      tags: ['round', state.arenaId],
    })

    lastRoundEvolution = {
      round: state.round,
      rival: { status: 'evolving' },
      blue: [],
      telemetry,
    }

    requestCommentary('round_end', `${state.winner === 'blue' ? 'Blue' : state.winner === 'red' ? 'Crimson' : 'Draw'}: ${state.endReason}`, true)

    const rivalPromise = evolveRival({ telemetry }).catch((err) => {
      lastRoundEvolution.rival = { status: 'error', error: err?.message || String(err) }
    })

    if (state.mode === 'spectate') {
      const weakestBlue = [...telemetry.blue].sort((a, b) => a.damageDealt + a.healingDone - (b.damageDealt + b.healingDone))[0]
      const blueDirective =
        state.winner === 'blue'
          ? `Press the advantage: optimize ${weakestBlue.name} (${weakestBlue.module || 'no module'}) ballistic lead targeting (ctx.geom.leadPoint + ctx.fireAtPoint), raycast conduits, and dodge vectors against Crimson.`
          : `Adapt to counter Crimson's win (${state.endReason}): improve ${weakestBlue.name} (${weakestBlue.module || 'no module'}) survival with ctx.geom.incomingThreats() + ctx.geom.coverSpot and predictive lead aiming.`
      const bluePromise = dispatchLiveCoding(
        weakestBlue.id,
        `Post-round ${state.round} shift (${state.winner || 'draw'})`,
        { trigger: 'round_shift', directive: blueDirective, telemetry },
        { force: true },
      ).catch(() => null)
      Promise.allSettled([rivalPromise, bluePromise]).then(() => {
        if (state.mode === 'spectate' && state.phase === 'ended') {
          clearTimeout(spectateNextTimer)
          spectateNextTimer = setTimeout(() => {
            if (state.mode === 'spectate' && state.phase === 'ended') {
              const nextTier = state.winner === 'blue' ? Math.min(TIERS.length, state.tier + 1) : state.tier
              nextRound({ tier: nextTier })
            }
          }, 3800)
        }
      })
    }
  }

  async function stepOnce() {
    if (state.phase !== 'running') return
    drainAsyncMindResults()
    await evaluateDueBots()
    stepPhysics(state)

    for (const ev of state.eventsThisTick) {
      if (ev.kind === 'kill' || ev.kind === 'beacon_flip' || ev.kind === 'pillar_shatter' || ev.kind === 'conduit_burst' || ev.kind === 'storm_start') {
        requestCommentary(ev.kind, ev.detail, ev.kind === 'conduit_burst' || ev.kind === 'storm_start')
      }
    }

    if (state.phase === 'ended') {
      onRoundEnded()
    } else if (autoCodeEnabled && state.tick >= 40 && state.tick % 20 === 0) {
      const triggers = detectLiveCodingTriggers(state, liveCodeTracker)
      const triggeredTeams = new Set()
      for (const tr of triggers) {
        if (triggeredTeams.has(tr.team)) continue
        triggeredTeams.add(tr.team)
        dispatchLiveCoding(tr.botId, tr.reason, {
          trigger: tr.trigger,
          directive: tr.directive,
        })
      }
    }
  }

  function scheduleLoop() {
    clearTimeout(loopTimer)
    const interval = Math.max(16, Math.round((1000 / TICK_HZ) / speed))
    loopTimer = setTimeout(async () => {
      if (!stepping) {
        stepping = true
        try {
          if (state.phase === 'running' && idleAutoPauseMs > 0 && seenAt > 0 && Date.now() - seenAt > idleAutoPauseMs) {
            state.phase = 'paused'
            addAnnouncer('Match auto-paused after 15s of inactivity. Resume anytime!', 'tactical')
          }
          if (state.phase === 'running') {
            await stepOnce()
          } else {
            drainAsyncMindResults()
          }
        } catch (err) {
          console.error('loop error:', err)
        } finally {
          stepping = false
        }
      }
      scheduleLoop()
    }, interval)
  }

  function noteClientSeen() {
    seenAt = Date.now()
    if (waitingForClient) {
      waitingForClient = false
      if (state.phase === 'paused') state.phase = 'running'
    }
  }

  // -------------------------------------------------------------------------
  // Coaching, Forging, Loadouts, Generative Arena Forge, Rival Evolution
  // -------------------------------------------------------------------------

  async function forgeBotCode(botId, directive, { author = 'tinker-forge' } = {}) {
    const bot = getBot(botId)
    if (!bot) throw new Error(`Unknown bot id: ${botId}`)
    const store = codebases[botId]
    const currentCode = store.code()
    const telemetry = buildTelemetry(state)

    forgeJobs.set(botId, {
      status: 'forging',
      startedAt: Date.now(),
      directive,
      summary: null,
      ok: null,
      error: null,
    })

    try {
      const forged = await mind.scheduler.run(
        'forge',
        {
          bot: botProfile(bot),
          directive,
          currentCode,
          telemetry,
        },
        { tier: 'architect', priority: URGENT },
      )

      let rev
      if (forged.verification?.ok) {
        rev = store.commit(forged.code, {
          author,
          note: forged.summary || directive,
          rehearsal: forged.verification.results,
        })
        decideCaches.delete(botId)
        bot.action = null
        bot.intentText = `Hot-swapped v${rev.version}: ${forged.summary}`
        pushFx(state, 'hotswap', {
          botId: bot.id,
          team: bot.team,
          x: bot.x,
          y: bot.y,
          version: rev.version,
          summary: forged.summary,
        })
        addAnnouncer(`${bot.name} hot-swapped to v${rev.version}: "${forged.voiceLine || forged.summary}"`, 'hype')
        liveCoding.recordExternal({
          tick: state.tick,
          round: state.round,
          botId: bot.id,
          botName: bot.name,
          team: bot.team,
          role: bot.role,
          stage: 'swapped',
          trigger: author === 'player-coach' ? 'coach' : author === 'loadout-forge' ? 'loadout' : 'manual',
          reason: directive,
          summary: forged.summary || directive,
          voiceLine: forged.voiceLine || '',
          version: rev.version,
          diff: rev.diff,
          rehearsal: rev.rehearsal || [],
          problems: [],
          ms: forged.ms || 0,
        })
        if (lastRoundEvolution.round === state.round && bot.team === 'blue') {
          lastRoundEvolution.blue.push({
            botId: bot.id,
            botName: bot.name,
            summary: forged.summary,
            voiceLine: forged.voiceLine,
            version: rev.version,
            diff: rev.diff,
            rehearsal: rev.rehearsal,
            ok: true,
          })
        }
      } else {
        const problems = forged.verification?.problems || ['Failed verification']
        rev = store.reject(forged.code, problems, {
          author,
          note: `Rejected: ${forged.summary || directive}`,
          rehearsal: forged.verification?.results || [],
        })
      }

      const result = {
        ok: Boolean(forged.verification?.ok),
        botId,
        botName: bot.name,
        version: rev.version,
        summary: forged.summary,
        voiceLine: forged.voiceLine,
        diff: rev.diff,
        rehearsal: rev.rehearsal,
        problems: rev.problems,
        ms: forged.ms,
      }
      forgeJobs.set(botId, {
        status: result.ok ? 'done' : 'rejected',
        startedAt: Date.now(),
        directive,
        summary: result.summary,
        ok: result.ok,
        error: result.ok ? null : result.problems?.[0] || 'Verification failed',
      })
      return result
    } catch (err) {
      forgeJobs.set(botId, {
        status: 'error',
        startedAt: Date.now(),
        directive,
        summary: null,
        ok: false,
        error: err?.message || String(err),
      })
      throw err
    }
  }

  async function applyCoachOrder(order, explicitBotId = null) {
    const cleanOrder = String(order || '').trim()
    if (!cleanOrder) throw new Error('Enter a coaching directive first.')
    recentBlueOrders.push(`Coach order: "${cleanOrder.slice(0, 72)}"`)
    if (recentBlueOrders.length > 6) recentBlueOrders.shift()
    state.blueStrategyNotes = [...recentBlueOrders]

    const blueSquad = state.bots.filter((b) => b.team === 'blue').map(botProfile)
    const telemetry = buildTelemetry(state)

    let plan
    if (explicitBotId && getBot(explicitBotId)) {
      const target = getBot(explicitBotId)
      plan = {
        tasks: [{ botId: explicitBotId, directive: cleanOrder }],
        callout: `Direct Forge order sent to ${target.name}!`,
      }
    } else {
      plan = await mind.scheduler.run(
        'coach',
        { order: cleanOrder, squad: blueSquad, telemetry },
        { tier: 'fast', priority: URGENT },
      )
    }

    addAnnouncer(`COACH ORDER: "${plan.callout}"`, 'tactical')

    const updates = await Promise.all(
      plan.tasks.map((task) =>
        forgeBotCode(task.botId, task.directive, { author: 'player-coach' }).catch((err) => ({
          ok: false,
          botId: task.botId,
          error: err?.message || String(err),
        })),
      ),
    )

    return { ok: true, plan, updates }
  }

  async function setLoadout(botId, moduleId, { autoForge = false } = {}) {
    const bot = getBot(botId)
    if (!bot) throw new Error(`Unknown bot id: ${botId}`)
    const nextMod = moduleId === null || moduleId === '' || moduleId === 'none' ? null : String(moduleId)
    if (nextMod !== null && !MODULE_IDS.includes(nextMod)) {
      throw new Error(`Unknown mech module "${nextMod}". Valid modules: ${MODULE_IDS.join(', ')}`)
    }
    loadouts[botId] = nextMod
    bot.module = nextMod
    bot.moduleCd = 0
    const roleSpec = ROLES[bot.role]
    const modSpec = nextMod ? MODULES[nextMod] : null
    bot.kit = modSpec ? `${roleSpec.kit} Equipped Module: ${modSpec.name} (${modSpec.helper} — ${modSpec.summary})` : roleSpec.kit
    pushFx(state, 'hotswap', {
      botId: bot.id,
      team: bot.team,
      x: bot.x,
      y: bot.y,
      version: codebases[botId]?.current()?.version ?? 1,
      summary: modSpec ? `Equipped ${modSpec.name}` : 'Unequipped Module',
    })
    addAnnouncer(
      modSpec
        ? `LOADOUT BAY: ${bot.name} equipped ${modSpec.name} (${modSpec.helper})!`
        : `LOADOUT BAY: ${bot.name} cleared mech module slot.`,
      'tactical',
    )

    let forged = null
    if (autoForge && modSpec) {
      forged = await forgeBotCode(
        botId,
        `Integrate newly equipped ${modSpec.name} module using ${modSpec.helper} when ctx.self.module === '${modSpec.id}' && ctx.self.moduleCd === 0 in optimal combat situations.`,
        { author: 'loadout-forge' },
      )
    }
    return { ok: true, botId, module: nextMod, loadouts: { ...loadouts }, forged }
  }

  function findArenaById(arenaId) {
    return customArenas.find((a) => a.id === arenaId) || getArenaPreset(arenaId)
  }

  function selectArena(arenaId, { restart = true } = {}) {
    const next = findArenaById(arenaId)
    currentArena = next
    addAnnouncer(`ARENA SWITCH: Deploying squads to ${next.name} — ${next.description}`, 'tactical')
    if (restart) {
      return startMatch({ arena: next })
    }
    return getSnapshot(0)
  }

  async function forgeCustomArena(concept) {
    const cleanConcept = String(concept || '').trim()
    if (cleanConcept.length < 4) throw new Error('Describe an arena concept (at least 4 characters).')
    const res = await mind.scheduler.run('arena_forge', { concept: cleanConcept }, { tier: 'architect', priority: URGENT })
    if (!res.ok || !res.layout) {
      return { ok: false, problems: res.problems || ['Arena synthesis failed validation'], ms: res.ms }
    }
    customArenas.unshift(res.layout)
    if (customArenas.length > 8) customArenas.length = 8
    currentArena = res.layout
    const snap = startMatch({ arena: res.layout })
    addAnnouncer(`ARENA FORGE COMPLETE: "${res.layout.name}" — ${res.layout.description}`, 'hype')
    return { ok: true, arena: res.layout, state: snap, ms: res.ms }
  }

  async function evolveRival({ telemetry = buildTelemetry(state), forcedBotId = '' } = {}) {
    const rivalSquad = state.bots.filter((b) => b.team === 'red').map(botProfile)
    const currentCodes = Object.fromEntries(rivalSquad.map((b) => [b.id, codebases[b.id].code()]))
    lastRoundEvolution.rival = { status: 'evolving' }

    const res = await mind.scheduler.run(
      'rival',
      { rivalSquad, currentCodes, telemetry, forcedBotId },
      { tier: 'architect', priority: URGENT },
    )

    const bot = getBot(res.botId)
    const store = codebases[res.botId]
    let rev
    if (res.verification?.ok) {
      rev = store.commit(res.code, {
        author: 'rival-coach',
        note: res.counterSummary || res.diagnosis,
        rehearsal: res.verification.results,
      })
      decideCaches.delete(res.botId)
      if (bot) {
        bot.action = null
        pushFx(state, 'hotswap', {
          botId: bot.id,
          team: 'red',
          x: bot.x,
          y: bot.y,
          version: rev.version,
          summary: res.counterSummary,
        })
      }
      const tauntPart = res.taunt ? ` — "${res.taunt}"` : ''
      addAnnouncer(`RIVAL CAPTAIN EVOLVED ${bot?.name || res.botId} (v${rev.version})${tauntPart}`, 'dramatic')
      liveCoding.recordExternal({
        tick: state.tick,
        round: state.round,
        botId: res.botId,
        botName: bot?.name || res.botId,
        team: 'red',
        role: bot?.role || res.botId.split('-')[1],
        stage: 'swapped',
        trigger: 'round_shift',
        reason: res.diagnosis || 'Rival counter-evolution',
        summary: res.counterSummary || res.diagnosis,
        voiceLine: res.taunt || '',
        version: rev.version,
        diff: rev.diff,
        rehearsal: rev.rehearsal || [],
        problems: [],
        ms: res.ms || 0,
      })
    } else {
      rev = store.reject(res.code, res.verification?.problems || ['Failed sparring check'], {
        author: 'rival-coach',
        note: `Rejected counter: ${res.counterSummary}`,
        rehearsal: res.verification?.results || [],
      })
    }

    const summary = {
      status: res.verification?.ok ? 'done' : 'rejected',
      ok: Boolean(res.verification?.ok),
      botId: res.botId,
      botName: bot?.name || res.botId,
      diagnosis: res.diagnosis,
      counterSummary: res.counterSummary,
      taunt: res.taunt || '',
      version: rev.version,
      diff: rev.diff,
      rehearsal: rev.rehearsal,
      problems: rev.problems,
      ms: res.ms,
    }
    lastRoundEvolution.rival = summary
    return summary
  }

  async function updateBotCodeManual(botId, newCode, note = 'Manual Code Forge edit') {
    const bot = getBot(botId)
    if (!bot) throw new Error(`Unknown bot id: ${botId}`)
    const store = codebases[botId]
    const verification = await verifyBotCode(newCode, {
      role: bot.role,
      team: bot.team,
      module: bot.module,
      before: store.code(),
      requireChange: false,
    })
    if (!verification.ok) {
      const rev = store.reject(newCode, verification.problems, {
        author: 'player-edit',
        note: `Rejected edit: ${note}`,
        rehearsal: verification.results,
      })
      return { ok: false, botId, version: rev.version, problems: verification.problems, rehearsal: verification.results }
    }
    const rev = store.commit(newCode, {
      author: 'player-edit',
      note,
      rehearsal: verification.results,
    })
    decideCaches.delete(botId)
    bot.action = null
    bot.intentText = `Deployed custom v${rev.version}`
    pushFx(state, 'hotswap', { botId: bot.id, team: bot.team, x: bot.x, y: bot.y, version: rev.version, summary: note })
    addAnnouncer(`${bot.name} deployed custom routine v${rev.version}!`, 'hype')
    return { ok: true, botId, version: rev.version, diff: rev.diff, rehearsal: rev.rehearsal }
  }

  function rollbackBot(botId, targetVersion) {
    const bot = getBot(botId)
    if (!bot) throw new Error(`Unknown bot id: ${botId}`)
    const store = codebases[botId]
    const rev = store.rollback(targetVersion !== undefined ? Number(targetVersion) : undefined)
    if (!rev) return { ok: false, error: 'No earlier accepted version to roll back to.' }
    decideCaches.delete(botId)
    bot.action = null
    bot.intentText = `Rolled back to v${rev.version}`
    pushFx(state, 'hotswap', { botId: bot.id, team: bot.team, x: bot.x, y: bot.y, version: rev.version, summary: `Rollback v${rev.version}` })
    addAnnouncer(`${bot.name} rolled back to v${rev.version}.`, 'tactical')
    return { ok: true, botId, version: rev.version, code: rev.code }
  }

  function startMatch({ tier: nextTier, mode: nextMode, resetCodes = false, seed: nextSeed, arena: nextArena } = {}) {
    clearTimeout(spectateNextTimer)
    const t = nextTier !== undefined ? Math.max(1, Math.min(TIERS.length, Number(nextTier) || 1)) : state.tier
    const m = nextMode === 'spectate' || nextMode === 'player' ? nextMode : state.mode
    if (nextArena) {
      currentArena = typeof nextArena === 'string' ? findArenaById(nextArena) : nextArena
    }
    if (resetCodes) {
      const fresh = createSquadCodebases(t)
      for (const [k, v] of Object.entries(fresh)) codebases[k] = v
      roundCounter = 1
    } else if (nextTier !== undefined && t !== state.tier) {
      resetRivalCodebasesForTier(codebases, t)
    }
    decideCaches.clear()
    state = createMatchState({
      round: roundCounter,
      tier: t,
      seed: nextSeed ?? seed,
      mode: m,
      arena: currentArena,
      loadouts,
      blueStrategyNotes: recentBlueOrders,
    })
    addAnnouncer(`Round ${state.round} LIVE on ${state.arenaName} — Tier ${state.tier}: ${state.tierName}!`, 'hype')
    return getSnapshot(0)
  }

  function nextRound({ tier: nextTier, arena: nextArena } = {}) {
    clearTimeout(spectateNextTimer)
    const t = nextTier !== undefined ? Math.max(1, Math.min(TIERS.length, Number(nextTier) || 1)) : state.tier
    if (nextArena) {
      currentArena = typeof nextArena === 'string' ? findArenaById(nextArena) : nextArena
    }
    const tierChanged = t !== state.tier
    if (tierChanged) {
      resetRivalCodebasesForTier(codebases, t)
    }
    roundCounter++
    decideCaches.clear()
    state = createMatchState({
      round: roundCounter,
      tier: t,
      seed,
      mode: state.mode,
      arena: currentArena,
      loadouts,
      blueStrategyNotes: recentBlueOrders,
    })
    addAnnouncer(`Round ${state.round} START on ${state.arenaName} — Tier ${state.tier}: ${state.tierName}!`, 'hype')
    return getSnapshot(0)
  }

  function setPaused(paused) {
    seenAt = Date.now()
    waitingForClient = false
    if (state.phase === 'ended') return state.phase
    if (paused === undefined) {
      state.phase = state.phase === 'paused' ? 'running' : 'paused'
    } else {
      state.phase = paused ? 'paused' : 'running'
    }
    return state.phase
  }

  function setSpeed(nextSpeed) {
    const val = Number(nextSpeed)
    if ([0.5, 1, 2].includes(val)) speed = val
    return speed
  }

  function setMode(nextMode, nextTier) {
    if (nextMode === 'player' || nextMode === 'spectate') {
      state.mode = nextMode
    }
    if (nextTier !== undefined) {
      return startMatch({ tier: nextTier, mode: state.mode })
    }
    addAnnouncer(
      state.mode === 'spectate'
        ? 'AI vs AI Spectate Mode enabled — both Blue and Crimson Tinker coaches will auto-evolve!'
        : 'Player Commander Mode enabled — issue live coaching orders anytime!',
      'tactical',
    )
    return getSnapshot(0)
  }

  function getBotDetails(botId) {
    const bot = getBot(botId)
    const store = codebases[botId]
    if (!bot || !store) return null
    const cur = store.current()
    const rivalPatterns = state.bots
      .filter((b) => b.team !== bot.team)
      .map((b) => ({
        ...getBehaviorPattern(b),
        alive: b.alive,
        hp: Math.round(b.hp),
        maxHp: b.maxHp,
        module: b.module,
      }))
    return {
      profile: botProfile(bot),
      live: {
        hp: Math.round(bot.hp),
        maxHp: bot.maxHp,
        alive: bot.alive,
        module: bot.module,
        moduleCd: bot.moduleCd,
        intentText: bot.intentText,
        lastDecide: bot.lastDecide,
        stats: bot.stats,
        pattern: getBehaviorPattern(bot),
        rivalPatterns,
      },
      version: cur.version,
      code: cur.code,
      note: cur.note,
      author: cur.author,
      rehearsal: cur.rehearsal,
      diff: cur.diff,
      history: store.history(16).map((r) => ({
        version: r.version,
        at: r.at,
        author: r.author,
        note: r.note,
        accepted: r.accepted,
        problems: r.problems,
        diff: r.diff,
        rehearsal: r.rehearsal,
      })),
      contract: BOT_CONTRACT,
    }
  }

  function getSnapshot(sinceFx = 0) {
    const fx = state.fxLog.filter((e) => e.seq > sinceFx)
    const customList = customArenas.map((a) => ({
      id: a.id,
      name: `✦ ${a.name}`,
      theme: a.theme,
      description: a.description,
      custom: true,
      pillars: a.pillars.length,
      portals: a.portalPairs.length,
      conduits: a.conduits.length,
      beams: a.beams.length,
      stormStartTick: a.stormStartTick,
    }))
    return {
      arena: {
        width: ARENA_W,
        height: ARENA_H,
        tickHz: TICK_HZ,
        id: state.arenaId,
        name: state.arenaName,
        theme: state.arenaTheme,
        description: state.arenaDescription,
        custom: state.arenaCustom,
      },
      arenas: [...customList, ...listArenaPresets()],
      modules: MODULES,
      loadouts: { ...loadouts },
      round: state.round,
      tier: state.tier,
      tierName: state.tierName,
      tierSubtitle: state.tierSubtitle,
      unlockedTier,
      tiers: TIERS,
      mode: state.mode,
      phase: state.phase,
      speed,
      tick: state.tick,
      maxTicks: state.maxTicks,
      winner: state.winner,
      endReason: state.endReason,
      score: {
        blue: Math.round(state.score.blue * 10) / 10,
        red: Math.round(state.score.red * 10) / 10,
        goal: state.score.goal,
      },
      beacon: state.beacon,
      pads: state.pads,
      pillars: state.pillars,
      portals: state.portals,
      conduits: state.conduits,
      mines: state.mines.map((m) => ({
        id: m.id,
        ownerId: m.ownerId,
        team: m.team,
        x: Math.round(m.x),
        y: Math.round(m.y),
        triggerRadius: m.triggerRadius,
        armed: m.armTicks <= 0,
        ttl: m.ttl,
      })),
      turrets: state.turrets.map((t) => ({
        id: t.id,
        ownerId: t.ownerId,
        team: t.team,
        x: Math.round(t.x),
        y: Math.round(t.y),
        angle: Math.round(t.angle * 1000) / 1000,
        hp: Math.round(t.hp),
        maxHp: t.maxHp,
        range: t.range,
        ttl: t.ttl,
        maxTtl: MODULES.turret.duration,
      })),
      hazards: {
        beams: state.beams.map((bm) => ({
          id: bm.id,
          pivotX: bm.pivotX,
          pivotY: bm.pivotY,
          x1: Math.round(bm.x1),
          y1: Math.round(bm.y1),
          x2: Math.round(bm.x2),
          y2: Math.round(bm.y2),
          active: bm.active,
          warning: bm.warning,
        })),
        stormActive: state.storm.active,
        stormRadius: Math.round(state.storm.radius),
        stormCenter: { x: state.beacon.x, y: state.beacon.y },
        stormStartTick: state.storm.startTick,
      },
      heatmap: state.heatmap,
      crossfires: state.activeCrossfires || [],
      projectiles: state.projectiles.map((p) => ({
        id: p.id,
        team: p.team,
        kind: p.kind,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        vx: Math.round(p.vx),
        vy: Math.round(p.vy),
        originX: p.originX !== undefined ? Math.round(p.originX) : null,
        originY: p.originY !== undefined ? Math.round(p.originY) : null,
        bounceX: p.bounceX !== null && p.bounceX !== undefined ? Math.round(p.bounceX) : null,
        bounceY: p.bounceY !== null && p.bounceY !== undefined ? Math.round(p.bounceY) : null,
        reflected: Boolean(p.reflected),
        bankShot: Boolean(p.bankShot),
        ambushCrit: Boolean(p.ambushCrit),
      })),
      bots: state.bots.map((b) => {
        const cur = codebases[b.id]?.current()
        return {
          id: b.id,
          name: b.name,
          team: b.team,
          role: b.role,
          module: b.module,
          moduleCd: b.moduleCd,
          x: Math.round(b.x * 10) / 10,
          y: Math.round(b.y * 10) / 10,
          vx: Math.round(b.vx * 10) / 10,
          vy: Math.round(b.vy * 10) / 10,
          angle: Math.round(b.angle * 1000) / 1000,
          hp: Math.round(b.hp * 10) / 10,
          maxHp: b.maxHp,
          radius: b.radius,
          alive: b.alive,
          fireCd: b.fireCd,
          abilityCd: b.abilityCd,
          secondaryCd: b.secondaryCd,
          shielded: b.shielded,
          empSlowed: b.empSlowed,
          overcharged: b.overcharged,
          cloaked: b.cloaked,
          reflecting: b.reflecting,
          portalCd: b.portalCd,
          blinkFlash: b.blinkFlash,
          intentText: b.intentText,
          action: b.action,
          targetId: b.targetId,
          geomTelemetry: b.geomTelemetry && state.tick - b.geomTelemetry.tick <= 24 ? b.geomTelemetry : null,
          pattern: getBehaviorPattern(b),
          lastDecide: b.lastDecide,
          pendingDecide: b.pendingDecide ? b.pendingDecide.key : null,
          version: cur?.version ?? 1,
          codeNote: cur?.note ?? '',
          forgeStatus: forgeJobs.get(b.id) || null,
          liveLoop: liveCoding.loops.get(b.id)?.status() || null,
          stats: {
            damageDealt: Math.round(b.stats.damageDealt),
            healingDone: Math.round(b.stats.healingDone),
            shotsFired: b.stats.shotsFired,
            shotsHit: b.stats.shotsHit,
            accuracy: b.stats.shotsFired > 0 ? Math.round((b.stats.shotsHit / b.stats.shotsFired) * 100) / 100 : 1,
            leadShots: b.stats.leadShots,
            bankShotHits: b.stats.bankShotHits,
            crossfireHits: b.stats.crossfireHits,
            dodgesTriggered: b.stats.dodgesTriggered,
            kills: b.stats.kills,
            deaths: b.stats.deaths,
            empLanded: b.stats.empLanded,
            shieldAbsorbed: Math.round(b.stats.shieldAbsorbed),
            moduleUses: b.stats.moduleUses,
            shotsReflected: b.stats.shotsReflected,
            mineHits: b.stats.mineHits,
            turretDamage: Math.round(b.stats.turretDamage),
            cloakCrits: b.stats.cloakCrits,
            portalWarps: b.stats.portalWarps,
            conduitBursts: b.stats.conduitBursts,
            decideCalls: b.stats.decideCalls,
            errors: b.stats.errors.length,
          },
        }
      }),
      fx,
      fxSeq: state.fxSeq,
      announcer: announcer.slice(0, 10),
      evolution: lastRoundEvolution,
      roundHistory: roundHistory.slice(0, 6),
      knowledge: liveCoding.knowledge(16),
      tinker: mind.stats(),
      liveCoding: {
        enabled: autoCodeEnabled,
        seq: liveCoding.latestSeq(),
        loops: liveCoding.statuses(),
        recent: liveCoding.stream(0, 8).map((e) => ({
          id: e.id,
          at: e.at,
          tick: e.tick,
          round: e.round,
          botId: e.botId,
          botName: e.botName,
          team: e.team,
          stage: e.stage,
          trigger: e.trigger,
          reason: e.reason,
          summary: e.summary,
          version: e.version,
          rehearsalPassed: (e.rehearsal || []).filter((r) => r.ok).length,
          rehearsalTotal: (e.rehearsal || []).length,
          ms: e.ms,
        })),
      },
    }
  }

  function getCodingStream(since = 0, limit = 24) {
    return {
      ok: true,
      autoLiveCoding: autoCodeEnabled,
      seq: liveCoding.latestSeq(),
      loops: liveCoding.statuses(),
      knowledge: liveCoding.knowledge(16),
      stream: liveCoding.stream(since, limit),
    }
  }

  function setAutoLiveCoding(enabled) {
    autoCodeEnabled = Boolean(enabled)
    addAnnouncer(
      autoCodeEnabled
        ? 'AUTONOMOUS LIVE CODING ENABLED — squads will continuously forge & hot-swap geometry scripts!'
        : 'Autonomous Live Coding paused — manual Coach & Forge orders remain active.',
      'tactical',
    )
    return autoCodeEnabled
  }

  return {
    get state() {
      return state
    },
    codebases,
    loadouts,
    mind,
    liveCoding,
    noteClientSeen,
    startLoop: scheduleLoop,
    stepOnce,
    getSnapshot,
    getCodingStream,
    setAutoLiveCoding,
    triggerLiveCoding: dispatchLiveCoding,
    getBotDetails,
    startMatch,
    nextRound,
    setPaused,
    setSpeed,
    setMode,
    setLoadout,
    selectArena,
    forgeCustomArena,
    applyCoachOrder,
    forgeBotCode,
    evolveRival,
    updateBotCodeManual,
    rollbackBot,
    async close() {
      closed = true
      clearTimeout(loopTimer)
      clearTimeout(spectateNextTimer)
      if (inFlightLiveTriggers.size) {
        await Promise.allSettled([...inFlightLiveTriggers])
      }
      await mind.close()
    },
  }
}

async function readJsonBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > 256 * 1024) throw new Error('Request body too large')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  return JSON.parse(raw)
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

export function createArenaServer(controller) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const path = url.pathname

      if (path === '/api/health' && req.method === 'GET') {
        const tinker = await controller.mind.health()
        return sendJson(res, 200, {
          ok: true,
          game: 'circuit-arena',
          round: controller.state.round,
          tier: controller.state.tier,
          arena: controller.state.arenaId,
          phase: controller.state.phase,
          mode: controller.state.mode,
          tinker,
        })
      }

      if (path === '/api/state' && req.method === 'GET') {
        controller.noteClientSeen()
        const sinceFx = Number(url.searchParams.get('sinceFx') || 0)
        return sendJson(res, 200, controller.getSnapshot(sinceFx))
      }

      if (path === '/api/coding-stream' && req.method === 'GET') {
        controller.noteClientSeen()
        const since = Number(url.searchParams.get('since') || 0)
        const limit = Math.min(48, Math.max(1, Number(url.searchParams.get('limit') || 24)))
        const wantsSse =
          url.searchParams.get('stream') === '1' ||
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
          push('snapshot', controller.getCodingStream(0, limit))
          const unsub = controller.liveCoding.subscribe((item) => {
            push('code', { event: item, snapshot: controller.getCodingStream(0, limit) })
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
        return sendJson(res, 200, controller.getCodingStream(since, limit))
      }

      if (path === '/api/coding-stream/toggle' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const enabled = controller.setAutoLiveCoding(body.enabled)
        return sendJson(res, 200, { ok: true, autoLiveCoding: enabled })
      }

      if (path === '/api/coding-stream/trigger' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const botId = String(body.botId || 'blue-striker')
        const reason = String(body.reason || 'Live geometry optimization requested')
        const directive = String(
          body.directive ||
            'Upgrade geometric combat math: compute quadratic ballistic intercepts with ctx.geom.leadPoint + ctx.fireAtPoint, verify lanes via ctx.geom.raycast, evade incoming fire using ctx.geom.incomingThreats(), and use ctx.geom.coverSpot(threat.id).',
        )
        const out = await controller.triggerLiveCoding(
          botId,
          reason,
          { trigger: body.trigger || 'manual', directive },
          { force: body.force !== false },
        )
        return sendJson(res, 200, { ok: Boolean(out?.ok), ...out })
      }

      if (path === '/api/start' && req.method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, controller.startMatch(body))
      }

      if (path === '/api/pause' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const phase = controller.setPaused(body.paused)
        return sendJson(res, 200, { ok: true, phase })
      }

      if (path === '/api/speed' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const speed = controller.setSpeed(body.speed)
        return sendJson(res, 200, { ok: true, speed })
      }

      if (path === '/api/mode' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const snap = controller.setMode(body.mode, body.tier)
        return sendJson(res, 200, { ok: true, state: snap })
      }

      if (path === '/api/loadout' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const result = await controller.setLoadout(body.botId, body.module, { autoForge: Boolean(body.autoForge) })
        return sendJson(res, 200, result)
      }

      if (path === '/api/arena/select' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const snap = controller.selectArena(body.arenaId, { restart: body.restart !== false })
        return sendJson(res, 200, { ok: true, state: snap })
      }

      if (path === '/api/arena/forge' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const result = await controller.forgeCustomArena(body.concept)
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (path === '/api/coach' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const result = await controller.applyCoachOrder(body.order, body.botId || null)
        return sendJson(res, 200, result)
      }

      if (path === '/api/evolve' && req.method === 'POST') {
        const body = await readJsonBody(req)
        if (body.team === 'red') {
          const rival = await controller.evolveRival({ forcedBotId: body.botId || '' })
          return sendJson(res, 200, { ok: rival.ok, rival })
        }
        const telemetry = buildTelemetry(controller.state)
        let botId = body.botId
        if (!botId) {
          const weakest = [...telemetry.blue].sort((a, b) => a.damageDealt + a.healingDone - (b.damageDealt + b.healingDone))[0]
          botId = weakest?.id || 'blue-striker'
        }
        const focus =
          body.focus ||
          'Analyze match telemetry and upgrade positioning, module usage, conduit/portal plays, cover timing, and target priority to win the next round.'
        const result = await controller.forgeBotCode(botId, focus, { author: 'tinker-evolve' })
        return sendJson(res, 200, result)
      }

      if (path === '/api/next-round' && req.method === 'POST') {
        const body = await readJsonBody(req)
        if (body.evolveRival) {
          await controller.evolveRival().catch(() => null)
        }
        return sendJson(res, 200, controller.nextRound(body))
      }

      const botMatch = path.match(/^\/api\/bot\/([a-z0-9-]+)(?:\/(code|rollback))?$/)
      if (botMatch) {
        const [, botId, sub] = botMatch
        if (!sub && req.method === 'GET') {
          const details = controller.getBotDetails(botId)
          if (!details) return sendJson(res, 404, { ok: false, error: 'Bot not found' })
          return sendJson(res, 200, details)
        }
        if (sub === 'code' && req.method === 'POST') {
          const body = await readJsonBody(req)
          const resData = await controller.updateBotCodeManual(botId, body.code, body.note || 'Custom Forge Edit')
          return sendJson(res, resData.ok ? 200 : 400, resData)
        }
        if (sub === 'rollback' && req.method === 'POST') {
          const body = await readJsonBody(req)
          const resData = controller.rollbackBot(botId, body.version)
          return sendJson(res, resData.ok ? 200 : 400, resData)
        }
      }

      if (req.method === 'GET') {
        const rel = path === '/' ? 'index.html' : path.replace(/^\/+/, '')
        const safe = normalize(rel).replace(/^(\.\.[/\\])+/, '')
        const full = join(PUBLIC_DIR, safe)
        if (full.startsWith(PUBLIC_DIR) && existsSync(full)) {
          const ext = extname(full)
          res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' })
          res.end(readFileSync(full))
          return
        }
      }

      sendJson(res, 404, { ok: false, error: 'Not found' })
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err?.message || String(err) })
    }
  })
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])
if (isMain) {
  const port = Number(process.env.PORT || 4176)
  const controller = createArenaController({ autoStart: false })
  controller.startLoop()
  const server = createArenaServer(controller)
  server.listen(port, '0.0.0.0', () => {
    console.log(`Circuit Arena: Code-Bot Colosseum listening on http://127.0.0.1:${port}`)
  })
  const shutdown = async () => {
    server.close()
    await controller.close()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
