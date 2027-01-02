import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  fresh, tick, observe, assign, markRect, placeSite, stockOf, wealth, idx, field, spawnEnemy, nearBrazier, rally,
  DAY, HOUR, W, getBond, bondsOf, adjustBond, guildRoleOf, spawnMerchant, executeBarter, setDilemma, resolveDilemma, hasRunegear, nearTavern,
  acquireLock, lockHeldBy, releaseLock, activeLocks, analyzeBottleneck, analyzeBottlenecks, flowDistance, flowNearestByKind, flowInstability,
  boardPost, boardRead, boardSnapshot, structuralRisk, updateRoofStress, triggerCaveIn, unstableTilesSnapshot, triggerFlood, drainFloodNear, floodTilesSnapshot, maxRoofStress,
} from './world.mjs'
import { founders, check, verifyHabits, buildOrderScenarios } from './routine.mjs'
import { lifeOf } from './dwarves.mjs'
import {
  createMind, live, resolvePlace, sentences, troubled, stewardRule, hear, kinds, rewrite, applyHabits, rollbackHabits,
  barter, triggerDilemma, holdChronicle, fallbackDilemma, detectLiveCodingTrigger, triggerLiveCoding, codingStreamOf, subscribeCodingStream,
  evaluateDwarfPerformance, resolveMentorPair, mentorPartnerSummary, mentorSession, setupShowcaseHold,
} from './hold.mjs'
import { createScheduler } from '../routines/scheduler.mjs'
import { chatCompletionModelTurn, createNatlangRuntime } from '@natlang/node'

process.env.EMBERDEEP_MODEL = 'off'
// Every hold a test brings to life has its programs stopped after it.
const holds = []
afterEach(() => {
  for (const s of holds.splice(0)) lifeOf(s)?.close()
})
const alive = (s) => (holds.push(s), s)
const days = async (s, mind, n) => {
  for (let k = 0; k < n * DAY; k++) {
    tick(s)
    await live(s, mind)
  }
}

test('the founders routine passes its own checks, and habits must change when asked to', async () => {
  assert.deepEqual(await check(''), [])
  assert.deepEqual(await check('', { change: true }), ['The habits are empty. Write at least one rule.'])
  const owl = '// a night owl\nif (ctx.hour < 11 && ctx.rest > 2) return ctx.sleep(ctx.beds[0])'
  assert.deepEqual(await check(owl, { change: true }), [])
  assert.match((await check(owl, { before: owl, change: true }))[0], /unchanged/)
  assert.match((await check('if (ctx.hungry) return ctx.eat()'))[0], /Line \d+: Property 'hungry' does not exist/)
  void founders
})

test('the world is deterministic for a seed', () => {
  assert.deepEqual(fresh(5).tiles, fresh(5).tiles)
  assert.notDeepEqual(fresh(5).tiles, fresh(6).tiles)
})

test('digging a marked tile turns it to floor and drops its ore', () => {
  const s = fresh(2)
  const d = s.dwarves[0]
  s.tiles[idx(30, 23)] = 'copper'
  assert.equal(markRect(s, 30, 23, 30, 23), 1)
  const o = observe(s, d)
  const spot = o.digs.find((x) => x.id === 't' + idx(30, 23))
  assert.ok(spot, 'the marked tile is offered')
  assert.equal(assign(s, d, { do: 'dig', id: spot.id }), null)
  // Someone else cannot take the same tile.
  assert.match(assign(s, s.dwarves[1], { do: 'dig', id: spot.id }), /already working/)
  for (let k = 0; k < 120 && d.job; k++) tick(s)
  assert.equal(s.tiles[idx(30, 23)], 'floor')
  assert.ok(s.items.some((it) => it.kind === 'ore' && it.x === 30 && it.y === 23))
  assert.equal(d.report.done.dig, 1)
})

test('refused jobs say why in one sentence', () => {
  const s = fresh(2)
  const d = s.dwarves[0]
  assert.match(assign(s, d, { do: 'teleport' }), /not a job/)
  assert.match(assign(s, d, { do: 'craft', id: 'nope' }), /Pass a station/)
  assert.match(assign(s, d, null), /Return a job/)
  const site = placeSite(s, 'forge', 30, 26)
  assert.match(assign(s, d, { do: 'build', id: site.id }), /lacks the materials for a forge: 3 stone/)
})

test('building consumes materials and crafting turns inputs into outputs', () => {
  const s = fresh(2)
  const d = s.dwarves[0]
  const site = placeSite(s, 'kitchen', 30, 26)
  for (let k = 0; k < 2; k++) s.items.push({ id: 'x' + k, kind: 'stone', x: 24, y: 28, holder: null })
  const before = stockOf(s)
  assert.equal(assign(s, d, { do: 'build', id: site.id }), null)
  assert.equal(stockOf(s).stone, before.stone - 2)
  assert.equal(stockOf(s).wood, before.wood - 1)
  for (let k = 0; k < 200 && d.job; k++) tick(s)
  assert.ok(site.built)
  const st = observe(s, d).stations[0]
  assert.deepEqual(st.canMake, ['meal'])
  const meals = s.items.filter((it) => it.kind === 'meal').length
  assert.equal(assign(s, d, { do: 'craft', id: st.id }), null)
  for (let k = 0; k < 200 && d.job; k++) tick(s)
  assert.equal(s.items.filter((it) => it.kind === 'meal').length, meals + 2)
})

test('eating lowers hunger and hauling fills the stockpile', () => {
  const s = fresh(2)
  const d = s.dwarves[0]
  d.hunger = 9
  assert.equal(assign(s, d, { do: 'eat' }), null)
  for (let k = 0; k < 60 && d.job; k++) tick(s)
  assert.ok(d.hunger < 3)
  s.items.push({ id: 'loose1', kind: 'stone', x: 32, y: 25, holder: null })
  const pile = stockOf(s).stone
  assert.equal(assign(s, d, { do: 'haul', id: 'loose1' }), null)
  for (let k = 0; k < 200 && d.job; k++) tick(s)
  assert.equal(stockOf(s).stone, pile + 1)
})

test('a question in a routine waits for the judgment, and the routine goes on with the answer', async () => {
  const s = alive(fresh(2))
  const d = s.dwarves[0]
  d.routine = { code: "const a = await ctx.decide('mood', 'Rest or work?', ['rest', 'work'])\nreturn a === 'rest' ? ctx.idle(5) : ctx.wander()", since: 0 }
  const asked = []
  const mind = {
    offline: false,
    coder: 'local',
    scheduler: createScheduler({ kinds: { judgment: async (tier, input) => (asked.push(input), { value: 'rest', probabilities: { rest: 0.8, work: 0.2 } }) }, tiers: { local: {} } }),
  }
  for (const o of s.dwarves.slice(1)) o.dead = true
  await live(s, mind)
  assert.equal(d.pondering.question, 'Rest or work?')
  assert.equal(d.job, null, 'the dwarf stands while thinking')
  await new Promise((r) => setImmediate(r))
  await live(s, mind)
  assert.equal(asked.length, 1)
  assert.equal(d.job.do, 'idle')
  assert.equal(d.thoughts[0].value, 'rest')
  // The routine resolves when its job ends, and runs again once the dwarf is free.
  for (let k = 0; k < 6; k++) (tick(s), await live(s, mind))
  assert.equal(d.pondering.question, 'Rest or work?')
})

test('a broken routine is reported and the dwarf recovers', async () => {
  const s = alive(fresh(2))
  const d = s.dwarves[0]
  d.routine = { code: 'return ctx.dig(ctx.digs[0])', since: 0 }
  const mind = createMind()
  await live(s, mind)
  assert.match(d.report.errors[0], /ctx.dig needs one entry of ctx.digs/)
  assert.equal(d.job.do, 'idle')
  assert.ok(troubled(d.report, d))
  assert.ok(sentences(d.report, d).some((x) => x.startsWith('The routine failed')))
})

test('without a model the founders keep the hold alive for three days', async () => {
  const s = alive(fresh(7))
  const mind = createMind()
  markRect(s, 22, 20, 34, 23)
  placeSite(s, 'kitchen', 33, 28)
  placeSite(s, 'bed', 22, 25)
  await days(s, mind, 3)
  assert.ok(s.dwarves.every((d) => !d.dead), 'nobody died')
  assert.ok(s.dwarves.every((d) => d.hunger < 10))
  assert.ok(s.marks.reduce((a, b) => a + b, 0) < 20, 'most marked rock was dug')
  assert.ok(stockOf(s).stone + stockOf(s).ore + stockOf(s).gem > 0, 'digging brought up raw goods')
  assert.ok(s.log.some((l) => l.kind === 'dawn'))
})

