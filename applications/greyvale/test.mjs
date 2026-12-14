import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, tick, scene, view, chat, seal, plans } from './world.mjs'
import { execute, provision } from './charter.mjs'

const named = (s, id) => s.units.find((a) => a.id === id)
const idle = 'return ctx.wait()'
function yard() {
  const s = fresh()
  s.units = s.units.filter((a) => a.id !== 'regent')
  for (const a of [...s.units, ...Object.values(s.locals)]) a.routine = idle
  return s
}
async function watch(s) {
  for (let i = 0; i < 4; i++) await tick(s)
}
test('a witness must travel home before a remote observation reaches the atlas', async () => {
  const s = yard(),
    a = named(s, 'oak')
  a.memory = 'private'
  const before = view(s)
  a.routine = 'return ctx.play({title:"Observe",step:"bridge"})'
  await watch(s)
  assert.equal(a.at, 'bridge')
  assert.deepEqual(view(s).intel.west, before.intel.west)
  assert(!JSON.stringify(view(s)).includes('"private"'))
  assert(!JSON.stringify(scene(s, s.units[0])).includes('"private"'))
  a.routine = 'return ctx.play({title:"Return",step:ctx.next[ctx.home]})'
  await watch(s)
  assert(!view(s).intel.bridge)
  await watch(s)
  for (let i = 0; i < 5 && !view(s).intel.bridge; i++) await tick(s)
  assert.equal(view(s).intel.bridge.t, 2)
})
test('ranks have no remote hearing and no shared memory', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    n = named(s, 'nell'),
    p = named(s, 'pip')
  p.at = 'mill'
  a.routine = 'return ctx.play({title:"Brief",command:"Report to mill",speech:"Listen.",step:"west"})'
  await tick(s)
  assert.equal(a.at, 'keep')
  assert.equal(a.motion.sites[0], 'west')
  assert.equal(n.order, 'Report to mill')
  assert.equal(p.order, '')
  assert.equal(named(s, 'lark').order, '')
  assert.equal(named(s, 'lark').heard[0].text, 'Listen. Report to mill')
  assert.equal(n.pack.length, 0)
  assert.equal(p.pack.length, 0)
})
test('a slow model blocks only its caller and resumes on fresh state', async () => {
  const s = fresh(),
    a = named(s, 'ash'),
    scout = named(s, 'oak')
  await tick(s)
  assert.equal(scout.motion.sites[0], 'bridge')
  assert.equal(a.at, 'keep')
  assert.equal(a.pending.input.key, 'duty')
  const key = a.pending.key
  await tick(s)
  assert.equal(a.pending.key, key)
  named(s, 'pip').at = 'watch'
  await tick(s, new Map([[key, 'bridge']]))
  assert.equal(a.motion.sites[0], 'west')
  assert(named(s, 'nell').order.includes('Crown Bridge'))
  assert(!named(s, 'pip').order)
  assert.equal(a.pending, null)
})
test('a single program divides bread, writes private letters, remembers and travels', async () => {
  const s = yard(),
    a = s.units[0],
    b = s.units[1]
  b.food = 2
  a.routine = provision.replace('return ctx.play({', 'return ctx.play({ step:"west",')
  await tick(s)
  assert.equal(a.motion.sites[0], 'west')
  assert.equal(a.state.trips, 1)
  assert.equal(b.pack.find((o) => o.kind === 'letter').from, 'Captain Alden')
  assert.equal(b.food, 4)
  assert.equal(a.food, 5)
  assert(!JSON.stringify(view(s).intel).includes('Rations from the baggage train'))
})
test('guest receives only data, invalid actions and dormant hooks rejected', async () => {
  const s = fresh(),
    v = scene(s, s.units[0])
  const [probe] = await execute(
    'return ctx.play({title:[typeof process,typeof fetch,typeof require].join()})',
    { play: 1 },
  )
  assert.equal(probe.title, 'undefined,undefined,undefined')
  await assert.rejects(execute('for(;;){}', {}), /interrupted/)
  await assert.rejects(plans(v, 'return ctx.play({title:"x",step:"red"})'), /available road/)
  await assert.rejects(
    plans(v, 'return ctx.play({title:"x",transfers:[{to:"thorn",food:1,text:"x"}]})'),
    /present ally/,
  )
  await assert.rejects(plans(v, 'return [ctx.wait()]'), /one move/)
})
test('six bells end a contest, ties award nothing', async () => {
  const s = yard(),
    b = named(s, 'oak'),
    r = named(s, 'thorn')
  b.at = r.at = 'bridge'
  // Isolate scoring from the scout's new choice to rest when tired.
  delete b.methods.onExhaustion
  b.routine = r.routine = 'return ctx.play({title:"Contest",act:"claim"})'
  await watch(s)
  assert.deepEqual(s.bells, [0, 0])
  r.at = 'red'
  r.routine = idle
  for (let i = 0; i < 6; i++) await watch(s)
  assert.match(s.end, /Greykeep/)
})
test('Mira’s council drafts a copy, the world checks it, and a sealed copy trains for one watch', async () => {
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
      routine: room.retry ? 'return ctx.wait()' : 'return ctx.play({title:"x",step:"red"})',
      handlers: [],
    }
  }
  await chat(s, 'Make a copy', counsel)
  assert.equal(rooms.length, 2)
  assert.equal(rooms[1].retry.kind, 'copy')
  assert.match(rooms[1].retry.problem, /available road/)
  assert(!JSON.stringify(rooms[0]).includes('Marshal Vey'))
  seal(s)
  const b = s.units.at(-1)
  assert.equal(b.training, true)
  assert.equal(b.parent, 'ash')
  assert.deepEqual([s.gold, s.levy, s.stores.keep], [16, 11, 24])
  assert.deepEqual(scene(s, b).steps, ['keep'])
  await watch(s)
  assert(!b.training)
  assert.equal(b.skill, 2)
  assert(!b.pending)
})
test('an order cannot reach someone who departed while the ink dried', () => {
  const s = fresh()
  s.draft = { proposal: 'order', words: 'Return', pupil: 'oak' }
  assert.throws(() => seal(s), /Greykeep/)
  assert.equal(named(s, 'oak').order, '')
})

