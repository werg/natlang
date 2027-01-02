// Chronicle Forge — NatLang Mind Bridge & Tinker API Scheduler.
// Connects `mind/*.nl` functions (`tactic.nl`, `gambit_forge.nl`, `dm_adapt.nl`, `banter.nl`)
// to `tinkerFastTier` (logprob decision scoring + banter) and `tinkerArchitectTier`
// (`semanticRepair` + `verifyBehavior` Gambit forging & Dungeon Master co-evolution).

import { readFileSync } from 'node:fs'
import { loadVirtualNatlang } from '@natlang/node'
import { semanticRepair } from '@natlang/node/std'
import { tinkerFastTier, tinkerArchitectTier, decided, probeTinkerHealth } from '../routines/tiers.mjs'
import { createScheduler, URGENT, NEAR, STORY } from '../routines/scheduler.mjs'
import { createTelemetryBus, createLiveCodingLoop, createKnowledgeLedger } from '../routines/harness.mjs'
import {
  HERO_IDS,
  HERO_TEMPLATES,
  FLOORS,
  RELICS,
  UNLOCKABLE_SKILL_BY_HERO,
  buildTelemetry,
  sanitizeForgedEncounter,
  logEvent,
  emitFx,
} from './dungeon.mjs'
import { GAMBIT_CONTRACT, cleanGambitCode, verifyGambit, verifyDmDoctrine } from './party.mjs'

const readText = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')
const mindTypes = readText('./mind/types.ts')
const loadNl = (name) =>
  loadVirtualNatlang({ 'types.ts': mindTypes, [`${name}.nl`]: readText(`./mind/${name}.nl`) }, `${name}.nl`)

export const mindFns = {
  tactic: loadNl('tactic'),
  gambit_forge: loadNl('gambit_forge'),
  dm_adapt: loadNl('dm_adapt'),
  encounter_forge: loadNl('encounter_forge'),
  banter: loadNl('banter'),
}

export function isModelDisabled() {
  return process.env.CHRONICLE_MODEL === 'off' || process.env.NATLANG_GAME_MODEL === 'off'
}

export function heroProfileFor(heroId, relics = [], heroUnit = null) {
  const t = HERO_TEMPLATES[heroId]
  return {
    id: t.id,
    name: t.name,
    role: t.role,
    kit: t.kit,
    relics: [...relics],
    unlockedSkills: [...(heroUnit?.unlockedSkills || [])],
    upgradedSkills: [...(heroUnit?.upgradedSkills || [])],
  }
}

/** Detect which hero(es) a plain-English campfire order targets. */
export function resolveTargetHeroes(targetHero, orderText) {
  const cleanTarget = String(targetHero || '').toLowerCase().trim()
  if (HERO_IDS.includes(cleanTarget)) return [cleanTarget]
  const text = String(orderText || '').toLowerCase()
  const mentioned = HERO_IDS.filter((id) => text.includes(id) || text.includes(HERO_TEMPLATES[id].role))
  if (mentioned.length) return mentioned
  if (cleanTarget === 'party' || cleanTarget === 'all') return [...HERO_IDS]
  // Default heuristic by tactical keyword
  if (/(lava|bash|taunt|aegis|shield|knockback)/.test(text)) return ['seraphina']
  if (/(frost|freeze|shatter|arcane|blink)/.test(text)) return ['orin']
  if (/(volley|arrow|snare|trap|chest|snipe)/.test(text)) return ['kira']
  if (/(heal|elixir|acid|smoke|potion|flask)/.test(text)) return ['bram']
  return ['seraphina']
}

function offlineDirectiveRewrite(heroId, prevCode, directive) {
  const d = String(directive || '').toLowerCase()
  const stamp = `// Campfire Order: ${String(directive || '').replace(/\s+/g, ' ').slice(0, 90)}\n`
  if (heroId === 'seraphina' && /(lava|hazard|bash|knockback|push)/.test(d)) {
    return (
      stamp +
      `const enemies = ctx.enemies;
if (!enemies.length) {
  const chest = ctx.chests.find((c) => ctx.dist(ctx.self, c) <= 1);
  if (chest) return ctx.openChest();
  return ctx.guard();
}
const adj = enemies.filter((e) => ctx.dist(ctx.self, e) === 1);
if (adj.length && ctx.canUse('shield_bash')) {
  const hazardPush = adj.find((e) => {
    const kb = ctx.knockbackPreview(ctx.self, e, 2);
    return kb.hit === 'lava' || kb.hit === 'acid' || kb.hit === 'pillar';
  });
  if (hazardPush) return ctx.skill('shield_bash', hazardPush.id);
}
const lowAlly = ctx.lowestAlly(false);
if (lowAlly && lowAlly.hp / lowAlly.maxHp < 0.5 && ctx.canUse('taunt_guard')) return ctx.skill('taunt_guard');
if (adj.length && ctx.canUse('shield_bash')) return ctx.skill('shield_bash', adj[0].id);
if (adj.length) return ctx.attack(adj[0].id);
const nearest = ctx.nearestEnemy();
const step = nearest ? ctx.stepToward(nearest.x, nearest.y, true) : null;
return step ? ctx.move(step.x, step.y) : ctx.guard();`
    )
  }
  if (heroId === 'bram' && /(heal|elixir|hp|triage|below)/.test(d)) {
    return (
      stamp +
      `const injured = ctx.lowestAlly(true);
if (injured && injured.hp / injured.maxHp < 0.65 && ctx.canUse('healing_elixir')) {
  if (ctx.dist(ctx.self, injured) <= 4) return ctx.skill('healing_elixir', injured.id);
  const step = ctx.stepToward(injured.x, injured.y, true);
  if (step) return ctx.move(step.x, step.y);
}
if (!ctx.enemies.length) return ctx.guard();
const target = ctx.enemies.find((e) => !e.statuses.acid && ctx.dist(ctx.self, e) <= 4) || ctx.nearestEnemy();
if (target && ctx.dist(ctx.self, target) <= 4 && ctx.canUse('acid_flask')) return ctx.skill('acid_flask', { x: target.x, y: target.y });
if (target && ctx.dist(ctx.self, target) <= ctx.self.attackRange) return ctx.attack(target.id);
const step = target ? ctx.stepToward(target.x, target.y, true) : null;
return step ? ctx.move(step.x, step.y) : ctx.guard();`
    )
  }
  return `${stamp}${prevCode}`
}