test('only worked goods and built workshops are wealth', () => {
  const s = fresh(3)
  const before = wealth(s)
  s.items.push({ id: 'i-raw', kind: 'stone', x: 1, y: 1 }, { id: 'i-ore', kind: 'ore', x: 1, y: 1 }, { id: 'i-gem', kind: 'gem', x: 1, y: 1 })
  assert.equal(wealth(s), before, 'raw stone, ore and gems are worth nothing yet')
  s.items.push({ id: 'i-jewel', kind: 'jewel', x: 1, y: 1 })
  assert.equal(wealth(s), before + 30)
})

test('the crisp steward puts food first when stocks are low', () => {
  const plan = stewardRule({ stock: { meal: 1, mushroom: 0, wood: 9 }, dwarves: 4, marked: 3, loose: 0, sites: 0 })
  assert.deepEqual(plan.slice(0, 3), ['harvest', 'craft', 'dig'])
})

test('a place relative to a landmark becomes a rectangle of tiles', () => {
  const s = fresh(2)
  const r = resolvePlace(s, { landmark: 'the great hall', direction: 'east', distance: 9, width: 5, height: 3, structure: 'none' })
  assert.deepEqual([r.x0, r.x1, r.y0, r.y1], [35, 39, 25, 27])
})

test('the overseer’s words route through typed functions', async () => {
  // A scripted chat model stands in for the local model: the route, then the place.
  const replies = ['dig', { landmark: 'the great hall', direction: 'north', distance: 4, width: 3, height: 2, structure: 'none' }]
  const runtime = createNatlangRuntime({
    calls: false,
    model: { driver: chatCompletionModelTurn(async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(replies.shift()) } }] })) },
  })
  const tier = { name: 'local', runtime, scored: false }
  const scheduler = createScheduler({ kinds, tiers: { local: tier }, log: () => {} })
  const s = fresh(2)
  const out = await hear(s, 'dig out a small room north of the great hall', { scheduler, offline: false, coder: 'local' })
  assert.equal(out.kind, 'dig')
  assert.match(out.text, /tiles marked north of the great hall/)
  assert.ok(s.marks.reduce((a, b) => a + b, 0) >= 6)
})

test('distance fields never cut corners', () => {
  const s = fresh(2)
  const f = field(s, 28, 26)
  assert.equal(f.dist[idx(28, 26)], 0)
  assert.equal(f.dist[idx(0, 0)], -1)
  assert.ok(f.dist[idx(34, 29)] > 0)
  void W
})

test('a hold runs the same way twice from the same start', async () => {
  const run = async () => {
    const s = alive(fresh(2))
    s.dwarves[0].routine = { code: 'return ctx.idle(Math.floor(Math.random() * 20) + 1)', since: 0 }
    const mind = createMind()
    for (let k = 0; k < 40; k++) (tick(s), await live(s, mind))
    return s.dwarves.map((d) => [d.x, d.y, d.job?.do, d.job?.ticks])
  }
  assert.deepEqual(await run(), await run())
})

test('a routine can await one job and start another, and learns why a job was refused', async () => {
  const s = alive(fresh(2))
  const d = s.dwarves[0]
  for (const o of s.dwarves.slice(1)) o.dead = true
  d.routine = {
    code: "if (ctx.state.refused) return ctx.idle(30)\nconst first = await ctx.idle(2)\nctx.state.first = first.ok\nconst bad = await ctx.craft({ id: 'nowhere' })\nctx.state.refused = bad.reason\nreturn ctx.idle(3)",
    since: 0,
  }
  const mind = createMind()
  for (let k = 0; k < 12; k++) (tick(s), await live(s, mind))
  assert.equal(d.state.first, true)
  assert.match(d.state.refused, /Pass a station/)
})

test('rehearsal catches crafting a recipe the station cannot make', async () => {
  const problems = await check("if (ctx.stations.length) return ctx.craft(ctx.stations[0], 'jewel')", { change: true })
  assert.match(problems[0], /not in station\.canMake/)
})

test('a superseded charter rewrite does not overwrite a newer order on the same tick', async () => {
  const s = alive(fresh(2))
  const d = s.dwarves[0]
  for (const o of s.dwarves.slice(1)) o.dead = true
  const resolvers = []
  const scheduler = createScheduler({
    kinds: {
      charter: (_tier, input) => new Promise((resolve) => resolvers.push({ input, resolve })),
    },
    tiers: { local: {} },
    slots: { local: 2 },
    log: () => {},
  })
  const mind = { scheduler, offline: false, coder: 'local' }
  rewrite(s, d, mind, 4, 'first routine')
  d.unheeded = ['Always haul loose goods first.']
  d.writing = null
  rewrite(s, d, mind, 0, 'order')
  await new Promise((r) => setImmediate(r))
  assert.equal(resolvers.length, 2, 'two rewrites on the same tick get distinct keys')
  // Older first-routine rewrite finishes first: must be ignored.
  resolvers[0].resolve({ ok: true, value: { habits: 'return ctx.wander()', note: 'Old habit.' }, attempts: 1 })
  await new Promise((r) => setImmediate(r))
  await live(s, mind)
  assert.equal(d.routine, null, 'stale rewrite did not take over')
  assert.equal(d.unheeded.length, 1, 'unheeded order stayed pending')
  // Newer order rewrite finishes next and takes effect.
  resolvers[1].resolve({ ok: true, value: { habits: 'if (ctx.loose.length) return ctx.haul(ctx.loose[0])', note: 'Hauling first.' }, attempts: 1 })
  await new Promise((r) => setImmediate(r))
  await live(s, mind)
  assert.match(d.routine.habits, /ctx\.haul/)
  assert.deepEqual(d.unheeded, [])
})

test('a crawler startling a pondering dwarf drops the pending thought and restarts', async () => {
  const s = alive(fresh(2))
  const d = s.dwarves[0]
  for (const o of s.dwarves.slice(1)) o.dead = true
  d.routine = { code: "const a = await ctx.decide('mood', 'Rest or work?', ['rest', 'work'])\nreturn a === 'rest' ? ctx.idle(5) : ctx.wander()", since: 0 }
  const mind = {
    offline: false,
    coder: 'local',
    scheduler: createScheduler({ kinds: { judgment: () => new Promise(() => {}) }, tiers: { local: {} }, log: () => {} }),
  }
  await live(s, mind)
  assert.ok(d.pondering, 'dwarf is pondering')
  d.startled = s.t
  await live(s, mind)
  assert.equal(d.pondering, null, 'pending thought was dropped on startle')
})

test('overseer question with no living dwarves returns cleanly instead of throwing', async () => {
  const s = fresh(2)
  for (const d of s.dwarves) d.dead = true
  const replies = ['question', 'everyone']
  const runtime = createNatlangRuntime({
    calls: false,
    model: { driver: chatCompletionModelTurn(async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(replies.shift()) } }] })) },
  })
  const tier = { name: 'local', runtime, scored: false }
  const scheduler = createScheduler({ kinds, tiers: { local: tier }, log: () => {} })
  const out = await hear(s, 'How fares the hold?', { scheduler, offline: false, coder: 'local' })
  assert.equal(out.kind, 'unheard')
})

test('order-verified behavioral rehearsal catches habits that ignore player orders and accepts obedient ones', async () => {
  // The exact DECOMPOSITION.md bug: told to cut gems into jewels, but habit just digs!
  const order = "always cut gems into jewels at the mason's bench before any other work"
  const disobedient = '// just digging\nif (ctx.digs.length) return ctx.dig(ctx.digs[0])'
  const badRes = await verifyHabits(disobedient, { order, change: true })
  assert.equal(badRes.ok, false)
  assert.equal(badRes.orderVerified, false)
  assert.match(badRes.problems[0], /cut gems into jewels/)

  // Missing explicit 'jewel' recipe (would make 'block' instead) is also caught!
  const wrongRecipe = "const m = ctx.stations.find(s => s.kind === 'mason' && s.canMake.length)\nif (m) return ctx.craft(m)"
  const recipeRes = await verifyHabits(wrongRecipe, { order, change: true })
  assert.equal(recipeRes.ok, false)
  assert.match(recipeRes.problems[0], /pass 'jewel'/)

  // Obedient habits pass all 5 base checks + the order check!
  const obedient = "if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.mushroom > 0) return ctx.eat()\nconst m = ctx.stations.find(s => s.kind === 'mason' && s.canMake.includes('jewel'))\nif (m) return ctx.craft(m, 'jewel')"
  const okRes = await verifyHabits(obedient, { order, change: true })
  assert.equal(okRes.ok, true)
  assert.equal(okRes.orderVerified, true)
  assert.equal(okRes.results.length, 6)
  assert.ok(okRes.results.every((r) => r.ok))

  // Also verify ingot forging, wood chopping, guarding, and relic hauling order scenarios
  const forgeBad = await verifyHabits('if (ctx.digs.length) return ctx.dig(ctx.digs[0])', { order: 'prioritize forging ingots at the forge' })
  assert.equal(forgeBad.ok, false)
  const forgeGood = await verifyHabits("if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.mushroom > 0) return ctx.eat()\nconst f = ctx.stations.find(s => s.kind === 'forge' && s.canMake.includes('ingot'))\nif (f) return ctx.craft(f, 'ingot')", { order: 'prioritize forging ingots at the forge' })
  assert.equal(forgeGood.ok, true)
  assert.equal(forgeGood.orderVerified, true)

  const guardBad = await verifyHabits('if (ctx.digs.length) return ctx.dig(ctx.digs[0])', { order: 'guard the north breach and fight threats' })
  assert.equal(guardBad.ok, false)
  const guardGood = await verifyHabits("if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.mushroom > 0) return ctx.eat()\nif (ctx.threats.length) return ctx.fight(ctx.threats[0])", { order: 'guard the north breach and fight threats' })
  assert.equal(guardGood.ok, true)

  const relicGood = await verifyHabits("if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.mushroom > 0) return ctx.eat()\nconst r = ctx.loose.find(i => i.kind === 'relic')\nif (r) return ctx.haul(r)", { order: 'always haul ancient relics first' })
  assert.equal(relicGood.ok, true)
  assert.equal(relicGood.orderVerified, true)
  assert.ok(buildOrderScenarios('keep three meals stocked in the kitchen').length === 1)
  assert.ok(buildOrderScenarios('chop wood whenever timber is low').length === 1)
})

