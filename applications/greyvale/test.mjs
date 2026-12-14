import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, tick, scene, view, chat, seal, plans } from './world.mjs'
import { execute, provision } from './charter.mjs'
import { hook, brain } from './mind.mjs'
import { choices } from './orders.mjs'

const named = (s, id) => s.units.find((a) => a.id === id)
const idle = 'return ctx.wait()'
function yard() {
  const s = fresh()
  s.units = s.units.filter((a) => a.id !== 'regent')
  for (const a of s.units) a.tactics = idle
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
  a.tactics = 'return ctx.play({title:"Observe",step:"bridge"})'
  await watch(s)
  assert.equal(a.at, 'bridge')
  assert.deepEqual(view(s).intel.west, before.intel.west)
  assert(!JSON.stringify(view(s)).includes('"private"'))
  assert(!JSON.stringify(scene(s, s.units[0])).includes('"private"'))
  a.tactics = 'return ctx.play({title:"Return",step:ctx.next[ctx.home]})'
  await watch(s)
  assert(!view(s).intel.bridge)
  await watch(s)
  assert.equal(view(s).intel.bridge.t, 2)
})
test('ranks have no remote hearing and no shared memory', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    n = named(s, 'nell'),
    p = named(s, 'pip')
  p.at = 'mill'
  a.tactics = 'return ctx.play({title:"Brief",command:"Report to mill",speech:"Listen.",step:"west"})'
  await tick(s)
  assert.equal(a.at, 'west')
  assert.equal(n.order, 'Report to mill')
  assert.equal(p.order, '')
  assert.equal(named(s, 'lark').order, '')
  assert.equal(named(s, 'lark').heard[0].text, 'Listen. Report to mill')
  assert.equal(n.letters.length, 1)
  assert.equal(p.letters.length, 0)
})
test('a slow model blocks only its caller and resumes on fresh state', async () => {
  const s = fresh(),
    a = named(s, 'ash'),
    scout = named(s, 'oak')
  await tick(s)
  assert.equal(scout.at, 'bridge')
  assert.equal(a.at, 'keep')
  assert.equal(a.pending.input.inquiry.key, 'duty')
  const key = a.pending.key
  await tick(s)
  assert.equal(a.pending.key, key)
  named(s, 'pip').at = 'watch'
  await tick(s, new Map([[key, 'bridge']]))
  assert.equal(a.at, 'west')
  assert(named(s, 'nell').order.includes('bridge'))
  assert(!named(s, 'pip').order)
  assert.equal(a.pending, null)
})
test('a single program divides bread, writes private letters, remembers and travels', async () => {
  const s = yard(),
    a = s.units[0],
    b = s.units[1]
  b.food = 2
  a.tactics = provision
    .replace('return parcels.length ? [{', 'return parcels.length ? ctx.play({ step:"west",')
    .replace('}] : []', '}) : []')
  await tick(s)
  assert.equal(a.at, 'west')
  assert.equal(a.state.trips, 1)
  assert.equal(b.letters[0].from, 'Captain Alden')
  assert.equal(b.food, 4)
  assert.equal(a.food, 5)
  assert(!JSON.stringify(view(s).intel).includes('Rations from the baggage train'))
})
test('guest receives only data, invalid actions and dormant hooks rejected', async () => {
  const s = fresh(),
    v = scene(s, s.units[0])
  assert.deepEqual(await execute('return [typeof process,typeof fetch,typeof require]', {}), [
    'undefined',
    'undefined',
    'undefined',
  ])
  await assert.rejects(execute('for(;;){}', {}), /interrupted/)
  await assert.rejects(plans(v, 'return [{title:"x",step:"red"}]'), /available road/)
  await assert.rejects(
    plans(v, 'return [{title:"x",transfers:[{to:"thorn",food:1,text:"x"}]}]'),
    /present ally/,
  )
  assert.throws(() => hook('food > 3 ? "sun" : process.exit()', { food: 7 }, true))
})
test('six bells end a contest, ties award nothing', async () => {
  const s = yard(),
    b = named(s, 'oak'),
    r = named(s, 'thorn')
  b.at = r.at = 'bridge'
  // Isolate scoring from the scout's new choice to rest when tired.
  delete b.methods.onExhaustion
  b.tactics = r.tactics = 'return ctx.play({title:"Contest",act:"claim"})'
  await watch(s)
  assert.deepEqual(s.bells, [0, 0])
  r.at = 'red'
  r.tactics = idle
  for (let i = 0; i < 6; i++) await watch(s)
  assert.match(s.end, /Greykeep/)
})
test('NatLang counsel compiles, a sealed copy starts fresh and must train', async () => {
  const s = yard()
  const draft = {
    reply: 'Ready',
    proposal: 'copy',
    pupil: 'ash',
    name: 'Birch',
    oath: 'Carry reports.',
    advice: '"Return"',
    device: '"pine"',
    words: '',
    tactics: 'return []',
    superior: 'commander',
  }
  const think = brain(async (body) => {
    assert(!JSON.stringify(body).includes('Marshal Vey'))
    return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(draft) } }] }
  })
  await chat(s, 'Make a copy', think)
  seal(s)
  const b = s.units.at(-1)
  assert.equal(b.training, true)
  assert.equal(b.parent, 'ash')
  assert.deepEqual([s.gold, s.levy, s.stores.keep], [16, 11, 24])
  assert.deepEqual(scene(s, b).steps, ['keep'])
  await tick(s)
  const d = await choices(b, b.pending.input, async () => ({
    move: 'train',
    speech: 'I am ready',
    emblem: 'raven',
    lesson: 'Return',
    remember: 'Oak',
  }))
  await tick(s, new Map([[b.pending.key, d]]))
  assert(!b.training)
  assert.equal(b.skill, 2)
  assert.equal(b.device, '"raven"')
  assert.deepEqual(b.lessons, ['Return'])
})
test('an order cannot reach someone who departed while the ink dried', () => {
  const s = fresh()
  s.draft = { proposal: 'order', words: 'Return', pupil: 'oak' }
  assert.throws(() => seal(s), /Greykeep/)
  assert.equal(named(s, 'oak').order, '')
})

