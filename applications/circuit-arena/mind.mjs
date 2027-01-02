// NatLang + Tinker API Mind for Circuit Arena.
// Loads mind/*.nl via loadVirtualNatlang, schedules fast scored tactical decisions (tactic.nl),
// coaching plan translation (coach.nl), verified TypeScript code forging (forge.nl + semanticRepair),
// co-evolutionary Rival Coach counter-rewrites & Captain taunts (rival.nl + semanticRepair),
// generative Custom Arena synthesis (arena_forge.nl + semanticRepair), and live commentary.
import { readFileSync } from 'node:fs'
import { loadVirtualNatlang } from '@natlang/node'
import { semanticRepair } from '@natlang/node/std'
import { createScheduler, URGENT, NEAR, STORY, IDLE } from '../routines/scheduler.mjs'
import { tinkerFastTier, tinkerArchitectTier, decided, probeTinkerHealth } from '../routines/tiers.mjs'
import { createTelemetryBus, createKnowledgeLedger, createLiveCodingLoop } from '../routines/harness.mjs'
import { validateArenaSpec, botProfile } from './engine.mjs'
import { BOT_CONTRACT, verifyBotCode } from './bots.mjs'

export { URGENT, NEAR, STORY, IDLE }

const readLocal = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')
const typesSrc = readLocal('./mind/types.ts')
const loadFn = (name) =>
  loadVirtualNatlang({ 'types.ts': typesSrc, [`${name}.nl`]: readLocal(`./mind/${name}.nl`) }, `${name}.nl`)

export const fns = {
  tactic: loadFn('tactic'),
  coach: loadFn('coach'),
  forge: loadFn('forge'),
  rival: loadFn('rival'),
  commentator: loadFn('commentator'),
  arena_forge: loadFn('arena_forge'),
}

export function isOfflineMode() {
  return process.env.CIRCUIT_MODEL === 'off' || process.env.NATLANG_GAME_MODEL === 'off'
}

/** Normalize model-authored TypeScript body (strip markdown code fences or outer decideAction wrapper if present). */
export function sanitizeBotCode(raw) {
  let code = String(raw || '').trim()
  const fence = code.match(/```(?:ts|typescript|js|javascript)?\s*\n([\s\S]*?)```/i)
  if (fence) code = fence[1].trim()
  const wrapped = code.match(/^(?:export\s+)?(?:async\s+)?function\s+decideAction\s*\([^)]*\)(?:\s*:\s*[^{]+)?\s*\{([\s\S]*)\}\s*$/)
  if (wrapped) code = wrapped[1].trim()
  return code
}

// ---------------------------------------------------------------------------
// Deterministic Offline Fallbacks (for CIRCUIT_MODEL=off / NATLANG_GAME_MODEL=off)
// ---------------------------------------------------------------------------

function moduleSnippet(mod, targetVar = 'enemy') {
  if (mod === 'cloak') {
    return `if (ctx.self.module === 'cloak' && ctx.self.moduleCd === 0 && ctx.self.cloaked === 0 && ${targetVar}.dist < 360) {
  return ctx.cloak('Ambush Phase Cloak');
}`
  }
  if (mod === 'mine') {
    return `if (ctx.self.module === 'mine' && ctx.self.moduleCd === 0 && ${targetVar}.dist < 280) {
  return ctx.dropMine((ctx.self.x + ${targetVar}.x) / 2, (ctx.self.y + ${targetVar}.y) / 2, 'Deploying Plasma Mine');
}`
  }
  if (mod === 'turret') {
    return `if (ctx.self.module === 'turret' && ctx.self.moduleCd === 0 && ${targetVar}.dist < 360) {
  return ctx.deployTurret('Deploying Auto-Turret');
}`
  }
  if (mod === 'reflect') {
    return `const incomingShot = ctx.projectiles.some((p) => p.team !== ctx.self.team && ctx.dist(ctx.self, p) < 140);
if (ctx.self.module === 'reflect' && ctx.self.moduleCd === 0 && (incomingShot || ${targetVar}.dist < 225)) {
  return ctx.reflect('Phase Reflector bounce');
}`
  }
  return ''
}

