import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { fresh, scene, view, chat, seal } from './world.mjs'
import { carrier } from './charter.mjs'
import { createLife } from './living.mjs'
import { lifeOf } from './lives.mjs'
import { begin, HOUR } from './deeds.mjs'

const named = (s, id) => s.units.find((a) => a.id === id)
const idle = ''
function yard() {
  const s = fresh()
  s.units = s.units.filter((a) => a.id !== 'regent')
  for (const a of [...s.units, ...Object.values(s.locals)]) a.routine = idle
  return s
}
// Every valley a test brings to life is stopped after it.
const lives = []
afterEach(async () => {
  for (const life of lives.splice(0)) await life.close()
})
function live(s, think = null) {
  const life = createLife(s, { think, log: () => {} })
  lives.push(life)
  return life
}
// A mind the test answers by hand: each question waits until the test answers it.
function mind() {
  const asked = []
  return {
    asked,
    think: (owner, input) =>
      new Promise((resolve) => {
        const q = {
          owner,
          input,
          answer(value, probabilities) {
            asked.splice(asked.indexOf(q), 1)
            resolve({ value, probabilities })
          },
        }
        asked.push(q)
      }),
    of: (owner) => asked.find((q) => q.owner === owner),
  }
}
// Let valley time pass (bringing the valley to life first if needed), then copy every program's state into the save.
async function pass(s, seconds, think) {
  const life = lifeOf(s) ?? live(s, think)
  await life.advance(seconds)
  life.save()
  return life
}
async function until(s, done, limit = 120) {
  for (let t = 0; t < limit && !done(); t += 0.5) await pass(s, 0.5)
  assert(done(), 'the valley did not get there in ' + limit + ' seconds')
}
const answer = async (s, q, value, probabilities) => {
  assert(q, 'nobody is asking')
  q.answer(value, probabilities)
  await pass(s, 0.3)
}

test('a witness must travel home before a remote observation reaches the atlas', async () => {
  const s = yard(),
    a = named(s, 'oak')
  a.memory = 'private'
  const before = view(s)
  a.routine = 'if (ctx.here !== "bridge") await this.travelTo("bridge")'
  await until(s, () => a.at === 'bridge' && !a.motion)
  assert.deepEqual(view(s).intel.west, before.intel.west)
  assert(!JSON.stringify(view(s)).includes('"private"'))
  assert(!JSON.stringify(scene(s, s.units[0])).includes('"private"'))
  a.routine = 'await this.travelTo("keep")'
  await pass(s, 3)
  assert(!view(s).intel.bridge)
  await until(s, () => view(s).intel.bridge, 200)
  assert.equal(view(s).intel.bridge.witness, 'Rowan')
  assert.equal(a.at, 'keep')
})
test('ranks have no remote hearing and no shared memory', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    n = named(s, 'nell'),
    p = named(s, 'pip')
  p.at = 'mill'
  a.routine = `if (ctx.state.done) return
ctx.state.done = true
await this.say("Listen.")
await this.command("Report to mill")
await this.travelTo("west")`
  await pass(s, 1)
  assert.equal(a.at, 'keep')
  assert.equal(a.motion.sites[0], 'west')
  assert.equal(n.order, 'Report to mill')
  assert.equal(p.order, '')
  assert.equal(named(s, 'lark').order, '')
  assert.deepEqual(
    named(s, 'lark').heard.map((v) => v.text),
    ['Listen.', 'Report to mill'],
  )
  assert.equal(n.pack.length, 0)
  assert.equal(p.pack.length, 0)
})
test('a slow model holds up only the one who is thinking', async () => {
  const s = fresh(),
    a = named(s, 'ash'),
    scout = named(s, 'oak'),
    m = mind()
  live(s, m.think)
  await pass(s, 1)
  assert.equal(scout.motion.sites.at(-1), 'bridge')
  assert.equal(a.at, 'keep')
  const q = m.of(a)
  assert.equal(q.input.key, 'duty')
  assert(a.thinking)
  await pass(s, 5)
  assert.equal(m.of(a), q, 'asked once')
  named(s, 'pip').at = 'watch'
  await answer(s, q, 'bridge')
  assert.equal(a.motion.sites.at(-1), 'bridge')
  assert(named(s, 'nell').order.includes('Crown Bridge'))
  assert(!named(s, 'pip').order)
  assert(!a.thinking)
})
test('a single program divides bread, writes private letters, remembers and travels', async () => {
  const s = yard(),
    a = s.units[0],
    b = s.units[1]
  b.food = 2
  a.routine = carrier
  await pass(s, 1)
  assert.equal(a.motion.sites.at(-1), 'bridge')
  assert.equal(a.state.trips, 1)
  assert.equal(b.pack.find((o) => o.kind === 'letter').from, 'Captain Alden')
  assert.equal(b.food, 4)
  assert.equal(a.food, 5)
  assert(!JSON.stringify(view(s).intel).includes('Rations from the baggage train'))
})
test('a program sees only data, and impossible actions come back with a reason', async () => {
  const s = yard(),
    a = named(s, 'ash')
  a.routine = `if (ctx.state.done) return
ctx.state.done = true
ctx.state.probe = [typeof process, typeof fetch, typeof require].join()
ctx.state.road = await this.travelTo("nowhere")
ctx.state.give = await this.give({ id: "thorn" }, 1, "x")`
  named(s, 'pip').routine = 'for (;;) {}'
  named(s, 'nell').routine = 'return ctx.play({ title: "x" })'
  await pass(s, 2)
  assert.equal(a.state.probe, 'undefined,undefined,undefined')
  assert.match(a.state.road.reason, /mapped place/)
  assert.match(a.state.give.reason, /ally beside you/)
  assert.match(named(s, 'pip').fault, /ran too long/)
  assert.match(named(s, 'nell').fault, /ctx\.play is gone\. Act directly/)
})
test('six bells end a contest, ties award nothing', async () => {
  const s = yard(),
    b = named(s, 'oak'),
    r = named(s, 'thorn')
  b.at = r.at = 'bridge'
  // Isolate scoring from the scout's choice to rest when tired.
  delete b.methods.onExhaustion
  b.routine = r.routine = 'if (ctx.acts.includes("claim")) await this.claim()'
  await pass(s, HOUR + 0.5)
  assert.deepEqual(s.bells, [0, 0])
  r.at = 'red'
  r.routine = idle
  await until(s, () => s.end, HOUR * 7)
  assert.match(s.end, /Greykeep/)
  assert.deepEqual(s.bells, [6, 0])
})
test('Mira’s council drafts a copy, the world checks it, and a sealed copy trains until the hour ends', async () => {
  const s = yard()
  const rooms = []
  const counsel = async (room) => {
    rooms.push(room)
    // The first draft breaks a rule; the check sends the problem back to the same stage.
    return {
      kind: 'copy',
      reply: 'Ready',
      pupil: 'ash',
      name: 'Birch',
      oath: 'Carry reports.',
      superior: 'commander',
      routine: room.retry ? 'await this.wait(5)' : 'return ctx.play({ title: "x", step: "red" })',
      handlers: [],
    }
  }
  await chat(s, 'Make a copy', counsel)
  assert.equal(rooms.length, 2)
  assert.equal(rooms[1].retry.kind, 'copy')
  assert.match(rooms[1].retry.problem, /ctx\.play is gone/)
  assert(!JSON.stringify(rooms[0]).includes('Marshal Vey'))
  seal(s)
  const b = s.units.at(-1)
  assert.equal(b.training, true)
  assert.equal(b.parent, 'ash')
  assert.deepEqual([s.gold, s.levy, s.stores.keep], [16, 11, 24])
  assert.deepEqual(scene(s, b).acts, ['rest'])
  await pass(s, HOUR + 2)
  assert(!b.training)
  assert.equal(b.skill, 2)
  assert(!b.fault)
  assert.equal(lifeOf(s).status(b.id).running, true)
})
test('an order cannot reach someone who departed while the ink dried', () => {
  const s = fresh()
  s.draft = { proposal: 'order', words: 'Return', pupil: 'oak' }
  assert.throws(() => seal(s), /Greykeep/)
  assert.equal(named(s, 'oak').order, '')
})

import { createMinds, frontierTier, priorityOf, PLAYER, NEAR, STORY, IDLE } from './minds.mjs'
const flush = () => new Promise((r) => setImmediate(r))
test('the scheduler serves the commander first and leaves the last slot free of idle thinkers', async () => {
  const started = []
  const gates = []
  const tier = { runtime: { run: (fn) => fn() } }
  const minds = createMinds({ tiers: { local: tier, frontier: tier }, slots: { local: 2, frontier: 1 }, log: () => {} })
  const { kinds } = await import('./minds.mjs')
  kinds.wait = (_, input) => {
    started.push(input)
    return new Promise((resolve) => gates.push(() => resolve(input)))
  }
  const local = (input, priority, owner) => minds.run('wait', input, { tier: 'local', priority, owner })
  const first = local('idle-1', IDLE, 'i1')
  local('idle-2', IDLE, 'i2')
  await flush()
  assert.deepEqual(started, ['idle-1'])
  local('story', STORY)
  await flush()
  assert.deepEqual(started, ['idle-1', 'story'])
  local('near', IDLE, 'n')
  // The commander comes near someone who is still waiting to think: attention raises them.
  minds.rank((owner) => (owner === 'n' ? NEAR : IDLE))
  const mine = local('mine', PLAYER)
  assert(minds.busy(NEAR))
  gates.shift()()
  await flush()
  assert.deepEqual(started, ['idle-1', 'story', 'mine'])
  assert.equal(await first, 'idle-1')
  gates.shift()()
  await flush()
  assert.deepEqual(started.slice(3), ['near'])
  gates.shift()()
  assert.equal(await mine, 'mine')
  delete kinds.wait
})
test('everyone lives without a model: routines march and speak, and thoughts wait in order of attention', async () => {
  const s = fresh()
  const asked = []
  live(s, (owner) => {
    asked.push(owner.id)
    return new Promise(() => {})
  })
  await pass(s, 1)
  assert.equal(named(s, 'oak').motion.sites.at(-1), 'bridge')
  assert.equal(named(s, 'lark').motion.sites.at(-1), 'bridge')
  assert.equal(named(s, 'ash').at, 'keep')
  assert.match(named(s, 'ash').thinking.question, /destination/)
  assert(asked.includes('ash') && asked.includes('regent'))
  assert.equal(priorityOf(s, named(s, 'ash')), NEAR)
  assert.equal(priorityOf(s, named(s, 'regent')), STORY)
})
test('a courier can ask about rumour without spending inference on a clear road', async () => {
  const s = yard(),
    a = s.units[1],
    m = mind()
  a.routine = `const asked = ctx.voices.filter((v) => v.text.includes("?"))
if (asked.length && !ctx.state.weighed) {
  ctx.state.weighed = await this.decide("word", "Believe this?", ["verify", "accept"], asked)
  return
}
if (ctx.here !== "west") await this.travelTo("west")`
  live(s, m.think)
  await pass(s, 1)
  assert.equal(a.motion.sites[0], 'west')
  await until(s, () => a.at === 'west' && !a.motion)
  assert(!m.of(a))
  a.heard = [{ text: 'Is it true?', hour: s.t }]
  await pass(s, 4)
  const q = m.of(a)
  assert.equal(q.input.evidence[0].text, 'Is it true?')
  await answer(s, q, 'verify', [{ value: 'verify', probability: 0.8 }])
  assert.equal(a.state.weighed, 'verify')
  assert.deepEqual(a.thoughts.at(-1).options, [
    { value: 'verify', p: 0.8 },
    { value: 'accept', p: null },
  ])
})

import { listen, sight, terrain } from './public/valley.mjs'
test('a voice can carry without words, and a quiet conversation can be overheard', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    n = named(s, 'nell'),
    p = named(s, 'pip')
  a.place = n.place = { x: 18, y: 49 }
  p.place = { x: 18.6, y: 49 }
  a.routine = `if (ctx.state.done) return
ctx.state.done = true
const friend = (await this.look()).find((b) => b.id === "nell")
await friend.tell("Pear cider", "whisper")
await this.command("Stay", "whisper")`
  await pass(s, 1)
  assert.equal(n.order, 'Stay')
  assert.equal(n.heard[0].direct, true)
  assert.equal(p.order, '')
  assert.equal(p.heard[0].understood, false)
  assert.equal(p.heard[0].text, '')
  assert(!JSON.stringify(p.papers).includes('Pear cider'))
  const other = listen(a, { ...p, place: a.place }, { to: n.id, volume: 'whisper', speech: 'hello' }, 1)
  assert.equal(other.overheard, true)
  assert.equal(other.text, 'hello')
  assert.equal(
    listen({ ...a, at: 'mill' }, { ...n, at: 'mill' }, { volume: 'whisper', speech: 'hello' }, 1),
    undefined,
  )
})
test('standing together, using fixtures and moving away', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    b = named(s, 'lark')
  a.routine = 'if (!ctx.state.near) { ctx.state.near = true; await ctx.visible.find((b) => b.id === "lark").approach() }'
  await pass(s, 8)
  assert(gap(point(a), point(b)) <= 1.03)
  const door = landmarks(s.fixtures).find((o) => o.id === 'keep-granary')
  assert(!scene(s, a).acts.includes('load'))
  a.routine = 'if (!ctx.state.door) { ctx.state.door = true; await ctx.objects.find((o) => o.kind === "granary").approach() }'
  await pass(s, 8)
  assert(gap(point(a), door) < 1)
  a.routine = `if (ctx.state.used) return
ctx.state.used = true
const o = ctx.objects.find((o) => o.kind === "granary")
ctx.state.stock = (await o.inspect()).remaining
ctx.state.load = await o.use()`
  await pass(s, 5)
  assert.equal(a.state.stock, s.stores.keep + 3)
  assert.deepEqual(a.state.load, { ok: true, food: 3 })
  assert.equal(a.food, 10)
  a.routine = 'await this.travelTo("mill")'
  await pass(s, 1)
  assert(a.place)
  assert.equal(a.motion.sites[0], 'mill')
  await until(s, () => a.at === 'mill' && !a.motion)
})
test('a program awaits two thoughts in turn, starts over after a restart and hands over once', async () => {
  let s = yard(),
    a = named(s, 'ash')
  const m = mind()
  a.routine = `if (ctx.state.count) return
const first = await this.decide("a", "What?", ["bread", "apple"], ctx.stock)
const second = await this.decide("b", "Which?", ["lark", "pip"], first)
ctx.state.count = 1
await this.give(ctx.visible.find((p) => p.id === second), 1, first)`
  live(s, m.think)
  await pass(s, 1)
  await answer(s, m.of(a), 'bread')
  assert.equal(m.of(a).input.key, 'b')
  s = JSON.parse(JSON.stringify(s))
  a = named(s, 'ash')
  const again = mind()
  live(s, again.think)
  await pass(s, 1)
  assert.equal(again.of(a).input.key, 'a')
  await answer(s, again.of(a), 'bread')
  await answer(s, again.of(a), 'lark')
  assert.equal(a.state.count, 1)
  assert.equal(named(s, 'lark').food, 8)
  assert.equal(a.food, 6)
  assert(!again.of(a))
})
test('daylight observations never grant remote handoffs or inventory', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    b = named(s, 'lark')
  b.at = 'watch'
  assert(terrain('watch').elevation > terrain('keep').elevation)
  assert(sight(a, b, 2))
  assert(!sight(a, b, 4))
  s.t = 2
  const v = scene(s, a)
  assert.equal(v.visible.find((p) => p.id === b.id).food, undefined)
  assert.match((await begin(s, a, 'give', [{ id: 'lark' }, 1, ''])).reason, /ally beside you/)
  assert.match((await begin(s, a, 'tell', [{ id: 'lark' }, 'hi'])).reason, /someone here/)
})
test('a new order restarts the hearer, so an unfinished thought about the old plan never acts', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    m = mind()
  a.routine = `if (ctx.sealed) {
  if (ctx.state.said !== ctx.sealed) await this.say(ctx.sealed)
  ctx.state.said = ctx.sealed
  return
}
const choice = await this.decide("a", "Where?", ["mill", "west"], ctx.food)
await this.travelTo(choice)`
  live(s, m.think)
  await pass(s, 1)
  const q = m.of(a)
  s.draft = { proposal: 'order', words: 'Stay', pupil: 'ash' }
  seal(s)
  await pass(s, 2)
  q.answer('mill')
  await pass(s, 2)
  assert.equal(a.at, 'keep')
  assert.equal(a.motion, null)
  assert.equal(s.voices.at(-1).text, 'Stay')
})
test('nonverbal events have a local level without disclosing identities', async () => {
  const s = yard(),
    a = named(s, 'ash')
  a.routine = 'await this.travelTo("mill")'
  await pass(s, 1)
  const [sound] = view(s).sounds
  assert.equal(sound.kind, 'footsteps')
  assert(sound.db > terrain('keep').noise)
  assert.deepEqual(Object.keys(sound).sort(), ['db', 'hour', 'kind'])
  assert.equal(scene(s, named(s, 'fox')).sounds.length, 0)
})