function offlineDmCounterCode(nextFloor, telemetry, isPhase2 = false) {
  if (isPhase2 || telemetry.bossPhase2) {
    return `// The Chronomancer PHASE-2 CHRONO-SHIFT Doctrine (Time-Rift Unbound)
const heroes = ctx.heroes;
if (!heroes.length) return ctx.guard();
const target = ctx.lowestHero() || ctx.heroByRole('alchemist') || ctx.nearestHero();
if (!target) return ctx.guard();
const d = ctx.dist(ctx.self, target);
const skill = ctx.self.boss ? (ctx.turn % 2 === 0 ? 'line_lance' : 'aoe_blast') : (ctx.self.attackRange >= 4 ? 'aoe_blast' : 'strike');
if (d <= ctx.self.attackRange) {
  const kite = ctx.self.boss || ctx.self.attackRange >= 4 ? ctx.stepAwayFrom(target.x, target.y) : null;
  return ctx.telegraph(skill, target.id, kite);
}
const step = ctx.stepToward(target.x, target.y, true);
if (step && ctx.dist(step, target) <= ctx.self.attackRange + 1) return ctx.telegraph(skill, target.id, step);
return step ? ctx.move(step.x, step.y) : ctx.guard();`
  }
  const focusRole =
    telemetry.hazardKnockbacks >= 2 || (telemetry.iceSkids || 0) >= 1 || (telemetry.kegDetonations || 0) >= 1
      ? 'paladin'
      : telemetry.corrosiveCombos >= 2 || (telemetry.rangedKites || 0) >= 2
        ? 'ranger'
        : telemetry.shatterCombos >= 2 || (telemetry.chainElectroshocks || 0) >= 1 || (telemetry.prismDeflections || 0) >= 1
          ? 'arcanist'
          : 'alchemist'
  return `// Dungeon Master Floor ${nextFloor} Counter-Trap & Shove Doctrine (Focus: ${focusRole})
const heroes = ctx.heroes;
if (!heroes.length) return ctx.guard();
const paladin = ctx.heroByRole('paladin');
let target = ctx.heroByRole('${focusRole}') || ctx.lowestHero() || ctx.nearestHero();
if (ctx.self.statuses.taunt && paladin && ctx.dist(ctx.self, paladin) <= ctx.self.attackRange + 2) {
  target = paladin;
}
if (!target) return ctx.guard();
// Counter knockback / kiting heroes: push them toward hazards or lay a Temporal Snare Rune!
const pushCand = ctx.pushHero(target.id);
const pushPrev = ctx.sim.previewAction(pushCand);
if (pushPrev.legal && (pushPrev.pushHazardHit === 'lava' || pushPrev.pushHazardHit === 'acid' || pushPrev.pushHazardHit === 'keg' || pushPrev.pushHazardHit === 'temporal_snare')) {
  return pushCand;
}
const trapTile = ctx.stepToward(target.x, target.y, true);
if (trapTile && (ctx.turn % 2 === 1)) {
  const trapAct = ctx.placeTrap(trapTile.x, trapTile.y);
  const trapPrev = ctx.sim.previewAction(trapAct);
  if (trapPrev.legal && trapPrev.trapBlocksHero) return trapAct;
}
const d = ctx.dist(ctx.self, target);
const skill = ctx.self.boss || ctx.self.attackRange >= 4 ? 'aoe_blast' : 'strike';
if (d <= ctx.self.attackRange) {
  const kite = ctx.self.attackRange >= 4 && d <= 2 ? ctx.stepAwayFrom(target.x, target.y) : null;
  return ctx.telegraph(skill, target.id, kite);
}
const step = ctx.stepToward(target.x, target.y, true);
if (step && ctx.dist(step, target) <= ctx.self.attackRange + 1) return ctx.telegraph(skill, target.id, step);
return step ? ctx.move(step.x, step.y) : ctx.guard();`
}

function offlineEncounterForge(nextFloor, nextFloorName, partyGambits, telemetry, existingRelics) {
  const heavyFreeze = (telemetry.shatterCombos || 0) + (telemetry.brittleCrystals || 0) >= 1
  const heavyAcid = (telemetry.corrosiveCombos || 0) >= 1
  const heavyPush = (telemetry.hazardKnockbacks || 0) + (telemetry.iceSkids || 0) >= 1
  const trait = heavyPush
    ? {
        id: `spiked_bulwark_f${nextFloor}`,
        name: 'Spiked Bulwark',
        description: 'Reflects 5 melee thorns damage when struck at close range.',
        counterReason: 'Punishes Seraphina knockback dives and melee Shield Bash setups.',
        bonusHp: 20 + nextFloor * 2,
        bonusArmor: 1,
        bonusAttack: 2,
        mechanic: 'thorns',
      }
    : heavyFreeze
      ? {
          id: `cryo_carapace_f${nextFloor}`,
          name: 'Cryo Carapace',
          description: 'Reduces incoming frost and arcane burst damage by 30%.',
          counterReason: 'Shakes up Orin Frost Nova & Shatter burst Gambits.',
          bonusHp: 18 + nextFloor * 3,
          bonusArmor: 1,
          bonusAttack: 2,
          mechanic: 'frost_ward',
        }
      : heavyAcid
        ? {
            id: `alkali_shell_f${nextFloor}`,
            name: 'Alkali Shell',
            description: 'Resists acid damage by 30% and halves armor shred.',
            counterReason: 'Counters Bram Acid Flask into Kira Corrosive Volley routines.',
            bonusHp: 20 + nextFloor * 2,
            bonusArmor: 2,
            bonusAttack: 2,
            mechanic: 'acid_shield',
          }
        : {
            id: `phase_mirage_f${nextFloor}`,
            name: 'Phase Mirage',
            description: 'Gains +8 temporal shield once per round when struck.',
            counterReason: 'Forces the party to layer multi-hero Synergy Bonds to break shields.',
            bonusHp: 18 + nextFloor * 2,
            bonusArmor: 1,
            bonusAttack: 3,
            mechanic: 'blink_evade',
          }

  const gambitMentionsWater = partyGambits.some((g) => /water|arcane_bolt|chain_lightning/i.test(g.codeExcerpt))
  const relic = gambitMentionsWater
    ? {
        id: `stormcoil_conduit_f${nextFloor}`,
        name: 'Stormcoil Conduit',
        flavor: 'A crackling brass prism tuned to floodwater arcs and frost crystals.',
        targetHero: 'orin',
        statBonus: { maxMana: 12, skillPower: 4, comboBonus: 6 },
        effectText: '+12 Max Mana, +4 Skill Power, +6 Elemental Combo dmg',
      }
    : {
        id: `cinder_catalyst_f${nextFloor}`,
        name: 'Cinder Catalyst',
        flavor: 'Volatile alchemical flint that supercharges oil infernos and brittle shatters.',
        targetHero: 'bram',
        statBonus: { maxHp: 14, skillPower: 4, comboBonus: 6 },
        effectText: '+14 Max HP, +4 Skill Power, +6 Elemental Combo dmg',
      }

  return sanitizeForgedEncounter(
    {
      relic,
      minibossTrait: trait,
      curatorNote: `Forged for ${nextFloorName}: wield ${relic.name} against the ${trait.name} threat!`,
    },
    nextFloor,
    existingRelics,
  )
}