function offlineForgeCode(bot, directive, _currentCode) {
  const dir = String(directive || '').toLowerCase()
  const comment = `// Offline Evolved (${bot.name}): ${String(directive || 'Tactical optimization').slice(0, 64)}`
  const focusRole = dir.includes('tactician') || dir.includes('healer') || dir.includes('oracle') || dir.includes('cipher')
    ? 'tactician'
    : dir.includes('striker') || dir.includes('viper') || dir.includes('specter')
      ? 'striker'
      : dir.includes('vanguard') || dir.includes('aegis') || dir.includes('bastion')
        ? 'vanguard'
        : null
  const wantsPad = dir.includes('pad') || dir.includes('overcharge')
  const wantsBeacon = dir.includes('beacon') || dir.includes('center') || dir.includes('relay')
  const wantsConduit = dir.includes('conduit') || dir.includes('lightning')
  const wantsPortal = dir.includes('portal') || dir.includes('warp') || dir.includes('ambush')
  const wantsDodge = dir.includes('dodge') || dir.includes('evad') || dir.includes('incoming') || dir.includes('reflect') || dir.includes('damage')
  const wantsLead = dir.includes('lead') || dir.includes('miss') || dir.includes('ballistic') || dir.includes('accuracy') || dir.includes('raycast')
  const wantsBank = dir.includes('bank') || dir.includes('ricochet') || dir.includes('trick') || dir.includes('cover')
  const wantsCrossfire = dir.includes('crossfire') || dir.includes('pinch') || dir.includes('flank') || dir.includes('shield') || dir.includes('focus')
  const wantsWest = dir.includes('west') || dir.includes('left')
  const wantsNorth = dir.includes('north') || dir.includes('top')
  const wantsSouth = dir.includes('south') || dir.includes('bottom')

  const targetExpr = focusRole
    ? `ctx.enemies.find((e) => e.role === '${focusRole}') || ctx.lowestEnemy()`
    : `(ctx.squad.focusTarget() && ctx.enemies.find((e) => e.id === ctx.squad.focusTarget().targetId)) || ctx.lowestEnemy() || ctx.nearestEnemy()`

  const stormGuard = `if (ctx.hazards.stormActive && ctx.dist(ctx.self, ctx.hazards.stormCenter) > ctx.hazards.stormRadius - 35) {
  return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Escaping Overtime Storm');
}`
  const evasionBlock = (targetVar) => `const threats = ctx.geom.incomingThreats();
if (threats.length && threats[0].etaTicks <= ${wantsDodge ? 10 : 8} && threats[0].missDist <= ctx.self.radius + 11) {
  if (ctx.self.module === 'reflect' && ctx.self.moduleCd === 0) {
    return ctx.reflect('Frame-perfect Reflect (ETA ' + threats[0].etaTicks + 't)');
  }
  const dv = threats[0].dodgeVec;
  return ctx.moveTo(ctx.self.x + dv.dx * 85, ctx.self.y + dv.dy * 85, 'Perpendicular dodge vs ' + threats[0].kind);
}`
  const modLine = moduleSnippet(bot.module, bot.role === 'striker' ? 'target' : bot.role === 'tactician' ? 'threat' : 'enemy')

  if (bot.role === 'vanguard') {
    const shieldThresh = dir.includes('60') ? 0.6 : dir.includes('80') ? 0.8 : 0.72
    return `${comment}
${stormGuard}
const enemy = ${targetExpr};
if (!enemy) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Holding center relay');
${evasionBlock('enemy')}
${modLine}
if (ctx.self.abilityCd === 0 && ctx.self.reflecting === 0 && (ctx.self.hpRatio < ${shieldThresh} || enemy.dist < 200)) {
  ctx.ping('shield_up', ctx.self.x, ctx.self.y);
  return ctx.shield('Evolved Shield Wall');
}
if (${wantsBeacon ? 'true' : 'ctx.beacon.owner !== ctx.self.team'} && ctx.dist(ctx.self, ctx.beacon) > 46 && enemy.dist > 150) {
  return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Securing center relay');
}
const lead = ctx.geom.leadPoint(enemy.id, ctx.self.projSpeed);
const xf = ctx.squad.crossfireAngle(enemy.id);
const pat = ctx.intel.enemyPattern(enemy.id);
if (lead && lead.clearShot && lead.dist <= ctx.self.range + 25) {
  return ctx.fireAtPoint(lead.x, lead.y, (xf && xf.active ? 'Crossfire scatter (' + Math.round(xf.angleDeg) + '°)' : '${wantsLead ? 'Ballistic lead scatter' : 'Lead scatter'}') + ' -> ' + enemy.name);
}
if (ctx.self.hpRatio < (pat && pat.aggressiveness > 0.65 ? 0.48 : 0.38)) {
  const spot = ctx.geom.coverSpot(enemy.id);
  return spot ? ctx.moveTo(spot.x, spot.y, 'Shadow cover cycle') : ctx.takeCover(enemy.id, 'Cycling pillar cover');
}
return ctx.moveTo(${wantsCrossfire ? 'xf ? xf.flankPoint.x : enemy.x, xf ? xf.flankPoint.y : enemy.y' : 'enemy.x, enemy.y'}, 'Advancing on ' + enemy.name);`
  }

  if (bot.role === 'striker') {
    const laneY = wantsNorth ? 110 : wantsSouth ? 490 : 140
    const flankX = wantsWest ? 260 : bot.team === 'blue' ? 560 : 400
    return `${comment}
${stormGuard}
const target = ${targetExpr};
if (!target) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Claiming beacon');
const pat = ctx.intel.enemyPattern(target.id);
const xf = ctx.squad.crossfireAngle(target.id);
${evasionBlock('target')}
if (ctx.self.hpRatio < 0.34) {
  const spot = ctx.geom.coverSpot(target.id);
  if (ctx.self.abilityCd === 0 && spot) return ctx.dashTo(spot.x, spot.y, 'Blink to shadow cover');
  if (ctx.self.abilityCd === 0) return ctx.dashTo(${bot.team === 'blue' ? 140 : 820}, ${laneY}, 'Emergency blink out');
  return ctx.takeCover(target.id, 'Breaking line of sight');
}
${modLine}
${wantsPortal ? `const portal = ctx.nearestPortal();
if (portal && ctx.self.portalCd === 0 && ctx.dist(ctx.self, portal) < 220 && target.dist > 240) {
  return ctx.moveTo(portal.x, portal.y, 'Taking warp portal flank');
}` : ''}
${wantsPad ? `const pad = ctx.nearestPad();
if (ctx.self.overcharged === 0 && ctx.self.cloaked === 0 && pad) {
  if (ctx.self.abilityCd === 0 && ctx.dist(ctx.self, pad) > 125) return ctx.dashTo(pad.x, pad.y, 'Blinking to Overcharge');
  return ctx.moveTo(pad.x, pad.y, 'Capturing Overcharge');
}` : ''}
if (xf && !xf.active && (target.shielded > 0 || ${wantsCrossfire ? 'true' : 'pat && pat.archetype === "anchor"'}) && ctx.self.abilityCd === 0) {
  ctx.ping('flank', xf.flankPoint.x, xf.flankPoint.y);
  return ctx.dashTo(xf.flankPoint.x, xf.flankPoint.y, 'Crossfire pinch blink (>75°)');
}
const lead = ctx.geom.leadPoint(target.id, ctx.self.projSpeed);
if (lead && lead.clearShot && lead.dist <= ctx.self.range + 25) {
  return ctx.fireAtPoint(lead.x, lead.y, (xf && xf.active ? 'Crossfire plasma (' + Math.round(xf.angleDeg) + '°) -> ' : '${wantsLead ? 'Predictive plasma lead' : 'Precision lead'} -> ') + target.name);
}
const bank = ctx.geom.bankShot(target.id);
if (bank && bank.supported && (bank.directBlocked || ${wantsBank ? 'true' : 'false'})) {
  return ctx.fireAtPoint(bank.aimX, bank.aimY, 'Plasma Bank-Shot +25% (' + bank.surfaceId + ')');
}
if (ctx.self.abilityCd === 0 && target.dist > 225) {
  ctx.ping('flank_lock', target.x, target.y);
  return ctx.dashTo(xf ? xf.flankPoint.x : ${flankX}, xf ? xf.flankPoint.y : ${laneY}, 'Flank dash -> ' + target.name);
}
return ctx.moveTo(xf ? xf.flankPoint.x : target.x + (${bot.team === 'blue' ? -75 : 75}), xf ? xf.flankPoint.y : target.y, 'Pinching ' + target.name);`
  }

  // Tactician
  return `${comment}
${stormGuard}
const hurt = ctx.lowestAlly(true);
if (hurt && hurt.hpRatio < 0.78 && ctx.self.abilityCd === 0) {
  if (ctx.dist(ctx.self, hurt) <= 265) return ctx.heal(hurt.id, 'Priority repair -> ' + hurt.name);
  return ctx.moveTo(hurt.x, hurt.y, 'Closing to heal ' + hurt.name);
}
const threat = ${targetExpr};
if (!threat) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Holding relay');
const pat = ctx.intel.enemyPattern(threat.id);
const xf = ctx.squad.crossfireAngle(threat.id);
${evasionBlock('threat')}
${modLine}
if (ctx.self.secondaryCd === 0 && threat.dist <= 315) {
  ctx.ping('emp_snare', threat.x, threat.y);
  return ctx.emp(threat.id, 'EMP lockdown -> ' + threat.name);
}
${wantsConduit ? `const conduit = ctx.conduits.find((c) => c.ready && c.dist <= ctx.self.range && ctx.geom.raycast(ctx.self.x, ctx.self.y, c.x, c.y).clear && ctx.enemies.some((e) => ctx.dist(c, e) <= 155));
if (conduit) return ctx.fireAt(conduit.id, 'Overloading Energy Conduit!');` : ''}
if (threat.dist < (pat && pat.aggressiveness > 0.62 ? 210 : 170) && ctx.self.hpRatio < 0.72) {
  const spot = ctx.geom.coverSpot(threat.id);
  return spot ? ctx.moveTo(spot.x, spot.y, 'Shadow cover kite') : ctx.takeCover(threat.id, 'Kiting behind cover');
}
const lead = ctx.geom.leadPoint(threat.id, ctx.self.projSpeed);
if (lead && lead.clearShot && lead.dist <= ctx.self.range + 25) {
  return ctx.fireAtPoint(lead.x, lead.y, (xf && xf.active ? 'Crossfire rail (' + Math.round(xf.angleDeg) + '°) -> ' : 'Ballistic rail intercept -> ') + threat.name);
}
const bank = ctx.geom.bankShot(threat.id);
if (bank && bank.supported) {
  return ctx.fireAtPoint(bank.aimX, bank.aimY, 'Rail Bank-Shot +25% (' + bank.surfaceId + ') -> ' + threat.name);
}
const fallback = ctx.enemies.find((e) => ctx.geom.raycast(ctx.self.x, ctx.self.y, e.x, e.y).clear && e.dist <= ctx.self.range);
if (fallback) return ctx.fireAt(fallback.id, 'Rail lock -> ' + fallback.name);
return ctx.moveTo(${bot.team === 'blue' ? 270 : 690}, ${wantsNorth ? 175 : wantsSouth ? 425 : 300}, 'Holding rail lane');`
}