import { queue } from './actors.mjs'
test('scoped interfaces follow distance, entry, exit and memory without retaining access', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    b = named(s, 'lark')
  b.at = 'watch'
  s.t = 2
  s.clock = HOUR
  a.place = pointToPlace(landmarks(s.fixtures).find((o) => o.id === 'keep-granary'))
  a.routine = `if (ctx.inside || ctx.state.outer) return
const friend = ctx.visible.find((p) => p.id === "lark")
const methods = await friend.methods()
ctx.state.outer = [typeof friend.tell, Object.keys(methods), await friend.describe()]
const door = (await this.surroundings()).find((o) => o.kind === "granary")
await door.enter()`
  await pass(s, 3)
  assert.equal(a.inside, 'keep-granary')
  assert.equal(a.state.outer[0], 'undefined')
  assert.deepEqual(a.state.outer[1].sort(), ['approach', 'describe', 'methods'])
  const v = scene(s, a)
  assert.equal(v.visible.length, 1)
  assert.equal(v.objects.length, 1)
  assert(v.objects[0].grants.leave)
  assert(!v.objects[0].grants.enter)
  assert(v.memories.some((o) => o.id === b.id && !o.grants))
  assert(!view(s).local.some((p) => p.id === a.id))
  assert.match((await begin(s, a, 'fixture', ['keep-yard', 'enter'])).reason, /Refresh/)
  a.routine = 'if (ctx.inside) await ctx.objects[0].leave()'
  await pass(s, 2)
  assert(!a.inside)
})
test('a person keeps walking while an event method thinks, and the thought survives a save', async () => {
  let s = yard(),
    a = named(s, 'ash')
  const m = mind()
  a.methods.onHear = 'ctx.state.decision = await this.decide("news", "Credit this?", ["yes", "no"], event.voice)'
  a.methods.onNoise = 'ctx.state.noises = (ctx.state.noises ?? 0) + 1'
  queue(s, a, 'onHear', { voice: { text: 'News' } })
  queue(s, a, 'onNoise', { sound: { kind: 'bell' } })
  a.routine = 'if (ctx.here !== "mill") await this.travelTo("mill")'
  live(s, m.think)
  await pass(s, 1)
  assert.equal(a.motion.sites[0], 'mill')
  assert.equal(a.state.noises, 1)
  assert.equal(m.of(a).input.key, 'news')
  // Saved while thinking: after the restart the event is handled again from the start.
  s = JSON.parse(JSON.stringify(s))
  a = named(s, 'ash')
  const again = mind()
  live(s, again.think)
  await pass(s, 1)
  await answer(s, again.of(a), 'yes')
  assert.equal(a.state.decision, 'yes')
  await until(s, () => a.at === 'mill' && !a.motion)
  await pass(s, 1)
  assert.equal(a.state.lastArrival, 'mill')
  assert.deepEqual(a.inflight, [])
})
test('a local letter changes ownership exactly once and stale references expire', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    b = named(s, 'nell')
  a.pack.push({ kind: 'letter', title: 'Letter', id: 'birch', version: 1, from: 'Mira', text: 'Birch' })
  a.routine = `if (ctx.state.read) return
const note = ctx.possessions[0]
ctx.state.read = await note.open()
await note.pass(ctx.visible.find((p) => p.id === "nell"))`
  await pass(s, 1)
  assert.equal(a.state.read, 'Birch')
  assert.equal(a.pack.length, 0)
  assert.equal(b.pack[0].text, 'Birch')
  assert(!JSON.stringify(scene(s, named(s, 'pip'))).includes('Birch'))
  assert.match((await begin(s, a, 'item', ['pass', b.pack[0].id, 1, { id: 'nell' }])).reason, /Refresh/)
})
test('a new action interrupts the one under way, while a quick method only updates state', async () => {
  const s = yard(),
    a = named(s, 'ash')
  a.methods.onTimer = 'ctx.state.heard = (ctx.state.heard ?? 0) + 1\nctx.state[event.text] = await this.wait(4)'
  a.methods.onNoise = 'ctx.state.bell = true'
  queue(s, a, 'onTimer', { text: 'first' })
  await pass(s, 1)
  queue(s, a, 'onTimer', { text: 'second' })
  queue(s, a, 'onNoise')
  await pass(s, 5)
  assert(a.state.bell)
  assert.equal(a.state.heard, 2)
  // Waiting is not a bodily action: both waits run out side by side.
  assert.deepEqual([a.state.first, a.state.second], [{ ok: true }, { ok: true }])
  a.methods.onTimer = 'ctx.state[event.text] = await this.rest()'
  await pass(s, 1.5)
  queue(s, a, 'onTimer', { text: 'long' })
  await pass(s, 1)
  queue(s, a, 'onTimer', { text: 'short' })
  await pass(s, 10)
  assert.deepEqual(a.state.long, { ok: false, reason: 'interrupted' })
  assert.deepEqual(a.state.short, { ok: true })
})
test('Mira can charter a workshop, welcome a visitor and consume finite grain', async () => {
  const s = yard(),
    a = named(s, 'ash')
  await chat(s, 'Make a bakery', async () => ({
    reply: 'Ready',
    kind: 'workshop',
    name: 'Sunloaf',
    workshop: '',
    handlers: [
      { event: 'onHour', body: 'await this.grind(5)' },
      { event: 'onEnter', body: 'await this.post("Hello " + event.visitor)' },
    ],
  }))
  seal(s)
  const o = s.fixtures.at(-1)
  assert.equal(s.gold, 21)
  a.place = pointToPlace(landmarks(s.fixtures).find((d) => d.id === o.id))
  a.routine = 'if (!ctx.inside) await ctx.objects.find((o) => o.name === "Sunloaf").enter()'
  await pass(s, HOUR + 1)
  assert.equal(o.notice, 'Hello Captain Alden')
  assert.equal(a.wetness, 0)
  assert.equal(named(s, 'lark').wetness, 1)
  assert.equal(named(s, 'nell').wetness, 3)
  assert.equal(s.stores.keep, 35)
  await pass(s, HOUR)
  assert.equal(o.grain, 0)
  assert.equal(s.stores.keep, 40)
  assert.equal(s.stores.mill, 24)
  o.methods.onHour = 'await this.grind(-2)'
  await pass(s, HOUR)
  assert.match(o.fault, /whole number of grain/)
})
test('a charter can give a new named method a personal NatLang decision', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    m = mind()
  await chat(s, 'Teach Alden', async () => ({
    kind: 'revise',
    pupil: a.id,
    reply: 'Ready',
    name: a.name,
    oath: a.oath,
    routine: 'await this.wait(5)',
    handlers: [
      {
        event: 'onGift',
        question: 'How to thank them?',
        options: ['sing', 'smile'],
        body: 'ctx.state.thanks = event.choice',
      },
    ],
  }))
  seal(s)
  assert(view(s).books.ash.files['onGift.ts'].includes('this.decide'))
  live(s, m.think)
  await pass(s, HOUR + 1)
  queue(s, a, 'onGift', { food: 1, from: 'Mira' })
  await pass(s, 1)
  assert.equal(m.of(a).input.evidence.from, 'Mira')
  await answer(s, m.of(a), 'smile')
  assert.equal(a.state.thanks, 'smile')
})
test('a workshop thinks in the same queue, and its decision acts on the building as it stands', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    o = s.fixtures.find((o) => o.id === 'keep-yard'),
    m = mind()
  a.place = pointToPlace(landmarks(s.fixtures).find((d) => d.id === o.id))
  o.methods.onEnter =
    'const greeting = await this.decide("welcome", "How to greet?", ["hello", "hail"], event)\nawait this.post(greeting)'
  a.routine = 'if (!ctx.inside && !ctx.state.in) { ctx.state.in = true; await ctx.objects.find((o) => o.kind === "yard").enter() }'
  live(s, m.think)
  await pass(s, 2)
  const q = m.of(o)
  assert.equal(q.input.page, 'judgment')
  assert.equal(q.input.evidence.visitor, 'Captain Alden')
  await answer(s, q, 'hail')
  assert.equal(o.notice, 'hail')
  assert.deepEqual(o.events, [])
})
test('a reminder rings on time while a decision is still waiting', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    m = mind()
  a.routine = `if (!ctx.state.set) {
  ctx.state.set = true
  await this.remind(8, "market")
}
ctx.state.errand = await this.decide("errand", "Which?", ["A", "B"], ctx.food)`
  live(s, m.think)
  await pass(s, 4)
  assert(m.of(a))
  assert.equal(a.state.reminder, undefined)
  await pass(s, 6)
  assert.equal(a.state.reminder, 'market')
  assert(m.of(a))
})
test('a tired scout rests before going on with the routine', async () => {
  const s = yard(),
    a = named(s, 'oak')
  a.fatigue = 9
  a.routine = 'if (ctx.here !== "keep") await this.travelTo("keep")'
  queue(s, a, 'onExhaustion')
  await pass(s, 4)
  assert.equal(a.at, 'west')
  assert.equal(a.doing.kind, 'rest')
  await pass(s, 6)
  assert.equal(a.fatigue, 3) // Rest removes four fatigue and the elm bower removes two more.
  await pass(s, 1)
  assert.equal(a.motion.sites[0], 'keep')
})

import { act, advance, council, envision, field, respond } from './adventure.mjs'
import { point, gap, centers, lights, route, landmarks } from './public/paths.mjs'
test('private Animus computes over visible objects and travels through all three lights', async () => {
  const s = yard()
  const draft = await envision(s, 'Visit the lights', async (input) => {
    assert(!JSON.stringify(input.world).includes('Marshal Vey'))
    return {
      reply: 'Ready',
      steps: input.world.objects
        .filter((o) => o.kind === 'light')
        .flatMap((o) => [
          { op: 'go', id: o.id },
          { op: 'kindle', id: o.id },
        ]),
    }
  })
  s.journey.plan = draft.plan
  for (let i = 0; i < 600 && s.journey.plan.length; i++) await advance(s, { seconds: 0.25 })
  assert.deepEqual(
    s.journey.lights,
    lights.map((o) => o.id),
  )
  assert.equal(s.player.at, 'mill')
  assert(!field(s).goal)
  assert(!council(s))
  assert(s.units.every((a) => a.heard.length === 0))
  assert(gap(point(s.mira), centers.keep) < 10)
  await assert.rejects(act(s, { op: 'kindle', id: 'light-keep' }), /available/)
})
test('direct speech is heard separately and a reply cannot follow a departed listener', async () => {
  const s = yard()
  rememberFact(s, s.mira, 'note', 'Keep a promise')
  rememberFact(s, named(s, 'ash'), 'note', 'Secret')
  const job = await act(s, { op: 'say', text: 'Good morning', id: 'mira' })
  assert.equal(job.input.voice.text, 'Good morning')
  assert.deepEqual(
    job.input.recollections.map((r) => r.text),
    ['Keep a promise'],
  )
  assert(named(s, 'ash').heard.at(-1).overheard)
  assert(s.mira.heard.at(-1).direct)
  s.player.place = { x: 82, y: 74 }
  s.player.at = 'ford'
  respond(s, job, { words: 'A secret', memory: 'Remember the visit' })
  assert.equal(s.player.heard.length, 0)
  assert.equal(s.mira.memory, 'Remember the visit')
  assert(!JSON.stringify(field(s)).includes('A secret'))
  await assert.rejects(act(s, { op: 'say', id: 'mira', text: 'Follow?' }), /sight/)
})
test('the commander is a scoped recipient, can enter a room and reclaim movement', async () => {
  const s = yard()
  assert(scene(s, named(s, 'ash')).visible.some((o) => o.id === 'commander'))
  s.journey.plan = [
    { op: 'go', id: 'keep-granary' },
    { op: 'enter', id: 'keep-granary' },
  ]
  for (let i = 0; i < 20 && s.journey.plan.length; i++) await advance(s, { seconds: 0.24 })
  assert.equal(s.player.inside, 'keep-granary')
  assert(!scene(s, named(s, 'ash')).visible.some((o) => o.id === 'commander'))
  await act(s, { op: 'load', id: 'keep-granary' })
  assert.equal(s.player.food, 10)
  await act(s, { op: 'leave', id: 'keep-granary' })
  s.journey.plan = [{ op: 'go', id: 'mill' }]
  await advance(s, { dx: 1, seconds: 0.1 })
  assert.equal(s.journey.plan.length, 0)
})
test('Mira follows physically, can wait, and has no access to private instructions', async () => {
  const s = yard()
  respond(s, await act(s, { op: 'say', id: 'mira', text: 'Walk with me?' }), {
    words: 'Yes.',
    memory: 'Walk',
    company: 'follow',
  })
  for (let i = 0; i < 12; i++) await advance(s, { dz: 1, seconds: 0.22 })
  assert(gap(point(s.player), point(s.mira)) < 4)
  respond(s, await act(s, { op: 'say', id: 'mira', text: 'Wait here?' }), {
    words: 'Yes.',
    memory: 'Wait',
    company: 'stay',
  })
  const p = point(s.mira)
  await advance(s, { dx: 1, seconds: 0.2 })
  assert.deepEqual(point(s.mira), p)
  await assert.rejects(
    envision(s, 'test', async () => ({ reply: '', steps: [{ op: 'teleport' }] })),
    /unknown action/,
  )
  assert.deepEqual(
    s.mira.heard.map((v) => v.text),
    ['Walk with me?', 'Wait here?'],
  )
})
test('the lantern recalls only an awakened party together in the open', async () => {
  const s = yard()
  await assert.rejects(act(s, { op: 'recall' }), /three lights/)
  s.journey.lights = lights.map((o) => o.id)
  s.player.at = s.mira.at = 'mill'
  s.player.place = s.mira.place = { x: 16, y: 76 }
  respond(s, await act(s, { op: 'say', id: 'mira', text: 'Walk with me?' }), {
    words: 'Yes.',
    memory: 'Walk',
    company: 'follow',
  })
  await act(s, { op: 'recall' })
  assert(council(s))
})
test('the river is crossed at the bridge and routes skirt closed building walls', () => {
  const s = yard(),
    buildings = landmarks(s.fixtures)
  const path = route(centers.keep, centers.red, buildings)
  assert(path.some((p) => Math.abs(p.x - 255) < 3 && Math.abs(p.z - 188) <= 3))
  assert.throws(() => route(centers.keep, { x: 81, z: 190 }, buildings), /doorway/)
})

