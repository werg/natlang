import { recallService } from './memory.mjs'
import { interfaceMethods } from '@natlang/node'
import { getQuickJS } from 'quickjs-emscripten'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

export const contract = readFileSync(new URL('turn.d.ts', import.meta.url), 'utf8')
const describe = Object.fromEntries(
  ['Person', 'Fixture', 'Actor', 'Possession'].map((name) => [name, interfaceMethods(contract, name)]),
)
export function reference(type, fields, scope, names) {
  return { ...fields, scope, grants: describe[type](['describe', 'methods', ...names]) }
}
export const manual =
  `Write an async TypeScript method BODY following turn.d.ts. The receiver this is ctx.self. Return ctx.play(plan) to commit or an array of plans for a NatLang decision. Transfers and addressed speech require local presence. Reserve one food and respect capacity 10. Only direct reports who understand command adopt it. Others may overhear. No imports.
` + contract

// Installed inside the guest, without references to host objects.
function inhabit(ctx) {
  ctx.follow = (person, distance = 2.6, lost = 'last') => ({
    title: 'Accompany ' + person.name,
    motion: { person: person.id, distance, lost },
  })
  ctx.circuit = (sites) => ({ title: 'Walk the circuit', motion: { sites } })
  ctx.stop = () => ({ title: 'Stop', motion: null })
  const speech = (speech, volume = 'speak') => ({ title: 'Speak', speech, volume })
  function bind(ref, operations) {
    const target = { ...ref }
    const available = {
      async describe() {
        return ref.name + ' · ' + ref.at + ' · ' + ref.scope
      },
      async methods() {
        return { ...ref.grants }
      },
      ...operations,
    }
    for (const name of Object.keys(ref.grants ?? {}))
      if (Object.hasOwn(available, name)) target[name] = available[name]
    return target
  }
  ctx.visible = (ctx.visible ?? []).map((p) =>
    bind(p, {
      async approach() {
        return { title: 'Join ' + p.name, approach: p.id }
      },
      async tell(text, volume) {
        return { ...speech(text, volume), to: p.id }
      },
    }),
  )
  const portable = (o) =>
    bind(o, {
      async open() {
        return o.text ?? [o.verse, o.hook, o.body].filter(Boolean).join('\n')
      },
      async put() {
        return { title: 'Leave ' + o.title, interact: { id: o.id, method: 'put', version: o.version } }
      },
      async take() {
        return { title: 'Take ' + o.title, interact: { id: o.id, method: 'take', version: o.version } }
      },
      async study() {
        return { title: 'Study ' + o.title, interact: { id: o.id, method: 'study', version: o.version } }
      },
      async lend(person) {
        return {
          title: 'Lend ' + o.title,
          interact: { id: o.id, method: 'lend', version: o.version, to: person.id },
        }
      },
      async pass(person, delivery) {
        return {
          title: 'Pass ' + o.title,
          interact: { id: o.id, method: 'pass', version: o.version, to: person.id, delivery },
        }
      },
    })
  ctx.possessions = (ctx.possessions ?? []).map(portable)
  ctx.nearbyItems = (ctx.nearbyItems ?? []).map(portable)
  ctx.objects = (ctx.objects ?? []).map((o) => {
    const action = (method) => ({ title: o.name, interact: { id: o.id, method, version: o.version } })
    return bind(o, {
      async approach() {
        return action('approach')
      },
      async inspect() {
        return { ...o }
      },
      async use() {
        return { ...action('use'), act: o.act }
      },
      async visit() {
        return action('visit')
      },
      async enter() {
        return action('enter')
      },
      async leave() {
        return action('leave')
      },
    })
  })
  ctx.timers = []
  ctx.self = {
    ...ctx.visible.find((p) => p.id === ctx.id),
    id: ctx.id,
    name: ctx.name,
    at: ctx.here,
    side: ctx.side,
    async bind(title, verse, body, hook) {
      return { title: 'Bind ' + title, bind: { title, verse, body, hook } }
    },
    async intend(goal, cue, progress) {
      if (!ctx.event || ctx.event.name === 'live') throw Error('Use intend inside an event method.')
      ctx.timers.push({ beats: 1, resume: true, goal, cue, progress })
    },
    async believe(topic, claim, confidence, reason) {
      ctx.timers.push({ belief: { topic, claim, confidence, reason } })
    },
    async remember(text) {
      ctx.timers.push({ note: text })
    },
    async recall(query = {}) {
      const result = JSON.parse(readMemory(JSON.stringify(query)))
      if (result.error) throw Error(result.error)
      return result.rows
    },
    async write(text, site) {
      return { title: 'Write a letter', write: { text, site } }
    },
    async resumeIn(beats, progress) {
      if (!ctx.event || ctx.event.name === 'live') throw Error('Use resumeIn inside an event method.')
      ctx.timers.push({ beats, progress, resume: true })
    },
    async remind(beats, text) {
      ctx.timers.push({ beats, text })
    },
    async surroundings() {
      return [
        ...ctx.visible.filter((p) => p.id !== ctx.id),
        ...ctx.objects,
        ...ctx.nearbyItems,
        ...ctx.possessions,
      ]
    },
    async look() {
      return ctx.visible
    },
    async listen() {
      return ctx.voices
    },
    async say(...args) {
      return speech(...args)
    },
    async travelTo(destination) {
      if (!Object.hasOwn(ctx.next, destination)) throw Error('Choose a mapped destination.')
      return { title: 'Travel to ' + destination, step: ctx.next[destination] }
    },
    async decide(key, question, options, evidence) {
      const memo = ctx.replies?.find((r) => r.key === key)
      if (memo && options.includes(memo.value)) return memo.value
      throw { ...ctx.ask(key, question, options, evidence), resume: true }
    },
  }
  if (ctx.workshop) {
    const effects = []
    ctx.self = {
      decide: ctx.self.decide,
      ...ctx.workshop,
      state: ctx.state,
      weather: ctx.weather,
      async grind(amount) {
        effects.push({ kind: 'grind', amount })
      },
      async post(text) {
        effects.push({ kind: 'post', text })
      },
      async dry() {
        effects.push({ kind: 'dry' })
      },
    }
    ctx.effects = effects
  }
  return ctx
}
const parcels = `const peers = ctx.visible.filter(b => b.scope === "local" && b.id !== ctx.id && b.side === ctx.side)
const hungry = peers.filter(b => b.food < 4)
const need = hungry.reduce((n, b) => n + 4 - b.food, 0)
const spare = Math.max(0, ctx.food - 2)
const parcels = hungry.map(b => ({
  to: b.id, food: Math.floor((4 - b.food) * Math.min(1, spare / need)),
  text: ctx.sealed || "Rations from the baggage train"
}))
`
export const provision =
  parcels +
  `if (!parcels.length) return ctx.wait()
return ctx.play({
  title: "Share bread in proportion to need",
  transfers: parcels, speech: "Two for the road. The rest for the hungry.",
  state: { trips: (ctx.state.trips ?? 0) + 1 },
  lesson: "Remember the people who depend on the cart."
})`
// A guest VM has no host bindings, file access, timers or network. A broken actor
// must not exhaust the server or wedge the campaign while its draft is tested.
export function compile(body) {
  const built = ts.transpileModule(
    'async function moves(this:Actor,ctx:Turn){const event=ctx.event;\n' + body + '\n}',
    {
      reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
    },
  )
  if (built.diagnostics?.length) throw Error('Charter syntax · ' + built.diagnostics[0].messageText)
  return built.outputText
}
export async function pulse(body, ctx, method = 'live') {
  const js = compile(body)
  const pages = Object.values(ctx.learned ?? {})
    .map((book) => '[' + JSON.stringify(book.id) + ']:(()=>{' + compile(book.body) + ';return moves})()')
    .join(',')
  const vm = await getQuickJS(),
    rt = vm.newRuntime()
  rt.setMemoryLimit(12 * 1024 * 1024)
  let ticks = 0
  rt.setInterruptHandler(() => ++ticks > 200)
  const sandbox = rt.newContext()
  try {
    const read = sandbox.newFunction('readMemory', (input) => {
      try {
        const query = JSON.parse(sandbox.getString(input))
        const rows = ctx[recallService]?.(query) ?? []
        return sandbox.newString(JSON.stringify({ rows }))
      } catch (e) {
        return sandbox.newString(JSON.stringify({ error: e.message }))
      }
    })
    sandbox.setProp(sandbox.global, 'readMemory', read)
    read.dispose()
    const packet = sandbox.evalCode(`"use strict"; Date = undefined; Math.random = undefined;
      ${js}
      const observation = ${JSON.stringify(ctx)}
      observation.play = plan => ({kind:"play",plan})
      observation.wait = () => ({kind:"wait"})
      observation.ask = (key,question,options,evidence) => ({kind:"ask",key,question,options,evidence})
      const initial=JSON.stringify(observation.state);
      (${inhabit.toString()})(observation)
      const pages={${pages}}
      observation.practice=async id=>{
        if(!Object.hasOwn(pages,id))throw Error('Study this living script first.')
        const self={...observation.self,decide:(key,...args)=>observation.self.decide(key==='verse'?'verse/'+id:id+'/'+key,...args)}
        return pages[id].call(self,{...observation,self})
      }
      observation.self[${JSON.stringify(method)}]=moves
      observation.self[${JSON.stringify(method)}](observation).then(
        result=>globalThis.output=JSON.stringify({result,state:observation.state,timers:observation.timers,effects:observation.effects}),
        e=>globalThis.output=JSON.stringify(e?.resume ? {result:e,state:JSON.parse(initial)} : {error:String(e)})
      )
    `)
    function unwrap(packet) {
      const obj = packet.error ?? packet.value
      const value = typeof obj === 'number' ? obj : sandbox.dump(obj)
      obj.dispose?.()
      if (packet.error) throw Error('Charter · ' + value.message)
      return value
    }
    if (packet.error) unwrap(packet)
    packet.value.dispose()
    for (let n = 0; rt.hasPendingJob(); n++) {
      if (n >= 256) throw Error('Finish this beat or wait for the next one.')
      unwrap(rt.executePendingJobs(1))
    }
    const raw = unwrap(sandbox.evalCode('globalThis.output'))
    if (typeof raw !== 'string' || raw.length > 65536) throw Error('Return a compact array of moves.')
    const { result, state, error, effects, timers } = JSON.parse(raw)
    if (error) throw Error(error)
    if (ctx.workshop && result?.kind !== 'ask') return { kind: 'effects', state, effects }
    if (method !== 'live' && result === undefined) return { kind: 'wait', state, timers }
    if (Array.isArray(result)) throw Error('Return one move as ctx.play(plan), or ctx.wait().')
    if (result?.kind === 'play') return { kind: 'play', list: [result.plan], state, timers }
    if (result?.kind === 'wait') return { kind: 'wait', state, timers }
    if (
      result?.kind === 'ask' &&
      typeof result.key === 'string' &&
      typeof result.question === 'string' &&
      Array.isArray(result.options) &&
      result.options.length >= 2 &&
      result.options.every((o) => typeof o === 'string' && o.trim())
    )
      return { ...result, state }
    throw Error('Return ctx.play(plan) or ctx.wait(), or ask with at least two choices.')
  } finally {
    sandbox.dispose()
    rt.dispose()
  }
}