function offlineArenaForge(concept) {
  const lower = String(concept || '').toLowerCase()
  const wantsPortals = lower.includes('portal') || lower.includes('warp') || lower.includes('flank') || lower.includes('twin')
  const wantsLasers = lower.includes('laser') || lower.includes('beam') || lower.includes('sweep') || lower.includes('crucible')
  const wantsConduits = lower.includes('conduit') || lower.includes('lightning') || lower.includes('volt') || lower.includes('shock')
  const wantsIsland = lower.includes('island') || lower.includes('sniper') || lower.includes('fortress') || lower.includes('citadel')
  const wantsStorm = lower.includes('storm') || lower.includes('fast') || lower.includes('sudden')

  const theme = wantsLasers ? 'crimson' : wantsConduits ? 'volt' : wantsPortals ? 'void' : wantsIsland ? 'solar' : 'cyber'
  const words = String(concept || 'Forged Sector')
    .replace(/[^a-zA-Z0-9 ]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 3)
  const name = (words.length ? words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ') : 'Forged Arena').slice(0, 32)

  const pillars = wantsIsland
    ? [
        { x: 385, y: 215, radius: 25, hp: 170 },
        { x: 385, y: 385, radius: 25, hp: 170 },
        { x: 575, y: 215, radius: 25, hp: 170 },
        { x: 575, y: 385, radius: 25, hp: 170 },
        { x: 240, y: 300, radius: 26, hp: 165 },
        { x: 720, y: 300, radius: 26, hp: 165 },
      ]
    : [
        { x: 265, y: 165, radius: 26, hp: 160 },
        { x: 265, y: 435, radius: 26, hp: 160 },
        { x: 695, y: 165, radius: 26, hp: 160 },
        { x: 695, y: 435, radius: 26, hp: 160 },
      ]

  const portalPairs = wantsPortals
    ? [
        { label: 'North Flank Warp', ax: 225, ay: 95, bx: 735, by: 95 },
        { label: 'South Flank Warp', ax: 225, ay: 505, bx: 735, by: 505 },
      ]
    : [{ label: 'Cross Warp', ax: 240, ay: 110, bx: 720, by: 490 }]

  const conduits = wantsConduits
    ? [
        { x: 375, y: 205 },
        { x: 375, y: 395 },
        { x: 585, y: 205 },
        { x: 585, y: 395 },
      ]
    : [
        { x: 480, y: 185 },
        { x: 480, y: 415 },
      ]

  const beams = wantsLasers
    ? [
        { pivotX: 480, pivotY: 22, length: 556, startAngle: Math.PI / 2 - 0.65, angularSpeed: 0.48, cycleTicks: 200, activeTicks: 88 },
        { pivotX: 480, pivotY: 578, length: 556, startAngle: -Math.PI / 2 + 0.65, angularSpeed: -0.48, cycleTicks: 200, activeTicks: 88 },
      ]
    : [
        { pivotX: 480, pivotY: 22, length: 540, startAngle: Math.PI / 2 - 0.5, angularSpeed: 0.38, cycleTicks: 240, activeTicks: 80 },
      ]

  return {
    name,
    theme,
    description: `Custom forged arena: ${String(concept || 'balanced tactical layout').slice(0, 96)}`,
    beacon: { x: 480, y: 300, radius: 58 },
    pillars,
    pads: [
      { label: 'North Overcharge', x: 480, y: 92, radius: 44 },
      { label: 'South Overcharge', x: 480, y: 508, radius: 44 },
    ],
    portalPairs,
    conduits,
    beams,
    stormStartTick: wantsStorm || wantsIsland ? 480 : 620,
  }
}

function offlineCoachPlan(order, squad) {
  const lower = String(order || '').toLowerCase()
  const targets = []
  for (const b of squad) {
    if (lower.includes(b.role) || lower.includes(b.name.toLowerCase()) || lower.includes(b.id.toLowerCase())) {
      targets.push(b)
    }
  }
  const chosen = targets.length ? targets : squad
  return {
    tasks: chosen.map((b) => ({
      botId: b.id,
      directive: `${order} (tailored for ${b.name} ${b.role}, module: ${b.module || 'none'})`,
    })),
    callout: `Copy that Coach — updating ${chosen.map((b) => b.name).join(', ')}!`,
  }
}

function offlineCommentator({ eventKind, detail }) {
  const map = {
    kill: { line: `${detail} — sparks fly across the Colosseum!`, tone: 'hype' },
    beacon_flip: { line: `${detail} Momentum shifts hard in the center ring!`, tone: 'tactical' },
    pillar_shatter: { line: `${detail} Nowhere left to hide!`, tone: 'dramatic' },
    conduit_burst: { line: `${detail} High-voltage tactical brilliance!`, tone: 'hype' },
    storm_start: { line: `${detail} Nowhere to run—center brawl incoming!`, tone: 'dramatic' },
    hotswap: { line: `Live Code Forge hot-swap deployed: ${detail}`, tone: 'hype' },
    rival_evolve: { line: `Crimson Rival AI counter-evolved: ${detail}`, tone: 'tactical' },
    arena_forge: { line: `New Generative Colosseum online: ${detail}`, tone: 'tactical' },
    round_end: { line: `${detail} Time for the Code Forge & Loadout Bay!`, tone: 'dramatic' },
  }
  return map[eventKind] || { line: detail || 'High-voltage exchange in Circuit Arena!', tone: 'tactical' }
}

// ---------------------------------------------------------------------------
// Live Tinker Mind + Scheduler
// ---------------------------------------------------------------------------

export function createArenaMind({ log = console.error, offline = isOfflineMode() } = {}) {
  const bus = createTelemetryBus(80)
  const tierRefs = { fast: null, architect: null }

  const makeFast = async () => {
    if (!tierRefs.fast) {
      tierRefs.fast = await tinkerFastTier({ concurrency: 6 })
    }
    return tierRefs.fast
  }
  const makeArchitect = async () => {
    if (!tierRefs.architect) {
      tierRefs.architect = await tinkerArchitectTier({ concurrency: 3 })
    }
    return tierRefs.architect
  }

  const liveKinds = {
    tactic: async (tier, { bot, question, options, situation, evidence }) => {
      const t0 = Date.now()
      const answer = await decided(tier, fns.tactic.among(options), [bot, question, situation, evidence])
      const ms = Date.now() - t0
      if (!options.includes(answer.value)) {
        answer.value = options[0]
      }
      bus.emit('tactic', {
        botId: bot.id,
        botName: bot.name,
        team: bot.team,
        question,
        choice: answer.value,
        probabilities: answer.probabilities,
        ms,
      })
      return { ...answer, ms }
    },

    coach: async (tier, { order, squad, telemetry }) => {
      const t0 = Date.now()
      const plan = await tier.runtime.run(() => fns.coach(order, squad, telemetry))
      const ms = Date.now() - t0
      const validIds = new Set(squad.map((b) => b.id))
      let tasks = Array.isArray(plan?.tasks)
        ? plan.tasks.filter((t) => t && validIds.has(t.botId) && typeof t.directive === 'string' && t.directive.trim())
        : []
      if (!tasks.length) {
        tasks = offlineCoachPlan(order, squad).tasks
      }
      const out = {
        tasks: tasks.slice(0, 3),
        callout: String(plan?.callout || 'Squad orders locked in!').slice(0, 140),
        ms,
      }
      bus.emit('coach', { order, callout: out.callout, bots: out.tasks.map((t) => t.botId), ms })
      return out
    },

    forge: async (tier, { bot, directive, currentCode, telemetry }) => {
      const t0 = Date.now()
      const draft = async (prevCode, problems) => {
        try {
          const res = await fns.forge(bot, BOT_CONTRACT, directive, prevCode, telemetry, problems)
          return {
            code: sanitizeBotCode(res?.code || prevCode),
            summary: String(res?.summary || directive).slice(0, 120),
            voiceLine: String(res?.voiceLine || `${bot.name} upgraded and ready.`).slice(0, 140),
          }
        } catch (err) {
          if (err?.reason === 'budget-exhausted') {
            return { code: prevCode, summary: directive, voiceLine: 'Re-compiling routine...' }
          }
          throw err
        }
      }

      let lastVerification = null
      const repaired = await tier.runtime.run(async () => {
        const first = await draft(currentCode, [])
        return semanticRepair(first, {
          check: async (val) => {
            lastVerification = await verifyBotCode(val?.code || '', {
              role: bot.role,
              team: bot.team,
              module: bot.module,
              before: currentCode,
              requireChange: true,
            })
            return lastVerification.problems
          },
          fix: (val, problems) => draft(val?.code || currentCode, problems),
          attempts: 2,
          identity: (val) => String(val?.code || ''),
        })
      })
      const forged = repaired?.value ?? repaired

      const verification =
        lastVerification ||
        (await verifyBotCode(forged?.code || '', {
          role: bot.role,
          team: bot.team,
          module: bot.module,
          before: currentCode,
          requireChange: true,
        }))

      const ms = Date.now() - t0
      bus.emit('forge', {
        botId: bot.id,
        botName: bot.name,
        team: bot.team,
        ok: verification.ok,
        summary: forged.summary,
        problems: verification.problems,
        ms,
      })
      return { ...forged, verification, ms }
    },

    rival: async (tier, { rivalSquad, currentCodes, telemetry, forcedBotId = '' }) => {
      const t0 = Date.now()
      const validIds = new Set(rivalSquad.map((b) => b.id))
      const pickValidId = (candidate) => {
        if (forcedBotId && validIds.has(forcedBotId)) return forcedBotId
        if (candidate && validIds.has(candidate)) return candidate
        const sorted = [...(telemetry.red || [])].sort((a, b) => a.damageDealt + a.healingDone - (b.damageDealt + b.healingDone))
        return sorted[0]?.id || 'red-striker'
      }

      const draft = async (codesMap, problems, lockedId) => {
        try {
          const res = await fns.rival(rivalSquad, codesMap, BOT_CONTRACT, telemetry, lockedId, problems)
          const botId = pickValidId(res?.botId)
          return {
            botId,
            diagnosis: String(res?.diagnosis || 'Blue pressure detected; adapting counter-doctrine.').slice(0, 160),
            counterSummary: String(res?.counterSummary || 'Counter-evolution deployed').slice(0, 120),
            taunt: String(res?.taunt || 'Your pattern is mapped—Crimson adapts faster than you code!').slice(0, 160),
            code: sanitizeBotCode(res?.code || codesMap[botId] || ''),
          }
        } catch (err) {
          if (err?.reason === 'budget-exhausted') {
            const botId = pickValidId(lockedId)
            return {
              botId,
              diagnosis: 'Recalibrating counter-script.',
              counterSummary: 'Adaptive patch',
              taunt: 'Enjoy that round—our counter-doctrine is compiling.',
              code: codesMap[botId] || '',
            }
          }
          throw err
        }
      }

      let lastVerification = null
      const repaired = await tier.runtime.run(async () => {
        const first = await draft(currentCodes, [], forcedBotId)
        return semanticRepair(first, {
          check: async (val) => {
            const targetBot = rivalSquad.find((b) => b.id === val?.botId) || rivalSquad[0]
            lastVerification = await verifyBotCode(val?.code || '', {
              role: targetBot.role,
              team: 'red',
              module: targetBot.module,
              before: currentCodes[targetBot.id] || '',
              requireChange: true,
            })
            return lastVerification.problems
          },
          fix: (val, problems) =>
            draft({ ...currentCodes, [val.botId]: val.code }, problems, val.botId),
          attempts: 2,
          identity: (val) => `${val?.botId}:${val?.code}`,
        })
      })
      const evolved = repaired?.value ?? repaired

      const targetBot = rivalSquad.find((b) => b.id === evolved?.botId) || rivalSquad[0]
      const verification =
        lastVerification ||
        (await verifyBotCode(evolved?.code || '', {
          role: targetBot.role,
          team: 'red',
          module: targetBot.module,
          before: currentCodes[targetBot.id] || '',
          requireChange: true,
        }))

      const ms = Date.now() - t0
      bus.emit('rival', {
        botId: evolved.botId,
        diagnosis: evolved.diagnosis,
        counterSummary: evolved.counterSummary,
        taunt: evolved.taunt,
        ok: verification.ok,
        problems: verification.problems,
        ms,
      })
      return { ...evolved, verification, ms }
    },

    arena_forge: async (tier, { concept }) => {
      const t0 = Date.now()
      const draft = async (problems) => {
        try {
          return await fns.arena_forge(concept, problems)
        } catch (err) {
          if (err?.reason === 'budget-exhausted') {
            return offlineArenaForge(concept)
          }
          throw err
        }
      }

      let lastCheck = null
      const repaired = await tier.runtime.run(async () => {
        const first = await draft([])
        return semanticRepair(first, {
          check: async (spec) => {
            lastCheck = validateArenaSpec(spec)
            return lastCheck.problems
          },
          fix: (_spec, problems) => draft(problems),
          attempts: 2,
          identity: (spec) => JSON.stringify(spec || {}),
        })
      })
      const spec = repaired?.value ?? repaired
      const check = lastCheck || validateArenaSpec(spec)
      const ms = Date.now() - t0
      bus.emit('arena_forge', {
        concept: String(concept).slice(0, 80),
        ok: check.ok,
        arenaName: check.layout?.name || 'Invalid',
        problems: check.problems,
        ms,
      })
      return { ok: check.ok, layout: check.layout, spec, problems: check.problems, ms }
    },

    commentator: async (tier, { eventKind, detail, score, round }) => {
      const t0 = Date.now()
      try {
        const res = await tier.runtime.run(() => fns.commentator(eventKind, detail, score, round))
        const ms = Date.now() - t0
        const out = {
          line: String(res?.line || detail).slice(0, 160),
          tone: ['hype', 'tactical', 'dramatic'].includes(res?.tone) ? res.tone : 'tactical',
          ms,
        }
        bus.emit('commentator', { eventKind, line: out.line, tone: out.tone, ms })
        return out
      } catch {
        return { ...offlineCommentator({ eventKind, detail }), ms: Date.now() - t0 }
      }
    },
  }

  const offlineKinds = {
    tactic: async (_tier, { bot, options }) => {
      const choice = options[0]
      const probabilities = options.map((opt, idx) => ({
        value: opt,
        probability: idx === 0 ? 0.64 : Number((0.36 / Math.max(1, options.length - 1)).toFixed(3)),
      }))
      bus.emit('tactic', { botId: bot.id, botName: bot.name, team: bot.team, choice, probabilities, ms: 1, offline: true })
      return { value: choice, probabilities, ms: 1 }
    },
    coach: async (_tier, { order, squad }) => {
      const plan = offlineCoachPlan(order, squad)
      bus.emit('coach', { order, callout: plan.callout, bots: plan.tasks.map((t) => t.botId), ms: 1, offline: true })
      return { ...plan, ms: 1 }
    },
    forge: async (_tier, { bot, directive, currentCode }) => {
      const code = offlineForgeCode(bot, directive, currentCode)
      const verification = await verifyBotCode(code, {
        role: bot.role,
        team: bot.team,
        module: bot.module,
        before: currentCode,
        requireChange: false,
      })
      const out = {
        code,
        summary: String(directive || 'Tactical upgrade').slice(0, 72),
        voiceLine: `${bot.name}: New combat routine compiled and locked!`,
        verification,
        ms: 4,
      }
      bus.emit('forge', { botId: bot.id, botName: bot.name, team: bot.team, ok: verification.ok, summary: out.summary, ms: 4, offline: true })
      return out
    },
    rival: async (_tier, { rivalSquad, currentCodes, telemetry, forcedBotId = '' }) => {
      const sorted = [...(telemetry.red || [])].sort((a, b) => a.damageDealt - b.damageDealt)
      const botId = forcedBotId || sorted[0]?.id || 'red-striker'
      const bot = rivalSquad.find((b) => b.id === botId) || rivalSquad[1]
      const topBlue = [...(telemetry.blue || [])].sort((a, b) => b.damageDealt + b.healingDone - (a.damageDealt + a.healingDone))[0]
      const blueMod = topBlue?.module ? ` (${topBlue.module})` : ''
      const directive = topBlue
        ? `Counter Blue ${topBlue.name}${blueMod} by focusing ${topBlue.role} and exploiting ${bot.module || 'abilities'}`
        : 'Lock center beacon and focus low-HP Blue bots'
      const code = offlineForgeCode(bot, directive, currentCodes[botId])
      const verification = await verifyBotCode(code, {
        role: bot.role,
        team: 'red',
        module: bot.module,
        before: currentCodes[botId],
        requireChange: false,
      })
      const taunt = topBlue
        ? `Think ${topBlue.name}'s ${topBlue.module || topBlue.role} tricks will save you? ${bot.name} just compiled the counter!`
        : `Crimson has decoded your formation—prepare for ${bot.name}'s counter-sweep!`
      const out = {
        botId,
        diagnosis: topBlue ? `Blue ${topBlue.name}${blueMod} dominated telemetry (${topBlue.damageDealt} dmg).` : 'Blue controlled arena tempo.',
        counterSummary: `Counter-focus ${topBlue ? topBlue.name : 'center relay'}`,
        taunt,
        code,
        verification,
        ms: 5,
      }
      bus.emit('rival', { botId, diagnosis: out.diagnosis, counterSummary: out.counterSummary, taunt, ok: verification.ok, ms: 5, offline: true })
      return out
    },
    arena_forge: async (_tier, { concept }) => {
      const spec = offlineArenaForge(concept)
      const check = validateArenaSpec(spec)
      bus.emit('arena_forge', { concept: String(concept).slice(0, 80), ok: check.ok, arenaName: check.layout?.name || 'Custom', ms: 3, offline: true })
      return { ok: check.ok, layout: check.layout, spec, problems: check.problems, ms: 3 }
    },
    commentator: async (_tier, input) => ({ ...offlineCommentator(input), ms: 1 }),
  }

  const tiers = offline ? { fast: {}, architect: {} } : { fast: makeFast, architect: makeArchitect }
  const scheduler = createScheduler({
    kinds: offline ? offlineKinds : liveKinds,
    tiers,
    slots: { fast: 4, architect: 2 },
    log,
  })

  return {
    offline,
    scheduler,
    bus,
    async health() {
      if (offline) {
        return {
          provider: 'offline',
          ok: true,
          mode: 'offline',
          fast: { ok: false, model: 'offline' },
          architect: { ok: false, model: 'offline' },
        }
      }
      return probeTinkerHealth()
    },
    stats() {
      return {
        offline,
        pending: scheduler.pending(),
        fast: tierRefs.fast?.telemetry?.snapshot?.() ?? null,
        architect: tierRefs.architect?.telemetry?.snapshot?.() ?? null,
        recentEvents: bus.recent(16),
      }
    },
    async close() {
      await scheduler.close()
    },
  }
}

// ---------------------------------------------------------------------------
// Continuous Autonomous Mid-Match & Post-Round Code-Writing Loops
// ---------------------------------------------------------------------------

/**
 * Inspects live match telemetry deltas and returns concrete autonomous code-writing
 * triggers for Blue and Crimson bots (missed shots, heavy incoming hits, portal/cloak
 * ambushes, or round/storm momentum shifts).
 */
export function detectLiveCodingTriggers(state, tracker) {
  const triggers = []
  tracker.bots ??= {}
  tracker.stormSeenForRound ??= 0
  tracker.lastTeamTriggerTick ??= { blue: -200, red: -200 }

  // 1. Check enemy portal warps / cloak ambushes since last scan
  const teamWarps = { blue: 0, red: 0 }
  const teamCrits = { blue: 0, red: 0 }
  for (const b of state.bots) {
    teamWarps[b.team] += b.stats.portalWarps || 0
    teamCrits[b.team] += b.stats.cloakCrits || 0
  }
  tracker.lastWarps ??= { blue: 0, red: 0 }
  tracker.lastCrits ??= { blue: 0, red: 0 }

  for (const team of ['blue', 'red']) {
    const opp = team === 'blue' ? 'red' : 'blue'
    const newAmbush = teamWarps[opp] > tracker.lastWarps[opp] || teamCrits[opp] > tracker.lastCrits[opp]
    if (newAmbush) {
      const responder =
        state.bots.find((b) => b.team === team && b.alive && b.role === 'tactician') ||
        state.bots.find((b) => b.team === team && b.alive)
      if (responder) {
        triggers.push({
          botId: responder.id,
          team,
          trigger: 'portal_ambush',
          reason: `${opp === 'blue' ? 'Blue' : 'Crimson'} executed a warp-portal / cloak flank ambush`,
          directive: `Enemy squad executed a portal or cloak flank ambush! Use ctx.geom.raycast to check flank sightlines, deploy mines/turret/EMP near threatened lanes, lead moving flankers with ctx.geom.leadPoint(target.id, ctx.self.projSpeed) + ctx.fireAtPoint(lead.x, lead.y), and dodge incoming shots via ctx.geom.incomingThreats().`,
        })
      }
    }
  }
  tracker.lastWarps = { ...teamWarps }
  tracker.lastCrits = { ...teamCrits }

  // 2. Per-bot telemetry triggers: repeated missed shots or high incoming projectile hits
  for (const bot of state.bots) {
    if (!bot.alive) continue
    const prev = tracker.bots[bot.id] || {
      round: state.round,
      shotsFired: 0,
      shotsHit: 0,
      damageTaken: 0,
    }
    if (prev.round !== state.round) {
      prev.round = state.round
      prev.shotsFired = 0
      prev.shotsHit = 0
      prev.damageTaken = 0
    }
    const dFired = bot.stats.shotsFired - prev.shotsFired
    const dHit = bot.stats.shotsHit - prev.shotsHit
    const dTaken = bot.stats.damageTaken - prev.damageTaken

    if (dFired >= 6 && dHit / Math.max(1, dFired) < 0.48) {
      triggers.push({
        botId: bot.id,
        team: bot.team,
        trigger: 'missed_shots',
        reason: `${bot.name} missed ${dFired - dHit}/${dFired} recent shots (${Math.round((dHit / dFired) * 100)}% acc)`,
        directive: `${bot.name} had repeated missed shots (${dHit}/${dFired} hits). Upgrade weapon aiming to compute quadratic ballistic intercepts using const lead = ctx.geom.leadPoint(target.id, ctx.self.projSpeed), fire with ctx.fireAtPoint(lead.x, lead.y) when clear, and bounce +25% ricochet bank-shots around cover via ctx.geom.bankShot(target.id) when direct LOS is blocked.`,
      })
      prev.shotsFired = bot.stats.shotsFired
      prev.shotsHit = bot.stats.shotsHit
    } else if (dTaken >= 42 || (dTaken >= 24 && bot.hp / bot.maxHp < 0.52)) {
      triggers.push({
        botId: bot.id,
        team: bot.team,
        trigger: 'incoming_hits',
        reason: `${bot.name} absorbed ${Math.round(dTaken)} incoming damage (HP ${Math.round((bot.hp / bot.maxHp) * 100)}%)`,
        directive: `${bot.name} took heavy incoming projectile damage (${Math.round(dTaken)} dmg). Upgrade survival calculus using ctx.geom.incomingThreats() to execute perpendicular strafe-dodges along dodgeVec or frame-perfect ctx.reflect(), read enemy patterns via ctx.intel.enemyPattern(target.id), and flank to >75° crossfire angles with ctx.squad.crossfireAngle(target.id).`,
      })
      prev.damageTaken = bot.stats.damageTaken
    }

    tracker.bots[bot.id] = prev
  }

  // 3. Overtime Storm / major round momentum shift
  if (state.storm.active && tracker.stormSeenForRound !== state.round) {
    tracker.stormSeenForRound = state.round
    for (const team of ['blue', 'red']) {
      const candidate =
        state.bots
          .filter((b) => b.team === team && b.alive)
          .sort((a, b) => a.stats.damageDealt - b.stats.damageDealt)[0] || null
      if (candidate) {
        triggers.push({
          botId: candidate.id,
          team,
          trigger: 'round_shift',
          reason: `Overtime Storm closing (radius ${Math.round(state.storm.radius)}u) — adapting close-quarters geometry`,
          directive: `Overtime Storm is closing around the Relay Beacon! Stay strictly inside ctx.hazards.stormRadius, use ctx.geom.incomingThreats() for close-range perpendicular dodges/reflects, and lead moving targets with ctx.geom.leadPoint + ctx.fireAtPoint.`,
        })
      }
    }
  }

  return triggers
}

/**
 * Wires `createLiveCodingLoop` for every bot across both Blue and Crimson squads,
 * exposing a unified live coding stream + per-bot loop status observatory.
 */
export function createSquadLiveCodingLoops({
  botIds,
  getStore,
  getBot,
  getState,
  getTelemetry,
  mind,
  onSwap = () => {},
  onReject = () => {},
  cooldownMs = 11000,
  knowledgeLedger = null,
} = {}) {
  const ledger = knowledgeLedger || createKnowledgeLedger({ maxEntries: 32 })
  if (ledger.size() === 0) {
    ledger.record({
      key: 'arena:seed:geometry',
      category: 'tactics',
      rule: 'Pinch shielded Vanguards from wide crossfire angles, bounce bank-shots around pillars, and dodge incoming salvos early.',
      evidence: 'Colosseum Standing Doctrine',
      scoreDelta: 2,
      author: 'Arena Coach',
      outcome: 'verified',
      tags: ['geometry', 'crossfire'],
    })
  }
  const stream = []
  const listeners = new Set()
  let seq = 0
  const loops = new Map()

  const pushStream = (entry) => {
    const item = { id: ++seq, at: Date.now(), ...entry }
    stream.unshift(item)
    if (stream.length > 48) stream.length = 48
    for (const fn of listeners) {
      try {
        fn(item)
      } catch {
        // ignore closed listener
      }
    }
    return item
  }

  for (const botId of botIds) {
    // Dynamic proxy so codebases resets/tier changes stay synced seamlessly
    const storeProxy = {
      current: () => getStore(botId).current(),
      code: () => getStore(botId).code(),
      history: (n) => getStore(botId).history(n),
      commit: (code, meta) => getStore(botId).commit(code, meta),
      reject: (code, problems, meta) => getStore(botId).reject(code, problems, meta),
      rollback: (ver) => getStore(botId).rollback(ver),
    }

    const loop = createLiveCodingLoop({
      agentId: botId,
      store: storeProxy,
      cooldownMs,
      telemetryBus: mind.bus,
      knowledgeLedger: ledger,
      synthesize: async ({ reason, currentCode, context, knowledgeDigest }) => {
        const bot = getBot(botId)
        if (!bot) throw new Error(`Bot ${botId} unavailable`)
        const st = getState()
        const telemetry = context.telemetry || getTelemetry()
        const baseDirective = context.directive || reason
        const directive = knowledgeDigest ? `${baseDirective}\n\n${knowledgeDigest}` : baseDirective
        const t0 = Date.now()
        pushStream({
          tick: st.tick,
          round: st.round,
          botId,
          botName: bot.name,
          team: bot.team,
          role: bot.role,
          stage: 'coding',
          trigger: context.trigger || 'autonomous',
          reason,
          summary: directive.slice(0, 110),
          version: storeProxy.current().version,
          diff: [],
          rehearsal: [],
          problems: [],
          ms: 0,
        })
        const forged = await mind.scheduler.run(
          'forge',
          {
            bot: botProfile(bot),
            directive,
            currentCode,
            telemetry,
          },
          { tier: 'architect', priority: NEAR },
        )
        return {
          code: forged.code,
          note: forged.summary || reason,
          voiceLine: forged.voiceLine || `${bot.name} compiled geometric upgrade!`,
          ms: forged.ms || Date.now() - t0,
          trigger: context.trigger || 'autonomous',
          reason,
          forgedVerification: forged.verification,
        }
      },
      verify: async (code, { before }) => {
        const bot = getBot(botId)
        if (!bot) return { ok: false, problems: [`Unknown bot ${botId}`], results: [] }
        return verifyBotCode(code, {
          role: bot.role,
          team: bot.team,
          module: bot.module,
          before,
          requireChange: !mind.offline,
        })
      },
      onSwap: (rev, draft) => {
        const bot = getBot(botId)
        const st = getState()
        const entry = pushStream({
          tick: st.tick,
          round: st.round,
          botId,
          botName: bot?.name || botId,
          team: bot?.team || (botId.startsWith('red') ? 'red' : 'blue'),
          role: bot?.role || botId.split('-')[1],
          stage: 'swapped',
          trigger: draft?.trigger || 'autonomous',
          reason: draft?.reason || rev.note,
          summary: rev.note,
          voiceLine: draft?.voiceLine || '',
          version: rev.version,
          diff: rev.diff,
          rehearsal: rev.rehearsal || [],
          problems: [],
          ms: draft?.ms || 0,
        })
        onSwap(botId, rev, draft, entry)
      },
      onReject: (rev, problems) => {
        const bot = getBot(botId)
        const st = getState()
        const entry = pushStream({
          tick: st.tick,
          round: st.round,
          botId,
          botName: bot?.name || botId,
          team: bot?.team || (botId.startsWith('red') ? 'red' : 'blue'),
          role: bot?.role || botId.split('-')[1],
          stage: 'rejected',
          trigger: 'autonomous',
          reason: rev.note,
          summary: rev.note,
          voiceLine: '',
          version: rev.version,
          diff: rev.diff,
          rehearsal: rev.rehearsal || [],
          problems: problems || [],
          ms: 0,
        })
        onReject(botId, rev, problems, entry)
      },
    })

    loops.set(botId, loop)
  }

  function teamBusy(team) {
    for (const [id, loop] of loops.entries()) {
      if (id.startsWith(`${team}-`) && loop.isBusy()) return true
    }
    return false
  }

  return {
    loops,
    knowledgeLedger: ledger,
    knowledge(limit = 16) {
      return ledger.snapshot(limit)
    },
    recordLesson(entry) {
      return ledger.record(entry)
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    trigger(botId, reason, context = {}, opts = {}) {
      const loop = loops.get(botId)
      if (!loop) return Promise.resolve({ skipped: true, reason: 'unknown_bot' })
      const team = botId.startsWith('red-') ? 'red' : 'blue'
      if (!opts.force && teamBusy(team)) {
        return Promise.resolve({ skipped: true, reason: 'team_busy' })
      }
      return loop.trigger(reason, context, opts)
    },
    recordExternal(entry) {
      return pushStream(entry)
    },
    statuses() {
      const out = {}
      for (const [id, loop] of loops.entries()) {
        out[id] = loop.status()
      }
      return out
    },
    stream(sinceId = 0, limit = 24) {
      const filtered = sinceId > 0 ? stream.filter((e) => e.id > sinceId) : stream
      return filtered.slice(0, limit)
    },
    latestSeq() {
      return seq
    },
  }
}