test('a volume travels in one pack, then teaches a distant reader a live method', async () => {
  const s = yard(),
    a = named(s, 'lark'),
    b = named(s, 'oak'),
    m = mind()
  a.place = { ...s.player.place }
  const delivery = { site: 'west', reader: b.name }
  await act(s, { op: 'hand', id: a.id, item: 'company', delivery })
  assert(!s.player.pack.some((o) => o.id === 'company'))
  await assert.rejects(act(s, { op: 'hand', id: a.id, item: 'company' }), /pack/)
  live(s, m.think)
  await pass(s, 1)
  const q = m.of(a)
  assert(q.input.evidence.object.body.includes('this.follow'))
  await answer(s, q, 'carry')
  await until(s, () => b.pack.some((o) => o.id === 'company'), 200)
  assert.equal(a.at, 'west')
  assert.equal(a.pack.filter((o) => o.kind === 'book').length, 0)
  await pass(s, 1)
  await answer(s, m.of(b), 'learn')
  assert.equal(b.routine, b.pack[0].body)
  assert.equal(b.verse, b.pack[0].verse)
  assert.equal(b.state.echo, undefined)
})
function pointToPlace(p) {
  return { x: p.x / 5, y: p.z / 4 }
}
test('a deceptive cover can be declined and knowledge alone leaves the daily routine intact', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    m = mind()
  a.place = { ...s.player.place }
  live(s, m.think)
  for (const [book, choice] of [
    ['echo', 'decline'],
    ['guide', 'learn'],
  ]) {
    await act(s, { op: 'hand', id: a.id, item: book })
    await pass(s, 1)
    await answer(s, m.of(a), choice)
    await pass(s, 1)
    assert.equal(a.routine, idle)
  }
  assert.equal(a.lessons.length, 1)
  assert.match(a.lessons[0], /Amber Mill/)
  assert.equal(a.pack.filter((o) => o.kind === 'book').length, 2)
})
test('newly bound books can teach an individual a semantic loop', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    m = mind()
  a.place = { ...s.player.place }
  await act(s, {
    op: 'bind',
    title: 'Spring',
    verse: 'Sing at dawn.',
    body: 'await this.say(await this.decide("verse", "What now?", ["sing", "rest"], ctx.hour))\nawait this.wait(20)',
  })
  await act(s, { op: 'hand', id: a.id, item: 'latest' })
  live(s, m.think)
  await pass(s, 1)
  await answer(s, m.of(a), 'learn')
  await pass(s, 2)
  assert.equal(m.of(a).input.rule, 'Sing at dawn.')
  await answer(s, m.of(a), 'sing')
  assert.equal(s.player.heard.at(-1).text, 'sing')
  assert(s.player.heard.at(-1).audio)
})
test('a follower keeps walking while thinking and loses sight without tracking a hidden person', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    b = named(s, 'lark'),
    m = mind()
  a.place = { x: 18, y: 50.5 }
  b.place = { x: 20, y: 50.5 }
  a.routine = `if (ctx.state.followed) return
ctx.state.followed = true
ctx.state.lost = await this.follow(ctx.visible.find((b) => b.id === "lark"), 2, "last")`
  a.methods.onHear = 'ctx.state.heard = await this.decide("news", "Credit this?", ["yes", "no"], event.voice)'
  live(s, m.think)
  await pass(s, 0.5)
  assert.equal(a.motion.person, b.id)
  queue(s, a, 'onHear', { voice: { text: 'Psst' } })
  await pass(s, 0.3)
  assert(m.of(a))
  const from = point(a)
  b.place = { x: 24, y: 50.5 }
  await pass(s, 0.5)
  assert(gap(point(a), from) > 0, 'walks on while thinking')
  const last = point(b)
  b.place = { x: 90, y: 80 }
  await pass(s, 8)
  assert.equal(a.motion, null)
  assert(gap(point(a), last) < 0.7)
  assert(m.of(a), 'still thinking')
  assert.deepEqual(a.state.lost, { ok: false, reason: 'I lost sight of them.' })
  assert.match((await begin(s, a, 'follow', [{ id: 'lark' }])).reason, /someone you can see/)
})
test('a learned routine still works after the volume leaves and another program becomes active', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    m = mind()
  a.place = { ...s.player.place }
  await act(s, { op: 'hand', id: a.id, item: 'company' })
  live(s, m.think)
  await pass(s, 1)
  await answer(s, m.of(a), 'learn')
  a.routine = `if (!ctx.possessions.length) return
await ctx.possessions[0].pass(ctx.visible.find((b) => b.id === "commander"))`
  await pass(s, 3)
  for (const q of [...m.asked]) q.answer('wait')
  await pass(s, 1)
  assert(s.player.pack.some((b) => b.id === 'company'))
  assert.equal(a.pack.filter((o) => o.kind === 'book').length, 0)
  a.routine = 'await this.practice("company")'
  a.verse = 'A different lesson'
  await pass(s, 2)
  assert.equal(m.of(a).input.rule, a.learned.company.verse)
  await answer(s, m.of(a), 'follow')
  assert.equal(a.motion.person, 'commander')
})
test('knowledge found in a room has only one physical copy', async () => {
  const s = yard()
  const o = landmarks(s.fixtures).find((o) => o.kind === 'yard')
  s.player.place = pointToPlace(o)
  for (let i = 0; i < 2; i++) {
    await act(s, { op: 'enter', id: o.id })
    assert.equal(field(s).nearbyItems.length, 1 - i)
    if (i === 0) await act(s, { op: 'take', item: 'ink-' + o.id })
    await act(s, { op: 'leave', id: o.id })
  }
  assert.equal(s.player.pack.filter((b) => b.id === 'ink-' + o.id).length, 1)
})


test('a coat changes hands twice through ordinary people, including Mira, and changes rain exposure', async () => {
  const s = yard(),
    owner = named(s, 'lark'),
    b = named(s, 'nell'),
    m = mind()
  for (const a of [s.mira, owner, b]) a.place = { ...s.player.place }
  owner.rank = 'Farmer'
  b.rank = 'Courier'
  owner.routine = `if (ctx.state.done || !ctx.possessions.length) return
ctx.state.done = true
await ctx.possessions[0].pass(ctx.visible.find((p) => p.id === "mira"), { site: "keep", reader: "Nell" })`
  live(s, m.think)
  await pass(s, 1)
  assert.equal(s.mira.pack[0].kind, 'coat')
  assert.equal(owner.pack.length, 0)
  const q = m.of(s.mira)
  assert(q.owner.frontier)
  assert.deepEqual(q.input.options.sort(), ['carry', 'decline'])
  assert.equal(q.input.page, 'bearer/read')
  await answer(s, q, 'carry')
  await pass(s, 1)
  assert.equal(b.pack[0].id, 'coat-lark')
  assert.equal(b.pack[0].version, 3)
  assert.equal(s.mira.pack.length, 0)
  await until(s, () => s.t === 2)
  // The coat keeps its wearer drier through the hour's weather.
  assert(b.wetness < owner.wetness)
  assert.equal(s.mira.wetness, owner.wetness)
})
test('receipt is an editable event and a pending judgement leaves the routine running', async () => {
  const s = yard(),
    a = named(s, 'pip'),
    m = mind()
  a.place = { ...s.player.place }
  a.routine = 'ctx.state.count = (ctx.state.count ?? 0) + 1\nawait this.wait(1)'
  await act(s, { op: 'hand', item: 'guide', id: a.id, delivery: { reader: 'Rowan', site: 'west' } })
  live(s, m.think)
  await pass(s, 4)
  assert(m.of(a))
  assert(a.state.count >= 2, 'the routine runs while the bearer thinks')
  await answer(s, m.of(a), 'carry')
  await pass(s, 1)
  assert.equal(a.motion.sites.at(-1), 'west')
  a.methods.onReceive = 'ctx.state.changed = event.item'
  await pass(s, 1.5)
  assert.equal(a.motion, null, 'a replaced program stops what it was doing')
  s.player.place = { ...a.place }
  await act(s, { op: 'hand', item: 'echo', id: a.id })
  await pass(s, 1)
  assert.equal(a.state.changed, 'echo')
  assert.equal(a.at, 'keep')
  assert.equal(a.pack[0].id, 'guide')
})
test('a guard authors a guide and leaves it for another reader, with private pages and one winner', async () => {
  const s = yard(),
    a = named(s, 'nell'),
    b = named(s, 'ash'),
    c = named(s, 'pip')
  a.inside = 'keep-granary'
  a.routine = 'if (!ctx.state.bound) { ctx.state.bound = true; await this.bind("Almanac", "Count the stars.") }'
  await pass(s, 8)
  assert.equal(a.pack[0].title, 'Almanac')
  a.routine = 'if (ctx.possessions.length) await ctx.possessions[0].put()'
  await pass(s, 2)
  a.routine = idle
  assert(!a.pack.length)
  assert.deepEqual(scene(s, b).nearbyItems, [])
  for (const person of [b, c]) {
    person.inside = a.inside
    person.routine = 'if (ctx.nearbyItems.length) await ctx.nearbyItems[0].take()'
    const item = scene(s, person).nearbyItems[0]
    assert(item.grants.take && !item.grants.pass && !item.verse)
  }
  await pass(s, 2)
  assert.equal(b.pack.length + c.pack.length, 1)
  assert.equal([...b.pack, ...c.pack][0].verse, 'Count the stars.')
  assert(!scene(s, a).nearbyItems.length)
})
test('a player leaves a book and a stale handoff cannot take it back', async () => {
  const s = yard()
  const o = landmarks(s.fixtures).find((o) => o.kind === 'granary')
  s.player.place = pointToPlace(o)
  await act(s, { op: 'enter', id: o.id })
  await act(s, { op: 'put', item: 'echo', version: 1 })
  await assert.rejects(act(s, { op: 'take', item: 'echo', version: 1 }), /current item/)
  await act(s, { op: 'take', item: 'echo', version: 2 })
  assert.equal(s.player.pack.find((o) => o.id === 'echo').version, 3)
  await act(s, { op: 'leave', id: o.id })
  await act(s, { op: 'put', item: 'echo' })
  assert.equal(field(s).nearbyItems.find(o => o.id === 'echo').version, 4)
})

test('a volume teaches an event method without replacing the daily routine or its private state', async () => {
  let s = yard(),
    a = named(s, 'pip')
  const m = mind()
  a.place = { ...s.player.place }
  a.state.other = 'Kept'
  await act(s, {
    op: 'bind',
    title: 'Return thanks',
    hook: 'onGift',
    verse: 'Remember your benefactor.',
    body: 'await this.wait(3)\nctx.state.thanks = event.from',
  })
  await act(s, { op: 'hand', id: a.id, item: 'latest' })
  live(s, m.think)
  await pass(s, 1)
  await answer(s, m.of(a), 'learn')
  await pass(s, 1)
  assert.equal(a.routine, idle)
  assert.equal(a.state.other, 'Kept')
  assert.equal(a.methodVerses.onGift, 'Remember your benefactor.')
  await act(s, { op: 'give', id: a.id, amount: 1 })
  await pass(s, 1)
  assert.equal(a.state.thanks, undefined)
  // Saved halfway through: the gift is handled again after the restart.
  s = JSON.parse(JSON.stringify(s))
  await pass(s, 4)
  assert.equal(named(s, 'pip').state.thanks, 'Commander')
  await assert.rejects(
    act(s, { op: 'bind', title: 'Errata', verse: 'Try again', hook: 'unlisted', body: 'return' }),
    /listed event/,
  )
})

import { start, walk } from './motion.mjs'
import { openMemory, readerFor, rememberFact } from './memory.mjs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('private SQL recall survives restart, rejects a different actor and ignores unpublished facts', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'greyvale-')),
    file = join(folder, 'memories.sqlite')
  let db = openMemory(file)
  try {
    let s = db.restore(yard())
    const a = named(s, 'ash'),
      b = named(s, 'pip')
    rememberFact(s, b, 'note', 'Private')
    rememberFact(s, a, 'note', 'Old bridge')
    const saved = db.publish(s, () => {})
    const failed = db.attach(structuredClone(saved))
    rememberFact(failed, a, 'note', 'Unpublished')
    assert.throws(
      () =>
        db.publish(failed, () => {
          throw Error('interrupted')
        }),
      /interrupted/,
    )
    db.close()
    db = openMemory(file)
    s = db.restore(JSON.parse(JSON.stringify(saved)))
    const author = named(s, a.id)
    const prior = readerFor(s, author)
    rememberFact(s, author, 'voice', 'Bridge at dawn', { person: 'Mira', at: 'bridge' })
    assert.equal(prior({}).length, 1)
    author.routine = `if (ctx.state.result) return
    ctx.state.result = await this.recall({ contains: 'BRIDGE', limit: 1 })
    ctx.state.all = await this.recall()
    await this.remember("A promise")`
    await pass(s, 1)
    assert.equal(author.state.result[0].person, 'Mira')
    assert(!JSON.stringify(author.state.all).includes('Private'))
    assert(!JSON.stringify(author.state.all).includes('Unpublished'))
    assert.throws(() => readerFor(s, author)({ actor: 'pip' }), /Filter/)
    assert.deepEqual(
      readerFor(s, author)({ source: 'note', since: 1 }).map((r) => r.text),
      ['A promise', 'Old bridge'],
    )
    assert.deepEqual(readerFor(db.attach(yard()), { id: 'ash' })({ source: 'note' }), [])
  } finally {
    db.close()
    rmSync(folder, { recursive: true, force: true })
  }
})
test('a method can wait to see someone, and recall does not grant access', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    b = named(s, 'pip')
  b.at = 'red'
  a.methods.onGift = `const look = async (tries) => {
  if (ctx.visible.some((p) => p.id === "pip")) {
    ctx.state.thanks = "Pip"
    return
  }
  if (!tries) return
  await this.wait(2)
  return look(tries - 1)
}
await look(20)`
  queue(s, a, 'onGift', { food: 1 })
  await pass(s, 5)
  assert(!a.state.thanks)
  b.at = 'keep'
  await pass(s, 3)
  assert.equal(a.state.thanks, 'Pip')
  assert(!readerFor(s, a)({ person: 'pip' })[0].grants)
})
test('a written request is taken up again after a restart and returns with one dated report', async () => {
  let s = yard()
  let a = named(s, 'nell')
  const m = mind()
  a.place = { ...s.player.place }
  await act(s, { op: 'write', text: 'Please report on the mill.', request: 'mill' })
  await act(s, { op: 'hand', id: a.id, item: 'latest' })
  live(s, m.think)
  await pass(s, 1)
  assert(m.of(a).input.options.includes('accept'))
  await answer(s, m.of(a), 'accept')
  await pass(s, 8)
  assert(!field(s).reports.mill)
  assert(a.motion)
  s = JSON.parse(JSON.stringify(s))
  a = named(s, 'nell')
  const again = mind()
  live(s, again.think)
  await pass(s, 1)
  await answer(s, again.of(a), 'accept')
  await until(s, () => s.player.pack.some((o) => o.report?.at === 'mill'), 300)
  const letter = s.player.pack.find((o) => o.report?.at === 'mill')
  assert.equal(letter.report.witness, 'Nell')
  assert(letter.report.t <= s.t)
  const stock = letter.report.stock,
    latest = field(s).reports.mill.stock
  s.stores.mill += 80
  assert.equal(letter.report.stock, stock)
  assert.equal(field(s).reports.mill.stock, latest)
  await assert.rejects(act(s, { op: 'write', text: 'Unknown', site: 'ford' }), /seen/)
})
test('a traveler accelerates gradually and reaches the settlement on foot', () => {
  const s = yard()
  const a = named(s, 'nell')
  a.place = { ...s.player.place }
  start(a, { sites: ['mill'] })
  const from = point(a)
  walk(s, 0.1)
  const first = point(a)
  walk(s, 0.1)
  assert(gap(from, first) > 0)
  assert(gap(first, point(a)) > gap(from, first))
  assert.equal(a.at, 'keep')
  walk(s, 60)
  assert.equal(a.at, 'mill')
  assert.equal(a.motion, null)
})

