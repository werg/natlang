import test from 'node:test'
import assert from 'node:assert/strict'
import {
  start,
  generateEndlessMission,
  manifest,
  cargo,
  delay,
  launch,
  total,
  over,
  weatherAt,
  fuelCost,
  detectSynergies,
  normalizeCustomMission,
  checkMissionSolvability,
  calibrateMissionForSolvability,
  computeAeroVector,
  computeFuelIntegral,
  stormForecast,
  windVectorAtPoint,
  jetStreamAt,
  computeSortieRating,
  missions,
  ISLANDS,
  PILOTS,
} from './public/flight.js'
import { createWingHarness, SEED_DOCTRINES, installPilotHelpers, buildPilotObservation } from './doctrine.mjs'
import { createAppServer, suggest } from './server.mjs'
import { run } from '../routines/sandbox.mjs'

test('3-pilot reservations, same-turn Aegis Dome shielding, and lightning/gust rules work accurately', () => {
  // Mission 2 (Thunderhead): Turn 1 has lightning at Pine Peak (0), gust at Rose Rock (2)
  const s = start(2)
  assert.equal(weatherAt(s).lightning, 0)
  assert.equal(weatherAt(s).gust, 2)

  // Unshielded lightning blocks Roo & Pip pickups at Pine Peak (0)
  assert.deepEqual(
    cargo(s, [
      { action: 'pickup', island: 0 },
      { action: 'pickup', island: 0 },
      { action: 'refuel', island: null },
    ]),
    [0, 0, 0],
  )

  // When Vex deploys Aegis Dome at Pine Peak (0), lightning is neutralized on the SAME turn!
  assert.deepEqual(
    cargo(s, [
      { action: 'pickup', island: 1 },
      { action: 'pickup', island: 0 },
      { action: 'shield', island: 0 },
    ]),
    [1, 2, 0],
  )

  // Unshielded gust at Rose Rock (2) cuts Roo to 1 seat, while Pip keeps 1 seat
  assert.deepEqual(
    cargo(s, [
      { action: 'pickup', island: 2 },
      { action: 'pickup', island: 2 },
      { action: 'refuel', island: null },
    ]),
    [1, 1, 0],
  )

  // Vex shielding Rose Rock restores Roo's full 2 seats
  assert.deepEqual(
    cargo(s, [
      { action: 'pickup', island: 2 },
      { action: 'pickup', island: 2 },
      { action: 'shield', island: 2 },
    ]),
    [1, 2, 0],
  )
})

test('VIP Medic rescue awards +250 bonus score and +1 Vex shield charge; Pip Flare extends deadline', () => {
  // Mission 0: Honey Hill (1) has VIP Medic; Pine Peak (0) closes on Turn 1
  const s = start(0)
  const next = launch(s, [
    { action: 'flare', island: 0 }, // Pip flares Pine Peak (end 1 -> 2, flareCharges 1 -> 0)
    { action: 'pickup', island: 1 }, // Roo lifts 2 puffs + VIP at Honey Hill!
    { action: 'refuel', island: null },
  ])
  assert.equal(next.lost, 0, 'Flare saved Pine Peak from storm loss')
  assert.equal(next.islands[0].end, 2)
  assert.equal(next.flareCharges, 0)
  assert.equal(next.vipSaved, 1)
  assert.equal(next.shieldCharges, s.shieldCharges + 1, 'VIP rescue granted +1 Aegis Shield charge')
  assert.equal(next.score, 2 * 100 + 250)
  assert.equal(next.fuel[0], PILOTS[0].maxFuel - fuelCost(s, 0, 0))
  assert.equal(next.fuel[1], PILOTS[1].maxFuel - fuelCost(s, 1, 1))
  assert.equal(next.fuel[2], PILOTS[2].maxFuel)
  assert.deepEqual(s, start(0))
})

test('fuel management, tailwind discounts, base recharge, and storm loss invariants hold', () => {
  const s = start(0) // Tailwind at Frost Point (3, dist 2 -> cost 1!)
  assert.equal(fuelCost(s, 0, 3), 1)
  assert.equal(fuelCost(s, 0, 4), 2)

  // Drain Pip's fuel and verify recharge at Base
  const drained = structuredClone(s)
  drained.fuel[0] = 1
  assert.throws(
    () => launch(drained, [{ action: 'pickup', island: 4 }, { action: 'pickup', island: 0 }, null]),
    /lacks fuel/,
  )

  const afterRefuel = launch(drained, [
    { action: 'refuel', island: null },
    { action: 'pickup', island: 0 },
    { action: 'pickup', island: 2 },
  ])
  assert.equal(afterRefuel.fuel[0], PILOTS[0].maxFuel)

  // Storm loss triggers when closing island isn't cleared
  const lostState = launch(s, [
    { action: 'pickup', island: 1 },
    { action: 'pickup', island: 2 },
    { action: 'refuel', island: null },
  ])
  assert.equal(lostState.lost, 2)
  assert.ok(over(lostState))
  assert.throws(() => launch(lostState, [{ action: 'pickup', island: 3 }, null, null]), /Flight closed/)
})

test('Thermal Updrafts grant +1 bonus fuel & +1 speed boost for next turn', () => {
  const custom = normalizeCustomMission({
    name: 'Thermal Test',
    theme: 'morning',
    beds: [
      [2, 4, false, false, false],
      [2, 4, false, false, false],
      [0, 4, false, false, false],
      [2, 4, false, false, false],
      [2, 4, false, false, false],
      [0, 4, false, false, false],
    ],
    thermal: ['frost-point', 'pine-peak'],
    tailwind: [],
    gust: [],
    lightning: [],
  })
  const s = start(0, { customMission: custom })
  assert.equal(weatherAt(s).thermal, 3)
  assert.equal(fuelCost(s, 0, 3), 2, 'Outer island normally costs 2 fuel')

  // Pip flies through Frost Point's Thermal Updraft (cost 2, thermal +1 -> net -1 fuel, +1 speedBoost!)
  const next = launch(s, [
    { action: 'pickup', island: 3 },
    { action: 'pickup', island: 0 },
    { action: 'refuel', island: null },
  ])
  assert.equal(next.fuel[0], PILOTS[0].maxFuel - 2 + 1, 'Thermal refunded +1 bonus fuel')
  assert.equal(next.speedBoost[0], 1, 'Thermal granted +1 speed boost for next turn')
  assert.equal(next.thermalsRidden, 1)
  // Next turn, Pip's speed boost reduces outer island (Coral Spire, dist 2) fuel cost to 1!
  assert.equal(fuelCost(next, 0, 4), 1, 'Thermal speedBoost discounts next-turn outer flight cost to 1')
})

test('Cyclone Cells intensify from unshielded lightning, block pickups, add drag, and dissipate under Aegis Dome', () => {
  const custom = normalizeCustomMission({
    name: 'Cyclone Lab',
    theme: 'storm',
    shieldCharges: 2,
    beds: [
      [3, 5, false, false, false],
      [2, 5, false, false, false],
      [2, 5, false, false, false],
      [0, 5, false, false, false],
      [0, 5, false, false, false],
      [0, 5, false, false, false],
    ],
    lightning: ['pine-peak', 'pine-peak', 'pine-peak'],
    cyclone: [],
    gust: [],
    tailwind: [],
    thermal: [],
  })
  let s = start(0, { customMission: custom })
  // Turn 1: Pine Peak struck by unshielded lightning -> stormHeat = 1
  s = launch(s, [{ action: 'pickup', island: 1 }, { action: 'pickup', island: 2 }, { action: 'refuel', island: null }])
  assert.equal(s.stormHeat[0], 1)
  assert.equal(weatherAt(s).cyclone, null)

  // Turn 2: Pine Peak struck a 2nd unshielded time -> intensifies into Cyclone Cell!
  s = launch(s, [{ action: 'pickup', island: 1 }, { action: 'refuel', island: null }, { action: 'refuel', island: null }])
  assert.equal(s.stormHeat[0], 2)
  assert.equal(weatherAt(s).cyclone, 0, 'Unshielded repeated lightning intensified into Cyclone Cell')
  assert.equal(fuelCost(s, 1, 0), 2, 'Cyclone Cell adds +1 fuel drag to inner island')
  assert.equal(
    cargo(s, [{ action: 'refuel', island: null }, { action: 'pickup', island: 0 }, { action: 'refuel', island: null }])[1],
    0,
    'Unshielded Cyclone blocks direct pickup',
  )

  // Turn 3: Vex deploys Aegis Dome on Pine Peak -> dissipates Cyclone (+100), lets Roo lift 2 + triggers Synergy (+150)!
  const afterBreak = launch(s, [
    { action: 'refuel', island: null },
    { action: 'pickup', island: 0 },
    { action: 'shield', island: 0 },
  ])
  assert.equal(afterBreak.cyclonesBroken, 1)
  assert.equal(afterBreak.stormHeat[0], 0, 'Aegis Dome reset stormHeat')
  assert.equal(afterBreak.synergyCombos, 1)
  assert.equal(afterBreak.islands[0].left, 1)
})

