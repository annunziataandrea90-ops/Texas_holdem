import {rank,suit,deck,evaluate,straightHigh} from './evaluator.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const sig=x=>1/(1+Math.exp(-x));
export const COMBOS=deck().flatMap(a=>Array.from({length:51-a},(_,i)=>[a,a+i+1]));
export const PROFILE={Balanced:{loose:0,agg:0},Unknown:{loose:0,agg:0},NIT:{loose:-.11,agg:-.11},TAG:{loose:-.035,agg:.06},LAG:{loose:.10,agg:.18},'Calling Station':{loose:.16,agg:-.22},Maniac:{loose:.24,agg:.32}};
export function preStrength(a,b){
 const hi=Math.max(rank(a),rank(b)),lo=Math.min(rank(a),rank(b)),gap=hi-lo;
 if(!gap)return .63+hi*.03;
 return clamp(.12+hi*.037+lo*.018+(suit(a)===suit(b)?.09:0)+(gap===1?.06:gap===2?.025:0)-(gap>4?.04:0)+(hi===12?.08:0),.04,.98);
}
export function handStrength(cards,board){
 if(board.length<3)return preStrength(...cards);
 const v=evaluate([...cards,...board]),cat=v>>>20,primary=(v>>>16)&15;
 const sc=[0,0,0,0];for(const c of [...cards,...board])sc[suit(c)]++;
 let m=0;for(const c of [...cards,...board])m|=1<<rank(c);
 let draw=0;if(board.length<5){if(Math.max(...sc)===4)draw+=.12;let count=0;for(let r=0;r<13;r++)if(!(m&(1<<r))&&straightHigh(m|(1<<r))>=0)count++;if(straightHigh(m)<0)draw+=Math.min(.10,count*.04);}
 // Coarse strength proxy: distinguish board-only as far as the category allows.
 const boardRank=Math.max(...board.map(rank));
 let base=[.12,.42,.63,.75,.84,.91,.95,.98,.995][cat]+(primary/12-.5)*.09;
 if(cat===1&&primary>=boardRank)base+=.09;
 if(board.length===5&&v===evaluate(board))base-=.20;
 return clamp(base+draw,.02,.995);
}
function positionBonus(pos){return ({'BTN':.11,'BTN/SB':.11,'CO':.07,'HJ':.03,'LJ':.01,'SB':.015,'BB':.06,'UTG':-.055,'UTG+1':-.045,'MP':-.01})[pos]??0;}
function actionLikelihood(a,b,event,p,bb){
 const strength=handStrength([a,b],event.board??[]),prof=PROFILE[p.profile]??PROFILE.Unknown;
 const late=event.street===0?positionBonus(p.pos):0;
 const pressure=clamp(event.amount/Math.max(bb,event.pot),0,3);
 const short=event.street===0&&event.stack<=bb*10?.10:0;
 if(event.action==='raise')return clamp(.04+.88*sig((strength-(.72-late-prof.loose-prof.agg/2-short+pressure*.065))*11),.015,.98);
 if(event.action==='call')return clamp(.04+.9*sig((strength-(.45-late-prof.loose-short+pressure*.09))*10)*(1-.32*sig((strength-.88)*18)),.02,.98);
 if(event.action==='check')return clamp(.94-.60*sig((strength-(.63-prof.agg/2))*9),.12,.98);
 return 1;
}
export function buildRange(p,log,known,bb,uniform=false){
 const excluded=new Set(known),events=uniform?[]:log.filter(a=>a.seat===p.id&&['raise','call','check'].includes(a.action));
 let sum=0;const items=[];
 for(const cards of COMBOS){if(cards.some(c=>excluded.has(c)))continue;let w=1;
  for(const event of events)w*=actionLikelihood(...cards,event,p,bb);
  sum+=w;items.push({cards,w,total:sum});
 }
 return {items,sum};
}
export function sampleRange(range,used,rng){
 const items=range.items;
 for(let i=0;i<32;i++){const x=rng()*range.sum;let l=0,h=items.length-1;while(l<h){const m=(l+h)>>1;if(items[m].total<x)l=m+1;else h=m;}const c=items[l].cards;if(!used.has(c[0])&&!used.has(c[1]))return c;}
 let total=0;for(const x of items)if(!used.has(x.cards[0])&&!used.has(x.cards[1]))total+=x.w;
 let r=rng()*total;for(const x of items){if(used.has(x.cards[0])||used.has(x.cards[1]))continue;r-=x.w;if(r<=0)return x.cards;}throw Error('Range vuoto');
}
export function responseProbability(p,cards,board,price,pot,bb){
 const prof=PROFILE[p.profile]??PROFILE.Unknown;
 const pressure=price/Math.max(pot+price,bb),h=handStrength(cards,board);
 return clamp(sig((h-(.42+pressure*.65-prof.loose))*10),.015,.985);
}
export function rangeMatrix(range){
 const rows=Array.from({length:13},()=>Array(13).fill(0));
 for(const {cards:[a,b],w} of range.items){const x=12-Math.max(rank(a),rank(b)),y=12-Math.min(rank(a),rank(b));if(suit(a)===suit(b)||x===y)rows[x][y]+=w;else rows[y][x]+=w;}
 return rows.map(row=>row.map(w=>w/range.sum*100));
}