import { atYard, authorize } from './adventure.mjs'
import { residents } from './actors.mjs'

const stand = (a, at, p = centers[at]) => {
  a.at = at
  a.place = { x: p.x / 5, y: p.z / 4 }
}
test('a remote household lives with its own code, beliefs and memories whether or not anyone watches', async () => {
  const s = yard()
  const miller = residents(s).find((a) => a.id === 'orsa')
  assert(miller)
  miller.routine = `ctx.state.visits = (ctx.state.visits ?? 0) + 1
await this.believe("flour", "The carts will come", "likely", "Saw the drover")
await this.wait(5)`
  await pass(s, 1)
  assert.equal(miller.state.visits, 1)
  await pass(s, 5)
  assert.equal(miller.state.visits, 2)
  stand(s.player, 'mill')
  const job = await act(s, { op: 'say', text: 'When will the carts come?', id: miller.id })
  assert.equal(job.input.beliefs[0].topic, 'flour')
  respond(s, job, {
    words: 'No carts today.',
    memory: 'I should find Vell.',
    belief: {
      topic: 'Flour',
      claim: 'No carts today',
      confidence: 'certain',
      reason: 'The driver broke his word.',
    },
  })
  assert.equal(miller.beliefs.length, 1)
  // Two beliefs from the routine's two runs, one from the conversation.
  assert.equal(readerFor(s, miller)({ source: 'belief' }).length, 3)
  assert(!JSON.stringify(field(s)).includes('The driver broke his word.'))
  assert.equal(readerFor(s, s.mira)({ source: 'belief' }).length, 0)
})
test('a loan requires reach at handover and the original object changes a close contest only when pledged', async () => {
  const s = yard()
  stand(s.player, 'west')
  const speak = () => act(s, { op: 'say', id: 'serein', text: 'Bread shall pass free.' })
  const first = await speak()
  assert.equal(first.input.offered, 'The Silver Leaf')
  const grant = { words: 'I trust you.', memory: 'Watch the western road.', lend: true }
  stand(s.player, 'keep')
  respond(s, first, grant)
  assert(!s.player.pack.some((o) => o.presence))
  stand(s.player, 'west')
  respond(s, await speak(), grant)
  assert(!s.locals.serein.pack.some((o) => o.presence))
  assert.equal(s.player.pack.filter((o) => o.presence).length, 1)
  stand(
    s.player,
    'bridge',
    landmarks(s.fixtures).find((o) => o.id === 'bridge-bell'),
  )
  const rival = named(s, 'thorn')
  stand(rival, 'bridge')
  rival.routine = 'if (ctx.acts.includes("claim")) await this.claim()'
  await pass(s, HOUR + 0.5)
  assert.deepEqual(s.bells, [0, 1])
  await act(s, { op: 'claim', id: 'bridge-bell' })
  await pass(s, HOUR)
  assert.deepEqual(s.bells, [1, 1])
})
test('a bearer can petition by letter and receive the leaf through an ordinary transfer', async () => {
  const s = yard(),
    a = named(s, 'nell'),
    elf = s.locals.serein,
    m = mind()
  a.place = { ...s.player.place }
  await act(s, { op: 'write', text: 'I pledge free passage to both banks.' })
  await act(s, { op: 'hand', id: a.id, item: 'latest', delivery: { reader: 'Serein', site: 'west' } })
  live(s, m.think)
  await pass(s, 1)
  await answer(s, m.of(a), 'carry')
  await until(s, () => m.of(elf), 200)
  assert.equal(m.of(elf).input.key, 'entrust')
  await answer(s, m.of(elf), 'lend')
  await pass(s, 1)
  assert(a.pack.some((o) => o.presence))
  assert(!s.player.pack.some((o) => o.presence))
  assert(!elf.pack.some((o) => o.presence))
  await until(s, () => m.of(a))
  assert.equal(m.of(a).input.key, 'witness')
  await answer(s, m.of(a), 'pledge')
  await until(s, () => s.bells[0] >= 1, 300)
  assert.equal(a.at, 'bridge')
})
test('yard, spoken orders and training use the same body in the valley', async () => {
  const s = yard()
  s.draft = { proposal: 'hire' }
  assert.throws(() => authorize(s, 'seal'), /yard/)
  assert.throws(() => authorize(s, 'rehearse'), /Mira|yard/)
  stand(
    s.player,
    'keep',
    landmarks(s.fixtures).find((o) => o.id === 'keep-yard'),
  )
  assert(atYard(s))
  authorize(s, 'seal')
  authorize(s, 'rehearse')
  const captain = named(s, 'ash')
  await act(s, { op: 'order', id: captain.id, text: 'Take the road.', volume: 'whisper' })
  assert(!captain.order)
  await act(s, { op: 'order', id: captain.id, text: 'Take the road.', volume: 'shout' })
  assert.equal(captain.order, 'Take the road.')
  assert.equal(named(s, 'nell').order, '')
  stand(s.player, 'mill')
  assert(!field(s).petition)
  assert.throws(() => authorize(s, 'chat'), /Greykeep/)
})
test('a witness judgement from a written account revises a private belief after the model returns', async () => {
  const s = yard(),
    a = named(s, 'nell'),
    m = mind()
  a.place = { ...s.player.place }
  await act(s, { op: 'write', id: a.id, text: 'The granary was full at dawn.', site: 'keep' })
  live(s, m.think)
  await pass(s, 1)
  const q = m.of(a)
  assert.equal(q.input.key, 'bearer/weigh')
  assert.equal(a.beliefs, undefined)
  await answer(s, q, 'doubtful')
  assert.equal(a.beliefs[0].confidence, 'doubtful')
  assert.equal(readerFor(s, a)({ source: 'belief' }).length, 1)
})

import { residentSpeech, localLanguageOptions } from './language.mjs'
import { createNatlangRuntime, chatCompletionModelTurn, resolveHttpJitConfigFromEnv } from '@natlang/node'
import { judgmentCall } from './minds.mjs'
test('a learned verse is an argument of one shared judgment page and the knowledge query omits private evidence', async () => {
  const input = {
    page: 'judgment',
    key: 'verse',
    rule: 'Trust a witness who was there.',
    question: 'Private question',
    options: ['accept', 'verify'],
    evidence: null,
    person: {
      name: 'Rowan',
      oath: 'private oath',
      lessons: [],
      order: 'private order',
      here: 'Elms',
      hour: 2,
      beliefs: [],
    },
  }
  const { knowledge } = await import('./behaviors/company/language/knowledge.ts')
  const first = judgmentCall(input, knowledge.ask)
  const revised = judgmentCall({ ...input, rule: 'Prefer testimony.' }, knowledge.ask)
  const settings = localLanguageOptions({ NATLANG_COMPILE_SITE_URL: 'http://localhost:9000' })
  const posted = []
  const jit = await resolveHttpJitConfigFromEnv(settings.environment, {
    scopes: settings.compileSiteScopes,
    fetchImpl: async (url, init) => {
      if (url.endsWith('/health'))
        return Response.json({ ok: true, compilerSha: 'compiler', policySha: 'model' })
      posted.push(JSON.parse(init.body))
      return Response.json({ adapterId: 'nnt1_game' })
    },
  })
  const runtime = createNatlangRuntime({
    compiler: { jit },
    calls: false,
    model: {
      driver: chatCompletionModelTurn(async (body) => {
        assert.match(JSON.stringify(body.messages), /private oath/)
        assert.match(JSON.stringify(body.messages), /Two copies/)
        return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify('verify') } }] }
      }),
    },
  })
  assert.equal(await runtime.run(() => first.fn(...first.args)), 'verify')
  assert.equal(await runtime.run(() => revised.fn(...revised.args)), 'verify')
  assert.match(JSON.stringify(first.args), /Trust a witness/)
  assert.ok(posted.length >= 1)
  assert.deepEqual(posted[0].scopes, ['group:greyvale'])
  assert.doesNotMatch(
    JSON.stringify(posted),
    /private (question|order|oath|amendment)|support_traces|query_text/i,
  )
})
test('resident dialogue runs the compiled evaluation entry with the actor’s own evidence', async () => {
  const { speak, program } = await residentSpeech()
  assert.ok(program)
  const line = {
    words: 'I baked the loaf.',
    tone: 'warm',
    response: 'conversation',
    trust: 'unchanged',
  }
  const replies = [line]
  const runtime = createNatlangRuntime({
    program,
    calls: false,
    model: {
      driver: chatCompletionModelTurn(async (body) => {
        assert.match(JSON.stringify(body.messages), /missing rye/)
        if (replies.length === 1) assert.match(JSON.stringify(body.messages), /Speak as I/)
        return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(replies.shift()) } }] }
      }),
    },
  })
  assert.deepEqual(
    await runtime.run(() =>
      speak({
        speaker: 'Ada',
        trade: 'baker',
        character: 'Cautious',
        place: 'Mill',
        memory: 'missing rye',
        beliefs: [],
        evidence: [],
        visitor: 'Commander',
        question: 'Who baked it?',
      }),
    ),
    line,
  )
})
test('a stray invitation label cannot move a resident who only spoke of bread', async () => {
  const { speak, program } = await residentSpeech()
  const line = {
    words: 'I baked the loaf.',
    tone: 'warm',
    response: 'accept invitation',
    trust: 'unchanged',
  }
  const replies = [line, { agreement: 'conversation' }]
  const runtime = createNatlangRuntime({
    program,
    calls: false,
    model: {
      driver: chatCompletionModelTurn(async () => ({
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(replies.shift()) } }],
      })),
    },
  })
  const result = await runtime.run(() =>
    speak({
      speaker: 'Ada',
      trade: 'baker',
      character: 'Cautious',
      place: 'Mill',
      memory: '',
      beliefs: [],
      evidence: [],
      visitor: 'Commander',
      question: 'Who baked it?',
    }),
  )
  assert.deepEqual(result, { ...line, response: 'conversation' })
  assert.equal(replies.length, 0)
})
test('a spoken agreement to travel survives the second reading', async () => {
  const { speak, program } = await residentSpeech()
  const line = {
    words: 'I’ll walk with you.',
    tone: 'warm',
    response: 'accept invitation',
    trust: 'unchanged',
  }
  const replies = [line, { agreement: 'accept invitation' }]
  const runtime = createNatlangRuntime({
    program,
    calls: false,
    model: {
      driver: chatCompletionModelTurn(async (body) => {
        if (replies.length === 1) {
          assert.match(JSON.stringify(body.messages), /walk with you/)
          assert.doesNotMatch(JSON.stringify(body.messages), /missing rye/)
        }
        return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(replies.shift()) } }] }
      }),
    },
  })
  const result = await runtime.run(() =>
    speak({
      speaker: 'Ada',
      trade: 'baker',
      character: 'Cautious',
      place: 'Mill',
      memory: 'missing rye',
      beliefs: [],
      evidence: [],
      visitor: 'Commander',
      question: 'Walk with me?',
    }),
  )
  assert.deepEqual(result, line)
  assert.equal(replies.length, 0)
})

import { startKnowledge, closeKnowledge, knowledgeFor } from './knowledge.mjs'
import { knowledge } from './behaviors/company/language/knowledge.ts'
test('the installed knowledge service and portable edition agree on every public subject', async () => {
  try {
    await startKnowledge()
    const roles = Object.keys(knowledge)
    const received = await Promise.all(roles.map(knowledgeFor))
    assert.deepEqual(received, Object.values(knowledge))
    assert.equal(await knowledgeFor('decision'), knowledge.ask)
    assert.deepEqual(Object.keys(knowledge), ['voice', 'agreement', 'ask'])
    await assert.rejects(knowledgeFor('private oath'), /Unknown knowledge subject/)
  } finally {
    closeKnowledge()
  }
})

test('words given persist for the speaker and the listener who actually heard them', async () => {
  const s = yard()
  const invitation = await act(s, { op: 'say', id: 'mira', text: 'Will you walk with me?' })
  respond(s, invitation, { words: 'I shall walk beside you.', memory: '', company: 'follow' })
  const promises = field(s).promises
  assert.equal(promises.length, 1)
  assert.match(promises[0].text, /beside you/)
  const later = await act(s, { op: 'say', id: 'mira', text: 'What did we agree?' })
  assert(later.input.recollections.some((r) => r.source === 'promise' && r.text.includes('beside you')))
  s.player.place = { x: 82, y: 74 }
  s.player.at = 'ford'
  respond(s, later, { words: 'I shall stay here.', memory: '', company: 'stay' })
  assert.equal(field(s).promises.length, 1)
  assert.equal(readerFor(s, s.mira)({ source: 'promise' }).length, 2)
  assert.equal(readerFor(s, named(s, 'ash'))({ source: 'promise' }).length, 0)
})

test('the rehearsal oracle labels variations and keeps both held groups out of teaching', async () => {
  const { cases, oracle, perturb, project, decision } = await import('./voice-lessons.mjs')
  const groups = new Map()
  for (const c of cases) {
    assert.equal(oracle.group(c.input), c.group)
    assert.equal(groups.get(c.group) ?? c.split, c.split)
    groups.set(c.group, c.split)
    if (c.split !== 'train') {
      await assert.rejects(oracle.expected(c.input))
      assert.deepEqual(perturb(c), [])
      continue
    }
    assert.deepEqual(await oracle.expected(c.input), c.expected)
    for (const spec of perturb(c)) {
      assert.equal(oracle.group(spec.input), c.group)
      const expected = await oracle.expected(spec.input)
      const result = {
        outcome: { value: { words: 'Aye.', ...expected } },
        gates: { grounded: true },
      }
      assert(spec.invariant({}, result))
      assert.deepEqual(project(result), decision(expected))
    }
  }
})

