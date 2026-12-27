import {makeHand,legal,act,advance,setHole,showdown,dealTraining,publicState,pot,sidePots,clone,position,profiles,STREETS,BOARD_COUNT,actionable} from './engine.js';
import {deck,cardName,rank,suit,RANKS,SUITS,seeded,evaluate,categoryNames} from './evaluator.js';
import {preStrength,handStrength,PROFILE} from './ranges.js';
import {icm} from './tournament.js';
import {simulate} from './analysis.js';
const $=id=>document.getElementById(id),esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem('holdem-v2:'+key))??fallback;}catch{return fallback;}};
const save=(key,value)=>{try{localStorage.setItem('holdem-v2:'+key,JSON.stringify(value));}catch(e){console.warn('Storage',e);}};
const defaults={mode:'manual',format:'cash',n:6,hero:0,sb:10,bb:20,ante:0,defaultStack:2000,stacks:Array(6).fill(2000),profiles:['Balanced','TAG','LAG','NIT','Calling Station','Unknown'],rake:0,rakeCap:0,payouts:'50,30,20',iterations:25000,rangeMode:'dynamic',seed:42,hideCoach:true};
const analysisCache=new Map();
let cfg={...defaults,...read('config',{})},s=null,drawDeck=[],timeline=[],sessionId='',
 decisions=[],history=read('history',[]),result=null,req=0,worker=null,workerKey='',pending=false,useBB=read('bb-unit',false),coachReveal=false,tab='table',timer=null,botToken=0,picker=null,playerId=null,reviewIndex=0,reviewHand=null,archived=false;