export function createMind() {
  const telemetry = createTelemetryBus(60)
  let fastTierPromise = null
  let archTierPromise = null
  let fastTierRef = null
  let archTierRef = null

  const getFastTier = async () => {
    if (isModelDisabled()) return null
    fastTierPromise ??= tinkerFastTier().then(
      (t) => {
        fastTierRef = t
        return t
      },
      (err) => {
        fastTierPromise = null
        telemetry.emit('tinker-error', { tier: 'fast', error: err?.message || String(err) })
        return null
      },
    )
    return fastTierPromise
  }

  const getArchTier = async () => {
    if (isModelDisabled()) return null
    archTierPromise ??= tinkerArchitectTier().then(
      (t) => {
        archTierRef = t
        return t
      },
      (err) => {
        archTierPromise = null
        telemetry.emit('tinker-error', { tier: 'architect', error: err?.message || String(err) })
        return null
      },
    )
    return archTierPromise
  }

  const scheduler = createScheduler({
    tiers: {
      fast: () => getFastTier(),
      arch: () => getArchTier(),
    },
    slots: { fast: 4, arch: 2 },
    kinds: {
      async tactic(tier, input) {
        if (!tier) return { value: input.options[0], probabilities: null, source: 'offline' }
        const out = await decided(tier, mindFns.tactic.among(input.options), [
          input.hero,
          input.question,
          input.situation,
          input.evidence,
        ])
        return { value: out.value, probabilities: out.probabilities, source: tier.model || 'tinker-fast' }
      },
      async banter(tier, input) {
        if (!tier) return null
        return tier.runtime.run(() => mindFns.banter(input.heroId, input.eventSummary, input.floorName))
      },
    },
    log: (msg) => telemetry.emit('scheduler', { msg }),
  })

  async function decideTactic(heroId, key, question, options, evidence, observation) {
    const t0 = Date.now()
    if (isModelDisabled()) {
      const value = options[0]
      const probs = Object.fromEntries(options.map((o, i) => [o, i === 0 ? 0.72 : Number((0.28 / Math.max(1, options.length - 1)).toFixed(2))]))
      telemetry.emit('tactic-decision', { heroId, key, chosen: value, probabilities: probs, source: 'offline', ms: 1 })
      return { value, probabilities: probs, source: 'offline', ms: 1 }
    }
    const hero = heroProfileFor(heroId, observation?.self?.relics || [])
    const situation = `Floor ${observation?.floor ?? 1}, Turn ${observation?.turn ?? 1}. ${hero.name} HP ${observation?.self?.hp}/${observation?.self?.maxHp}, Mana ${observation?.self?.mana}/${observation?.self?.maxMana}. Enemies alive: ${observation?.enemies?.length ?? 0}. Telegraphs active: ${observation?.telegraphs?.length ?? 0}.`
    try {
      const res = await scheduler.run(
        'tactic',
        { hero, question, situation, evidence, options },
        { tier: 'fast', priority: URGENT },
      )
      const ms = Date.now() - t0
      telemetry.emit('tactic-decision', {
        heroId,
        key,
        question,
        chosen: res.value,
        probabilities: res.probabilities,
        source: res.source,
        ms,
      })
      return { ...res, ms }
    } catch (err) {
      const ms = Date.now() - t0
      telemetry.emit('tactic-fallback', { heroId, key, error: err?.message || String(err), ms })
      return { value: options[0], probabilities: null, source: 'fallback', ms }
    }
  }

  async function forgeHeroGambit({ heroId, directive, dungeonState, harness }) {
    const cleanDirective = String(directive || '').trim()
    if (!cleanDirective) throw Error('Campfire order cannot be empty.')
    const store = harness.heroStores[heroId]
    if (!store) throw Error(`Unknown hero "${heroId}".`)
    const prevCode = store.code()
    const heroUnit = dungeonState.heroes.find((h) => h.id === heroId)
    const profile = heroProfileFor(heroId, heroUnit?.relics || [], heroUnit)
    const snapTelemetry = buildTelemetry(dungeonState)
    const t0 = Date.now()

    if (isModelDisabled()) {
      const code = offlineDirectiveRewrite(heroId, prevCode, cleanDirective)
      const report = await verifyGambit(heroId, code, { directive: cleanDirective, before: prevCode, requireChange: true })
      const ms = Date.now() - t0
      if (!report.ok) {
        const rej = store.reject(code, report.problems, { author: 'offline-forge', note: cleanDirective, rehearsal: report })
        return { ok: false, heroId, revision: rej, problems: report.problems, rehearsal: report, latencyMs: ms }
      }
      const rev = store.commit(code, { author: 'offline-forge', note: cleanDirective, rehearsal: report })
      telemetry.emit('gambit-forged', { heroId, version: rev.version, note: cleanDirective, ms, source: 'offline' })
      return {
        ok: true,
        heroId,
        revision: rev,
        diff: rev.diff,
        rehearsal: report,
        summary: `Updated ${profile.name} gambit for campfire order`,
        voiceLine: `${profile.name} nods and sharpens a new combat gambit.`,
        problems: [],
        latencyMs: ms,
      }
    }

    const tier = await getArchTier()
    if (!tier) throw Error('Tinker Architect tier is unavailable.')

    let lastReport = null
    const draft = async (codeSoFar, problems) => {
      const res = await mindFns.gambit_forge(
        profile,
        GAMBIT_CONTRACT,
        cleanDirective,
        codeSoFar,
        snapTelemetry,
        problems,
      )
      return {
        code: cleanGambitCode(res?.code ?? codeSoFar),
        summary: String(res?.summary || cleanDirective).trim().slice(0, 120),
        voiceLine: String(res?.voiceLine || `${profile.name} commits the new gambit.`).trim().slice(0, 140),
      }
    }

    const repaired = await tier.runtime.run(async () => {
      const first = await draft(prevCode, [])
      return semanticRepair(first, {
        attempts: 2,
        identity: (v) => cleanGambitCode(v?.code),
        check: async (v) => {
          const report = await verifyGambit(heroId, v?.code ?? '', {
            directive: cleanDirective,
            before: prevCode,
            requireChange: true,
          })
          lastReport = report
          return report.problems
        },
        fix: (v, problems) => draft(v?.code ?? prevCode, problems),
      })
    })

    const ms = Date.now() - t0
    if (!repaired.ok) {
      const rej = store.reject(repaired.value?.code ?? '', repaired.problems ?? ['Rehearsal failed'], {
        author: tier.model || 'tinker-architect',
        note: `Rejected: ${cleanDirective}`,
        rehearsal: lastReport,
      })
      telemetry.emit('gambit-rejected', { heroId, directive: cleanDirective, problems: repaired.problems, ms })
      return {
        ok: false,
        heroId,
        revision: rej,
        diff: rej.diff,
        rehearsal: lastReport,
        problems: repaired.problems,
        latencyMs: ms,
      }
    }

    const rev = store.commit(repaired.value.code, {
      author: tier.model || 'tinker-architect',
      note: repaired.value.summary || cleanDirective,
      rehearsal: lastReport,
    })
    telemetry.emit('gambit-forged', {
      heroId,
      version: rev.version,
      summary: repaired.value.summary,
      voiceLine: repaired.value.voiceLine,
      ms,
      source: tier.model || 'tinker-architect',
    })
    return {
      ok: true,
      heroId,
      revision: rev,
      diff: rev.diff,
      rehearsal: lastReport,
      summary: repaired.value.summary,
      voiceLine: repaired.value.voiceLine,
      problems: [],
      latencyMs: ms,
    }
  }

  async function evolveDungeonMaster({ nextFloor, nextFloorName, nextEnemies, dungeonState, harness, isPhase2 = false }) {
    const store = harness.dmStore
    const prevCode = store.code()
    const snapTelemetry = buildTelemetry(dungeonState)
    if (isPhase2) snapTelemetry.bossPhase2 = true
    const t0 = Date.now()

    if (isModelDisabled()) {
      const code = offlineDmCounterCode(nextFloor, snapTelemetry, isPhase2)
      const report = await verifyDmDoctrine(code, { before: prevCode, requireChange: false })
      const ms = Date.now() - t0
      const label = isPhase2 ? 'Chrono-Shift Phase-2 Gambit' : `Floor ${nextFloor} Counter-Doctrine`
      const rev = store.commit(code, { author: 'offline-dm', note: label, rehearsal: report })
      const adaptation = isPhase2
        ? {
            floor: nextFloor,
            diagnosis: 'Chronomancer dropped below 50% HP — fracturing time lanes with Time Rifts.',
            doctrineTitle: 'Phase II: Chrono-Shift Unbound',
            taunt: 'Time bends to my will! Watch my rewritten Phase-2 Gambit erase your fragile synergy!',
          }
        : {
            floor: nextFloor,
            diagnosis: `Party relied on ${snapTelemetry.hazardKnockbacks} hazard pushes and ${snapTelemetry.shatterCombos + snapTelemetry.corrosiveCombos + (snapTelemetry.chainElectroshocks || 0) + (snapTelemetry.ragingInfernos || 0)} elemental combos.`,
            doctrineTitle: `Floor ${nextFloor}: Counter-Focus Protocol`,
            taunt: `You survived ${dungeonState.floorName}, mortals — now face ${nextFloorName} rewritten to break your rhythm!`,
          }
      telemetry.emit('dm-adapted', { ...adaptation, version: rev.version, ms, source: 'offline', isPhase2 })
      return { ok: true, ...adaptation, revision: rev, diff: rev.diff, rehearsal: report, latencyMs: ms }
    }

    const tier = await getArchTier()
    if (!tier) throw Error('Tinker Architect tier is unavailable.')

    let lastReport = null
    let firstDraft = null
    const draft = async (codeSoFar, problems) => {
      const res = await mindFns.dm_adapt(
        nextFloor,
        nextFloorName,
        nextEnemies,
        GAMBIT_CONTRACT,
        codeSoFar,
        snapTelemetry,
        problems,
      )
      return {
        diagnosis: String(res?.diagnosis || 'Observed party focus fire and combo setups.').trim().slice(0, 160),
        doctrineTitle: String(res?.doctrineTitle || `Floor ${nextFloor} Counter-Doctrine`).trim().slice(0, 120),
        taunt: String(res?.taunt || `Enter ${nextFloorName} and watch my rewritten guardians dismantle you!`).trim().slice(0, 200),
        code: cleanGambitCode(res?.code ?? codeSoFar),
      }
    }

    const repaired = await tier.runtime.run(async () => {
      firstDraft = await draft(prevCode, [])
      return semanticRepair(firstDraft, {
        attempts: 2,
        identity: (v) => cleanGambitCode(v?.code),
        check: async (v) => {
          const report = await verifyDmDoctrine(v?.code ?? '', { before: prevCode, requireChange: true })
          lastReport = report
          return report.problems
        },
        fix: (v, problems) => draft(v?.code ?? prevCode, problems),
      })
    })

    const ms = Date.now() - t0
    if (!repaired.ok) {
      const rej = store.reject(repaired.value?.code ?? '', repaired.problems ?? ['DM verification failed'], {
        author: tier.model || 'tinker-architect',
        note: `Floor ${nextFloor} rejected adaptation`,
        rehearsal: lastReport,
      })
      telemetry.emit('dm-rejected', { floor: nextFloor, problems: repaired.problems, ms })
      return {
        ok: false,
        floor: nextFloor,
        diagnosis: firstDraft?.diagnosis || 'Studying party tactics.',
        doctrineTitle: 'Holding Previous Doctrine',
        taunt: firstDraft?.taunt || `Enter ${nextFloorName} at your peril!`,
        revision: rej,
        rehearsal: lastReport,
        problems: repaired.problems,
        latencyMs: ms,
      }
    }

    const rev = store.commit(repaired.value.code, {
      author: tier.model || 'tinker-architect',
      note: repaired.value.doctrineTitle,
      rehearsal: lastReport,
    })
    telemetry.emit('dm-adapted', {
      floor: nextFloor,
      version: rev.version,
      doctrineTitle: repaired.value.doctrineTitle,
      diagnosis: repaired.value.diagnosis,
      ms,
      source: tier.model || 'tinker-architect',
    })
    return {
      ok: true,
      floor: nextFloor,
      diagnosis: repaired.value.diagnosis,
      doctrineTitle: repaired.value.doctrineTitle,
      taunt: repaired.value.taunt,
      revision: rev,
      diff: rev.diff,
      rehearsal: lastReport,
      latencyMs: ms,
    }
  }

  async function evolveBossPhase2({ dungeonState, harness }) {
    const activeKinds = [...new Set(dungeonState.enemies.filter((e) => e.alive).map((e) => e.kind))]
    return evolveDungeonMaster({
      nextFloor: dungeonState.floor,
      nextFloorName: `${dungeonState.floorName} — CHRONO-SHIFT PHASE II`,
      nextEnemies: activeKinds.length ? activeKinds : ['chronomancer'],
      dungeonState,
      harness,
      isPhase2: true,
    })
  }

  async function forgeEncounter({ nextFloor, nextFloorName, dungeonState, harness }) {
    const targetFloor = Math.max(1, Math.min(FLOORS.length, Number(nextFloor) || Math.min(FLOORS.length, dungeonState.floor + 1)))
    const floorName = nextFloorName || FLOORS[targetFloor - 1]?.name || `Floor ${targetFloor}`
    const partyGambits = harness.getPartyGambitSummaries()
    const snapTelemetry = buildTelemetry(dungeonState)
    const existingRelics = [
      ...RELICS.map((r) => r.id),
      ...(dungeonState.forgedRelics || []).map((r) => r.id),
    ]
    const t0 = Date.now()

    if (isModelDisabled()) {
      const forged = offlineEncounterForge(targetFloor, floorName, partyGambits, snapTelemetry, existingRelics)
      const ms = Date.now() - t0
      telemetry.emit('encounter-forged', {
        floor: targetFloor,
        relic: forged.relic.name,
        trait: forged.minibossTrait.name,
        ms,
        source: 'offline',
      })
      return { ok: true, ...forged, source: 'offline', latencyMs: ms }
    }

    const tier = await getArchTier()
    if (!tier) {
      const forged = offlineEncounterForge(targetFloor, floorName, partyGambits, snapTelemetry, existingRelics)
      return { ok: true, ...forged, source: 'fallback', latencyMs: Date.now() - t0 }
    }

    try {
      const raw = await tier.runtime.run(() =>
        mindFns.encounter_forge(targetFloor, floorName, partyGambits, snapTelemetry, existingRelics),
      )
      const forged = sanitizeForgedEncounter(raw, targetFloor, existingRelics)
      const ms = Date.now() - t0
      telemetry.emit('encounter-forged', {
        floor: targetFloor,
        relic: forged.relic.name,
        trait: forged.minibossTrait.name,
        ms,
        source: tier.model || 'tinker-architect',
      })
      return { ok: true, ...forged, source: tier.model || 'tinker-architect', latencyMs: ms }
    } catch (err) {
      const forged = offlineEncounterForge(targetFloor, floorName, partyGambits, snapTelemetry, existingRelics)
      const ms = Date.now() - t0
      telemetry.emit('encounter-forge-fallback', { error: err?.message || String(err), ms })
      return { ok: true, ...forged, source: 'fallback', warning: err?.message || String(err), latencyMs: ms }
    }
  }

  async function generateBanter({ heroId, eventSummary, floorName }) {
    if (isModelDisabled()) {
      const name = HERO_TEMPLATES[heroId]?.name || heroId
      return {
        heroId,
        line: `${name}: "${eventSummary}"`,
        mood: 'banter',
      }
    }
    try {
      const res = await scheduler.run('banter', { heroId, eventSummary, floorName }, { tier: 'fast', priority: STORY })
      if (res && typeof res.line === 'string') {
        return {
          heroId: HERO_IDS.includes(res.heroId) ? res.heroId : heroId,
          line: res.line.trim().slice(0, 140),
          mood: ['triumph', 'warning', 'banter', 'combo'].includes(res.mood) ? res.mood : 'banter',
        }
      }
    } catch {
      // Banter is decorative; fall back gracefully
    }
    return null
  }

  async function health() {
    if (isModelDisabled()) {
      return {
        ok: true,
        mode: 'offline',
        tinker: { ok: false, mode: 'disabled' },
        fast: null,
        architect: null,
      }
    }
    const tinker = await probeTinkerHealth()
    return {
      ok: true,
      mode: tinker.mode,
      tinker,
      fast: fastTierRef?.telemetry?.snapshot() || null,
      architect: archTierRef?.telemetry?.snapshot() || null,
    }
  }

  function telemetrySnapshot() {
    return {
      mode: isModelDisabled() ? 'offline' : 'tinker',
      fast: fastTierRef?.telemetry?.snapshot() || null,
      architect: archTierRef?.telemetry?.snapshot() || null,
      events: telemetry.recent(18),
    }
  }

  async function synthesizeLiveHeroDraft({ heroId, directive, dungeonState, currentCode }) {
    const heroUnit = dungeonState.heroes.find((h) => h.id === heroId)
    const profile = heroProfileFor(heroId, heroUnit?.relics || [], heroUnit)
    const snapTelemetry = buildTelemetry(dungeonState)

    if (isModelDisabled()) {
      return offlineLiveHeroRewrite(heroId, currentCode, directive, heroUnit)
    }

    const tier = await getArchTier()
    if (!tier) return offlineLiveHeroRewrite(heroId, currentCode, directive, heroUnit)

    const draftOnce = async (codeSoFar, problems) => {
      const res = await mindFns.gambit_forge(
        profile,
        GAMBIT_CONTRACT,
        directive,
        codeSoFar,
        snapTelemetry,
        problems,
      )
      return {
        code: cleanGambitCode(res?.code ?? codeSoFar),
        note: String(res?.summary || directive).trim().slice(0, 120),
        voiceLine: String(res?.voiceLine || `${profile.name} sharpens a physics-search gambit.`).trim().slice(0, 140),
        source: tier.model || 'tinker-architect',
      }
    }

    const repaired = await tier.runtime.run(async () => {
      const first = await draftOnce(currentCode, [])
      return semanticRepair(first, {
        attempts: 1,
        identity: (v) => cleanGambitCode(v?.code),
        check: async (v) => {
          const rep = await verifyGambit(heroId, v?.code ?? '', {
            directive,
            before: currentCode,
            requireChange: true,
          })
          return rep.problems
        },
        fix: (v, problems) => draftOnce(v?.code ?? currentCode, problems),
      })
    })
    return repaired.value || { code: currentCode, note: directive, source: tier.model || 'tinker-architect' }
  }

  async function synthesizeLiveDmDraft({ directive, dungeonState, currentCode }) {
    const snapTelemetry = buildTelemetry(dungeonState)
    const enemyKinds = [...new Set(dungeonState.enemies.filter((e) => e.alive).map((e) => e.kind))]

    if (isModelDisabled()) {
      return offlineLiveDmRewrite(dungeonState.floor, directive, snapTelemetry, currentCode)
    }

    const tier = await getArchTier()
    if (!tier) return offlineLiveDmRewrite(dungeonState.floor, directive, snapTelemetry, currentCode)

    const draftOnce = async (codeSoFar, problems) => {
      const res = await mindFns.dm_adapt(
        dungeonState.floor,
        `${dungeonState.floorName} (Live Counter: ${directive})`,
        enemyKinds.length ? enemyKinds : ['crypt_warden'],
        GAMBIT_CONTRACT,
        codeSoFar,
        snapTelemetry,
        problems,
      )
      return {
        code: cleanGambitCode(res?.code ?? codeSoFar),
        note: String(res?.doctrineTitle || directive).trim().slice(0, 120),
        diagnosis: String(res?.diagnosis || directive).trim().slice(0, 160),
        taunt: String(res?.taunt || 'My monsters rewrite their tactics mid-battle!').trim().slice(0, 180),
        source: tier.model || 'tinker-architect',
      }
    }

    const repaired = await tier.runtime.run(async () => {
      const first = await draftOnce(currentCode, [])
      return semanticRepair(first, {
        attempts: 1,
        identity: (v) => cleanGambitCode(v?.code),
        check: async (v) => {
          const rep = await verifyDmDoctrine(v?.code ?? '', { before: currentCode, requireChange: true })
          return rep.problems
        },
        fix: (v, problems) => draftOnce(v?.code ?? currentCode, problems),
      })
    })
    return repaired.value || { code: currentCode, note: directive, source: tier.model || 'tinker-architect' }
  }

  async function close() {
    await scheduler.close()
  }

  return {
    decideTactic,
    forgeHeroGambit,
    evolveDungeonMaster,
    evolveBossPhase2,
    forgeEncounter,
    generateBanter,
    synthesizeLiveHeroDraft,
    synthesizeLiveDmDraft,
    telemetryBus: telemetry,
    health,
    telemetrySnapshot,
    close,
  }
}