test('a loan can travel through a bearer and settle only in the original hands', async () => {
  const s = yard(),
    a = s.player,
    b = s.mira,
    bearer = named(s, 'oak')
  const { transfer } = await import('./possessions.mjs')
  for (const person of [a, b, bearer]) stand(person, 'keep')
  await act(s, { op: 'write', text: 'By dawn.' })
  const item = a.pack.at(-1)
  await act(s, { op: 'lend', id: b.id, item: item.id })
  assert.equal(item.loan.borrower, b.name)
  assert.equal(field(s).loans.length, 1)
  const move = (from, to, method = 'pass') =>
    transfer(s, from, { method, to: to.id, id: item.id, version: item.version })
  assert.equal(move(b, bearer, 'lend'), undefined)
  assert.equal(move(b, bearer), item)
  assert.equal(item.loan.borrower, b.name)
  assert.equal(readerFor(s, bearer)({ source: 'loan' }).length, 0)
  assert.equal(move(bearer, a), item)
  assert.equal(item.loan, undefined)
  assert.equal(field(s).loans.length, 1)
  assert.equal(field(s).loans[0].settled, true)
  const { accounts } = await import('./debts.mjs')
  assert.equal(accounts(readerFor(s, b))[0].settled, false)
  assert.equal(readerFor(s, b)({ source: 'loan' }).length, 1)
})
test('a rehearsal checks the direction of an exchange even when both names appear', async () => {
  const { cases, perturb, oracle } = await import('./voice-lessons.mjs')
  const base = cases.find((c) => c.group === 'Oswin')
  const forks = perturb(base)
  assert.equal(forks.length, 7)
  const swap = forks.find((f) => f.changes.join() === 'roles=swapped')
  assert.equal((await oracle.expected(swap.input)).debtor, 'Oswin')
  assert.equal(base.expected.debtor, 'Dena')
  assert.equal(
    (await oracle.expected(forks.find((f) => f.changes.join() === 'time=returned').input)).debtor,
    'none',
  )
  assert(
    !swap.invariant(
      {},
      {
        outcome: { value: { response: 'conversation', words: 'Dena owes Oswin.' } },
        gates: { grounded: false },
      },
    ),
  )
})
test('only object titles reach the reference resolver before private recall and speech', async () => {
  const { perform, program } = await residentSpeech()
  const speak = (input) => perform(input, (_name, _input, run) => run(), 'direct')
  const line = { response: 'conversation', words: 'Dena brought it back.', tone: 'warm', trust: 'unchanged' }
  const replies = ['the cask', line]
  const runtime = createNatlangRuntime({
    program,
    calls: false,
    model: {
      driver: chatCompletionModelTurn(async (body) => {
        const rendered = JSON.stringify(body.messages)
        if (replies.length === 2) {
          assert(rendered.includes('the cask'))
          assert(!rendered.includes('Dena'))
          assert(!rendered.includes('a private worry'))
        } else assert(rendered.includes('The debt is paid.'))
        return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(replies.shift()) } }] }
      }),
    },
  })
  try {
    const reply = await runtime.run(() =>
      speak({
        speaker: 'Oswin',
        trade: 'cooper',
        place: 'Mill',
        memory: 'a private worry',
        character: 'Honest',
        beliefs: [],
        visitor: 'Commander',
        question: 'Who owes the cask?',
        evidence: [{ source: 'loan', title: 'the cask', lender: 'Oswin', borrower: 'Dena', settled: true }],
      }),
    )
    assert.deepEqual(reply, { ...line, debtor: 'none' })
    assert.equal(replies.length, 0)
  } finally {
    await runtime.close()
  }
})
test('private loan accounts persist by physical identity across a save and a second loan', async () => {
  const { handover, accounts } = await import('./debts.mjs')
  const s = yard(),
    store = openMemory(':memory:')
  try {
    const a = s.player,
      b = s.mira
    const one = { id: 'one', title: 'Ledger' },
      two = { id: 'two', title: 'Ledger' }
    handover(s, a, b, one, true)
    handover(s, a, b, two, true)
    handover(s, b, a, one)
    let saved
    store.publish(s, (state) => {
      saved = structuredClone(state)
    })
    const restored = store.restore(saved)
    const remembered = () => accounts(readerFor(restored, restored.player))
    assert.deepEqual(
      remembered().map((r) => [r.id, r.settled]),
      [
        ['one', true],
        ['two', false],
      ],
    )
    handover(restored, restored.mira, restored.player, one, true)
    assert.equal(remembered().length, 2)
    assert.equal(remembered()[0].borrower, restored.player.name)
    assert.equal(remembered()[0].settled, false)
  } finally {
    store.close()
  }
})

test('checking an invitation preserves an independent loan lookup for both verdicts', async () => {
  const { perform, program } = await residentSpeech()
  const speak = (input) => perform(input, (_name, _input, run) => run(), 'direct')
  const { cases, decision } = await import('./voice-lessons.mjs')
  const meeting = cases.find((c) => c.group === 'Oswin').input
  for (const agreement of ['conversation', 'accept invitation']) {
    const replies = [
      'the cask',
      { words: 'I shall come.', response: 'accept invitation', tone: 'plain', trust: 'unchanged' },
      { agreement },
    ]
    const runtime = createNatlangRuntime({
      program,
      calls: false,
      model: {
        driver: chatCompletionModelTurn(async () => ({
          choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(replies.shift()) } }],
        })),
      },
    })
    try {
      const result = await runtime.run(() => speak(meeting))
      assert.deepEqual(decision(result), { response: agreement, debtor: 'Dena' })
      assert.equal(replies.length, 0)
    } finally {
      await runtime.close()
    }
  }
})

import { bindBook } from './books.mjs'
import { deadlines, localStanding } from './compacts.mjs'
import { villager } from './charter.mjs'
import { regard } from './regard.mjs'
const consent = {
  assent: true,
  before: 'I would go.',
  words: 'You have my word.',
  practice: 'I would wait here.',
  revision: 'Wait by the landing.',
}
function meetingAt(site) {
  const s = yard(),
    person = named(s, 'oak')
  for (const a of [s.player, person]) stand(a, site)
  const book = bindBook(s, s.player, { title: 'Ash', verse: 'Remember the river.' })
  return { s, person, book, offer: { op: 'pledge', item: book.id, version: book.version, id: person.id } }
}
test('a loan needs consent, changes custody, lapses and returns late', async () => {
  const { s, person, offer, book } = meetingAt('mill')
  const gold = s.gold
  const job = await act(s, offer)
  assert.ok(job)
  respond(s, job, consent)
  assert.equal(s.gold, gold)
  assert.ok(person.pack.includes(book))
  const p = s.compacts[0]
  s.t = p.due + 1
  deadlines(s)
  assert.equal(p.status, 'overdue')
  assert.equal(localStanding(s, person)[0].status, 'open')
  await assert.rejects(act(s, { op: 'hearing', id: s.mira.id, compact: p.id }), /available/)
  respond(s, await act(s, { op: 'release', id: person.id, compact: p.id }), consent)
  assert.equal(p.status, 'late')
  assert.ok(s.player.pack.includes(book))
})
test('a villager stands at the bell for the household whose bread they remember, and only then', async () => {
  const s = yard(),
    v = s.locals.ashby,
    m = mind()
  v.routine = villager
  stand(v, 'keep')
  v.home = 'keep'
  live(s, m.think)
  await pass(s, 2)
  assert(!m.of(v), 'nothing witnessed, nothing to weigh')
  stand(s.player, 'keep', point(v))
  s.player.place = { ...v.place }
  await act(s, { op: 'give', id: v.id, amount: 2 })
  const seen = regard(s, v)
  assert.equal(seen.Greykeep.bread, 2)
  assert.equal(seen.Redhaven.bread, 0)
  await pass(s, 4)
  const q = m.of(v)
  assert.equal(q.input.key, 'allegiance')
  assert.deepEqual(q.input.options, ['Greykeep', 'Redhaven', 'nobody'])
  assert.equal(q.input.evidence.Greykeep.bread, 2)
  await answer(s, q, 'Greykeep')
  await until(s, () => v.doing?.kind === 'claim', 200)
  assert.equal(v.at, 'bridge')
  assert.equal(v.doing.for, 'blue')
  assert(!m.of(v), 'the decision is not asked again until something new is witnessed')
})
test('school lessons need local consent and the very same edition', async () => {
  const { s, person, offer, book } = meetingAt('keep')
  const place = landmarks(s.fixtures).find((o) => o.id === 'keep-yard')
  for (const a of [s.player, person]) stand(a, 'keep', place)
  const req = { ...offer, op: 'seminar', text: 'A friend has missed the ferry.' }
  const prior = person.lessons.length
  respond(s, await act(s, req), { ...consent, assent: false })
  assert.equal(person.lessons.length, prior)
  const job = await act(s, req)
  book.version++
  respond(s, job, consent)
  assert.equal(person.lessons.length, prior)
  respond(s, await act(s, { ...req, version: book.version }), consent)
  assert.equal(person.lessons.length, prior + 1)
  assert.equal(field(s).readings[0].revision, consent.revision)
})
import { histories } from './histories.mjs'
test('all fictional custody histories satisfy the independent witness and deadline checks', async () => {
  const rows = await histories()
  assert.equal(rows.length, 16)
  assert.deepEqual(
    rows.flatMap((r) => r.timeline.filter((t) => !t.passed).map((t) => t.checks)),
    [],
  )
})
import { convene } from './school.mjs'
test('the first classroom attempt is blind to the page and a refusal spends no practice calls', async () => {
  const input = {
    name: 'Nella',
    trade: 'scribe',
    oath: 'Keep faith',
    terms: { act: 'seminar', page: { title: 'Rain', verse: 'Wait.' }, scene: 'A storm' },
    lessons: ['Travel.'],
  }
  const attempts = []
  const read = async (...args) => {
    attempts.push(args)
    return { words: args.at(-1).at(-1) }
  }
  await convene(input, async () => ({ assent: false }), read)
  assert.equal(attempts.length, 0)
  const r = await convene(input, async () => ({ assent: true }), read)
  assert.equal(r.before, 'Travel.')
  assert.equal(r.practice, 'Rain · Wait.')
  assert.doesNotMatch(JSON.stringify(attempts[0]), /Rain/)
  assert.deepEqual(input.lessons, ['Travel.'])
})

test('testimony requires visible evidence even when a person is extracted in place of the object', async () => {
  const { perform } = await residentSpeech()
  const { training } = await import('./trials.mjs')
  // The attested edition resolves the loan, then the voice speaks from the facts it was given.
  const ask = async (c, subject) => {
    let facts
    const line = await perform(
      c.input,
      async (name, input) => {
        if (name === 'testimony') return { topic: 'account', subject }
        assert.equal(name, 'voice')
        facts = input.facts
        return { words: 'Spoken.', response: 'conversation', tone: 'plain', trust: 'unchanged' }
      },
      'attested',
    )
    return { ...line, loan: facts.filter((f) => / lent |loan|tally/.test(f)).join(' ') }
  }
  for (const c of training.filter((x) => x.expected.debtor)) {
    const line = await ask(c, 'Dena')
    assert.equal(line.debtor, c.expected.debtor)
    if (line.debtor === 'unknown') assert.doesNotMatch(line.loan, /Hugh|cart|merchant| lent /)
    else assert.match(line.loan, /Dena/)
  }
  const twin = structuredClone(training.find((c) => c.group === 'Oswin'))
  twin.input.evidence.push({ ...twin.input.evidence[0], id: 'other' })
  assert.match((await ask(twin, 'cask')).loan, /more than one loan/)
})
test('a witness must hear both sides and an old bond cannot reclaim a new loan', async () => {
  const { s, person, book, offer } = meetingAt('keep')
  stand(s.mira, 'keep')
  const job = await act(s, offer)
  assert.ok(job.listeners.includes(s.mira.id))
  respond(s, job, consent)
  assert.equal(localStanding(s, s.mira)[0].status, 'open')
  const request = { op: 'release', id: person.id, compact: s.compacts[0].id }
  respond(s, await act(s, request), consent)
  assert.equal(localStanding(s, s.mira)[0].status, 'kept')
  const second = await act(s, { ...offer, version: book.version })
  stand(s.mira, 'mill')
  respond(s, second, consent)
  assert.equal(localStanding(s, s.mira).length, 1)
  await assert.rejects(act(s, request), /bearer/)
})
test('pack renders a safe revision and sends the selected physical edition', async () => {
  const { bonds, invitations, meetingAction } = await import('./public/bonds.mjs')
  const { s, book, person } = meetingAt('keep')
  const sheet = field(s)
  sheet.readings = [
    {
      reader: '<reader>',
      scene: '<i>',
      title: 'Ash',
      hour: 1,
      practice: 'stay',
      before: 'go',
      revision: '<new>',
    },
  ]
  const esc = (x) => String(x).replaceAll('<', '&lt;')
  const html = bonds(sheet, [], (k) => k, esc)
  assert.doesNotMatch(html, /<new>|<reader>/)
  assert.match(html, /BEFORE/)
  assert.match(html, /AFTER/)
  const i = sheet.player.pack.indexOf(book)
  assert.match(
    invitations(sheet, book, i, [person], (k) => k),
    /pledge:/,
  )
  assert.equal(meetingAction(sheet, 'pledge:' + i + ':' + person.id).version, book.version)
  assert.equal(meetingAction(sheet, 'revision:0', () => ({ value: 'Changed' })).verse, 'Changed')
})

test('the frontier harness routes school meetings through consent and two separate Natlang readings', async () => {
  const requests = []
  const replies = [
    { assent: true, words: 'I shall try.', revision: 'Remember the alder.' },
    { words: 'I would go.' },
    { words: 'I would wait.' },
  ]
  const minds = createMinds({
    tiers: {
      frontier: frontierTier(async (body) => {
        requests.push(JSON.stringify(body.messages))
        return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(replies.shift()) } }] }
      }),
    },
  })
  const { s, book } = meetingAt('keep')
  const place = landmarks(s.fixtures).find((o) => o.id === 'keep-yard')
  for (const a of [s.player, s.mira]) stand(a, 'keep', place)
  book.verse = 'Wait beneath the alder.'
  const job = await act(s, { op: 'seminar', text: 'A ferry is late.', item: book.id, version: 1, id: s.mira.id })
  assert.ok(job.frontier)
  respond(s, job, await minds.run('converse', job.input))
  assert.equal(requests.length, 3)
  assert.ok(!requests[1].includes(book.verse))
  assert.ok(requests[2].includes(book.verse))
  assert.equal(field(s).readings[0].practice, 'I would wait.')
  assert.ok(s.mira.lessons.at(-1).includes(book.verse))
})

test('retired names from the old turn model teach their replacements in one sentence', async () => {
  for (const [code, pattern] of [
    ['void ctx.intentions', /ctx\.intentions is gone\..*ctx\.state/],
    ['void ctx.receivers', /ctx\.receivers is gone\..*ctx\.visible/],
    ['await this.intend("x", {}, {})', /this\.intend is gone\..*remind/],
    ['await this.resumeIn(2, {})', /this\.resumeIn is gone\..*wait/],
  ]) {
    const s = yard()
    const a = named(s, 'pip')
    a.routine = code
    const life = createLife(s)
    try {
      await life.advance(0.6)
      assert.match(a.fault ?? '', pattern)
    } finally {
      await life.close()
    }
  }
})

test('approaching another person while inside a building is neither granted nor allowed to hang', async () => {
  const s = yard()
  const a = named(s, 'pip')
  const b = named(s, 'oak')
  const hall = s.fixtures.find((o) => o.at === 'keep' && o.building)
  a.at = b.at = 'keep'
  a.inside = b.inside = hall.id
  const v = scene(s, a)
  const seen = v.visible.find((p) => p.id === b.id)
  assert.ok(seen, 'both people inside the same building see each other')
  assert.equal(seen.grants.approach, undefined, 'approach is not granted while inside')
  assert.ok(seen.grants.tell, 'tell remains granted while inside')
  const { begin } = await import('./deeds.mjs')
  const out = await begin(s, a, 'approach', [b.id])
  assert.deepEqual(out, { ok: false, reason: 'Leave the building first.' })
})

