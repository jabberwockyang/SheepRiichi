'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const R=require('./riichi'),examples=require('./examples');
let tests=0;
function test(name,fn){try{fn();tests++;console.log('✓ '+name)}catch(e){console.error(name);throw e}}
const A=(hand,more={})=>R.analyze({hand,...more}),eq=assert.deepStrictEqual;
test('notation, red fives, dora wrap',()=>{
 eq(R.parse('0m 05p 123s 東南西北白發中').slice(-7),R.parse('1234567z'));
 eq(R.idx('0p'),R.idx('5p'));eq(R.label('0s'),'赤五索');
 eq([8,17,26,30,33].map(R.dora),[0,9,18,27,31]);
 eq(R.fullSet().length,136);
 for(const s of ['0m241p白發中','111m999p','01233789s22z'])eq(R.parse(R.pack(R.parse(s))),R.parse(s));
});
test('invalid data, fifth copy, duplicate red, mismatching counts',()=>{
 for(const h of ['9z','123','123m','m','11111567m123p777s','000123m456p77889s','111122m33334444s1s'])assert.throws(()=>A(h));
 assert.throws(()=>A('5555m123456p111z9s'));
 assert.doesNotThrow(()=>A('5555m123456p111z9s',{reds:false}));
 assert.throws(()=>A('000123m456p77889s',{reds:false}));
 assert.throws(()=>A('123456m789p44s',{melds:['12m4p']}));
 assert.throws(()=>A('123456m789p44s',{melds:['555z'],locked:true}));
 assert.throws(()=>A('123456m789p44s',{melds:['555z'],river:'55z'}));
 assert.throws(()=>A('123456m789p44s',{melds:['555z'],scores:[1000,1000]}));
});
test('three forms, including four identical tiles not equal to two pairs',()=>{
 eq(R.shanten('123m789p34567s11z').regular,0);
 eq(R.shanten('1122m3344p6677s1z').seven,0);
 eq(R.shanten('1111m2233p4455s1z').seven,2);
 eq(R.shanten('19m19p19s1234567z').kokushi,0);
 eq(R.shanten('19m19p19s1234567z1m').shanten,-1);
 eq(R.shanten('1111m222p333s444z').regular,1);
 eq(R.shanten('123m123p789s5z',['555z']).regular,1);
 eq(R.shanten('22m',['555z','666z','123s','999p']).regular,-1);
});
test('the first exercise compares a narrow wait with a wider furiten wait',()=>{
 const a=R.analyze(examples[0].state),r=a.rows.find(x=>x.tile==='7s');
 eq(a.decision.slot,7);eq(a.decision.tile,'3s');eq(a.rows[0].ukeire,4);
 eq(r.effective.map(x=>x.tile),['2s','5s','8s']);eq(r.furiten.matches,['2s']);
 eq(r.ukeire,10);eq(r.ronOuts,0);eq(r.tsumoOuts,10);
});
test('even an exhausted wait can cause furiten',()=>{
 const a=A('123456m22789p45s6s',{phase:'ron',river:'3s',visible:'333s'});
 eq(a.decision.action,'pass');eq(a.furiten.matches,['3s']);
 const b=A('123456m22789p45s6s',{river:'3s'});eq(b.decision.action,'tsumo');
});
test('temporary, post-riichi and red-five furiten',()=>{
 const h='123456m22789p45s6s';
 eq(A(h,{phase:'ron',temporary:true}).decision.action,'pass');
 eq(A(h,{phase:'ron',locked:true,riichiPass:true}).decision.action,'pass');
 eq(A(h,{phase:'ron'}).decision.action,'ron');
 eq(A('123456m22789p34s2s',{phase:'ron',river:'0s'}).furiten.matches,['5s']);
});
test('pinfu, tsumo and ron points, no invented dora or fu',()=>{
 const h='123456m22789p45s6s';
 const w=A(h,{seat:2}).win;eq([w.han,w.fu,w.points],[2,20,1500]);
 const r=A(h,{seat:2,phase:'ron'}).win;eq([r.han,r.fu,r.points],[1,30,1000]);
 const v=R.analyze(examples[5].state).win;eq([v.han,v.fu,v.points,v.parent,v.child],[4,20,5200,2600,1300]);
});
test('open hands and no-yaku despite dora, including indirect waits',()=>{
 const o={melds:['123m'],indicators:'1z'};
 eq(A('456p789s22z34m5m',o).decision.action,'discard');
 eq(A('456p789s22z34m5m',{...o,phase:'ron'}).decision.action,'pass');
 eq(A('456p789s22z34m5m',{melds:['666z']}).decision.action,'tsumo');
 eq(A('456p678s22p34m5m',{melds:['234m']}).win.yaku,['断幺九']);
});
test('scoring covers special hands and multiple valid decompositions',()=>{
 eq(A('1122m3344p6677s11z').win.fu,25);
 assert(A('11223344556677s').win.yaku.includes('二杯口'));
 eq(A('19m19p19s1234567z1m').win.yakuman,1);
 eq(A('111m222p333s555z11z').win.yakuman,1);
 eq(A('11123456789995m').win.yaku,['九莲宝灯']);
 eq(A('555666777z123m99p').win.yaku,['大三元']);
 eq(A('11m222p333s444z55z1m',{phase:'ron'}).win.yakuman,0);
});
test('riichi lock, manual slot preservation, call restrictions, indicators and scores',()=>{
 const x=examples[7].state,r=R.analyze(x);
 eq(r.decision.tile,'0m');eq(r.decision.slot,14);eq(r.rows.length,1);
 assert.throws(()=>R.execute(x,null,{slot:1}));
 const z=examples[0].state,p=R.analyze(z).decision;eq(p.riichi,true);
 eq(R.execute(z,p).scores[0],24000);
 eq(R.execute(z,null,{slot:11}).performed.from,'hand');
 eq(R.execute(z,null,{slot:14}).performed.from,'draw');
 eq(R.analyze({...z,remain:3}).decision.riichi,false);
 eq(R.analyze({...z,scores:[900,25000,25000,25000]}).decision.riichi,false);
 const after=A('123456m789p44s',{phase:'call',melds:['555z'],blocked:'1m4m'});
 assert(after.rows.every(r=>!['1m','4m'].includes(r.tile)));
});
test('genbutsu is per player, suited fives share safety',()=>{
 const a=R.analyze(examples[1].state),w=a.rows.find(x=>x.tile==='3z');
 eq(w.vs[2].index,0);assert(w.vs[0].index>0);eq(a.decision.tile,'3z');
 eq(a.rows.find(x=>x.tile==='5s').vs[2].index,0);
});
test('simulation is deterministic, counts bounded, wall is not exposed',()=>{
 const o={trials:30,seed:1,draws:3},x=examples[4].state,stats=R.simulate(x,o);
 eq(stats,R.simulate(x,o));
 assert(stats.rows.every(r=>r.tenpai<=30&&r.tenpai>=r.winShape));eq(stats.rows.length,3);
});
test('both routes agree, stale, reordered, incorrectly colored packets are rejected',()=>{
 for(const {state} of examples){
   const r=R.analyze(state),d=r.decision,t=R.execute(state,d);eq(t.performed,d);
   eq(R.analyze(R.normalize(state).idata).decision,d);
   assert.throws(()=>R.execute({...state,style:'attack'},d));
   assert.throws(()=>R.execute(state,{...d,tile:'9z'}));
   if(d.action==='discard'){
     eq(t,R.execute(state,null,{slot:d.slot,riichi:d.riichi}));
     assert.throws(()=>R.execute(state,{...d,slot:d.slot+1}));
     assert.throws(()=>R.execute(state,{...d,hand:'changed'}));
   }
 }
});
test('Node CLI matches reusable API',()=>{
 const run=(input,argv=[])=>cp.spawnSync(process.execPath,[path.join(__dirname,'riichi.js'),'-',...argv],{input:JSON.stringify(input),encoding:'utf8'});
 const state=examples[0].state;
 eq(JSON.parse(run(state,['--packet']).stdout),R.analyze(state).decision);
 eq(JSON.parse(run(state,['--manual','7']).stdout).performed.slot,7);
 eq(run({hand:'1s'}).status,1);
});
// Independent exhaustive standard-hand partition checker for random tests.
function oracle(tiles){
 const a=Array(34).fill(0);for(const t of tiles)a[R.idx(t)]++;
 if(a.some(n=>n>4))return false;
 if(tiles.length===14){
   if(a.filter(i=>i===2).length===7)return true;
   const keys=[0,8,9,17,18,26,27,28,29,30,31,32,33];
   if(keys.every(i=>a[i])&&keys.some(i=>a[i]===2))return true;
 }
 function groups(){
  const i=a.findIndex(n=>n);if(i<0)return true;
  if(a[i]>=3){a[i]-=3;const ok=groups();a[i]+=3;if(ok)return true}
  if(i<27&&i%9<7&&a[i+1]&&a[i+2]){
    a[i]--;a[i+1]--;a[i+2]--;const ok=groups();a[i]++;a[i+1]++;a[i+2]++;if(ok)return true;
  }
  return false;
 }
 for(let i=0;i<34;i++)if(a[i]>=2){a[i]-=2;const ok=groups();a[i]+=2;if(ok)return true}
 return false;
}
let seed=99;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
function drawReady(){
 for(;;){
   const k=Math.floor(rand()*34),ids=[k,k];for(let i=0;i<4;i++){
     if(rand()<.3){const t=Math.floor(rand()*34);ids.push(t,t,t)}
     else{const t=Math.floor(rand()*3)*9+Math.floor(rand()*7);ids.push(t,t+1,t+2)}
   }
   if(ids.every(i=>ids.filter(n=>n===i).length<=4))return R.shuffle(ids.map(R.code),rand);
 }
}
test('300 complete hands with every possible final tile checked against an independent oracle',()=>{
 for(let i=0;i<300;i++){
   const win=drawReady(),base=win.slice(0,-1);
   eq(R.shanten(win).shanten,-1);eq(R.shanten(base).shanten,0);
   eq(A(win,{reds:false}).decision.action,'tsumo');
   for(let j=0;j<34;j++){
     const t=R.code(j);if(base.filter(x=>x===t).length===4)continue;
     const h=base.concat(t);eq(R.shanten(h).shanten===-1,oracle(h),R.pack(h));
   }
 }
});
test('200 randomized decision tables preserve tile stock and legal actions',()=>{
 for(let i=0;i<200;i++){
   const w=R.shuffle(R.fullSet(),rand),s={hand:w.slice(0,14),indicators:[w[14]],river:w.slice(15,20),visible:w.slice(20,30)};
   const r=R.analyze(s),S=R.normalize(s);
   if(r.win)continue;
   eq(r.rows.length,new Set(s.hand).size);
   for(const row of r.rows){
     eq(s.hand[row.slot-1],row.tile);
     const copy=s.hand.slice();copy.splice(row.slot-1,1);eq(row.shanten,R.shanten(copy).shanten);
     eq(row.ukeire,row.effective.reduce((n,e)=>n+4-S.seen[R.idx(e.tile)],0));
     assert(row.effective.every(e=>e.left>=0&&e.left<=4));
     assert(Number.isFinite(row.score));assert(row.shanten>=0);
   }
 }
});
console.log(tests+' test groups passed');