import { admit, vigil, balance, setRate, spend } from './vigil.mjs'
test('separate real-time reserves, no refill exploit, first waiting mind gets the flame', () => {
  const s = fresh()
  s.vigil = vigil(0)
  const blue = s.vigil.blue
  assert(spend(blue, 6, 0))
  assert(!spend(blue, 1, 1))
  assert.equal(balance(blue, 5000), 0.5)
  setRate(blue, 12, 5000)
  assert.equal(balance(blue, 7500), 1)
  named(s, 'ash').pending = { key: 'a', since: 2 }
  named(s, 'lark').pending = { key: 'b', since: 1 }
  named(s, 'regent').pending = { key: 'c', since: 1 }
  assert.deepEqual(admit(s, new Map(), 7500), ['lark', 'regent'])
  assert.equal(s.vigil.red.flames, 4)
  assert.deepEqual(admit(s, new Set(['b', 'c']), 12500), ['ash'])
  assert.equal(balance(blue, 999999), 6)
  assert.equal(blue.spent, 8)
})
test('no flames needed to march or speak from an established routine', async () => {
  const s = fresh()
  spend(s.vigil.blue, 6)
  await tick(s)
  assert.equal(named(s, 'oak').at, 'bridge')
  assert.equal(named(s, 'lark').at, 'west')
  assert(!admit(s, new Map()).includes('ash'))
  assert.equal(named(s, 'ash').at, 'keep')
  assert.equal(named(s, 'ash').pending.input.inquiry.key, 'duty')
})

