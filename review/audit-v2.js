'use strict';
// Read-only audit. --dev verifies only A/A and development, before holdout.
// node review/audit-v2.js [--dev] [--out results/S4-lead-v2]
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const {join,resolve}=require('node:path');
const {parseArgs}=require('node:util');
const {createBot}=require('../bots');
const tuned=require('../tuned.json');
const {inspect}=require('../review.js');
const {loadStage,read}=require('./runner');
const {scan}=require('./replay');
const {select}=require('./cases');
const {digest}=require('./paired');
const {ledger}=require('./ledger');
const plan=require('./plan-v2.json');
const {values,positionals}=parseArgs({options:{dev:{type:'boolean'},out:{type:'string'}},allowPositionals:true});
assert(positionals.length<=1&&!(values.out&&positionals.length));
const root=resolve(__dirname,'..');
const out=resolve(values.out||positionals[0]||join(root,'results',plan.experiment));
const eq=assert.deepEqual;
const close=(x,y)=>assert(Math.abs(x-y)<1e-11,x+' != '+y);
const sum=xs=>xs.reduce((x,y)=>x+y,0);
const cli=(...args)=>JSON.parse(execFileSync(process.execPath,[join(root,'review.js'),...args],{encoding:'utf8'}));
const id=x=>x.seed+'-r'+x.rotation;
eq(plan.experiment,'S4-lead-v2');
eq(plan.baseline,'tuned');
eq(plan.candidate.requireNoRiichi,true);
const earlier=read(join(root,'results/S4-lead-v1/seed-ledger.json'));
for(const range of earlier)assert(plan.priorSeeds.some(r=>r.seed0===range.seed0&&r.count===range.count));
ledger(plan);

