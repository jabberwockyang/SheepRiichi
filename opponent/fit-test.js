'use strict';
// Synthetic distributions only. No replay label or evaluation seed is used.
const assert=require('node:assert/strict');
const {config,fit,calibrate}=require('./fit');
const {predictor,score}=require('./model');
const {names,baseDim,features,bucket}=require('./features');
const eq=assert.deepEqual;
const close=(x,y)=>assert(Math.abs(x-y)<1e-11,x+' != '+y);
const width=names.length;

// The first feature is weakly informative, the first ordered feature more so.
// B0 sees two equiprobable buckets, both unrelated to the target.
function data(n,phase=0){
  const x=new Float32Array(n*width),y=new Uint8Array(n),buckets=new Uint8Array(n);
  for(let i=0;i<n;i++){
    const j=i+phase,a=j%2,b=(j>>1)%2;
    x[i*width]=a;
    x[i*width+baseDim]=b;
    x[i*width+1]=0.125; // nonzero constant column
    buckets[i]=2*((j>>2)%2);
    y[i]=+(Math.floor(j/8)%100<5+20*a+70*b);
  }
  return {n,x,y,buckets};
}

const train=data(12801),dev=data(2400,851),cal=data(1600,127);
const run=fit(train,dev);
eq(run,fit(train,dev));
const {models,selection}=run;
eq(models.B1.weights.length,baseDim);
eq(models.B2.weights.length,width);
for(const key of ['B1','B2']){
  const s=selection[key];
  eq(s.trials.length,config.epochs*config.l2.length);
  eq(s.chosen.brier,Math.min(...s.trials.map(row=>row.brier)));
  eq([models[key].lambda,models[key].epoch],[s.chosen.lambda,s.chosen.epoch]);
}
assert(selection.B2.chosen.brier<selection.B1.chosen.brier);
assert(selection.B1.chosen.brier<selection.B0.chosen.brier);
const old=JSON.stringify(models),scaled=calibrate(models,cal);
eq(JSON.stringify(models),old);
eq(scaled,calibrate(models,cal));
const roundTrip=JSON.parse(JSON.stringify(scaled.models));
const {view,actions}=require('../results/S4-lead-v1/exploreAB/cases/142000242-r3/view.json');
const rows=features(view,actions);
assert(view.opponents.some(o=>o.riichi));
for(const [key,model] of Object.entries(roundTrip)){
  const c=scaled.diagnostics[key];
  assert(c.after.logLoss<=c.before.logLoss+1e-8);
  const result=predictor(model)(view,actions);
  eq(result.length,3);
  for(const [j,output] of result.entries()){
    const o=view.opponents[j],p=score(model,rows[j],bucket(view,o));
    eq(output,{probability:o.riichi?1:p,version:key,relative:j+1});
    assert(p>0&&p<1);
  }
  const i=13;
  eq(score(model,cal.x,cal.buckets[i],i*width),
    score(model,cal.x.slice(i*width,(i+1)*width),cal.buckets[i]));
}

// Empty/missing B0 buckets use the training prior. Populated buckets apply
// exactly 30 pseudo-observations even on tiny fixtures.
const tiny=data(4);
tiny.y.set([1,0,0,0]);tiny.buckets.set([0,2,2,2]);
const b0=fit(tiny,dev).models.B0;
close(score(b0,null,0),(1+30*.25)/31);
close(score(b0,null,2),30*.25/33);
close(score(b0,null,1),.25);close(score(b0,null,19),.25);
for(const label of [0,1]){
  const d=data(1);d.y.fill(label);
  const solved=calibrate(fit(d,d).models,d);
  for(const model of Object.values(solved.models)){
    const p=score(model,d.x,0);
    assert(p>0&&p<1&&Math.abs(p-label)<1e-7);
  }
}
assert.throws(()=>predictor({...models.B1,names:['invalid']}),/特征/);
assert.throws(()=>fit(data(0),dev));
const corrupt=data(2);corrupt.y[0]=2;
assert.throws(()=>fit(corrupt,dev),/标签/);
console.log('Fit passed: deterministic Adam, matched search, prior smoothing, Platt, serialized three-seat prediction, degenerate inputs.');
