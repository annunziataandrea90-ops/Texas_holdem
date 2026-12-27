import {createSimulation} from './analysis.js';
let token=0;
self.onmessage=({data})=>{
 if(data.type==='cancel'){token++;return;}
 const id=++token,{state,options={},requestId}=data;
 try{
  const sim=createSimulation(state,options),max=options.iterations??25000;let done=0;const exact=sim.exactRiver();
  function tick(){
   if(id!==token)return;
   try{const size=Math.min(done===0?2000:2500,max-done);sim.batch(size);done+=size;
    const sample=sim.result();const result={...sample,...exact};const target=max>=100000?.0035:max>=25000?.007:0;
    const evStable=sample.evs.every(e=>e.ci<=Math.max(state.bb*.25, sample.pot*.01));
    const final=done>=max||(done>=5000&&target>0&&sample.ci<=target&&evStable);
    if(done===2000||final||done%10000<2500)self.postMessage({requestId,result,final});
    if(!final)setTimeout(tick,0);
   }catch(e){self.postMessage({requestId,error:e.message});}
  }
  tick();
 }catch(e){self.postMessage({requestId,error:e.message});}
};
