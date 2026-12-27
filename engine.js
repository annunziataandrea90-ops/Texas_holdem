import {evaluate,validateCards,deck,shuffle} from './evaluator.js';
export const STREETS=['Pre-flop','Flop','Turn','River'];
export const BOARD_COUNT=[0,3,4,5];
export const POS={2:['BTN/SB','BB'],3:['BTN','SB','BB'],4:['BTN','SB','BB','CO'],5:['BTN','SB','BB','UTG','CO'],6:['BTN','SB','BB','UTG','HJ','CO'],7:['BTN','SB','BB','UTG','LJ','HJ','CO'],8:['BTN','SB','BB','UTG','UTG+1','LJ','HJ','CO'],9:['BTN','SB','BB','UTG','UTG+1','MP','LJ','HJ','CO']};
export const profiles=['Balanced','NIT','TAG','LAG','Calling Station','Maniac','Unknown'];
export function position(n,seat,button=0){return POS[n][(seat-button+n)%n];}
export const clone=x=>JSON.parse(JSON.stringify(x));
export const active=p=>!p.folded;
export const actionable=p=>!p.folded&&p.stack>0;
export const pot=s=>s.players.reduce((a,p)=>a+p.total,0);
const amount=x=>Number.isSafeInteger(x)&&x>=0;
function pay(p,v,street=true){if(!amount(v)||v>p.stack)throw Error('Importo non valido');p.stack-=v;p.total+=v;if(street)p.bet+=v;}
function next(s,after,filter){for(let i=1;i<=s.players.length;i++){const j=(after+i)%s.players.length;if(filter(s.players[j]))return j;}return null;}
function refundUncalled(s){const sorted=[...s.players].sort((a,b)=>b.total-a.total);const [a,b]=sorted;if(a.total>b.total){const v=a.total-b.total;a.total-=v;a.stack+=v;a.bet=Math.max(0,a.bet-v);s.log.push({street:s.street,seat:a.id,action:'refund',amount:v});} }
export function makeHand(cfg={}){
 const n=cfg.n??6,bb=cfg.bb??20,sb=cfg.sb??Math.floor(bb/2),ante=cfg.ante??0,button=cfg.button??0,hero=cfg.hero??0;
 if(!POS[n]||!amount(bb)||bb<1||!amount(sb)||sb>bb||!amount(ante)||!Number.isInteger(button)||button<0||button>=n||!Number.isInteger(hero)||hero<0||hero>=n)throw Error('Configurazione non valida');
 const stacks=cfg.stacks??Array(n).fill(bb*100);if(stacks.length!==n||stacks.some(x=>!amount(x)||x===0)||!Number.isSafeInteger(stacks.reduce((a,b)=>a+b,0)))throw Error('Stack non validi');
 const s={version:2,n,bb,sb,ante,button,hero,mode:cfg.mode??'cash',rake:cfg.rake??0,rakeCap:cfg.rakeCap??0,street:0,board:[],holes:Array.from({length:n},()=>[]),players:stacks.map((stack,id)=>({id,pos:position(n,id,button),initial:stack,stack,total:0,bet:0,folded:false,actedAt:null,profile:profiles.includes(cfg.profiles?.[id])?cfg.profiles[id]:'Unknown',last:'Attesa'})),currentBet:bb,lastRaise:bb,actor:null,phase:'betting',log:[],result:null};
 const sbSeat=n===2?button:(button+1)%n,bbSeat=(sbSeat+1)%n;
 for(const p of s.players)pay(p,Math.min(p.stack,ante),false);
 for(const [id,v] of [[sbSeat,sb],[bbSeat,bb]]){const p=s.players[id];pay(p,Math.min(p.stack,v));p.last=id===sbSeat?'SB':'BB';}
 progress(s,bbSeat);return s;
}
export function legal(s,id=s.actor){
 const p=s.players[id];if(s.phase!=='betting'||id!==s.actor||!p||!actionable(p))return null;
 const call=Math.min(p.stack,Math.max(0,s.currentBet-p.bet)),max=p.bet+p.stack;
 const reopens=p.actedAt===null||s.currentBet-p.actedAt>=s.lastRaise;
 const other=s.players.some(q=>q.id!==id&&actionable(q));
 const min=s.currentBet===0?s.bb:s.currentBet+s.lastRaise;
 return {fold:true,check:call===0,call,canRaise:other&&reopens&&max>s.currentBet,min,max,allIn:max<=s.currentBet||(other&&reopens&&max>s.currentBet),shortOnly:max<min};
}
function pending(s,p){return actionable(p)&&(p.bet<s.currentBet||p.actedAt===null);}
function progress(s,after){
 const live=s.players.filter(active);
 if(live.length===1){refundUncalled(s);s.phase='finished';s.actor=null;s.result=settle(s);return;}
 const able=live.filter(actionable);
 if(able.length<2){
   const lone=able[0];const owed=lone?Math.max(0,Math.max(...live.filter(p=>p.id!==lone.id).map(p=>p.bet))-lone.bet):0;
   if(lone&&owed>0){s.currentBet=Math.max(...live.filter(p=>p.id!==lone.id).map(p=>p.bet));s.actor=lone.id;return;}
   refundUncalled(s);s.phase=s.street===3?'showdown':'board';s.actor=null;return;
 }
 s.actor=next(s,after,p=>pending(s,p));
 if(s.actor===null){refundUncalled(s);s.phase=s.street===3?'showdown':'board';}
}
export function act(s,id,action,target=0){
 const l=legal(s,id);if(!l)throw Error('Non è il turno del giocatore');
 const p=s.players[id],before=p.bet,old=s.currentBet,oldPot=pot(s);
 if(action==='allin'){if(!l.allIn)throw Error('All-in non legale');if(l.max<=old)action='call';else{action='raise';target=l.max;}}
 if(action==='fold'){p.folded=true;p.last='Fold';}
 else if(action==='check'){if(!l.check)throw Error('Check non consentito');p.actedAt=old;p.last='Check';}
 else if(action==='call'){if(l.call===0)throw Error('Nessuna puntata da chiamare');pay(p,l.call);p.actedAt=old;p.last=p.stack?'Call':'All-in';}
 else if(action==='raise'){
   if(!l.canRaise||!amount(target)||target<=old||target>l.max||(target<l.min&&target!==l.max))throw Error('Rilancio non legale');
   pay(p,target-p.bet);const inc=target-old;if(inc>=s.lastRaise)s.lastRaise=inc;
   s.currentBet=target;p.actedAt=target;p.last=p.stack?(old===0?'Bet':'Raise'):'All-in';
 }else throw Error('Azione sconosciuta');
 s.log.push({street:s.street,seat:id,action,amount:p.bet-before,to:p.bet,previousBet:old,pot:oldPot,stack:p.stack,board:[...s.board]});
 progress(s,id);return s;
}
export function advance(s,cards){
 if(s.phase!=='board'||s.street>=3)throw Error('Completa prima le azioni');
 const count=s.street===0?3:1;if(cards.length!==count)throw Error('Numero di carte non valido');
 validateCards([...s.holes.flat(),...s.board,...cards]);s.board.push(...cards);s.street++;
 s.currentBet=0;s.lastRaise=s.bb;
 for(const p of s.players){p.bet=0;p.actedAt=null;if(actionable(p))p.last='Attesa';}
 s.phase='betting';progress(s,s.button);return s;
}
export function setHole(s,id,cards){if(!s.players[id]||!(cards.length===0||cards.length===2))throw Error('Servono due carte');validateCards([...s.board,...s.holes.flatMap((h,i)=>i===id?[]:h),...cards]);s.holes[id]=[...cards];}
export function sidePots(players){
 const levels=[...new Set(players.map(p=>p.total).filter(x=>x>0))].sort((a,b)=>a-b);
 let prev=0;return levels.map(level=>{const contributors=players.filter(p=>p.total>=level),v=(level-prev)*contributors.length;prev=level;return {amount:v,eligible:contributors.filter(active).map(p=>p.id),contributors:contributors.map(p=>p.id),refund:contributors.length===1};});
}
export function settle(s){
 const live=s.players.filter(active);
 if(live.length>1){if(s.board.length!==5||live.some(p=>s.holes[p.id].length!==2))throw Error('Showdown: assegna le carte dei giocatori rimasti');validateCards([...s.holes.flat(),...s.board]);}
 const scores=live.length===1?{[live[0].id]:0}:Object.fromEntries(live.map(p=>[p.id,evaluate([...s.holes[p.id],...s.board])]));
 const winnings=Array(s.n).fill(0),pots=sidePots(s.players);let rake=0;
 // Cash rake only when a flop was dealt; cap is across contested pots; no rake on refunds.
 const taxable=pots.filter(p=>!p.refund).reduce((a,p)=>a+p.amount,0);
 const maxR=s.mode==='cash'&&s.board.length>=3?Math.max(0,Math.min(Math.floor(taxable*Math.max(0,Math.min(1,s.rake))),s.rakeCap)):0;
 const details=pots.map(p=>{
   if(p.refund){winnings[p.contributors[0]]+=p.amount;return {...p,winners:p.contributors,net:p.amount};}
   const available=p.eligible.length?p.eligible:live.map(x=>x.id);
   const best=Math.max(...available.map(id=>scores[id]??-Infinity));
   const winners=available.filter(id=>scores[id]===best).sort((a,b)=>((a-s.button-1+s.n)%s.n)-((b-s.button-1+s.n)%s.n));
   const fee=Math.min(p.amount,maxR-rake);rake+=fee;const net=p.amount-fee;
   winners.forEach((id,i)=>winnings[id]+=Math.floor(net/winners.length)+(i<net%winners.length?1:0));
   return {...p,winners,net};
 });
 return {winnings,pots:details,rake,finalStacks:s.players.map((p,i)=>p.stack+winnings[i]),scores};
}
export function showdown(s){if(s.phase!=='showdown')throw Error('Showdown non disponibile');s.result=settle(s);s.phase='finished';return s;}
export function dealTraining(s,rng=Math.random){const d=shuffle(deck(),rng);for(let i=0;i<s.n;i++)s.holes[i]=[d.pop(),d.pop()];return d;}
export function publicState(s){const out=clone(s);out.holes=out.holes.map((h,i)=>i===s.hero?h:[]);return out;}
