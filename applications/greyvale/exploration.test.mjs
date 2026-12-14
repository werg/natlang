import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, scene } from './world.mjs'
import { act, advance, envision, field } from './adventure.mjs'
import { transfer } from './possessions.mjs'
import { frontierTier, kinds } from './minds.mjs'
import { point, gap, centers, route, landmarks, clear, distanceAlong } from './public/paths.mjs'

test('a trail goes over the bridge, with short unobstructed legs and no diagonal shortcuts through houses',()=>{
 const buildings=landmarks(fresh().fixtures)
 for(const goal of Object.values(centers)){
 const path=route(centers.keep,goal,buildings)
 assert.deepEqual(path.at(-1),goal)
 let p=centers.keep
 for(const q of path){
 const n=Math.ceil(gap(p,q)*4)
 for(let i=1;i<=n;i++)assert(clear({x:p.x+(q.x-p.x)*(i/n),z:p.z+(q.z-p.z)*(i/n)},buildings))
 p=q
 }
 assert(distanceAlong(centers.keep,path)>=gap(centers.keep,goal)-.01)
 }
})
test('pointing at ground uses actual steps, supports interruption and rejects invalid points',async()=>{
 const s=fresh(),a=s.player,from=point(a)
 for(const destination of [{x:NaN,z:22},{x:273,z:250},{id:'missing'},{}])
 await assert.rejects(advance(s,{destination}))
 await advance(s,{destination:{x:120,z:212},seconds:.2})
 assert(gap(from,point(a))<=1.21)
 assert(field(s).trail.length)
 await advance(s,{dx:-1,seconds:.2})
 assert.deepEqual(field(s).trail,[])
 assert.deepEqual(s.journey.plan,[])
 await advance(s,{destination:{id:'east'},seconds:.2})
 for(let i=0;i<500&&s.journey.plan.length;i++)await advance(s,{seconds:.24})
 assert(gap(point(a),centers.east)<.66)
 assert(a.fatigue>0)
})
test('a wayside book can change hands once, a private pin reveals no remote contents',async()=>{
 const s=fresh(),a=s.player,b=s.units[0]
 await act(s,{op:'mark',name:'Wren nest'})
 await assert.rejects(act(s,{op:'mark',name:'wren NEST'}))
 const pin=field(s).waymarks[0]
 const book=a.pack[0]
 await act(s,{op:'put',item:book.id})
 const ref=field(s).nearbyItems[0]
 assert.equal(ref.id,book.id)
 assert.equal(ref.body,undefined)
 b.place={...a.place}
 b.inside='keep-granary'
 assert.deepEqual(scene(s,b).nearbyItems,[])
 delete b.inside
 assert.equal(scene(s,b).nearbyItems[0].scope,'local')
 assert(!JSON.stringify(scene(s,b)).includes('Wren nest'))
 a.place={x:22,y:50}
 assert.deepEqual(field(s).nearbyItems,[])
 const take={method:'take',id:ref.id,version:ref.version}
 assert.equal(transfer(s,a,take),undefined)
 assert.equal(transfer(s,b,take),book)
 assert.equal(transfer(s,b,take),undefined)
 assert(!s.caches.some(o=>gap(o,pin)<=2))
 await advance(s,{destination:{id:pin.id},seconds:.2})
 for(let i=0;i<60&&s.journey.plan.length;i++)await advance(s,{seconds:.2})
 assert(gap(point(a),pin)<.66)
 assert.deepEqual(field(s).nearbyItems,[])
 await act(s,{op:'forget',id:pin.id})
 await assert.rejects(advance(s,{destination:{id:pin.id}}))
})
test('typed Animus can name a place, address a person, commission a report and return to a named pin',async()=>{
 const s=fresh()
 const answers=[{op:'mark',name:'Swallow Hill'},{op:'say',text:'Good morning',id:'mira'},{op:'write',text:'Please report on the mill.',request:'mill'}]
 const tier=frontierTier(async body=>{
 const messages=JSON.stringify(body.messages)
 assert(messages.includes('Mira Vale'))
 assert(!messages.includes('Marshal Vey'))
 return {choices:[{finish_reason:'stop',message:{content:JSON.stringify({reply:'As you wish.',steps:answers})}}]}
 })
 try{
 const ask=words=>envision(s,words,input=>kinds.plan(tier,input))
 const plan=await ask('Mark this hill, greet Mira and write a request for news of the mill.')
 for(const p of plan.plan)await act(s,p)
 assert.equal(s.mira.heard.at(-1).direct,true)
 assert.equal(s.player.pack.at(-1).request.site,'mill')
 answers.splice(0,answers.length,{op:'go',id:field(s).waymarks[0].id})
 assert.deepEqual((await ask('Walk back to Swallow Hill.')).plan,answers)
 }finally{await tier.runtime.close()}
})

import { absorb } from './replies.mjs'
test('Mira can speak and follow without drafting a charter and a failed commit preserves her answer',async()=>{
 const s=fresh()
 const job=await act(s,{op:'say',text:'Will you walk with me?',id:'mira'})
 const answer={words:'I shall go with you.',memory:'I gave my word.',company:'follow'}
 const pending=new Map([['mira',{job,answer}]])
 const before=structuredClone(s.chat)
 absorb(structuredClone(s),pending)
 assert.equal(pending.size,1)
 const replies=absorb(s,pending)
 assert.equal(s.mira.motion.person,s.player.id)
 assert.deepEqual(s.chat,before)
 assert.equal(replies.waiting('mira'),false)
 replies.published()
 assert.equal(pending.size,0)
 const chat=[{text:'At council.'}]
 pending.set('mira',{answer:{chat,draft:{proposal:'advice'}}})
 const council=absorb(s,pending)
 pending.set('mira',{job})
 council.published()
 assert.equal(pending.size,1)
 assert.equal(s.chat,chat)
})

import { shrines } from './public/paths.mjs'
import { learn,validateBook } from './books.mjs'
import { queue } from './actors.mjs'
import { tick,embody } from './world.mjs'
test('shrines reveal one physical book on arrival and revisiting a saved campaign never replenishes it',async()=>{
 const s=fresh()
 for(const shrine of shrines){
   assert(!JSON.stringify(field(s)).includes('shrine-'+shrine.id))
   await advance(s,{destination:{id:shrine.id},seconds:.2})
   for(let i=0;i<800&&s.journey.plan.length;i++)await advance(s,{seconds:.24})
   const [ref]=field(s).nearbyItems
   assert.equal(ref.id,'shrine-'+shrine.id)
   await act(s,{op:'take',item:ref.id,version:ref.version})
   validateBook(s.player.pack.at(-1))
   embody(s)
   assert.deepEqual(field(s).nearbyItems,[])
 }
})
test('a reader of The Second Tongue chooses how to record testimony from their own hearing',async()=>{
 const s=fresh(),actor=s.units[0],book=s.caches[0].pack[0]
 learn(actor,book)
 actor.routine='return ctx.wait()'
 const voice={direct:true,understood:true,speaker:'Pip',text:'I heard that the mill ran dry.'}
 queue(s,actor,'onHear',{voice:{...voice,understood:false,text:''}})
 await tick(s)
 assert(!actor.events.some(e=>e.pending?.input.rule===book.verse))
 queue(s,actor,'onHear',{voice})
 await tick(s)
 const task=actor.events.find(e=>e.pending?.input.rule===book.verse)
 assert.deepEqual(task.pending.input.evidence,voice)
 await tick(s,new Map([[task.pending.key,'hearsay']]))
 assert(!actor.fault)
})