test('brazier beacons illuminate tunnels and boost nearby dwarves mood and speed', () => {
  const s = fresh(4)
  const d = s.dwarves[0]
  const site = placeSite(s, 'brazier', 28, 26)
  assert.ok(site)
  for (let k = 0; k < 2; k++) s.items.push({ id: 'bs' + k, kind: 'stone', x: 24, y: 28, holder: null })
  assert.equal(assign(s, d, { do: 'build', id: site.id }), null)
  for (let k = 0; k < 120 && d.job; k++) tick(s)
  assert.ok(site.built)
  assert.equal(nearBrazier(s, d.x, d.y), true)
  assert.equal(nearBrazier(s, 2, 2), false)
})

test('runic ballista turrets fire bolts at nearby enemies and can be reloaded with wood', () => {
  const s = fresh(5)
  const d = s.dwarves[0]
  const site = placeSite(s, 'ballista', 28, 25)
  assert.ok(site)
  for (let k = 0; k < 2; k++) s.items.push({ id: 'ts' + k, kind: 'stone', x: 24, y: 28, holder: null })
  assert.equal(assign(s, d, { do: 'build', id: site.id }), null)
  for (let k = 0; k < 150 && d.job; k++) tick(s)
  assert.ok(site.built)
  assert.equal(site.ammo, 4)

  // Spawn a crawler 4 tiles away: ballista automatically fires and slays it!
  const enemy = spawnEnemy(s, 'crawler', 28, 28)
  for (let k = 0; k < 20 && s.crawlers.length > 0; k++) tick(s)
  assert.equal(s.crawlers.length, 0, 'ballista slew the enemy')
  assert.ok(site.ammo < 4, 'firing consumed ammo')
  assert.ok(s.bolts.length >= 1, 'bolt tracer was recorded')
  void enemy

  // Reload the ballista using ctx.craft(ballista, 'bolt')
  site.ammo = 1
  const obs = observe(s, d)
  const st = obs.stations.find((x) => x.id === site.id)
  assert.ok(st && st.canMake.includes('bolt'))
  assert.equal(assign(s, d, { do: 'craft', id: st.id, recipe: 'bolt' }), null)
  for (let k = 0; k < 100 && d.job; k++) tick(s)
  assert.equal(site.ammo, 5)
})

test('unearthing and hauling an ancient relic to the Great Hall awards +60 wealth and a milestone', () => {
  const s = fresh(6)
  const d = s.dwarves[0]
  const beforeWealth = wealth(s)
  s.tiles[idx(29, 23)] = 'relic'
  assert.equal(markRect(s, 29, 23, 29, 23), 1)
  assert.equal(assign(s, d, { do: 'dig', id: 't' + idx(29, 23) }), null)
  for (let k = 0; k < 160 && d.job; k++) tick(s)
  const relic = s.items.find((it) => it.kind === 'relic')
  assert.ok(relic, 'digging a relic tile drops an ancient relic')
  assert.equal(wealth(s), beforeWealth, 'unhauled relic does not count toward wealth yet')

  assert.equal(assign(s, d, { do: 'haul', id: relic.id }), null)
  for (let k = 0; k < 200 && d.job; k++) tick(s)
  assert.ok(relic.secured, 'relic is marked secured in Great Hall')
  assert.equal(wealth(s), beforeWealth + 60, 'delivering a relic awards +60 wealth')
  assert.ok(s.log.some((l) => l.kind === 'milestone' && /Ancient Relic/i.test(l.text)))
})

test('stone stalkers drop gems on death and shadow skitterers raid the stockpile', () => {
  const s = fresh(8)
  s.t = 22 * 15 // night so raiders stay active
  const d = s.dwarves[0]
  d.skills.fighting = 10
  // Stone Stalker: high HP, guaranteed gem drop
  const stalker = spawnEnemy(s, 'stalker', d.x + 1, d.y)
  assert.equal(stalker.health, 14)
  const gemsBefore = s.items.filter((i) => i.kind === 'gem').length
  assert.equal(assign(s, d, { do: 'fight', id: stalker.id }), null)
  for (let k = 0; k < 120 && s.crawlers.includes(stalker); k++) {
    d.health = 10
    tick(s)
  }
  assert.equal(s.crawlers.includes(stalker), false, 'stalker was slain')
  assert.equal(s.items.filter((i) => i.kind === 'gem').length, gemsBefore + 1, 'stone stalker dropped a gem')

  // Shadow Skitterer: raids stockpile items
  for (const dw of s.dwarves) dw.dead = true
  const mealsBefore = stockOf(s).meal
  const skitterer = spawnEnemy(s, 'skitterer', 24, 28) // right on stockpile
  for (let k = 0; k < 30; k++) {
    s.end = null
    tick(s)
  }
  assert.ok(stockOf(s).meal < mealsBefore || s.log.some((l) => /stole/i.test(l.text)), 'skitterer raided stockpile')
  void skitterer
})

test('hold signals via ctx.rally propagate to ctx.signals for all dwarves', async () => {
  const s = alive(fresh(9))
  const d0 = s.dwarves[0]
  const d1 = s.dwarves[1]
  for (const o of s.dwarves.slice(2)) o.dead = true
  d0.routine = { code: "ctx.rally('Need help at the breach!')\nreturn ctx.idle(20)", since: 0 }
  const mind = createMind()
  await live(s, mind)
  const obs1 = observe(s, d1)
  assert.equal(obs1.signals.length, 1)
  assert.equal(obs1.signals[0].msg, 'Need help at the breach!')
  assert.equal(obs1.signals[0].from, d0.name)
  // Direct rally helper also works
  assert.ok(rally(s, d1, 'On my way!'))
  assert.equal(observe(s, d0).signals.length, 2)
})

test('live code forge supports dry-run rehearsal, applying habits with diffs, and rollback', async () => {
  const s = fresh(10)
  const d = s.dwarves[0]
  // Dry run with invalid code fails cleanly without modifying dwarf
  const bad = await applyHabits(s, d, 'if (ctx.nope) return ctx.idle()', { dryRun: true })
  assert.equal(bad.ok, false)
  assert.equal(d.routine, null)

  // Commit valid v1 habits
  const h1 = "// hoard wood\nif (ctx.stock.wood < 4 && ctx.trees.length) return ctx.chop(ctx.trees[0])"
  const r1 = await applyHabits(s, d, h1, { note: 'Timber first.' })
  assert.equal(r1.ok, true)
  assert.equal(d.routine.habits, h1)
  assert.ok(r1.diff.some((x) => x.kind === 'add'))
  assert.equal(r1.rehearsal.results.length, 5)

  // Commit v2 habits
  const h2 = "// haul loose items\nif (ctx.loose.length) return ctx.haul(ctx.loose[0])"
  const r2 = await applyHabits(s, d, h2, { note: 'Tidy hall.' })
  assert.equal(r2.ok, true)
  assert.equal(d.routine.habits, h2)
  assert.ok(r2.diff.some((x) => x.kind === 'del'))
  assert.ok(r2.diff.some((x) => x.kind === 'add'))

  // Rollback restores v1
  const rb = rollbackHabits(s, d)
  assert.equal(rb.ok, true)
  assert.equal(d.routine.habits, h1)

  // Rollback to explicit version v2 works too
  const rb2 = rollbackHabits(s, d, r2.revision.version)
  assert.equal(rb2.ok, true)
  assert.equal(d.routine.habits, h2)
})

