'use strict';
const assert=require('node:assert/strict');
const {Metrics}=require('./metrics');
const close=(a,b)=>assert(Math.abs(a-b)<1e-12,a+' != '+b);
const probabilities=p=>({B0:p,B1:p,B2:p,shuffle:p});
const row=(p,y,other={})=>({seed:1,orderIndex:0,band:'mid',calls:0,dealer:false,
  bot:'attack',riichi:false,y,probs:probabilities(p),...other});
const m=new Metrics();
m.add(row(.7,0));
m.add(row(.9,1));
m.add(row(.7,1,{calls:1}));
m.add(row(.1,0,{dealer:true,band:'late',bot:'defend'}));
m.add(row(1,1,{riichi:true}));
const {main,slices,total,riichi,paired}=m.finish();
assert.equal(total,5);
assert.deepEqual(riichi,{n:1,positive:1,violations:0});
assert.deepEqual([main.n,main.positive,main.rate],[4,2,.5]);
for(const s of [main.B0,main.B1,main.B2,main.shuffle]){
  // Both predictions at .7 enter in one step. Precision runs 1, 2/3, 1/2.
  close(s.prAuc,5/6);
  close(s.mean,.6);close(s.brier,.15);
  close(s.logLoss,-Math.log(.3*.9*.7*.9)/4);
  close(s.accuracy,.75);close(s.ece,.15);
  assert.deepEqual([s.highN,s.highFP,s.lowN,s.lowFN],[1,0,1,0]);
  assert.equal(s.bins[7].n,2);
  assert.equal(s.bins[7].rate,.5);
  assert.equal(s.bins[0].mean,null);
}
assert.equal(slices.calls[0].positive,1);
assert.equal(slices.open.closed.n,3);
assert.equal(slices.open.open.rate,1);
assert.equal(slices.dealer.dealer.rate,0);
assert.equal(slices.bot.attack.n,3);
assert.equal(slices.band.late.n,1);
assert.deepEqual(paired['B2-B1'],{difference:0,ci95:[0,0],degenerate:true});

// Two strata, with two seeds each. The first contains a one-row group with
// +1 loss and a three-row group with -1 per row. The other has no deltas.
// The lower/upper bootstrap endpoints occur when both draws use the same
// seed in stratum zero. Resampling rows or ignoring strata fails this test.
const fixture=[
  row(1,0,{seed:11,probs:{B0:0,B1:0,B2:1,shuffle:0}}),
  ...Array.from({length:3},()=>row(0,1,{seed:12,probs:{B0:1,B1:0,B2:1,shuffle:0}})),
  row(.8,0,{seed:21,orderIndex:1}),row(.2,1,{seed:22,orderIndex:1})];
function run(rows,opts){
  const study=new Metrics();
  rows.forEach(x=>study.add(x));
  return study.finish(opts);
}
const result=run(fixture),delta=result.paired['B2-B1'];
assert.deepEqual(result.bootstrap,{groups:4,strata:2,samples:2000,seed:90231});
assert.deepEqual(result.groups.map(g=>g.n),[1,3,1,1]);
assert.deepEqual([result.groups[1].B1,result.groups[1].B2],[3,0]);
close(delta.difference,-2/6);
assert.deepEqual(delta.ci95,[-6/8,2/4]);
assert(!delta.degenerate);
close(result.paired['B1-B0'].difference,3/6);
close(result.paired['shuffle-B2'].difference,2/6);
assert.deepEqual(run(fixture.slice().reverse()).paired,result.paired);
assert(Number.isFinite(result.main.B2.logLoss));
assert.deepEqual([result.main.B2.highFP,result.main.B2.lowFN],[2,1]);
assert.equal(result.main.B2.bins[9].n,4);
assert.equal(run([row(.5,1)]).main.B2.accuracy,1);
assert.equal(run([row(.4,0)]).main.B2.prAuc,null);
assert.equal(run([row(.4,1)]).main.B2.prAuc,1);
assert.equal(run([row(.4,1),row(.4,0)]).main.B2.prAuc,.5);
assert.throws(()=>run([row(NaN,1)]),/概率/);
assert.throws(()=>run([row(1.01,0)]),/概率/);
assert.throws(()=>run([row(1,0,{riichi:true})]),/立直/);
assert.throws(()=>run([row(.99,1,{riichi:true})]),/立直/);
assert.throws(()=>run([row(.5,1),row(.7,0,{orderIndex:1})]),/阵容/);
console.log('RiverRead metrics passed: exact tied AP, bins, ECE, log loss, slices, riichi exclusion and weighted stratified paired bootstrap.');