test('Tinker tier wiring defaults to Tinker API, supports GREYVALE_MODEL=off, and preserves custom transports', async () => {
  const { frontierTier, localTier, backendMode, isModelOff } = await import('./minds.mjs')
  const saved = {
    GREYVALE_MODEL: process.env.GREYVALE_MODEL,
    NATLANG_GAME_MODEL: process.env.NATLANG_GAME_MODEL,
    GREYVALE_BACKEND: process.env.GREYVALE_BACKEND,
    NATLANG_GAME_BACKEND: process.env.NATLANG_GAME_BACKEND,
  }
  try {
    delete process.env.GREYVALE_MODEL
    delete process.env.NATLANG_GAME_MODEL
    delete process.env.GREYVALE_BACKEND
    delete process.env.NATLANG_GAME_BACKEND
    assert.equal(isModelOff(), false)
    assert.equal(backendMode('local'), 'tinker')
    assert.equal(backendMode('frontier'), 'tinker')

    // Custom transport remains synchronous for test harnesses
    const custom = frontierTier(async () => ({
      choices: [{ finish_reason: 'stop', message: { content: '{}' } }],
    }))
    assert.equal(custom.name, 'frontier')
    assert.equal(custom.provider, 'custom')
    await custom.runtime.close()

    // Offline mode returns clean stub tiers without touching network or Codex
    process.env.GREYVALE_MODEL = 'off'
    assert.equal(isModelOff(), true)
    assert.equal(backendMode('local'), 'off')
    const offLocal = await localTier()
    const offFrontier = await frontierTier()
    assert.equal(offLocal.provider, 'off')
    assert.equal(offFrontier.provider, 'off')
    assert.ok(offLocal.voiceRuntime)
    await assert.rejects(offLocal.runtime.run(() => {}), /GREYVALE_MODEL=off/)
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
})

test('HTTP API exposes /api/health, /api/mind/:id, and /api/mind/:id/evolve rehearsal & hot-swap', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { startGreyvaleServer } = await import('./server.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'greyvale-api-'))
  const prevOff = process.env.GREYVALE_MODEL
  process.env.GREYVALE_MODEL = 'off'
  const app = await startGreyvaleServer({
    port: 0,
    saveFile: join(dir, 'river.json'),
    quiet: true,
  })
  try {
    const health = await fetch(app.origin + '/api/health').then((r) => r.json())
    assert.equal(health.ok, true)
    assert.equal(health.game, 'greyvale')
    assert.equal(health.port, app.port)
    assert.equal(health.tinker.provider, 'tinker')
    assert.ok(health.telemetry)

    const fieldRes = await fetch(app.origin + '/field').then((r) => r.json())
    assert.ok(Array.isArray(fieldRes.people))
    assert.ok(fieldRes.tinker)
    const miraView = fieldRes.people.find((p) => p.id === 'mira')
    assert.ok(miraView?.allegiance?.label)
    assert.ok(miraView?.goal)

    const mind = await fetch(app.origin + '/api/mind/ash').then((r) => r.json())
    assert.equal(mind.id, 'ash')
    assert.equal(mind.name, 'Captain Alden')
    assert.ok(mind.routine.includes('this.decide'))
    assert.ok(Array.isArray(mind.listeners) && mind.listeners.includes('onHear'))
    assert.ok(Array.isArray(mind.thoughts))
    assert.ok(Array.isArray(mind.beliefs))
    assert.ok(Array.isArray(mind.memories))
    assert.ok(Array.isArray(mind.promises))

    const missing = await fetch(app.origin + '/api/mind/does-not-exist')
    assert.equal(missing.status, 404)

    // Rehearse Alden's live routine in the fictional yard
    const rehRes = await fetch(app.origin + '/api/mind/ash/evolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: app.origin },
      body: JSON.stringify({ mode: 'rehearse', scenario: 'quiet' }),
    })
    assert.equal(rehRes.status, 200)
    const reh = await rehRes.json()
    assert.equal(reh.ok, true)
    assert.equal(reh.mode, 'rehearse')
    assert.ok(Array.isArray(reh.result.did))

    // Apply a verified routine evolution and confirm version bump + diff
    const nextCode = 'await this.say("Holding the keep gate.")\nawait this.wait(5)'
    const applyRes = await fetch(app.origin + '/api/mind/ash/evolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: app.origin },
      body: JSON.stringify({ mode: 'apply', routine: nextCode, note: 'Gate watch' }),
    })
    assert.equal(applyRes.status, 200)
    const applied = await applyRes.json()
    assert.equal(applied.ok, true)
    assert.equal(applied.version, 2)
    assert.ok(applied.diff.some((d) => d.kind === 'add' && d.line.includes('Holding the keep gate')))
    assert.equal(applied.mind.routine, nextCode)
    assert.equal(applied.mind.revisions.length, 1)
  } finally {
    await app.stop()
    if (prevOff === undefined) delete process.env.GREYVALE_MODEL
    else process.env.GREYVALE_MODEL = prevOff
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Dynamic Valley Incidents update stocks, witness memories, living scripts, and mutating rumors via incident.nl', async () => {
  const { triggerValleyIncident, propagateRumors, buildRumorGraph } = await import('./incidents.mjs')
  const s = yard()
  const millBefore = s.stores.mill
  const orsa = residents(s).find((a) => a.id === 'orsa')
  assert.ok(orsa)
  const moraleBefore = orsa.morale

  // Mock Tinker frontier transport returning a real sabotage incident through behaviors/incident.nl
  const incidentReply = {
    title: 'Mill Wheel Sabotage at Amber Mill',
    kind: 'sabotage',
    site: 'mill',
    summary: 'Iron wedges jammed Amber Mill’s sluice gate and ruined four sacks of rye.',
    rumor: 'Redhaven agents wedged Amber Mill’s wheel to starve Greykeep before dusk.',
    rumorSource: 'Orsa',
    stockDelta: -4,
    moraleDelta: -2,
    witnessNote: 'Amber Mill lost four rations to iron wedges in the sluice.',
    scriptTitle: '',
    scriptVerse: '',
  }
  const minds = createMinds({
    tiers: {
      frontier: frontierTier(async () => ({
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(incidentReply) } }],
      })),
    },
  })
  const prevOff = process.env.GREYVALE_MODEL
  delete process.env.GREYVALE_MODEL
  try {
    const inc = await triggerValleyIncident(s, minds)
    assert.equal(inc.source, 'tinker')
    assert.equal(inc.title, 'Mill Wheel Sabotage at Amber Mill')
    assert.equal(s.stores.mill, millBefore - 4)
    assert.equal(orsa.morale, moraleBefore - 2)
    assert.ok(readerFor(s, orsa)({ source: 'incident' }).some((r) => r.text.includes('iron wedges')))
    assert.ok((orsa.beliefs ?? []).some((b) => b.topic === 'Mill Wheel Sabotage at Amber Mill'))
    assert.ok(s.rumors.some((r) => r.id === inc.rumorId))

    // Rumors mutate as they hop person-to-person along neighboring sites
    const hops = propagateRumors(s)
    assert.ok(hops.length >= 1)
    const graph = buildRumorGraph(s)
    assert.ok(graph.edges.some((e) => e.kind === 'gossip'))

    // Wandering Scribe incident spawns a physical compiled Living Script satchel at The Elms
    const scribeInc = await triggerValleyIncident(s, null, { offline: true, kind: 'scribe', site: 'west' })
    assert.equal(scribeInc.kind, 'scribe')
    assert.ok(scribeInc.scriptId)
    assert.ok(scribeInc.scriptTitle)
    const satchel = (s.caches ?? []).find((c) => c.pack?.some((b) => b.id === scribeInc.scriptId))
    assert.ok(satchel, 'Wandering Scribe book should be placed in a physical cache at The Elms')
    const book = satchel.pack.find((b) => b.id === scribeInc.scriptId)
    assert.equal(book.hook, 'onHear')
    assert.ok(book.body.includes('this.decide'))
  } finally {
    await minds.close()
    if (prevOff === undefined) delete process.env.GREYVALE_MODEL
    else process.env.GREYVALE_MODEL = prevOff
  }
})

test('Marshal Vey counter-strategy issues real orders to Redhaven agents and plants propaganda via vey.nl', async () => {
  const { runVeyCounterStrategy, buildRumorGraph } = await import('./incidents.mjs')
  const s = yard()
  s.bells = [3, 1] // Greykeep leads, provoking Vey's counter-move
  const lio = named(s, 'thorn')
  const serein = s.locals.serein
  assert.ok(lio && serein)

  const veyReply = {
    assessment: 'Greykeep rings three bells ahead. Strike Crown Bridge at once and unsettle The Elms.',
    orderTarget: 'thorn',
    orderText: 'March straight to Crown Bridge and hold the bell against Alden.',
    destination: 'bridge',
    propagandaSite: 'west',
    propagandaRumor: 'Greykeep captains plan to double the western bread toll once six bells sound.',
    targetHouse: 'vale',
  }
  const minds = createMinds({
    tiers: {
      frontier: frontierTier(async () => ({
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(veyReply) } }],
      })),
    },
  })
  const prevOff = process.env.GREYVALE_MODEL
  delete process.env.GREYVALE_MODEL
  try {
    const move = await runVeyCounterStrategy(s, minds)
    assert.equal(move.source, 'tinker')
    assert.equal(move.orderTarget, 'thorn')
    assert.equal(move.destination, 'bridge')
    assert.equal(lio.order, veyReply.orderText)
    assert.equal(lio.state.destination, 'bridge')
    assert.ok(readerFor(s, lio)({ source: 'voice' }).some((r) => r.text.includes('Crown Bridge')))
    assert.ok(readerFor(s, serein)({ source: 'rumor' }).some((r) => r.text.includes('double the western bread toll')))
    assert.ok(s.rumors.some((r) => r.id === move.rumorId && r.kind === 'propaganda'))
    const graph = buildRumorGraph(s)
    assert.equal(graph.veyMoves.length, 1)
    assert.equal(graph.veyMoves[0].orderTargetName, 'Captain Lio')
  } finally {
    await minds.close()
    if (prevOff === undefined) delete process.env.GREYVALE_MODEL
    else process.env.GREYVALE_MODEL = prevOff
  }
})

test('HTTP API exposes GET /api/rumors, POST /api/incident/trigger, and POST /api/vey/counter', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { startGreyvaleServer } = await import('./server.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'greyvale-rumors-'))
  const prevOff = process.env.GREYVALE_MODEL
  process.env.GREYVALE_MODEL = 'off'
  const app = await startGreyvaleServer({
    port: 0,
    saveFile: join(dir, 'river.json'),
    quiet: true,
  })
  try {
    const rumors0 = await fetch(app.origin + '/api/rumors').then((r) => r.json())
    assert.ok(Array.isArray(rumors0.nodes) && rumors0.nodes.length >= 10)
    assert.ok(Array.isArray(rumors0.edges) && rumors0.edges.length >= 5)
    assert.ok(rumors0.edges.some((e) => e.kind === 'trust'))
    assert.ok(rumors0.edges.some((e) => e.kind === 'rivalry'))
    assert.ok(rumors0.edges.some((e) => e.kind === 'gossip'))
    assert.ok(Array.isArray(rumors0.rumors) && rumors0.rumors.length >= 2)

    const trigRes = await fetch(app.origin + '/api/incident/trigger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: app.origin },
      body: JSON.stringify({ kind: 'sabotage', site: 'mill' }),
    })
    assert.equal(trigRes.status, 200)
    const trig = await trigRes.json()
    assert.equal(trig.ok, true)
    assert.equal(trig.incident.kind, 'sabotage')
    assert.equal(trig.incident.site, 'mill')
    assert.ok(trig.rumors.incidents.length >= 1)

    const veyRes = await fetch(app.origin + '/api/vey/counter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: app.origin },
      body: JSON.stringify({}),
    })
    assert.equal(veyRes.status, 200)
    const vey = await veyRes.json()
    assert.equal(vey.ok, true)
    assert.ok(vey.move.orderTargetName)
    assert.ok(vey.rumors.veyMoves.length >= 1)

    const fieldRes = await fetch(app.origin + '/field').then((r) => r.json())
    assert.ok(Array.isArray(fieldRes.socialArcs))
    assert.equal(fieldRes.latestIncident?.id, trig.incident.id)
    assert.equal(fieldRes.veyLatest?.id, vey.move.id)
  } finally {
    await app.stop()
    if (prevOff === undefined) delete process.env.GREYVALE_MODEL
    else process.env.GREYVALE_MODEL = prevOff
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ctx.epistemic & ctx.contracts work inside QuickJS with private isolation, Bayesian credibility, contradictions & belief revision', async () => {
  const s = yard()
  const orsa = s.locals.orsa
  const pella = s.locals.pella
  const alden = named(s, 'ash')
  const sable = named(s, 'fox')
  stand(orsa, 'mill')
  stand(pella, 'keep')
  stand(alden, 'mill')
  stand(sable, 'mill')
  stand(s.player, 'mill')

  // Seed private observations for Orsa ONLY:
  // 1) Firsthand sighting of 18 rations at Amber Mill
  rememberFact(s, orsa, 'sight', 'Amber Mill · 18 rations', { at: 'mill', hour: 2 })
  // 2) Overheard contradictory rumor from Sable claiming Amber Mill is empty & dry
  rememberFact(s, orsa, 'rumor', 'Amber Mill is completely empty and starving for flour.', {
    person: 'Sable',
    at: 'mill',
    hour: 2,
  })
  // 3) Attribution conflict on the winter toll
  rememberFact(s, orsa, 'rumor', 'Greykeep collected the harsh winter toll at the crossing.', {
    person: 'Moss',
    at: 'mill',
    hour: 2,
  })
  rememberFact(s, orsa, 'rumor', 'Redhaven collected the harsh winter toll at the crossing.', {
    person: 'Tam',
    at: 'mill',
    hour: 2,
  })
  // 4) Firsthand gift from Captain Alden
  rememberFact(s, orsa, 'gift', 'Captain Alden gave me 2 loaves.', { person: 'Captain Alden', at: 'mill', hour: 2 })
  // 5) Private secret for Pella that Orsa MUST NOT see
  rememberFact(s, pella, 'note', 'SECRET_PELLA_LEDGER_ENTRY', { at: 'keep', hour: 2 })

  // 6) Social compacts: one kept loan by Captain Alden, one overdue loan by Sable, both witnessed by Orsa
  const bookKept = bindBook(s, s.player, { title: 'Mill Weights Ledger', verse: 'Fair grain.' })
  const bookBroken = bindBook(s, s.player, { title: 'Bridge Toll Charter', verse: 'Free bread.' })
  s.player.place = { ...orsa.place }
  alden.place = { ...orsa.place }
  sable.place = { ...orsa.place }
  const { pledge, returned } = await import('./compacts.mjs')
  const cKept = pledge(s, s.player, alden, bookKept, [orsa.id])
  returned(s, s.player, bookKept, alden)
  const cBroken = pledge(s, s.player, sable, bookBroken, [orsa.id])
  s.t = cBroken.due + 1
  deadlines(s)
  // Notify witness Orsa of breach as well
  rememberFact(
    s,
    orsa,
    'compact',
    JSON.stringify({
      id: cBroken.id,
      borrower: cBroken.borrower,
      lender: cBroken.lender,
      title: cBroken.title,
      due: cBroken.due,
      status: 'overdue',
    }),
    { person: cBroken.borrower, hour: s.t },
  )

  orsa.routine = `
    if (ctx.state.checked) return
    ctx.state.checked = true
    const witnessedMill = ctx.epistemic.query({ topic: 'mill', witnessedOnly: true })
    const rumorsOnly = ctx.epistemic.query({ source: 'rumor', sinceHour: 2 })
    const leaked = ctx.epistemic.query({ topic: 'SECRET_PELLA_LEDGER_ENTRY' })
    const aldenCred = ctx.epistemic.credibility('ash')
    const sableCred = ctx.epistemic.credibility('fox')
    const conflicts = ctx.epistemic.contradictions()
    const active = ctx.contracts.active()
    const brokenCheck = ctx.contracts.verify(${JSON.stringify(cBroken.id)})
    const keptCheck = ctx.contracts.verify(${JSON.stringify(cKept.id)})
    const revised = ctx.epistemic.assertBelief(
      'Sable Reliability',
      'Sable breached the bridge charter and spread false mill rumors.',
      'certain',
      'Witnessed overdue compact and 18 rations firsthand',
    )
    ctx.state.audit = {
      witnessedMillCount: witnessedMill.length,
      rumorsOnlyCount: rumorsOnly.length,
      leakedCount: leaked.length,
      aldenCred,
      sableCred,
      conflictKinds: conflicts.map((c) => c.kind),
      activeIds: active.map((c) => c.id),
      brokenCheck,
      keptCheck,
      revisedTopic: revised?.topic,
      beliefCount: ctx.beliefs.length,
    }
  `
  const life = createLife(s)
  try {
    await life.advance(0.6)
    life.save()
  } finally {
    await life.close()
  }

  const audit = orsa.state.audit
  assert.ok(audit, 'Orsa’s QuickJS routine should have executed the epistemic & contracts API')
  assert.ok(audit.witnessedMillCount >= 1, 'firsthand mill sighting should match witnessedOnly query')
  assert.ok(audit.rumorsOnlyCount >= 3, 'rumor filter should return heard rumors since hour 2')
  assert.equal(audit.leakedCount, 0, 'epistemic.query must never leak another resident’s private memory')

  assert.equal(audit.aldenCred.keptLoans, 1)
  assert.equal(audit.aldenCred.brokenLoans, 0)
  assert.ok(audit.aldenCred.score > 0.7, 'kept loan + gift should yield high Bayesian credibility: ' + audit.aldenCred.score)
  assert.equal(audit.aldenCred.label, 'trusted')

  assert.equal(audit.sableCred.brokenLoans, 1)
  assert.ok(audit.sableCred.hearsayCount >= 1)
  assert.ok(audit.sableCred.score < 0.35, 'broken loan + contradictory rumor should yield low credibility: ' + audit.sableCred.score)
  assert.equal(audit.sableCred.label, 'unreliable')

  assert.ok(audit.conflictKinds.includes('stock-mismatch'), 'should detect firsthand rations vs empty-mill rumor contradiction')
  assert.ok(audit.conflictKinds.includes('attribution'), 'should detect Greykeep vs Redhaven attribution contradiction')

  assert.ok(audit.activeIds.includes(cBroken.id), 'overdue compact remains in active contracts')
  assert.equal(audit.brokenCheck.found, true)
  assert.equal(audit.brokenCheck.status, 'overdue')
  assert.equal(audit.brokenCheck.breachRisk, 'breached')
  assert.ok(audit.brokenCheck.witnessCount >= 3, 'witness set includes lender, borrower, and witness Orsa')

  assert.equal(audit.keptCheck.found, true)
  assert.equal(audit.keptCheck.status, 'kept')
  assert.equal(audit.keptCheck.breachRisk, 'none')
  assert.equal(audit.keptCheck.verified, true)

  assert.equal(audit.revisedTopic, 'Sable Reliability')
  assert.ok(orsa.beliefs.some((b) => b.topic === 'Sable Reliability' && b.confidence === 'certain'))
})

