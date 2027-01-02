import test from 'node:test'
import assert from 'node:assert/strict'
import {
  GRID_W,
  GRID_H,
  FLOORS,
  HERO_IDS,
  createDungeon,
  advanceToNextFloor,
  executeHeroAction,
  executeEnemyTurn,
  declarePartySetup,
  detonateKeg,
  tracePrismDeflection,
  applyBranchChoice,
  sanitizeForgedEncounter,
  applyMinibossTraitToEnemy,
  tileAt,
  findElementalClusters,
  findTelegraphShiftOpportunities,
  previewHeroAction,
  computeTacticalPreview,
  buildHeroObservation,
  buildDmObservation,
} from './dungeon.mjs'
import {
  STARTER_GAMBITS,
  STARTER_DM_DOCTRINE,
  installHeroHelpers,
  installDmHelpers,
  verifyGambit,
  verifyDmDoctrine,
  createPartyHarness,
} from './party.mjs'
import { run } from '../routines/sandbox.mjs'
import { createChronicleApp, createAppServer } from './server.mjs'

process.env.CHRONICLE_MODEL = 'off'

test('1. Dungeon generation creates all 5 floors with 11x9 chambers, hazards, shrines, chests, and telegraphs', () => {
  for (let f = 1; f <= 5; f++) {
    const st = createDungeon({ seed: 4180, floor: f })
    assert.equal(st.floor, f)
    assert.equal(st.floorName, FLOORS[f - 1].name)
    assert.equal(st.tiles.length, GRID_W * GRID_H)
    assert.equal(st.heroes.length, 4)
    assert.ok(st.enemies.length >= 4, `Floor ${f} should spawn at least 4 enemies`)
    assert.ok(st.tiles.some((t) => t.kind === 'lava'), `Floor ${f} has lava`)
    assert.ok(st.tiles.some((t) => t.kind === 'acid'), `Floor ${f} has acid`)
    assert.ok(st.tiles.some((t) => t.kind === 'shrine' && t.charges > 0), `Floor ${f} has active shrine`)
    assert.ok(st.tiles.some((t) => t.kind === 'chest' && !t.opened), `Floor ${f} has unopened chest`)
    assert.ok(st.enemies.some((e) => e.intent && e.intent.tiles.length > 0), `Floor ${f} seeds initial enemy telegraphs`)
    if (f === 5) {
      assert.ok(st.enemies.some((e) => e.boss && e.kind === 'chronomancer'), 'Floor 5 includes The Chronomancer boss')
    }
  }
})

test('2. Knockback physics: Shield Bash into lava, pillar crash, unit collision, and telegraph redirection friendly fire', () => {
  const st = createDungeon({ seed: 101, floor: 1 })
  const sera = st.heroes.find((h) => h.id === 'seraphina')
  const enemy = st.enemies[0]

  // Place Seraphina at (4,4), enemy at (5,4), lava at (6,4)
  sera.x = 4
  sera.y = 4
  enemy.x = 5
  enemy.y = 4
  tileAt(st, 5, 4).kind = 'floor'
  tileAt(st, 6, 4).kind = 'lava'
  enemy.intent = {
    sourceId: enemy.id,
    sourceName: enemy.name,
    skill: 'strike',
    damage: 16,
    tiles: [{ x: 4, y: 4 }],
    targetHeroId: 'seraphina',
  }

  const hpBefore = enemy.hp
  const res = executeHeroAction(st, 'seraphina', { kind: 'skill', name: 'shield_bash', targetId: enemy.id })
  assert.equal(res.ok, true)
  assert.equal(enemy.x, 6)
  assert.equal(enemy.y, 4)
  assert.equal(res.knockback.hit, 'lava')
  assert.ok(hpBefore - enemy.hp >= 24, 'Shield Bash + Lava Push should deal heavy combined damage')
  assert.ok(enemy.statuses.burn > 0, 'Lava push inflicts burn')
  assert.equal(st.floorStats.hazardKnockbacks, 1)
  // Telegraph shifted by +1 in x (from (4,4) -> (5,4))!
  assert.deepEqual(enemy.intent.tiles, [{ x: 5, y: 4 }])

  // Test Pillar crash & shatter
  sera.cooldowns.shield_bash = 0
  sera.mana = 45
  const enemy2 = st.enemies[1]
  sera.x = 2
  sera.y = 4
  enemy2.x = 3
  enemy2.y = 4
  tileAt(st, 3, 4).kind = 'floor'
  tileAt(st, 4, 4).kind = 'pillar'
  tileAt(st, 4, 4).hp = 10
  const hp2Before = enemy2.hp
  const res2 = executeHeroAction(st, 'seraphina', { kind: 'skill', name: 'shield_bash', targetId: enemy2.id })
  assert.equal(res2.knockback.hit, 'pillar')
  assert.equal(tileAt(st, 4, 4).kind, 'floor', 'Pillar shatters when HP reaches 0')
  assert.ok(hp2Before - enemy2.hp >= 20, 'Pillar crash deals bonus collision damage')

  // Test Friendly-Fire redirected telegraph!
  const attacker = st.enemies[2]
  const bystander = st.enemies[3]
  attacker.alive = true
  bystander.alive = true
  attacker.x = 8
  attacker.y = 3
  bystander.x = 7
  bystander.y = 3
  tileAt(st, 8, 3).kind = 'floor'
  tileAt(st, 7, 3).kind = 'floor'
  attacker.intent = {
    sourceId: attacker.id,
    sourceName: attacker.name,
    skill: 'strike',
    damage: 18,
    tiles: [{ x: 7, y: 3 }],
    targetHeroId: 'seraphina',
  }
  const bystanderHp = bystander.hp
  executeEnemyTurn(st, attacker.id, { kind: 'guard' })
  assert.ok(bystander.hp < bystanderHp, 'Redirected telegraph damages allied monster (friendly fire!)')
})

test('3. Elemental combos (Frozen+Shatter, Acid+Volley, Lava+Acid Vapor Blast) + Shrine & Relic Chest', () => {
  const st = createDungeon({ seed: 202, floor: 1 })
  const orin = st.heroes.find((h) => h.id === 'orin')
  const kira = st.heroes.find((h) => h.id === 'kira')
  const bram = st.heroes.find((h) => h.id === 'bram')
  const e1 = st.enemies[0]
  const e2 = st.enemies[1]

  // Position cleanly
  orin.x = 3
  orin.y = 4
  kira.x = 2
  kira.y = 4
  bram.x = 3
  bram.y = 5
  e1.x = 6
  e1.y = 4
  e2.x = 6
  e2.y = 5
  tileAt(st, 6, 4).kind = 'floor'
  tileAt(st, 6, 5).kind = 'lava'
  e1.intent = { sourceId: e1.id, sourceName: e1.name, skill: 'strike', damage: 15, tiles: [{ x: 5, y: 4 }] }

  // Orin casts Frost Nova -> freezes e1 & e2 and cancels e1's telegraph!
  const nova = executeHeroAction(st, 'orin', { kind: 'skill', name: 'frost_nova', x: 6, y: 4 })
  assert.equal(nova.ok, true)
  assert.equal(e1.statuses.frozen, 1)
  assert.equal(e1.intent, null, 'Freezing cancels enemy telegraph!')

  // Orin casts Arcane Bolt on frozen e1 -> SHATTER!
  const hpBeforeShatter = e1.hp
  const hpE2BeforeShatter = e2.hp
  const bolt = executeHeroAction(st, 'orin', { kind: 'skill', name: 'arcane_bolt', targetId: e1.id })
  assert.equal(bolt.ok, true)
  assert.equal(st.floorStats.shatterCombos, 1)
  assert.ok(hpBeforeShatter - e1.hp >= 25, 'Shatter deals amplified damage')
  assert.ok(e2.hp < hpE2BeforeShatter, 'Shatter splashes frost shards to adjacent enemy')

  // Bram throws Acid Flask onto lava tile (6,5) -> VAPOR BLAST + Acid Shred!
  const flask = executeHeroAction(st, 'bram', { kind: 'skill', name: 'acid_flask', x: 6, y: 5 })
  assert.equal(flask.ok, true)
  assert.ok(st.floorStats.vaporBlasts >= 1, 'Acid on lava triggers Vapor Blast')
  assert.ok(e2.statuses.acid > 0 || !e2.alive)

  // Ensure e1 is alive with acid for Kira's Corrosive Barrage Volley
  e1.alive = true
  e1.hp = 60
  e1.statuses.acid = 3
  const volley = executeHeroAction(st, 'kira', { kind: 'skill', name: 'volley', x: 6, y: 4 })
  assert.equal(volley.ok, true)
  assert.ok(st.floorStats.corrosiveCombos >= 1, 'Volley on acid enemy triggers Corrosive Barrage')

  // Chest loot & Shrine heal
  kira.x = 8
  kira.y = 1
  const chestRes = executeHeroAction(st, 'kira', { kind: 'open_chest' })
  assert.equal(chestRes.ok, true)
  assert.equal(kira.relics.length, 1, 'Opening chest grants a Relic')

  bram.x = 2
  bram.y = 2
  bram.hp = 40
  const shrineRes = executeHeroAction(st, 'bram', { kind: 'use_shrine' })
  assert.equal(shrineRes.ok, true)
  assert.ok(bram.hp > 40, 'Using shrine restores HP')
})