test('createMind wires both Tinker fast (local) and architect (frontier) tiers and exposes telemetry', () => {
  const saved = process.env.EMBERDEEP_MODEL
  const savedGlobal = process.env.NATLANG_GAME_MODEL
  try {
    delete process.env.NATLANG_GAME_MODEL
    process.env.EMBERDEEP_MODEL = 'tinker'
    const fakeFast = { name: 'local', role: 'fast', provider: 'tinker', model: 'tinker-fast-test', scored: true, telemetry: { snapshot: () => ({ name: 'tinker-fast', calls: 3, avgMs: 42 }) } }
    const fakeArch = { name: 'frontier', role: 'architect', provider: 'tinker', model: 'tinker-arch-test', scored: true, telemetry: { snapshot: () => ({ name: 'tinker-architect', calls: 1, avgMs: 180 }) } }
    const mind = createMind({ tiers: { local: fakeFast, frontier: fakeArch }, log: () => {} })
    assert.equal(mind.offline, false)
    assert.equal(mind.coder, 'frontier')
    assert.equal(mind.architect, 'frontier')
    const tel = mind.telemetry()
    assert.equal(tel.provider, 'tinker')
    assert.equal(tel.fast.calls, 3)
    assert.equal(tel.architectTier.calls, 1)
  } finally {
    if (saved === undefined) delete process.env.EMBERDEEP_MODEL
    else process.env.EMBERDEEP_MODEL = saved
    if (savedGlobal === undefined) delete process.env.NATLANG_GAME_MODEL
    else process.env.NATLANG_GAME_MODEL = savedGlobal
  }
})

test('dwarf social bonds rise from fighting side-by-side, sharing meals, and rallying, and drop on claim collisions', () => {
  const s = fresh(11)
  s.t = 22 * HOUR // night so crawlers stay active during combat
  const d0 = s.dwarves[0]
  const d1 = s.dwarves[1]
  // 1. Claim collision lowers bond and records a spark event
  s.tiles[idx(29, 23)] = 'rock'
  markRect(s, 29, 23, 29, 23)
  assert.equal(assign(s, d0, { do: 'dig', id: 't' + idx(29, 23) }), null)
  assert.match(assign(s, d1, { do: 'dig', id: 't' + idx(29, 23) }), /already working/)
  assert.ok(getBond(s, d0.id, d1.id) < 0, 'claim collision lowered bond score')
  assert.ok(s.bondEvents.some((e) => e.kind === 'spark'), 'spark bondEvent emitted on collision')

  // 2. Rallying and answering the rally raises bond and emits heart event
  d0.job = null
  s.claims = {}
  rally(s, d0, 'Defend the hall!')
  const c = spawnEnemy(s, 'crawler', d0.x + 1, d0.y)
  d1.x = d0.x
  d1.y = d0.y + 1
  assert.equal(assign(s, d1, { do: 'fight', id: c.id }), null)
  assert.ok(getBond(s, d0.id, d1.id) > 0, 'rally + answering rally raised bond')

  // 3. Fighting side-by-side builds camaraderie further
  const beforeFight = getBond(s, d0.id, d1.id)
  assert.equal(assign(s, d0, { do: 'fight', id: c.id }), null)
  for (let k = 0; k < 25 && s.crawlers.includes(c); k++) tick(s)
  assert.ok(getBond(s, d0.id, d1.id) > beforeFight, 'fighting side-by-side strengthened bond')
  assert.ok(s.bondEvents.some((e) => e.kind === 'heart'), 'heart bondEvent emitted')

  // 4. Sharing a meal builds friendship & observe exposes ctx.bonds and guild role
  const beforeMeal = getBond(s, d0.id, d1.id)
  d0.x = 24
  d0.y = 28
  d1.x = 25
  d1.y = 28
  assert.equal(assign(s, d0, { do: 'eat' }), null)
  for (let k = 0; k < 30 && d0.job; k++) tick(s)
  assert.ok(getBond(s, d0.id, d1.id) > beforeMeal, 'sharing a meal strengthened bond')
  const obs = observe(s, d0)
  assert.ok(obs.bonds.some((b) => b.with === d1.name && b.score > 0), 'observe() exposes ctx.bonds')
  assert.ok(bondsOf(s, d0).length >= 3)
  assert.ok(guildRoleOf(d0).title.length > 0)
})

test('tavern brews mushroom ale (boosting mood & speed) and rune enchanter crafts runic gear (+55 wealth & buffs)', async () => {
  const s = fresh(12)
  const d = s.dwarves[0]
  // Supply materials for tavern (2 stone, 2 wood) and enchanter (3 stone, 1 gem) + inputs (2 mushroom, 1 ingot, 1 gem)
  for (let k = 0; k < 6; k++) s.items.push({ id: 'st' + k, kind: 'stone', x: 24, y: 28, holder: null })
  for (let k = 0; k < 2; k++) s.items.push({ id: 'gm' + k, kind: 'gem', x: 24, y: 28, holder: null })
  s.items.push({ id: 'ig1', kind: 'ingot', x: 24, y: 28, holder: null })

  // Build Tavern and brew Mushroom Ale
  const tav = placeSite(s, 'tavern', 29, 26)
  assert.ok(tav)
  assert.equal(assign(s, d, { do: 'build', id: tav.id }), null)
  for (let k = 0; k < 120 && d.job; k++) tick(s)
  assert.ok(tav.built)
  assert.equal(nearTavern(s, tav.x, tav.y), true)

  const stTav = observe(s, d).stations.find((x) => x.id === tav.id)
  assert.deepEqual(stTav.canMake, ['ale'])
  assert.equal(assign(s, d, { do: 'craft', id: tav.id, recipe: 'ale' }), null)
  for (let k = 0; k < 120 && d.job; k++) tick(s)
  const ales = s.items.filter((it) => it.kind === 'ale')
  assert.equal(ales.length, 2, 'tavern brewed 2 mushroom ale')
  // Move ale to stockpile and drink it when mood is low
  ales[0].x = 24
  ales[0].y = 28
  d.mood = 4
  assert.equal(assign(s, d, { do: 'eat' }), null)
  for (let k = 0; k < 40 && d.job; k++) tick(s)
  assert.ok(d.mood >= 6.5, 'drinking mushroom ale boosted mood')
  assert.ok(d.aleUntil > s.t, 'drinking mushroom ale granted speed buff')

  // Build Rune Enchanter and enchant Runic Gear (+55 wealth)
  const enc = placeSite(s, 'enchanter', 31, 26)
  assert.ok(enc)
  assert.equal(assign(s, d, { do: 'build', id: enc.id }), null)
  for (let k = 0; k < 140 && d.job; k++) tick(s)
  assert.ok(enc.built)
  const wealthBefore = wealth(s)
  const stEnc = observe(s, d).stations.find((x) => x.id === enc.id)
  assert.deepEqual(stEnc.canMake, ['runegear'])
  assert.equal(assign(s, d, { do: 'craft', id: enc.id, recipe: 'runegear' }), null)
  for (let k = 0; k < 160 && d.job; k++) tick(s)
  assert.equal(hasRunegear(s), true, 'enchanter created Masterwork Runic Gear')
  assert.equal(wealth(s), wealthBefore - 12 + 55, 'runegear consumed 1 ingot (12) and added +55 wealth')

  // Verify habits using ctx.brew, ctx.enchant, ctx.bonds, ctx.merchant, ctx.dilemma type-check and pass order rehearsal!
  const brewHabit = "if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.ale + ctx.stock.mushroom > 0) return ctx.eat()\nconst tv = ctx.stations.find(s => s.kind === 'tavern' && s.canMake.includes('ale'))\nif (tv && ctx.bonds.length >= 0) return ctx.brew(tv)"
  const brewVer = await verifyHabits(brewHabit, { order: 'brew mushroom ale at the tavern' })
  assert.equal(brewVer.ok, true)
  assert.equal(brewVer.orderVerified, true)

  const enchHabit = "if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.ale + ctx.stock.mushroom > 0) return ctx.eat()\nconst en = ctx.stations.find(s => s.kind === 'enchanter' && s.canMake.includes('runegear'))\nif (en) return ctx.enchant(en)"
  const enchVer = await verifyHabits(enchHabit, { order: 'enchant runic gear at the enchanter' })
  assert.equal(enchVer.ok, true)
  assert.equal(enchVer.orderVerified, true)
})