// Count all rotations, retaining the pairing of their outcomes inside each
// seed. Regroup by explicit opponent order rather than by row number.
function auditStage(stage){
  const {rows,summary:s}=loadStage(out,plan,stage.name);
  const strata=new Map(),aa=stage.name==='smokeAA';
  for(const {experiment,seed,orderIndex:k,repeatIndex,rotation:r,hero,lineup,a,b,first:f} of rows){
    eq([experiment,a.version,b.version],[plan.experiment,'tuned',aa?'tuned':plan.experiment]);
    eq(hero,(4-r)%4);
    eq(lineup[hero],'tuned');
    eq(seed,stage.seed0+k+plan.orderCount*repeatIndex);
    if(aa)eq(a,b);
    if(f){
      assert(!aa&&f.player===hero&&hero!==3&&f.lead>0&&f.lead<3000);
      eq(f.riichi,0);
      assert(['draw','call'].includes(f.phase));
      eq([f.a.type,f.b.type],['discard','discard']);
      assert(a.south4.some(x=>x.i===f.handIndex)&&b.south4.some(x=>x.i===f.handIndex));
    }
    if(!strata.has(k))strata.set(k,new Map());
    const seeds=strata.get(k);
    if(!seeds.has(seed))seeds.set(seed,new Map());
    const seats=seeds.get(seed);
    assert(!seats.has(r));
    seats.set(r,[b.rank-a.rank,100*((b.rank===4)-(a.rank===4)),100*((b.rank===1)-(a.rank===1))]);
  }
  eq(strata.size,plan.orderCount);
  for(const [i,key] of ['rank','lastPP','firstPP'].entries()){
    let total=0,variance=0;
    for(const seeds of strata.values()){
      const n=seeds.size;
      eq(n,stage.repeatsPerOrder);
      const means=Array.from(seeds.values(),seats=>{
        eq(seats.size,4);
        return sum(Array.from(seats.values(),d=>d[i]))/4;
      });
      const t=sum(means);
      total+=t;
      variance+=(n*sum(means.map(x=>x*x))-t*t)/(n-1);
    }
    const d=total/stage.groups,se=Math.sqrt(variance)/stage.groups,m=s.delta[key];
    close(m.difference,d);close(m.se,se);
    close(m.ci95[0],d-1.96*se);close(m.ci95[1],d+1.96*se);
  }
  const changed=rows.filter(r=>r.first);
  eq(changed.length,s.changedMatches);
  eq(new Set(changed.map(r=>r.seed)).size,s.changedSeeds);
  eq(new Set(rows.filter(r=>r.a.rank!==r.b.rank).map(r=>r.seed)).size,s.nonzeroRankSeeds);
  for(const [set,counts] of [[rows,s.all],[changed,s.changed]]){
    const better=set.filter(x=>x.a.rank>x.b.rank).length,worse=set.filter(x=>x.a.rank<x.b.rank).length;
    eq(counts,{better,same:set.length-better-worse,worse});
  }
  const times=readFileSync(join(out,stage.name,'timings.jsonl'),'utf8').trim().split('\n').map(x=>JSON.parse(x));
  for(const side of ['a','b']){
    const x=s[side],sumOf=f=>sum(rows.map(r=>f(r[side])));
    for(const key of ['hits','blockedByRiichi','changes','hands','dealIns','invocations'])eq(sumOf(r=>r[key]),x[key]);
    eq(x.hitMatches,sumOf(r=>+(r.hits>0)));
    close(x.dealInRate,x.dealIns/x.hands);
    close(x.rank,sumOf(r=>r.rank)/rows.length);
    close(x.meanFinalNet,sumOf(r=>r.net)/rows.length);
    close(x.firstRate,sumOf(r=>+(r.rank===1))/rows.length);
    close(x.lastRate,sumOf(r=>+(r.rank===4))/rows.length);
    let below=0,at=0;
    for(const t of times)for(const [us,n] of Object.entries(t[side])){
      if(+us/1000<x.p95DecisionMs)below+=n;
      if(+us/1000===x.p95DecisionMs)at+=n;
    }
    assert(below<.95*x.invocations&&below+at>=.95*x.invocations);
  }
  close(s.delta.net,s.b.meanFinalNet-s.a.meanFinalNet);
  close(s.delta.dealInPP,100*(s.b.dealInRate-s.a.dealInRate));
  close(s.delta.p95Ms,s.b.p95DecisionMs-s.a.p95DecisionMs);
  console.log(stage.name+' verified · '+s.groups+' seeds, '+rows.length+' pairs, '+changed.length+' changed.');
  return {rows,summary:s};
}
const stages=values.dev?plan.stages.slice(0,2):plan.stages;
const [smoke,dev]=stages.map(auditStage);
eq(smoke.summary.changedMatches,0);
assert(dev.summary.changedMatches>0);

// For every case, independently reconstruct expected play on both paths
// directly from tuned, including any decisions *after* a riichi.
function auditTrace(trace,row,side){
  const player=row.hero,s=row[side],isB=side==='b';
  eq(trace.experiment,plan.experiment);
  eq(trace.lineup,row.lineup.map((bot,i)=>i===player?s.version:bot));
  eq([trace.seed,trace.scores,trace.ranks,trace.reason],[row.seed,s.scores,s.ranks,s.reason]);
  const choices=trace.hands.flatMap((h,j)=>h.replay.decisions.map((d,k)=>[j,k,d.player,d.action]));
  eq(digest(choices),s.decisionHash);
  const normal=createBot('tuned'),narrow=createBot('tuned',{defense:tuned.defense/1.5});
  let hits=0,blocked=0,changes=0,calls=0;
  const mismatches=scan(trace,player,(v,actions)=>{
    calls++;
    const lead=v.scores[0]-Math.max(...v.scores.slice(1));
    const narrowLead=v.round===2&&v.dealer===3&&v.player!==3&&v.lastHand&&lead>0&&lead<3000&&
      (v.phase==='draw'||v.phase==='call');
    const eligible=narrowLead&&!v.locked&&!v.opponents.some(o=>o.riichi);
    const a=normal(v,actions),b=eligible?narrow(v,actions):a;
    if(eligible)hits++;
    else if(narrowLead)blocked++;
    if(a!==b)changes++;
    return isB?b:a;
  });
  eq(mismatches,[]);
  eq([calls,hits,blocked,changes],[s.invocations,s.hits,s.blockedByRiichi,s.changes]);
}

