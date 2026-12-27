// Card encoding: rank 0..12 (2..A), suit 0..3 (spades, hearts, diamonds, clubs).
export const RANKS=['2','3','4','5','6','7','8','9','T','J','Q','K','A'];
export const SUITS=['♠','♥','♦','♣'];
export const deck=()=>Array.from({length:52},(_,i)=>i);
export const rank=c=>c>>2;
export const suit=c=>c&3;
export const cardName=c=>RANKS[rank(c)]+SUITS[suit(c)];
export const parseCard=s=>{const r=RANKS.indexOf(s[0]),u='shdc'.indexOf(s[1]);if(r<0||u<0)throw Error('Carta non valida');return r*4+u};
export const categoryNames=['Carta alta','Coppia','Doppia coppia','Tris','Scala','Colore','Full','Poker','Scala colore'];
export function straightHigh(m){for(let h=12;h>=4;h--){const a=31<<(h-4);if((m&a)===a)return h;}return (m&0x100f)===0x100f?3:-1;}
function kick(m,k,sh){let v=0;for(let i=12;i>=0&&k;i--)if(m&(1<<i)){v|=i<<sh;sh-=4;k--;}return v;}
export function evaluate(cards){
 const counts=new Uint8Array(13),sc=new Uint8Array(4),sm=new Uint16Array(4);let mask=0;
 for(const c of cards){const r=rank(c),s=suit(c);counts[r]++;sc[s]++;sm[s]|=1<<r;mask|=1<<r;}
 let f=-1;for(let s=0;s<4;s++)if(sc[s]>=5){f=s;break;}
 if(f>=0){const st=straightHigh(sm[f]);if(st>=0)return (8<<20)|(st<<16);}
 let q=-1;const t=[],p=[];
 for(let r=12;r>=0;r--){if(counts[r]===4)q=r;else if(counts[r]===3)t.push(r);else if(counts[r]===2)p.push(r);}
 if(q>=0)return (7<<20)|(q<<16)|kick(mask&~(1<<q),1,12);
 if(t.length&&(t.length>1||p.length))return (6<<20)|(t[0]<<16)|(Math.max(t[1]??-1,p[0]??-1)<<12);
 if(f>=0)return (5<<20)|kick(sm[f],5,16);
 const st=straightHigh(mask);if(st>=0)return (4<<20)|(st<<16);
 if(t.length)return (3<<20)|(t[0]<<16)|kick(mask&~(1<<t[0]),2,12);
 if(p.length>=2)return (2<<20)|(p[0]<<16)|(p[1]<<12)|kick(mask&~((1<<p[0])|(1<<p[1])),1,8);
 if(p.length)return (1<<20)|(p[0]<<16)|kick(mask&~(1<<p[0]),3,12);
 return kick(mask,5,16);
}
export function seeded(seed=1){let a=seed>>>0;return ()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
export function shuffle(a,rng=Math.random){for(let i=a.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
export function validateCards(cards){if(cards.some(c=>!Number.isInteger(c)||c<0||c>51)||new Set(cards).size!==cards.length)throw Error('Carte duplicate o non valide');}