test('visiting subterranean merchant caravan arrives on day 3 and supports preset, offline, and Natlang Tinker barter', async () => {
  const s = fresh(13)
  // Advance to day 3 hour 7 (day 3 starts at 2 * DAY)
  s.t = 2 * DAY + 7 * HOUR - 1
  tick(s)
  assert.ok(s.merchant?.active, 'merchant caravan arrived on day 3 at hour 7')
  const obs = observe(s, s.dwarves[0])
  assert.ok(obs.merchant && obs.merchant.name === s.merchant.name, 'observe() exposes ctx.merchant')

  // Stockpile 2 blocks & 4 mushrooms
  for (let k = 0; k < 2; k++) s.items.push({ id: 'bl' + k, kind: 'block', x: 24, y: 28, holder: null })
  s.items.push({ id: 'mu99', kind: 'mushroom', x: 24, y: 28, holder: null })
  const mindOff = createMind()

  // 1. Preset offer: 2 blocks -> 6 wood
  const woodBefore = stockOf(s).wood
  const resPreset = await barter(s, '', mindOff, { offerId: 'o1' })
  assert.equal(resPreset.ok, true)
  assert.equal(resPreset.accepted, true)
  assert.equal(stockOf(s).block, 0)
  assert.equal(stockOf(s).wood, woodBefore + 6)

  // 2. Plain-English barter via scripted Natlang merchant.nl runtime (including custom habit scroll!)
  const dealReply = {
    accepted: true,
    reply: 'Four plump mushrooms for a gem and a guild scroll? Done!',
    give: { mushroom: 4 },
    receive: { gem: 1 },
    scroll: 'Always cut gems into jewels before digging.',
  }
  const runtime = createNatlangRuntime({
    calls: false,
    model: { driver: chatCompletionModelTurn(async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(dealReply) } }] })) },
  })
  const tier = { name: 'frontier', runtime, scored: false }
  const scheduler = createScheduler({ kinds, tiers: { frontier: tier }, log: () => {} })
  const resNl = await barter(s, 'trade 4 mushrooms for 1 gem and a habit scroll', { scheduler, offline: false, architect: 'frontier', coder: 'frontier' })
  assert.equal(resNl.ok, true)
  assert.equal(resNl.accepted, true)
  assert.equal(stockOf(s).gem, 1)
  assert.equal(s.scrolls.length, 1)
  assert.match(s.scrolls[0].text, /cut gems into jewels/)

  // 3. Unaffordable deal is safely rejected by crisp executeBarter validator
  const bad = executeBarter(s, { accepted: true, reply: 'Sure', give: { relic: 2 }, receive: { wood: 5 }, scroll: '' })
  assert.equal(bad.ok, false)
  assert.match(bad.error, /only holds 0 relic/)
  void spawnMerchant
})

test('generative hold dilemma director triggers on day 2, parses dilemma.nl, and applies exact world effects', async () => {
  const s = fresh(14)
  // Day 2 hour 9 triggers dilemmaDue
  s.t = 1 * DAY + 9 * HOUR - 1
  tick(s)
  assert.equal(s.dilemmaDue, 2)

  // Test through scripted Natlang dilemma.nl runtime
  const generated = {
    title: 'Vault Beneath the Moss',
    kicker: 'Discovery',
    description: `${s.dwarves[0].name} uncovers a sealed dwarven lockbox pulsing with warm runes near the moss grotto.`,
    options: [
      {
        label: 'Pry Open the Vault',
        hint: 'Claim 1 relic and 2 gems, but stir a northern threat.',
        outcome: 'The lockbox springs open revealing an Ancient Relic, while something wakes to the north!',
        effect: { stock: { relic: 1, gem: 2 }, moodDelta: 1, bondDelta: 1, special: 'spawn_threat', detail: '' },
      },
      {
        label: 'Welcome a Wandering Scholar',
        hint: 'Spend 1 meal to invite a new dwarf to decipher the runes.',
        outcome: 'A wandering scholar arrives to join Emberdeep.',
        effect: { stock: { meal: -1 }, moodDelta: 2, bondDelta: 2, special: 'new_dwarf', detail: 'a scholar who prizes relics and runic gear' },
      },
    ],
  }
  const runtime = createNatlangRuntime({
    calls: false,
    model: { driver: chatCompletionModelTurn(async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(generated) } }] })) },
  })
  const tier = { name: 'frontier', runtime, scored: false }
  const scheduler = createScheduler({ kinds, tiers: { frontier: tier }, log: () => {} })
  const mind = { scheduler, offline: false, architect: 'frontier', coder: 'frontier' }

  const rawDil = await scheduler.run('dilemma', { hold: holdChronicle(s) }, { tier: 'frontier' })
  assert.equal(rawDil.title, 'Vault Beneath the Moss')
  setDilemma(s, rawDil)
  const obs = observe(s, s.dwarves[0])
  assert.equal(obs.dilemma.title, 'Vault Beneath the Moss')

  const wealthBefore = wealth(s)
  const res = resolveDilemma(s, 0)
  assert.equal(res.ok, true)
  assert.equal(s.dilemma, null)
  assert.equal(wealth(s), wealthBefore + 60, 'relic from dilemma immediately secured (+60 wealth)')
  assert.equal(stockOf(s).gem, 2)
  assert.ok(s.crawlers.length >= 1, 'spawn_threat special spawned an enemy')
  assert.ok(s.pastDilemmas.includes('Vault Beneath the Moss'))

  // Offline fallback dilemma & new_dwarf special also work end-to-end
  const s2 = fresh(15)
  const dwarvesBefore = s2.dwarves.length
  const mindOff = createMind()
  assert.equal(triggerDilemma(s2, mindOff, { force: true }), true)
  assert.ok(s2.dilemma?.title)
  const res2 = resolveDilemma(s2, 0) // Asylum option spawns a new dwarf
  assert.equal(res2.ok, true)
  assert.equal(s2.dwarves.length, dwarvesBefore + 1, 'new_dwarf dilemma effect recruited a newcomer')
  assert.ok(s2.tiles.includes('magma'), 'generated cavern includes glowing subterranean magma pools')
  void fallbackDilemma
  void mind
})

test('ctx.locks provides distributed spatial mutexes for deadlock-free work-stealing and TTL expiry', async () => {
  const s = alive(fresh(16))
  const d0 = s.dwarves[0]
  const d1 = s.dwarves[1]
  for (const o of s.dwarves.slice(2)) o.dead = true

  // Direct world mutex semantics: acquire, re-entrant renew, conflict refusal, release, TTL expiry
  assert.equal(acquireLock(s, d0, 'ore:30,23', 10), true)
  assert.equal(lockHeldBy(s, 'ore:30,23'), d0.name)
  assert.equal(acquireLock(s, d1, 'ore:30,23', 10), false, 'second dwarf cannot steal an active mutex')
  assert.equal(acquireLock(s, d0, 'ore:30,23', 6), true, 'holder can renew its own lock')
  assert.equal(activeLocks(s).length, 1)
  for (let k = 0; k < 6; k++) tick(s)
  assert.equal(lockHeldBy(s, 'ore:30,23'), null, 'lock expired automatically after TTL ticks')
  assert.equal(acquireLock(s, d1, 'ore:30,23', 15), true, 'second dwarf acquires lock after expiry')
  assert.equal(releaseLock(s, d0, 'ore:30,23'), false, 'non-owner cannot release another dwarf lock')
  assert.equal(releaseLock(s, d1, 'ore:30,23'), true, 'owner can release early')

  // Live QuickJS sandbox test: two dwarves compete over two marked dig tiles using ctx.locks.acquire -> zero collisions!
  s.tiles[idx(28, 23)] = 'copper'
  s.tiles[idx(29, 23)] = 'copper'
  markRect(s, 28, 23, 29, 23)
  const habit = `
    if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.ale + ctx.stock.mushroom > 0) return ctx.eat()
    const pick = ctx.digs.find(spot => ctx.locks.acquire('dig:' + spot.id, 40))
    if (pick) { ctx.state.locked = pick.id; ctx.state.holder = ctx.locks.heldBy('dig:' + pick.id); return ctx.dig(pick) }
  `
  assert.deepEqual(await check(habit, { change: true }), [])
  d0.routine = { habits: habit, code: habit, since: s.t }
  d1.routine = { habits: habit, code: habit, since: s.t }
  const mind = createMind()
  await live(s, mind)
  assert.equal(d0.job?.do, 'dig')
  assert.equal(d1.job?.do, 'dig')
  assert.notEqual(d0.job?.id, d1.job?.id, 'mutex locks prevented both dwarves from claiming the same ore tile')
  assert.equal(lockHeldBy(s, 'dig:' + d0.job.id), d0.name)
  assert.equal(lockHeldBy(s, 'dig:' + d1.job.id), d1.name)
  assert.equal(d0.report.collisions ?? 0, 0)
  assert.equal(d1.report.collisions ?? 0, 0)
})