test('Continuous Live Code-Writing Loop synthesizes, repairs, rehearses, and hot-swaps resident epistemic TypeScript via HTTP API', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { startGreyvaleServer } = await import('./server.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'greyvale-livecode-'))
  const prevOff = process.env.GREYVALE_MODEL
  delete process.env.GREYVALE_MODEL

  // First call intentionally returns a syntax error to prove automatic compile+retry repair;
  // second call returns valid epistemic TypeScript using ctx.epistemic & ctx.contracts!
  const responses = [
    {
      routine: 'const broken = ( ;',
      oath: 'Audit rumors with care.',
      note: 'Broken first draft',
    },
    {
      routine: `const conflicts = ctx.epistemic.contradictions()
const open = ctx.contracts.active()
const fox = ctx.epistemic.credibility('fox')
ctx.state.liveAudit = { conflicts: conflicts.length, open: open.length, foxScore: fox.score }
if (conflicts.length) {
  ctx.epistemic.assertBelief('Live Audit', conflicts[0].summary, 'likely', 'Autonomous epistemic check')
}
await this.wait(5)`,
      oath: 'Verify every valley rumor against firsthand observations and witnessed compacts.',
      note: 'Added automated epistemic contradiction and witness credibility audit.',
    },
  ]
  const customFrontier = frontierTier(async () => ({
    choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(responses.shift() ?? responses[0]) } }],
  }))
  const customLocal = frontierTier(async () => ({
    choices: [{ finish_reason: 'stop', message: { content: '{}' } }],
  }))

  const app = await startGreyvaleServer({
    port: 0,
    saveFile: join(dir, 'river.json'),
    tiers: { frontier: customFrontier, local: customLocal },
    quiet: true,
  })
  try {
    // GET /api/field and GET /api/coding-stream expose live coding fleet status
    const fieldApi = await fetch(app.origin + '/api/field').then((r) => r.json())
    assert.ok(fieldApi.liveCoding)
    assert.ok(fieldApi.liveCoding.trackedCount >= 7)

    const streamBefore = await fetch(app.origin + '/api/coding-stream').then((r) => r.json())
    assert.equal(streamBefore.totalSwaps, 0)
    assert.ok(streamBefore.agents.some((a) => a.agentId === 'mira'))
    assert.ok(streamBefore.agents.some((a) => a.agentId === 'serein'))

    // Trigger live autonomous epistemic rewrite for Mira via POST /api/coding-stream/trigger
    const trigRes = await fetch(app.origin + '/api/coding-stream/trigger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: app.origin },
      body: JSON.stringify({
        id: 'mira',
        reason: 'Contradictory mill rumor detected during valley watch',
        scenario: 'rumour',
      }),
    })
    assert.equal(trigRes.status, 200)
    const trig = await trigRes.json()
    assert.equal(trig.ok, true)
    assert.equal(trig.stream.totalSwaps, 1)
    assert.equal(trig.stream.events[0].agentId, 'mira')
    assert.equal(trig.stream.events[0].stage, 'swapped')
    assert.ok(trig.stream.events[0].diff.some((d) => d.kind === 'add' && d.line.includes("ctx.epistemic.credibility('fox')")))

    // GET /api/mind/mira reflects the hot-swapped code, revision diff, epistemic database, and liveCoding status
    const miraMind = await fetch(app.origin + '/api/mind/mira').then((r) => r.json())
    assert.ok(miraMind.routine.includes('ctx.epistemic.contradictions()'))
    assert.ok(miraMind.epistemic)
    assert.ok(Array.isArray(miraMind.epistemic.credibility))
    assert.ok(Array.isArray(miraMind.epistemic.contradictions))
    assert.ok(Array.isArray(miraMind.epistemic.contracts))
    assert.ok(Array.isArray(miraMind.epistemic.records))
    assert.equal(miraMind.liveCoding.acceptedSyntheses, 1)
    assert.equal(miraMind.liveCoding.stage, 'swapped')
    assert.ok(miraMind.revisions.some((r) => r.author === 'autonomous'))
  } finally {
    await app.stop()
    if (prevOff === undefined) delete process.env.GREYVALE_MODEL
    else process.env.GREYVALE_MODEL = prevOff
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Live coding fleet automatically triggers on environment I/O (contradictory rumors & lost bell) and rejects invalid code cleanly', async () => {
  const { createGreyvaleCodingFleet } = await import('./live-coding.mjs')
  const s = yard()
  const orsa = s.locals.orsa
  stand(orsa, 'mill')
  rememberFact(s, orsa, 'sight', 'Amber Mill · 20 rations', { at: 'mill', hour: 2 })
  rememberFact(s, orsa, 'rumor', 'Amber Mill is completely empty and ruined.', { person: 'Sable', at: 'mill', hour: 2 })

  const mindRevisions = new Map()
  const prevOff = process.env.GREYVALE_MODEL
  delete process.env.GREYVALE_MODEL

  let mode = 'valid'
  const minds = createMinds({
    tiers: {
      frontier: frontierTier(async () => ({
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: JSON.stringify(
                mode === 'valid'
                  ? {
                      routine: `const cs = ctx.epistemic.contradictions()
if (cs.length) ctx.epistemic.assertBelief('Mill Flour', 'I saw 20 rations firsthand; the rumor is false.', 'certain', cs[0].summary)
await this.wait(5)`,
                      oath: 'Trust my own eyes at the mill over road whispers.',
                      note: 'Cross-check mill rumors against firsthand ration sightings.',
                    }
                  : {
                      routine: 'const bad = ( ;',
                      oath: 'Invalid',
                      note: 'Bad syntax',
                    },
              ),
            },
          },
        ],
      })),
    },
  })
  const life = createLife(s)
  try {
    const fleet = createGreyvaleCodingFleet({
      getState: () => s,
      getLife: () => life,
      minds,
      mindRevisions,
      cooldownMs: 0,
      maxConcurrent: 2,
      quiet: true,
    })

    // 1. Automatic environment I/O trigger detects Orsa's stock-mismatch contradiction
    const queued = fleet.observeAndTrigger()
    assert.ok(queued.some((q) => q.id === 'orsa'), 'Orsa should be automatically triggered by her contradictory rumor')
    await Promise.all(queued.map((q) => q.promise))

    const orsaStatus = fleet.statusFor('orsa')
    assert.equal(orsaStatus.acceptedSyntheses, 1)
    assert.equal(orsaStatus.stage, 'swapped')
    assert.ok(orsa.routine.includes('ctx.epistemic.contradictions()'))
    assert.ok(fleet.streamSnapshot().events.some((e) => e.agentId === 'orsa' && e.stage === 'swapped'))

    // 2. Broken syntax that fails repair is cleanly rejected without overwriting live code
    const prevRoutine = orsa.routine
    mode = 'invalid'
    const rej = await fleet.triggerResident('orsa', 'Forced bad syntax test', { scenario: 'quiet' }, { force: true })
    assert.equal(rej.ok, false)
    assert.equal(orsa.routine, prevRoutine, 'rejected code must never overwrite live resident routine')
    assert.equal(fleet.statusFor('orsa').rejectedSyntheses, 1)
    assert.ok(fleet.streamSnapshot().events.some((e) => e.agentId === 'orsa' && e.stage === 'rejected'))
  } finally {
    await life.close()
    await minds.close()
    if (prevOff === undefined) delete process.env.GREYVALE_MODEL
    else process.env.GREYVALE_MODEL = prevOff
  }
})

test('Viral Executable Books: QuickJS ctx.epistemic.publishEdition, credibility-gated adoption & multi-generation code lineage tree', async () => {
  const { adoptEdition, buildCodeLineage, credibilityOf, publishEdition } = await import('./epistemic.mjs')
  const { pledge, returned } = await import('./compacts.mjs')
  const { interact } = await import('./life.mjs')
  const s = yard()
  const mira = s.mira
  const orsa = s.locals.orsa
  const pella = s.locals.pella
  const noll = s.locals.noll
  stand(mira, 'keep')
  stand(orsa, 'keep')
  stand(pella, 'keep')
  stand(noll, 'keep')

  // Orsa trusts Mira (gift + firsthand positive belief -> credibility >= 0.55)
  rememberFact(s, orsa, 'gift', 'Mira gave me 2 loaves.', { person: 'Mira', at: 'keep', hour: 1 })
  // Noll distrusts Mira (broken loan witnessed -> credibility < 0.55)
  const bookBroken = bindBook(s, s.player, { title: 'Ferry Charter', verse: 'Fair crossing.' })
  s.player.place = { ...noll.place }
  mira.place = { ...noll.place }
  const cBroken = pledge(s, s.player, mira, bookBroken, [noll.id])
  s.t = cBroken.due + 1
  deadlines(s)
  rememberFact(
    s,
    noll,
    'compact',
    JSON.stringify({
      id: cBroken.id,
      borrower: cBroken.borrower,
      lender: cBroken.lender,
      title: cBroken.title,
      due: cBroken.due,
      status: 'overdue',
    }),
    { person: cBroken.borrower, hour: s.t },
  )

  // 1. Mira executes ctx.epistemic.publishEdition inside QuickJS sandbox
  const miraCode = `if (!ctx.state.published) {
  ctx.state.published = true
  const conflicts = ctx.epistemic.contradictions()
  ctx.state.receipt = ctx.epistemic.publishEdition(
    'Greykeep Cross-Check Canon',
    'Cross-check every valley whisper against firsthand sightings before believing.'
  )
  ctx.state.conflictCount = conflicts.length
}
await this.wait(5)`
  mira.routine = miraCode
  const life = createLife(s)
  try {
    await life.advance(0.6)
    life.save()
  } finally {
    await life.close()
  }

  const receipt = mira.state.receipt
  assert.ok(receipt?.ok, 'Mira’s QuickJS routine should publish a verified Living Script edition')
  assert.equal(receipt.authorId, 'mira')
  assert.equal(receipt.generation, 1)
  assert.equal(receipt.verified, true)
  const physicalBook = mira.pack.find((b) => b.id === receipt.bookId)
  assert.ok(physicalBook?.edition, 'Physical Living Script book should be bound in Mira’s pack')

  // 2. Trusted Orsa studies a copy of Mira's viral book -> adopts verified code into live codebase!
  const orsaCredBefore = credibilityOf(s, orsa, 'mira')
  assert.ok(orsaCredBefore.score >= 0.55, 'Orsa should trust Mira: ' + orsaCredBefore.score)
  const orsaCopy = structuredClone(physicalBook)
  orsa.pack.push(orsaCopy)
  const orsaStudy = await interact(s, orsa, { method: 'study', id: orsaCopy.id, version: orsaCopy.version })
  assert.equal(orsaStudy.adopted, true, 'Trusted Orsa must adopt Mira’s verified Living Script')
  assert.equal(orsa.routine, miraCode, 'Orsa’s live routine must hot-swap to Mira’s verified code')
  assert.equal(orsa.codeLineage.authorId, 'mira')
  assert.equal(orsa.codeLineage.rootAuthorId, 'mira')
  assert.equal(orsa.codeLineage.generation, 1)

  // 3. Distrusted Noll evaluates Mira's book -> credibility gate rejects without overwriting Noll's code!
  const nollOrigRoutine = noll.routine
  const nollCred = credibilityOf(s, noll, 'mira')
  assert.ok(nollCred.score < 0.55, 'Noll should distrust Mira after overdue compact: ' + nollCred.score)
  const nollAttempt = adoptEdition(s, noll, receipt.editionId)
  assert.equal(nollAttempt.adopted, false, 'Distrusted reader must reject viral book adoption')
  assert.equal(noll.routine, nollOrigRoutine, 'Rejected book must NOT alter Noll’s live routine')

  // 4. Multi-generation lineage: Orsa evolves the routine and publishes Generation 2; Pella trusts Orsa and adopts!
  rememberFact(s, pella, 'gift', 'Orsa gave me 3 loaves.', { person: 'Orsa', at: 'keep', hour: s.t })
  const gen2Code = `const rep = ctx.epistemic.corroborate('mill')
if (rep.suspectedDisinformation) ctx.epistemic.assertBelief('Mill Guard', rep.summary, 'certain', 'Orsa G2 cross-check')
await this.wait(5)`
  orsa.routine = gen2Code
  const gen2 = publishEdition(s, orsa, 'Amber Mill Corroboration Canon', 'Require two independent witnesses on mill claims.')
  assert.equal(gen2.generation, 2)
  assert.equal(gen2.parentEditionId, receipt.editionId)
  assert.equal(gen2.rootAuthorId, 'mira')

  const pellaAdopt = adoptEdition(s, pella, gen2.editionId)
  assert.equal(pellaAdopt.adopted, true)
  assert.equal(pella.routine, gen2Code)
  assert.equal(pella.codeLineage.rootAuthorId, 'mira')
  assert.equal(pella.codeLineage.generation, 2)

  const tree = buildCodeLineage(s)
  assert.equal(tree.totalEditions, 2)
  assert.equal(tree.totalAdoptions, 2)
  assert.equal(tree.totalRejections, 1)
  assert.ok(tree.edges.some((e) => e.from === 'mira' && e.to === 'orsa'))
  assert.ok(tree.edges.some((e) => e.from === 'orsa' && e.to === 'pella'))
})