import { createMinds, frontierTier, attend, PLAYER, NEAR, STORY, IDLE } from './minds.mjs'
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
  minds.request('idle-1', 'wait', 'idle-1', { priority: IDLE })
  minds.request('idle-2', 'wait', 'idle-2', { priority: IDLE })
  await flush()
  assert.deepEqual(started, ['idle-1'])
  minds.request('story', 'wait', 'story', { priority: STORY })
  await flush()
  assert.deepEqual(started, ['idle-1', 'story'])
  minds.request('near', 'wait', 'near', { priority: NEAR, since: 5 })
  const mine = minds.run('wait', 'mine', { tier: 'local', priority: PLAYER })
  assert(minds.busy(NEAR))
  gates.shift()()
  await flush()
  assert.deepEqual(started, ['idle-1', 'story', 'mine'])
  gates.shift()()
  await flush()
  assert.equal(minds.take().get('idle-1').answer, 'idle-1')
  assert.deepEqual(started.slice(3), ['near'])
  gates.shift()()
  assert.equal(await mine, 'mine')
  delete kinds.wait
})
test('everyone lives without a model: routines march and speak, and judgments wait in order of attention', async () => {
  const s = fresh()
  await tick(s)
  assert.equal(named(s, 'oak').motion.sites[0], 'bridge')
  assert.equal(named(s, 'lark').motion.sites[0], 'west')
  assert.equal(named(s, 'ash').at, 'keep')
  assert.equal(named(s, 'ash').pending.input.key, 'duty')
  const asked = []
  attend(s, { request: (key, kind, input, o) => asked.push([key, o.tier, o.priority]), retain() {} })
  const by = (id) => asked.find(([key]) => key.startsWith(id + '-'))
  assert.deepEqual(by('ash').slice(1), ['local', NEAR])
  assert.deepEqual(by('regent').slice(1), ['frontier', STORY])
})

