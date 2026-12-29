'use strict';
// Historical development fixtures only. Nothing here plays a v2 evaluation seed.
const assert=require('node:assert/strict');
const {createBot}=require('../bots');
const tuned=require('../tuned.json');
const {policyFor}=require('./strategies');
const {explain}=require('./explain');
const {scan}=require('./replay');
const version='S4-lead-v2';
const {name,target,makeCandidate}=policyFor(version);
assert.equal(name,version);
const A=createBot('tuned'),B=makeCandidate();
const narrow=createBot('tuned',{defense:tuned.defense/1.5});
const root='../results/S4-lead-v1/exploreAB/';
const fixture=(id,file='view')=>require(root+'cases/'+id+'/'+file+'.json');
const {view,actions}=fixture('142000552-r0');
const eq=assert.deepEqual;

// No riichi includes our own seat. Check every combination of the four flags.
for(let mask=0;mask<16;mask++){
  const v={...view,locked:!!(mask&8),opponents:view.opponents.map((o,i)=>({...o,riichi:!!(mask&(1<<i))}))};
  assert.equal(target(v),mask===0);
  if(!v.locked)assert.equal(B(v,actions),(mask?A:narrow)(v,actions));
}
for(const gap of [-100,0,100,2400,2900,3000,12000]){
  const v={...view,scores:[28000+gap,22000,28000,22000-gap]};
  const active=gap>0&&gap<3000;
  assert.equal(target(v),active);
  assert.equal(B(v,actions),(active?narrow:A)(v,actions));
}
for(const overrides of [{round:1},{round:3},{lastHand:false},{dealer:2},{player:3,seat:1}]){
  const v={...view,...overrides};
  assert(!target(v));
  assert.equal(B(v,actions),A(v,actions));
}
assert(!target(view,'east'));
assert.equal(makeCandidate('east')(view,actions),A(view,actions));
assert(target({...view,phase:'call',honba:2,sticks:1}));
const response={...view,phase:'ron',declaringRiichi:true};
const ron=[{type:'pass'},{type:'ron'}];
assert(!target(response));
assert.equal(B(response,ron),ron[1]);

// Preserve the old result on every eligible v1 position, including visible
// calls. Any riichi must restore every tuned score as well as its choice.
const ids=require(root+'review-check.json').ids;
let active=0,protectedCount=0,open=0;
for(const id of ids){
  const {view:v,actions:legal}=fixture(id);
  const old=fixture(id,'analysis');
  const allowed=!v.locked&&v.opponents.every(o=>!o.riichi);
  if(allowed){active++;if(v.opponents.some(o=>o.calls))open++}
  else protectedCount++;
  const protectedView=new Proxy(v,{get(obj,key){
    assert(!['seed','wall','ura','replay','result','winner','future','lineup'].includes(key));
    return obj[key];
  }});
  const e=explain(v,legal,'hanchan',version);
  assert.equal(e.target,allowed);
  assert.equal(e.a,A(v,legal));
  assert.equal(e.b,B(protectedView,legal));
  assert.equal(e.b,(allowed?narrow:A)(v,legal));
  assert(legal.includes(e.b));
  eq(e.a,old.a);
  eq(e.b,allowed?old.b:old.a);
  assert(e.rows.length);
  for(const r of e.rows){
    const ref=old.rows.find(x=>x.tile===r.tile);
    eq(r.A,ref.A);
    eq(r.B,allowed?ref.B:ref.A);
  }
}
eq([active,protectedCount,open],[7,6,1]);

// The rule also applies after a call, subject to the referee's actual
// kuikae restrictions. A visible call is not a riichi declaration.
let afterCall=0;
scan(fixture('142000552-r0','B'),0,(v,legal)=>{
  if(v.phase!=='call'||v.remain!==42||v.round!==2||v.dealer!==3)return;
  afterCall++;
  assert(target(v));
  const e=explain(v,legal,'hanchan',version);
  assert.equal(B(v,legal),narrow(v,legal));
  assert.equal(e.b,B(v,legal));
  assert(e.rows.every(r=>r.B.defense===tuned.defense/1.5*1.5));
});
eq(afterCall,1);

// Reuse one v2 instance across the actual v1 trajectory. At (12, 26) an
// opponent has declared riichi since the three earlier v1 disagreements.
const trail=fixture('142000059-r3','B');
const changes=bot=>scan(trail,1,bot).map(x=>[x.handIndex,x.decisionIndex,x.a.tile,x.b.tile]);
eq(changes(A),[[12,2,'5z','4z'],[12,7,'6z','4z'],[12,16,'2z','4z'],[12,26,'3s','9p']]);
eq(changes(B),[[12,26,'3s','9p']]);
eq(scan(fixture('142000242-r3','B'),1,B).map(x=>[x.decisionIndex,x.b.tile]),[[58,'2m'],[63,'3m']]);
assert.equal(B(view,actions),narrow(view,actions));
assert.notEqual(B(view,actions),A(view,actions));
console.log('S4-lead-v2 passed: 16 riichi masks, boundaries, 13 v1 scoring fixtures, live fallback and reactivation.');