test('Fragile Relic Crates require gentle landing or Vex escort; Emergency Fuel Drops restore +2 fuel mid-archipelago', () => {
  const custom = normalizeCustomMission({
    name: 'Relic & Fuel Test',
    theme: 'golden',
    beds: [
      [2, 4, false, true, false], // Pine Peak: Fragile Relic Crate in gusts!
      [2, 4, false, false, false],
      [0, 4, false, false, false],
      [2, 5, false, false, true], // Frost Point: Emergency Fuel Drop (+2 fuel)!
      [0, 5, false, false, false],
      [0, 5, false, false, false],
    ],
    gust: ['pine-peak'],
    lightning: [],
    tailwind: [],
    thermal: [],
  })
  const s = start(0, { customMission: custom })

  // Unescorted Roo pickup in gusts damages the Fragile Relic Crate (no +300 bonus)
  const rough = launch(s, [
    { action: 'refuel', island: null },
    { action: 'pickup', island: 0 },
    { action: 'refuel', island: null },
  ])
  assert.equal(rough.relicsSaved, 0)
  assert.equal(rough.history[0].relicsDamaged.length, 1)

  // With Vex shielding Pine Peak, Relic Crate is extracted intact (+300) AND triggers Wingman Synergy (+150)!
  // Simultaneously Pip flies to Frost Point (cost 2) and grabs Emergency Fuel Drop (+2 fuel -> stays at maxFuel 4!)
  const gentle = launch(s, [
    { action: 'pickup', island: 3 },
    { action: 'pickup', island: 0 },
    { action: 'shield', island: 0 },
  ])
  assert.equal(gentle.relicsSaved, 1, 'Vex Aegis Dome kept Fragile Relic intact')
  assert.equal(gentle.synergyCombos, 1, 'Vex+Roo Aegis Assist triggered Wingman Synergy')
  assert.equal(gentle.fuelDropsCollected, 1, 'Pip scooped Emergency Fuel Canister on Frost Point')
  assert.equal(gentle.fuel[0], PILOTS[0].maxFuel, 'Fuel Drop restored +2 fuel mid-archipelago')
  assert.equal(gentle.islands[3].fuelDrop, false, 'Fuel Drop consumed once collected')
})

test('Wingman Synergy Combos fire for Vex+Roo shield-lift and Pip+Roo flare-relay (+150 score each)', () => {
  const s = start(1) // Crosswinds: gust at Honey Hill (1)
  const orders = [
    { action: 'flare', island: 1 },
    { action: 'pickup', island: 1 },
    { action: 'shield', island: 1 },
  ]
  const combos = detectSynergies(s, orders)
  assert.ok(combos.some((c) => c.type === 'aegis-assist'), 'Detected Vex+Roo Aegis Assist')
  assert.ok(combos.some((c) => c.type === 'flare-relay'), 'Detected Pip+Roo Flare Relay')

  const next = launch(s, orders)
  assert.ok(next.synergyCombos >= 2)
  assert.ok(next.synergyStreak >= 2)
  // Base 200 (2 puffs) + 250 (VIP) + 300 (Relic intact under Aegis) + combos * 150
  assert.equal(next.score, 200 + 250 + 300 + combos.length * 150)
})

test('all 6 handcrafted campaign missions are winnable with 0 losses and exact passenger accounting', () => {
  const winningPlans = [
    // Mission 0: Sunny Strait
    [
      [
        { action: 'pickup', island: 2 },
        { action: 'pickup', island: 0 },
        { action: 'pickup', island: 2 },
      ],
      [
        { action: 'pickup', island: 3 },
        { action: 'pickup', island: 1 },
        { action: 'pickup', island: 3 },
      ],
    ],
    // Mission 1: Crosswinds
    [
      [
        { action: 'pickup', island: 0 },
        { action: 'pickup', island: 1 },
        { action: 'shield', island: 1 },
      ],
      [
        { action: 'pickup', island: 1 },
        { action: 'pickup', island: 0 },
        { action: 'shield', island: 0 },
      ],
      [
        { action: 'pickup', island: 2 },
        { action: 'pickup', island: 2 },
        { action: 'shield', island: 2 },
      ],
      [
        { action: 'pickup', island: 3 },
        { action: 'pickup', island: 3 },
        { action: 'refuel', island: null },
      ],
    ],
    // Mission 2: Thunderhead
    [
      [
        { action: 'pickup', island: 1 },
        { action: 'pickup', island: 0 },
        { action: 'shield', island: 0 },
      ],
      [
        { action: 'pickup', island: 2 },
        { action: 'pickup', island: 1 },
        { action: 'shield', island: 1 },
      ],
      [
        { action: 'flare', island: 2 },
        { action: 'pickup', island: 3 },
        { action: 'shield', island: 3 },
      ],
      [
        { action: 'refuel', island: null },
        { action: 'pickup', island: 2 },
        { action: 'refuel', island: null },
      ],
      [
        { action: 'pickup', island: 4 },
        { action: 'refuel', island: null },
        { action: 'pickup', island: 4 },
      ],
    ],
    // Mission 3: Twin Squalls
    [
      [
        { action: 'pickup', island: 0 },
        { action: 'pickup', island: 0 },
        { action: 'shield', island: 0 },
      ],
      [
        { action: 'pickup', island: 2 },
        { action: 'pickup', island: 1 },
        { action: 'shield', island: 3 },
      ],
      [
        { action: 'pickup', island: 3 },
        { action: 'pickup', island: 2 },
        { action: 'shield', island: 2 },
      ],
      [
        { action: 'flare', island: 4 },
        { action: 'pickup', island: 3 },
        { action: 'refuel', island: null },
      ],
      [
        { action: 'refuel', island: null },
        { action: 'refuel', island: null },
        { action: 'pickup', island: 4 },
      ],
      [
        { action: 'refuel', island: null },
        { action: 'pickup', island: 4 },
        { action: 'refuel', island: null },
      ],
    ],
    // Mission 4: Cyclone Gauntlet
    [
      [
        { action: 'pickup', island: 1 },
        { action: 'pickup', island: 1 },
        { action: 'shield', island: 1 },
      ],
      [
        { action: 'pickup', island: 2 },
        { action: 'pickup', island: 0 },
        { action: 'pickup', island: 2 },
      ],
      [
        { action: 'pickup', island: 3 },
        { action: 'pickup', island: 3 },
        { action: 'shield', island: 3 },
      ],
      [
        { action: 'refuel', island: null },
        { action: 'refuel', island: null },
        { action: 'refuel', island: null },
      ],
      [
        { action: 'pickup', island: 5 },
        { action: 'pickup', island: 4 },
        { action: 'shield', island: 5 },
      ],
      [
        { action: 'refuel', island: null },
        { action: 'pickup', island: 5 },
        { action: 'refuel', island: null },
      ],
    ],
    // Mission 5: Eye of the Maelstrom
    [
      [
        { action: 'pickup', island: 0 },
        { action: 'pickup', island: 0 },
        { action: 'shield', island: 0 },
      ],
      [
        { action: 'pickup', island: 1 },
        { action: 'pickup', island: 1 },
        { action: 'shield', island: 1 },
      ],
      [
        { action: 'pickup', island: 2 },
        { action: 'pickup', island: 2 },
        { action: 'shield', island: 3 },
      ],
      [
        { action: 'pickup', island: 3 },
        { action: 'pickup', island: 3 },
        { action: 'refuel', island: null },
      ],
      [
        { action: 'refuel', island: null },
        { action: 'refuel', island: null },
        { action: 'pickup', island: 4 },
      ],
      [
        { action: 'pickup', island: 5 },
        { action: 'pickup', island: 4 },
        { action: 'pickup', island: 5 },
      ],
      [
        { action: 'pickup', island: 5 },
        { action: 'refuel', island: null },
        { action: 'refuel', island: null },
      ],
    ],
  ]

  for (const [level, plan] of winningPlans.entries()) {
    let s = start(level)
    for (const [turnIdx, orders] of plan.entries()) {
      s = launch(s, orders)
      assert.equal(
        s.saved + s.lost + s.islands.reduce((n, a) => n + a.left, 0),
        total(s),
        `Mission ${level} turn ${turnIdx + 1} conservation`,
      )
      assert.equal(s.lost, 0, `Mission ${level} turn ${turnIdx + 1} zero losses`)
    }
    assert.equal(s.saved, total(s), `Mission ${level} fully rescued`)
    assert.ok(over(s))
  }
})