test('a courier can ask about rumor without spending inference on a clear road', async () => {
  const s = yard(),
    a = s.units[1]
  a.tactics = `if(ctx.answer?.key==='word') return ctx.play({title:ctx.answer.value,act:'rest',device:'"star"'})
 if(ctx.voices.some(v=>v.text.includes('?')))return ctx.ask("word","Believe this?",["verify","accept"],ctx.voices)
 return ctx.play({title:"Travel",step:ctx.next.bridge})`
  await tick(s)
  assert.equal(a.at, 'west')
  assert(!a.pending)
  await tick(s)
  await tick(s)
  await tick(s)
  a.heard = [{ text: 'Is it true?', watch: 2 }]
  await tick(s)
  assert.equal(a.pending.input.inquiry.evidence[0].text, 'Is it true?')
  await tick(s, new Map([[a.pending.key, 'verify']]))
  assert.equal(a.lastReport, 'verify')
  assert.equal(a.device, '"star"')
})

import { listen, sight, terrain } from './public/valley.mjs'
test('a voice can carry without words, and a quiet conversation can be overheard', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    n = named(s, 'nell'),
    p = named(s, 'pip')
  a.place = n.place = { x: 18, y: 49 }
  p.place = { x: 18.6, y: 49 }
  a.tactics = `const friend=(await ctx.self.look()).find(b=>b.id==='nell')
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
  a.tactics = 'return ctx.play(await ctx.visible.find(b=>b.id==="lark").approach())'
  await watch(s)
  assert.equal(scene(s, a).visible.find((p) => p.id === b.id).distance, 1)
  a.tactics =
    'const o=ctx.objects.find(o=>o.kind==="granary");ctx.state.stock=(await o.inspect()).remaining;return ctx.play(await o.use())'
  await watch(s)
  assert.equal(a.food, 9)
  assert.equal(a.state.stock, 30)
  a.tactics = 'return ctx.play(await ctx.self.travelTo("mill"))'
  await tick(s)
  assert(!a.place)
  assert.equal(a.at, 'mill')
})
test('a persistent scene replays two semantic awaits once each and commits one delivery', async () => {
  let s = yard(),
    a = named(s, 'ash')
  a.tactics = `ctx.state.count=(ctx.state.count??0)+1
 const first=await ctx.self.decide("a","What?",["bread","apple"],ctx.stock)
 const second=await ctx.self.decide("b","Which?",["lark","pip"],first)
 return ctx.play({title:first,transfers:[{to:second,food:1,text:first}]})`
  await tick(s)
  assert.equal(a.state.count, undefined)
  await tick(s, new Map([[a.pending.key, 'bread']]))
  assert.equal(a.pending.input.inquiry.key, 'b')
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
    plans(v, 'return [{title:"Pass",transfers:[{to:"lark",food:1,text:""}]}]'),
    /present ally/,
  )
  await assert.rejects(plans(v, 'return [{title:"Say",to:"lark",speech:"hi"}]'), /person present/)
})
test('a new order supersedes an unfinished method and old answers cannot commit', async () => {
  const s = yard(),
    a = named(s, 'ash')
  a.tactics = `if(ctx.sealed)return ctx.play(await this.say(ctx.sealed))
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
  a.tactics = 'return ctx.play(await this.travelTo("mill"))'
  await tick(s)
  const [sound] = view(s).sounds
  assert.equal(sound.kind, 'footsteps')
  assert(sound.db > terrain('keep').noise)
  assert.deepEqual(Object.keys(sound).sort(), ['db', 'kind', 'watch'])
  assert.equal(scene(s, named(s, 'fox')).sounds.length, 0)
})