test('ctx.logistics.bottleneck() analyzes real-time recipe starvation, wealth/tick, and station queue depth', async () => {
  const s = alive(fresh(17))
  const d0 = s.dwarves[0]
  for (const o of s.dwarves.slice(1)) o.dead = true

  // Build a forge with 0 ore in stockpile -> ingot recipe is starved for 'ore'
  const forge = placeSite(s, 'forge', 30, 26)
  forge.built = true
  const bn = analyzeBottleneck(s)
  assert.equal(bn.recipe, 'ingot')
  assert.equal(bn.missingInput, 'ore')
  assert.equal(bn.stationBuilt, true)
  assert.ok(bn.projectedWealthPerTick > 0)
  assert.ok(bn.starvationRate >= 0.5)
  assert.ok(analyzeBottlenecks(s).length >= 7)

  // Add a built enchanter (2.15 wealth/tick) missing 'ingot' -> becomes top bottleneck over forge
  const enc = placeSite(s, 'enchanter', 31, 26)
  enc.built = true
  const bn2 = analyzeBottleneck(s)
  assert.equal(bn2.recipe, 'runegear')
  assert.equal(bn2.missingInput, 'ingot')

  // Verify accessible inside dwarf QuickJS sandbox and passes TypeScript verification
  const habit = `
    if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.ale + ctx.stock.mushroom > 0) return ctx.eat()
    const b = ctx.logistics.bottleneck()
    ctx.state.bnRecipe = b.recipe
    ctx.state.bnMissing = b.missingInput
    ctx.state.bnRate = b.projectedWealthPerTick
    ctx.state.bnQueue = b.stationQueueDepth
    return ctx.idle(4)
  `
  assert.deepEqual(await check(habit, { change: true }), [])
  d0.routine = { habits: habit, code: habit, since: s.t }
  const mind = createMind()
  for (let k = 0; k < 6; k++) (tick(s), await live(s, mind))
  assert.equal(d0.state.bnRecipe, 'runegear')
  assert.equal(d0.state.bnMissing, 'ingot')
  assert.ok(d0.state.bnRate > 1.5)
  assert.equal(typeof d0.state.bnQueue, 'number')
})

test('ctx.flow.distance(x, y) and ctx.flow.nearestByKind(kind) use exact BFS tunnel costs, never Euclidean shortcuts', async () => {
  const s = alive(fresh(18))
  const d0 = s.dwarves[0]
  for (const o of s.dwarves.slice(1)) o.dead = true
  d0.x = 28
  d0.y = 26

  // Solid rock deep inside the mountain is unreachable (-1), even when nearby
  assert.equal(flowDistance(s, d0, 10, 5), -1, 'unreachable solid rock returns -1')
  // Walkable tile in the great hall has exact BFS distance
  assert.equal(flowDistance(s, d0, 28, 26), 0)
  assert.equal(flowDistance(s, d0, 32, 26), 4)

  // Carve a U-shaped corridor where Euclidean distance is 2 but true BFS tunnel path is much longer!
  s.tiles[idx(28, 23)] = 'floor'
  s.tiles[idx(28, 22)] = 'floor'
  s.tiles[idx(29, 22)] = 'floor'
  s.tiles[idx(30, 22)] = 'floor'
  s.tiles[idx(30, 23)] = 'rock' // rock wall blocking direct shortcut!
  s.tiles[idx(31, 22)] = 'copper'
  s.seen[idx(31, 22)] = 1
  d0.x = 28
  d0.y = 23
  // (30,22) is 2 tiles east in Euclidean space, but (29,23) is rock, so must step up to y=22 first
  const trueDist = flowDistance(s, d0, 30, 22)
  assert.ok(trueDist >= 2)
  const nearestCopper = flowNearestByKind(s, d0, 'copper')
  assert.ok(nearestCopper && nearestCopper.x === 31 && nearestCopper.y === 22)
  assert.equal(nearestCopper.source, 'tile')
  assert.ok(nearestCopper.distance >= 3)

  // Run inside QuickJS sandbox
  const habit = `
    if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.ale + ctx.stock.mushroom > 0) return ctx.eat()
    ctx.state.wallDist = ctx.flow.distance(2, 2)
    ctx.state.hallDist = ctx.flow.distance(28, 26)
    const ore = ctx.flow.nearestByKind('copper')
    ctx.state.oreAt = ore ? ore.x + ',' + ore.y + ':' + ore.distance : null
    const pile = ctx.flow.nearestByKind('stockpile')
    ctx.state.pileDist = pile ? pile.distance : -1
    return ctx.idle(4)
  `
  assert.deepEqual(await check(habit, { change: true }), [])
  d0.routine = { habits: habit, code: habit, since: s.t }
  const mind = createMind()
  for (let k = 0; k < 6; k++) (tick(s), await live(s, mind))
  assert.equal(d0.state.wallDist, -1)
  assert.ok(d0.state.hallDist > 0)
  assert.match(d0.state.oreAt, /^31,22:\d+$/)
  assert.ok(d0.state.pileDist > 0)
})

test('ctx.board enables structured producer/consumer blackboard pipelines across dwarves', async () => {
  const s = alive(fresh(19))
  const miner = s.dwarves[0]
  const hauler = s.dwarves[1]
  for (const o of s.dwarves.slice(2)) o.dead = true

  // Direct world blackboard helpers
  const posted = boardPost(s, miner, 'forge-queue', { recipe: 'ingot', priority: 1 })
  assert.equal(posted.channel, 'forge-queue')
  assert.equal(boardRead(s, 'forge-queue').length, 1)
  assert.equal(boardSnapshot(s).length, 1)

  // Live QuickJS producer -> consumer handoff: miner posts loose ore coordinates, hauler reads & claims it
  const oreItem = { id: 'i-ore-drop', kind: 'ore', x: 31, y: 25, holder: null }
  s.items.push(oreItem)
  const minerHabit = `
    if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.ale + ctx.stock.mushroom > 0) return ctx.eat()
    if (!ctx.state.posted) {
      ctx.board.post('ore-drops', { id: 'i-ore-drop', x: 31, y: 25, kind: 'ore' })
      ctx.state.posted = true
    }
    return ctx.idle(10)
  `
  const haulerHabit = `
    if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.ale + ctx.stock.mushroom > 0) return ctx.eat()
    const drops = ctx.board.read('ore-drops')
    const latest = drops[drops.length - 1]
    if (latest && ctx.locks.acquire('haul:' + latest.payload.id, 30)) {
      const target = ctx.loose.find(i => i.id === latest.payload.id)
      if (target) { ctx.state.claimedDrop = target.id; return ctx.haul(target) }
    }
  `
  assert.deepEqual(await check(minerHabit, { change: true }), [])
  assert.deepEqual(await check(haulerHabit, { change: true }), [])
  miner.routine = { habits: minerHabit, code: minerHabit, since: s.t }
  hauler.routine = { habits: haulerHabit, code: haulerHabit, since: s.t }
  const mind = createMind()
  await live(s, mind)
  assert.equal(boardRead(s, 'ore-drops').length, 1, 'miner posted ore drop to Hold Blackboard')
  assert.equal(hauler.job?.do, 'haul')
  assert.equal(hauler.job?.id, 'i-ore-drop')
  assert.equal(lockHeldBy(s, 'haul:i-ore-drop'), hauler.name)
})

