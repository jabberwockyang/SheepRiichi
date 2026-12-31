'use strict';
// Read only. Works with the public archive alone. Recreate each wall from
// the recorded hand seeds, without evaluating the holdout a second time.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {plan,orders,simulate,hash,hashes,digest,read}=require('./data');
const {predictor}=require('./model');
const {makeWall}=require('../referee');
const out=resolve(process.argv[2]||join(__dirname,'..','results',plan.experiment));
const get=f=>read(join(out,f)),file=f=>fs.readFileSync(join(out,f),'utf8');
const eq=assert.deepEqual;
const close=(a,b)=>assert(Math.abs(a-b)<1e-10,a+' != '+b);
const sum=(xs,k)=>xs.reduce((n,x)=>n+x[k],0);
const manifest=get('manifest.json'),freeze=get('freeze.json'),validation=get('validation.json');
const fit=get('fit.json'),cal=get('calibrate.json'),models=get('models.json');
const hold='predictionHoldout',metrics=get(hold+'/metrics.json');
eq(manifest.id,digest(manifest.config));
eq(manifest.orders,orders);
eq(manifest.config.plan,plan);
eq(manifest.config.files,hashes(Object.keys(manifest.config.files)));
eq(freeze.spec.study,manifest.id);
eq(freeze.spec.scoring,plan.prediction);
eq(freeze.spec.code,hashes(Object.keys(freeze.spec.code)));
for(const [p,h] of Object.entries(freeze.spec.inputs))eq(digest(file(p)),h);
eq(freeze.id,digest(freeze.spec));
eq(freeze.id,validation.id);
eq(validation.result,digest(metrics));
eq(fit.rawHash,digest(get('models-raw.json')));
eq(cal.rawHash,fit.rawHash);
eq(cal.modelHash,digest(models));
eq(fit.schema.inputs,['train','development'].map(n=>get(n+'/summary.json').summary.content));
eq(cal.input,get('calibration/summary.json').summary.content);
eq(fit.schema.study,manifest.id);
console.log('OK model, data schema, training inputs, scoring code, freeze and validation IDs.');

const ledger=read(join(__dirname,'..',plan.priorLedger)),owners=new Map(),walls=new Map(),stats=[];
const index=new Map();
let matches=0,hands=0;
for(const {name,seed0,groups} of plan.splits){
  const {summary:s}=get(name+'/summary.json'),start=walls.size;
  for(const x of ledger)assert(seed0+groups<=x.seed0||x.seed0+x.count<=seed0);
  ledger.push({name:plan.experiment+'/'+name,seed0,count:groups});
  const blocks=file(name+'/games.jsonl').trimEnd().split('\n').map(JSON.parse);
  eq([s.id,s.name,s.groups,blocks.length],[manifest.id,name,groups,groups]);
  let count=0,decisions=0;
  for(const [t,b] of blocks.entries()){
    eq([b.seed,b.orderIndex],[seed0+t,t%60]);
    eq(b.games.map(g=>g.rotation),[0,1,2,3]);
    index.set(b.seed,b);
    for(const g of b.games){
      eq(g.hero,(4-g.rotation)%4);
      eq(g.scores.reduce((a,b)=>a+b),100000);
      eq([...g.ranks].sort(),[1,2,3,4]);
      eq(g.handSeeds[0],b.seed);
      const digests=g.handSeeds.map((seed,i)=>{
        const key=b.seed+'/'+i,h=hash(makeWall(seed,true).join(''));
        if(owners.has(seed))eq(owners.get(seed),key);
        if(walls.has(h))eq(walls.get(h),key);
        owners.set(seed,key);walls.set(h,key);
        return h;
      });
      eq(digest(digests),g.walls);
      decisions+=g.decisions;
      count+=digests.length;
    }
  }
  eq([s.matches,s.hands,s.decisions,s.rows,s.primary+s.riichi],[groups*4,count,decisions,decisions*3,decisions*3]);
  stats.push({name,uniqueWalls:walls.size-start});
  matches+=s.matches;hands+=count;
}
eq(get('seed-ledger.json'),ledger);
eq(get('wall-audit.json'),{stats,uniqueWalls:walls.size,overlap:0});
console.log('OK '+matches+' matches, '+hands+' hands, '+walls.size+' unique walls, no reuse outside paired seats.');

