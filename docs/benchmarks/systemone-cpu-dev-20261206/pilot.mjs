import {readFileSync, appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const [repo, out, endpoint] = process.argv.slice(2);
const {createNatlangRuntime, defineNatlang, decide, systemOneDecisionScorer} = await import(pathToFileURL(repo + '/ts-host/dist/index.js'));
const cases=JSON.parse(readFileSync(out+'/cases.json','utf8'));
const labels=['entailed','contradicted','not_mentioned'];
const instruction='Judge the hypothesis using only the supplied text. Return entailed if supported, contradicted if incompatible with the text, or not_mentioned if neither is established.';
const source=['---','args: { text: string, hypothesis: string }','returns: "entailed" | "contradicted" | "not_mentioned"','readout: instant','---',instruction].join('\n');
const classify=defineNatlang(source,{name:'classify'});
const real=systemOneDecisionScorer({endpoint,model:'cpu-decisions'});
let calls=[], dispatched=0;
const scorer=async (req,signal)=>{
 if(dispatched>=48) throw Error('declared request ceiling reached');
 dispatched++;
 const row={messages:req.messages,options:req.options,status:'dispatched'}; calls.push(row);
 const start=performance.now();
 try {const scores=await real(req,signal ?? AbortSignal.timeout(15000)); Object.assign(row,{status:'completed',scores}); return scores;}
 catch(e){Object.assign(row,{status:'error',error:String(e)}); throw e;}
 finally{row.ms=performance.now()-start;}
};
const runtime=createNatlangRuntime({model:{id:'unused-executor',driver:async()=>{throw Error('generation prohibited');},contextTokens:8192},decisionModel:{id:'d1-q4-b11960',decide:scorer,contextTokens:8192},specialization:'off'});
for(const item of cases){
 const {id,text,hypothesis}=item;
 for(const arm of ['flat','natlang','flat-reversed','flat-unquoted']){
  calls=[];const start=performance.now();const row={id,arm,status:'error'};
  try{
   if(arm==='natlang'){
    const result=await runtime.run(()=>decide(classify,text,hypothesis));
    row.value=result.value;
    row.result=result;
   }else{
    const options=(arm==='flat-reversed'?[...labels].reverse():labels).map(x=>arm==='flat-unquoted'?x:JSON.stringify(x));
    const result=await scorer({messages:[{role:'system',content:instruction},{role:'user',content:JSON.stringify({text,hypothesis})}],options});
    const best=result.log_probs.indexOf(Math.max(...result.log_probs));
    row.value=arm==='flat-unquoted'?options[best]:JSON.parse(options[best]);
   }
   if(!labels.includes(row.value))throw Error('invalid label');
   row.status='completed';
  }catch(e){row.error=String(e);}
  row.ms=performance.now()-start;row.calls=calls;
  appendFileSync(out+'/cells.jsonl',JSON.stringify(row)+'\n');
 }
}
