import { getQuickJS } from 'quickjs-emscripten'
import ts from 'typescript'

export const manual = `Write tactics as a TypeScript function BODY returning an array of extra possible moves. For an array, the actor chooses among them and standard moves using NatLang. ctx is local JSON: id, here, home, people (always 1), morale, food, skill, watch, foes, sealed (your latest order), letters (array of {from,text}), memory, steps (legal destinations including here), acts (legal stationary actions), roads (location id -> space separated neighbor ids), visible (array of {id,name,side,rank,superior,people,food?}), side, voices (array of {speaker,side,text,watch}), receipts (array of carried reports), superior (id), state (your private object). No imports or effects. Use array methods. Each result: {title:string, step?:location id, act?:'rest'|'load'|'drill'|'claim'|'recruit', speech?:string heard here, transfers?:[{to:present allied id, food:nonnegative integer, text:private letter, dispatch?:boolean to pass reports}], state?:object replacing private state, device?:string new TypeScript device expression, lesson?:string new personal rule}. Transfers before travel must leave one food, capacity 10. Movement uses your action. Maximum one transfer per ally. Empty array is valid. Write plain source without markdown.`
export const provision = `const peers = ctx.visible.filter(b => b.id !== ctx.id && b.side === ctx.side)
const hungry = peers.filter(b => b.food < 4)
const need = hungry.reduce((n, b) => n + 4 - b.food, 0)
const spare = Math.max(0, ctx.food - 2)
const parcels = hungry.map(b => ({
  to: b.id, food: Math.floor((4 - b.food) * Math.min(1, spare / need)),
  text: ctx.sealed || "Rations from the baggage train"
}))
return parcels.length ? [{
  title: "Share bread in proportion to need",
  transfers: parcels, speech: "Two for the road. The rest for the hungry.",
  state: { trips: (ctx.state.trips ?? 0) + 1 },
  lesson: "Remember the people who depend on the cart."
}] : []`
// A guest VM has no host bindings, file access, timers or network. A broken actor
// must not exhaust the server or wedge the campaign while its draft is tested.
export async function pulse(body, ctx) {
  const built = ts.transpileModule('function moves(ctx:any){\n' + body + '\n}', {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  })
  if (built.diagnostics?.length) throw Error('Charter syntax · ' + built.diagnostics[0].messageText)
  const vm = await getQuickJS(),
    rt = vm.newRuntime()
  rt.setMemoryLimit(12 * 1024 * 1024)
  let ticks = 0
  rt.setInterruptHandler(() => ++ticks > 200)
  const sandbox = rt.newContext()
  try {
    const packet = sandbox.evalCode(`"use strict"; Date = undefined; Math.random = undefined;
      ${built.outputText}
      const observation = ${JSON.stringify(ctx)}
      observation.play = plan => ({kind:"play",plan})
      observation.wait = () => ({kind:"wait"})
      observation.ask = (key,question,options,evidence) => ({kind:"ask",key,question,options,evidence})
      JSON.stringify({result:moves(observation), state:observation.state})
    `)
    const obj = packet.error ?? packet.value
    const raw = sandbox.dump(obj)
    obj.dispose()
    if (packet.error) throw Error('Charter · ' + raw.message)
    if (typeof raw !== 'string' || raw.length > 65536) throw Error('Return a compact array of moves.')
    const { result, state } = JSON.parse(raw)
    if (Array.isArray(result)) return { kind: 'offer', list: result, state }
    if (result?.kind === 'play') return { kind: 'play', list: [result.plan], state }
    if (result?.kind === 'wait') return { kind: 'wait', state }
    if (
      result?.kind === 'ask' &&
      typeof result.key === 'string' &&
      typeof result.question === 'string' &&
      Array.isArray(result.options) &&
      result.options.length >= 2 &&
      result.options.every((o) => typeof o === 'string' && o.trim())
    )
      return { ...result, state }
    throw Error('Return a list of moves, ctx.play, ctx.wait or ctx.ask with at least two choices.')
  } finally {
    sandbox.dispose()
    rt.dispose()
  }
}