test('4. Training Arena verifyGambit & verifyDmDoctrine pass all starters and reject broken or non-compliant drafts', async () => {
  for (const heroId of HERO_IDS) {
    const report = await verifyGambit(heroId, STARTER_GAMBITS[heroId])
    assert.equal(report.ok, true, `Starter gambit for ${heroId} failed: ${report.problems.join('; ')}`)
    assert.equal(report.results.length, 5)
  }

  const dmReport = await verifyDmDoctrine(STARTER_DM_DOCTRINE)
  assert.equal(dmReport.ok, true, `Starter DM doctrine failed: ${dmReport.problems.join('; ')}`)
  assert.equal(dmReport.results.length, 4)

  // Invalid TypeScript syntax/type error should fail
  const badType = await verifyGambit('seraphina', 'return ctx.nonExistentMethod();')
  assert.equal(badType.ok, false)
  assert.ok(badType.problems.length > 0)

  // Wrong skill for hero should fail rehearsal
  const wrongSkill = await verifyGambit('seraphina', 'return ctx.skill("frost_nova" as any, { x: 4, y: 4 });')
  assert.equal(wrongSkill.ok, false)

  // Directive-specific behavioral check: Bram ordered to heal below 50% HP, but draft always guards
  const disobedient = await verifyGambit('bram', 'return ctx.guard();', {
    directive: 'Bram: prioritize healing any ally below 50% HP with healing_elixir',
  })
  assert.equal(disobedient.ok, false)
  assert.ok(disobedient.problems.some((p) => p.includes('healing_elixir')))
})

test('5. Native V8 Hero & DM execution, codebase diff & rollback, and full Floor 1 autonomous clear + Floor 2 DM adaptation', async () => {
  const app = createChronicleApp({ seed: 4180, floor: 1 })

  // Edit Seraphina's code manually -> verify diff & version bump -> rollback
  const v1Code = app.getHeroDetail('seraphina').gambit.code
  const v2Code = '// Custom Paladin doctrine\n' + v1Code
  const up = await app.updateHeroCode('seraphina', { code: v2Code, note: 'Added header comment' })
  assert.equal(up.ok, true)
  assert.equal(up.revision.version, 2)
  assert.ok(up.diff.some((d) => d.kind === 'add' && d.line.includes('Custom Paladin doctrine')))

  const rb = app.rollbackHero('seraphina')
  assert.equal(rb.ok, true)
  assert.equal(rb.revision.version, 1)

  // Step autonomously until Floor 1 clears (or up to 140 unit turns)
  let steps = 0
  let sawDecision = false
  while (app.snapshot().status === 'playing' && steps < 140) {
    await app.step({ count: 1 })
    steps++
    if (app.snapshot().heroes.some((h) => h.lastDecision)) sawDecision = true
  }
  const clearedSnap = app.snapshot()
  assert.equal(clearedSnap.status, 'floor_clear', `Expected Floor 1 to clear autonomously (got ${clearedSnap.status} after ${steps} turns)`)
  assert.equal(sawDecision, true, 'At least one hero triggered ctx.decide() during combat')
  assert.ok(clearedSnap.runStats.totalDamage > 150)

  // Descend to Floor 2 and verify Evolving Dungeon Master rewrites its Monster AI Doctrine!
  const next = await app.nextFloor({ adapt: true })
  assert.equal(next.ok, true)
  assert.equal(next.state.floor, 2)
  assert.equal(next.state.floorName, "Alchemist's Cistern")
  assert.equal(next.state.dm.version, 2)
  assert.ok(next.state.dm.diff.some((d) => d.kind === 'add'))

  await app.close()
})