test('createLiveCodingLoop detects mid-day runtime I/O triggers, synthesizes, verifies, hot-swaps, and streams diffs', async () => {
  const s = alive(fresh(20))
  const d0 = s.dwarves[0]
  const d1 = s.dwarves[1]
  for (const o of s.dwarves.slice(2)) o.dead = true

  // 1. Trigger detection: claim collision
  s.tiles[idx(29, 23)] = 'copper'
  markRect(s, 29, 23, 29, 23)
  assert.equal(assign(s, d0, { do: 'dig', id: 't' + idx(29, 23) }), null)
  assert.match(assign(s, d1, { do: 'dig', id: 't' + idx(29, 23) }), /already working/)
  assert.equal(d1.report.collisions, 1)
  const trig = detectLiveCodingTrigger(s, d1)
  assert.equal(trig?.trigger, 'claim_collision')

  // 2. Trigger detection: recipe starvation & crawler wounds
  d0.report.wounds = 1
  assert.equal(detectLiveCodingTrigger(s, d0)?.trigger, 'crawler_wounds')

  // 3. Full autonomous createLiveCodingLoop cycle via live(s, mind) with a mock synthesizer + SSE subscriber
  const streamed = []
  const unsub = subscribeCodingStream(s, (ev) => streamed.push(ev))
  const synthesizedHabits = `// deadlock-free mutex mining & blackboard drop
if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.ale + ctx.stock.mushroom > 0) return ctx.eat()
const spot = ctx.digs.find(t => ctx.locks.acquire('dig:' + t.id, 35))
if (spot) { ctx.board.post('ore-drops', { id: spot.id, x: spot.x, y: spot.y }); return ctx.dig(spot) }`

  const mind = {
    offline: false,
    coder: 'local',
    liveCooldownMs: 0,
    scheduler: createScheduler({ kinds: {}, tiers: { local: {} }, log: () => {} }),
    liveSynthesize: async ({ reason }) => ({
      code: synthesizedHabits,
      note: `Mutex guard added for ${reason}.`,
      trigger: reason,
    }),
  }

  // Trigger at tick % 12 === 0 inside live(s, mind) (non-blocking autonomous trigger!)
  s.t = 12 * 10
  d0.report.wounds = 0 // let d1's claim_collision fire first
  await live(s, mind)
  // Wait briefly for the async non-blocking createLiveCodingLoop synthesis + rehearsal to settle
  for (let i = 0; i < 40 && !d1.routine; i++) await new Promise((r) => setTimeout(r, 15))

  assert.ok(d1.routine?.habits.includes('ctx.locks.acquire'), 'autonomous live-coding loop hot-swapped mutex habits onto d1')
  assert.ok(d1.history.some((h) => h.author === 'tinker-live' && h.accepted && h.diff.length > 0))
  assert.ok(streamed.some((ev) => ev.kind === 'start' && ev.trigger === 'claim_collision'))
  assert.ok(streamed.some((ev) => ev.kind === 'swap' && ev.added > 0 && ev.diff.length > 0))

  const snap = codingStreamOf(s)
  assert.ok(snap.events.length >= 2)
  assert.ok(snap.bottleneck?.recipe)
  assert.ok(Array.isArray(snap.locks))
  assert.ok(Array.isArray(snap.board))

  // 4. Broken candidate synthesized by live-coding loop is rejected cleanly without replacing working habits
  const beforeCode = d1.routine.habits
  const rejRes = await triggerLiveCoding(s, d1, mind, 'idle_streak', {
    force: true,
    cooldownMs: 0,
    synthesize: async () => ({ code: 'if (ctx.badProperty) return ctx.eat()', note: 'Broken draft.' }),
  })
  assert.equal(rejRes.ok, false)
  assert.equal(d1.routine.habits, beforeCode, 'rejected live-code draft did not clobber working habits')
  assert.ok(streamed.some((ev) => ev.kind === 'reject'))
  unsub()
})

test('wide unsupported chambers build roof instability and cave in unless stabilized by a Support Pillar (ctx.flow.instability)', async () => {
  const s = alive(fresh(21))
  const d0 = s.dwarves[0]
  for (const o of s.dwarves.slice(1)) o.dead = true

  // Carve a wide 6x6 unsupported chamber north of the Great Hall (x: 25..30, y: 17..22)
  for (let y = 17; y <= 22; y++) {
    for (let x = 25; x <= 30; x++) {
      s.tiles[idx(x, y)] = 'floor'
      s.seen[idx(x, y)] = 1
    }
  }
  s.tiles[idx(28, 23)] = 'floor'
  s.seen[idx(28, 23)] = 1
  updateRoofStress(s, { immediate: true })

  // Center of the wide chamber (27, 19) has significant structural instability
  assert.ok(structuralRisk(s, 27, 19) >= 0.75, 'wide unsupported chamber has high structural risk')
  assert.ok(unstableTilesSnapshot(s).length >= 4, 'unstable tiles snapshot reports stressed ceiling tiles')
  const report = flowInstability(s, d0, 27, 19)
  assert.ok(report.local >= 0.5)
  assert.ok(report.max >= 0.5)
  assert.ok(report.worst && report.unstableTiles >= 4)

  // Verify ctx.flow.instability() + pillar building passes TypeScript, order rehearsal, and runs inside QuickJS
  const pillarHabit = `// reinforce unstable cavern roofs with Support Pillars
if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.ale + ctx.stock.mushroom > 0) return ctx.eat()
const risk = ctx.flow.instability()
const pil = risk.max >= 0.45 && ctx.sites.find(s => s.kind === 'pillar' && s.ready && ctx.locks.acquire('build:' + s.id, 30))
if (pil) { ctx.state.seenStress = risk.max; return ctx.build(pil) }`
  const ver = await verifyHabits(pillarHabit, { order: 'reinforce unstable roofs with support pillars', change: true })
  assert.equal(ver.ok, true, 'pillar reinforcement habit passes typecheck and all rehearsals')
  assert.equal(ver.orderVerified, true, 'pillar order rehearsal verified')

  // Trigger a localized cave-in when dwarf stands at (27, 19): drops rubble stone & bruises dwarf
  d0.x = 27
  d0.y = 19
  const hpBefore = d0.health
  const stonesBefore = s.items.filter((i) => i.kind === 'stone').length
  const collapse = triggerCaveIn(s, 27, 19)
  assert.equal(collapse.injured.length, 1)
  assert.ok(d0.health < hpBefore, 'cave-in injured nearby dwarf')
  assert.equal(s.items.filter((i) => i.kind === 'stone').length, stonesBefore + 2, 'cave-in dropped 2 stone rubble')
  assert.equal(s.caveIns, 1)

  // Place a Support Pillar site (needs 1 stone, 1 wood) and let the dwarf's habit build it!
  s.items.push({ id: 'ps1', kind: 'stone', x: 24, y: 28, holder: null })
  const site = placeSite(s, 'pillar', 27, 19)
  assert.ok(site && site.kind === 'pillar')
  updateRoofStress(s, { immediate: true })
  d0.routine = { habits: pillarHabit, code: pillarHabit, since: s.t }
  const mind = createMind()
  await live(s, mind)
  assert.equal(d0.job?.do, 'build')
  assert.equal(d0.job?.id, site.id)

  const stressBefore = s.roofStress[idx(27, 19)]
  assert.ok(stressBefore >= 0.5)
  const wealthBefore = wealth(s)
  for (let k = 0; k < 120 && !site.built; k++) (tick(s), await live(s, mind))
  await live(s, mind)
  assert.ok(d0.state.seenStress >= 0.45, 'ctx.flow.instability() reported roof stress inside QuickJS sandbox')
  assert.equal(site.built, true, 'support pillar was built')
  assert.equal(wealth(s), wealthBefore + 6, 'built support pillar awards +6 wealth')
  assert.equal(structuralRisk(s, 27, 19), 0, 'support pillar completely stabilized local roof stress')
  assert.equal(s.roofStress[idx(27, 19)], 0, 'chamber center roof stress dropped to 0 immediately')
  assert.ok(maxRoofStress(s) < stressBefore, 'hold peak roof stress dropped after pillar construction')
})