test('a courier can ask about rumor without spending inference on a clear road', async () => {
  const s = yard(),
    a = s.units[1]
  a.routine = `const asked=ctx.voices.filter(v=>v.text.includes('?'))
 if(asked.length) return ctx.play({title:await this.decide("word","Believe this?",["verify","accept"],asked),act:'rest'})
 return ctx.play({title:"Travel",step:ctx.next.bridge})`
  await tick(s)
  assert.equal(a.motion.sites[0], 'west')
  assert(!a.pending)
  await tick(s)
  await tick(s)
  await tick(s)
  a.heard = [{ text: 'Is it true?', watch: 2 }]
  await tick(s)
  assert.equal(a.pending.input.evidence[0].text, 'Is it true?')
  await tick(s, new Map([[a.pending.key, { value: 'verify', probabilities: [{ value: 'verify', probability: 0.8 }] }]]))
  assert.equal(a.lastReport, 'verify')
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
  a.routine = `const friend=(await ctx.self.look()).find(b=>b.id==='nell')
 return ctx.play({...await friend.tell("Pear cider","whisper"),command:"Stay"})`
  await tick(s)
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
  a.routine = 'return ctx.play(await ctx.visible.find(b=>b.id==="lark").approach())'
  await watch(s)
  assert(gap(point(a), point(b)) <= 1.03)
  const door = landmarks(s.fixtures).find((o) => o.id === 'keep-granary')
  assert(!scene(s, a).acts.includes('load'))
  a.routine = 'return ctx.play(await ctx.objects.find(o=>o.kind==="granary").approach())'
  await watch(s)
  assert(gap(point(a), door) < 1)
  a.routine =
    'const o=ctx.objects.find(o=>o.kind==="granary");ctx.state.stock=(await o.inspect()).remaining;return ctx.play(await o.use())'
  await watch(s)
  assert.equal(a.food, 9)
  assert.equal(a.state.stock, 32)
  a.routine = 'return ctx.play(await ctx.self.travelTo("mill"))'
  await tick(s)
  assert(a.place)
  assert.equal(a.motion.sites[0], 'mill')
  a.routine = idle
  for (let i = 0; i < 9 && a.motion; i++) await tick(s)
  assert.equal(a.at, 'mill')
})
test('a persistent scene replays two semantic awaits once each and commits one delivery', async () => {
  let s = yard(),
    a = named(s, 'ash')
  a.routine = `ctx.state.count=(ctx.state.count??0)+1
 const first=await ctx.self.decide("a","What?",["bread","apple"],ctx.stock)
 const second=await ctx.self.decide("b","Which?",["lark","pip"],first)
 return ctx.play({title:first,transfers:[{to:second,food:1,text:first}]})`
  await tick(s)
  assert.equal(a.state.count, undefined)
  await tick(s, new Map([[a.pending.key, 'bread']]))
  assert.equal(a.pending.input.key, 'b')
  s = JSON.parse(JSON.stringify(s))
  a = named(s, 'ash')
  await tick(s, new Map([[a.pending.key, 'lark']]))
  assert.equal(a.state.count, 1)
  assert.equal(named(s, 'lark').food, 8)
  assert.equal(a.food, 6)
  assert.equal(a.pending, null)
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
  await assert.rejects(
    plans(v, 'return ctx.play({title:"Pass",transfers:[{to:"lark",food:1,text:""}]})'),
    /present ally/,
  )
  await assert.rejects(plans(v, 'return ctx.play({title:"Say",to:"lark",speech:"hi"})'), /person present/)
})
test('a new order supersedes an unfinished method and old answers cannot commit', async () => {
  const s = yard(),
    a = named(s, 'ash')
  a.routine = `if(ctx.sealed)return ctx.play(await this.say(ctx.sealed))
 const choice=await this.decide("a","Where?",["mill","west"],ctx.food)
 return ctx.play(await this.travelTo(choice))`
  await tick(s)
  const key = a.pending.key
  s.draft = { proposal: 'order', words: 'Stay', pupil: 'ash' }
  seal(s)
  await tick(s, new Map([[key, 'mill']]))
  assert.equal(a.at, 'keep')
  assert.equal(a.acted, true)
  assert.equal(a.pending, null)
  assert.equal(s.voices.at(-1).text, 'Stay')
})
test('nonverbal events have a local level without disclosing identities', async () => {
  const s = yard(),
    a = named(s, 'ash')
  a.routine = 'return ctx.play(await this.travelTo("mill"))'
  await tick(s)
  const [sound] = view(s).sounds
  assert.equal(sound.kind, 'footsteps')
  assert(sound.db > terrain('keep').noise)
  assert.deepEqual(Object.keys(sound).sort(), ['db', 'kind', 'watch'])
  assert.equal(scene(s, named(s, 'fox')).sounds.length, 0)
})