test('6. HTTP Server REST API end-to-end (health, state, step, auto, override, order, hero code/rollback, next-floor, new, static UI)', async () => {
  const server = createAppServer({ seed: 4180, floor: 1 })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  const jget = async (p) => (await fetch(base + p)).json()
  const jpost = async (p, body = {}) =>
    (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()

  try {
    const health = await jget('/api/health')
    assert.equal(health.ok, true)
    assert.equal(health.game, 'chronicle-forge')

    const html = await (await fetch(base + '/')).text()
    assert.ok(html.includes('CHRONICLE FORGE'))

    const st0 = await jget('/api/state')
    assert.equal(st0.floor, 1)
    assert.equal(st0.activeActorId, 'seraphina')

    // Manual override on Seraphina's turn
    const ov = await jpost('/api/override', { heroId: 'seraphina', action: { kind: 'guard' } })
    assert.equal(ov.ok, true)
    assert.equal(ov.state.activeActorId, 'orin')

    // Autonomous step for Orin
    const st1 = await jpost('/api/step', { count: 1 })
    assert.equal(st1.ok, true)
    assert.equal(st1.actorId, 'orin')

    // Toggle Auto-Run on and off
    const autoOn = await jpost('/api/auto', { running: true, delayMs: 600 })
    assert.equal(autoOn.autoRunning, true)
    const autoOff = await jpost('/api/auto', { running: false })
    assert.equal(autoOff.autoRunning, false)

    // Campfire order -> rewrites & rehearses Bram's Gambit
    const ord = await jpost('/api/order', {
      heroId: 'bram',
      order: 'Bram: prioritize healing any ally below 60% HP with healing_elixir before acid',
    })
    assert.equal(ord.ok, true)
    assert.equal(ord.results[0].heroId, 'bram')
    assert.equal(ord.results[0].revision.version, 2)

    // Hero detail + code edit + rollback
    const bramDetail = await jget('/api/hero/bram')
    assert.equal(bramDetail.gambit.version, 2)
    const badEdit = await jpost('/api/hero/bram/code', { code: 'return ctx.badCall();' })
    assert.equal(badEdit.ok, false)
    assert.ok(badEdit.problems.length > 0)

    const rb = await jpost('/api/hero/bram/rollback', {})
    assert.equal(rb.ok, true)
    assert.equal(rb.revision.version, 1)

    // Next floor + New run
    const nf = await jpost('/api/next-floor', { adapt: true })
    assert.equal(nf.ok, true)
    assert.equal(nf.state.floor, 2)

    const nr = await jpost('/api/new', { seed: 9999, floor: 1 })
    assert.equal(nr.ok, true)
    assert.equal(nr.state.floor, 1)
    assert.equal(nr.state.seed, 9999)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('7. Elemental Interaction Matrix: Chain Electroshock (water), Raging Inferno (oil), Frictionless Skid (ice 2x), and Brittle Crystal (acid+frost +50% crit)', () => {
  // 7A. Water + Arcane/Lightning -> Chain Electroshock across all connected wet tiles!
  const st = createDungeon({ seed: 701, floor: 1 })
  const orin = st.heroes.find((h) => h.id === 'orin')
  const e1 = st.enemies[0]
  const e2 = st.enemies[1]
  orin.x = 3
  orin.y = 3
  // Create a 3-tile connected water pool at (6,3)-(7,3)-(8,3)
  tileAt(st, 6, 3).kind = 'water'
  tileAt(st, 7, 3).kind = 'water'
  tileAt(st, 8, 3).kind = 'water'
  e1.x = 6
  e1.y = 3
  e2.x = 8
  e2.y = 3
  const e2HpBefore = e2.hp
  const boltRes = executeHeroAction(st, 'orin', { kind: 'skill', name: 'arcane_bolt', targetId: e1.id })
  assert.equal(boltRes.ok, true)
  assert.equal(boltRes.chainShock.triggered, true)
  assert.ok(boltRes.chainShock.tiles.length >= 3, 'Connected water tiles flood-filled')
  assert.ok(e2.hp < e2HpBefore, 'Chain Electroshock leaps across water pool to shock distant enemy!')
  assert.ok(e2.statuses.shocked > 0, 'Electroshock applies shocked status')
  assert.ok(st.floorStats.chainElectroshocks >= 1)
  assert.ok(st.fx.some((f) => f.kind === 'chain_lightning'))

  // 7B. Oil + Fire/Lava -> Raging Inferno igniting entire connected oil slick!
  const st2 = createDungeon({ seed: 702, floor: 1 })
  const bram = st2.heroes.find((h) => h.id === 'bram')
  bram.unlockedSkills.push('alchemist_fire')
  bram.x = 3
  bram.y = 5
  tileAt(st2, 5, 5).kind = 'oil'
  tileAt(st2, 6, 5).kind = 'oil'
  tileAt(st2, 7, 5).kind = 'oil'
  const o1 = st2.enemies[0]
  const o2 = st2.enemies[1]
  o1.x = 5
  o1.y = 5
  o2.x = 7
  o2.y = 5
  const o2HpBefore = o2.hp
  const fireRes = executeHeroAction(st2, 'bram', { kind: 'skill', name: 'alchemist_fire', x: 5, y: 5 })
  assert.equal(fireRes.ok, true)
  assert.equal(fireRes.ignited, true)
  assert.equal(tileAt(st2, 5, 5).kind, 'lava', 'Oil slick transforms into blazing lava')
  assert.equal(tileAt(st2, 7, 5).kind, 'lava', 'Entire connected oil slick ignites')
  assert.ok(o2.hp < o2HpBefore, 'Enemy at far end of oil slick takes Raging Inferno damage')
  assert.ok(o2.statuses.burn > 0)
  assert.ok(st2.floorStats.ragingInfernos >= 1)
  assert.ok(st2.fx.some((f) => f.kind === 'inferno'))

  // 7C. Ice + Knockback -> Frictionless Skid sliding all the way into wall/pillar for DOUBLE impact!
  const st3 = createDungeon({ seed: 703, floor: 1 })
  const sera = st3.heroes.find((h) => h.id === 'seraphina')
  const skidEnemy = st3.enemies[0]
  sera.x = 2
  sera.y = 4
  skidEnemy.x = 3
  skidEnemy.y = 4
  skidEnemy.hp = 90
  skidEnemy.maxHp = 90
  // Clear row y=4 with ice at (4,4), floor at (5,4), (6,4), pillar at (7,4) — distance 4 tiles (> normal 2-tile knockback!)
  for (let x = 3; x <= 6; x++) tileAt(st3, x, 4).kind = x === 4 ? 'ice' : 'floor'
  tileAt(st3, 7, 4).kind = 'pillar'
  tileAt(st3, 7, 4).hp = 20
  for (const u of [...st3.heroes, ...st3.enemies]) {
    if (u.id !== sera.id && u.id !== skidEnemy.id && u.y === 4) u.y = 2
  }
  const hpBeforeSkid = skidEnemy.hp
  const bashRes = executeHeroAction(st3, 'seraphina', { kind: 'skill', name: 'shield_bash', targetId: skidEnemy.id })
  assert.equal(bashRes.ok, true)
  assert.equal(bashRes.knockback.skid, true, 'Ice triggers Frictionless Skid')
  assert.equal(skidEnemy.x, 6, 'Enemy slid 3 full tiles all the way until colliding with pillar at x=7')
  assert.equal(bashRes.knockback.hit, 'pillar')
  assert.equal(tileAt(st3, 7, 4).kind, 'floor', 'Double-impact skid shatters full-HP pillar')
  // Bash (~15-armor=11) + Double Pillar Impact (20) >= 30 total damage!
  assert.ok(hpBeforeSkid - skidEnemy.hp >= 30, `Expected double impact skid damage >= 30, got ${hpBeforeSkid - skidEnemy.hp}`)
  assert.ok(st3.floorStats.iceSkids >= 1)
  assert.ok(st3.fx.some((f) => f.kind === 'ice_skid'))

  // 7D. Acid + Frost -> Brittle Crystal (+50% crit damage!)
  const st4 = createDungeon({ seed: 704, floor: 1 })
  const orin4 = st4.heroes.find((h) => h.id === 'orin')
  const kira4 = st4.heroes.find((h) => h.id === 'kira')
  const target4 = st4.enemies[0]
  orin4.x = 3
  orin4.y = 4
  kira4.x = 2
  kira4.y = 4
  target4.x = 6
  target4.y = 4
  target4.hp = 120
  target4.maxHp = 120
  target4.armor = 0
  target4.statuses.acid = 3
  const novaRes = executeHeroAction(st4, 'orin', { kind: 'skill', name: 'frost_nova', x: 6, y: 4 })
  assert.equal(novaRes.ok, true)
  assert.equal(novaRes.brittleCount, 1)
  assert.equal(target4.statuses.brittle, 2, 'Acid + Frost crystallizes target into Brittle Crystal')
  assert.ok(st4.floorStats.brittleCrystals >= 1)
  // Follow-up hit from Kira consumes Brittle Crystal for +50% crit damage!
  delete target4.statuses.frozen
  delete target4.statuses.acid
  target4.lastSetupBy = null
  const hpBeforeCrit = target4.hp
  executeHeroAction(st4, 'kira', { kind: 'attack', targetId: target4.id })
  const critDealt = hpBeforeCrit - target4.hp
  assert.equal(critDealt, Math.round(kira4.attackPower * 1.5), 'Brittle Crystal deals exact +50% crit damage')
  assert.equal(target4.statuses.brittle, undefined, 'Brittle Crystal consumed on crit')
})

test('8. Hero Synergy Bonds, Stackable Bond Perks, Combo Counter, and Custom Hero Banter', () => {
  const st = createDungeon({ seed: 801, floor: 1 })
  const orin = st.heroes.find((h) => h.id === 'orin')
  const kira = st.heroes.find((h) => h.id === 'kira')
  const sera = st.heroes.find((h) => h.id === 'seraphina')
  const bram = st.heroes.find((h) => h.id === 'bram')
  const e1 = st.enemies[0]
  const e2 = st.enemies[1]

  orin.x = 3
  orin.y = 4
  kira.x = 2
  kira.y = 4
  e1.x = 6
  e1.y = 4
  e1.hp = 180
  e1.maxHp = 180

  // Orin freezes -> Kira shatters => triggers "Frost & Feather" Bond Level 1!
  executeHeroAction(st, 'orin', { kind: 'skill', name: 'frost_nova', x: 6, y: 4 })
  executeHeroAction(st, 'kira', { kind: 'skill', name: 'piercing_arrow', targetId: e1.id })
  assert.equal(st.bonds.orin_kira.count, 1)
  assert.equal(st.bonds.orin_kira.level, 1)
  assert.equal(st.bonds.orin_kira.bonusDamage, 4)
  assert.ok(st.comboCounter >= 1)
  assert.ok(st.banter.some((b) => b.bondId === 'orin_kira'), 'Custom Frost & Feather hero banter emitted')
  assert.ok(st.fx.some((f) => f.kind === 'bond_combo'))

  // Level up Frost & Feather to Level 2 (count >= 3) -> grants +8 dmg & +4 Mana!
  orin.cooldowns = {}
  kira.cooldowns = {}
  orin.mana = 40
  kira.mana = 30
  executeHeroAction(st, 'orin', { kind: 'skill', name: 'frost_nova', x: 6, y: 4 })
  executeHeroAction(st, 'kira', { kind: 'attack', targetId: e1.id })
  orin.cooldowns = {}
  executeHeroAction(st, 'orin', { kind: 'skill', name: 'frost_nova', x: 6, y: 4 })
  const manaBeforeBond2 = kira.mana
  executeHeroAction(st, 'kira', { kind: 'attack', targetId: e1.id })
  assert.equal(st.bonds.orin_kira.count, 3)
  assert.equal(st.bonds.orin_kira.level, 2)
  assert.equal(st.bonds.orin_kira.bonusDamage, 8)
  assert.ok(kira.mana > manaBeforeBond2, 'Bond Level 2 Resonance restores Mana to bonded heroes')

  // Seraphina bashes -> Bram acid-combos => triggers "Iron & Vitriol" Bond!
  sera.x = 4
  sera.y = 6
  bram.x = 3
  bram.y = 6
  e2.x = 5
  e2.y = 6
  e2.hp = 140
  e2.maxHp = 140
  tileAt(st, 6, 6).kind = 'floor'
  tileAt(st, 7, 6).kind = 'floor'
  executeHeroAction(st, 'seraphina', { kind: 'skill', name: 'shield_bash', targetId: e2.id })
  executeHeroAction(st, 'bram', { kind: 'skill', name: 'acid_flask', x: e2.x, y: e2.y })
  assert.equal(st.bonds.seraphina_bram.count, 1)
  assert.equal(st.bonds.seraphina_bram.level, 1)
  assert.ok(st.banter.some((b) => b.bondId === 'seraphina_bram'))
})

test('9. Generative Encounter Forge validation, Between-Floor Branching Chambers, Arcane Library unlocks, and HTTP /api/branch/choose + /api/relic/forge', async () => {
  // 9A. Strict sanitization clamps extreme or malformed Tinker outputs
  const clamped = sanitizeForgedEncounter(
    {
      relic: {
        id: 'OP!! Relic',
        name: 'Godslayer Infinite Orb',
        targetHero: 'unknown_hero',
        statBonus: { maxHp: 9999, armor: 50, attackPower: -10, skillPower: 100, moveRange: 9, comboBonus: 999 },
      },
      minibossTrait: {
        name: 'Impossible Boss',
        mechanic: 'invalid_mech',
        bonusHp: 5000,
        bonusArmor: 99,
        bonusAttack: 999,
      },
    },
    3,
    [],
  )
  assert.ok(HERO_IDS.includes(clamped.relic.targetHero))
  assert.ok(clamped.relic.statBonus.maxHp <= 22)
  assert.ok(clamped.relic.statBonus.armor <= 2)
  assert.ok(clamped.relic.statBonus.attackPower >= 0)
  assert.ok(clamped.relic.statBonus.skillPower <= 6)
  assert.ok(clamped.relic.statBonus.moveRange <= 1)
  assert.ok(clamped.relic.statBonus.comboBonus <= 8)
  assert.ok(clamped.minibossTrait.bonusHp <= 36)
  assert.ok(clamped.minibossTrait.bonusArmor <= 2)
  assert.ok(clamped.minibossTrait.bonusAttack <= 5)

  // 9B. Miniboss trait combat mechanics (thorns + blink_evade)
  const stTrait = createDungeon({ seed: 901, floor: 2 })
  const seraT = stTrait.heroes.find((h) => h.id === 'seraphina')
  const elite = stTrait.enemies[0]
  applyMinibossTraitToEnemy(elite, {
    id: 'spiked_test',
    name: 'Spiked Bulwark',
    description: 'Reflects melee thorns',
    counterReason: 'Counters Seraphina',
    bonusHp: 20,
    bonusArmor: 1,
    bonusAttack: 2,
    mechanic: 'thorns',
  })
  seraT.x = 5
  seraT.y = 2
  elite.x = 6
  elite.y = 2
  const seraHpBefore = seraT.hp
  executeHeroAction(stTrait, 'seraphina', { kind: 'attack', targetId: elite.id })
  assert.ok(seraT.hp < seraHpBefore, 'Thorns Miniboss Trait reflects melee damage to attacker')

  // 9C. HTTP /api/relic/forge and /api/branch/choose across all 4 chamber archetypes
  const server = createAppServer({ seed: 902, floor: 1 })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`
  const jpost = async (p, body = {}) =>
    (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()

  try {
    const forged = await jpost('/api/relic/forge', {})
    assert.equal(forged.ok, true)
    assert.ok(forged.forge.relic.name.length > 0)
    assert.ok(forged.forge.minibossTrait.mechanic.length > 0)

    // Arcane Library unlocks a new programmable Gambit skill (Orin -> chain_lightning)
    const lib = await jpost('/api/branch/choose', { branchId: 'arcane_library', heroId: 'orin' })
    assert.equal(lib.ok, true)
    const orinAfter = lib.state.heroes.find((h) => h.id === 'orin')
    assert.ok(orinAfter.unlockedSkills.includes('chain_lightning'))

    // Verify a Gambit using the newly unlocked skill passes Training Arena TypeScript + Native V8!
    const unlockedGambit = `
const e = ctx.nearestEnemy();
if (e && ctx.dist(ctx.self, e) <= 5 && ctx.canUse('chain_lightning')) return ctx.skill('chain_lightning', e.id);
if (e && ctx.dist(ctx.self, e) <= 5 && ctx.canUse('arcane_bolt')) return ctx.skill('arcane_bolt', e.id);
return ctx.guard();`
    const rep = await verifyGambit('orin', unlockedGambit)
    assert.equal(rep.ok, true, `Gambit with unlocked chain_lightning should verify cleanly: ${rep.problems.join('; ')}`)

    // Cursed Forge upgrades Seraphina's skill
    const cf = await jpost('/api/branch/choose', { branchId: 'cursed_forge', heroId: 'seraphina' })
    assert.equal(cf.ok, true)
    assert.ok(cf.state.heroes.find((h) => h.id === 'seraphina').upgradedSkills.length >= 1)

    // Wandering Relic Peddler grants the forged relic to Kira
    const ped = await jpost('/api/branch/choose', { branchId: 'relic_peddler', heroId: 'kira' })
    assert.equal(ped.ok, true)
    assert.ok(ped.state.heroes.find((h) => h.id === 'kira').relics.includes(forged.forge.relic.id))

    // Elite Ambush arms next floor with Elite Miniboss + bonus Rare Relic Chest
    const amb = await jpost('/api/branch/choose', { branchId: 'elite_ambush' })
    assert.equal(amb.ok, true)
    const nf = await jpost('/api/next-floor', { adapt: true })
    assert.equal(nf.ok, true)
    assert.ok(nf.state.enemies.some((e) => e.elite && e.trait), 'Elite Ambush spawns traited Elite on next floor')
    assert.ok(nf.state.tiles.filter((t) => t.kind === 'chest' && !t.opened).length >= 2, 'Elite Ambush adds bonus Rare Relic Chest')
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('10. Floor 5 Chronomancer Mid-Battle Phase-2 Chrono-Shift spawns time_rift tiles and live-rewrites Monster Gambit', async () => {
  const app = createChronicleApp({ seed: 5555, floor: 5 })
  const { state } = app._internal()
  const boss = state.enemies.find((e) => e.kind === 'chronomancer')
  const sera = state.heroes.find((h) => h.id === 'seraphina')
  assert.ok(boss, 'Floor 5 has The Chronomancer')
  assert.equal(boss.phase, 1)
  assert.equal(app.snapshot().dm.version, 1)

  // Position Seraphina adjacent to Chronomancer and bring boss right near 50% threshold
  sera.x = boss.x - 1
  sera.y = boss.y
  boss.hp = Math.floor(boss.maxHp * 0.5) + 5

  // Execute manual attack dropping Chronomancer below 50% HP!
  const ov = await app.overrideHeroTurn({ heroId: 'seraphina', action: { kind: 'attack', targetId: boss.id } })
  assert.equal(ov.ok, true)
  const snap = ov.state
  const bossAfter = snap.enemies.find((e) => e.kind === 'chronomancer')
  assert.equal(bossAfter.phase, 2, 'Chronomancer enters Phase 2')
  assert.equal(snap.chronoShiftTriggered, true)
  assert.ok(bossAfter.statuses.shield >= 25, 'Chronomancer gains temporal Phase-2 shield')
  assert.ok(snap.tiles.filter((t) => t.kind === 'time_rift').length >= 3, 'Chrono-Shift spawns time_rift tiles on the board')
  assert.ok(snap.fx.some((f) => f.kind === 'chrono_shift'), 'Chrono-Shift emits dramatic VFX')
  assert.equal(snap.dm.version, 2, 'Chrono-Shift live-rewrites the Dungeon Master Phase-2 Gambit!')
  assert.ok(snap.dm.doctrineTitle.toLowerCase().includes('phase') || snap.dm.code.toLowerCase().includes('phase-2'))

  await app.close()
})

test('11. ctx.sim.previewAction() / simulate() exact 1-ply forward model inside Native V8 & host parity (Ice Skid, Chain Shock, Inferno, Friendly Fire)', async () => {
  // 11A. Ice Skid + Pillar Slam + Friendly-Fire Telegraph Shift preview inside Native V8!
  const st = createDungeon({ seed: 1101, floor: 1 })
  const sera = st.heroes.find((h) => h.id === 'seraphina')
  const e1 = st.enemies[0]
  const e2 = st.enemies[1]
  // Move other units out of row 4
  for (const u of [...st.heroes, ...st.enemies]) {
    if (u.id !== sera.id && u.id !== e1.id && u.id !== e2.id && u.y === 4) u.y = 2
  }
  sera.x = 2
  sera.y = 4
  e1.x = 3
  e1.y = 4
  e1.hp = 90
  e1.maxHp = 90
  e2.x = 5
  e2.y = 3
  for (let x = 3; x <= 6; x++) tileAt(st, x, 4).kind = x === 4 ? 'ice' : 'floor'
  tileAt(st, 7, 4).kind = 'pillar'
  tileAt(st, 7, 4).hp = 20
  // e1 telegraphs (2,3); pushing e1 from x=3 -> x=6 (+3 dx) shifts telegraph onto e2 at (5,3) for Friendly Fire!
  e1.intent = {
    sourceId: e1.id,
    sourceName: e1.name,
    skill: 'strike',
    damage: 18,
    tiles: [{ x: 2, y: 3 }],
    targetHeroId: 'orin',
  }

  const hostPrev = previewHeroAction(st, 'seraphina', { kind: 'skill', name: 'shield_bash', targetId: e1.id })
  assert.equal(hostPrev.legal, true)
  assert.ok(hostPrev.totalDamage >= 30, `Host preview expects double-impact Ice Skid >= 30 dmg, got ${hostPrev.totalDamage}`)
  assert.ok(hostPrev.reactionsTriggered.includes('ICE_SKID'))
  assert.ok(hostPrev.hazardsHit.includes('pillar'))
  assert.equal(hostPrev.telegraphsShifted, 1)
  assert.equal(hostPrev.friendlyFireHits, 1, 'Host preview detects shifted telegraph hitting allied monster e2!')
  assert.ok(hostPrev.skidPath.length >= 4, 'skidPath traces full ice-skid trajectory')

  // Run identical preview inside Native V8 sandbox via ctx.sim.previewAction & ctx.sim.simulate!
  const obs = buildHeroObservation(st, 'seraphina')
  const qjsRes = await run(
    `const act = ctx.skill('shield_bash', '${e1.id}');
     const p1 = ctx.sim.previewAction(act);
     const p2 = ctx.sim.simulate(act);
     const cands = ctx.sim.legalActions();
     return { p1, p2, candCount: cands.length };`,
    structuredClone(obs),
    { install: installHeroHelpers, name: 'decideTurn', steps: 2500 },
  )
  assert.equal(qjsRes.kind, 'done')
  assert.equal(qjsRes.value.p1.legal, true)
  assert.equal(qjsRes.value.p1.totalDamage, hostPrev.totalDamage, 'Native V8 previewAction matches host damage exactly!')
  assert.equal(qjsRes.value.p1.friendlyFireHits, 1)
  assert.equal(qjsRes.value.p1.telegraphsShifted, 1)
  assert.ok(qjsRes.value.p1.reactionsTriggered.includes('ICE_SKID'))
  assert.ok(qjsRes.value.p1.hazardsHit.includes('pillar'))
  assert.deepEqual(qjsRes.value.p2.totalDamage, qjsRes.value.p1.totalDamage, 'ctx.sim.simulate is an exact alias of previewAction')
  assert.ok(qjsRes.value.candCount >= 3, 'ctx.sim.legalActions enumerates candidate actions')

  // 11B. Water Chain Electroshock preview inside Native V8!
  const st2 = createDungeon({ seed: 1102, floor: 1 })
  const orin = st2.heroes.find((h) => h.id === 'orin')
  orin.x = 3
  orin.y = 3
  tileAt(st2, 6, 3).kind = 'water'
  tileAt(st2, 7, 3).kind = 'water'
  tileAt(st2, 8, 3).kind = 'water'
  st2.enemies[0].x = 6
  st2.enemies[0].y = 3
  st2.enemies[1].x = 8
  st2.enemies[1].y = 3
  const obsOrin = buildHeroObservation(st2, 'orin')
  const shockOut = await run(
    `return ctx.sim.previewAction(ctx.skill('arcane_bolt', '${st2.enemies[0].id}'));`,
    structuredClone(obsOrin),
    { install: installHeroHelpers, name: 'decideTurn', steps: 2500 },
  )
  assert.equal(shockOut.kind, 'done')
  assert.ok(shockOut.value.reactionsTriggered.includes('CHAIN_SHOCK'))
  assert.ok(shockOut.value.chainTiles.length >= 3, 'Chain Shock preview reports connected wet tiles')
  assert.ok(shockOut.value.totalDamage >= 40, 'Chain Shock preview sums direct bolt + shock across both wet enemies')
})

test('12. ctx.reactions.clusters() enumerates connected water/oil/ice/acid clusters with enemiesInside and enemiesOnePushAway (Hero & DM)', async () => {
  const st = createDungeon({ seed: 1201, floor: 1 })
  // Place clear water cluster at (6,3)-(7,3) with e0 inside and e1 1 tile away at (5,3) pushable from (4,3)
  for (let y = 1; y < GRID_H - 1; y++) {
    for (let x = 1; x < GRID_W - 1; x++) tileAt(st, x, y).kind = 'floor'
  }
  tileAt(st, 6, 3).kind = 'water'
  tileAt(st, 7, 3).kind = 'water'
  tileAt(st, 6, 6).kind = 'oil'
  tileAt(st, 7, 6).kind = 'oil'
  tileAt(st, 4, 5).kind = 'ice'
  tileAt(st, 8, 5).kind = 'acid'

  st.enemies[0].x = 7
  st.enemies[0].y = 3 // inside water at (7,3), leaving (6,3) open!
  st.enemies[1].x = 5
  st.enemies[1].y = 3 // 1 push right into open water tile (6,3)!
  st.enemies[2].x = 6
  st.enemies[2].y = 6 // inside oil!
  st.enemies[3].x = 8
  st.enemies[3].y = 5 // inside acid!

  const hostClusters = findElementalClusters(st)
  const wCluster = hostClusters.find((c) => c.kind === 'water')
  assert.ok(wCluster, 'Detected connected water cluster')
  assert.equal(wCluster.size, 2)
  assert.equal(wCluster.enemiesInside.length, 1)
  assert.equal(wCluster.enemiesInside[0].id, st.enemies[0].id)
  assert.ok(
    wCluster.enemiesOnePushAway.some((p) => p.enemyId === st.enemies[1].id && p.pushFrom.x === 4 && p.pushFrom.y === 3),
    'Detected enemy 1 push away from water cluster with exact pushFrom coordinate',
  )

  // Verify inside Hero Native V8 sandbox
  const heroOut = await run(
    `return ctx.reactions.clusters();`,
    structuredClone(buildHeroObservation(st, 'orin')),
    { install: installHeroHelpers, name: 'decideTurn', steps: 2500 },
  )
  assert.equal(heroOut.kind, 'done')
  assert.equal(heroOut.value.length, 4, 'All 4 elemental cluster types (water, oil, ice, acid) enumerated in Native V8')
  const qWater = heroOut.value.find((c) => c.kind === 'water')
  assert.equal(qWater.enemiesInside.length, 1)
  assert.ok(qWater.enemiesOnePushAway.some((p) => p.enemyId === st.enemies[1].id))

  // Verify inside DM Native V8 sandbox (ctx.reactions.clusters + ctx.sim.previewAction)
  const dmOut = await run(
    `const clusters = ctx.reactions.clusters();
     const h = ctx.nearestHero();
     const prev = ctx.sim.previewAction(ctx.telegraph('strike', h.id));
     return { clusterCount: clusters.length, endsOnElement: prev.endsOnElement, legal: prev.legal };`,
    structuredClone(buildDmObservation(st, st.enemies[0].id)),
    { install: installDmHelpers, name: 'decideMonster', steps: 2500 },
  )
  assert.equal(dmOut.kind, 'done')
  assert.equal(dmOut.value.clusterCount, 4)
  assert.equal(dmOut.value.endsOnElement, 'water')
  assert.equal(dmOut.value.legal, true)
})

test('13. ctx.telegraphs.shiftOpportunities() solves friendly-fire & ally-clearing knockback vectors and verifies in Training Arena', async () => {
  const st = createDungeon({ seed: 1301, floor: 1 })
  for (let y = 1; y < GRID_H - 1; y++) {
    for (let x = 1; x < GRID_W - 1; x++) tileAt(st, x, y).kind = 'floor'
  }
  const sera = st.heroes.find((h) => h.id === 'seraphina')
  const orin = st.heroes.find((h) => h.id === 'orin')
  const e1 = st.enemies[0]
  const e2 = st.enemies[1]
  // Seraphina at (4,4), e1 at (5,4) telegraphing Orin at (4,3), e2 at (6,3).
  // Pushing e1 east (+2 x -> (7,4)) shifts telegraph (4,3) -> (6,3), simultaneously CLEARING Orin AND hitting e2 with Friendly Fire!
  sera.x = 4
  sera.y = 4
  orin.x = 4
  orin.y = 3
  e1.x = 5
  e1.y = 4
  e2.x = 6
  e2.y = 3
  st.enemies[2].x = 9
  st.enemies[2].y = 7
  st.enemies[3].x = 9
  st.enemies[3].y = 6
  e1.intent = {
    sourceId: e1.id,
    sourceName: e1.name,
    skill: 'strike',
    damage: 20,
    tiles: [{ x: 4, y: 3 }],
    targetHeroId: 'orin',
  }

  const hostOps = findTelegraphShiftOpportunities(st, 'seraphina')
  const bestOp = hostOps.find((o) => o.enemyId === e1.id && o.dx === 1 && o.dy === 0)
  assert.ok(bestOp, 'Host shiftOpportunities found east knockback vector')
  assert.equal(bestOp.canExecuteNow, true)
  assert.ok(bestOp.friendlyFireTargets.some((t) => t.id === e2.id), 'Vector redirects telegraph onto enemy e2 (Friendly Fire!)')
  assert.ok(bestOp.alliesCleared.some((a) => a.id === 'orin'), 'Vector clears endangered ally Orin!')

  // Verify inside Native V8 + typecheck + Training Arena verification of a beam-search Gambit using all 3 Iteration 3 APIs!
  const beamSearchGambit = `
if (!ctx.enemies.length) return ctx.guard();
const shift = ctx.telegraphs.shiftOpportunities().find((o) => o.canExecuteNow && (o.friendlyFireTargets.length > 0 || o.alliesCleared.length > 0));
if (shift) return ctx.skill('shield_bash', shift.enemyId);
const activeClusters = ctx.reactions.clusters().filter((c) => c.enemiesInside.length > 0);
let best = ctx.guard();
let bestScore = -1e9;
for (const act of ctx.sim.legalActions()) {
  const p = ctx.sim.previewAction(act);
  if (!p.legal) continue;
  const score = p.totalDamage * 1.4 + p.kills * 45 + p.friendlyFireHits * 50 + p.reactionsTriggered.length * 35 + (activeClusters.length ? p.hazardsHit.length * 15 : 0) - p.selfDangerAfter * 1.5;
  if (score > bestScore) { bestScore = score; best = act; }
}
return best;`

  const qjsPick = await run(beamSearchGambit, structuredClone(buildHeroObservation(st, 'seraphina')), {
    install: installHeroHelpers,
    name: 'decideTurn',
    steps: 2500,
  })
  assert.equal(qjsPick.kind, 'done')
  assert.deepEqual(qjsPick.value, { kind: 'skill', name: 'shield_bash', targetId: e1.id })

  const verified = await verifyGambit('seraphina', beamSearchGambit)
  assert.equal(verified.ok, true, `Beam-search Gambit using sim/reactions/telegraphs should verify cleanly: ${verified.problems.join('; ')}`)

  const preview = computeTacticalPreview(st, 'seraphina')
  assert.equal(preview.heroId, 'seraphina')
  assert.ok(preview.bestPreview.friendlyFireHits >= 1)
})

test('14. Continuous Autonomous Gambit Code-Writing Loop (createLiveCodingLoop) for all 4 heroes + DM & /api/coding-stream', async () => {
  const server = createAppServer({ seed: 1401, floor: 1, liveCodingCooldownMs: 10 })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`
  const jget = async (p) => (await fetch(base + p)).json()
  const jpost = async (p, body = {}) =>
    (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()

  try {
    // 14A. /api/state exposes liveCoding + tacticalPreview
    const st0 = await jget('/api/state')
    assert.ok(st0.liveCoding, '/api/state exposes liveCoding status')
    assert.equal(st0.liveCoding.enabled, true)
    assert.deepEqual(Object.keys(st0.liveCoding.agents).sort(), ['bram', 'dm', 'kira', 'orin', 'seraphina'])
    assert.ok(st0.tacticalPreview && st0.tacticalPreview.bestPreview, '/api/state exposes tacticalPreview')

    // 14B. Arcane Library unlock autonomously triggers live code-writing for Orin!
    const lib = await jpost('/api/branch/choose', { branchId: 'arcane_library', heroId: 'orin' })
    assert.equal(lib.ok, true)
    await server.app._internal().liveCoding.waitForIdle()
    const streamAfterUnlock = await jget('/api/coding-stream')
    assert.equal(streamAfterUnlock.ok, true)
    assert.ok(
      streamAfterUnlock.stream.some((e) => e.agentId === 'orin' && e.stage === 'swapped'),
      'Unlocking chain_lightning autonomously triggered Orin live coding swap',
    )
    const orinDetail = await jget('/api/hero/orin')
    assert.ok(orinDetail.gambit.version >= 2)
    assert.ok(orinDetail.gambit.code.includes('chain_lightning') && orinDetail.gambit.code.includes('ctx.sim.previewAction'))

    // 14C. Telemetry triggers: heavy AoE damage on Kira + Miniboss Trait on Floor 2 + DM counter-evolution!
    const { state, liveCoding } = server.app._internal()
    liveCoding.inspectTurnTelemetry({ heroDamageDeltas: { kira: 22 } })
    await liveCoding.waitForIdle()
    assert.ok((await jget('/api/hero/kira')).gambit.version >= 2, 'Heavy AoE damage autonomously rewrote Kira Gambit')

    // Trigger live coding for Seraphina, Bram, and DM via /api/coding-stream/trigger
    const trigSera = await jpost('/api/coding-stream/trigger', {
      agentId: 'seraphina',
      reason: 'Miniboss trait [Spiked Bulwark]: use ctx.sim.previewAction to prioritize ice skids and telegraph shifts',
      triggerKind: 'miniboss_trait',
      force: true,
    })
    assert.equal(trigSera.ok, true)
    assert.ok(trigSera.state.gambits.seraphina.version >= 2)

    const trigBram = await jpost('/api/coding-stream/trigger', {
      agentId: 'bram',
      reason: 'Missed elemental combo: scan ctx.reactions.clusters() and ctx.sim.previewAction() for oil & brittle reactions',
      triggerKind: 'missed_combo',
      force: true,
    })
    assert.equal(trigBram.ok, true)
    assert.ok(trigBram.state.gambits.bram.version >= 2)

    const trigDm = await jpost('/api/coding-stream/trigger', {
      agentId: 'dm',
      reason: 'Counter party cluster-search combos using ctx.sim.previewAction() and ctx.reactions.clusters()',
      triggerKind: 'dm_counter',
      force: true,
    })
    assert.equal(trigDm.ok, true)
    assert.ok(trigDm.state.dm.version >= 2)
    assert.ok(trigDm.state.dm.code.includes('ctx.sim.previewAction'))

    // Verify GET /api/coding-stream reports all 5 agents swapped & toggle works
    const finalStream = await jget('/api/coding-stream?limit=20')
    assert.equal(finalStream.ok, true)
    assert.ok(finalStream.totalSwaps >= 5, `Expected all 5 agents to have live-swapped, got ${finalStream.totalSwaps}`)
    for (const id of ['seraphina', 'orin', 'kira', 'bram', 'dm']) {
      assert.ok(finalStream.agents[id].acceptedSyntheses >= 1, `Agent ${id} has accepted live synthesis`)
    }

    const togOff = await jpost('/api/coding-stream/toggle', { enabled: false })
    assert.equal(togOff.ok, true)
    assert.equal(togOff.enabled, false)
    const togOn = await jpost('/api/coding-stream/toggle', { enabled: true })
    assert.equal(togOn.enabled, true)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('15. Alchemical Keg Domino Explosions: push-to-keg 3x3 oil+fire blast, outward domino push into lava, chain-keg cascade & Native V8 sim parity', async () => {
  const st = createDungeon({ seed: 1501, floor: 1 })
  // Clean interior floor for exact domino geometry
  for (let y = 1; y < GRID_H - 1; y++) {
    for (let x = 1; x < GRID_W - 1; x++) tileAt(st, x, y).kind = 'floor'
  }
  const sera = st.heroes.find((h) => h.id === 'seraphina')
  const e1 = st.enemies[0]
  const e2 = st.enemies[1]
  // Park unused units out of blast
  for (const h of st.heroes) if (h.id !== 'seraphina') { h.x = 1; h.y = 1 }
  st.enemies[2].x = 9; st.enemies[2].y = 1
  st.enemies[3].x = 9; st.enemies[3].y = 7

  // Geometry: Seraphina (3,4) -> Shield Bash e1 (4,4) east into Keg1 (5,4)!
  // Keg1 (5,4) 3x3 blast covers e2 (6,4) AND secondary Keg2 (5,5)!
  // Outward 1-tile push from Keg1 (5,4) shoves e2 (6,4) east onto Lava (7,4)!
  sera.x = 3; sera.y = 4
  e1.x = 4; e1.y = 4; e1.hp = 120; e1.maxHp = 120
  e2.x = 6; e2.y = 4; e2.hp = 120; e2.maxHp = 120
  tileAt(st, 5, 4).kind = 'keg'
  tileAt(st, 5, 5).kind = 'keg'
  tileAt(st, 7, 4).kind = 'lava'

  // 15A. Verify Native V8 ctx.kegPreview & ctx.sim.previewAction BEFORE executing!
  const qjsPrev = await run(
    `const kp = ctx.kegPreview({ x: 5, y: 4 });
     const sp = ctx.sim.previewAction(ctx.skill('shield_bash', '${e1.id}'));
     return { kp, sp };`,
    structuredClone(buildHeroObservation(st, 'seraphina')),
    { install: installHeroHelpers, name: 'decideTurn', steps: 2500 },
  )
  assert.equal(qjsPrev.kind, 'done')
  assert.equal(qjsPrev.value.kp.chainKegs.length, 1, 'kegPreview detects secondary chain keg at (5,5)')
  assert.ok(qjsPrev.value.kp.enemiesInBlast.some((u) => u.id === e2.id && u.pushHit === 'lava'), 'kegPreview predicts outward push of e2 into lava!')
  assert.equal(qjsPrev.value.sp.legal, true)
  assert.equal(qjsPrev.value.sp.kegsDetonated, 2, 'Native V8 previewAction predicts 2-Keg chain domino detonation!')
  assert.ok(qjsPrev.value.sp.reactionsTriggered.includes('KEG_DOMINO'))
  assert.ok(qjsPrev.value.sp.totalDamage >= 70, `Expected massive domino damage >= 70, got ${qjsPrev.value.sp.totalDamage}`)

  // 15B. Execute live Shield Bash into Keg1 -> Chain Domino!
  const e1Before = e1.hp
  const e2Before = e2.hp
  const res = executeHeroAction(st, 'seraphina', { kind: 'skill', name: 'shield_bash', targetId: e1.id })
  assert.equal(res.ok, true)
  assert.equal(res.knockback.hit, 'keg')
  assert.equal(tileAt(st, 5, 4).kind, 'lava', 'Keg1 detonated into blazing lava crater')
  assert.equal(tileAt(st, 5, 5).kind, 'lava', 'Secondary Keg2 chain-detonated!')
  assert.equal(e2.x, 7, 'e2 was pushed 1 tile outward by Keg1 blast directly onto lava (7,4)!')
  assert.equal(e2.y, 4)
  assert.ok(e1Before - e1.hp >= 35, 'e1 took Bash + Keg impact + Keg blasts')
  assert.ok(e2Before - e2.hp >= 38, 'e2 took Keg1 blast (22) + outward Lava Push (16) = 38 damage')
  assert.equal(st.floorStats.kegDetonations, 2)
  assert.ok(st.floorStats.dominoChains >= 1)
  assert.ok(st.fx.some((f) => f.kind === 'keg_blast'))
  assert.ok(st.lastComboCallout && st.lastComboCallout.title.includes('CHAIN-DOMINO'), 'Chain-Domino Combo Callout banner emitted!')
})

test('16. Arcane Reflector Prism 90-degree Beam Deflection: shoots around pillar to hit hidden enemies + chain-detonate Keg + Native V8 parity', async () => {
  const st = createDungeon({ seed: 1601, floor: 1 })
  for (let y = 1; y < GRID_H - 1; y++) {
    for (let x = 1; x < GRID_W - 1; x++) tileAt(st, x, y).kind = 'floor'
  }
  const orin = st.heroes.find((h) => h.id === 'orin')
  const kira = st.heroes.find((h) => h.id === 'kira')
  const eNorth = st.enemies[0]
  const eSouth = st.enemies[1]
  for (const h of st.heroes) if (h.id !== 'orin' && h.id !== 'kira') { h.x = 1; h.y = 7 }
  st.enemies[2].x = 9; st.enemies[2].y = 7
  st.enemies[3].x = 9; st.enemies[3].y = 6

  // Orin (2,4) & Kira (1,4) shoot east into Prism (5,4) around Pillar (4,2) & Pillar (4,6)!
  // Horizontal entry deflects 90 degrees NORTH to hit eNorth (5,2) AND SOUTH to hit eSouth (5,6) and Keg (5,7)!
  orin.x = 2; orin.y = 4
  kira.x = 1; kira.y = 4
  tileAt(st, 4, 2).kind = 'pillar'
  tileAt(st, 4, 6).kind = 'pillar'
  tileAt(st, 5, 4).kind = 'prism'
  tileAt(st, 5, 7).kind = 'keg'
  eNorth.x = 5; eNorth.y = 2; eNorth.hp = 100; eNorth.maxHp = 100
  eSouth.x = 5; eSouth.y = 6; eSouth.hp = 100; eSouth.maxHp = 100

  // 16A. Verify tracePrismDeflection + Native V8 ctx.prismPreview & ctx.sim.previewAction!
  const hostTrace = tracePrismDeflection(st, orin, { x: 5, y: 4 })
  assert.equal(hostTrace.enemiesHit.length, 2, 'Prism splits 90 degrees to hit both north and south enemies around pillars!')
  assert.equal(hostTrace.kegsHit.length, 1, 'South deflected ray continues to hit Keg at (5,7)!')

  const qjsOut = await run(
    `const pr = ctx.prismPreview(ctx.self, { x: 5, y: 4 });
     const sim = ctx.sim.previewAction(ctx.skill('arcane_bolt', { x: 5, y: 4 }));
     return { pr, sim };`,
    structuredClone(buildHeroObservation(st, 'orin')),
    { install: installHeroHelpers, name: 'decideTurn', steps: 2500 },
  )
  assert.equal(qjsOut.kind, 'done')
  assert.equal(qjsOut.value.pr.enemiesHit.length, 2)
  assert.equal(qjsOut.value.pr.kegsHit.length, 1)
  assert.equal(qjsOut.value.sim.prismDeflections, 1)
  assert.equal(qjsOut.value.sim.kegsDetonated, 1, 'Native V8 sim detects Prism -> Keg domino detonation!')
  assert.ok(qjsOut.value.sim.reactionsTriggered.includes('PRISM_DEFLECT'))
  assert.ok(qjsOut.value.sim.prismRays.length >= 4)

  // 16B. Execute Orin's Arcane Bolt into Prism (5,4) -> hits both enemies & detonates Keg (5,7)!
  const nBefore = eNorth.hp
  const sBefore = eSouth.hp
  const res = executeHeroAction(st, 'orin', { kind: 'skill', name: 'arcane_bolt', x: 5, y: 4 })
  assert.equal(res.ok, true)
  assert.equal(res.prismDeflected, true)
  assert.equal(res.hits, 2)
  assert.equal(res.kegsBoom, 1)
  assert.ok(eNorth.hp < nBefore, 'North enemy behind pillar struck by 90-degree deflected Arcane Bolt')
  assert.ok(eSouth.hp < sBefore, 'South enemy behind pillar struck by deflected bolt + Keg blast')
  assert.equal(tileAt(st, 5, 7).kind, 'lava', 'Deflected beam detonated Keg at (5,7)!')
  assert.equal(st.floorStats.prismDeflections, 1)
  assert.ok(st.fx.some((f) => f.kind === 'prism_beam'))
  assert.ok(st.lastComboCallout && st.lastComboCallout.title.includes('PRISM'))

  // 16C. Verify Kira's Piercing Arrow also deflects 90 degrees through Prism (5,4)!
  const resKira = executeHeroAction(st, 'kira', { kind: 'skill', name: 'piercing_arrow', x: 5, y: 4 })
  assert.equal(resKira.ok, true)
  assert.equal(resKira.prismDeflected, true)
  assert.equal(st.floorStats.prismDeflections, 2)
})

test('17. 2-Ply Party Combo Board: ctx.party.declareSetup & ctx.party.setups() deliver +30% Coordinated Finisher + Bond XP', async () => {
  const app = createChronicleApp({ seed: 1701, floor: 1 })
  const { state, harness } = app._internal()
  for (let y = 1; y < GRID_H - 1; y++) {
    for (let x = 1; x < GRID_W - 1; x++) tileAt(state, x, y).kind = 'floor'
  }
  const orin = state.heroes.find((h) => h.id === 'orin')
  const kira = state.heroes.find((h) => h.id === 'kira')
  const e1 = state.enemies[0]
  orin.x = 3; orin.y = 4
  kira.x = 2; kira.y = 4
  e1.x = 6; e1.y = 4; e1.hp = 160; e1.maxHp = 160; e1.armor = 0
  for (const e of state.enemies.slice(1)) { e.alive = false }

  // 17A. Write a custom Gambit for Orin that calls ctx.party.declareSetup('freeze', target.id, tile) and verify in Training Arena!
  const orinSetupCode = `
const e = ctx.nearestEnemy();
if (e && ctx.dist(ctx.self, e) <= 4 && ctx.canUse('frost_nova')) {
  ctx.party.declareSetup('freeze', e.id, { x: e.x, y: e.y });
  return ctx.skill('frost_nova', { x: e.x, y: e.y });
}
return ctx.guard();`
  const orinRep = await verifyGambit('orin', orinSetupCode)
  assert.equal(orinRep.ok, true, `Orin setup gambit failed verification: ${orinRep.problems.join('; ')}`)

  // Write a custom Gambit for Kira that inspects ctx.party.setups() to execute a 2-Ply Coordinated Finisher!
  const kiraFinisherCode = `
const setups = ctx.party.setups();
for (const s of setups) {
  const target = s.targetId ? ctx.enemies.find((e) => e.id === s.targetId) : ctx.nearestEnemy();
  if (target && ctx.dist(ctx.self, target) <= 6 && ctx.canUse('piercing_arrow')) {
    const p = ctx.sim.previewAction(ctx.skill('piercing_arrow', target.id));
    if (p.coordinatedFinishers > 0) return ctx.skill('piercing_arrow', target.id);
  }
}
const e = ctx.nearestEnemy();
if (e && ctx.dist(ctx.self, e) <= ctx.self.attackRange) return ctx.attack(e.id);
return ctx.guard();`
  const kiraRep = await verifyGambit('kira', kiraFinisherCode)
  assert.equal(kiraRep.ok, true, `Kira finisher gambit failed verification: ${kiraRep.problems.join('; ')}`)

  harness.heroStores.orin.commit(orinSetupCode, { author: 'test', note: '2-Ply Setup' })
  harness.heroStores.kira.commit(kiraFinisherCode, { author: 'test', note: '2-Ply Finisher' })

  // Advance Seraphina (guard), then step Orin (declares freeze setup), then step Kira (executes +30% Finisher!)
  await app.overrideHeroTurn({ heroId: 'seraphina', action: { kind: 'guard' } })
  const stepOrin = await app.step({ count: 1 })
  assert.equal(stepOrin.actorId, 'orin')
  assert.equal(state.partySetups.length, 1, 'Orin posted a structured Setup Intent onto the shared Party Combo Board!')
  assert.equal(state.partySetups[0].heroId, 'orin')
  assert.equal(state.partySetups[0].kind, 'freeze')
  assert.equal(state.partySetups[0].targetId, e1.id)

  const hpBeforeKira = e1.hp
  const bondBefore = state.bonds.orin_kira.count
  const stepKira = await app.step({ count: 1 })
  assert.equal(stepKira.actorId, 'kira')
  const dealt = hpBeforeKira - e1.hp
  // Base piercing_arrow (19) + bondBonus (4) -> *1.3 Coordinated Finisher -> *1.5 Shatter = ~45 dmg!
  assert.ok(dealt >= 40, `Expected +30% Coordinated Finisher + Shatter burst >= 40 dmg, got ${dealt}`)
  assert.equal(state.floorStats.coordinatedFinishers, 1)
  assert.equal(state.partySetups[0].consumedBy, 'kira', 'Setup Intent marked consumed by Kira')
  assert.ok(state.bonds.orin_kira.count > bondBefore, 'Coordinated Finisher awards Frost & Feather Bond XP!')
  assert.ok(state.fx.some((f) => f.kind === 'setup_finisher'), 'Emitted setup_finisher tether VFX')
  assert.ok(state.lastComboCallout && stHasFinisher(state), 'Emitted 2-Ply Coordinated Finisher banner callout')

  await app.close()
})

function stHasFinisher(st) {
  return Boolean(st.lastComboCallout && st.lastComboCallout.kind === 'finisher')
}

test('18. Adaptive Dungeon Master Dynamic Traps (placeTrap -> temporal_snare) & Gravitational Shove (pushHero -> lava/keg)', async () => {
  const st = createDungeon({ seed: 1801, floor: 2 })
  for (let y = 1; y < GRID_H - 1; y++) {
    for (let x = 1; x < GRID_W - 1; x++) tileAt(st, x, y).kind = 'floor'
  }
  const monster = st.enemies[0]
  const kira = st.heroes.find((h) => h.id === 'kira')
  const sera = st.heroes.find((h) => h.id === 'seraphina')
  monster.x = 6; monster.y = 4; monster.intent = null
  kira.x = 3; kira.y = 4; kira.mana = 50; kira.hp = 90
  sera.x = 5; sera.y = 4; sera.hp = 125
  tileAt(st, 4, 4).kind = 'floor'
  tileAt(st, 3, 2).kind = 'lava'

  // 18A. DM places a Temporal Snare Rune at (4,4) using ctx.placeTrap inside Native V8 + verifyDmDoctrine!
  const dmTrapDoctrine = `
const heroes = ctx.heroes;
if (!heroes.length) return ctx.guard();
const target = ctx.heroByRole('ranger') || ctx.nearestHero();
if (!target) return ctx.guard();
const trapAct = ctx.placeTrap(target.x + 1, target.y);
const tp = ctx.sim.previewAction(trapAct);
if (tp.legal && tp.trapBlocksHero) return trapAct;
const pushAct = ctx.pushHero(target.id);
const pp = ctx.sim.previewAction(pushAct);
if (pp.legal && pp.pushHazardHit !== 'none') return pushAct;
return ctx.telegraph('strike', target.id);`

  const dmRep = await verifyDmDoctrine(dmTrapDoctrine)
  assert.equal(dmRep.ok, true, `DM Counter-Trap doctrine failed verification: ${dmRep.problems.join('; ')}`)

  const dmRun = await run(dmTrapDoctrine, structuredClone(buildDmObservation(st, monster.id)), {
    install: installDmHelpers,
    name: 'decideMonster',
    steps: 2500,
  })
  assert.equal(dmRun.kind, 'done')
  assert.equal(dmRun.value.kind, 'place_trap')
  assert.equal(dmRun.value.x, 4)
  assert.equal(dmRun.value.y, 4)

  // Execute DM turn -> places temporal_snare at (4,4)!
  executeEnemyTurn(st, monster.id, dmRun.value)
  assert.equal(tileAt(st, 4, 4).kind, 'temporal_snare', 'DM placed Temporal Snare Rune on the board!')
  assert.equal(st.floorStats.dmTrapsPlaced, 1)

  // Kira steps onto the DM's Temporal Snare Rune -> takes damage, gets rooted (snared=2), and loses 8 Mana!
  const kiraHpBefore = kira.hp
  const kiraManaBefore = kira.mana
  executeHeroAction(st, 'kira', { kind: 'move', x: 4, y: 4 })
  assert.ok(kira.hp < kiraHpBefore, 'Temporal Snare Rune damages stepping hero')
  assert.equal(kira.statuses.snared, 2, 'Temporal Snare Rune roots hero for 2 turns')
  assert.equal(kira.mana, kiraManaBefore - 8, 'Temporal Snare Rune drains 8 Mana')
  assert.equal(tileAt(st, 4, 4).kind, 'floor', 'Consumed rune reverts to floor')

  // 18B. DM Gravitational Shove (pushHero / grav_push) pushes Seraphina toward Lava!
  monster.x = 6; monster.y = 4
  sera.x = 5; sera.y = 4; sera.hp = 125
  tileAt(st, 4, 4).kind = 'floor'
  tileAt(st, 3, 4).kind = 'lava'
  kira.x = 1; kira.y = 1
  // Turn 1: DM telegraphs grav_push onto Seraphina
  executeEnemyTurn(st, monster.id, { kind: 'telegraph', skill: 'grav_push', targetId: 'seraphina' })
  assert.equal(monster.intent.skill, 'grav_push')
  // Turn 2: DM resolves grav_push -> shoves Seraphina 2 tiles west from (5,4) into Lava at (3,4)!
  const seraHpBefore = sera.hp
  executeEnemyTurn(st, monster.id, { kind: 'guard' })
  assert.equal(sera.x, 3, 'grav_push shoved Seraphina 2 tiles west directly into Lava (3,4)!')
  assert.equal(sera.y, 4)
  assert.ok(sera.hp < seraHpBefore - 15, 'Seraphina took grav_push + Lava damage')
  assert.equal(st.floorStats.dmHeroPushes, 1)
})

test('19. Floor Tactics Playbook (shared Knowledge Ledger), SSE /api/coding-stream, Auto-Dungeon Showcase, Plain-English Presets & Elemental Particles', async () => {
  const server = createAppServer({ seed: 4180, floor: 1, liveCodingCooldownMs: 0 })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    // 1. /api/state exposes shared knowledge ledger
    const st0 = await fetch(`${base}/api/state`).then((r) => r.json())
    assert.ok(st0.knowledge && Array.isArray(st0.knowledge.entries), 'Expected knowledge snapshot on /api/state')

    // 2. 1-click Auto-Dungeon Showcase triggers live Gambit rewrite, populates playbook & enables auto-run
    const sc = await fetch(`${base}/api/showcase`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.json())
    assert.equal(sc.ok, true)
    assert.equal(sc.triggered, true)
    assert.ok(sc.state.knowledge.count >= 2, 'Expected showcase + swap lessons in Floor Tactics Playbook')
    // Pause auto-run cleanly for remainder of test
    await fetch(`${base}/api/auto`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ running: false }) })

    // 3. SSE /api/coding-stream?sse=1 streams snapshot + knowledge payload
    const ac = new AbortController()
    const sseRes = await fetch(`${base}/api/coding-stream?sse=1`, { signal: ac.signal })
    assert.equal(sseRes.status, 200)
    assert.ok((sseRes.headers.get('content-type') || '').includes('text/event-stream'))
    const reader = sseRes.body.getReader()
    const chunk = await reader.read()
    const text = new TextDecoder().decode(chunk.value)
    ac.abort()
    assert.ok(text.includes('event: snapshot') && text.includes('"knowledge"'))

    // 4. Frontend assets: plain-English presets (no raw identifiers), TS highlighting, Elemental Particle Pool
    const [html, appJs, boardJs] = await Promise.all([
      fetch(`${base}/`).then((r) => r.text()),
      fetch(`${base}/app.js`).then((r) => r.text()),
      fetch(`${base}/board.js`).then((r) => r.text()),
    ])
    for (const rawId of ['healing_elixir', 'acid_flask', 'frost_nova', 'arcane_bolt', 'ctx.party.declareSetup']) {
      assert.ok(!html.includes(rawId), `Preset chips in index.html must not contain raw identifier "${rawId}"`)
    }
    assert.ok(html.includes('btnShowcase') && html.includes('playbookCard') && html.includes('codeHighlight'))
    assert.ok(appJs.includes('highlightTs') && appJs.includes('renderFloorPlaybook') && appJs.includes('EventSource'))
    assert.ok(boardJs.includes('particlePool') && boardJs.includes('_emitElementalBurst'))
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})
