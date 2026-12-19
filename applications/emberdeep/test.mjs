import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { fresh, tick, observe, assign, markRect, placeSite, stockOf, wealth, idx, field, DAY, W } from './world.mjs'
import { founders, check } from './routine.mjs'
import { lifeOf } from './dwarves.mjs'
import { createMind, live, resolvePlace, sentences, troubled, stewardRule, hear, kinds, rewrite } from './hold.mjs'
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