for(const name of ['development',hold]){
  const s=get(name+'/summary.json').summary,d=get(name+'/metrics.json'),m=d.main;
  const split=plan.splits.find(x=>x.name===name);
  eq([d.total,m.n,d.riichi.n,d.riichi.positive,d.riichi.violations],[s.rows,s.primary,s.riichi,s.riichi,0]);
  eq([d.timing.calls,d.orderCheck.decisionCount,d.orderCheck.unorderedChanged],[s.decisions,s.decisions,0]);
  eq([d.groups.length,new Set(d.groups.map(g=>g.seed)).size],[s.groups,s.groups]);
  for(const g of d.groups){
    assert(g.seed>=split.seed0&&g.seed<split.seed0+s.groups);
    eq(index.get(g.seed).orderIndex,g.orderIndex);
  }
  eq([sum(d.groups,'n'),sum(d.groups,'positive')],[m.n,m.positive]);
  for(const k of ['B0','B1','B2','shuffle']){
    close(sum(d.groups,k)/m.n,m[k].brier);
    const bins=m[k].bins;
    eq([sum(bins,'n'),sum(bins,'positive')],[m.n,m.positive]);
    close(bins.reduce((a,b)=>a+Math.abs(b.mean*b.n-b.positive),0)/m.n,m[k].ece);
    for(const slice of Object.values(d.slices)){
      const cells=Object.values(slice);
      eq([sum(cells,'n'),sum(cells,'positive')],[m.n,m.positive]);
      close(cells.reduce((a,b)=>a+b.n*b[k].brier,0)/m.n,m[k].brier);
    }
  }
  for(const [k,x] of Object.entries(d.paired)){
    const [a,b]=k.split('-');
    close(m[a].brier-m[b].brier,x.difference);
    assert(x.ci95[0]<x.ci95[1]);
  }
  console.log('OK '+name+' grouping, scoring, slices, reliability bins and paired estimates.');
}

// Recheck the two archived exercises from scratch. Runtime code only sees
// the referee's current view and legal actions. Labels stay in this audit.
for(const id of ['falseAlarm','miss']){
  const p=get(hold+'/'+id+'-view.json'),x=get(hold+'/'+id+'-answer.json');
  const {seed,orderIndex,rotation}=x;
  eq(index.get(seed).orderIndex,orderIndex);
  let mask,found=0;
  const {result}=simulate(seed,orderIndex,rotation,{audit:true,truth:y=>{mask=y},observe(v,actions,i,j){
    if(i!==x.handIndex||j!==x.decisionIndex)return;
    found++;
    eq([v,actions],[p.view,p.actions]);
    eq([v.player,(v.player+p.target)%4],[x.hero,x.targetSeat]);
    for(const k of ['B0','B1','B2']){
      const predict=predictor(models[k]);
      const prob=predict(v,actions)[p.target-1].probability;
      eq(prob,p.predictions[k]);
      if(k==='B1'){
        const reversed=v.opponents.map(o=>({...o,river:o.river.slice().reverse()}));
        eq(predict({...v,opponents:reversed},actions)[p.target-1].probability,prob);
      }
    }
    eq((mask>>(p.target-1))&1,x.shapeTenpai);
    eq(x.shapeTenpai,+(id==='miss'));
    assert(!v.opponents[p.target-1].riichi);
  }});
  eq(found,1);
  const game=index.get(seed).games[rotation];
  eq([result.scores,result.ranks],[game.scores,game.ranks]);
  console.log('OK '+id+' pre-action view, actions, probabilities, label and final result.');
}