test('Endless Archipelago generator is deterministic per seed/wave and supports manual delay', () => {
  const a = generateEndlessMission(4242, 3)
  const b = generateEndlessMission(4242, 3)
  const c = generateEndlessMission(4242, 4)
  assert.deepEqual(a, b)
  assert.notDeepEqual(a.beds, c.beds)

  const es = start(0, { endless: true, seed: 4242, wave: 2 })
  assert.equal(es.endless, true)
  const occ = es.islands.findIndex((i) => i.left > 0)
  const delayed = delay(es, occ)
  assert.equal(delayed.islands[occ].end, es.islands[occ].end + 1)
  assert.equal(delayed.shieldCharges, es.shieldCharges - 1)
})

test('QuickJS Flight Doctrines verify types, cyclone/thermal/fuel invariants, assistPartner, directive checks, and rollback', async () => {
  const harness = createWingHarness({ manualOnly: true })

  // All 3 seed doctrines pass TypeScript typecheck & QuickJS behavioral rehearsals
  for (const id of ['pip', 'roo', 'vex']) {
    const rep = await harness.verifyDoctrine(id, SEED_DOCTRINES[id])
    assert.equal(rep.ok, true, `${id} seed failed: ${rep.problems.join('; ')}`)
    assert.ok(rep.results.length >= 5)
  }

  // Bad TypeScript method rejected before execution
  const badType = await harness.verifyDoctrine('pip', 'return ctx.teleport("pine-peak")')
  assert.equal(badType.ok, false)
  assert.match(badType.problems[0], /teleport/)

  // Ignoring zero fuel rejected by QuickJS rehearsal
  const noFuelCheck = await harness.verifyDoctrine('roo', 'return ctx.pickIsland("pine-peak")')
  assert.equal(noFuelCheck.ok, false)
  assert.ok(noFuelCheck.problems.some((p) => /zero fuel|fuel/i.test(p)))

  // Directive behavioral gate enforces VIP medic & Thermal priority when requested
  const ignoreVip = await harness.verifyDoctrine(
    'pip',
    `const a = ctx.islands.find((x) => x.canReach && x.load > 0)
return a ? ctx.pickIsland(a.id) : ctx.refuel()`,
    { directive: 'Pip, always prioritize VIP medics first.' },
  )
  assert.equal(ignoreVip.ok, false)
  assert.ok(ignoreVip.problems.some((p) => /VIP/i.test(p)))

  const ignoreThermal = await harness.verifyDoctrine(
    'pip',
    `const a = ctx.islands.find((x) => x.canReach && x.load > 0)
return a ? ctx.pickIsland(a.id) : ctx.refuel()`,
    { directive: 'Pip, prioritize Thermal Updrafts when fuel is low.' },
  )
  assert.equal(ignoreThermal.ok, false)
  assert.ok(ignoreThermal.problems.some((p) => /Thermal/i.test(p)))

  // Codebase store commit + diff + rollback works cleanly
  const v2Code = SEED_DOCTRINES.pip + '\n// verified upgrade'
  const rev2 = harness.stores.pip.commit(v2Code, { author: 'test', note: 'v2 test' })
  assert.equal(rev2.version, 2)
  assert.ok(rev2.diff.some((d) => d.kind === 'add' && d.line.includes('verified upgrade')))
  const rolled = harness.rollbackDoctrine('pip')
  assert.equal(rolled.current.version, 1)
  assert.equal(harness.stores.pip.code(), SEED_DOCTRINES.pip)
})

test('Squad Memory, Pilot Trust, dynamic Callsign Traits, and Autonomous Self-Upgrade Proposals work end-to-end', async () => {
  const harness = createWingHarness({ manualOnly: true })
  const baseTrustRoo = harness.squadMemory.pilots.roo.trust
  const baseTrustVex = harness.squadMemory.pilots.vex.trust

  // Fly Turn 1 of Mission 1 with Vex+Roo Aegis Synergy + Pip Flare!
  const s1 = launch(start(1), [
    { action: 'flare', island: 1 },
    { action: 'pickup', island: 1 },
    { action: 'shield', island: 1 },
  ])
  const squad = harness.recordSortieOutcome(s1)
  assert.equal(squad.sortiesFlown, 1)
  assert.ok(squad.synergyCombos >= 2)
  assert.ok(squad.pilots.roo.trust > baseTrustRoo, 'Synergy save raised Roo trust')
  assert.ok(squad.pilots.vex.trust > baseTrustVex, 'Synergy shield raised Vex trust')
  assert.ok(squad.pilots.vex.traits.includes('Aegis Partner'), 'Unlocked Vex Aegis Partner trait')
  assert.ok(squad.pilots.pip.traits.includes('Flare Ace'), 'Unlocked Pip Flare Ace trait')

  // Idempotency: recording same state twice does not double-count
  const squad2 = harness.recordSortieOutcome(s1)
  assert.equal(squad2.sortiesFlown, 1)

  // Autonomous Pilot Self-Upgrade Proposal: stage -> inspect diff + rehearsals -> reject -> propose again -> approve!
  const prop1 = await harness.proposePilotUpgrade({ pilot: 'pip', state: s1 })
  assert.equal(prop1.ok, true)
  assert.equal(prop1.pilot, 'pip')
  assert.equal(prop1.rehearsal.ok, true)
  assert.ok(prop1.diff.some((d) => d.kind === 'add'), 'Proposal includes code diff')
  assert.equal(harness.stores.pip.current().version, 1, 'Staged proposal does not commit before approval')

  const rej = harness.decideProposal({ proposalId: prop1.proposalId, decision: 'reject' })
  assert.equal(rej.ok, true)
  assert.equal(rej.approved, false)
  assert.equal(harness.stores.pip.current().version, 1, 'Rejection keeps v1 active')

  const prop2 = await harness.proposePilotUpgrade({ pilot: 'roo', state: s1 })
  const trustBeforeApprove = harness.squadMemory.pilots.roo.trust
  const app = harness.decideProposal({ proposalId: prop2.proposalId, decision: 'approve' })
  assert.equal(app.ok, true)
  assert.equal(app.approved, true)
  assert.equal(harness.stores.roo.current().version, 2, 'Approval installs upgraded doctrine v2')
  assert.ok(harness.squadMemory.pilots.roo.trust > trustBeforeApprove, 'Approval boosts pilot trust')
})

test('Custom Mission Forge & Mechanical Solvability Checker validate, reject impossible maps, and forge playable scenarios', async () => {
  // Impossible mission: 12 puffs all closing on turn 1 with 0 shields/flares -> unsolvable
  const impossible = {
    id: 'impossible',
    name: 'Impossible Storm',
    subtitle: 'Too many closing puffs',
    theme: 'storm',
    shieldCharges: 0,
    flareCharges: 0,
    beds: [
      [4, 1, false, false, false],
      [4, 1, false, false, false],
      [4, 1, false, false, false],
      [0, 5, false, false, false],
      [0, 5, false, false, false],
      [0, 5, false, false, false],
    ],
    gust: [],
    lightning: [],
    cyclone: [],
    tailwind: [],
    thermal: [],
  }
  const badCheck = checkMissionSolvability(impossible)
  assert.equal(badCheck.solvable, false)
  assert.ok(badCheck.problems.length > 0)

  // Calibrator repairs impossible mission into a proven solvable one
  const fixed = calibrateMissionForSolvability(impossible)
  assert.equal(fixed.check.solvable, true)
  assert.equal(fixed.calibrated, true)

  // Offline Mission Forge honors prompt keywords (volcanic, Frost Point, Coral Spire, two VIP Medics, scarce fuel)
  const harness = createWingHarness({ manualOnly: true })
  const forged = await harness.generateCustomMission({
    prompt: 'A volcanic ash gale over Frost Point and Coral Spire with two VIP Medics and scarce fuel',
  })
  assert.equal(forged.ok, true)
  assert.equal(forged.solvability.solvable, true)
  assert.ok(forged.solvability.solutionTurns >= 1)
  assert.equal(forged.mission.theme, 'volcanic')
  assert.equal(forged.mission.weatherParticle, 'embers')
  assert.ok(forged.mission.beds[3][0] > 0, 'Frost Point is active')
  assert.ok(forged.mission.beds[4][0] > 0, 'Coral Spire is active')
  assert.ok(forged.mission.beds.filter((b) => b[0] > 0 && b[2]).length >= 2, 'Includes 2 VIP Medics')

  // Forged mission is immediately playable with start() and planWing()!
  const customState = start(0, { customMission: forged.mission })
  assert.equal(customState.custom, true)
  const plan = await harness.planWing(customState, { withRadio: false })
  assert.equal(plan.orders.length, 3)
})