const dir=join(out,'exploreAB'),cert=read(join(dir,'review-check.json')),diag=plan.diagnostics;
const {selected,losses}=select(dev.rows,diag);
eq(readFileSync(join(dir,'losses.jsonl'),'utf8'),losses.map(x=>JSON.stringify(x)+'\n').join(''));
eq([cert.study,cert.pairsHash],[dev.summary.study,dev.summary.pairsHash]);
eq([cert.queued,cert.verifiedPairs],[losses.length,selected.length]);
assert(selected.length>0&&cert.losses<=diag.caseLimit&&cert.controls<=diag.counterLimit);
eq(cert.ids,selected.map(x=>id(x.row)));
eq(new Set(selected.map(x=>x.row.seed)).size,selected.length);
eq(selected.filter(x=>x.kind==='败局').length,cert.losses);
eq(selected.filter(x=>x.kind==='对照').length,cert.controls);
eq(new Set(losses.map(id)),new Set(dev.rows.filter(({a,first})=>
  a.rank===4||a.rank>a.finalStartRank||a.maxDealIn>=diag.largeLoss||
  (a.rank>1&&(first||a.south4.some(s=>s.lead>0)))).map(id)));

const samples=values.dev?0:diag.samples;
for(const [index,{row,kind,key,why}] of selected.entries()){
  const name=id(row),file=k=>join(dir,'cases',name,k+'.json');
  const {first:f,a,b,...config}=row;
  const {handIndex,decisionIndex,player}=f;
  const note=read(file('outcome'));
  eq([note.id,note.first,note.kind,note.key,note.why],[name,f,kind,key,why]);
  for(const k in config)eq(note[k],config[k]);
  eq(a.rank===1,kind==='对照');
  for(const [i,side] of ['a','b'].entries()){
    const trace=read(file(side.toUpperCase())),s=row[side];
    auditTrace(trace,row,side);
    eq(note.final[i],{rank:trace.ranks[player],score:trace.scores[player],changes:s.changes,hands:trace.hands.length});
    const h=trace.hands[handIndex];
    eq(note[side.toUpperCase()].dealt,h.loser===player?h.wins[0].tile:null);
    eq(h.delta[player],i?f.deltaB:f.deltaA);
  }
  const game=file('A'),against=file('B'),seed=diag.seed0+index*diag.samples;
  const point=inspect({game,against,samples:String(samples),seed:String(seed)});
  const diff={handIndex,decisionIndex,player,a:f.a,b:f.b};
  eq(point.firstDifference,diff);
  const c=point.localComparison;
  assert(c.samePlayer&&c.samePrefix&&c.sameActions);
  eq(c.differentStartFields,[]);eq(c.differentViewFields,[]);
  const visible=read(file('view'));
  eq(visible,{view:point.view,actions:point.actions});
  assert(!point.view.locked&&point.view.opponents.every(o=>!o.riichi));
  assert(point.tunedComparison.target);
  eq(point.tunedComparison,read(file('analysis')));
  eq(point.fork,values.dev?{...note.fork,sampling:null}:note.fork);
  const {observed,sampling}=note.fork;
  eq([observed.a.rank,observed.a.score,observed.a.handPoints],[a.rank,a.scores[player],f.deltaA]);
  eq([sampling.seed0,sampling.samples,sampling.liveCount],[seed,diag.samples,point.view.remain]);
  eq(sampling.better+sampling.tied+sampling.worse,diag.samples);
  if(!index){
    for(const [path,s,first] of [[game,a,diff],[against,b,{...diff,a:f.b,b:f.a}]]){
      const single=cli('--game',path,'--player',String(player));
      eq(single.shadow.length,s.changes);
      eq(single.first,{...first,...visible});
    }
    const pair=cli('--game',game,'--against',against);
    eq(pair.firstDifference,diff);
    eq(pair.localComparison,c);
  }
}
console.log('S4-lead-v2 verified · '+losses.length+' indexed losses, '+selected.length+
  ' replay pairs, '+selected.length*samples+' resampled pairs rerun, both single-trace and paired CLI.');
