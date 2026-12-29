/* Rule primitives shared by the exercise engine, referee and bots. */
'use strict';
const assert=require('node:assert/strict');
const R=require('./riichi');
const eq=assert.deepStrictEqual;

function score(hand,tsumo,{melds=[],seat=2,locked=false,doras=[],...flags}={},now=true){
  const groups=melds.map(R.group);
  const state={groups,used:groups.flatMap(g=>g.tiles),closed:groups.every(g=>!g.open),
               seat,round:1,locked,doras:doras.map(R.idx),...flags};
  return R.score(R.parse(hand),state,tsumo,locked,now);
}
const pinfu='123456m22789p45s6s';
const flags={locked:true,doubleRiichi:true,ippatsu:true,doras:['2p','2p']};
const double=score(pinfu,false,flags);
eq(double.yaku,['双立直','一发','平和']);
eq([double.bonus,double.han,double.fu,double.ron],[4,8,30,16000]);
eq(score(pinfu,false,flags,false).yaku,['立直','平和']);
eq(score(pinfu,false,{doubleRiichi:true}).yaku,['平和']);

const noYaku='456p789s22z34m5m';
const call={melds:['123m'],doras:['5m']};
eq(score(noYaku,false,call),null);
const robbed=score(noYaku,false,{...call,chankan:true});
eq(robbed.yaku,['抢杠']);
eq([robbed.han,robbed.fu,robbed.ron],[2,30,2000]);
eq(score(noYaku,true,{...call,chankan:true,firstTurn:true}),null);

for(const seat of [1,2,3,4]){
  const opening={seat,firstTurn:true};
  const name=seat===1?'天和':'地和',points=seat===1?48000:32000;
  const win=score(pinfu,true,opening);
  eq(win.yaku,[name]);eq(win.points,points);
  eq(score('1122m3344p6677s11z',true,opening).yaku,[name]);
  eq(score(pinfu,false,opening).yaku,['平和']);
  for(const [tiles,yaku] of [['19m19p19s1234567z1m','国士无双'],['111m222p333s555z11z','四暗刻']]){
    const stacked=score(tiles,true,opening);
    eq(stacked.yaku,[name,yaku]);eq(stacked.points,points*2);
  }
}

// Check the batched, suit-local update against all legal single-tile changes.
function compare(hand,melds){
  const c=R.count(hand),groups=melds.map(R.group),fixed=R.count(groups.flatMap(g=>g.tiles));
  const original=c.slice(),n=groups.length,sh=R.distance(c,n,fixed);
  const draws=[],waits=[];
  for(let i=0;i<34;i++)if(c[i]+fixed[i]<4){
    c[i]++;const d=R.distance(c,n,fixed);c[i]--;
    if(d<sh)draws.push(i);
    if(d===-1)waits.push(i);
  }
  eq(R.effective(c,n,fixed),draws);
  eq(R.effective(c,n,fixed,sh),draws);
  eq(R.waitsOf(c,{groups,fixed}),waits);
  eq(c,original);
}
for(const hand of ['19m19p19s1234567z','119m19p19s123456z','1122m3344p6677s1z',
                   '1111m223344p567s','123456m22789p45s','1122334455667p'])compare(R.parse(hand),[]);
compare(R.parse('123m123p789s5z'),['555z']);
let seed=20261227;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const sets=['123m','055p','!9999s','777z'];
for(let j=0;j<1000;j++){
  const deck=R.fullSet(),melds=R.shuffle(sets,random).slice(0,j%5);
  for(const g of melds)for(const t of R.group(g).tiles){
    const i=deck.indexOf(t);assert(i>=0);deck.splice(i,1);
  }
  compare(R.shuffle(deck,random).slice(0,13-3*melds.length),melds);
}
console.log('Rule primitives passed: win flags, stacked yakuman, batched draws and waits (1,007 hands).');