// A person can act, listen or ask the model. Its next invocation
// sees a fresh observation and the answer even if the answer arrived after dusk.
export const loopManual = `You write the individual’s recurring TypeScript BODY. It is called on each beat until it acts. Four beats per watch. ctx.beat is 0..3. ctx.next[destination] is the next adjacent id on a shortest path. Mutate ctx.state to retain private variables. For immediate action use return ctx.play({title:"Return",step:ctx.next[ctx.home]}). Use await person.approach() as a move to stand beside them for later whispers. For semantic decisions use await ctx.self.decide("trust","Believe this report?",["verify","accept"],ctx.voices). Each distinct key suspends until answered. Code replays on a fresh scene. Return ctx.wait() to listen. Return ctx.play(await person.tell("Meet at dusk","whisper")) for direct speech. A move may combine travel, speech and handoffs.`
function route(brief = '') {
  return `if(ctx.motion)return ctx.wait()
if(ctx.state.lastOrder!==ctx.sealed || !ctx.state.destination){
 ctx.state.destination=await ctx.self.decide("duty","Which destination fulfills my order or duty?",
 Object.keys(ctx.roads),{order:ctx.sealed,letters:ctx.letters,bell:ctx.objectiveSite})
 ctx.state.lastOrder=ctx.sealed
}
${brief}
const voices=(await ctx.self.listen()).filter(v=>v.understood)
if(ctx.foes && voices.length && !ctx.state.heard){
 ctx.state.heard=true
 const response=await ctx.self.decide("rumour","Do these voices warrant caution?",["hold","press"],voices)
 await this.believe("Road voices",response==="hold"?"I should wait for another witness.":"The road still calls.","likely",voices.at(-1).speaker+" said "+voices.at(-1).text)
 if(response==="hold")return ctx.play(await ctx.self.say("I want another witness."))
}
if(ctx.food<3&&ctx.stock){
 const shop=ctx.objects.find(o=>o.at===ctx.here&&["granary","mill"].includes(o.kind))
 if(shop?.approach)return ctx.play(await shop.approach())
}
if (ctx.food < 3 && ctx.acts.includes("load")) return ctx.play({title:"Replenish", act:"load"})
if (ctx.food < 2 && ctx.here!==ctx.home) return ctx.play({title:"Return for bread",step:ctx.next[ctx.home],speech:"We are low on bread."})
if(ctx.here!==ctx.state.destination)return ctx.play({
 ...await ctx.self.travelTo(ctx.state.destination),speech:"On to "+ctx.places[ctx.state.destination]+"."
})
const bell=ctx.objects.find(o=>o.kind==="bell")
if(bell?.at===ctx.here&&bell.approach)return ctx.play(await bell.approach())
if(bell?.use && ctx.fatigue<8)return ctx.play({...await bell.use(),volume:"shout",speech:ctx.state.call || "Ring the bell for "+ctx.name+"!"})
return ctx.wait()`
}
export const march = route()
export const captain =
  route(`const present=(await ctx.self.look()).filter(b=>b.scope==="local" && b.superior===ctx.id)
if(present.length && !ctx.state.briefed){
 ctx.state.briefed=true
 return ctx.play({...await ctx.self.travelTo(ctx.state.destination),command:ctx.sealed||"Meet me at "+ctx.places[ctx.state.destination],speech:"My watch, attend!"})
}`)
export const carrier =
  `if(ctx.motion)return ctx.wait()
if (ctx.sealed && ctx.state.lastOrder !== ctx.sealed) {
  ctx.state.lastOrder = ctx.sealed
  return ctx.wait()
}
if(ctx.here===ctx.home&&ctx.food<6&&ctx.stock){
 const shop=ctx.objects.find(o=>o.at===ctx.home&&o.kind==="granary")
 if(shop?.approach)return ctx.play(await shop.approach())
}
if (ctx.here === ctx.home && ctx.food < 6 && ctx.acts.includes("load"))
  return ctx.play({title:"Load cart",act:"load",speech:"Fresh loaves for the road."})
if (ctx.here === ctx.home) ctx.state.returning = false
if (ctx.here === ctx.objectiveSite || ctx.food < 3) ctx.state.returning = true
const goal = ctx.state.returning ? ctx.home : ctx.objectiveSite
const step = ctx.next[goal]
` +
  parcels +
  `ctx.state.trips=(ctx.state.trips??0)+1
return ctx.play({title:"Run dispatches",step,transfers:parcels,speech:"I carry the news."})`

