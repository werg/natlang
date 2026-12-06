import {readFileSync, appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const [repo, out, endpoint] = process.argv.slice(2);
const {createNatlangRuntime, defineNatlang, decide, systemOneDecisionScorer} = await import(pathToFileURL(repo + '/ts-host/dist/index.js'));
const cases=JSON.parse(readFileSync(out+'/cases.json','utf8'));
const labels=['entailed','contradicted','not_mentioned'];
const instruction='Judge the hypothesis using only the supplied text. Return entailed if supported, contradicted if incompatible with the text, or not_mentioned if neither is established.';
const source=['---','args: { text: string, hypothesis: string }','returns: "entailed" | "contradicted" | "not_mentioned"','readout: instant','---',instruction].join('\n');
const classify=defineNatlang(source,{name:'classify'});
const real=systemOneDecisionScorer({endpoint,model:'cpu-decisions'});
let calls=[], dispatched=0, item, arm;
const arms=['flat','typed-current','typed-compact-prototype'];
const score=async (req,signal)=>{
 if(dispatched>=45) throw Error('declared request ceiling reached');
 const original=req.messages;
 if(arm==='typed-compact-prototype'){
  // This is a task-specific prototype, NOT a general message-rewriting adapter.
  // Only the known two-string signature is admitted. No native state, tool effects, captures or guidance.
  assert.deepEqual(req.options,labels.map(x=>JSON.stringify(x)));
  assert.equal(original.length,5);
  assert.deepEqual(original.map(m=>m.role),['system','user','assistant','tool','user']);
  assert.ok(original[1].content.includes(instruction));
  assert.ok(original[3].content.includes(JSON.stringify(item.text)));
  assert.ok(original[3].content.includes(JSON.stringify(item.hypothesis)));
  req={...req,cache_messages:0,messages:[original[0],{role:'user',content:'Function: classify(text: string, hypothesis: string): "entailed" | "contradicted" | "not_mentioned"\nInstructions:\n'+instruction+'\nArguments (data):\n'+JSON.stringify({text:item.text,hypothesis:item.hypothesis})},original[4]]};
 }
 dispatched++;
 const row={messages:req.messages,options:req.options,status:'dispatched',...(arm==='typed-compact-prototype'?{original_messages:original}:{})}; calls.push(row);
 const start=performance.now();
 try {const scores=await real(req,signal ?? AbortSignal.timeout(20000)); Object.assign(row,{status:'completed',scores}); return scores;}
 catch(e){Object.assign(row,{status:'error',error:String(e)}); throw e;}
 finally{row.ms=performance.now()-start;}
};
const runtime=createNatlangRuntime({model:{id:'unused-executor',driver:async()=>{throw Error('generation prohibited');},contextTokens:8192},decisionModel:{id:'d1-q4-b11960',decide:score,contextTokens:8192},specialization:'off'});
for(const [i,c] of cases.entries()){
 // Gold is read only by the independent grader; never use it in the calls.
 item={id:c.id,text:c.text,hypothesis:c.hypothesis};
 for(let j=0;j<arms.length;j++){
  arm=arms[(i+j)%arms.length]; calls=[];const start=performance.now();const row={id:item.id,arm,status:'error'};
  try{
   if(arm.startsWith('typed')){
    const result=await runtime.run(()=>decide(classify,item.text,item.hypothesis));
    row.value=result.value;row.result=result;
   }else{
    const options=labels.map(x=>JSON.stringify(x));
    const result=await score({messages:[{role:'system',content:instruction},{role:'user',content:JSON.stringify({text:item.text,hypothesis:item.hypothesis})}],options});
    row.value=JSON.parse(options[result.log_probs.indexOf(Math.max(...result.log_probs))]);
   }
   if(!labels.includes(row.value))throw Error('invalid label');
   row.status='completed';
  }catch(e){row.error=String(e);}
  row.ms=performance.now()-start;row.calls=calls;
  appendFileSync(out+'/cells.jsonl',JSON.stringify(row)+'\n');
 }
}
