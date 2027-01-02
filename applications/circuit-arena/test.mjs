import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  ARENA_W, ARENA_H, SCORE_GOAL, ARENAS, MODULES, ROLES,
  createMatchState, stepPhysics, hasLineOfSight, computeCoverPoint, buildTelemetry,
  isVisibleTo, validateArenaSpec,
  raycastArena, solveBallisticIntercept, analyzeIncomingThreats, computeCoverSpot,
  solveBankShot, computeCrossfire, computeSquadFocusTarget, getBehaviorPattern,
} from './engine.mjs'
import {
  BLUE_STARTER_CODES, getRivalTierCodes, verifyBotCode, evaluateBot,
} from './bots.mjs'
import { detectLiveCodingTriggers } from './mind.mjs'
import { createArenaController, createArenaServer } from './server.mjs'

process.env.CIRCUIT_MODEL = 'off'

describe('Circuit Arena — Physics, LOS, Modules & Combat Engine', () => {
  it('computes exact line-of-sight blocked by intact pillars and opens once shattered', () => {
    const state = createMatchState({ seed: 42 })
    const west = { x: 250, y: 300 }
    const center = { x: 480, y: 300 }
    assert.equal(hasLineOfSight(west, center, state.pillars), false, 'intact center-west pillar blocks LOS')

    const pillar = state.pillars.find((p) => p.id === 'pillar-cw')
    pillar.intact = false
    assert.equal(hasLineOfSight(west, center, state.pillars), true, 'shattered pillar opens LOS')
  })

  it('computes valid cover coordinates opposite a threat', () => {
    const state = createMatchState({ seed: 42 })
    const blue = state.bots[0]
    const red = state.bots[3]
    const pt = computeCoverPoint(blue, red, state.pillars)
    assert.ok(pt.x >= 30 && pt.x <= ARENA_W - 30)
    assert.ok(pt.y >= 30 && pt.y <= ARENA_H - 30)
  })

  it('resolves projectiles, pillar destruction, shield mitigation, heal, EMP, Overcharge, and Beacon capture', () => {
    const state = createMatchState({ seed: 77 })
    const aegis = state.bots.find((b) => b.id === 'blue-vanguard')
    const viper = state.bots.find((b) => b.id === 'blue-striker')
    const oracle = state.bots.find((b) => b.id === 'blue-tactician')
    const bastion = state.bots.find((b) => b.id === 'red-vanguard')

    aegis.x = state.beacon.x
    aegis.y = state.beacon.y
    aegis.action = { kind: 'shield' }
    stepPhysics(state)
    assert.ok(aegis.shielded > 0, 'Vanguard Shield Wall activates')
    assert.ok(state.beacon.control > 0, 'Beacon shifts toward Blue')

    const northPad = state.pads[0]
    viper.x = northPad.x
    viper.y = northPad.y
    viper.action = { kind: 'move', x: northPad.x, y: northPad.y }
    stepPhysics(state)
    assert.ok(viper.overcharged > 0, 'Standing on Overcharge pad grants buff')

    viper.action = { kind: 'dash', x: northPad.x + 120, y: northPad.y }
    stepPhysics(state)
    assert.ok(viper.x > northPad.x + 80, 'Striker Blink Dash teleports forward')
    assert.ok(viper.overcharged > 0, 'Overcharge lingers after blinking off pad')

    aegis.hp = 80
    oracle.x = aegis.x - 100
    oracle.y = aegis.y
    oracle.action = { kind: 'heal', allyId: aegis.id }
    stepPhysics(state)
    assert.ok(aegis.hp > 100, 'Tactician Repair Pulse restores HP')
    assert.ok(oracle.stats.healingDone > 0)

    bastion.x = oracle.x + 200
    bastion.y = oracle.y
    oracle.action = { kind: 'emp', targetId: bastion.id }
    stepPhysics(state)
    assert.ok(bastion.empSlowed > 0, 'Tactician EMP Snare slows target')
    assert.equal(oracle.stats.empLanded, 1)

    const pillar = state.pillars.find((p) => p.id === 'pillar-cw')
    pillar.hp = 10
    viper.x = pillar.x - 80
    viper.y = pillar.y
    bastion.x = pillar.x + 80
    bastion.y = pillar.y
    viper.fireCd = 0
    viper.action = { kind: 'fire', targetId: bastion.id }
    for (let i = 0; i < 12; i++) stepPhysics(state)
    assert.equal(pillar.intact, false, 'Sustained fire shatters cover pillar')
  })

  it('executes all 4 Programmatic Mech Modules: cloak (+ambush crit), dropMine (+snare), deployTurret, and reflect', () => {
    const state = createMatchState({
      seed: 101,
      arena: 'warp-nexus',
      loadouts: {
        'blue-vanguard': 'reflect',
        'blue-striker': 'cloak',
        'blue-tactician': 'turret',
        'red-vanguard': 'mine',
        'red-striker': 'cloak',
        'red-tactician': 'mine',
      },
    })
    const aegis = state.bots.find((b) => b.id === 'blue-vanguard')
    const viper = state.bots.find((b) => b.id === 'blue-striker')
    const oracle = state.bots.find((b) => b.id === 'blue-tactician')
    const bastion = state.bots.find((b) => b.id === 'red-vanguard')
    const specter = state.bots.find((b) => b.id === 'red-striker')
    const cipher = state.bots.find((b) => b.id === 'red-tactician')

    // Clear all pillars for unobstructed module test lanes
    for (const p of state.pillars) p.intact = false

    // 1. Cloak: invisibility beyond 115u + 1.6x ambush crit on first shot
    viper.x = 290
    viper.y = 140
    specter.x = 450
    specter.y = 140
    specter.action = { kind: 'move', x: 450, y: 140 }
    viper.action = { kind: 'cloak' }
    stepPhysics(state)
    assert.equal(viper.cloaked, MODULES.cloak.duration)
    assert.equal(isVisibleTo(specter, viper), false, 'Cloaked bot is invisible to enemies beyond 115u')

    const hpBeforeCrit = specter.hp
    viper.action = { kind: 'fire', targetId: specter.id }
    for (let i = 0; i < 12; i++) stepPhysics(state)
    assert.equal(viper.cloaked, 0, 'Firing breaks cloak')
    assert.equal(viper.stats.cloakCrits, 1, 'Records ambush crit')
    assert.ok(hpBeforeCrit - specter.hp >= 22, `Ambush crit deals boosted plasma dmg (dealt ${hpBeforeCrit - specter.hp})`)

    // 2. Phase Reflector: bounces enemy projectile back at shooter
    aegis.x = 340
    aegis.y = 240
    cipher.x = 520
    cipher.y = 240
    cipher.action = { kind: 'move', x: 520, y: 240 }
    aegis.action = { kind: 'reflect' }
    stepPhysics(state)
    assert.ok(aegis.reflecting > 0, 'Phase Reflector activates')
    aegis.action = { kind: 'move', x: 340, y: 240 }

    const cipherHpBefore = cipher.hp
    state.projectiles.push({
      id: 9001,
      ownerId: cipher.id,
      team: 'red',
      kind: 'rail',
      x: aegis.x + 30,
      y: aegis.y,
      prevX: aegis.x + 50,
      prevY: aegis.y,
      vx: -700,
      vy: 0,
      damage: 24,
      knockback: 10,
      rangeLeft: 400,
      ambushCrit: false,
      reflected: false,
    })
    for (let i = 0; i < 16; i++) stepPhysics(state)
    assert.ok(aegis.stats.shotsReflected >= 1, 'Reflector bounced incoming projectile')
    assert.ok(cipher.hp < cipherHpBefore, 'Reflected projectile damaged original shooter')

    // 3. Auto-Turret: deploys stationary sentry that fires on enemies
    oracle.x = 300
    oracle.y = 460
    bastion.x = 460
    bastion.y = 460
    bastion.action = { kind: 'move', x: 460, y: 460 }
    oracle.action = { kind: 'deployTurret' }
    stepPhysics(state)
    assert.equal(state.turrets.length, 1, 'Auto-Turret deployed')
    const bastionHpBeforeTurret = bastion.hp
    oracle.action = { kind: 'move', x: 260, y: 460 }
    for (let i = 0; i < 25; i++) stepPhysics(state)
    assert.ok(bastion.hp < bastionHpBeforeTurret, 'Auto-Turret automatically fired and damaged enemy')
    assert.ok(oracle.stats.turretDamage > 0, 'Turret damage credited to owner')

    // 4. Plasma Mine: drops proximity mine that arms, blasts & snares nearby enemy
    bastion.moduleCd = 0
    bastion.x = 640
    bastion.y = 460
    bastion.action = { kind: 'dropMine', x: 560, y: 460 }
    stepPhysics(state)
    assert.equal(state.mines.length, 1, 'Plasma Mine placed')

    // Wait for mine to arm (8 ticks) while keeping enemies away, then walk Aegis onto it
    aegis.x = 200
    aegis.y = 300
    aegis.action = { kind: 'move', x: 200, y: 300 }
    bastion.action = { kind: 'move', x: 760, y: 460 }
    for (let i = 0; i < 10; i++) stepPhysics(state)
    assert.equal(state.mines[0].armTicks, 0, 'Mine is armed')

    const aegisHpBeforeMine = aegis.hp
    aegis.x = 562
    aegis.y = 460
    stepPhysics(state)
    assert.equal(state.mines.length, 0, 'Mine detonated on proximity')
    assert.ok(aegis.hp < aegisHpBeforeMine, 'Mine blast damaged enemy')
    assert.ok(aegis.empSlowed > 0, 'Mine blast snared enemy')
    assert.equal(bastion.stats.mineHits, 1)
  })

  it('triggers Dynamic Arena Mechanics: Portal Teleporters, Energy Conduits (chain-lightning), Sweeping Plasma Beams, and Overtime Storm', () => {
    // 1. Portal Teleporters
    const warpState = createMatchState({ seed: 12, arena: 'warp-nexus' })
    assert.equal(warpState.portals.length, 4, 'Warp Nexus has 2 paired portal links (4 pads)')
    const viper = warpState.bots.find((b) => b.id === 'blue-striker')
    const p0 = warpState.portals[0]
    viper.x = p0.x
    viper.y = p0.y
    viper.action = { kind: 'move', x: p0.x, y: p0.y }
    stepPhysics(warpState)
    assert.ok(Math.hypot(viper.x - p0.targetX, viper.y - p0.targetY) < 60, 'Bot instantly warped to paired portal')
    assert.equal(viper.portalCd, 55, 'Portal cooldown applied')
    assert.equal(viper.stats.portalWarps, 1)

    // 2. Energy Conduits -> Chain-Lightning AoE Burst
    const voltState = createMatchState({ seed: 14, arena: 'volt-foundry' })
    assert.equal(voltState.conduits.length, 4, 'Volt Foundry has 4 Energy Conduits')
    for (const p of voltState.pillars) p.intact = false
    const oracle = voltState.bots.find((b) => b.id === 'blue-tactician')
    const bastion = voltState.bots.find((b) => b.id === 'red-vanguard')
    const specter = voltState.bots.find((b) => b.id === 'red-striker')
    const conduit = voltState.conduits[0]
    conduit.hp = 10
    oracle.x = conduit.x - 120
    oracle.y = conduit.y
    bastion.x = conduit.x + 50
    bastion.y = conduit.y
    specter.x = conduit.x + 80
    specter.y = conduit.y + 40
    const bHp = bastion.hp
    const sHp = specter.hp
    oracle.action = { kind: 'fire', targetId: conduit.id }
    for (let i = 0; i < 10; i++) stepPhysics(voltState)
    assert.equal(conduit.ready, false, 'Conduit overloaded after being shot')
    assert.ok(bastion.hp < bHp && specter.hp < sHp, 'Chain-lightning damaged both nearby enemies')
    assert.ok(voltState.fxLog.some((f) => f.kind === 'chain_lightning' && f.points.length >= 3), 'Emits chain_lightning FX')

    // 3. Sweeping Plasma Beams + Shrinking Overtime Storm
    const laserState = createMatchState({ seed: 22, arena: 'laser-crucible' })
    assert.equal(laserState.beams.length, 2, 'Laser Crucible has 2 sweeping plasma beams')
    const bm = laserState.beams[0]
    // Advance right into active phase of the sweeping beam
    laserState.tick = bm.cycleTicks - bm.activeTicks + 2
    const aegis = laserState.bots.find((b) => b.id === 'blue-vanguard')
    aegis.x = bm.pivotX + Math.cos(bm.startAngle) * 180
    aegis.y = bm.pivotY + Math.sin(bm.startAngle) * 180
    aegis.action = { kind: 'move', x: aegis.x, y: aegis.y }
    const hpBeforeBeam = aegis.hp
    for (let i = 0; i < 6; i++) stepPhysics(laserState)
    assert.equal(bm.active, true, 'Sweeping plasma beam activates in cycle')
    assert.ok(aegis.hp < hpBeforeBeam, 'Sweeping plasma beam burns bots in its path')

    // Overtime Storm
    laserState.tick = laserState.storm.startTick + 100
    aegis.x = 60
    aegis.y = 60
    const hpBeforeStorm = aegis.hp
    for (let i = 0; i < 8; i++) stepPhysics(laserState)
    assert.equal(laserState.storm.active, true, 'Overtime storm activates')
    assert.ok(laserState.storm.radius < 550, 'Overtime storm shrinks inward')
    assert.ok(aegis.hp < hpBeforeStorm, 'Bots outside storm perimeter take burn damage')
  })

  it('validates custom Generative Arena layouts cleanly and rejects invalid geometry', () => {
    // All 5 built-in presets are valid layouts
    assert.equal(ARENAS.length, 5)
    for (const preset of ARENAS) {
      const res = validateArenaSpec(preset)
      assert.equal(res.ok, true, `Preset ${preset.id} failed validation: ${res.problems.join('; ')}`)
    }

    // Invalid spec with overlapping pillar on beacon and too-close portal pair
    const bad = validateArenaSpec({
      name: 'X',
      theme: 'cyber',
      description: 'Broken',
      beacon: { x: 480, y: 300, radius: 58 },
      pillars: [
        { x: 480, y: 300, radius: 26, hp: 150 }, // overlaps beacon!
        { x: 90, y: 300, radius: 26, hp: 150 },  // in Blue spawn!
      ],
      pads: [],
      portalPairs: [{ label: 'Bad', ax: 300, ay: 300, bx: 320, by: 300 }],
      conduits: [],
      beams: [],
      stormStartTick: 500,
    })
    assert.equal(bad.ok, false)
    assert.ok(bad.problems.length >= 4, `Expected multiple validation diagnostics, got: ${bad.problems.join('; ')}`)
  })

  it('computes exact raycastArena hits (clear, pillar occlusion, wall boundary), quadratic ballistic leadPoint, incomingThreats dodgeVec, and shadow coverSpot', () => {
    const state = createMatchState({ seed: 42 })
    // 1. Raycast hitting center-west pillar at (365, 300) r=26
    const hitPillar = raycastArena(250, 300, 480, 300, state.pillars)
    assert.equal(hitPillar.clear, false)
    assert.equal(hitPillar.hitKind, 'pillar')
    assert.equal(hitPillar.hitId, 'pillar-cw')
    assert.ok(hitPillar.hitX >= 338 && hitPillar.hitX <= 342, `Expected pillar surface hit ~340, got ${hitPillar.hitX}`)
    assert.ok(hitPillar.dist > 85 && hitPillar.dist < 95)

    // Clear raycast along open north lane
    const clearRay = raycastArena(200, 80, 700, 80, state.pillars)
    assert.equal(clearRay.clear, true)
    assert.equal(clearRay.hitKind, 'none')
    assert.equal(clearRay.hitId, null)
    assert.equal(clearRay.dist, 500)

    // Wall boundary raycast extending beyond east wall
    const wallRay = raycastArena(860, 80, 1020, 80, state.pillars)
    assert.equal(wallRay.clear, false)
    assert.equal(wallRay.hitKind, 'wall')
    assert.equal(wallRay.hitId, 'wall-east')
    assert.equal(wallRay.hitX, ARENA_W - 6)

    // 2. Quadratic ballistic leadPoint on moving enemy
    for (const p of state.pillars) p.intact = false
    const viper = state.bots.find((b) => b.id === 'blue-striker')
    const specter = state.bots.find((b) => b.id === 'red-striker')
    viper.x = 200
    viper.y = 300
    specter.x = 420
    specter.y = 300
    specter.vx = 0
    specter.vy = 180 // moving straight south at 180 u/s
    const lead = solveBallisticIntercept(viper, specter, ROLES.striker.projSpeed, state.pillars)
    assert.ok(lead, 'leadPoint returns solution')
    assert.equal(lead.clearShot, true)
    assert.ok(lead.y > specter.y + 40, `Expected lead point ahead of southbound target (y=${lead.y})`)
    assert.ok(lead.interceptTicks > 4 && lead.interceptTicks < 10)
    // Verify quadratic equation residual: dist(shooter, lead) ≈ projSpeed * t
    const tSec = lead.interceptTicks / 20
    assert.ok(Math.abs(Math.hypot(lead.x - viper.x, lead.y - viper.y) - ROLES.striker.projSpeed * tSec) < 4)

    // 3. Fire via firePoint at lead coordinates and verify projectile actually intercepts moving target
    viper.fireCd = 0
    viper.action = { kind: 'firePoint', x: lead.x, y: lead.y, note: 'Lead test' }
    specter.action = { kind: 'move', x: 420, y: 560 } // keeps moving south!
    const hpBefore = specter.hp
    for (let i = 0; i < 12; i++) stepPhysics(state)
    assert.ok(viper.stats.leadShots >= 1, 'Recorded ballistic lead shot')
    assert.ok(specter.hp < hpBefore, `Ballistic lead shot hit moving target (hp ${hpBefore} -> ${specter.hp})`)

    // 4. Incoming projectile threat calculus & perpendicular dodge vector
    const fresh = createMatchState({ seed: 55 })
    const aegis = fresh.bots.find((b) => b.id === 'blue-vanguard')
    aegis.x = 300
    aegis.y = 300
    const projs = [
      // Hostile shot aimed directly at Aegis from east
      { id: 10, team: 'red', kind: 'plasma', x: 460, y: 304, vx: -640, vy: 0, damage: 15 },
      // Friendly shot (must ignore)
      { id: 11, team: 'blue', kind: 'plasma', x: 350, y: 300, vx: -640, vy: 0, damage: 15 },
      // Receding hostile shot (must ignore)
      { id: 12, team: 'red', kind: 'rail', x: 420, y: 300, vx: 640, vy: 0, damage: 24 },
      // Hostile shot blocked by intact pillar-cw at (365, 300) (must ignore)
      { id: 13, team: 'red', kind: 'rail', x: 480, y: 300, vx: -900, vy: 0, damage: 24 },
    ]
    // Clear pillar-cw for proj 10 test, keep pillar-cw for proj 13 check separately
    const threatsWithPillar = analyzeIncomingThreats(aegis, projs, fresh.pillars)
    assert.equal(threatsWithPillar.length, 0, 'Pillar-blocked projectiles are excluded')

    fresh.pillars.find((p) => p.id === 'pillar-cw').intact = false
    const threats = analyzeIncomingThreats(aegis, projs, fresh.pillars)
    assert.equal(threats.length, 2, 'Detects both unblocked incoming hostile shots sorted by ETA')
    assert.equal(threats[0].id, 13, 'Faster rail shot has shorter ETA')
    const dv = threats[1].dodgeVec
    assert.ok(Math.abs(Math.hypot(dv.dx, dv.dy) - 1) < 0.01, 'dodgeVec is unit length')
    assert.ok(Math.abs(dv.dx * -640 + dv.dy * 0) < 0.01, 'dodgeVec is strictly perpendicular to projectile velocity')

    // 5. Shadow-polygon cover spot behind nearest intact pillar
    const coverState = createMatchState({ seed: 66 })
    const bot = coverState.bots.find((b) => b.id === 'blue-tactician')
    const threat = coverState.bots.find((b) => b.id === 'red-striker')
    bot.x = 290
    bot.y = 300
    threat.x = 520
    threat.y = 300
    const spot = computeCoverSpot(bot, threat, coverState.pillars)
    assert.ok(spot && spot.pillarId, 'Found intact pillar for shadow cover')
    assert.equal(spot.occluded, true, 'Computed cover spot is occluded from threat')
    assert.equal(hasLineOfSight(threat, spot, coverState.pillars), false, 'Threat has no LOS to cover spot')
  })

  it('solves mirror-image wall & crystal pillar bank-shots and lands +25% ricochet hits on enemies behind cover', () => {
    // 1. Wall bank-shot around an intact blocking pillar
    const state = createMatchState({ seed: 108 })
    for (const p of state.pillars) p.intact = false
    const blocker = state.pillars[0]
    blocker.intact = true
    blocker.x = 400
    blocker.y = 82
    blocker.radius = 28
    blocker.hp = 200

    const oracle = state.bots.find((b) => b.id === 'blue-tactician')
    const specter = state.bots.find((b) => b.id === 'red-striker')
    // Move all other bots far away so they do not interfere
    for (const b of state.bots) {
      if (b !== oracle && b !== specter) {
        b.alive = false
      }
    }
    oracle.x = 300
    oracle.y = 82
    specter.x = 500
    specter.y = 82
    specter.action = { kind: 'move', x: 500, y: 82 }

    assert.equal(hasLineOfSight(oracle, specter, state.pillars), false, 'Blocker pillar hides enemy from direct shot')
    const bank = solveBankShot(oracle, specter, state.pillars)
    assert.ok(bank, 'solveBankShot finds valid wall ricochet around cover')
    assert.equal(bank.surfaceKind, 'wall')
    assert.equal(bank.surfaceId, 'wall-north')
    assert.equal(bank.directBlocked, true)
    assert.equal(bank.supported, true)
    assert.equal(bank.bonusMultiplier, 1.25)

    // Fire Rail Beam via firePoint(bank.aimX, bank.aimY) and verify ricochet hits hidden enemy for +25% bonus!
    oracle.fireCd = 0
    oracle.action = { kind: 'firePoint', x: bank.aimX, y: bank.aimY, note: 'Wall Bank-Shot' }
    const hpBefore = specter.hp
    for (let i = 0; i < 16; i++) {
      stepPhysics(state)
      if (i === 0) oracle.action = { kind: 'move', x: oracle.x, y: oracle.y }
    }
    assert.ok(state.fxLog.some((f) => f.kind === 'ricochet' && f.surfaceKind === 'wall'), 'Emitted wall ricochet FX')
    assert.ok(state.fxLog.some((f) => f.kind === 'bank_shot_hit'), 'Emitted bank_shot_hit FX')
    assert.equal(oracle.stats.bankShotHits, 1, 'Credited bank-shot hit')
    // Base Rail = 24, +25% bank bonus = 30, Specter armor = 0 -> exact 30 dmg!
    const dealt = hpBefore - specter.hp
    assert.ok(dealt >= 29 && dealt <= 31, `Expected ~30 dmg (+25% bank-shot bonus), dealt ${dealt}`)

    // 2. Intact crystal pillar specular ricochet
    const pState = createMatchState({ seed: 109 })
    for (const p of pState.pillars) p.intact = false
    const centerBlocker = pState.pillars[0]
    centerBlocker.intact = true
    centerBlocker.x = 480
    centerBlocker.y = 300
    centerBlocker.radius = 28
    centerBlocker.hp = 200
    const mirrorPillar = pState.pillars[1]
    mirrorPillar.intact = true
    mirrorPillar.x = 480
    mirrorPillar.y = 200
    mirrorPillar.radius = 26
    mirrorPillar.hp = 200

    const shooter = pState.bots.find((b) => b.id === 'blue-tactician')
    const victim = pState.bots.find((b) => b.id === 'red-striker')
    for (const b of pState.bots) {
      if (b !== shooter && b !== victim) b.alive = false
    }
    shooter.x = 390
    shooter.y = 300
    victim.x = 570
    victim.y = 300
    victim.action = { kind: 'move', x: 570, y: 300 }

    const pBank = solveBankShot(shooter, victim, pState.pillars)
    assert.ok(pBank, 'solveBankShot finds crystal pillar specular reflection')
    assert.equal(pBank.surfaceKind, 'pillar')
    assert.equal(pBank.surfaceId, mirrorPillar.id)

    shooter.fireCd = 0
    shooter.action = { kind: 'firePoint', x: pBank.aimX, y: pBank.aimY, note: 'Pillar Bank-Shot' }
    const vHpBefore = victim.hp
    for (let i = 0; i < 18; i++) {
      stepPhysics(pState)
      if (i === 0) shooter.action = { kind: 'move', x: shooter.x, y: shooter.y }
    }
    assert.ok(pState.fxLog.some((f) => f.kind === 'ricochet' && f.surfaceKind === 'pillar'), 'Emitted crystal pillar ricochet FX')
    assert.ok(victim.hp <= vHpBefore - 29, `Pillar bank-shot hit victim for +25% bonus (hp ${vHpBefore} -> ${victim.hp})`)
  })

  it('computes >75° Squad Crossfire Break (+20% damage piercing Vanguard shields) and deterministic shared focusTarget()', () => {
    const state = createMatchState({ seed: 112 })
    for (const p of state.pillars) p.intact = false
    const aegis = state.bots.find((b) => b.id === 'blue-vanguard')
    const viper = state.bots.find((b) => b.id === 'blue-striker')
    const oracle = state.bots.find((b) => b.id === 'blue-tactician')
    const bastion = state.bots.find((b) => b.id === 'red-vanguard')
    for (const b of state.bots) {
      if (b.team === 'red' && b !== bastion) b.alive = false
    }

    // Position Bastion shielded at center; solo Oracle directly west first (no crossfire)
    bastion.x = 500
    bastion.y = 300
    bastion.shielded = 40
    bastion.action = { kind: 'move', x: 500, y: 300 }
    oracle.x = 300
    oracle.y = 300
    // Keep allies aligned at ~0° so crossfire is NOT active
    aegis.x = 240
    aegis.y = 300
    aegis.action = { kind: 'move', x: 240, y: 300 }
    viper.x = 200
    viper.y = 300
    viper.action = { kind: 'move', x: 200, y: 300 }

    const xfAligned = computeCrossfire(oracle, bastion, [aegis, viper], state.pillars)
    assert.equal(xfAligned.active, false, 'Aligned teammates do not trigger crossfire')
    assert.ok(xfAligned.angleDeg < 10)

    oracle.fireCd = 0
    oracle.action = { kind: 'fire', targetId: bastion.id }
    const hpSoloStart = bastion.hp
    for (let i = 0; i < 10; i++) {
      stepPhysics(state)
      if (i === 0) oracle.action = { kind: 'move', x: oracle.x, y: oracle.y }
    }
    const soloShieldedDmg = hpSoloStart - bastion.hp
    assert.ok(soloShieldedDmg < 10, `Shielded Vanguard mitigates solo rail shot (took ${soloShieldedDmg})`)

    // Now move Viper 95° north of Bastion to create an active >75° crossfire pinch!
    viper.x = 505
    viper.y = 140
    viper.action = { kind: 'move', x: 505, y: 140 }
    bastion.shielded = 40
    bastion.hp = bastion.maxHp
    const xfPinch = computeCrossfire(oracle, bastion, [aegis, viper], state.pillars)
    assert.equal(xfPinch.active, true, '90°+ flanking ally activates Crossfire Break')
    assert.ok(xfPinch.angleDeg > 80)
    assert.equal(xfPinch.bonusMultiplier, 1.2)

    // Verify deterministic shared squad focusTarget() across all teammates
    const enemies = [bastion]
    const f1 = computeSquadFocusTarget([aegis, viper, oracle], enemies, state.beacon, state.pillars, [])
    const f2 = computeSquadFocusTarget([oracle, aegis, viper], enemies, state.beacon, state.pillars, [])
    assert.equal(f1.targetId, f2.targetId)
    assert.equal(f1.crossfireActive, true)

    oracle.fireCd = 0
    oracle.action = { kind: 'fire', targetId: bastion.id }
    const hpPinchStart = bastion.hp
    for (let i = 0; i < 10; i++) {
      stepPhysics(state)
      if (i === 0) oracle.action = { kind: 'move', x: oracle.x, y: oracle.y }
    }
    const crossfireDmg = hpPinchStart - bastion.hp
    // Base Rail 24 * 1.2 crossfire = 28.8 * (1 - 0.25 armor) = 21.6 (PIERCES 65% shield!)
    assert.ok(crossfireDmg >= 19, `Crossfire Break (+20%) pierced Vanguard Shield Wall (dealt ${crossfireDmg} vs solo ${soloShieldedDmg})`)
    assert.ok(oracle.stats.crossfireHits >= 1, 'Credited Crossfire Break hit')
    assert.ok(state.fxLog.some((f) => f.kind === 'crossfire_break' && f.piercedShield === true), 'Emitted shield-piercing crossfire_break FX')
    assert.ok(state.activeCrossfires.some((c) => c.targetId === bastion.id && c.angleDeg > 75), 'Broadcast activeCrossfires populated')
  })

  it('tracks rolling kinematic signatures in the Real-Time Opponent-Behavior Classifier (getBehaviorPattern)', () => {
    const state = createMatchState({ seed: 115 })
    for (const p of state.pillars) p.intact = false
    const aegis = state.bots.find((b) => b.id === 'blue-vanguard')
    const specter = state.bots.find((b) => b.id === 'red-striker')
    const cipher = state.bots.find((b) => b.id === 'red-tactician')
    const bastion = state.bots.find((b) => b.id === 'red-vanguard')

    aegis.x = 340
    aegis.y = 300
    aegis.action = { kind: 'move', x: 340, y: 300 }
    // Rusher Specter charges aggressively inside 180u
    specter.x = 490
    specter.y = 300
    specter.action = { kind: 'move', x: 350, y: 300 }
    // Kiting Sniper Cipher stays far (>380u) and fires ballistic lead shots
    cipher.x = 760
    cipher.y = 260
    cipher.action = { kind: 'firePoint', x: 340, y: 300 }
    // Beacon Anchor Bastion holds the Center Relay Beacon
    bastion.x = state.beacon.x
    bastion.y = state.beacon.y
    bastion.action = { kind: 'move', x: state.beacon.x, y: state.beacon.y }

    for (let i = 0; i < 35; i++) {
      // Keep distances characteristic over the rolling window
      specter.action = { kind: 'move', x: aegis.x + 40, y: aegis.y }
      if (i % 10 === 0) cipher.action = { kind: 'firePoint', x: aegis.x, y: aegis.y }
      else cipher.action = { kind: 'move', x: 780, y: 260 }
      bastion.action = { kind: 'move', x: state.beacon.x, y: state.beacon.y }
      stepPhysics(state)
    }

    const pSpecter = getBehaviorPattern(specter)
    const pCipher = getBehaviorPattern(cipher)
    const pBastion = getBehaviorPattern(bastion)

    assert.ok(pSpecter.aggressiveness > pCipher.aggressiveness, `Rusher aggressiveness (${pSpecter.aggressiveness}) > Sniper (${pCipher.aggressiveness})`)
    assert.ok(pCipher.avgRange > pSpecter.avgRange + 100, `Sniper avgRange (${pCipher.avgRange}) >> Rusher (${pSpecter.avgRange})`)
    assert.equal(pCipher.usesLeadShots, true, 'Detects ballistic lead shot usage')
    assert.equal(pBastion.prefersBeacon, true, 'Detects beacon preference')
    assert.equal(pCipher.archetype, 'sniper', `Expected sniper archetype, got ${pCipher.archetype}`)
    assert.ok(typeof pSpecter.strafeBias === 'number' && typeof pSpecter.moduleCadence === 'number')
  })
})