import { queue, invoke } from './life.mjs'
import { minds } from './vigil.mjs'
test('scoped interfaces follow distance, entry, exit and memory without retaining access', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    b = named(s, 'lark')
  b.at = 'watch'
  s.t = 2
  const body = `const friend=ctx.visible.find(p=>p.id==="lark")
 const methods=await friend.methods()
 ctx.state.outer=[typeof friend.tell,Object.keys(methods),await friend.describe()]
 const door=(await this.surroundings()).find(o=>o.kind==="granary")
 return ctx.play(await door.enter())`
  a.tactics = body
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
    plans(v, 'return [{title:"Forge",interact:{id:"keep-yard",method:"enter",version:1}}]'),
    /Refresh/,
  )
  a.tactics = 'return ctx.play(await ctx.objects[0].leave())'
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
  a.tactics = 'return ctx.play(await this.travelTo("mill"))'
  await tick(s)
  assert.equal(a.at, 'mill')
  assert.equal(a.state.noises, 1)
  const job = minds(s).find((t) => t.pending)
  assert(admit(s, new Map()).includes(job.id))
  s = JSON.parse(JSON.stringify(s))
  a = named(s, 'ash')
  await tick(s, new Map([[job.pending.key, 'yes']]))
  assert.equal(a.state.decision, 'yes')
  assert.equal(a.state.lastArrival, 'mill')
  assert.equal(a.events.length, 0)
})
test('a local letter changes ownership exactly once and stale references expire', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    b = named(s, 'nell')
  a.letters.push({ from: 'Mira', text: 'Birch' })
  a.tactics = `const note=ctx.possessions[0]
 ctx.state.read=await note.open()
 return ctx.play(await note.pass(ctx.visible.find(p=>p.id==="nell")))`
  await tick(s)
  assert.equal(a.state.read, 'Birch')
  assert.equal(a.letters.length, 0)
  assert.equal(b.letters[0].text, 'Birch')
  assert(!JSON.stringify(scene(s, named(s, 'pip'))).includes('Birch'))
  await assert.rejects(
    plans(
      scene(s, a),
      'return [{title:"Pass",interact:{id:' +
        JSON.stringify(b.letters[0].id) +
        ',method:"pass",version:1,to:"nell"}}]',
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
    proposal: 'workshop',
    name: 'Sunloaf',
    pupil: '',
    handlers: [
      { name: 'onWatch', body: 'await this.grind(5)' },
      { name: 'onEnter', body: 'await this.post("Hello "+event.visitor)' },
    ],
  }))
  seal(s)
  const o = s.fixtures.at(-1)
  assert.equal(s.gold, 21)
  a.tactics = 'return ctx.play(await ctx.objects.find(o=>o.name==="Sunloaf").enter())'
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
    proposal: 'revise',
    pupil: a.id,
    reply: 'Ready',
    name: a.name,
    oath: a.oath,
    advice: a.advice,
    device: a.device,
    tactics: idle,
    handlers: [
      {
        name: 'onGift',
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
  assert.equal(pending.input.inquiry.evidence.from, 'Mira')
  await tick(s, new Map([[pending.key, 'smile']]))
  assert.equal(a.state.thanks, 'smile')
})
test('a workshop decision uses the army queue and loses access on exit or revision', async () => {
  const s = yard(),
    a = named(s, 'ash'),
    o = s.fixtures.find((o) => o.id === 'keep-yard')
  o.methods.onEnter =
    'const greeting=await this.decide("welcome","How to greet?",["hello","hail"],event); await this.post(greeting)'
  a.tactics = 'return ctx.play(await ctx.objects.find(o=>o.kind==="yard").enter())'
  await tick(s)
  const job = minds(s).find((t) => t.pending)
  assert(admit(s, new Map()).includes(job.id))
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
  a.tactics =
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
  a.tactics = 'return ctx.play(await this.travelTo("keep"))'
  queue(s, a, 'onExhaustion')
  await watch(s)
  assert.equal(a.at, 'west')
  assert.equal(a.fatigue, 3) // Rest removes four fatigue and the elm bower removes two more.
  await tick(s)
  assert.equal(a.at, 'keep')
})
