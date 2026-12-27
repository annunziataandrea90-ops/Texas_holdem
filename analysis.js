import {deck,evaluate,seeded,shuffle,rank,suit,categoryNames,straightHigh,validateCards} from './evaluator.js';
import {legal,pot,sidePots} from './engine.js';
import {buildRange,sampleRange,responseProbability,rangeMatrix} from './ranges.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function boardAnalysis(hole,board){
 if(board.length<3)return {label:'Pre-flop',texture:'',outs:[],draws:[]};
 const all=[...hole,...board],sc=[0,0,0,0],bs=[0,0,0,0],rc=Array(13).fill(0);let mask=0;
 for(const c of all){sc[suit(c)]++;mask|=1<<rank(c);}
 for(const c of board){bs[suit(c)]++;rc[rank(c)]++;}
 const value=evaluate(all),cat=value>>>20;
 const texture=[['Rainbow','Two-tone','Monotone'][Math.min(2,Math.max(...bs)-1)],rc.some(x=>x>=2)?'Accoppiato':'Non accoppiato',rc.filter(Boolean).length>2&&board.some(a=>board.some(b=>a!==b&&Math.abs(rank(a)-rank(b))<=2))?'Connesso':'Poco connesso'];
 if(board.length>3)texture[0]=Math.max(...bs)+' carte dello stesso seme (max)';
 const remaining=deck().filter(c=>!all.includes(c)),flush=[],straight=[],draws=[];
 if(board.length<5){
  const curStraight=straightHigh(mask);
  for(const c of remaining){if(sc[suit(c)]===4&&cat<5)flush.push(c);if(curStraight<0&&straightHigh(mask|(1<<rank(c)))>=0)straight.push(c);}
  if(flush.length)draws.push('Progetto colore');
  if(straight.length)draws.push(straight.length>=8?'Progetto scala (8+ carte nominali)':'Progetto scala interno / ridotto');
 }
 const outs=[...new Set([...flush,...straight])],n=remaining.length;
 const nextProbability=n?outs.length/n:0;
 const byRiver=board.length===3&&n>1?1-(n-outs.length)/n*(n-outs.length-1)/(n-1):nextProbability;
 return {label:categoryNames[cat],texture:texture.join(' · '),outs,draws,nextProbability,byRiver};
}
export function candidates(s){
 const l=legal(s,s.hero);if(!l)return [];
 const p=s.players[s.hero],P=pot(s),result=[{action:'fold',target:0,label:'Fold',cost:0}];
 if(l.check)result.push({action:'check',target:p.bet,label:'Check',cost:0});
 else result.push({action:'call',target:p.bet+l.call,label:'Call',cost:l.call});
 if(l.canRaise){
  const proposed=[l.min,s.currentBet+Math.round((P+l.call)*.33),s.currentBet+Math.round((P+l.call)*.66),s.currentBet+P+l.call,l.max];
  const sizes=[...new Set(proposed.map(x=>Math.min(l.max,Math.max(l.min,x))))].sort((a,b)=>a-b);
  for(const target of sizes)result.push({action:'raise',target,label:target===l.max?'All-in':s.currentBet?'Raise a '+target:'Bet '+target,cost:target-p.bet});
 }
 return result;
}
// Compute hero's actual fraction of each layer of a pot, including uncalled refunds.
export function payout(players,scores,hero,{rake=0,rakeCap=0,button=0}={}){
 const pots=sidePots(players);let paid=0;
 const taxable=pots.filter(x=>!x.refund).reduce((a,p)=>a+p.amount,0);let fees=Math.max(0,Math.min(Math.floor(taxable*rake),rakeCap));
 for(const p of pots){
  if(p.refund){if(p.contributors[0]===hero)paid+=p.amount;continue;}
  const fee=Math.min(fees,p.amount);fees-=fee;const net=p.amount-fee;
  if(!p.eligible.includes(hero))continue;
  const best=Math.max(...p.eligible.map(i=>scores[i]??-Infinity));
  if(scores[hero]!==best)continue;
  const winners=p.eligible.filter(i=>scores[i]===best).sort((a,b)=>((a-button-1+players.length)%players.length)-((b-button-1+players.length)%players.length));
  paid+=Math.floor(net/winners.length)+(winners.indexOf(hero)<net%winners.length?1:0);
 }
 return paid;
}
export function createSimulation(s,{seed=42,uniform=false}={}){
 const hero=s.hero,heroCards=s.holes[hero],board=[...s.board],live=s.players.filter(p=>!p.folded),opp=live.filter(p=>p.id!==hero);
 if(heroCards.length!==2)throw Error('Inserisci le due carte Hero');
 if(s.players[hero].folded)throw Error('Hero ha foldato');
 const known=[...board,...s.holes.flat()];validateCards(known);
 const rng=seeded(seed),ranges=new Map();
 for(const p of opp)if(!s.holes[p.id].length)ranges.set(p.id,buildRange(p,s.log,known,s.bb,uniform));
 const cand=candidates(s),agg=cand.map(c=>({...c,ev:0,ev2:0,foldAll:0})),P=pot(s);
 const heroP=s.players[hero],currentPlayers=s.players.map(p=>({id:p.id,total:p.total,folded:p.folded}));
 const ec=legal(s,hero)?.call??0;
 // Amount already committed in layers Hero could reach by calling, excluding higher side pots.
 const eligiblePot=s.players.reduce((a,p)=>a+Math.min(p.total,heroP.total+ec),0);
 let n=0,w=0,t=0,sum=0,sum2=0,shareSum=0;
 // One-step, checkdown model: opponents match current target if willing and able.
 function runOne(fixed=null){
  const used=new Set(known),holes=s.holes.map(h=>[...h]);const order=shuffle([...opp],rng);
  for(const p of order){if(holes[p.id].length)continue;const cards=fixed?.[p.id]??sampleRange(ranges.get(p.id),used,rng);holes[p.id]=cards;cards.forEach(c=>used.add(c));}
  const runout=[...board];const remaining=deck().filter(c=>!used.has(c));
  while(runout.length<5){const j=Math.floor(rng()*remaining.length);runout.push(remaining[j]);const last=remaining.pop();if(j<remaining.length)remaining[j]=last; }
  const scores=Object.fromEntries(live.map(p=>[p.id,evaluate([...holes[p.id],...runout])]));
  const best=Math.max(...live.map(p=>scores[p.id]));let eq=0;
  if(scores[hero]===best){const k=live.filter(p=>scores[p.id]===best).length;eq=1/k;if(k===1)w++;else t++;}
  sum+=eq;sum2+=eq*eq;n++;
  // Raw weighted share of already committed pot (not a probability).
  if(P)shareSum+=payout(currentPlayers,scores,hero,{button:s.button})/P;
  const roll=Object.fromEntries(opp.map(p=>[p.id,rng()]));
  for(const c of agg){
   if(c.action==='fold')continue;
   const players=currentPlayers.map(p=>({...p}));
   players[hero].total+=c.cost;
   let allFold=true;
   for(const p of opp){if(p.stack===0){allFold=false;continue;}
    const target=c.action==='raise'?c.target:s.currentBet;
    const cost=Math.min(p.stack,Math.max(0,target-p.bet));
    if(c.action==='raise'&&cost>0&&roll[p.id]>responseProbability(p,holes[p.id],board,cost,P+c.cost,s.bb)){players[p.id].folded=true;}
    else {allFold=false;players[p.id].total+=cost;}
   }
   const v=payout(players,scores,hero,{rake:s.mode==='cash'&&(board.length>=3||!allFold)?s.rake:0,rakeCap:s.rakeCap,button:s.button})-c.cost;
   c.ev+=v;c.ev2+=v*v;if(allFold)c.foldAll++;
  }
 }
 function batch(count){for(let i=0;i<count;i++)runOne();}
 function result(exact=false){
  const mean=sum/n,variance=Math.max(0,sum2/n-mean*mean),ci=exact?0:1.96*Math.sqrt(variance/n);
  const evs=agg.map(c=>{const ev=c.ev/n;return {action:c.action,target:c.target,label:c.label,cost:c.cost,ev,ci:1.96*Math.sqrt(Math.max(0,c.ev2/n-ev*ev)/n),foldAll:c.foldAll/n};}).sort((a,b)=>b.ev-a.ev);
  return {n,win:w/n,tie:t/n,equity:mean,ci,sideShare:shareSum/n,pot:P,toCall:ec,potOdds:ec/(eligiblePot+ec||1),rawPotOdds:ec/(P+ec||1),eligiblePot,evs,exact,board:boardAnalysis(heroCards,board),ranges:[...ranges].map(([id,r])=>({id,matrix:rangeMatrix(r)})),effectiveStack:opp.length?Math.min(heroP.stack,Math.max(...opp.map(p=>p.stack))):0,spr:opp.length?Math.min(heroP.stack,Math.max(...opp.map(p=>p.stack)))/Math.max(1,P):0};
 }
 // Exact heads-up river equity over the chosen weighted range; EV still approximate.
 function exactRiver(){
  if(board.length!==5||opp.length!==1)return null;
  let wins=0,ties=0,N=0;const hs=evaluate([...heroCards,...board]);
  const items=s.holes[opp[0].id].length?[{cards:s.holes[opp[0].id],w:1}]:ranges.get(opp[0].id).items;
  let mass=0;for(const {cards:h,w} of items){const os=evaluate([...h,...board]);N++;mass+=w;if(hs>os)wins+=w;else if(hs===os)ties+=w;}
  return {win:wins/mass,tie:ties/mass,equity:(wins+ties/2)/mass,exact:true,ci:0,exactN:N};
 }
 return {batch,result,exactRiver};
}
export function simulate(s,opts={}){const sim=createSimulation(s,opts);sim.batch(opts.iterations??5000);return {...sim.result(),...sim.exactRiver()};}
