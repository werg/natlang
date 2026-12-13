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