describe('Circuit Arena — QuickJS Bot Harness & Sparring Verification', () => {
  it('verifies all Blue starter doctrines and all 5 Crimson Rival Ladder tiers pass typecheck + 5 sparring scenarios', async () => {
    for (const [id, code] of Object.entries(BLUE_STARTER_CODES)) {
      const role = id.split('-')[1]
      const res = await verifyBotCode(code, { role, team: 'blue' })
      assert.equal(res.ok, true, `${id} failed verification: ${res.problems.join('; ')}`)
      assert.equal(res.results.length, 5, `${id} should run all 5 sparring scenarios`)
    }
    for (let tier = 1; tier <= 5; tier++) {
      const codes = getRivalTierCodes(tier)
      for (const [id, code] of Object.entries(codes)) {
        const role = id.split('-')[1]
        const res = await verifyBotCode(code, { role, team: 'red' })
        assert.equal(res.ok, true, `Tier ${tier} ${id} failed: ${res.problems.join('; ')}`)
      }
    }
  })

  it('verifies bot scripts using all 4 new module actions, portals, and conduits', async () => {
    const modScript = `
      const e = ctx.nearestEnemy();
      if (!e) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Hold');
      if (ctx.self.module === 'cloak' && ctx.self.moduleCd === 0) return ctx.cloak('Stealth');
      if (ctx.self.module === 'mine' && ctx.self.moduleCd === 0) return ctx.dropMine(e.x, e.y, 'Trap');
      if (ctx.self.module === 'turret' && ctx.self.moduleCd === 0) return ctx.deployTurret('Sentry');
      if (ctx.self.module === 'reflect' && ctx.self.moduleCd === 0) return ctx.reflect('Mirror');
      const c = ctx.nearestConduit();
      if (c && c.hasLOS && c.dist <= ctx.self.range && ctx.dist(c, e) < 140) return ctx.fireAt(c.id, 'Zap');
      return e.dist <= ctx.self.range && e.hasLOS ? ctx.fireAt(e.id) : ctx.moveTo(e.x, e.y);
    `
    for (const mod of ['cloak', 'mine', 'turret', 'reflect']) {
      const res = await verifyBotCode(modScript, { role: 'striker', team: 'blue', module: mod })
      assert.equal(res.ok, true, `Module script failed for ${mod}: ${res.problems.join('; ')}`)
    }
  })

  it('rejects broken TypeScript, missing empty-enemy guards, and invalid action kinds', async () => {
    const typeErr = await verifyBotCode('return ctx.nonExistentMethod();', { role: 'vanguard', team: 'blue' })
    assert.equal(typeErr.ok, false)
    assert.ok(typeErr.problems.length > 0)

    const emptyEnemiesCrash = await verifyBotCode('const e = ctx.nearestEnemy(); return ctx.fireAt(e.id);', { role: 'striker', team: 'blue' })
    assert.equal(emptyEnemiesCrash.ok, false, 'Must fail when enemies is empty in scenario 5')
  })

  it('supports ctx.decide() suspension, replay with cached replies, ctx.ping(), and ctx.state persistence', async () => {
    const state = createMatchState({ seed: 99 })
    const bot = state.bots.find((b) => b.id === 'blue-vanguard')
    const script = `
      ctx.state.count = (ctx.state.count || 0) + 1;
      const mode = await ctx.decide('test_key', 'Anchor or push?', ['anchor', 'push'], { tick: ctx.tick });
      ctx.ping('mode_' + mode, ctx.beacon.x, ctx.beacon.y);
      return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Mode: ' + mode);
    `
    const first = await evaluateBot(state, bot, script)
    assert.equal(first.kind, 'ask')
    assert.equal(first.key, 'test_key')
    assert.deepEqual(first.options, ['anchor', 'push'])

    const second = await evaluateBot(state, bot, script, { replies: [{ key: 'test_key', value: 'push' }] })
    assert.equal(second.kind, 'done')
    assert.equal(second.action.kind, 'move')
    assert.equal(second.action.note, 'Mode: push')
    assert.equal(second.state.count, 1)
    assert.equal(second.pings.length, 1)
    assert.equal(second.pings[0].tag, 'mode_push')
  })

  it('exposes ctx.geom (raycast, leadPoint, incomingThreats, coverSpot) and ctx.fireAtPoint inside QuickJS and captures geometric telemetry', async () => {
    const geomScript = `
      const enemy = ctx.nearestEnemy();
      if (!enemy) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Hold');
      const ray = ctx.geom.raycast(ctx.self.x, ctx.self.y, enemy.x, enemy.y);
      const threats = ctx.geom.incomingThreats();
      const spot = ctx.geom.coverSpot(enemy.id);
      const lead = ctx.geom.leadPoint(enemy.id, ctx.self.projSpeed);
      if (threats.length && threats[0].etaTicks <= 8 && threats[0].missDist <= ctx.self.radius + 10) {
        return ctx.moveTo(ctx.self.x + threats[0].dodgeVec.dx * 80, ctx.self.y + threats[0].dodgeVec.dy * 80, 'Dodge');
      }
      if (lead && lead.clearShot && lead.dist <= ctx.self.range + 25) {
        return ctx.fireAtPoint(lead.x, lead.y, 'Lead shot (' + lead.interceptTicks + 't)');
      }
      if (!ray.clear && spot) return ctx.moveTo(spot.x, spot.y, 'Cover');
      return ctx.moveTo(enemy.x, enemy.y, 'Advance');
    `
    // Must pass full TypeScript typecheck + 5 sparring scenarios
    const check = await verifyBotCode(geomScript, { role: 'striker', team: 'blue' })
    assert.equal(check.ok, true, `Geometric script failed verification: ${check.problems.join('; ')}`)

    // Run inside QuickJS on a live match state with a moving enemy and incoming projectile
    const state = createMatchState({ seed: 88 })
    for (const p of state.pillars) p.intact = false
    const viper = state.bots.find((b) => b.id === 'blue-striker')
    const specter = state.bots.find((b) => b.id === 'red-striker')
    viper.x = 260
    viper.y = 300
    specter.x = 460
    specter.y = 300
    specter.vx = 0
    specter.vy = 160

    const res = await evaluateBot(state, viper, geomScript)
    assert.equal(res.kind, 'done')
    assert.equal(res.action.kind, 'firePoint')
    assert.ok(res.action.y > 330, `QuickJS leadPoint led moving target south (y=${res.action.y})`)
    assert.ok(res.geom && res.geom.lead && res.geom.rays.length === 1, 'Captured geometric telemetry from QuickJS')
    assert.equal(res.geom.lead.clearShot, true)
  })

  it('exposes ctx.geom.bankShot, ctx.squad.crossfireAngle, ctx.squad.focusTarget, and ctx.intel.enemyPattern inside QuickJS', async () => {
    const iter4Script = `
      const focus = ctx.squad.focusTarget();
      const target = (focus && ctx.enemies.find((e) => e.id === focus.targetId)) || ctx.nearestEnemy();
      if (!target) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Hold');
      const pat = ctx.intel.enemyPattern(target.id);
      const xf = ctx.squad.crossfireAngle(target.id);
      const bank = ctx.geom.bankShot(target.id);
      if (pat && pat.aggressiveness > 0.7 && target.dist < 160 && ctx.self.secondaryCd === 0) {
        return ctx.emp(target.id, 'Counter-rusher EMP');
      }
      if (bank && bank.supported && bank.directBlocked) {
        return ctx.fireAtPoint(bank.aimX, bank.aimY, 'Trick Bank-Shot (' + bank.surfaceId + ')');
      }
      if (xf && !xf.active && target.shielded > 0) {
        return ctx.moveTo(xf.flankPoint.x, xf.flankPoint.y, 'Opening >75° crossfire');
      }
      return target.dist <= ctx.self.range && target.hasLOS ? ctx.fireAt(target.id, 'Focus lock') : ctx.moveTo(target.x, target.y, 'Advancing');
    `
    const check = await verifyBotCode(iter4Script, { role: 'tactician', team: 'blue' })
    assert.equal(check.ok, true, `Iteration 4 script failed verification: ${check.problems.join('; ')}`)

    // Live QuickJS evaluation with enemy hidden behind pillar -> must choose bankShot firePoint!
    const state = createMatchState({ seed: 121 })
    for (const p of state.pillars) p.intact = false
    state.pillars[0].intact = true
    state.pillars[0].x = 400
    state.pillars[0].y = 85
    state.pillars[0].radius = 28

    const oracle = state.bots.find((b) => b.id === 'blue-tactician')
    const viper = state.bots.find((b) => b.id === 'blue-striker')
    const specter = state.bots.find((b) => b.id === 'red-striker')
    for (const b of state.bots) {
      if (b !== oracle && b !== viper && b !== specter) b.alive = false
    }
    oracle.x = 300
    oracle.y = 85
    viper.x = 500
    viper.y = 240
    specter.x = 500
    specter.y = 85

    const out = await evaluateBot(state, oracle, iter4Script)
    assert.equal(out.kind, 'done')
    assert.equal(out.action.kind, 'firePoint')
    assert.ok(out.action.note.includes('Bank-Shot'), `Expected Bank-Shot action, got: ${out.action.note}`)
    assert.ok(out.geom && out.geom.bankShot && out.geom.crossfire, 'Captured bankShot & crossfire telemetry from QuickJS')
    assert.equal(out.geom.bankShot.surfaceId, 'wall-north')
    assert.ok(out.geom.crossfire.angleDeg > 75)
  })
})