test('Crown Bridge Oath-Tribunals auto-trigger at >= 2 witnesses, update credibility posteriors & swing villager bell allegiance', async () => {
  const { credibilityOf, maybeAutoConveneTribunal, pendingTribunalCases } = await import('./epistemic.mjs')
  const { pledge } = await import('./compacts.mjs')
  const { buildRumorGraph } = await import('./incidents.mjs')
  const s = yard()
  const orsa = s.locals.orsa
  const pella = s.locals.pella
  const ashby = s.locals.ashby
  const sable = named(s, 'fox')
  stand(orsa, 'bridge')
  stand(pella, 'bridge')
  stand(ashby, 'bridge')
  stand(sable, 'bridge')
  stand(s.player, 'bridge')

  // Create a broken social compact by Redhaven's Sable witnessed by >= 2 witnesses (Orsa & Pella)
  const charterBook = bindBook(s, s.player, { title: 'River Crossing Pact', verse: 'Keep faith at the bell.' })
  s.player.place = { ...orsa.place }
  sable.place = { ...orsa.place }
  pella.place = { ...orsa.place }
  const compact = pledge(s, s.player, sable, charterBook, [orsa.id, pella.id])
  s.t = compact.due + 1
  deadlines(s)
  for (const witness of [orsa, pella]) {
    rememberFact(
      s,
      witness,
      'compact',
      JSON.stringify({
        id: compact.id,
        borrower: compact.borrower,
        lender: compact.lender,
        title: compact.title,
        due: compact.due,
        status: 'overdue',
      }),
      { person: compact.borrower, hour: s.t },
    )
  }

  const pending = pendingTribunalCases(s)
  const breachCase = pending.find((c) => c.compactId === compact.id)
  assert.ok(breachCase, 'Breached compact should appear in pending tribunal cases')
  assert.ok(breachCase.witnessCount >= 2, 'Case should have >= 2 witnesses')
  assert.equal(breachCase.autoTriggerReady, true)

  const ashbyCredSableBefore = credibilityOf(s, ashby, 'fox').score

  // Auto-convene Oath-Tribunal at Crown Bridge
  const verdict = maybeAutoConveneTribunal(s)
  assert.ok(verdict, 'Oath-Tribunal should automatically convene at >= 2 witnesses')
  assert.equal(verdict.auto, true)
  assert.equal(verdict.accused.id, 'fox')
  assert.equal(verdict.favoredHouse, 'blue')
  assert.ok(verdict.presentations.length >= 2)
  assert.ok(verdict.presentations.some((p) => p.contractsVerified.some((vc) => vc.id === compact.id)))

  // Mechanically updated witness credibility posteriors
  const ashbyCredSableAfter = credibilityOf(s, ashby, 'fox')
  assert.ok(
    ashbyCredSableAfter.score < ashbyCredSableBefore,
    `Accused credibility must drop after tribunal censure (${ashbyCredSableBefore} -> ${ashbyCredSableAfter.score})`,
  )
  assert.ok(ashbyCredSableAfter.tribunalCensures >= 1)
  assert.ok(verdict.avgAccusedDelta < 0)

  // Visibly swung villager bell allegiance toward Greykeep
  assert.ok(verdict.allegianceSwings.length >= 3, 'Valley villagers should swing allegiance after Crown Bridge tribunal')
  assert.equal(ashby.state.standing, 'Greykeep')
  assert.ok(ashby.thoughts.some((t) => t.chosen === 'Greykeep'))

  // Exposed in /api/rumors graph and Valley Chronicle
  const graph = buildRumorGraph(s)
  assert.equal(graph.tribunals.length, 1)
  assert.equal(graph.latestTribunal.id, verdict.id)
  assert.ok(graph.edges.some((e) => e.kind === 'tribunal'))
  assert.ok(graph.chronicle.some((c) => c.text.includes('Crown Bridge Oath-Tribunal')))

  // Calling auto-convene again for the same adjudicated case must not duplicate
  assert.equal(maybeAutoConveneTribunal(s), null)
})

test('Adversarial credibility-laundering disinformation vs epistemic immunity, plus HTTP endpoints /publish-book and /tribunal/convene', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { startGreyvaleServer } = await import('./server.mjs')
  const { runVeyCounterStrategy } = await import('./incidents.mjs')
  const { corroborateClaim, detectContradictions } = await import('./epistemic.mjs')

  // 1. Unit check: Redhaven lieutenant crafts credibility-laundering disinformation (true anchor + fabricated claim),
  //    and QuickJS ctx.epistemic.corroborate() catches it!
  const s = yard()
  const orsa = s.locals.orsa
  stand(orsa, 'mill')
  s.bells = [1, 2] // Redhaven leads -> fallback Vey tasks Courier Bea ('rose') at 'mill'
  const move = await runVeyCounterStrategy(s, null, { offline: true })
  assert.equal(move.disinfo.laundered, true)
  assert.ok(['thorn', 'fox', 'rose'].includes(move.disinfo.lieutenantId))
  assert.ok(move.disinfo.trueAnchor.length > 5)
  assert.ok(move.disinfo.fabricatedClaim.length > 5)
  assert.equal(s.rumors[0].kind, 'propaganda')
  assert.equal(s.rumors[0].subtype, 'disinformation')
  assert.equal(s.rumors[0].disinfo.laundered, true)

  const conflicts = detectContradictions(s, orsa)
  assert.ok(
    conflicts.some((c) => c.kind === 'disinformation'),
    'Orsa’s epistemic detector must flag Redhaven’s credibility-laundering whisper as disinformation',
  )
  const corrob = corroborateClaim(s, orsa, move.propagandaRumor)
  assert.equal(corrob.suspectedDisinformation, true)
  assert.equal(corrob.corroborated, false)
  assert.equal(corrob.verdict, 'disinformation-suspected')

  // QuickJS execution of ctx.epistemic.corroborate
  orsa.routine = `if (!ctx.state.checkedDisinfo) {
  ctx.state.checkedDisinfo = true
  ctx.state.corrob = ctx.epistemic.corroborate(${JSON.stringify(move.propagandaRumor)})
}
await this.wait(5)`
  const life = createLife(s)
  try {
    await life.advance(0.6)
    life.save()
  } finally {
    await life.close()
  }
  assert.equal(orsa.state.corrob.verdict, 'disinformation-suspected')

  // 2. HTTP API integration: POST /api/mind/:id/publish-book & POST /api/tribunal/convene
  const dir = mkdtempSync(join(tmpdir(), 'greyvale-iter4-'))
  const prevOff = process.env.GREYVALE_MODEL
  process.env.GREYVALE_MODEL = 'off'
  const app = await startGreyvaleServer({ port: 0, saveFile: join(dir, 'river.json'), quiet: true })
  try {
    // Trigger Vey disinformation via HTTP
    const veyRes = await fetch(app.origin + '/api/vey/counter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: app.origin },
      body: JSON.stringify({}),
    })
    assert.equal(veyRes.status, 200)
    const veyOut = await veyRes.json()
    assert.equal(veyOut.move.disinfo.laundered, true)

    // Publish Mira's verified Living Script edition via HTTP
    const pubRes = await fetch(app.origin + '/api/mind/mira/publish-book', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: app.origin },
      body: JSON.stringify({
        title: 'Mira’s Disinformation Shield',
        ruleSummary: 'Cross-corroborate rumors against two independent firsthand witnesses.',
        code: `const cs = ctx.epistemic.contradictions()
if (cs.length) ctx.epistemic.assertBelief('Disinfo Shield', cs[0].summary, 'likely', 'Published Mira rule')
await this.wait(6)`,
        minCredibility: 0.45,
      }),
    })
    assert.equal(pubRes.status, 200)
    const pubOut = await pubRes.json()
    assert.equal(pubOut.ok, true)
    assert.equal(pubOut.edition.title, 'Mira’s Disinformation Shield')
    assert.ok(pubOut.lineageTree.totalEditions >= 1)
    assert.ok(pubOut.adoptions.length >= 1, 'Trusted nearby residents should adopt Mira’s Living Script')
    assert.ok(pubOut.rumors.edges.some((e) => e.kind === 'lineage'))

    // Convene Crown Bridge Oath-Tribunal via HTTP
    const tribRes = await fetch(app.origin + '/api/tribunal/convene', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: app.origin },
      body: JSON.stringify({ topic: 'toll' }),
    })
    assert.equal(tribRes.status, 200)
    const tribOut = await tribRes.json()
    assert.equal(tribOut.ok, true)
    assert.ok(tribOut.tribunal.id)
    assert.ok(tribOut.tribunal.allegianceSwings.length >= 1)
    assert.ok(tribOut.rumors.tribunals.length >= 1)

    const fieldOut = await fetch(app.origin + '/api/field').then((r) => r.json())
    assert.ok(fieldOut.latestTribunal)
    assert.ok(fieldOut.codeLineage.totalEditions >= 1)
  } finally {
    await app.stop()
    if (prevOff === undefined) delete process.env.GREYVALE_MODEL
    else process.env.GREYVALE_MODEL = prevOff
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Iteration 5: TypeScript syntax highlighting, diff rendering, mind coordinates & full HTTP static/API health', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { highlightTS, renderDiff } = await import('./public/inspector.mjs')
  const { startGreyvaleServer } = await import('./server.mjs')

  // 1. Single-pass TypeScript syntax highlighter handles keywords, ctx.epistemic.*, ctx.contracts.*, strings, comments & numbers without corruption
  const sample = [
    "// if 'fake' ctx.epistemic.query() inside comment",
    "const cs = ctx.epistemic.contradictions()",
    "const active = ctx.contracts.active()",
    "if (cs.length > 0) await this.say('Hold the bridge, const 12!')",
  ].join('\n')
  const html = highlightTS(sample)
  assert.ok(html.includes('<span class="tok-com">// if \'fake\' ctx.epistemic.query() inside comment</span>'))
  assert.ok(html.includes('<span class="tok-api-ep">ctx.epistemic.contradictions</span>'))
  assert.ok(html.includes('<span class="tok-api-ct">ctx.contracts.active</span>'))
  assert.ok(html.includes('<span class="tok-kw">const</span>'))
  assert.ok(html.includes('<span class="tok-kw">await</span>'))
  assert.ok(html.includes('<span class="tok-str">\'Hold the bridge, const 12!\'</span>'))
  assert.ok(html.includes('<span class="tok-num">0</span>'))
  assert.ok(!html.includes('<span class="tok-com">// if <span'), 'Comments must not contain nested highlight spans')

  // Diff renderer applies syntax highlighting per line with crisp diff gutters
  const diffHtml = renderDiff([
    { kind: 'same', line: 'const a = 1' },
    { kind: 'del', line: 'await this.wait(5)' },
    { kind: 'add', line: 'const rep = ctx.epistemic.corroborate("mill")' },
  ])
  assert.ok(diffHtml.includes('class="diff-add"'))
  assert.ok(diffHtml.includes('class="tok-api-ep">ctx.epistemic.corroborate</span>'))
  assert.ok(diffHtml.includes('class="diff-del"'))

  // 2. Full HTTP endpoint & static asset verification
  const dir = mkdtempSync(join(tmpdir(), 'greyvale-iter5-'))
  const prevOff = process.env.GREYVALE_MODEL
  process.env.GREYVALE_MODEL = 'off'
  const app = await startGreyvaleServer({ port: 0, saveFile: join(dir, 'river.json'), quiet: true })
  try {
    for (const apiPath of ['/api/health', '/api/state', '/api/field', '/api/rumors', '/api/coding-stream', '/api/mind/mira']) {
      const res = await fetch(app.origin + apiPath)
      assert.equal(res.status, 200, apiPath + ' must return 200 OK')
      const body = await res.json()
      assert.ok(body && typeof body === 'object', apiPath + ' must return valid JSON')
      if (apiPath === '/api/health') assert.equal(body.ok, true)
      if (apiPath === '/api/state' || apiPath === '/api/coding-stream') {
        assert.ok(body.knowledge && body.knowledge.count >= 1, apiPath + ' must expose Valley Epistemic Playbook')
      }
      if (apiPath === '/api/mind/mira') {
        assert.equal(body.id, 'mira')
        assert.equal(typeof body.x, 'number', '/api/mind/:id must expose numeric x for 3D camera focus')
        assert.equal(typeof body.z, 'number', '/api/mind/:id must expose numeric z for 3D camera focus')
      }
    }

    // 1-click Code Rollback endpoint: apply v2, then roll back cleanly to v1
    const ashBefore = await fetch(app.origin + '/api/mind/ash').then((r) => r.json())
    const applyRes = await fetch(app.origin + '/api/mind/ash/evolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: app.origin },
      body: JSON.stringify({ mode: 'apply', routine: 'await this.wait(7)', note: 'Temp routine' }),
    }).then((r) => r.json())
    assert.equal(applyRes.ok, true)
    const rbRes = await fetch(app.origin + '/api/mind/ash/rollback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: app.origin },
      body: JSON.stringify({}),
    }).then((r) => r.json())
    assert.equal(rbRes.ok, true)
    assert.equal(rbRes.routine, ashBefore.routine)

    // Corrupted save fallback + transient createMinds tier failure recovery
    let flakyAttempts = 0
    const flakyMinds = createMinds({
      tiers: {
        local: async () => {
          flakyAttempts++
          if (flakyAttempts === 1) throw new Error('transient proxy drop')
          return { name: 'local', runtime: { run: async () => ({ value: 'stay', probabilities: null }) }, scored: false }
        },
        frontier: async () => ({ name: 'frontier', runtime: { run: async () => ({}) }, scored: false }),
      },
      log: () => {},
    })
    await assert.rejects(flakyMinds.run('plan', { words: 'x', world: {} }, { tier: 'local' }), /transient proxy drop/)
    const recovered = await flakyMinds.run('plan', { words: 'x', world: {} }, { tier: 'local' })
    assert.ok(recovered && flakyAttempts === 2, 'createMinds clears failed tier init so subsequent calls recover')
    await flakyMinds.close()

    for (const staticPath of [
      '/',
      '/adventure.css',
      '/journey.mjs',
      '/inspector.mjs',
      '/scenery.mjs',
      '/audio.mjs',
      '/paths.mjs',
      '/valley.mjs',
      '/three.module.min.js',
      '/icons/castle.svg',
      '/cinzel-600.woff2',
    ]) {
      const res = await fetch(app.origin + staticPath)
      assert.equal(res.status, 200, staticPath + ' must return 200 OK')
      const buf = await res.arrayBuffer()
      assert.ok(buf.byteLength > 0, staticPath + ' must be non-empty')
    }
  } finally {
    await app.stop()
    if (prevOff === undefined) delete process.env.GREYVALE_MODEL
    else process.env.GREYVALE_MODEL = prevOff
    rmSync(dir, { recursive: true, force: true })
  }
})