function offlineLiveHeroRewrite(heroId, currentCode, directive, heroUnit) {
  const d = String(directive || '').toLowerCase()
  const stamp = `// Live Autonomous Search Rewrite [R${Date.now() % 10000}]: ${String(directive || '').replace(/\s+/g, ' ').slice(0, 96)}\n`
  const unlocked = UNLOCKABLE_SKILL_BY_HERO[heroId]

  // Unlock-aware or cluster-search rewrite that genuinely uses ctx.sim.previewAction & ctx.reactions.clusters & ctx.telegraphs.shiftOpportunities!
  if (/(unlock|library|solar_flare|chain_lightning|frost_arrow|alchemist_fire)/.test(d)) {
    const targetExpr = unlocked === 'solar_flare' || unlocked === 'alchemist_fire' ? 'cl.center' : 'target.id'
    const code =
      stamp +
      `const enemies = ctx.enemies;
if (!enemies.length) {
  const chest = ctx.chests.find((c) => ctx.dist(ctx.self, c) <= 1);
  if (chest) return ctx.openChest();
  return ctx.guard();
}
// Prioritize newly unlocked Arcane Library skill (${unlocked}) on elemental clusters!
const clusters = ctx.reactions.clusters();
if (ctx.canUse('${unlocked}')) {
  for (const cl of clusters) {
    if (!cl.enemiesInside.length) continue;
    const target = cl.enemiesInside[0];
    const act = ctx.skill('${unlocked}', ${targetExpr});
    const p = ctx.sim.previewAction(act);
    if (p.legal && (p.reactionsTriggered.length > 0 || p.totalDamage >= 16)) return act;
  }
}
// Argmax-utility physics search across all legal actions
let best = ctx.guard();
let bestScore = -1e9;
for (const act of ctx.sim.legalActions()) {
  const p = ctx.sim.previewAction(act);
  if (!p.legal) continue;
  const sc = p.totalDamage * 1.4 + p.kills * 50 + p.healingDone * 1.2 + p.reactionsTriggered.length * 36 + p.friendlyFireHits * 45 + p.telegraphsCancelled * 24 - p.selfDangerAfter * 1.4;
  if (sc > bestScore) { bestScore = sc; best = act; }
}
return best;`
    return {
      code,
      note: `Integrated ${unlocked} into physics-search Gambit`,
      voiceLine: `${HERO_TEMPLATES[heroId].name}: "My new Arcane Library spell is wired into my lookahead solver!"`,
      source: 'offline-live',
    }
  }

  if (/(aoe|telegraph|damage|danger|dodge|shift|friendly)/.test(d)) {
    const code =
      stamp +
      `const enemies = ctx.enemies;
if (!enemies.length) {
  const shrine = ctx.shrines.find((s) => ctx.dist(ctx.self, s) <= 1);
  if (shrine && ctx.self.hp < ctx.self.maxHp * 0.85) return ctx.useShrine();
  return ctx.guard();
}
// 1. Check immediate Telegraph-Shift friendly-fire or ally-rescue knockbacks
const shift = ctx.telegraphs.shiftOpportunities().find((o) => o.canExecuteNow && (o.friendlyFireTargets.length > 0 || o.alliesCleared.length > 0));
if (shift) return ctx.skill('shield_bash', shift.enemyId);
// 2. Risk-averse 1-ply simulation search: penalize selfDangerAfter heavily!
let best = ctx.guard();
let bestScore = -1e9;
for (const act of ctx.sim.legalActions()) {
  const p = ctx.sim.previewAction(act);
  if (!p.legal) continue;
  const sc = p.totalDamage * 1.25 + p.kills * 45 + p.healingDone * 1.3 + p.shieldGained * 0.7 + p.telegraphsCancelled * 32 + p.telegraphsShifted * 24 + p.reactionsTriggered.length * 30 - p.selfDangerAfter * 2.4 - p.allyDangerDelta * 1.1;
  if (sc > bestScore) { bestScore = sc; best = act; }
}
return best;`
    return {
      code,
      note: `Hardened AoE telegraph evasion & shift-solver search`,
      voiceLine: `${HERO_TEMPLATES[heroId].name}: "Rewriting my footwork — no more eating telegraphed AoE!"`,
      source: 'offline-live',
    }
  }

  // Elemental combo / Miniboss Counter-Trait argmax-utility search upgrade
  const traitWeight = /(trait|thorns|frost_ward|acid_shield|blink_evade|inferno_aura|vampiric)/.test(d) ? 1.8 : 1.35
  const code =
    stamp +
    `const enemies = ctx.enemies;
if (!enemies.length) {
  const chest = ctx.chests.find((c) => ctx.dist(ctx.self, c) <= 1);
  if (chest) return ctx.openChest();
  return ctx.guard();
}
// Combinatorial Physics-Search over Kegs, Prisms, 2-Ply Party Setups, elemental clusters & telegraph shifts!
const shiftNow = ctx.telegraphs.shiftOpportunities().find((o) => o.canExecuteNow && o.score >= 30);
if (shiftNow) return ctx.skill('shield_bash', shiftNow.enemyId);
const activeClusters = ctx.reactions.clusters().filter((c) => c.enemiesInside.length > 0);
const setups = ctx.party.setups();
let best = ctx.guard();
let bestScore = -1e9;
for (const act of ctx.sim.legalActions()) {
  const p = ctx.sim.previewAction(act);
  if (!p.legal) continue;
  const clusterBonus = activeClusters.length && p.reactionsTriggered.length ? 42 : 0;
  const setupBonus = setups.length && p.coordinatedFinishers > 0 ? 45 : 0;
  const sc = p.totalDamage * ${traitWeight} + p.kills * 50 + p.healingDone * 1.2 + p.shieldGained * 0.5 + p.kegsDetonated * 36 + p.prismDeflections * 28 + setupBonus + p.reactionsTriggered.length * 38 + clusterBonus + p.friendlyFireHits * 45 + p.hazardsHit.length * 22 + p.telegraphsCancelled * 24 - p.selfDangerAfter * 1.4;
  if (sc > bestScore) { bestScore = sc; best = act; }
}
return best;`
  return {
    code,
    note: String(directive || 'Upgraded physics-search Gambit').slice(0, 100),
    voiceLine: `${HERO_TEMPLATES[heroId].name}: "Recalculated elemental cluster lines via deterministic lookahead!"`,
    source: 'offline-live',
  }
}

