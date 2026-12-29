'use strict';
// Read-only acceptance test for the completed S4-lead-v1 study.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join,resolve}=require('node:path');
const {execFileSync}=require('node:child_process');
const {loadStage,read}=require('./runner');
const {select}=require('./cases');
const {digest}=require('./paired');
const {inspect}=require('../review.js');
const plan=require('./plan.json');
const root=resolve(__dirname,'..');
const out=resolve(process.argv[2]||join(root,'results',plan.experiment));
const eq=assert.deepEqual;
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const close=(x,y)=>assert(Math.abs(x-y)<1e-12,x+' != '+y);
const cli=(...args)=>JSON.parse(execFileSync(process.execPath,[join(root,'review.js'),...args],{encoding:'utf8'}));

// Independently regroup by recorded opponent order and seed, without
// relying on the modulo/position convention of statistics.interval().
function auditStage(stage){
  const {rows,summary}=loadStage(out,plan,stage.name);
  const strata=new Map();
  for(const {seed,orderIndex:k,rotation:r,a,b,hero} of rows){
    if(!strata.has(k))strata.set(k,new Map());
    const seeds=strata.get(k);
    if(!seeds.has(seed))seeds.set(seed,new Map());
    assert(!seeds.get(seed).has(r));
    eq(hero,(4-r)%4);
    seeds.get(seed).set(r,[b.rank-a.rank,100*((b.rank===4)-(a.rank===4)),100*((b.rank===1)-(a.rank===1))]);
  }
  eq(strata.size,plan.orderCount);
  for(const [i,key] of ['rank','lastPP','firstPP'].entries()){
    let total=0,variance=0;
    for(const seeds of strata.values()){
      const n=seeds.size;
      eq(n,stage.repeatsPerOrder);
      const means=Array.from(seeds.values(),rotations=>{
        eq(rotations.size,4);
        return sum(Array.from(rotations.values(),d=>d[i]))/4;
      });
      const t=sum(means);
      total+=t;
      variance+=(n*sum(means.map(x=>x*x))-t*t)/(n-1);
    }
    const d=total/stage.groups,se=Math.sqrt(variance)/stage.groups,m=summary.delta[key];
    close(m.difference,d);close(m.se,se);
    close(m.ci95[0],d-1.96*se);close(m.ci95[1],d+1.96*se);
  }
  return {rows,summary};
}
const [smoke,dev,holdout]=plan.stages.map(auditStage);
eq([smoke.summary.changedMatches,dev.summary.changedMatches,holdout.summary.changedMatches],[0,48,257]);
eq(holdout.summary.changed,{better:24,same:195,worse:38});
eq(holdout.summary.verdict,'证据不足，保留原版');

const dir=join(out,'exploreAB'),cert=read(join(dir,'review-check.json'));
const {selected,losses}=select(dev.rows,plan.diagnostics);
const id=row=>row.seed+'-r'+row.rotation;
eq(readFileSync(join(dir,'losses.jsonl'),'utf8'),losses.map(x=>JSON.stringify(x)+'\n').join(''));
eq([cert.study,cert.pairsHash],[dev.summary.study,dev.summary.pairsHash]);
eq([cert.queued,cert.verifiedPairs,cert.losses,cert.controls],[losses.length,selected.length,10,3]);
eq(cert.ids,selected.map(x=>id(x.row)));
eq(new Set(selected.map(x=>x.row.seed)).size,13);
eq(selected.filter(x=>x.kind==='败局').length,cert.losses);
eq(new Set(losses.map(id)),new Set(dev.rows.filter(({a,first})=>
  a.rank===4||a.rank>a.finalStartRank||a.maxDealIn>=plan.diagnostics.largeLoss||
  (a.rank>1&&(first||a.south4.some(s=>s.lead>0)))).map(id)));

const {samples,seed0}=plan.diagnostics;
for(const [index,{row,kind,key,why}] of selected.entries()){
  const name=id(row),file=k=>join(dir,'cases',name,k+'.json');
  const {first:f,a,b,...config}=row;
  const {handIndex,decisionIndex,player}=f;
  const note=read(file('outcome'));
  eq([note.id,note.first,note.kind,note.key,note.why],[name,f,kind,key,why]);
  for(const k in config)eq(note[k],config[k]);
  eq(a.rank===1,kind==='对照');
  for(const [i,side] of ['A','B'].entries()){
    const trace=read(file(side)),summary=i?b:a;
    const choices=trace.hands.flatMap((h,j)=>h.replay.decisions.map((d,k)=>[j,k,d.player,d.action]));
    eq(digest(choices),summary.decisionHash);
    eq(trace.lineup,row.lineup.map((bot,j)=>j===player?summary.version:bot));
    eq([trace.seed,trace.scores,trace.ranks,trace.reason],[row.seed,summary.scores,summary.ranks,summary.reason]);
    eq(note.final[i],{rank:trace.ranks[player],score:trace.scores[player],changes:summary.changes,hands:trace.hands.length});
    const h=trace.hands[handIndex];
    eq(note[side].dealt,h.loser===player?h.wins[0].tile:null);
    eq(h.delta[player],i?f.deltaB:f.deltaA);
  }
  const game=file('A'),against=file('B');
  const point=inspect({game,against,samples:String(samples),seed:String(seed0+index*samples)});
  const diff={handIndex,decisionIndex,player,a:f.a,b:f.b};
  eq(point.firstDifference,diff);
  const c=point.localComparison;
  assert(c.samePlayer&&c.samePrefix&&c.sameActions);
  eq(c.differentStartFields,[]);eq(c.differentViewFields,[]);
  const visible=read(file('view'));
  eq(visible,{view:point.view,actions:point.actions});
  eq(point.tunedComparison,read(file('analysis')));
  eq(point.fork,note.fork);
  const {observed,sampling}=point.fork;
  eq([observed.a.rank,observed.a.score,observed.a.handPoints],[a.rank,a.scores[player],f.deltaA]);
  eq(sampling.better+sampling.tied+sampling.worse,samples);
  eq(sampling.liveCount,point.view.remain);
  if(!index){
    const single=cli('--game',game,'--player',String(player));
    eq(single.shadow.length,a.changes);
    eq(single.first,{...diff,...visible});
    const pair=cli('--game',game,'--against',against);
    eq(pair.firstDifference,diff);
    eq(pair.localComparison,c);
  }
  if(name==='142000242-r3'){
    const fromB=cli('--game',against,'--player',String(player));
    eq(fromB.shadow.length,b.changes);
    const next=fromB.shadow[1];
    eq([next.handIndex,next.decisionIndex,next.a.tile,next.b.tile],[8,63,'1z','3m']);
    const later=inspect({game:against,hand:'8',decision:'63',samples:'0'});
    eq(later.fork.alternative,next.b);
    eq([later.fork.observed.a.score,later.fork.observed.b.score],[17000,33800]);
  }
}
console.log('Study verified: '+plan.stages.map(s=>s.pairedMatches).join(' + ')+' pairs, stratified intervals, '+
  losses.length+' indexed losses, '+selected.length+' paired replays × '+samples+' wall samples, single and paired CLI.');