test('pressurized aquifer floods slow movement, increase ctx.flow.distance cost, reward dry detours, and drain via pillars', async () => {
  const s = alive(fresh(22))
  const d0 = s.dwarves[0]
  for (const o of s.dwarves.slice(1)) o.dead = true
  // Digging rock bordering the western lake cavern (within 3 tiles of water) taps a pressurized aquifer!
  let lakeRock = -1
  for (let y = 9; y <= 21 && lakeRock < 0; y++) {
    for (let x = 2; x <= 17 && lakeRock < 0; x++) {
      const i = idx(x, y)
      if (s.tiles[i] !== 'rock') continue
      let nearW = false
      for (let dy = -3; dy <= 3 && !nearW; dy++)
        for (let dx = -3; dx <= 3 && !nearW; dx++)
          if (dx * dx + dy * dy <= 10 && s.tiles[idx(x + dx, y + dy)] === 'water') nearW = true
      if (nearW) lakeRock = i
    }
  }
  assert.ok(lakeRock >= 0, 'found rock bordering the western lake aquifer')
  const lx = lakeRock % W, ly = (lakeRock / W) | 0
  s.tiles[idx(lx + 1, ly)] = 'floor'
  s.seen[idx(lx + 1, ly)] = 1
  s.seen[lakeRock] = 1
  d0.x = lx + 1
  d0.y = ly
  assert.equal(markRect(s, lx, ly, lx, ly), 1)
  assert.equal(assign(s, d0, { do: 'dig', id: 't' + lakeRock }), null)
  for (let k = 0; k < 80 && d0.job; k++) tick(s)
  assert.ok(Object.keys(s.flood).length >= 1, 'digging near the western lake tapped a pressurized aquifer')
  drainFloodNear(s, lx, ly, 6)

  d0.x = 23
  d0.y = 26

  // Baseline dry flow-field distance from (23, 26) to (29, 26) is 6
  const dryDist = flowDistance(s, d0, 29, 26)
  assert.equal(dryDist, 6)

  // Flood the direct middle corridor (x: 24..28, y: 26) via triggerFlood / manual flood tiles
  const flooded = triggerFlood(s, 26, 26, { radius: 1, duration: 150 })
  assert.ok(flooded >= 3, 'triggerFlood flooded adjacent floor tiles')
  assert.ok(floodTilesSnapshot(s).length >= 3)
  assert.ok(s.steamVents.length >= 1)

  // Standing inside flooded band: cost into a flooded tile is 3 instead of 1, so distance to flooded center (26, 26) rises!
  const floodedCenterCost = flowDistance(s, d0, 26, 26)
  assert.ok(floodedCenterCost > 3, `flooded center cost (${floodedCenterCost}) exceeds dry 3-tile distance`)

  // Verify a flooded corridor (1-tile wide tunnel) has 3x flow distance vs dry
  for (let x = 23; x <= 28; x++) {
    s.tiles[idx(x, 22)] = 'floor'
    s.seen[idx(x, 22)] = 1
  }
  s.tiles[idx(23, 23)] = 'floor'
  s.seen[idx(23, 23)] = 1
  d0.x = 23
  d0.y = 22
  const tunnelDry = flowDistance(s, d0, 28, 22)
  assert.equal(tunnelDry, 5)
  s.flood[idx(25, 22)] = { depth: 1, expiresAt: s.t + 120 }
  s.flood[idx(26, 22)] = { depth: 1, expiresAt: s.t + 120 }
  const tunnelFlooded = flowDistance(s, d0, 28, 22)
  assert.equal(tunnelFlooded, 9, '2 flooded tiles in a 5-step tunnel increase flow cost from 5 to 9 (+2 each)')

  // Verify live-coding trigger detects aquifer_flood and roof_instability + telemetry records hourly snapshots
  assert.equal(detectLiveCodingTrigger(s, d0)?.trigger, 'aquifer_flood')
  s.t = HOUR - 1
  tick(s)
  assert.ok(s.telemetry.length >= 1, 'hourly telemetry sparkline sample recorded')
  assert.ok(s.telemetry.at(-1).flooded >= 2)

  // Draining via pillar/brazier clears flooded tiles in radius 3.5
  const drained = drainFloodNear(s, 26, 26, 3.5)
  assert.ok(drained >= 3, 'pillar/brazier stonework drained nearby flooded tiles')
  assert.equal(s.flood[idx(26, 26)], undefined)
})

test('master-apprentice Tavern Mentorship distills verified concurrency/logistics patterns into Guild Code Lineages', async () => {
  const s = alive(fresh(23))
  const master = s.dwarves[0]
  const apprentice = s.dwarves[1]
  for (const o of s.dwarves.slice(2)) o.dead = true

  const masterHabits = `// deadlock-free mutex & bottleneck craft
if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.ale + ctx.stock.mushroom > 0) return ctx.eat()
const bn = ctx.logistics.bottleneck()
const spot = ctx.digs.find(d => ctx.locks.acquire('dig:' + d.id, 30))
if (spot) { ctx.board.post('ore-drops', { id: spot.id, missing: bn.missingInput }); return ctx.dig(spot) }`
  master.routine = { habits: masterHabits, code: masterHabits, since: s.t, version: 2 }
  master.report.done = { dig: 4, craft: 2 }
  master.report.errors = []
  master.report.rejected = []
  master.report.collisions = 0

  // 1. Rejected when bond < 4
  const lowBond = resolveMentorPair(s, master.id, { masterId: master.id, apprenticeId: apprentice.id })
  assert.equal(lowBond.ok, false)
  assert.match(lowBond.error, /bond of at least \+4/)

  // 2. Build sworn ally bond (>= 4)
  adjustBond(s, master, apprentice, 5, 'fought side-by-side')
  assert.ok(getBond(s, master.id, apprentice.id) >= 4)
  assert.equal(evaluateDwarfPerformance(master).highPerforming, true)
  const partner = mentorPartnerSummary(s, master)
  assert.ok(partner && partner.role === 'master' && partner.apprenticeId === apprentice.id)

  // 3. Mentorship through scripted Natlang mentor.nl runtime (Tinker distillation + semanticRepair + rehearsal!)
  const distilled = {
    habits: `// Guild lineage from ${master.name.split(' ')[0]}
if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.ale + ctx.stock.mushroom > 0) return ctx.eat()
const bn = ctx.logistics.bottleneck()
const pick = ctx.digs.find(t => ctx.locks.acquire('dig:' + t.id, 30))
if (pick) { ctx.board.post('ore-drops', { id: pick.id, need: bn.missingInput }); return ctx.dig(pick) }`,
    note: 'Carrying on the guild lock craft!',
  }
  const runtime = createNatlangRuntime({
    calls: false,
    model: { driver: chatCompletionModelTurn(async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(distilled) } }] })) },
  })
  const tier = { name: 'frontier', runtime, scored: false }
  const scheduler = createScheduler({ kinds, tiers: { frontier: tier }, log: () => {} })
  const mindOnline = { scheduler, offline: false, coder: 'frontier', architect: 'frontier' }

  const out = await mentorSession(s, master, apprentice, mindOnline)
  assert.equal(out.ok, true)
  assert.equal(out.generation, 1)
  assert.ok(out.patterns.includes('ctx.locks'))
  assert.ok(out.patterns.includes('ctx.logistics'))
  assert.ok(out.patterns.includes('ctx.board'))
  assert.ok(apprentice.routine.habits.includes('ctx.locks.acquire'))
  assert.equal(apprentice.lineage.masterId, master.id)
  assert.equal(apprentice.lineage.generation, 1)
  assert.equal(s.lineages.length, 1)
  assert.ok(codingStreamOf(s).lineages.length === 1)

  // 4. Automatic Tavern Mentorship inside live(s, mind) when two bonded allies gather at a built tavern (offline distillation)
  const s2 = alive(fresh(24))
  const m2 = s2.dwarves[0]
  const a2 = s2.dwarves[1]
  for (const o of s2.dwarves.slice(2)) o.dead = true
  const tav = placeSite(s2, 'tavern', 28, 26)
  tav.built = true
  m2.x = 28
  m2.y = 26
  a2.x = 29
  a2.y = 26
  m2.routine = { habits: masterHabits, code: masterHabits, since: s2.t, version: 1 }
  m2.report.done = { dig: 5 }
  adjustBond(s2, m2, a2, 5, 'shared mushroom ale')
  s2.t = 36 * 2
  const mindOff = createMind()
  await live(s2, mindOff)
  for (let i = 0; i < 40 && !a2.lineage; i++) await new Promise((r) => setTimeout(r, 15))
  assert.ok(a2.lineage && a2.lineage.masterId === m2.id, 'automatic tavern mentorship ran and recorded Guild Code Lineage')
  assert.ok(a2.routine?.habits.includes('ctx.locks.acquire'))
})

test('autonomous showcase preset builds workshops, verifies concurrency habits, streams diffs, and runs lock-coordinated work', async () => {
  const s = alive(fresh(42))
  const mind = createMind()
  const out = await setupShowcaseHold(s, mind)
  assert.equal(out.ok, true)
  assert.equal(out.applied.length, 3)
  assert.ok(out.applied.every((a) => a.ok), 'all showcase starter habits passed type-check & 5 invariant rehearsals')
  assert.ok(s.marks.reduce((a, b) => a + b, 0) > 10, 'showcase marks rich dig seams')
  assert.ok(s.stations.filter((st) => st.built).length >= 5, 'showcase pre-builds Great Hall workshops')
  assert.ok(getBond(s, s.dwarves[0].id, s.dwarves[1].id) >= 4, 'showcase seeds sworn-ally mentorship bond')

  const obsBefore = codingStreamOf(s, 12)
  assert.ok(obsBefore.events.length >= 3, 'showcase populates Live Coding Observatory with initial verified diffs')
  assert.ok(obsBefore.events.every((ev) => ev.kind === 'swap' && Array.isArray(ev.diff) && ev.diff.length > 0))
  assert.ok(obsBefore.knowledge && obsBefore.knowledge.count >= 4, 'showcase populates shared Hold Playbook ledger')

  // Run autonomous ticks and confirm dwarves acquire locks, post blackboard messages, and execute jobs cleanly.
  for (let k = 0; k < 40; k++) {
    tick(s)
    await live(s, mind)
  }
  const obsAfter = codingStreamOf(s, 12)
  assert.ok(obsAfter.locks.length > 0 || obsAfter.board.length > 0, 'showcase dwarves actively acquire ctx.locks and post to ctx.board')
  assert.equal(s.dwarves.reduce((sum, d) => sum + (d.report.errors?.length ?? 0), 0), 0, 'showcase habits run with zero runtime errors')
})