describe('Circuit Arena — Headless Full Match & HTTP Server API', () => {
  it('runs a full headless match to completion with active combat, modules, heatmap, and zero bot runtime errors', async () => {
    const controller = createArenaController({ offline: true, tier: 3, arena: 'volt-foundry', seed: 2026, autoStart: true })
    try {
      let steps = 0
      while (controller.state.phase === 'running' && steps < 1010) {
        await controller.stepOnce()
        steps++
      }
      assert.equal(controller.state.phase, 'ended', 'Match reaches decisive finish')
      assert.ok(['blue', 'red', 'draw'].includes(controller.state.winner))
      const telem = buildTelemetry(controller.state)
      const totalDmg = [...telem.blue, ...telem.red].reduce((s, b) => s + b.damageDealt, 0)
      const totalModUses = [...telem.blue, ...telem.red].reduce((s, b) => s + b.moduleUses, 0)
      assert.ok(totalDmg > 100, `Expected significant combat damage, got ${totalDmg}`)
      assert.ok(totalModUses > 0, `Expected programmatic mech modules to be used during match, got ${totalModUses}`)
      assert.ok(controller.state.heatmap.length > 0, 'Combat heatmap recorded events')
      assert.ok(telem.blueStrategyNotes.length > 0, 'Blue strategy telemetry notes populated for Rival Captain')
      for (const b of [...telem.blue, ...telem.red]) {
        assert.equal(b.errors.length, 0, `Bot ${b.id} had runtime errors: ${b.errors.join(', ')}`)
      }
    } finally {
      await controller.close()
    }
  })

  it('serves static assets and handles all REST endpoints including Loadout Bay, Arena Select, Generative Arena Forge, Coach, Rival Taunts & Rollback', async () => {
    const controller = createArenaController({ offline: true, tier: 2, seed: 555, autoStart: false })
    const server = createArenaServer(controller)
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    const base = `http://127.0.0.1:${port}`

    const get = async (p) => {
      const r = await fetch(base + p)
      return { status: r.status, text: await r.text() }
    }
    const post = async (p, body = {}) => {
      const r = await fetch(base + p, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      return { status: r.status, data: await r.json() }
    }

    try {
      const html = await get('/')
      assert.equal(html.status, 200)
      assert.ok(html.text.includes('CIRCUIT ARENA'))
      assert.ok(html.text.includes('Loadout Bay'))
      assert.ok(html.text.includes('Arena Forge'))
      assert.ok(html.text.includes('btn-showcase'), 'Includes AI vs AI Live Co-Evolution showcase button')
      assert.ok(html.text.includes('insp-code-highlight'), 'Includes TypeScript syntax-highlighted Code Forge overlay')

      const css = await get('/style.css')
      assert.equal(css.status, 200)
      assert.ok(css.text.includes('.ts-api-geom') && css.text.includes('.showcase-btn'))

      const appJs = await get('/app.js')
      assert.equal(appJs.status, 200)
      assert.ok(appJs.text.includes('highlightTs') && appJs.text.includes('toggleLiveShowcase') && appJs.text.includes('BOT_HOTKEY_ORDER'))

      const arenaJs = await get('/arena.js')
      assert.equal(arenaJs.status, 200)
      assert.ok(arenaJs.text.includes('particlePool') && arenaJs.text.includes('_drawBroadcastBanner'))

      const health = JSON.parse((await get('/api/health')).text)
      assert.equal(health.ok, true)
      assert.equal(health.tier, 2)

      const st = JSON.parse((await get('/api/state?sinceFx=0')).text)
      assert.equal(st.bots.length, 6)
      assert.equal(st.arenas.length, 5)
      assert.equal(Object.keys(st.modules).length, 4)

      // Loadout Bay: equip Plasma Mine on Aegis with autoForge
      const loadoutRes = await post('/api/loadout', { botId: 'blue-vanguard', module: 'mine', autoForge: true })
      assert.equal(loadoutRes.status, 200)
      assert.equal(loadoutRes.data.ok, true)
      assert.equal(loadoutRes.data.module, 'mine')
      assert.equal(loadoutRes.data.forged.ok, true)

      // Select built-in arena
      const selArena = await post('/api/arena/select', { arenaId: 'laser-crucible' })
      assert.equal(selArena.status, 200)
      assert.equal(selArena.data.state.arena.id, 'laser-crucible')
      assert.equal(selArena.data.state.hazards.beams.length, 2)

      // Generative Custom Arena Forge
      const forgeArena = await post('/api/arena/forge', {
        concept: 'Twin flanking portals around a central sniper island with sweeping lasers',
      })
      assert.equal(forgeArena.status, 200)
      assert.equal(forgeArena.data.ok, true)
      assert.ok(forgeArena.data.arena.custom)
      assert.ok(forgeArena.data.arena.portalPairs.length >= 1)
      assert.ok(forgeArena.data.arena.beams.length >= 1)

      // Pause / Speed / Mode
      assert.equal((await post('/api/pause', { paused: false })).data.phase, 'running')
      assert.equal((await post('/api/speed', { speed: 2 })).data.speed, 2)
      assert.equal((await post('/api/mode', { mode: 'spectate' })).data.state.mode, 'spectate')

      // Coach Order -> Forge -> Hot-Swap
      const coachRes = await post('/api/coach', { order: 'Viper grab North Overcharge and hunt Cipher' })
      assert.equal(coachRes.status, 200)
      assert.equal(coachRes.data.ok, true)
      assert.ok(coachRes.data.updates.some((u) => u.botId === 'blue-striker' && u.ok && u.version >= 2))

      // Rival AI Co-Evolution + Captain Taunt
      const rivalRes = await post('/api/evolve', { team: 'red' })
      assert.equal(rivalRes.status, 200)
      assert.equal(rivalRes.data.ok, true)
      assert.ok(rivalRes.data.rival.diff.length > 0)
      assert.ok(typeof rivalRes.data.rival.taunt === 'string' && rivalRes.data.rival.taunt.length > 8)

      // Inspect Bot + Manual Reject + Manual Accept + Rollback
      const botBefore = JSON.parse((await get('/api/bot/blue-striker')).text)
      assert.ok(botBefore.version >= 2)
      assert.ok(botBefore.history.length >= 2)
      assert.ok(Array.isArray(botBefore.live.rivalPatterns) && botBefore.live.rivalPatterns.length === 3, 'Inspector returns live rivalPatterns intel')
      assert.ok(Array.isArray(st.crossfires), '/api/state includes active crossfires array')

      const badEdit = await post('/api/bot/blue-striker/code', { code: 'return ctx.brokenMethod();' })
      assert.equal(badEdit.status, 400)
      assert.equal(badEdit.data.ok, false)

      const goodEdit = await post('/api/bot/blue-striker/code', {
        code: `const e = ctx.nearestEnemy();
if (!e) return ctx.moveTo(ctx.beacon.x, ctx.beacon.y, 'Hold');
if (ctx.self.module === 'cloak' && ctx.self.moduleCd === 0) return ctx.cloak('Ambush');
return e.dist <= ctx.self.range && e.hasLOS ? ctx.fireAt(e.id) : ctx.moveTo(e.x, e.y);`,
        note: 'Custom module test routine',
      })
      assert.equal(goodEdit.status, 200)
      assert.equal(goodEdit.data.ok, true)

      const rb = await post('/api/bot/blue-striker/rollback', { version: 1 })
      assert.equal(rb.status, 200)
      assert.equal(rb.data.ok, true)
      assert.equal(rb.data.version, 1)

      // Next round & Start
      const next = await post('/api/next-round', { tier: 3 })
      assert.equal(next.status, 200)
      assert.equal(next.data.tier, 3)
      assert.equal(next.data.round, 2)

      const restarted = await post('/api/start', { tier: 1, resetCodes: true })
      assert.equal(restarted.status, 200)
      assert.equal(restarted.data.tier, 1)
      assert.equal(restarted.data.score.goal, SCORE_GOAL)

      // Live Bot Coding Stream endpoints (createLiveCodingLoop for Blue & Crimson)
      const streamInit = JSON.parse((await get('/api/coding-stream')).text)
      assert.equal(streamInit.ok, true)
      assert.equal(streamInit.autoLiveCoding, true)
      assert.equal(Object.keys(streamInit.loops).length, 6)

      const trigBlue = await post('/api/coding-stream/trigger', {
        botId: 'blue-striker',
        trigger: 'missed_shots',
        reason: 'Test missed shots trigger',
      })
      assert.equal(trigBlue.status, 200)
      assert.equal(trigBlue.data.ok, true)

      const trigRed = await post('/api/coding-stream/trigger', {
        botId: 'red-tactician',
        trigger: 'incoming_hits',
        reason: 'Test incoming hits trigger',
      })
      assert.equal(trigRed.status, 200)
      assert.equal(trigRed.data.ok, true)

      const streamAfter = JSON.parse((await get('/api/coding-stream')).text)
      assert.ok(streamAfter.stream.some((e) => e.botId === 'blue-striker' && e.stage === 'swapped'))
      assert.ok(streamAfter.stream.some((e) => e.botId === 'red-tactician' && e.stage === 'swapped'))
      assert.ok(streamAfter.loops['blue-striker'].acceptedSyntheses >= 1)
      assert.ok(streamAfter.loops['red-tactician'].acceptedSyntheses >= 1)

      const toggleOff = await post('/api/coding-stream/toggle', { enabled: false })
      assert.equal(toggleOff.status, 200)
      assert.equal(toggleOff.data.autoLiveCoding, false)

      const snapWithCoding = JSON.parse((await get('/api/state?sinceFx=0')).text)
      assert.equal(snapWithCoding.liveCoding.enabled, false)
      assert.ok(snapWithCoding.liveCoding.recent.length >= 2)
      assert.ok(snapWithCoding.knowledge && snapWithCoding.knowledge.count >= 2, '/api/state exposes Cross-Round Tactical Playbook')
      assert.ok(streamAfter.knowledge && streamAfter.knowledge.count >= 2, '/api/coding-stream exposes Cross-Round Tactical Playbook')
      assert.ok(!html.text.includes('ctx.geom.bankShot()'), 'Quick coaching chips use plain English instead of raw API calls')
      assert.ok(!html.text.includes('ctx.squad.crossfireAngle('), 'Quick coaching chips use plain English instead of raw API calls')
    } finally {
      server.close()
      await controller.close()
    }
  })

  it('detects live coding triggers (missed shots, incoming hits, portal ambushes, overtime storm) and autonomously hot-swaps scripts via createLiveCodingLoop', async () => {
    const state = createMatchState({ seed: 303, arena: 'warp-nexus' })
    const tracker = {}
    const viper = state.bots.find((b) => b.id === 'blue-striker')
    const bastion = state.bots.find((b) => b.id === 'red-vanguard')
    const specter = state.bots.find((b) => b.id === 'red-striker')

    // Simulate repeated missed shots by Viper, heavy incoming damage on Bastion, and portal ambush by Specter
    viper.stats.shotsFired = 10
    viper.stats.shotsHit = 2
    bastion.stats.damageTaken = 55
    specter.stats.portalWarps = 1
    state.storm.active = true
    state.storm.radius = 240

    const triggers = detectLiveCodingTriggers(state, tracker)
    assert.ok(triggers.some((t) => t.botId === 'blue-striker' && t.trigger === 'missed_shots'), 'Flags repeated missed shots')
    assert.ok(triggers.some((t) => t.botId === 'red-vanguard' && t.trigger === 'incoming_hits'), 'Flags heavy incoming damage')
    assert.ok(triggers.some((t) => t.team === 'blue' && t.trigger === 'portal_ambush'), 'Flags opponent portal ambush')
    assert.ok(triggers.some((t) => t.trigger === 'round_shift'), 'Flags overtime storm round shift')

    // End-to-end autonomous loop execution inside controller
    const controller = createArenaController({ offline: true, tier: 2, seed: 404, autoStart: true, liveCodeCooldownMs: 0 })
    try {
      const res = await controller.triggerLiveCoding(
        'blue-vanguard',
        'High incoming projectile damage detected',
        {
          trigger: 'incoming_hits',
          directive: 'Use ctx.geom.incomingThreats() for perpendicular dodge or frame-perfect reflect, plus ctx.geom.leadPoint + ctx.fireAtPoint.',
        },
        { force: true },
      )
      assert.equal(res.ok, true)
      assert.ok(res.rev.version >= 2)
      assert.ok(res.rev.code.includes('ctx.geom.incomingThreats'))
      assert.ok(res.rev.code.includes('ctx.geom.leadPoint'))
      assert.ok(res.rev.code.includes('ctx.fireAtPoint'))
    } finally {
      await controller.close()
    }
  })
})