function offlineLiveDmRewrite(floor, directive, telemetry, currentCode) {
  const stamp = `// Live Autonomous DM Counter-Search [Floor ${floor} · T${Date.now() % 10000}]: ${String(directive || '').slice(0, 80)}\n`
  const focusRole =
    (telemetry.chainElectroshocks || 0) >= 1 || (telemetry.shatterCombos || 0) >= 1
      ? 'arcanist'
      : (telemetry.hazardKnockbacks || 0) >= 2
        ? 'paladin'
        : (telemetry.corrosiveCombos || 0) >= 1
          ? 'ranger'
          : 'alchemist'
  const code =
    stamp +
    `const heroes = ctx.heroes;
if (!heroes.length) return ctx.guard();
const paladin = ctx.heroByRole('paladin');
let target = ctx.heroByRole('${focusRole}') || ctx.lowestHero() || ctx.nearestHero();
if (ctx.self.statuses.taunt && paladin && ctx.dist(ctx.self, paladin) <= ctx.self.attackRange + 2) target = paladin;
if (!target) return ctx.guard();
const skill = ctx.self.boss || ctx.self.attackRange >= 4
  ? (ctx.self.kind === 'bone_archer' || ctx.self.kind === 'mirror_mage' ? 'line_lance' : 'aoe_blast')
  : 'strike';
// Evaluate move + telegraph + counter-trap + grav-push candidates using ctx.sim.previewAction
const dangerElements = new Set(['water', 'oil', 'ice', 'lava', 'acid']);
const stepA = ctx.stepToward(target.x, target.y, true);
const stepB = ctx.stepAwayFrom(target.x, target.y);
const pushCand = ctx.pushHero(target.id);
const pushPrev = ctx.sim.previewAction(pushCand);
if (pushPrev.legal && (pushPrev.pushHazardHit === 'lava' || pushPrev.pushHazardHit === 'acid' || pushPrev.pushHazardHit === 'keg' || pushPrev.pushHazardHit === 'temporal_snare')) {
  return pushCand;
}
if (stepA && ctx.turn % 2 === 1) {
  const trapCand = ctx.placeTrap(stepA.x, stepA.y);
  const trapPrev = ctx.sim.previewAction(trapCand);
  if (trapPrev.legal && trapPrev.trapBlocksHero) return trapCand;
}
const moves = [null, stepA, stepB].filter((m, idx) => idx === 0 || Boolean(m));
let best = ctx.guard();
let bestScore = -1e9;
for (const mv of moves) {
  const act = ctx.telegraph(skill, target.id, mv);
  const p = ctx.sim.previewAction(act);
  if (!p.legal) continue;
  const sc = p.heroesThreatened * 30 + p.totalThreatDamage - p.alliesInFriendlyFire * 35 - (p.endsOnHazard ? 60 : 0) - (dangerElements.has(p.endsOnElement) ? 24 : 0) - (p.exposedToKnockback ? 28 : 0);
  if (sc > bestScore) { bestScore = sc; best = act; }
}
if (bestScore > 0) return best;
return stepA ? ctx.move(stepA.x, stepA.y) : ctx.guard();`
  return {
    code,
    note: `Live DM Cluster-Avoidance Counter (Focus: ${focusRole})`,
    diagnosis: `Mid-floor counter against ${directive}`,
    taunt: `My guardians now simulate your traps — stay out of the ${focusRole}'s sightlines!`,
    source: 'offline-live',
  }
}

