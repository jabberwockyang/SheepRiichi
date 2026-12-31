'use strict';
// Uses only published decision views and synthetic edits. No training or
// validation deal is generated, and no answer key enters the predictor.
const assert=require('node:assert/strict');
const {features,names,baseDim,bands,bucket,remainBand}=require('./features');
const {predictor}=require('./model');
const {count,group,dora,idx}=require('../riichi');
const eq=assert.deepEqual;
const val=(x,k)=>{const i=names.indexOf(k);assert(i>=0,k);return x[i]};
const prefix=x=>x.slice(0,baseDim);
const reverse=v=>({...v,opponents:v.opponents.map(o=>({...o,river:o.river.slice().reverse()}))});
const fixture=(version,id)=>require('../results/S4-lead-v'+version+'/exploreAB/cases/'+id+'/view.json');

eq(new Set(names).size,names.length);
eq([70,69,56,55,42,41,28,27,14,13,0].map(remainBand),[0,0,0,1,1,2,2,3,3,4,4]);
eq(bucket({remain:0},{calls:4}),bands.length*4-1);
const common={format:'RiverRead-v1',slope:1,shift:0,intercept:-1};
const B1=predictor({...common,version:'B1',names:prefix(names),weights:prefix(names.map((_,i)=>Math.sin(i+1)/20))});
const B2=predictor({...common,version:'B2',names,weights:names.map(k=>+(k==='last1.middle'))});
let checked=0;
for(const version of [1,2]){
  for(const id of require('../results/S4-lead-v'+version+'/exploreAB/review-check.json').ids){
    const {view:v,actions:a}=fixture(version,id),original=structuredClone({v,a});
    const x=features(v,a),y=features(reverse(v),a);
    eq(x.length,3);
    eq(x.map(prefix),y.map(prefix));
    eq(B1(v,a),B1(reverse(v),a));
    // Recompute counts independently from actual physical tiles, including
    // the observer's fixed sets and the three opponents' exposed tiles.
    const seen=[...v.hand,...v.river,...v.indicators,...v.melds.flatMap(m=>group(m).tiles),
      ...v.opponents.flatMap(o=>[...o.river,...o.melds.flatMap(m=>group(m).tiles)])];
    const physical=count(seen);
    assert(physical.every(n=>n<=4));
    const totalDora=seen.filter(t=>t[0]==='0').length+v.indicators.reduce((s,t)=>s+physical[dora(idx(t))],0);
    for(const [j,row] of x.entries()){
      const o=v.opponents[j];
      eq(row.length,names.length);
      assert(row.every(Number.isFinite));
      eq(row[bucket(v,o)],1);
      eq(row.slice(0,4*bands.length).reduce((u,w)=>u+w,0),1);
      eq(val(row,'dealer'),+((v.player+j+1)%4===v.dealer));
      eq(val(row,'scoreGap'),(v.scores[j+1]-v.scores[0])/10000);
      eq(val(row,'seenDora'),totalDora);
      for(const [key,counts] of [['own.1m',count(v.hand)],['seen.1m',physical],['river.1m',count(o.river)]]){
        const start=names.indexOf(key);
        eq(row.slice(start,start+34),counts);
      }
      checked++;
    }
    eq({v,a},original);
  }
}

const {view,actions}=fixture(2,'152000213-r2');
const upstream=features(view,actions)[2];
eq(val(upstream,'meld.yakuhai'),2);
eq(val(upstream,'meld.quad'),1);
eq(val(upstream,'seen.6z'),4); // includes a called-away discard also recorded as safe
eq(val(upstream,'seen.7p'),2); // first divergence (8,44), before the later 7p pon
eq(val(upstream,'seen.7m'),3); // two in own hand and one in upstream chi
eq(val(upstream,'own.5p'),1); // red five shares a type with normal five
eq(val(upstream,'ownerRed'),2);
function edit(river){
  return {...view,opponents:[{...view.opponents[0],river},...view.opponents.slice(1)]};
}
for(let n=0;n<=3;n++){
  const row=features(edit(['4z','0s','6s'].slice(0,n)),actions)[0];
  assert(row.every(Number.isFinite));
  for(let i=1;i<=3;i++){
    eq(val(row,'last'+i+'.present'),+(n>=i));
    if(n<i)assert(names.every((k,j)=>!k.startsWith('last'+i+'.')||row[j]===0));
  }
}
const left=edit(['4z','1m','0s','6s']),right=edit(['6s','0s','1m','4z']);
const x=features(left,actions),y=features(right,actions);
eq(x.map(prefix),y.map(prefix));eq(x.slice(1),y.slice(1));
assert.notDeepEqual(x[0],y[0]);
eq(val(x[0],'sameSuitSuffix'),2);eq(val(y[0],'sameSuitSuffix'),0);
eq(val(x[0],'last2.red'),1);eq(val(x[0],'last2.rank5'),1);
eq(val(x[0],'middle.firstPosition'),.75);eq(val(y[0],'honor.firstPosition'),1);
eq(B1(left,actions),B1(right,actions));
assert.notEqual(B2(left,actions)[0].probability,B2(right,actions)[0].probability);

// Reject accidental reads of anything outside the public allowlist,
// including private fields on opponents and metadata attached by a caller.
const only=(obj,keys)=>new Proxy(obj,{get(t,key){
  assert(keys.includes(key),'unexpected field '+String(key));
  return t[key];
},ownKeys(){throw Error('must not enumerate metadata')}});
const restricted=only({...view,opponents:view.opponents.map(o=>only(o,['river','safe','melds','riichi','calls']))},
  ['player','dealer','round','hand','melds','visible','indicators','river','remain','scores','lastHand',
   'sticks','honba','opponents']);
eq(features(restricted,actions),features(view,actions));
for(const predict of [B1,B2]){
  const baseline=predict(view,actions);
  eq(predict(restricted,actions),baseline);
  const bad={...view,seed:3,wall:'unknown',future:[0],label:0,version:'any',path:'test',
    opponents:view.opponents.map(o=>({...o,hand:['6p'],waits:[14],target:1,bot:'any'}))};
  eq(predict(bad,actions.slice().reverse()),baseline);
}
console.log('River features passed: '+baseDim+' / '+names.length+' dimensions, '+checked+
  ' historical rows, order invariance, sequence masks, visibility, seat mapping and metadata isolation.');