import { queue } from './actors.mjs'
import { invoke } from './life.mjs'
import { inquiries } from './minds.mjs'
test('scoped interfaces follow distance, entry, exit and memory without retaining access', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    b = named(s, 'lark')
  b.at = 'watch'
  s.t = 2
  a.place = pointToPlace(landmarks(s.fixtures).find((o) => o.id === 'keep-granary'))
  const body = `const friend=ctx.visible.find(p=>p.id==="lark")
 const methods=await friend.methods()
 ctx.state.outer=[typeof friend.tell,Object.keys(methods),await friend.describe()]
 const door=(await this.surroundings()).find(o=>o.kind==="granary")
 return ctx.play(await door.enter())`
  a.routine = body
  await watch(s)
  assert.equal(a.inside, 'keep-granary')
  assert.equal(a.state.outer[0], 'undefined')
  assert.deepEqual(a.state.outer[1], ['describe', 'methods'])
  const v = scene(s, a)
  assert.equal(v.visible.length, 1)
  assert.equal(v.objects.length, 1)
  assert(v.objects[0].grants.leave)
  assert(!v.objects[0].grants.enter)
  assert.deepEqual(v.steps, ['keep'])
  assert(v.memories.some((o) => o.id === b.id && !o.grants))
  assert(!view(s).local.some((p) => p.id === a.id))
  await assert.rejects(
    plans(v, 'return ctx.play({title:"Forge",interact:{id:"keep-yard",method:"enter",version:1}})'),
    /Refresh/,
  )
  a.routine = 'return ctx.play(await ctx.objects[0].leave())'
  await tick(s)
  assert(!a.inside)
})
test('a semantic reaction persists through a save while another event and a journey finish', async () => {
  let s = yard(),
    a = named(s, 'ash')
  a.methods.onHear = 'ctx.state.decision=await this.decide("news","Credit this?",["yes","no"],event.voice)'
  a.methods.onNoise = 'ctx.state.noises=(ctx.state.noises??0)+1'
  queue(s, a, 'onHear', { voice: { text: 'News' } })
  queue(s, a, 'onNoise', { sound: { kind: 'bell' } })
  a.routine = 'return ctx.play(await this.travelTo("mill"))'
  await tick(s)
  assert.equal(a.motion.sites[0], 'mill')
  assert.equal(a.state.noises, 1)
  const job = inquiries(s).find(({ owner }) => owner === a)
  assert.equal(job.pending.input.key, 'news')
  s = JSON.parse(JSON.stringify(s))
  a = named(s, 'ash')
  await tick(s, new Map([[job.pending.key, 'yes']]))
  assert.equal(a.state.decision, 'yes')
  a.routine = idle
  for (let i = 0; i < 10 && a.motion; i++) await tick(s)
  assert.equal(a.state.lastArrival, 'mill')
  assert.equal(a.events.length, 0)
})
test('a local letter changes ownership exactly once and stale references expire', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    b = named(s, 'nell')
  a.pack.push({ kind: 'letter', title: 'Letter', id: 'birch', version: 1, from: 'Mira', text: 'Birch' })
  a.routine = `const note=ctx.possessions[0]
 ctx.state.read=await note.open()
 return ctx.play(await note.pass(ctx.visible.find(p=>p.id==="nell")))`
  await tick(s)
  assert.equal(a.state.read, 'Birch')
  assert.equal(a.pack.length, 0)
  assert.equal(b.pack[0].text, 'Birch')
  assert(!JSON.stringify(scene(s, named(s, 'pip'))).includes('Birch'))
  await assert.rejects(
    plans(
      scene(s, a),
      'return ctx.play({title:"Pass",interact:{id:' +
        JSON.stringify(b.pack[0].id) +
        ',method:"pass",version:1,to:"nell"}})',
    ),
    /Refresh/,
  )
})
test('two physical reactions compete for one action while a third method updates state', async () => {
  const s = yard(),
    a = named(s, 'ash')
  a.methods.onWatch = 'return ctx.play(await this.say(event.text))'
  a.methods.onNoise = 'ctx.state.bell=true'
  queue(s, a, 'onWatch', { text: 'First' })
  queue(s, a, 'onWatch', { text: 'Second' })
  queue(s, a, 'onNoise')
  await watch(s)
  assert(a.state.bell)
  assert.deepEqual(
    s.voices.map((v) => v.text),
    ['First'],
  )
  await tick(s)
  assert.deepEqual(
    s.voices.map((v) => v.text),
    ['First', 'Second'],
  )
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
      { event: 'onWatch', body: 'await this.grind(5)' },
      { event: 'onEnter', body: 'await this.post("Hello "+event.visitor)' },
    ],
  }))
  seal(s)
  const o = s.fixtures.at(-1)
  assert.equal(s.gold, 21)
  a.place = pointToPlace(landmarks(s.fixtures).find((d) => d.id === o.id))
  a.routine = 'return ctx.play(await ctx.objects.find(o=>o.name==="Sunloaf").enter())'
  await watch(s)
  assert.equal(o.notice, 'Hello Captain Alden')
  assert.equal(a.wetness, 0)
  assert.equal(named(s, 'lark').wetness, 1)
  assert.equal(named(s, 'nell').wetness, 3)
  assert.equal(s.stores.keep, 35)
  await watch(s)
  assert.equal(o.grain, 0)
  assert.equal(s.stores.keep, 40)
  assert.equal(s.stores.mill, 24)
  const old = structuredClone(o)
  o.methods.onWatch = 'await this.grind(-2)'
  await assert.rejects(invoke(s, o, 'onWatch'), /whole grain/)
  assert.deepEqual(o.state, old.state)
})
test('a charter can give a new named method a personal NatLang decision', async () => {
  const s = yard(),
    a = named(s, 'ash')
  await chat(s, 'Teach Alden', async () => ({
    kind: 'revise',
    pupil: a.id,
    reply: 'Ready',
    name: a.name,
    oath: a.oath,
    routine: idle,
    handlers: [
      {
        event: 'onGift',
        question: 'How to thank them?',
        options: ['sing', 'smile'],
        body: 'ctx.state.thanks=event.choice',
      },
    ],
  }))
  seal(s)
  assert(view(s).books.ash.files['onGift.ts'].includes('this.decide'))
  queue(s, a, 'onGift', { food: 1, from: 'Mira' })
  await tick(s)
  const pending = a.events[0].pending
  assert.equal(pending.input.evidence.from, 'Mira')
  await tick(s, new Map([[pending.key, 'smile']]))
  assert.equal(a.state.thanks, 'smile')
})
test('a workshop decision waits in the same queue and loses access on exit or revision', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    o = s.fixtures.find((o) => o.id === 'keep-yard')
  a.place = pointToPlace(landmarks(s.fixtures).find((d) => d.id === o.id))
  o.methods.onEnter =
    'const greeting=await this.decide("welcome","How to greet?",["hello","hail"],event); await this.post(greeting)'
  a.routine = 'return ctx.play(await ctx.objects.find(o=>o.kind==="yard").enter())'
  await tick(s)
  const job = inquiries(s).find(({ owner }) => owner === o)
  assert.equal(job.pending.input.page, 'judgment')
  const answer = new Map([[job.pending.key, 'hail']])
  const revised = structuredClone(s)
  revised.fixtures.find((x) => x.id === o.id).version++
  await tick(revised, answer)
  assert.equal(revised.fixtures.find((x) => x.id === o.id).notice, '')
  const left = structuredClone(s)
  delete named(left, 'ash').inside
  await tick(left, answer)
  assert.equal(left.fixtures.find((x) => x.id === o.id).notice, '')
  await tick(s, answer)
  assert.equal(o.notice, 'hail')
  assert.equal(o.events.length, 0)
})
test('a reminder survives a save and wakes independently during a live decision', async () => {
  let s = yard(),
    a = named(s, 'ash')
  a.routine =
    'if(!ctx.state.set){await this.remind(2,"market");ctx.state.set=true;return ctx.wait()}return this.decide("errand","Which?",["A","B"],ctx.food)'
  await tick(s)
  await tick(s)
  assert.equal(a.state.reminder, undefined)
  s = JSON.parse(JSON.stringify(s))
  await tick(s)
  assert.equal(named(s, 'ash').state.reminder, 'market')
  assert(named(s, 'ash').pending)
})
test('a tired scout can rest before resuming the recurring method', async () => {
  const s = yard(),
    a = named(s, 'oak')
  a.fatigue = 9
  a.routine = 'return ctx.play(await this.travelTo("keep"))'
  queue(s, a, 'onExhaustion')
  await watch(s)
  assert.equal(a.at, 'west')
  assert.equal(a.fatigue, 3) // Rest removes four fatigue and the elm bower removes two more.
  await tick(s)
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
    b = named(s, 'oak')
  a.place = { ...s.player.place }
  const delivery = { site: 'west', reader: b.name }
  await act(s, { op: 'hand', id: a.id, item: 'company', delivery })
  assert(!s.player.pack.some((o) => o.id === 'company'))
  await assert.rejects(act(s, { op: 'hand', id: a.id, item: 'company' }), /pack/)
  await tick(s)
  const task = a.events.find((t) => t.event.name === 'onReceive')
  assert(task.pending.input.evidence.object.body.includes('ctx.follow'))
  await tick(s, new Map([[task.pending.key, 'carry']]))
  assert.equal(a.events.find((t) => t.event.progress).event.delivery.site, 'west')
  await tick(s)
  await tick(s)
  await watch(s)
  assert.equal(a.at, 'west')
  assert.equal(b.pack.length, 0)
  await tick(s)
  assert.equal(a.pack.filter((o) => o.kind === 'book').length, 0)
  assert.equal(b.pack[0].id, 'company')
  await tick(s)
  const read = b.events.find((t) => t.event.name === 'onReceive')
  await tick(s, new Map([[read.pending.key, 'learn']]))
  assert.equal(b.routine, b.pack[0].body)
  assert.equal(b.verse, b.pack[0].verse)
  assert.equal(b.state.echo, undefined)
})
function pointToPlace(p) {
  return { x: p.x / 5, y: p.z / 4 }
}
test('a deceptive cover can be declined and knowledge alone leaves the daily routine intact', async () => {
  const s = yard(),
    a = named(s, 'ash')
  a.place = { ...s.player.place }
  for (const [book, answer] of [
    ['echo', 'decline'],
    ['guide', 'learn'],
  ]) {
    await act(s, { op: 'hand', id: a.id, item: book })
    await tick(s)
    const task = a.events.find((t) => t.event.name === 'onReceive')
    await tick(s, new Map([[task.pending.key, answer]]))
    await tick(s)
    await tick(s)
    assert.equal(a.routine, idle)
  }
  assert.equal(a.lessons.length, 1)
  assert.match(a.lessons[0], /Amber Mill/)
  assert.equal(a.pack.filter((o) => o.kind === 'book').length, 2)
})
test('newly bound books can teach an individual a semantic loop', async () => {
  const s = yard(),
    a = named(s, 'ash')
  a.place = { ...s.player.place }
  await act(s, {
    op: 'bind',
    title: 'Spring',
    verse: 'Sing at dawn.',
    body: 'return ctx.play(await this.say(await this.decide("verse","What now?",["sing","rest"],ctx.watch)))',
  })
  await act(s, { op: 'hand', id: a.id, item: 'latest' })
  await tick(s)
  await tick(s, new Map([[a.events.find((t) => t.pending).pending.key, 'learn']]))
  await tick(s)
  await tick(s)
  await tick(s)
  assert.equal(a.pending.input.rule, 'Sing at dawn.')
  await tick(s, new Map([[a.pending.key, 'sing']]))
  assert.equal(s.player.heard.at(-1).text, 'sing')
  assert(s.player.heard.at(-1).audio)
})
test('an arbitrary follower keeps walking while thinking and loses sight without tracking a hidden person', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    b = named(s, 'lark')
  a.place = { x: 18, y: 50.5 }
  b.place = { x: 20, y: 50.5 }
  a.routine = 'return ctx.play(ctx.follow(ctx.visible.find(b=>b.id==="lark"),2,"last"))'
  a.methods.onLostContact = 'ctx.state.lost=true'
  await tick(s)
  assert.equal(a.motion.person, b.id)
  a.pending = { key: 'waiting', input: {} }
  const initial = gap(point(a), point(b))
  await advance(s, { seconds: 0.25 })
  assert(gap(point(a), point(b)) < initial)
  const last = point(b)
  b.place = { x: 90, y: 80 }
  for (let i = 0; i < 15; i++) await advance(s, { seconds: 0.25 })
  assert.equal(a.motion, null)
  assert(gap(point(a), last) < 0.7)
  assert.equal(a.pending.key, 'waiting')
  await tick(s)
  assert(a.state.lost)
  await assert.rejects(plans(scene(s, a), 'return ctx.play(ctx.follow({id:"lark"}))'), /visible/)
})
test('a learned routine still works after the volume leaves and another program becomes active', async () => {
  const s = yard(),
    a = named(s, 'ash')
  a.place = { ...s.player.place }
  await act(s, { op: 'hand', id: a.id, item: 'company' })
  await tick(s)
  await tick(s, new Map([[a.events.find((t) => t.pending).pending.key, 'learn']]))
  await tick(s)
  await tick(s)
  a.routine = 'return ctx.play(await ctx.possessions[0].pass(ctx.visible.find(b=>b.id==="commander")))'
  await watch(s)
  assert(s.player.pack.some((b) => b.id === 'company'))
  assert.equal(a.pack.filter((o) => o.kind === 'book').length, 0)
  a.routine = 'return ctx.practice("company")'
  a.verse = 'A different lesson'
  await tick(s)
  assert.equal(a.pending.input.rule, a.learned.company.verse)
  await tick(s, new Map([[a.pending.key, 'follow']]))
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
    b = named(s, 'nell')
  for (const a of [s.mira, owner, b]) a.place = { ...s.player.place }
  owner.rank = 'Farmer'
  b.rank = 'Courier'
  owner.routine =
    'return ctx.play(await ctx.possessions[0].pass(ctx.visible.find(p=>p.id==="mira"),{site:"keep",reader:"Nell"}))'
  await tick(s)
  owner.routine = idle
  assert.equal(s.mira.pack[0].kind, 'coat')
  assert.equal(owner.pack.length, 0)
  await tick(s)
  const job = inquiries(s).find(({ owner }) => owner === s.mira)
  assert(job.owner.frontier)
  assert.deepEqual(job.pending.input.options.sort(), ['carry', 'decline'])
  assert.equal(job.pending.input.page, 'bearer/read')
  await tick(s, new Map([[job.pending.key, 'carry']]))
  await tick(s)
  assert.equal(owner.wetness, 3)
  assert.equal(s.mira.wetness, 1)
  assert.equal(b.wetness, 3)
  await tick(s)
  assert.equal(b.pack[0].id, 'coat-lark')
  assert.equal(b.pack[0].version, 3)
  assert.equal(s.mira.pack.length, 0)
})
test('receipt is an editable event and pending judgement leaves the normal program running', async () => {
  const s = yard(),
    a = named(s, 'pip')
  a.place = { ...s.player.place }
  a.routine = 'ctx.state.count=(ctx.state.count??0)+1;return ctx.wait()'
  await act(s, { op: 'hand', item: 'guide', id: a.id, delivery: { reader: 'Rowan', site: 'west' } })
  await tick(s)
  assert.equal(a.state.count, 1)
  await tick(s)
  assert.equal(a.state.count, 2)
  const job = a.events.find((t) => t.pending)
  await tick(s, new Map([[job.pending.key, 'carry']]))
  assert.equal(a.routine.includes('count'), true)
  a.methods.onReceive = 'ctx.state.changed=event.item'
  await tick(s)
  assert.equal(a.state.changed, 'guide')
  await watch(s)
  assert.equal(a.at, 'keep')
  assert.equal(a.pack[0].id, 'guide')
})
test('a guard authors a guide and leaves it for another reader, with private pages and one winner', async () => {
  const s = yard(),
    a = named(s, 'nell'),
    b = named(s, 'ash'),
    c = named(s, 'pip')
  a.inside = 'keep-granary'
  a.routine = 'return ctx.play(await this.bind("Almanac","Count the stars."))'
  await watch(s)
  assert.equal(a.pack[0].title, 'Almanac')
  a.routine = 'return ctx.play(await ctx.possessions[0].put())'
  await watch(s)
  a.routine = idle
  assert(!a.pack.length)
  assert.deepEqual(scene(s, b).nearbyItems, [])
  for (const person of [b, c]) {
    person.inside = a.inside
    person.routine = 'return ctx.play(await ctx.nearbyItems[0].take())'
    const item = scene(s, person).nearbyItems[0]
    assert(item.grants.take && !item.grants.pass && !item.verse)
  }
  await tick(s)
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

test('a volume teaches a resumable event without replacing the daily routine or its private state', async () => {
  const s = yard(),
    a = named(s, 'pip')
  a.place = { ...s.player.place }
  a.state.other = 'Kept'
  await act(s, {
    op: 'bind',
    title: 'Return thanks',
    hook: 'onGift',
    verse: 'Remember your benefactor.',
    body: `
 if(!event.progress){await this.resumeIn(1,event.from);return ctx.wait()}
 ctx.state.thanks=event.progress`,
  })
  await act(s, { op: 'hand', id: a.id, item: 'latest' })
  await tick(s)
  await tick(s, new Map([[a.events.find((t) => t.pending).pending.key, 'learn']]))
  assert.equal(a.routine, idle)
  assert.equal(a.state.other, 'Kept')
  assert.equal(a.methodVerses.onGift, 'Remember your benefactor.')
  await act(s, { op: 'give', id: a.id, amount: 1 })
  await tick(s)
  assert.equal(a.state.thanks, undefined)
  const copy = JSON.parse(JSON.stringify(s))
  await tick(copy)
  assert.equal(named(copy, 'pip').state.thanks, 'Commander')
  await assert.rejects(
    act(s, { op: 'bind', title: 'Errata', verse: 'Try again', hook: 'unlisted', body: idle }),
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
    author.routine = `ctx.id='pip';ctx.state.result=await this.recall({contains:'BRIDGE',limit:1})
    ctx.state.all=await this.recall()
    await this.remember("A promise")
    return ctx.wait()`
    await tick(s)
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
test('a suspended intention wakes on personal sight and recall does not grant access', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    b = named(s, 'pip')
  b.at = 'red'
  a.methods.onGift =
    'if(!event.progress){await this.intend("Thank Pip",{person:"pip"},{name:"Pip"});return ctx.wait()}ctx.state.thanks=event.progress.name'
  queue(s, a, 'onGift', { food: 1 })
  await tick(s)
  assert.equal(scene(s, a).intentions[0].goal, 'Thank Pip')
  await tick(s)
  assert(!a.state.thanks)
  b.at = 'keep'
  await tick(s)
  assert.equal(a.state.thanks, 'Pip')
  assert(!readerFor(s, a)({ person: 'pip' })[0].grants)
})
test('a written request survives an interruption, returns with one dated report and never reveals remote changes', async () => {
  let s = yard()
  const a = named(s, 'nell')
  a.place = { ...s.player.place }
  await act(s, { op: 'write', text: 'Please report on the mill.', request: 'mill' })
  await act(s, { op: 'hand', id: a.id, item: 'latest' })
  await tick(s)
  const job = a.events.find((t) => t.pending)
  assert(job.pending.input.options.includes('accept'))
  await tick(s, new Map([[job.pending.key, 'accept']]))
  for (let i = 0; i < 4; i++) await tick(s)
  assert(!field(s).reports.mill)
  assert(a.motion)
  start(a)
  s = JSON.parse(JSON.stringify(s))
  for (let i = 0; i < 32 && !s.player.pack.some((o) => o.report?.at === 'mill'); i++) await tick(s)
  const letter = s.player.pack.find((o) => o.report?.at === 'mill')
  assert(letter)
  assert.equal(letter.report.witness, 'Nell')
  assert(letter.report.t < s.t)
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
  miller.routine =
    'ctx.state.visits=(ctx.state.visits??0)+1;await this.believe("flour","The carts will come","likely","Saw the drover");return ctx.wait()'
  await tick(s)
  assert.equal(miller.state.visits, 1)
  await tick(s)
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
  // Two beliefs from the routine's two beats, one from the conversation.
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
  rival.routine = 'return ctx.play({title:"Pledge",act:"claim"})'
  await watch(s)
  assert.deepEqual(s.bells, [0, 1])
  await act(s, { op: 'claim', id: 'bridge-bell' })
  await watch(s)
  assert.deepEqual(s.bells, [1, 1])
})
test('a bearer can petition by letter and receive the leaf through an ordinary transfer', async () => {
  const s = yard(),
    a = named(s, 'nell')
  a.place = { ...s.player.place }
  await act(s, { op: 'write', text: 'I pledge free passage to both banks.' })
  await act(s, { op: 'hand', id: a.id, item: 'latest', delivery: { reader: 'Serein', site: 'west' } })
  await tick(s)
  const first = a.events.find((e) => e.pending).pending
  await tick(s, new Map([[first.key, 'carry']]))
  const elf = s.locals.serein
  for (let i = 0; i < 20 && !elf.events.some((e) => e.pending); i++) await tick(s)
  const petition = elf.events.find((e) => e.pending)?.pending
  assert.equal(petition?.input.key, 'entrust')
  await tick(s, new Map([[petition.key, 'lend']]))
  assert(a.pack.some((o) => o.presence))
  assert(!s.player.pack.some((o) => o.presence))
  assert(!elf.pack.some((o) => o.presence))
  await tick(s)
  const witness = a.events.find((e) => e.pending?.input.key === 'witness').pending
  await tick(s, new Map([[witness.key, 'pledge']]))
  for (let i = 0; i < 24 && !s.bells[0]; i++) await tick(s)
  assert.equal(a.at, 'bridge')
  assert.equal(s.bells[0], 1)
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
    a = named(s, 'nell')
  a.place = { ...s.player.place }
  await act(s, { op: 'write', id: a.id, text: 'The granary was full at dawn.', site: 'keep' })
  await tick(s)
  const task = a.events.find((e) => e.pending?.input.key === 'bearer/weigh')
  assert(task)
  assert.equal(a.beliefs, undefined)
  await tick(s, new Map([[task.pending.key, 'doubtful']]))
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
      watch: 2,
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
  const s = yard()
  const v = s.locals.ashby
  v.routine = villager
  stand(v, 'keep')
  v.home = 'keep'
  await tick(s)
  assert(!v.pending, 'nothing witnessed, nothing to weigh')
  stand(s.player, 'keep', point(v))
  s.player.place = { ...v.place }
  await act(s, { op: 'give', id: v.id, amount: 2 })
  const seen = regard(s, v)
  assert.equal(seen.Greykeep.bread, 2)
  assert.equal(seen.Redhaven.bread, 0)
  for (let i = 0; i < 4 && !v.pending; i++) await tick(s)
  assert.equal(v.pending.input.key, 'allegiance')
  assert.deepEqual(v.pending.input.options, ['Greykeep', 'Redhaven', 'nobody'])
  assert.equal(v.pending.input.evidence.Greykeep.bread, 2)
  await tick(s, new Map([[v.pending.key, 'Greykeep']]))
  for (let i = 0; i < 40 && !v.claim; i++) await tick(s)
  assert.equal(v.at, 'bridge')
  assert.equal(v.claimFor, 'blue')
  assert(!v.pending, 'the decision is not asked again until something new is witnessed')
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
      watch: 1,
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