test('planWing executes all 3 pilot doctrines in sequence with real reservations, assistPartner synergy, and pinned overrides', async () => {
  const harness = createWingHarness({ manualOnly: true })
  const s = start(2) // Thunderhead: lightning at Pine Peak (0)

  const plan = await harness.planWing(s, { withRadio: false })
  assert.equal(plan.orders.length, 3)
  assert.equal(plan.pilots.length, 3)
  assert.equal(plan.orders[2].action, 'shield')
  assert.equal(plan.orders[2].island, 0)
  assert.equal(plan.orders[1].action, 'pickup')
  assert.equal(plan.orders[1].island, 0)
  assert.equal(plan.loads[1], 2)
  assert.ok(plan.synergies.length >= 1, 'Vex+Roo plan triggers planned Wingman Synergy!')
  assert.equal(plan.orders[0].action, 'pickup')
  assert.notEqual(plan.orders[0].island, 0)

  // Pinned player override for Pip is respected
  const pinnedPlan = await harness.planWing(s, {
    pinnedOrders: [{ action: 'pickup', island: 2 }, null, null],
    withRadio: false,
  })
  assert.equal(pinnedPlan.orders[0].island, 2)
  assert.equal(pinnedPlan.pilots[0].pinned, true)
})

test('HTTP server serves assets and all Wave 1 + Wave 2 API endpoints (/api/mission/generate, /api/pilot/proposal, /api/squad, etc.)', async () => {
  const harness = createWingHarness({ manualOnly: true })
  const server = createAppServer({ harness })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    // Health
    const healthRes = await fetch(`${base}/api/health`)
    assert.equal(healthRes.status, 200)
    const health = await healthRes.json()
    assert.equal(health.ok, true)
    assert.equal(health.tinker.provider, 'tinker')

    // Custom Mission Forge endpoint
    const forgeRes = await fetch(`${base}/api/mission/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        prompt: 'A blizzard over Frost Point and Coral Spire with two VIP Medics and scarce fuel',
      }),
    })
    assert.equal(forgeRes.status, 200)
    const forged = await forgeRes.json()
    assert.equal(forged.ok, true)
    assert.equal(forged.solvability.solvable, true)

    // Plan on the freshly forged custom mission!
    const customState = start(0, { customMission: forged.mission })
    const planRes = await fetch(`${base}/api/plan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state: customState, withRadio: false }),
    })
    assert.equal(planRes.status, 200)
    const plan = await planRes.json()
    assert.equal(plan.orders.length, 3)

    // Autonomous Pilot Self-Upgrade Proposal + Decide endpoint
    const propRes = await fetch(`${base}/api/pilot/proposal`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pilot: 'vex', state: customState }),
    })
    assert.equal(propRes.status, 200)
    const prop = await propRes.json()
    assert.equal(prop.ok, true)
    assert.ok(prop.proposalId && prop.rehearsal.ok)

    const decideRes = await fetch(`${base}/api/pilot/proposal/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ proposalId: prop.proposalId, decision: 'approve' }),
    })
    assert.equal(decideRes.status, 200)
    const decided = await decideRes.json()
    assert.equal(decided.approved, true)
    assert.equal(decided.revision.version, 2)

    // Squad snapshot
    const squadRes = await fetch(`${base}/api/squad`)
    assert.equal(squadRes.status, 200)
    const squad = await squadRes.json()
    assert.ok(squad.pilots.vex.trust > 50)

    // Doctrine inspection & rollback
    const docRes = await fetch(`${base}/api/doctrine/vex`)
    assert.equal(docRes.status, 200)
    const doc = await docRes.json()
    assert.equal(doc.pilot, 'vex')
    assert.equal(doc.current.version, 2)
    assert.equal(doc.rehearsal.ok, true)

    const rbOk = await fetch(`${base}/api/rollback`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pilot: 'vex' }),
    })
    assert.equal(rbOk.status, 200)
    assert.equal((await rbOk.json()).current.version, 1)

    const rbFail = await fetch(`${base}/api/rollback`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pilot: 'vex' }),
    })
    assert.equal(rbFail.status, 409)

    // Debrief (manual fallback)
    const debRes = await fetch(`${base}/api/debrief`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state: start(0) }),
    })
    assert.equal(debRes.status, 200)
    const deb = await debRes.json()
    assert.ok(deb.diagnosis && deb.proposedDirective)

    // Static assets
    const idx = await fetch(`${base}/`)
    assert.equal(idx.status, 200)
    assert.match(await idx.text(), /Mission Forge/)
  } finally {
    server.close()
    await harness.close()
  }
})

test('ctx.aero.vector() computes exact 3D spatial vectors, windDot, crosswindLoad, projectedFuel & turbulenceRisk inside QuickJS', async () => {
  // Mission 2 (Thunderhead): Turn 1 has lightning at Pine Peak (0), gust at Rose Rock (2), tailwind at Frost Point (3)
  const s = start(2)
  const hostVecTail = computeAeroVector(s, 0, 'base', 'frost-point', null)
  const fp = ISLANDS[3].pos
  assert.equal(hostVecTail.dx, fp.x)
  assert.equal(hostVecTail.dz, fp.z)
  assert.ok(Math.abs(hostVecTail.dist - Math.hypot(fp.x, fp.y, fp.z)) < 0.01)
  assert.ok(hostVecTail.windDot > 0.5, 'Tailwind corridor yields strong positive windDot')
  assert.equal(hostVecTail.projectedFuel, 1, 'Tailwind discounts outer Frost Point to 1 fuel')

  const hostVecStorm = computeAeroVector(s, 1, 'base', 'pine-peak', null)
  const hostVecShielded = computeAeroVector(s, 1, 'base', 'pine-peak', 0)
  assert.ok(hostVecStorm.turbulenceRisk >= 0.5, 'Unshielded lightning elevates turbulenceRisk')
  assert.equal(hostVecShielded.turbulenceRisk, 0.05, 'Aegis Dome reduces turbulenceRisk to 0.05')

  const hostVecGust = computeAeroVector(s, 1, 'base', 'rose-rock', null)
  assert.ok(hostVecGust.crosswindLoad > 0.25, 'Heavy gust creates measurable crosswindLoad')

  // Verify windVectorAtPoint returns continuous finite vectors across the 3D archipelago
  const wv = windVectorAtPoint(s, fp.x * 0.5, fp.z * 0.5)
  assert.ok(Number.isFinite(wv.wx) && Number.isFinite(wv.wz) && wv.speed > 0)

  // Execute directly inside QuickJS guest sandbox and compare exact parity with host math
  const obs = buildPilotObservation(s, 0)
  const out = await run(
    `const vTail = ctx.aero.vector('base', 'frost-point')
     const vHop = ctx.aero.vector('pine-peak', 'honey-hill')
     const vStorm = ctx.aero.vector('base', 'pine-peak')
     ctx.state.capture = { vTail, vHop, vStorm }
     return ctx.pickIsland('honey-hill', 'aero vector check')`,
    structuredClone(obs),
    { install: installPilotHelpers, name: 'plan', steps: 1200 },
  )
  assert.equal(out.kind, 'done')
  assert.deepEqual(out.state.capture.vTail, hostVecTail, 'QuickJS ctx.aero.vector matches host exact 3D math')
  assert.equal(out.state.capture.vHop.dx, 14.8, 'Pine Peak (-7.4) to Honey Hill (+7.4) dx is 14.8')
  assert.equal(out.state.capture.vHop.dz, 0)
  assert.ok(out.state.capture.vStorm.turbulenceRisk >= 0.5)
})

test('ctx.aero.fuelIntegral() accurately simulates multi-hop fuel reserves, Thermal Updrafts, Fuel Canisters & base recharge', async () => {
  const custom = normalizeCustomMission({
    name: 'Fuel Integral Lab',
    theme: 'golden',
    beds: [
      [2, 5, false, false, false],
      [2, 5, false, false, false],
      [2, 5, false, false, false],
      [2, 5, false, false, true], // Frost Point: outer (dist 2) + Emergency Fuel Canister (+2 fuel)!
      [2, 5, false, false, false], // Coral Spire: outer (dist 2)
      [2, 5, false, false, false],
    ],
    thermal: ['coral-spire', 'frost-point'], // Turn 1 thermal at Coral Spire (+1 fuel & +1 speedBoost!)
    tailwind: [],
    gust: [],
    lightning: [],
    cyclone: [],
  })
  const s = start(0, { customMission: custom })
  s.fuel[0] = 2 // Pip starts with only 2 fuel!

  // Route A: Coral Spire (cost 2, T1 thermal +1 fuel & +1 speed -> fuel 1) -> Frost Point (cost 2-1=1 -> fuel 0, canister +2 & T2 thermal +1 -> fuel 3, +1 speed) -> Amber Mesa (cost 1 -> fuel 2)!
  const fiThermalCanister = computeFuelIntegral(s, 0, ['coral-spire', 'frost-point', 'amber-mesa'])
  assert.equal(fiThermalCanister.feasible, true, 'Thermal + Canister makes 3-hop outer sortie feasible from 2 fuel!')
  assert.equal(fiThermalCanister.minReserve, 0)
  assert.equal(fiThermalCanister.thermalGain, 2, 'Turn 1 coral-spire thermal + Turn 2 frost-point thermal = +2 fuel')
  assert.equal(fiThermalCanister.canisterRefill, 2)

  // Route B: Amber Mesa (cost 2 -> fuel 0) -> Coral Spire (cost 2 -> -2) is infeasible!
  const fiInfeasible = computeFuelIntegral(s, 0, ['amber-mesa', 'coral-spire'])
  assert.equal(fiInfeasible.feasible, false)
  assert.ok(fiInfeasible.minReserve < 0)

  // Route C: Amber Mesa -> 'base' recharge -> Coral Spire is feasible!
  const fiWithRefuel = computeFuelIntegral(s, 0, ['amber-mesa', 'base', 'coral-spire'])
  assert.equal(fiWithRefuel.feasible, true)
  assert.equal(fiWithRefuel.minReserve, 0)

  // Execute inside QuickJS guest sandbox and assert exact match
  const obs = buildPilotObservation(s, 0)
  const out = await run(
    `const a = ctx.aero.fuelIntegral(['coral-spire', 'frost-point', 'amber-mesa'])
     const b = ctx.aero.fuelIntegral(['amber-mesa', 'coral-spire'])
     ctx.state.fi = { a, b }
     return a.feasible ? ctx.pickIsland('coral-spire', 'fuel-integral verified') : ctx.refuel()`,
    structuredClone(obs),
    { install: installPilotHelpers, name: 'plan', steps: 1200 },
  )
  assert.equal(out.kind, 'done')
  assert.equal(out.value.islandId, 'coral-spire')
  assert.deepEqual(out.state.fi.a, fiThermalCanister)
  assert.equal(out.state.fi.b.feasible, false)
})

test('ctx.aero.stormForecast() predicts 2 turns of rotating weather, cyclone intensification risk & closing deadlines', async () => {
  // Mission 2 (Thunderhead): gust=[2,3,4,0,1], lightning=[0,1,3,4,2], thermal=[1,2,4,3,1]
  const s = start(2)
  const fcHost = stormForecast(s, 2)
  assert.equal(fcHost.length, 2)
  assert.equal(fcHost[0].turn, 2)
  assert.equal(fcHost[0].turnsAhead, 1)
  assert.equal(fcHost[0].gustIsland, 'frost-point')
  assert.equal(fcHost[0].lightningIsland, 'honey-hill')
  assert.equal(fcHost[0].thermalIsland, 'rose-rock')
  assert.ok(fcHost[0].closingIslands.includes('honey-hill'), 'Honey Hill closes on Turn 2')
  assert.equal(fcHost[1].turn, 3)
  assert.equal(fcHost[1].lightningIsland, 'frost-point')

  // Verify inside QuickJS
  const obs = buildPilotObservation(s, 2)
  const out = await run(
    `const fc = ctx.aero.stormForecast(2)
     ctx.state.fc = fc
     return ctx.shieldIsland('pine-peak', 'forecast verified')`,
    structuredClone(obs),
    { install: installPilotHelpers, name: 'plan', steps: 1200 },
  )
  assert.equal(out.kind, 'done')
  assert.deepEqual(out.state.fc, fcHost)
})

test('ctx.radio.broadcast() & ctx.radio.inbox() exchange structured deconfliction packets across Vex -> Roo -> Pip', async () => {
  const harness = createWingHarness({ manualOnly: true, autoLiveCoding: false })
  const s = start(2) // Thunderhead: Vex shields Pine Peak (0), Roo heavy-lifts Pine Peak, Pip scouts elsewhere
  const plan = await harness.planWing(s, { withRadio: false })

  assert.ok(Array.isArray(plan.radioPackets) && plan.radioPackets.length >= 3, 'All 3 pilots broadcast structured packets')
  const aegisPkt = plan.radioPackets.find((p) => p.from === 'Vex' && p.tag === 'aegis-lock')
  const heavyPkt = plan.radioPackets.find((p) => p.from === 'Roo' && p.tag === 'heavy-claim')
  const scoutPkt = plan.radioPackets.find((p) => p.from === 'Pip' && (p.tag === 'scout-route' || p.tag === 'flare-cover'))
  assert.ok(aegisPkt && aegisPkt.payload.islandId === 'pine-peak', 'Vex broadcast aegis-lock on pine-peak')
  assert.ok(heavyPkt && heavyPkt.payload.islandId === 'pine-peak', 'Roo read aegis-lock and broadcast heavy-claim')
  assert.ok(scoutPkt && scoutPkt.payload.islandId !== 'pine-peak', 'Pip deconflicted via radio bus')

  // Verify planWing also includes live aero telemetry & 2-turn stormForecast
  assert.equal(plan.stormForecast.length, 2)
  assert.ok(plan.pilots[1].aero?.vector && plan.pilots[1].aero?.fuelIntegral, 'Roo plan includes aero vector & fuelIntegral')
})

test('createLiveCodingLoop continuously authors, verifies, hot-swaps, rejects bad code & streams via /api/coding-stream', async () => {
  const harness = createWingHarness({ manualOnly: true, liveCodingCooldownMs: 0, autoLiveCoding: true })
  assert.equal(harness.stores.vex.current().version, 1)

  // 1. Trigger live coding upgrade for Vex after a cyclone hit
  const res = await harness.triggerLiveCoding({
    pilot: 'vex',
    reason: 'cyclone-hit',
    context: { summary: 'Cyclone intensified over Pine Peak' },
    force: true,
  })
  assert.equal(res.ok, true)
  assert.equal(harness.stores.vex.current().version, 2, 'Vex hot-swapped to verified v2 doctrine')
  assert.match(harness.stores.vex.code(), /ctx\.aero\.(stormForecast|vector)/)
  assert.equal(res.status.acceptedSyntheses, 1)
  assert.equal(res.status.stage, 'swapped')

  // 2. Verify bad synthesized code is cleanly rejected without breaking active doctrine
  const rejectingHarness = createWingHarness({
    manualOnly: true,
    liveCodingCooldownMs: 0,
    liveSynthesizer: async () => ({ code: 'return ctx.notARealMethod()', note: 'Broken draft' }),
  })
  const bad = await rejectingHarness.triggerLiveCoding({ pilot: 'pip', reason: 'bad-draft', force: true })
  assert.equal(bad.ok, false)
  assert.equal(rejectingHarness.stores.pip.current().version, 1, 'Active doctrine stayed on safe v1')
  assert.equal(bad.status.rejectedSyntheses, 1)
  assert.equal(bad.status.stage, 'rejected')

  // 3. Verify HTTP endpoints: /api/coding-stream (JSON + SSE), /api/coding/trigger, and /api/squad liveCoding status
  const server = createAppServer({ harness })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    const streamJson = await (await fetch(`${base}/api/coding-stream`)).json()
    assert.equal(streamJson.ok, true)
    assert.equal(streamJson.pilots.vex.version, 2)
    assert.ok(streamJson.events.some((e) => e.agentId === 'vex' && e.stage === 'swapped'))

    const trigRes = await fetch(`${base}/api/coding/trigger`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pilot: 'roo', reason: 'relic-turbulence', force: true }),
    })
    assert.equal(trigRes.status, 200)
    const trig = await trigRes.json()
    assert.equal(trig.ok, true)
    assert.equal(trig.status.version, 2)

    const squad = await (await fetch(`${base}/api/squad`)).json()
    assert.equal(squad.liveCoding.pilots.vex.version, 2)
    assert.equal(squad.liveCoding.pilots.roo.version, 2)

    // Verify SSE /api/coding-stream?stream=1 streams initial snapshot event cleanly
    const ctrl = new AbortController()
    const sseRes = await fetch(`${base}/api/coding-stream?stream=1`, { signal: ctrl.signal })
    assert.equal(sseRes.status, 200)
    assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/)
    const reader = sseRes.body.getReader()
    const firstChunk = new TextDecoder().decode((await reader.read()).value)
    assert.match(firstChunk, /event: snapshot/)
    assert.match(firstChunk, /"vex"/)
    ctrl.abort()
  } finally {
    server.close()
    await harness.close()
  }
})

test('legacy /dispatch suggest validates manifests strictly and handles manual, empty, and single-choice cases', async () => {
  const prev = process.env.TINY_MODEL
  try {
    process.env.TINY_MODEL = 'off'
    assert.deepEqual(await suggest({ state: start(0), pilot: 1, partner: null }), { manual: true })

    delete process.env.TINY_MODEL
    const s = start(0)
    await assert.rejects(suggest({ state: s, pilot: 5, partner: null }), /Invalid manifest/)
    await assert.rejects(suggest({ state: s, pilot: 0, partner: undefined }), /Invalid manifest/)
    await assert.rejects(suggest({ state: s, pilot: 0, partner: 9 }), /Invalid manifest/)
    await assert.rejects(suggest({ state: { ...s, level: 99 }, pilot: 0, partner: null }), /Invalid mission/)
    await assert.rejects(suggest({ state: { ...s, turn: 0 }, pilot: 0, partner: null }), /Invalid turn/)

    const oneLeft = structuredClone(s)
    for (const a of oneLeft.islands) a.left = 0
    oneLeft.islands[2].left = 1
    assert.deepEqual(await suggest({ state: oneLeft, pilot: 1, partner: null }), { target: 2 })
    assert.deepEqual(await suggest({ state: oneLeft, pilot: 0, partner: 2 }), { target: null })
  } finally {
    if (prev === undefined) delete process.env.TINY_MODEL
    else process.env.TINY_MODEL = prev
  }
})

test('Dynamic Jet-Stream Corridors grant 0-fuel free slingshots (+75 score), cause perpendicular crosswind shear, and match QuickJS ctx.aero.jetStream()', async () => {
  const custom = normalizeCustomMission({
    name: 'Jet-Stream Corridor Lab',
    theme: 'golden',
    beds: [
      [2, 5, false, false, false], // 0: pine-peak (-7.4, -4.6)
      [2, 5, false, false, false], // 1: honey-hill (+7.4, -4.6)
      [2, 5, false, false, false], // 2: rose-rock (-0.2, 7.2)
      [2, 5, false, false, false], // 3: frost-point (-11.2, 3.6)
      [2, 5, false, false, false], // 4: coral-spire (+11.2, 3.6)
      [2, 5, false, false, false], // 5: amber-mesa (0, -9.8)
    ],
    // Turn 1: Pine Peak (-7.4, -4.6) -> Honey Hill (+7.4, -4.6) — horizontal eastbound ribbon right across the north!
    // Flying base (0, 0) -> amber-mesa (0, -9.8) crosses this eastbound jet stream perpendicularly at (0, -4.6)!
    jetStream: [['pine-peak', 'honey-hill'], ['honey-hill', 'coral-spire']],
    gust: [],
    lightning: [],
    cyclone: [],
    tailwind: [],
    thermal: [],
  })
  const s = start(0, { customMission: custom })
  const jsHost = jetStreamAt(s, 0)
  assert.equal(jsHost.active, true)
  assert.equal(jsHost.fromId, 'pine-peak')
  assert.equal(jsHost.toId, 'honey-hill')
  assert.equal(jsHost.slingshotFuelCost, 0)
  assert.equal(jsHost.scoreBonus, 75)

  // Riding WITH the jet stream into Honey Hill (1) cuts fuel cost to 0 even when Pip starts at 0 fuel!
  assert.equal(fuelCost(s, 0, 1), 0, 'Jet-stream destination costs 0 fuel')
  const zeroFuelState = structuredClone(s)
  zeroFuelState.fuel[0] = 0
  const afterSlingshot = launch(zeroFuelState, [
    { action: 'pickup', island: 1 }, // 0 fuel slingshot!
    { action: 'refuel', island: null },
    { action: 'refuel', island: null },
  ])
  assert.equal(afterSlingshot.saved, 1)
  assert.equal(afterSlingshot.fuel[0], 0, 'Slingshot spent 0 fuel')
  assert.equal(afterSlingshot.jetStreamsRidden, 1)
  assert.equal(afterSlingshot.score, 100 + 75, 'Awarded +75 Jet-Stream slingshot bonus')

  // Flying perpendicular (base -> amber-mesa crosses pine-peak -> honey-hill at 90 degrees!) adds severe crosswind shear
  const vecWith = computeAeroVector(s, 0, 'base', 'honey-hill', null)
  const vecCross = computeAeroVector(s, 0, 'base', 'amber-mesa', null)
  assert.equal(vecWith.jetAlignment, 'with')
  assert.equal(vecWith.projectedFuel, 0)
  assert.equal(vecCross.jetAlignment, 'perpendicular')
  assert.ok(vecCross.crosswindLoad > vecWith.crosswindLoad + 0.6, 'Perpendicular crossing creates severe crosswindLoad')
  assert.ok(vecCross.turbulenceRisk > vecWith.turbulenceRisk + 0.25, 'Perpendicular crossing elevates turbulenceRisk')

  // Multi-hop fuelIntegral credits Turn 1 (honey-hill, 0 fuel) + Turn 2 (coral-spire, 0 fuel)!
  const fiHost = computeFuelIntegral(zeroFuelState, 0, ['honey-hill', 'coral-spire'])
  assert.equal(fiHost.feasible, true, 'Chaining 2 Jet-Stream slingshots is feasible even from 0 fuel!')
  assert.equal(fiHost.totalCost, 0)
  assert.equal(fiHost.jetStreamSavings, 3)

  // Verify exact parity inside QuickJS sandbox
  const obs = buildPilotObservation(s, 0)
  const out = await run(
    `const js = ctx.aero.jetStream(0)
     const vWith = ctx.aero.vector('base', 'honey-hill')
     const vCross = ctx.aero.vector('base', 'amber-mesa')
     const fi = ctx.aero.fuelIntegral(['honey-hill', 'coral-spire'])
     ctx.state.jetCheck = { js, vWith, vCross, fi }
     return ctx.pickIsland(js.toId, 'riding free jet stream')`,
    structuredClone(obs),
    { install: installPilotHelpers, name: 'plan', steps: 1200 },
  )
  assert.equal(out.kind, 'done')
  assert.equal(out.value.islandId, 'honey-hill')
  assert.equal(out.state.jetCheck.js.fromId, 'pine-peak')
  assert.equal(out.state.jetCheck.js.toId, 'honey-hill')
  assert.deepEqual(out.state.jetCheck.vWith, vecWith)
  assert.deepEqual(out.state.jetCheck.vCross, vecCross)
  assert.equal(out.state.jetCheck.fi.totalCost, 0)
})

test('ctx.transferFuel(partnerId, amount) enables Mid-Air Tanker Relays so Roo completes impossible outer double-sorties without returning to Base', async () => {
  const custom = normalizeCustomMission({
    name: 'Outer Double-Sortie Tanker Lab',
    theme: 'indigo',
    beds: [
      [0, 5, false, false, false],
      [0, 5, false, false, false],
      [0, 5, false, false, false],
      [2, 2, false, false, false], // 3: Frost Point (outer, dist 2)
      [2, 2, false, false, false], // 4: Coral Spire (outer, dist 2)
      [0, 5, false, false, false],
    ],
    gust: [],
    lightning: [],
    cyclone: [],
    tailwind: [],
    thermal: [],
    jetStream: [],
  })
  const s = start(0, { customMission: custom })
  // Roo only has 2 fuel — normally cannot do TWO outer-archipelago sorties (Frost Point + Coral Spire = 4 fuel) without refueling!
  s.fuel[1] = 2
  s.fuel[0] = 4 // Pip has full 4 fuel

  // Verify Pip calling ctx.transferFuel('Roo', 2) inside QuickJS!
  const rooPlan = [
    { action: 'refuel', island: null },
    { action: 'pickup', island: 3 },
    { action: 'refuel', island: null },
  ]
  const pipObs = buildPilotObservation(s, 0, rooPlan, [], {}, null, [
    { from: 'Roo', tag: 'fuel-need', payload: { pilot: 'Roo', islandId: 'frost-point', need: 2 }, turn: 1 },
  ])
  const out = await run(
    `return ctx.transferFuel('Roo', 2)`,
    structuredClone(pipObs),
    { install: installPilotHelpers, name: 'plan', steps: 1200 },
  )
  assert.equal(out.kind, 'done')
  assert.equal(out.value.action, 'transfer')
  assert.equal(out.value.transferTo, 'Roo')
  assert.equal(out.value.transferAmount, 2)
  assert.equal(out.value.islandId, 'frost-point', 'Pip auto-joins Roo at frost-point because Pip has 4 fuel >= 2 flight + 2 transfer')

  // Turn 1: Pip rendezvous with Roo at Frost Point & siphons +2 fuel mid-air!
  // Roo spends 2 fuel to reach Frost Point, receives +2 fuel mid-air -> lands with 2 fuel still intact!
  const t1 = launch(s, [
    { action: 'transfer', island: 3, transferTo: 'Roo', transferAmount: 2 },
    { action: 'pickup', island: 3 },
    { action: 'refuel', island: null },
  ])
  assert.equal(t1.saved, 2)
  assert.equal(t1.fuel[1], 2, 'Roo kept 2 fuel after outer sortie thanks to Pip mid-air tanker relay!')
  assert.equal(t1.fuel[0], 0, 'Pip spent 2 flight + 2 transferred = 4 fuel')
  assert.equal(t1.fuelTransfers, 1)
  assert.equal(t1.fuelTransferredUnits, 2)
  assert.equal(t1.synergyCombos, 1, 'Mid-Air Tanker Relay triggered +150 Synergy Combo!')
  assert.equal(t1.score, 200 + 150)

  // Turn 2: Roo immediately launches a SECOND outer-archipelago sortie to Coral Spire WITHOUT returning to Base!
  const t2 = launch(t1, [
    { action: 'refuel', island: null },
    { action: 'pickup', island: 4 },
    { action: 'refuel', island: null },
  ])
  assert.equal(t2.saved, 4)
  assert.equal(t2.lost, 0)
  assert.ok(over(t2), 'Impossible outer double-sortie completed cleanly with 0 losses!')

  // Also test departure-corridor siphon unlocking an otherwise unaffordable outer sortie (Roo starts at 1 fuel!)
  const starved = structuredClone(s)
  starved.fuel[1] = 1
  const tUnlock = launch(starved, [
    { action: 'transfer', island: null, transferTo: 'Roo', transferAmount: 2 },
    { action: 'pickup', island: 3 },
    { action: 'refuel', island: null },
  ])
  assert.equal(tUnlock.saved, 2, 'Mid-air transfer unlocked outer pickup for 1-fuel Roo')
  assert.equal(tUnlock.fuel[1], 1, '1 + 2 received - 2 flight = 1 fuel left')

  // Verify autonomous Seed Doctrines coordinate fuel-need -> ctx.transferFuel via planWing!
  const harness = createWingHarness({ manualOnly: true, autoLiveCoding: false })
  const sAuto = start(0, { customMission: custom })
  sAuto.islands[3].end = 4
  sAuto.islands[4].end = 4
  sAuto.fuel[1] = 2 // Roo will broadcast 'fuel-need' (endFuel=0, outerPending=true)
  const plan = await harness.planWing(sAuto, { withRadio: false })
  assert.ok(plan.radioPackets.some((p) => p.from === 'Roo' && p.tag === 'fuel-need'), 'Roo broadcast fuel-need packet')
  assert.equal(plan.orders[0].action, 'transfer', 'Pip autonomously responded with Mid-Air Fuel Transfer!')
  assert.equal(plan.orders[0].transferTo, 'Roo')

  // Verify Squad Memory records fuelTransfers & unlocks Sky Tanker trait
  const sq = harness.recordSortieOutcome(t1)
  assert.ok(sq.pilots.pip.traits.includes('Sky Tanker'), 'Unlocked Pip Sky Tanker Callsign Trait')

  // Verify TypeScript contract check accepts ctx.transferFuel('Roo', 2)
  const ver = await harness.verifyDoctrine(
    'pip',
    `const req = ctx.radio.inbox('fuel-need')
if (req.length && ctx.fuel >= 2) return ctx.transferFuel('Roo', 2)
const a = ctx.islands.find((x) => x.canReach && x.load > 0)
return a ? ctx.pickIsland(a.id) : ctx.refuel()`,
  )
  assert.equal(ver.ok, true, `transferFuel doctrine failed verification: ${ver.problems.join('; ')}`)
})

test('Mayday Distress Drift shifts stranded rafts between adjacent islands, updating coordinates, deadlines & stormForecast dynamically', async () => {
  const custom = normalizeCustomMission({
    name: 'Mayday Drift Lab',
    theme: 'crimson',
    beds: [
      [2, 4, false, false, false], // 0: pine-peak
      [2, 4, false, false, false], // 1: honey-hill
      [2, 3, false, false, false], // 2: rose-rock -> drifts 1 puff to coral-spire (4) on Turn 1!
      [0, 5, false, false, false],
      [1, 5, false, false, false], // 4: coral-spire
      [0, 5, false, false, false],
    ],
    drift: [{ turn: 1, from: 'rose-rock', to: 'coral-spire', puffs: 1, deadlineDelta: 0 }],
    gust: [],
    lightning: [],
    cyclone: [],
    tailwind: [],
    thermal: [],
  })
  const s = start(0, { customMission: custom })
  const coralPosBefore = { ...s.islands[4].pos }
  const vecBefore = computeAeroVector(s, 0, 'base', 'coral-spire', null)

  // Storm forecast exposes upcoming Turn 1 Mayday Drift!
  const fc = stormForecast(s, 2)
  assert.ok(fc[0].maydayDrift, 'Forecast predicts Mayday Drift')
  assert.equal(fc[0].maydayDrift.fromId, 'rose-rock')
  assert.equal(fc[0].maydayDrift.toId, 'coral-spire')

  // Launch Turn 1 (picking up Pine Peak, leaving Rose Rock to drift!)
  const next = launch(s, [
    { action: 'pickup', island: 0 },
    { action: 'pickup', island: 1 },
    { action: 'refuel', island: null },
  ])
  assert.equal(next.maydayDrifts, 1)
  assert.equal(next.islands[2].left, 1, 'Rose Rock lost 1 drifted raft puff')
  assert.equal(next.islands[4].left, 2, 'Coral Spire received 1 drifted raft puff')
  assert.equal(next.islands[4].end, 3, 'Coral Spire deadline tightened from 5 -> 3 to match drifted raft!')
  assert.equal(next.islands[4].driftedFrom, 'rose-rock')
  assert.notDeepEqual(next.islands[4].pos, coralPosBefore, 'Coral Spire coordinates shifted along drift current!')

  // Conservation holds strictly
  assert.equal(next.saved + next.lost + next.islands.reduce((n, a) => n + a.left, 0), total(next))

  // Aero vector reflects the dynamically updated coordinates!
  const vecAfter = computeAeroVector(next, 0, 'base', 'coral-spire', null)
  assert.notEqual(vecAfter.bearingRad, vecBefore.bearingRad, 'Dynamic drift shifted 3D flight bearing')
  assert.notEqual(vecAfter.dist, vecBefore.dist, 'Dynamic drift updated 3D flight distance')
})

test('Ash-Cloud Visibility Masks obscure telemetry until Pip/Vex clears them (+60 recon) & Mission 07 (Jet-Stream Relay) is solvable', async () => {
  const custom = normalizeCustomMission({
    name: 'Ash Veil Recon Lab',
    theme: 'volcanic',
    beds: [
      [2, 4, false, false, false],
      [2, 4, false, false, false],
      [0, 4, false, false, false],
      [2, 4, false, false, false],
      [0, 4, false, false, false],
      [0, 4, false, false, false],
    ],
    ashCloud: ['frost-point'],
    gust: [],
    lightning: [],
    cyclone: [],
    tailwind: [],
    thermal: [],
  })
  const s = start(0, { customMission: custom })

  // Roo sees frost-point as 'obscured'; Pip (Scout Lidar) sees 'recon'; after Pip broadcasts 'ash-recon', Roo sees 'recon'!
  const rooObsObscured = buildPilotObservation(s, 1)
  assert.equal(rooObsObscured.islands[3].ashCloud, true)
  assert.equal(rooObsObscured.islands[3].visibility, 'obscured')

  const pipObs = buildPilotObservation(s, 0)
  assert.equal(pipObs.islands[3].visibility, 'recon')

  const rooObsCleared = buildPilotObservation(s, 1, null, [], {}, null, [
    { from: 'Pip', tag: 'ash-recon', payload: { islandId: 'frost-point' }, turn: 1 },
  ])
  assert.equal(rooObsCleared.islands[3].visibility, 'recon')

  // Pip scouting frost-point awards +60 Ash Recon bonus!
  const next = launch(s, [
    { action: 'pickup', island: 3 },
    { action: 'pickup', island: 0 },
    { action: 'refuel', island: null },
  ])
  assert.equal(next.ashCleared, 1)
  assert.equal(next.score, 300 + 60)

  // Verify Mission 07 (Jet-Stream Relay) is 100% mechanically solvable with 0 losses!
  assert.equal(missions.length, 7)
  const check7 = checkMissionSolvability(missions[6], { maxTurns: 10, beamWidth: 40 })
  assert.equal(check7.solvable, true, `Mission 07 should be solvable: ${check7.problems.join('; ')}`)
})

test('computeSortieRating() computes accurate S / A / B / C efficiency ratings and telemetry breakdowns', () => {
  // S-rank: fast zero-loss mission with Jet-Stream slingshots, Tanker Relay, VIP, Relics & Synergies
  const sWin = start(0)
  sWin.turn = 4
  sWin.saved = total(sWin)
  sWin.lost = 0
  sWin.score = 1850
  sWin.jetStreamsRidden = 2
  sWin.fuelTransfers = 1
  sWin.synergyCombos = 2
  sWin.vipSaved = 1
  sWin.relicsSaved = 1
  sWin.totalFuelSpent = 4
  sWin.totalFuelSaved = 5
  const rS = computeSortieRating(sWin)
  assert.equal(rS.grade, 'S')
  assert.ok(rS.efficiencyPct >= 90)
  assert.equal(rS.jetStreamsRidden, 2)
  assert.equal(rS.fuelTransfers, 1)

  // C-rank: mission ended with storm losses
  const sLoss = start(0)
  sLoss.turn = 3
  sLoss.saved = 4
  sLoss.lost = 4
  const rC = computeSortieRating(sLoss)
  assert.equal(rC.grade, 'C')
  assert.ok(rC.efficiencyPct < 60)
})

test('Iteration 5 Observatory UX, Syntax Highlighting, Showcase, Camera Presets, Shortcuts & Asset Lifecycle', async () => {
  const harness = createWingHarness({ manual: true })
  const server = createAppServer({ harness })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    // Verify all static assets serve cleanly with 200 OK
    for (const assetPath of [
      '/',
      '/app.js',
      '/flight.js',
      '/sky.js',
      '/style.css',
      '/three.module.min.js',
      '/three.core.min.js',
      '/nunito.woff2',
      '/fredoka.woff2',
    ]) {
      const res = await fetch(base + assetPath)
      assert.equal(res.status, 200, `Expected 200 OK for ${assetPath}`)
      const buf = await res.arrayBuffer()
      assert.ok(buf.byteLength > 100, `Expected non-empty asset for ${assetPath}`)
    }

    const html = await (await fetch(base + '/')).text()
    const appJs = await (await fetch(base + '/app.js')).text()
    const skyJs = await (await fetch(base + '/sky.js')).text()
    const css = await (await fetch(base + '/style.css')).text()

    // 1. Flight Computer TypeScript syntax highlighter & diff styling
    assert.ok(appJs.includes('function highlightTs('), 'TypeScript syntax highlighter missing in app.js')
    assert.ok(appJs.includes('ts-aero') && appJs.includes('ts-radio') && appJs.includes('ts-action'))
    assert.ok(appJs.includes('function renderDiffLines('), 'Syntax-highlighted diff renderer missing in app.js')
    assert.ok(css.includes('.ts-aero') && css.includes('.ts-radio') && css.includes('.ts-action'))

    // 2. 1-click Auto-Fly Showcase & Quick Radio Directive Presets
    assert.ok(html.includes('id="showcase-btn"') && html.includes('id="showcase-banner"'))
    assert.ok(html.includes('id="quick-presets"'))
    assert.ok(appJs.includes('Ride Jet-Streams & Transfer Fuel to Roo'))
    assert.ok(appJs.includes('Prioritize VIP Medics & Clear Ash Clouds'))
    assert.ok(appJs.includes('Proactive Vex Cyclone Shielding'))

    // 3. Camera presets (Overview / Follow Launch) & Keyboard shortcuts
    assert.ok(html.includes('id="cam-overview"') && html.includes('id="cam-follow"'))
    assert.ok(skyJs.includes('function setCameraPreset(') && skyJs.includes('function resetMissionEffects('))
    assert.ok(skyJs.includes('function disposeJetStreamGeometry(') && skyJs.includes('function clearBursts('))
    assert.ok(appJs.includes("e.code === 'Space'") && appJs.includes("e.key === 'f'"))

    // 4. Core API endpoints return 200 OK cleanly
    const health = await (await fetch(base + '/api/health')).json()
    assert.equal(health.ok, true)
    const squad = await (await fetch(base + '/api/squad')).json()
    assert.ok(squad.pilots?.pip && squad.pilots?.roo && squad.pilots?.vex)
    const stream = await (await fetch(base + '/api/coding-stream')).json()
    assert.ok(Array.isArray(stream.events))
    assert.ok(stream.knowledge && stream.knowledge.count >= 1, 'coding-stream exposes Wing Playbook knowledge')
    const stateRes = await (await fetch(base + '/api/state')).json()
    assert.equal(stateRes.ok, true)
    assert.ok(stateRes.knowledge && stateRes.knowledge.count >= 1, '/api/state exposes Wing Playbook knowledge')

    // 5. Direct TypeScript Code Editor + Dry-Run Rehearsal endpoint
    const pipSnap = await (await fetch(base + '/api/doctrine/pip')).json()
    const dryRes = await (
      await fetch(base + '/api/doctrine/pip/code', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: pipSnap.current.code + '\n// dry-run check', note: 'Dry-run test', dryRun: true }),
      })
    ).json()
    assert.equal(dryRes.ok, true)
    assert.equal(dryRes.dryRun, true)
    assert.equal((await (await fetch(base + '/api/doctrine/pip')).json()).current.version, pipSnap.current.version)

    const commitRes = await (
      await fetch(base + '/api/doctrine/pip/code', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: pipSnap.current.code + '\n// committed via editor', note: 'Editor commit', dryRun: false }),
      })
    ).json()
    assert.equal(commitRes.ok, true)
    assert.equal(commitRes.revision.version, pipSnap.current.version + 1)
    assert.ok(commitRes.knowledge.count >= 2, 'committed editor code records lesson in Wing Playbook')

    const plan = await (
      await fetch(base + '/api/plan', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ state: start(6), withRadio: false }),
      })
    ).json()
    assert.equal(plan.orders.length, 3)
  } finally {
    await new Promise((r) => server.close(r))
    await harness.close()
  }
})