try{worker=new Worker('./equity-worker.js',{type:'module'});}catch(e){console.warn(e);}
const fmt=n=>useBB?(n/s.bb).toLocaleString('it-IT',{maximumFractionDigits:2})+' BB':Math.round(n).toLocaleString('it-IT');
const pct=x=>(x*100).toLocaleString('it-IT',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
const signed=x=>(x>0?'+':'')+(useBB?(x/s.bb).toFixed(2)+' BB':x.toFixed(1));
function msg(x){$('message').textContent=x||'';}
function persist(){save('current',{s,drawDeck,timeline,decisions,sessionId,archived,coachReveal});}
function checkpoint(){timeline.push({s:clone(s),drawDeck:[...drawDeck],decisions:clone(decisions)});if(timeline.length>250)timeline.shift();}
function configureForm(){
 $('mode').value=cfg.mode;$('format').value=cfg.format;
 $('n').innerHTML=Array.from({length:8},(_,i)=>'<option>'+ (i+2)+'</option>').join('');$('n').value=cfg.n;
 for(const [id,key] of [['sb','sb'],['bb','bb'],['ante','ante'],['default-stack','defaultStack'],['rake','rake'],['rake-cap','rakeCap'],['iterations','iterations'],['seed','seed'],['range-mode','rangeMode'],['payouts','payouts']])$(id).value=cfg[key];
 $('hide-coach').checked=cfg.hideCoach;seatForm(cfg.stacks,cfg.profiles,cfg.hero);formatForm();
}
function formatForm(){const t=$('format').value==='tournament';$('cash-fields').hidden=t;$('tournament-fields').hidden=!t;}
function seatForm(stacks=[],ps=[],hero=0){
 const n=+$('n').value; $('hero').innerHTML=Array.from({length:n},(_,i)=>'<option value="'+i+'">'+position(n,i)+'</option>').join('');$('hero').value=Math.min(n-1,+hero);
 $('seat-config').innerHTML=Array.from({length:n},(_,i)=>'<div class="seat-row"><span>'+position(n,i)+'</span><input aria-label="Stack '+position(n,i)+'" type="number" min="1" required id="stack-'+i+'" value="'+(stacks[i]??+$('default-stack').value??2000)+'"><select aria-label="Profilo '+position(n,i)+'" id="prof-'+i+'">'+profiles.map(p=>'<option '+(p===(ps[i]??'Unknown')?'selected':'')+'>'+p+'</option>').join('')+'</select></div>').join('');
}
function readConfig(){
 const n=+$('n').value;
 const out={mode:$('mode').value,format:$('format').value,n,hero:+$('hero').value,sb:+$('sb').value,bb:+$('bb').value,ante:+$('ante').value,defaultStack:+$('default-stack').value,stacks:Array.from({length:n},(_,i)=>+$('stack-'+i).value),profiles:Array.from({length:n},(_,i)=>$('prof-'+i).value),rake:+$('rake').value,rakeCap:+$('rake-cap').value,payouts:$('payouts').value,iterations:+$('iterations').value,rangeMode:$('range-mode').value,seed:+$('seed').value,hideCoach:$('hide-coach').checked};
 if(!Number.isInteger(out.seed)||out.seed<0||out.seed>4294967295)throw Error('Seed non valido');
 if(out.format==='tournament')icm(out.stacks,payoutArray(out));
 return out;
}
function payoutArray(c=cfg){return c.payouts.split(',').map(x=>{if(!x.trim())throw Error('Premi ICM non validi');return Number(x.trim());});}
function newHand(c=cfg){
 const next=makeHand({n:c.n,hero:c.hero,sb:c.sb,bb:c.bb,ante:c.ante,stacks:c.stacks,profiles:c.profiles,mode:c.format,rake:c.rake/100,rakeCap:c.rakeCap});
 clearTimeout(timer);botToken++;cfg=c;save('config',cfg);s=next;
 sessionId=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);timeline=[];decisions=[];archived=false;coachReveal=false;drawDeck=[];
 if(cfg.mode==='trainer')drawDeck=dealTraining(s,seeded((cfg.seed+Date.now())>>>0));
 result=null;workerKey='';msg('');selectTab('table');update();
}
function undo(){
 if(!timeline.length)return;
 if(archived){history=history.filter(h=>h.id!==sessionId);save('history',history);archived=false;}
 clearTimeout(timer);botToken++;const snap=timeline.pop();s=snap.s;drawDeck=snap.drawDeck;decisions=snap.decisions;result=null;workerKey='';msg('Azione annullata.');update(false);
}
function selectTab(name){
 tab=name;document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('selected',b.dataset.tab===name));
 for(const k of ['table','analysis','history','settings'])$('tab-'+k).hidden=k!==name;
 if(name==='history')renderHistory();if(name==='analysis'){renderAnalysis();renderICM();}
}
function cardHTML(c,placeholder='?',action='',disabled=false){
 if(c===undefined||c===null)return '<button class="card empty" '+(action?'data-card="'+action+'"':'')+' '+(disabled?'disabled':'')+' aria-label="'+esc(placeholder)+'">'+esc(placeholder)+'</button>';
 return '<button class="card '+([1,2].includes(suit(c))?'red':'')+'" '+(action?'data-card="'+action+'"':'')+' '+(disabled?'disabled':'')+' aria-label="'+esc(cardName(c))+'"><span>'+RANKS[rank(c)]+'</span><span class="suit">'+SUITS[suit(c)]+'</span></button>';
}
function staticCards(cards){return cards.map(c=>'<div class="card static '+([1,2].includes(suit(c))?'red':'')+'"><span>'+RANKS[rank(c)]+'</span><span class="suit">'+SUITS[suit(c)]+'</span></div>').join('');}
function update(auto=true){renderTable();renderAnalysis();renderICM();requestAnalysis();persist();if(s.phase==='finished')archive();if(auto)autoPlay();}
function renderTable(){
 $('subtitle').textContent=(cfg.mode==='trainer'?'Allenamento bot':'Analisi manuale')+' · '+(s.mode==='cash'?'Cash':'Torneo')+' · '+s.n+' giocatori';
 $('unit').textContent=useBB?'Fiches':'BB';$('undo').disabled=!timeline.length;
 $('street').innerHTML=STREETS.map((x,i)=>i===s.street?'<b>'+x+'</b>':x).join(' · ');
 $('players').innerHTML=s.players.map(p=>'<button class="player '+(p.id===s.hero?'hero ':'')+(p.id===s.actor?'actor ':'')+(p.folded?'folded':'')+'" data-player="'+p.id+'" aria-label="'+esc(p.pos+' '+p.last)+'">'+(p.id===s.button?'<span class="dealer">D</span>':'')+'<span class="pos">'+p.pos+(p.id===s.hero?' · TU':'')+'</span><strong>'+fmt(p.stack)+'</strong><span class="last">'+esc(p.last)+(p.bet?' · '+fmt(p.bet):'')+'</span></button>').join('');
 $('pot').textContent=fmt(pot(s));$('sidepots').textContent=sidePots(s.players).map((p,i)=>(p.refund?'Non chiamato':i===0?'Main':'Side '+i)+': '+fmt(p.amount)).join('  ·  ');
 $('board').innerHTML=Array.from({length:5},(_,i)=>cardHTML(s.board[i],i<3?'F'+(i+1):i===3?'T':'R','',true)).join('');
 const h=s.players[s.hero];$('hero-pos').textContent=h.pos+' · Hero';$('hero-stack').textContent=fmt(h.stack);$('hero-state').textContent=h.folded?'Fold':h.stack===0?'All-in':'Investito '+fmt(h.total);
 $('hero-cards').innerHTML=Array.from({length:2},(_,i)=>cardHTML(s.holes[s.hero][i],'+ Carta','hero',cfg.mode==='trainer')).join('');
 $('log').innerHTML=s.log.length?[...s.log].reverse().map(e=>'<div class="log-row"><span>'+STREETS[e.street]+' · '+s.players[e.seat].pos+'</span><strong>'+esc(e.action==='refund'?'Rimborso':e.action)+(e.amount?' '+fmt(e.amount):'')+'</strong></div>').join(''):'<p class="muted">Nessuna azione oltre ai bui e agli ante.</p>';
 renderActions();renderQuick();
}
function renderActions(){
 const box=$('actions');$('action-context').textContent='';
 if(s.phase==='finished'){
  $('action-title').textContent='Risultato';
  box.innerHTML=s.players.map(p=>'<div class="result-player"><span>'+p.pos+(p.id===s.hero?' · TU':'')+'</span><div class="cards">'+(s.board.length===5&&!p.folded?staticCards(s.holes[p.id]):'')+'</div><strong class="'+(s.result.finalStacks[p.id]>=p.initial?'positive':'negative')+'">'+signed(s.result.finalStacks[p.id]-p.initial)+'</strong></div>').join('')+'<p class="muted">Rake: '+fmt(s.result.rake)+'</p><button class="primary wide" data-next="new">Nuova mano</button>';return;
 }
 if(s.phase==='board'){
  $('action-title').textContent=STREETS[s.street+1];box.innerHTML='<button data-next="board" class="primary wide">'+(cfg.mode==='trainer'?'Distribuisci':'Inserisci')+' '+STREETS[s.street+1]+'</button>';return;
 }
 if(s.phase==='showdown'){
  $('action-title').textContent='Showdown';
  box.innerHTML=s.players.filter(p=>!p.folded).map(p=>'<div class="result-player"><span>'+p.pos+'</span><div class="cards">'+(cfg.mode==='trainer'&&p.id!==s.hero?'':staticCards(s.holes[p.id]))+'</div>'+(cfg.mode==='manual'?'<button class="small secondary" data-known="'+p.id+'">'+(s.holes[p.id].length?'Modifica':'Carte')+'</button>':'')+'</div>').join('')+'<button data-next="showdown" class="primary wide" '+(s.players.some(p=>!p.folded&&s.holes[p.id].length!==2)?'disabled':'')+'>Calcola vincitori</button>';return;
 }
 const p=s.players[s.actor],l=legal(s);$('action-title').textContent=p.id===s.hero?'Tocca a te':'Azione '+p.pos;$('action-context').textContent='Da chiamare '+fmt(l.call);
 if(cfg.mode==='trainer'&&p.id!==s.hero){box.innerHTML='<div class="status">Il bot sta decidendo…</div><button class="small secondary wide" data-next="bot">Continua</button>';return;}
 box.innerHTML='<div class="buttons"><button class="fold" data-act="fold">Fold</button><button class="call" data-act="'+(l.check?'check':'call')+'">'+(l.check?'Check':'Call '+fmt(l.call))+'</button><button class="raise" data-act="allin" '+(!l.allIn?'disabled':'')+'>All-in</button></div>';
 if(l.canRaise){
  const min=Math.min(l.min,l.max),max=l.max,P=pot(s);
  box.innerHTML+='<div class="raise-controls"><div class="raise-line"><input id="raise-slider" aria-label="Importo totale del rilancio" type="range" min="'+min+'" max="'+max+'" step="1" value="'+min+'"><input id="raise-input" aria-label="Importo totale in fiches" type="number" min="'+min+'" max="'+max+'" value="'+min+'"></div><div class="presets">'+[['Min',min],['⅓ Pot',s.currentBet+Math.round((P+l.call)/3)],['½ Pot',s.currentBet+Math.round((P+l.call)/2)],['Pot',s.currentBet+P+l.call],['All-in',max]].map(([label,v])=>'<button data-size="'+Math.min(max,Math.max(min,v))+'">'+label+'</button>').join('')+'</div><button data-act="raise" class="raise wide" id="raise-btn">'+(s.currentBet?'Rilancia a ':'Punta ')+fmt(min)+'</button><p class="muted">Puntata totale in questa fase, inclusa la quota già investita.</p></div>';
  $('raise-slider').oninput=e=>setRaise(+e.target.value);$('raise-input').oninput=e=>{const x=+e.target.value;if(Number.isInteger(x)&&x>=min&&x<=max){$('raise-slider').value=x;$('raise-btn').disabled=false;$('raise-btn').textContent=(s.currentBet?'Rilancia a ':'Punta ')+fmt(x);}else $('raise-btn').disabled=true;};
 }
}
function setRaise(x){$('raise-input').value=x;$('raise-slider').value=x;$('raise-btn').disabled=false;$('raise-btn').textContent=(s.currentBet?'Rilancia a ':'Punta ')+fmt(x);}
function hiddenCoach(){return cfg.mode==='trainer'&&cfg.hideCoach&&!coachReveal&&s.phase==='betting';}
function renderQuick(){
 const q=$('quick-analysis');
 if(hiddenCoach()){q.innerHTML='<div class="section-head"><h2>Modalità allenamento</h2><button class="small secondary" data-next="reveal">Mostra analisi</button></div><p class="muted">Prendi una decisione senza vedere le stime. Puoi poi confrontarla con il modello didattico.</p>'+(decisions.length?'<p>'+esc(decisions.at(-1).feedback)+'</p>':'');return;}
 if(!result){q.innerHTML='<h2>Analisi rapida</h2><p class="muted">'+(s.holes[s.hero].length!==2?'Inserisci le due carte Hero.':s.players[s.hero].folded?'Hero ha foldato.':s.phase==='finished'?'Mano conclusa.':'Calcolo equity…')+'</p>';return;}
 const best=result.evs[0];q.innerHTML='<div class="section-head"><h2>Analisi rapida</h2><button class="small secondary" data-nav="analysis">Dettagli</button></div>'+metrics(result)+(best?'<p class="best">Modello: '+esc(best.label)+'</p><p class="muted">EV stimato fra azioni candidate, non un solver GTO.</p>':'<p class="muted">Equity allo showdown.</p>');
}
function metrics(r){return '<div class="metrics"><div class="metric"><span>EQUITY</span><strong class="positive">'+pct(r.equity)+'</strong></div><div class="metric"><span>POT ODDS</span><strong>'+pct(r.potOdds)+'</strong></div><div class="metric"><span>SPR</span><strong>'+r.spr.toFixed(1)+'</strong></div></div><div class="meter"><div style="width:'+Math.min(100,r.equity*100)+'%"></div></div>';}
function renderAnalysis(){
 if(!s)return;
 $('analysis-status').textContent=hiddenCoach()?'Analisi nascosta durante l’allenamento':pending?'Simulazione in corso…':result?(result.exact?'Equity esatta sul range ('+result.exactN+' combinazioni); EV Monte Carlo':result.n.toLocaleString('it-IT')+' simulazioni · IC 95% stimato ±'+pct(result.ci)):'Nessuna stima disponibile.';
 if(hiddenCoach()){$('analysis-content').innerHTML='<button class="primary wide" data-next="reveal">Mostra analisi</button>';$('range-content').textContent='Range nascosti.';return;}
 if(!result){$('analysis-content').innerHTML='<p class="muted">Servono due carte Hero e almeno un avversario attivo.</p>';$('range-content').textContent='Nessun range disponibile.';return;}
 const r=result,b=r.board,scale=Math.max(1,...r.evs.map(e=>Math.abs(e.ev)));
 $('analysis-content').innerHTML=metrics(r)+'<div class="metrics"><div class="metric"><span>VITTORIA</span><strong>'+pct(r.win)+'</strong></div><div class="metric"><span>PAREGGIO</span><strong>'+pct(r.tie)+'</strong></div><div class="metric"><span>QUOTA PIATTO ATTUALE</span><strong>'+pct(r.sideShare)+'</strong></div></div>'+
 '<p class="muted">Piatto contendibile (prima del call): '+fmt(r.eligiblePot)+' · Stack effettivo massimo: '+fmt(r.effectiveStack)+'</p><h3>Board e mano</h3><strong>'+esc(b.label)+'</strong><p class="muted">'+esc(b.texture)+'</p>'+(b.draws?.length?'<p>'+esc(b.draws.join(' · '))+'</p><p>'+b.outs.length+' carte nominali · prossima carta '+pct(b.nextProbability)+(s.street===1?' · entro river '+pct(b.byRiver):'')+'</p><p class="muted">Non sono necessariamente outs vincenti o puliti.</p>':'')+
 '<h3>Valore atteso (fiches virtuali)</h3>'+(r.evs.length?r.evs.map(e=>'<div class="ev-row"><span>'+esc(e.label)+'</span><div class="ev-bar"><div style="width:'+Math.abs(e.ev)/scale*100+'%;background:'+(e.ev<0?'#e98484':'#42d7a4')+'"></div></div><strong class="'+(e.ev<0?'negative':'positive')+'">'+signed(e.ev)+'</strong></div><p class="muted" style="margin:2px 0 6px">IC 95% Monte Carlo ±'+fmt(e.ci)+(e.action==='raise'?' · tutti fold '+pct(e.foldAll):'')+'</p>').join(''):'<p class="muted">EV disponibile soltanto quando è il turno di Hero.</p>')+
 '<p class="muted">Modello a un passo: nessun rilancio successivo, checkdown fino al river, call stimati per i raise. I range sono euristici, non calibrati. L’incertezza del modello è superiore all’errore Monte Carlo. Pot odds sul piatto contendibile da Hero dopo il call; con più side pot l’EV per strato è più informativo.</p>';
 const select=$('range-select'),prev=select.value;select.innerHTML=r.ranges.map(x=>'<option value="'+x.id+'">'+s.players[x.id].pos+' · '+esc(s.players[x.id].profile)+'</option>').join('');if(r.ranges.some(x=>String(x.id)===prev))select.value=prev;renderRange();
}
function renderRange(){const r=result?.ranges.find(x=>String(x.id)===$('range-select').value);if(!r||hiddenCoach()){$('range-content').textContent='Nessun range ignoto disponibile.';return;}const max=Math.max(...r.matrix.flat(),.001),rs=[...RANKS].reverse();$('range-content').innerHTML='<div class="matrix">'+r.matrix.map((row,i)=>row.map((v,j)=>'<div title="'+pct(v/100)+'" style="background:rgba(38,181,137,'+(.10+.90*v/max)+')">'+rs[Math.min(i,j)]+rs[Math.max(i,j)]+(i===j?'':i<j?'s':'o')+'</div>').join('')).join('')+'</div><p class="muted">Massa relativa di probabilità per classe delle 169 mani iniziali; include blocker noti e azioni. Verde più intenso = classe più probabile, non consigli di gioco.</p>';}
function renderICM(){
 $('icm-panel').hidden=s.mode!=='tournament';if(s.mode!=='tournament')return;
 try{const values=icm(s.players.map(p=>p.initial),payoutArray());$('icm-content').innerHTML=values.map((v,i)=>'<div class="log-row"><span>'+s.players[i].pos+'</span><strong>'+v.toFixed(2)+'</strong></div>').join('');}catch(e){$('icm-content').textContent=e.message;}
}
function requestAnalysis(force=false){
 if(!s||s.phase==='finished'||s.players[s.hero].folded||s.holes[s.hero].length!==2){req++;worker?.postMessage({type:'cancel'});result=null;pending=false;workerKey='';renderQuick();renderAnalysis();return;}
 const pub=cfg.mode==='trainer'?publicState(s):clone(s),options={seed:cfg.seed,iterations:cfg.iterations,uniform:cfg.rangeMode==='uniform'};
 const key=JSON.stringify([pub,options]);if(!force&&key===workerKey)return;workerKey=key;req++;const current=req;
 if(!force&&analysisCache.has(key)){worker?.postMessage({type:'cancel'});result=analysisCache.get(key);pending=false;renderQuick();renderAnalysis();return;}
 pending=true;result=null;renderQuick();renderAnalysis();
 if(worker)worker.postMessage({state:pub,options,requestId:current});
 else setTimeout(()=>{if(req!==current)return;try{result=simulate(pub,{...options,iterations:Math.min(5000,options.iterations)});}catch(e){msg(e.message);}pending=false;renderQuick();renderAnalysis();},30);
}
if(worker){worker.onmessage=({data})=>{if(data.requestId!==req)return;if(data.error){pending=false;msg('Analisi: '+data.error);renderAnalysis();return;}result=data.result;pending=!data.final;if(data.final){analysisCache.set(workerKey,result);if(analysisCache.size>12)analysisCache.delete(analysisCache.keys().next().value);}renderQuick();renderAnalysis();};worker.onerror=()=>{worker.terminate();worker=null;workerKey='';requestAnalysis(true);};}
function recordAction(action,target){
 try{
  const actor=s.actor,prev=clone(s),oldRes=result;if(actor===s.hero&&cfg.mode==='trainer'){
   let comparable=oldRes?.evs.find(e=>e.action===action&&(action!=='raise'||e.target===target));if(action==='allin')comparable=oldRes?.evs.find(e=>e.target===legal(s).max&&e.action!=='fold');
   const best=oldRes?.evs[0];decisions.push({street:s.street,action,target,estimate:comparable?.ev??null,bestEv:best?.ev??null,feedback:comparable&&best?'Scarto EV didattico: '+(best.ev-comparable.ev).toFixed(1)+' fiches rispetto alla migliore candidata.':'Decisione registrata; confronto EV non disponibile per questa size.'});
  }
  checkpoint();try{act(s,actor,action,target);}catch(e){const snap=timeline.pop();s=prev;decisions=snap.decisions;if(actor===s.hero&&cfg.mode==='trainer')decisions.pop();throw e;}
  // Store checkpoint before the decision, not after.
  if(actor===prev.hero&&cfg.mode==='trainer')timeline.at(-1).decisions.pop();
  coachReveal=false;msg('');update();
 }catch(e){msg(e.message);}
}
function botAction(){
 if(cfg.mode!=='trainer'||s.phase!=='betting'||s.actor===s.hero)return;
 clearTimeout(timer);botToken++;const p=s.players[s.actor],l=legal(s),strength=s.street===0?preStrength(...s.holes[p.id]):handStrength(s.holes[p.id],s.board),prof=PROFILE[p.profile]??PROFILE.Unknown;
 const random=seeded((cfg.seed+s.log.length*71237+p.id*911+Number.parseInt(sessionId,36))>>>0),r=random(),pressure=l.call/Math.max(1,pot(s)+l.call),threshold=.45+pressure*.65-prof.loose;
 if(l.canRaise&&strength+prof.agg*.4>.74+pressure*.1&&r<.60+prof.agg){const t=Math.min(l.max,Math.max(l.min,s.currentBet+Math.round((pot(s)+l.call)*(.45+random()*.3))));recordAction('raise',t);}
 else if(l.check)recordAction('check',0);
 else if(strength+random()*.15>threshold)recordAction('call',0);
 else recordAction('fold',0);
}
function autoPlay(){
 clearTimeout(timer);const tok=++botToken;
 if(cfg.mode!=='trainer')return;
 if(s.phase==='betting'&&s.actor!==s.hero)timer=setTimeout(()=>{if(tok===botToken)botAction();},380);
}
function nextBoard(){
 if(cfg.mode==='trainer'){checkpoint();try{advance(s,drawDeck.splice(-((s.street===0)?3:1)));msg('');update();}catch(e){msg(e.message);}return;}
 openPicker({type:'board',count:s.street===0?3:1,title:'Inserisci '+STREETS[s.street+1],cards:[]});
}
function openPicker(p){
 if(cfg.mode==='trainer')return;
 picker={...p,chosen:[...p.cards]};
 $('picker-title').textContent=p.title;$('picker-help').textContent='Seleziona '+p.count+' carte. Le carte già assegnate sono disattivate.';renderPicker();$('picker').showModal();
}
function renderPicker(){
 const excluding=picker.type==='hole'?s.holes.flatMap((h,i)=>i===picker.id?[]:h):s.holes.flat();
 const used=new Set([...s.board,...excluding]);
 $('selection').innerHTML=Array.from({length:picker.count},(_,i)=>cardHTML(picker.chosen[i],'?','',true)).join('');
 $('deck-grid').innerHTML=[...RANKS].reverse().flatMap((_,i)=>SUITS.map((suitName,j)=>{const c=(12-i)*4+j;return '<button class="'+([1,2].includes(j)?'red ':'')+(picker.chosen.includes(c)?'chosen':'')+'" data-pick="'+c+'" '+(used.has(c)?'disabled':'')+'>'+RANKS[12-i]+suitName+'</button>';})).join('');
 $('confirm-picker').disabled=picker.chosen.length!==picker.count&&!(picker.type==='hole'&&picker.chosen.length===0);
}
function confirmPicker(){
 if(!picker)return;checkpoint();try{if(picker.type==='hole')setHole(s,picker.id,picker.chosen);else advance(s,picker.chosen);$('picker').close();picker=null;msg('');update();}catch(e){timeline.pop();$('picker-help').textContent=e.message;}
}
function showPlayer(id){
 playerId=id;const p=s.players[id];$('player-title').textContent=p.pos+(id===s.hero?' · Hero':'');$('player-info').innerHTML='<p>Profilo: '+esc(p.profile)+'</p><p>Stack iniziale: '+fmt(p.initial)+'</p><p>Stack residuo: '+fmt(p.stack)+'</p><p>Investito: '+fmt(p.total)+'</p><p>Ultima azione: '+esc(p.last)+'</p>';if(cfg.mode==='manual'||id===s.hero||s.phase==='finished'&&!p.folded)$('player-info').innerHTML+='<div class="cards">'+staticCards(s.holes[id])+'</div>';
 $('known-cards').hidden=cfg.mode==='trainer'||s.phase==='finished';$('player-dialog').showModal();
}
function archive(){
 if(archived)return;const h={id:sessionId,at:new Date().toISOString(),cfg:clone(cfg),final:clone(s),timeline:timeline.map(x=>x.s),decisions:clone(decisions)};
 history=[h,...history.filter(x=>x.id!==sessionId)].slice(0,40);save('history',history);archived=true;persist();
}
function renderHistory(){
 const net=history.reduce((a,h)=>a+h.final.result.finalStacks[h.final.hero]-h.final.players[h.final.hero].initial,0),d=history.flatMap(h=>h.decisions).filter(x=>x.estimate!==null);
 $('statistics').innerHTML='<div class="metrics"><div class="metric"><span>MANI</span><strong>'+history.length+'</strong></div><div class="metric"><span>SALDO FICHES</span><strong>'+net+'</strong></div><div class="metric"><span>SCARTO EV MEDIO</span><strong>'+(d.length?(d.reduce((a,x)=>a+x.bestEv-x.estimate,0)/d.length).toFixed(1):'—')+'</strong></div></div><p class="muted">Saldo aritmetico fra mani con stack e bui anche differenti. Ultime 40 mani.</p>';
 $('history-list').innerHTML=history.length?history.map(h=>{const delta=h.final.result.finalStacks[h.final.hero]-h.final.players[h.final.hero].initial;return '<div class="history-row"><div><p><strong class="'+(delta>=0?'positive':'negative')+'">'+(delta>=0?'+':'')+delta+' fiches</strong> · '+esc(h.final.players[h.final.hero].pos)+'</p><p class="muted">'+new Date(h.at).toLocaleString('it-IT')+' · '+esc(h.cfg.mode)+'</p></div><button class="secondary" data-review="'+h.id+'">Replay</button></div>';}).join(''):'<p class="muted">Completa una mano per iniziare lo storico.</p>';
}
function renderReview(){
 if(!reviewHand)return;const frames=[...reviewHand.timeline,reviewHand.final],f=frames[reviewIndex],last=f.log.at(-1);
 $('review').hidden=false;$('review').innerHTML='<div class="section-head"><h2>Replay · '+STREETS[f.street]+'</h2><button class="small secondary" data-next="close-review">Chiudi</button></div><div class="cards">'+staticCards(f.holes[f.hero])+'</div><div class="cards" style="margin:8px 0">'+staticCards(f.board)+'</div><p>Piatto: '+pot(f)+' fiches</p><p class="muted">'+(last?'Ultima azione: '+esc(f.players[last.seat].pos+' '+last.action+' '+last.amount):'Inizio mano')+'</p>'+f.players.map(p=>'<div class="log-row"><span>'+p.pos+'</span><strong>'+p.stack+' · '+esc(p.last)+'</strong></div>').join('')+'<div class="review-nav"><button data-next="review-prev" '+(reviewIndex===0?'disabled':'')+'>←</button><span>'+(reviewIndex+1)+' / '+frames.length+'</span><button data-next="review-next" '+(reviewIndex===frames.length-1?'disabled':'')+'>→</button></div>';
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||b.disabled)return;
 try{
  if(b.dataset.tab)return selectTab(b.dataset.tab);
  if(b.dataset.nav)return selectTab(b.dataset.nav);
  if(b.dataset.player!==undefined)return showPlayer(+b.dataset.player);
  if(b.dataset.card==='hero'&&s.phase!=='finished')return openPicker({type:'hole',id:s.hero,count:2,cards:s.holes[s.hero],title:'Le tue carte'});
  if(b.dataset.known!==undefined)return openPicker({type:'hole',id:+b.dataset.known,count:2,cards:s.holes[+b.dataset.known],title:'Carte '+s.players[+b.dataset.known].pos});
  if(b.dataset.pick!==undefined){const c=+b.dataset.pick;const i=picker.chosen.indexOf(c);if(i>=0)picker.chosen.splice(i,1);else if(picker.chosen.length<picker.count)picker.chosen.push(c);else picker.chosen[picker.count-1]=c;return renderPicker();}
  if(b.dataset.size!==undefined)return setRaise(+b.dataset.size);
  if(b.dataset.act)return recordAction(b.dataset.act,b.dataset.act==='raise'?+$('raise-input').value:0);
  if(b.dataset.review){reviewHand=history.find(x=>x.id===b.dataset.review);reviewIndex=0;return renderReview();}
  switch(b.dataset.next){case 'new':return newHand();case 'board':return nextBoard();case 'showdown':checkpoint();showdown(s);return update();case 'bot':return botAction();case 'reveal':coachReveal=true;renderQuick();renderAnalysis();return persist();case 'close-review':$('review').hidden=true;return;case 'review-prev':reviewIndex--;return renderReview();case 'review-next':reviewIndex++;return renderReview();}
 }catch(err){msg(err.message);}
});
$('new').onclick=()=>{if(s.phase==='finished'||confirm('Sostituire la mano in corso?'))newHand();};
$('undo').onclick=undo;$('unit').onclick=()=>{useBB=!useBB;save('bb-unit',useBB);renderTable();renderAnalysis();};
$('format').onchange=formatForm;$('n').onchange=()=>seatForm([],[],0);
$('apply-stacks').onclick=()=>{for(let i=0;i<+$('n').value;i++)$('stack-'+i).value=$('default-stack').value;};
$('settings-form').onsubmit=e=>{e.preventDefault();try{const c=readConfig();if(s.phase==='finished'||confirm('Sostituire la mano in corso?'))newHand(c);}catch(err){alert(err.message);}};
$('range-select').onchange=renderRange;$('recalc').onclick=()=>requestAnalysis(true);
$('close-picker').onclick=()=>$('picker').close();$('clear-picker').onclick=()=>{picker.chosen=[];renderPicker();};$('confirm-picker').onclick=confirmPicker;
$('close-player').onclick=()=>$('player-dialog').close();$('known-cards').onclick=()=>{$('player-dialog').close();openPicker({type:'hole',id:playerId,count:2,cards:s.holes[playerId],title:'Carte '+s.players[playerId].pos});};
$('export').onclick=()=>{const blob=new Blob([JSON.stringify(history,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='holdem-history.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);};
$('clear-history').onclick=()=>{if(confirm('Cancellare tutte le mani archiviate?')){history=[];save('history',history);$('review').hidden=true;renderHistory();}};
let deferredInstall=null;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;$('install').hidden=false;});$('install').onclick=async()=>{if(deferredInstall){await deferredInstall.prompt();deferredInstall=null;$('install').hidden=true;}};
if('serviceWorker' in navigator){navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>$('offline-state').textContent='App salvata in cache per l’uso offline.').catch(()=>$('offline-state').textContent='Cache offline non disponibile su questo indirizzo.');}else $('offline-state').textContent='Service Worker non disponibile.';
configureForm();
const restored=read('current',null);
if(restored?.s?.version===2&&restored.s.n===cfg.n){({s,drawDeck,timeline,decisions,sessionId,archived,coachReveal}=restored);update();}
else newHand(cfg);