export async function execute(body, ctx) {
  return (await pulse(body, ctx)).list ?? []
}
// A marshal chooses where the household gathers each watch and tells the captains in person.
export const marshal = `if(ctx.motion)return ctx.wait()
if(ctx.state.planned!==ctx.watch){
 ctx.state.site=await this.decide("muster","Where should our people gather this watch to win the bell?",
  Object.keys(ctx.roads),{bells:ctx.bells,watch:ctx.watch,voices:ctx.voices.slice(-4),beliefs:ctx.beliefs,memory:ctx.memory})
 ctx.state.planned=ctx.watch
 ctx.state.told=[]
}
const captains=(await this.look()).filter(b=>b.scope==="local"&&b.superior===ctx.id&&!ctx.state.told.includes(b.id))
if(captains.length){
 ctx.state.told.push(...captains.map(b=>b.id))
 return ctx.play({title:"Muster",command:"Gather at "+ctx.places[ctx.state.site]+".",speech:"Hear me."})
}
return ctx.wait()`
const own = (file) => {
  const code = readFileSync(new URL(file, import.meta.url), 'utf8')
  const start = code.indexOf('{', code.indexOf('export async function'))
  return code.slice(start + 1, code.lastIndexOf('}')).trim()
}
export const villager = own('behaviors/neighbour/routine.ts')
// A person's program as files: what the yard and the Why panel show.
export const programFiles = (a) => ({
  ...Object.fromEntries(
    Object.values(a.learned ?? {}).flatMap((book) => [
      ['library/' + book.id + '/' + (book.hook ?? 'moves') + '.ts', book.body],
      ['library/' + book.id + '/verse.md', book.verse],
    ]),
  ),
  ...(a.verse ? { 'verse.md': a.verse } : {}),
  ...Object.fromEntries(
    Object.entries(a.methods ?? {}).map(([name, body]) => [
      name + '.ts',
      'export async function ' + name + '(this:Actor,ctx:Turn){\nconst event=ctx.event\n' + body + '\n}',
    ]),
  ),
  'routine.ts': 'export async function routine(this:Actor,ctx:Turn){\n' + a.routine + '\n}',
  'turn.d.ts': contract,
})

// A retainer without a standing destination waits to hear from their leader.
export const retainer =
  `if (!ctx.sealed && !ctx.state.destination) {
  if(ctx.beat !== 3) return ctx.wait()
  return ctx.play({title:"Stand ready",act:"drill",speech:"Awaiting my captain’s word."})
}
` + march