/**
 * Continuous Autonomous Gambit Code-Writing Manager.
 * Wires `createLiveCodingLoop` for all 4 heroes AND the Dungeon Master so they continuously
 * inspect live turn telemetry and hot-swap Training-Arena-verified physics-search Gambits.
 */
export function createLiveCodingManager({ mind, getState, getHarness, cooldownMs = 4500 } = {}) {
  let enabled = true
  let streamSeq = 0
  const stream = []
  const MAX_STREAM = 60
  const seenTriggers = new Set()
  const inflight = new Set()
  const streamListeners = new Set()
  const knowledgeLedger = createKnowledgeLedger({ maxEntries: 32 })
  let loops = {}

  const agentDisplayName = (agentId) => (agentId === 'dm' ? 'Dungeon Master' : HERO_TEMPLATES[agentId]?.name || agentId)

  function notifyStreamListeners(eventType, detail = {}) {
    if (!streamListeners.size) return
    const payload = { eventType, detail, ...getStream({ limit: 24 }) }
    for (const listener of [...streamListeners]) {
      try {
        listener(payload)
      } catch {
        // ignore broken subscriber
      }
    }
  }

  function pushStream(entry) {
    const state = getState()
    const item = {
      id: ++streamSeq,
      at: Date.now(),
      floor: state?.floor ?? 1,
      turn: state?.turn ?? 1,
      agentName: agentDisplayName(entry.agentId),
      ...entry,
    }
    stream.unshift(item)
    if (stream.length > MAX_STREAM) stream.length = MAX_STREAM
    notifyStreamListeners(entry.stage || 'update', item)
    return item
  }

  function buildLoops() {
    const harness = getHarness()
    const nextLoops = {}

    for (const heroId of HERO_IDS) {
      nextLoops[heroId] = createLiveCodingLoop({
        agentId: heroId,
        store: harness.heroStores[heroId],
        cooldownMs,
        telemetryBus: mind.telemetryBus,
        knowledgeLedger,
        contract: GAMBIT_CONTRACT,
        async synthesize({ reason, currentCode, context }) {
          pushStream({
            agentId: heroId,
            stage: 'coding',
            triggerKind: context.triggerKind || 'telemetry',
            reason,
            source: isModelDisabled() ? 'offline-live' : 'tinker-live',
          })
          return mind.synthesizeLiveHeroDraft({
            heroId,
            directive: reason,
            dungeonState: getState(),
            currentCode,
          })
        },
        async verify(code, { reason, before }) {
          return verifyGambit(heroId, code, { directive: reason, before, requireChange: true })
        },
        onSwap(rev, draft) {
          const state = getState()
          const diffAdded = (rev.diff || []).filter((d) => d.kind === 'add').length
          const diffRemoved = (rev.diff || []).filter((d) => d.kind === 'del').length
          const diffPreview = (rev.diff || []).filter((d) => d.kind !== 'same').slice(0, 6)
          const results = Array.isArray(rev.rehearsal) ? rev.rehearsal : rev.rehearsal?.results || []
          const passed = results.filter((r) => r.ok).length
          pushStream({
            agentId: heroId,
            stage: 'swapped',
            triggerKind: draft?.triggerKind || 'autonomous',
            reason: rev.note || 'Autonomous Gambit upgrade',
            version: rev.version,
            diffAdded,
            diffRemoved,
            diffPreview,
            rehearsalPassed: passed,
            rehearsalTotal: results.length || 5,
            source: draft?.source || 'tinker-live',
          })
          if (state) {
            logEvent(
              state,
              `⚡ [Live Code] ${HERO_TEMPLATES[heroId].name} auto-rewrote Gambit to v${rev.version} (+${diffAdded}/-${diffRemoved}): ${rev.note}`,
              'forge',
              heroId,
            )
            emitFx(state, { kind: 'forge', heroId, text: `⚡ ${HERO_TEMPLATES[heroId].name} v${rev.version} Live-Swapped!` })
            if (draft?.voiceLine) {
              state.banter.unshift({
                id: Date.now() + Math.random(),
                turn: state.turn,
                floor: state.floor,
                heroId,
                line: draft.voiceLine,
                mood: 'triumph',
              })
              if (state.banter.length > 18) state.banter.length = 18
            }
          }
        },
        onReject(rev, problems) {
          pushStream({
            agentId: heroId,
            stage: 'rejected',
            reason: rev.note || 'Draft rejected by Training Arena',
            version: rev.version,
            problems: (problems || []).slice(0, 3),
          })
        },
      })
    }

    nextLoops.dm = createLiveCodingLoop({
      agentId: 'dm',
      store: harness.dmStore,
      cooldownMs,
      telemetryBus: mind.telemetryBus,
      knowledgeLedger,
      contract: GAMBIT_CONTRACT,
      async synthesize({ reason, currentCode, context }) {
        pushStream({
          agentId: 'dm',
          stage: 'coding',
          triggerKind: context.triggerKind || 'dm_counter',
          reason,
          source: isModelDisabled() ? 'offline-live' : 'tinker-live',
        })
        return mind.synthesizeLiveDmDraft({
          directive: reason,
          dungeonState: getState(),
          currentCode,
        })
      },
      async verify(code, { before }) {
        return verifyDmDoctrine(code, { before, requireChange: true })
      },
      onSwap(rev, draft) {
        const state = getState()
        const diffAdded = (rev.diff || []).filter((d) => d.kind === 'add').length
        const diffRemoved = (rev.diff || []).filter((d) => d.kind === 'del').length
        const diffPreview = (rev.diff || []).filter((d) => d.kind !== 'same').slice(0, 6)
        const results = Array.isArray(rev.rehearsal) ? rev.rehearsal : rev.rehearsal?.results || []
        const passed = results.filter((r) => r.ok).length
        pushStream({
          agentId: 'dm',
          stage: 'swapped',
          triggerKind: 'dm_counter',
          reason: rev.note || 'Live DM Counter-Doctrine',
          version: rev.version,
          diffAdded,
          diffRemoved,
          diffPreview,
          rehearsalPassed: passed,
          rehearsalTotal: results.length || 4,
          source: draft?.source || 'tinker-live',
        })
        if (state) {
          state.dmAdaptation = {
            floor: state.floor,
            doctrineTitle: draft?.note || rev.note || `Floor ${state.floor} Live Counter`,
            diagnosis: draft?.diagnosis || 'Mid-encounter reactive telemetry adaptation.',
            taunt: draft?.taunt || state.dmAdaptation?.taunt || 'My monsters adapt in real time!',
          }
          logEvent(
            state,
            `👁 [Live Code] Dungeon Master hot-swapped Monster AI to v${rev.version} (+${diffAdded}/-${diffRemoved}): ${rev.note}`,
            'boss',
          )
          knowledgeLedger.record({
            key: `dm:counter:f${state.floor}:v${rev.version}`,
            category: 'dm_counter',
            rule: draft?.diagnosis || rev.note || 'DM adapted monster tactics against party combos',
            evidence: `Floor ${state.floor} · DM v${rev.version}`,
            scoreDelta: 3,
            author: 'dm',
            outcome: 'verified',
            tags: ['dm', `floor-${state.floor}`],
          })
          notifyStreamListeners('knowledge', { agentId: 'dm', floor: state.floor })
        }
      },
      onReject(rev, problems) {
        pushStream({
          agentId: 'dm',
          stage: 'rejected',
          reason: rev.note || 'DM live draft rejected',
          version: rev.version,
          problems: (problems || []).slice(0, 3),
        })
      },
    })

    loops = nextLoops
  }

  buildLoops()

  function triggerAgent(agentId, reason, { triggerKind = 'manual', force = false, extra = {} } = {}) {
    const loop = loops[agentId]
    if (!loop) return Promise.resolve({ skipped: true, reason: 'unknown_agent' })
    if (!enabled && !force) return Promise.resolve({ skipped: true, reason: 'disabled' })
    const p = loop.trigger(reason, { triggerKind, ...extra }, { force })
    inflight.add(p)
    p.finally(() => inflight.delete(p))
    return p
  }

  /** Inspect live combat / progression telemetry and asynchronously fire targeted autonomous code rewrites. */
  function inspectTurnTelemetry({
    heroId = null,
    preTurnPreview = null,
    actionTaken = null,
    heroDamageDeltas = null,
    unlockedSkill = null,
    newFloor = false,
  } = {}) {
    if (!enabled) return []
    const state = getState()
    if (!state) return []
    const fired = []

    // 1. Arcane Library skill unlock -> immediately rewrite that hero's Gambit to use the new skill!
    if (heroId && unlockedSkill) {
      const key = `unlock:${heroId}:${unlockedSkill}:${state.floor}`
      if (!seenTriggers.has(key)) {
        seenTriggers.add(key)
        const reason = `Arcane Library unlocked ${unlockedSkill}: rewrite ${HERO_TEMPLATES[heroId].name}'s Gambit using ctx.reactions.clusters() and ctx.sim.previewAction() to exploit ${unlockedSkill}.`
        fired.push({ agentId: heroId, triggerKind: 'skill_unlocked', promise: triggerAgent(heroId, reason, { triggerKind: 'skill_unlocked', force: true }) })
      }
    }

    // 2. Encountering a new Miniboss Counter-Trait -> adapt the hero most affected by the trait!
    const traited = (state.enemies || []).find((e) => e.alive && e.trait)
    if (traited) {
      const mech = traited.trait.mechanic
      const affectedHero =
        mech === 'thorns' || mech === 'inferno_aura'
          ? 'seraphina'
          : mech === 'frost_ward'
            ? 'orin'
            : mech === 'acid_shield'
              ? 'bram'
              : 'kira'
      const key = `trait:${affectedHero}:${traited.trait.id}:${state.floor}`
      if (!seenTriggers.has(key)) {
        seenTriggers.add(key)
        const reason = `Encountered Miniboss trait [${traited.trait.name}: ${traited.trait.description}]. Use ctx.sim.previewAction() to adapt ${HERO_TEMPLATES[affectedHero].name}'s damage scoring and positioning.`
        fired.push({ agentId: affectedHero, triggerKind: 'miniboss_trait', promise: triggerAgent(affectedHero, reason, { triggerKind: 'miniboss_trait', force: newFloor }) })
      }
    }

    // 3. Hero took heavy / unexpected AoE telegraph damage -> harden telegraph evasion & shift-solver!
    if (heroDamageDeltas) {
      for (const [hId, dmg] of Object.entries(heroDamageDeltas)) {
        if (dmg < 14) continue
        const key = `aoe:${hId}:${state.floor}`
        if (seenTriggers.has(key)) continue
        seenTriggers.add(key)
        const reason = `${HERO_TEMPLATES[hId].name} took ${dmg} telegraph/AoE damage! Use ctx.sim.previewAction() (selfDangerAfter) and ctx.telegraphs.shiftOpportunities() to evade or redirect lethal AoE.`
        fired.push({ agentId: hId, triggerKind: 'aoe_damage', promise: triggerAgent(hId, reason, { triggerKind: 'aoe_damage' }) })
      }
    }

    // 4. Missed Elemental Combo on hero's turn -> upgrade hero to cluster/lookahead search!
    if (heroId && preTurnPreview?.hasComboOpportunity && actionTaken) {
      const tookBasic = actionTaken.kind === 'guard' || actionTaken.kind === 'move' || actionTaken.kind === 'attack'
      if (tookBasic) {
        const key = `missed_combo:${heroId}:${state.floor}`
        if (!seenTriggers.has(key)) {
          seenTriggers.add(key)
          const bestDesc = preTurnPreview.bestPreview?.reactionsTriggered?.join('/') || preTurnPreview.bestPreview?.hazardsHit?.join('/') || 'elemental combo'
          const reason = `Missed ${bestDesc} opportunity on Floor ${state.floor}! Use ctx.reactions.clusters() and ctx.sim.previewAction() to maximize elemental reactions and knockbacks.`
          fired.push({ agentId: heroId, triggerKind: 'missed_combo', promise: triggerAgent(heroId, reason, { triggerKind: 'missed_combo' }) })
        }
      }
    }

    // 5. Reactive Dungeon Master mid-floor co-evolution when party chains >= 2 reactions or slays >= 2 foes
    const totalReactions =
      (state.floorStats.chainElectroshocks || 0) +
      (state.floorStats.ragingInfernos || 0) +
      (state.floorStats.iceSkids || 0) +
      (state.floorStats.brittleCrystals || 0) +
      (state.floorStats.shatterCombos || 0) +
      (state.floorStats.hazardKnockbacks || 0)
    if (state.status === 'playing' && state.floor >= 2 && (totalReactions >= 2 || (state.floorStats.enemiesDefeated || 0) >= 2)) {
      const dmKey = `dm_mid:${state.floor}`
      if (!seenTriggers.has(dmKey)) {
        seenTriggers.add(dmKey)
        const reason = `Party triggered ${totalReactions} elemental/knockback combos on Floor ${state.floor} — rewrite Monster AI with ctx.sim.previewAction() to stay off water/oil/ice traps and punish the carry.`
        fired.push({ agentId: 'dm', triggerKind: 'dm_counter', promise: triggerAgent('dm', reason, { triggerKind: 'dm_counter' }) })
      }
    }

    // Record floor combo & hazard discoveries into shared Floor Tactics Playbook
    if (heroId && state.floorStats) {
      if ((state.floorStats.kegDetonations || 0) > 0) {
        knowledgeLedger.record({
          key: `party:keg:f${state.floor}`,
          category: 'party_tactic',
          rule: 'Chain Alchemical Keg detonations push clustered enemies into hazards for massive AoE swings.',
          evidence: `Floor ${state.floor} · ${state.floorStats.kegDetonations} keg blast(s)`,
          scoreDelta: 4,
          author: heroId,
          outcome: 'verified',
          tags: ['keg', 'party'],
        })
      }
      if ((state.floorStats.prismDeflections || 0) > 0) {
        knowledgeLedger.record({
          key: `party:prism:f${state.floor}`,
          category: 'party_tactic',
          rule: 'Bank arcane beams off Reflector Prisms to strike enemies hidden behind stone pillars.',
          evidence: `Floor ${state.floor} · ${state.floorStats.prismDeflections} deflection(s)`,
          scoreDelta: 3,
          author: heroId,
          outcome: 'verified',
          tags: ['prism', 'party'],
        })
      }
      if ((state.floorStats.hazardKnockbacks || 0) > 0) {
        knowledgeLedger.record({
          key: `party:knockback:f${state.floor}`,
          category: 'party_tactic',
          rule: 'Shield-bashing enemies into lava, acid, or pillars cancels telegraphs and multiplies damage.',
          evidence: `Floor ${state.floor} · ${state.floorStats.hazardKnockbacks} hazard push(es)`,
          scoreDelta: 3,
          author: heroId,
          outcome: 'verified',
          tags: ['knockback', 'party'],
        })
      }
    }

    return fired
  }

  function recordFloorLesson(entry) {
    const rec = knowledgeLedger.record(entry)
    if (rec) notifyStreamListeners('knowledge', rec)
    return rec
  }

  function statusSnapshot() {
    const agents = {}
    let totalSyntheses = 0
    let totalSwaps = 0
    for (const [id, loop] of Object.entries(loops)) {
      const st = loop.status()
      agents[id] = { ...st, name: agentDisplayName(id) }
      totalSyntheses += st.totalSyntheses
      totalSwaps += st.acceptedSyntheses
    }
    return {
      enabled,
      totalSyntheses,
      totalSwaps,
      agents,
      stream: stream.slice(0, 24),
      knowledge: knowledgeLedger.snapshot(16),
    }
  }

  function getStream({ limit = 30, agent = null } = {}) {
    const filtered = agent ? stream.filter((e) => e.agentId === agent) : stream
    return {
      ok: true,
      ...statusSnapshot(),
      stream: filtered.slice(0, Math.max(1, Math.min(60, Number(limit) || 30))),
    }
  }

  function subscribeStream(listener) {
    streamListeners.add(listener)
    return () => streamListeners.delete(listener)
  }

  return {
    triggerAgent,
    inspectTurnTelemetry,
    recordFloorLesson,
    statusSnapshot,
    getStream,
    subscribeStream,
    knowledgeSnapshot: (limit = 16) => knowledgeLedger.snapshot(limit),
    setEnabled(val) {
      enabled = Boolean(val)
      return enabled
    },
    isEnabled: () => enabled,
    resetForNewRun() {
      seenTriggers.clear()
      stream.length = 0
      buildLoops()
    },
    async waitForIdle() {
      if (inflight.size) await Promise.allSettled([...inflight])
    },
  }
}