// A person can act, listen or ask the model. Its next invocation
// sees a fresh observation and the answer even if the answer arrived after dusk.
export const loopManual = `You write the individual’s recurring TypeScript BODY. It is called on each beat until it acts. Four beats per watch. ctx.beat is 0..3. ctx.next[destination] is the next adjacent id on a shortest path. Mutate ctx.state to retain private variables. For immediate action use return ctx.play({title:"Return",step:ctx.next[ctx.home]}). For a real private NatLang question use return ctx.ask("trust","Should I believe this report?",["verify","accept"],ctx.voices). A later beat, after the model returns, has ctx.answer = {key:"trust", value:"accept"} and fresh surroundings. Read ctx.answer?.key before asking. Use return ctx.wait() to listen one beat. Returning an array asks a model to choose among your suggestions and normal actions, costing actual response time. Prefer fast deterministic routines once a decision has been made. Provide a response to new sealed orders. One physical action per watch. Provide a speaking line in the speech field. No forced consultation on clear cases.`
export const march = `// A standing intent persists, but a new order or disputed report changes the question.
if (ctx.answer?.key === "duty") {
  ctx.state.destination = ctx.answer.value
  ctx.state.lastOrder = ctx.sealed
}
if (ctx.state.lastOrder !== ctx.sealed || !ctx.state.destination) {
  return ctx.ask("duty", "Which destination fulfills my sealed order or usual duty? The bell is at bridge.",
    Object.keys(ctx.roads), {order:ctx.sealed, letters:ctx.letters})
}
if (ctx.foes && ctx.voices.length && ctx.answer?.key !== "rumour" && !ctx.state.heard) {
  ctx.state.heard = true
  return ctx.ask("rumour", "Do these voices warrant caution?", ["hold","press"], ctx.voices)
}
if (ctx.answer?.value === "hold") return ctx.play({title:"Stay to listen", speech:"I want another witness."})
if (ctx.food < 3 && ctx.acts.includes("load")) return ctx.play({title:"Replenish", act:"load"})
if (ctx.food < 2) return ctx.play({title:"Return for bread",step:ctx.next[ctx.home],speech:"We are low on bread."})
if (ctx.here !== ctx.state.destination) return ctx.play({
  title:"Follow orders", step:ctx.next[ctx.state.destination], speech:ctx.sealed || "We march to " + ctx.state.destination + "."
})
if (ctx.here === "bridge" && ctx.fatigue < 8) return ctx.play({
  title:"Contest the crossing", act:"claim", speech:"Ring the bell for " + ctx.name + "!"
})
return []`
export const carrier =
  `if (ctx.sealed && ctx.state.lastOrder !== ctx.sealed) {
  ctx.state.lastOrder = ctx.sealed
  return []
}
if (ctx.here === ctx.home && ctx.food < 6 && ctx.acts.includes("load"))
  return ctx.play({title:"Load cart",act:"load",speech:"Fresh loaves for the road."})
if (ctx.here === ctx.home) ctx.state.returning = false
if (ctx.here === "bridge" || ctx.food < 3) ctx.state.returning = true
const goal = ctx.state.returning ? ctx.home : "bridge"
const step = ctx.next[goal]
` +
  provision
    .replace('return parcels.length ? [{', 'return parcels.length ? ctx.play({ step,')
    .replace('state: { trips:', 'state: { ...ctx.state, trips:')
    .replace(
      '}] : []',
      '}) : ctx.play({title:"Run dispatches",step,speech:ctx.sealed || "I carry the news."})',
    )

export async function execute(body, ctx) {
  return (await pulse(body, ctx)).list ?? []
}

// A retainer without a standing destination waits to hear from their leader.
export const retainer =
  `if (!ctx.sealed && !ctx.state.destination) {
  if(ctx.beat !== 3) return ctx.wait()
  return ctx.play({title:"Stand ready",act:"drill",speech:"Awaiting my captain’s word."})
}
` + march
export const captain = march.replace(
  'if (ctx.foes',
  `const present = ctx.visible.filter(b => b.superior === ctx.id)
if (present.length && !ctx.state.briefed) {
  ctx.state.briefed = true
  return ctx.play({title:"Give the watchword", command:ctx.sealed || "Meet me at " + ctx.state.destination,
    step:ctx.next[ctx.state.destination], speech:"My watch, attend!"})
}
if (ctx.foes`,
)
