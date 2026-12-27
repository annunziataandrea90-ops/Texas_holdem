// Independent Chip Model for small payout tables, no future skill/blind effects.
export function icm(stacks,payouts){
 if(stacks.length>9||stacks.some(x=>!Number.isFinite(x)||x<=0)||payouts.length>stacks.length||payouts.some(x=>!Number.isFinite(x)||x<0))throw Error('ICM: 2–9 stack positivi e premi non negativi');
 const n=stacks.length,ev=Array(n).fill(0);
 function visit(ids,prob,place){if(place>=payouts.length||payouts[place]===0&&payouts.slice(place).every(x=>x===0))return;const total=ids.reduce((a,i)=>a+stacks[i],0);for(const i of ids){const pr=prob*stacks[i]/total;ev[i]+=pr*payouts[place];visit(ids.filter(j=>j!==i),pr,place+1);}}
 visit(stacks.map((_,i)=>i),1,0);return ev;
}
