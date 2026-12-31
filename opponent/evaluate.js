'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join}=require('node:path');
const {plan,read,write,visit,split}=require('./data');
const {predictor}=require('./model');
const {bands,remainBand}=require('./features');
const {shuffle}=require('../riichi');
const {Metrics}=require('./metrics');
const versions=['B0','B1','B2'];
function permuter(seed){
  const rng=()=>{
    let x=seed=(seed+0x6d2b79f5)>>>0;
    x=Math.imul(x^(x>>>15),1|x);
    x^=x+Math.imul(x^(x>>>7),61|x);
    return ((x^(x>>>14))>>>0)/4294967296;
  };
  return v=>({...v,opponents:v.opponents.map(o=>({...o,river:shuffle(o.river,rng)}))});
}
function evaluate(out,name,models){
  assert(['development','predictionHoldout'].includes(name));
  const root=join(out,name),metrics=new Metrics(),examples={};
  const {shuffleSeed,high,low}=plan.prediction;
  const mix=permuter(shuffleSeed);
  const predict=Object.fromEntries(versions.map(k=>[k,predictor(models[k])]));
  const summary=read(join(root,'summary.json')).summary;
  const times=Object.fromEntries(versions.map(k=>[k,new Float64Array(summary.decisions)]));
  let calls=0,changed=0;
  visit(out,name,(view,actions,mask,key)=>{
    // Only these two arguments enter inference. Truth and grouping data
    // are joined after all predictions have returned.
    const output={};
    for(let i=0;i<3;i++){
      const k=versions[(calls+i)%3],f=predict[k],start=process.hrtime.bigint();
      const response=f(view,actions);
      times[k][calls]=Number(process.hrtime.bigint()-start)/1000;
      output[k]=response;
    }
    const shuffled=mix(view);
    output.shuffle=predict.B2(shuffled,actions);
    const control=predict.B1(shuffled,actions);
    for(let j=0;j<3;j++){
      const probs={};
      for(const k of versions){
        const p=output[k][j];
        assert(p.relative===j+1&&p.version===k);
        probs[k]=p.probability;
      }
      assert.equal(control[j].probability,probs.B1,'牌河换序改变了 B1');
      probs.shuffle=output.shuffle[j].probability;
      changed+=Number(probs.shuffle!==probs.B2);
      const o=view.opponents[j],seat=(view.player+j+1)%4,y=(mask>>j)&1;
      metrics.add({seed:key.seed,orderIndex:key.orderIndex,bot:key.lineup[seat],calls:o.calls,
        riichi:o.riichi,band:bands[remainBand(view.remain)],dealer:seat===view.dealer,y,probs});
      // Fixed illustrative rule, no interventions or model selection.
      // Find a non-trivial river closest to 90% / 5% among confident errors.
      if(!o.riichi&&o.river.length>=6&&((y===0&&probs.B2>=high)||(y===1&&probs.B2<=low))){
        const kind=y?'miss':'falseAlarm',distance=Math.abs(probs.B2-(y?.05:.90));
        if(!examples[kind]||distance<examples[kind].distance){
          const {lineup,...at}=key;
          examples[kind]={distance,public:{view,actions,target:j+1,predictions:probs},
            answer:{...at,targetSeat:seat,shapeTenpai:y}};
        }
      }
    }
    calls++;
  });
  const result=metrics.finish(plan.prediction);
  assert.equal(calls,summary.decisions);
  assert.equal(result.total,summary.rows);
  assert.equal(result.main.n,summary.primary);
  assert.equal(result.riichi.n,summary.riichi);
  assert.equal(result.bootstrap.groups,split(name).groups);
  assert.equal(result.bootstrap.strata,plan.orders);
  assert(result.groups.every(g=>g.orderIndex===(g.seed-split(name).seed0)%60));
  const {main,paired}=result;
  for(const [k,{difference}] of Object.entries(paired)){
    const [a,b]=k.split('-');
    assert(Math.abs(main[a].brier-main[b].brier-difference)<1e-10);
  }
  const test=paired['B2-B1'];
  const calibrated=main.B2.ece<=main.B1.ece+.003&&main.B2.logLoss<=main.B1.logLoss;
  result.judgment={calibrated,supportsOrder:test.ci95[1]<0&&!test.degenerate&&calibrated};
  result.orderCheck={shuffleSeed,decisionCount:calls,unorderedChanged:0,orderedChanged:changed};
  result.timing={unit:'microseconds per three-seat prediction',calls,p95:{}};
  for(const k of versions)result.timing.p95[k]=times[k].sort()[Math.ceil(.95*calls)-1];
  for(const [kind,item] of Object.entries(examples)){
    write(join(root,kind+'-view.json'),item.public);
    write(join(root,kind+'-answer.json'),item.answer);
  }
  result.examples=Object.keys(examples);
  write(join(root,'metrics.json'),result);
  return result;
}
module.exports={evaluate,permuter};
