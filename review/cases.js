'use strict';
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {compare}=require('./paired');
const {loadStage,write}=require('./runner');
const {firstDifference,snapshot,scan,counterfactual}=require('./replay');
const {policyFor}=require('./strategies');
const {explain}=require('./explain');

function situation(f){
  const threat=f.riichi?'有人立直':f.maxCalls?'仅见副露':'无人立直或明副露';
  return threat+' · 领先 '+(f.lead<1000?'100–900':f.lead<2000?'1,000–1,900':'2,000–2,900');
}
function reasons(row,limit){
  const {a,first}=row,why=[];
  if(a.rank>1&&(first||a.south4.some(x=>x.lead>0)))why.push('南四领先后失去首位');
  if(a.rank===4)why.push('最终第四');
  if(a.finalStartRank<a.rank)why.push('最后一局跌位');
  if(a.maxDealIn>=limit)why.push('大额放铳');
  return why;
}
// All losses are indexed. For the South 4 lesson we need a concrete legal
// alternative, so we sample only from positions with a real disagreement.
function select(rows,{caseLimit,counterLimit,largeLoss}){
  const queue=[],controls=[];
  for(const x of rows){
    const {a,b,first:f}=x,why=reasons(x,largeLoss);
    if(why.length)queue.push({row:x,why,drop:a.rank-(f?1:Math.min(a.finalStartRank,...a.south4.map(y=>y.rank))),
      loss:f?f.score-a.scores[x.hero]:-a.net});
    if(f&&a.rank===1)controls.push({row:x,why:[b.rank>1?'原版守住第一，候选跌位':'同类领先守成'],
      drop:b.rank-a.rank,loss:f.score-b.scores[x.hero]});
  }
  const selected=[],seen=new Set(),orders=new Set();
  const sort=(p,q)=>q.drop-p.drop||q.loss-p.loss||p.row.seed-q.row.seed||p.row.rotation-q.row.rotation;
  function pick(list,kind,limit){
    const buckets=new Map();
    for(const item of list.sort(sort)){
      const key=situation(item.row.first);
      if(!buckets.has(key))buckets.set(key,[]);
      buckets.get(key).push(item);
    }
    const coverage=new Map();
    for(let i=0;i<limit;i++){
      const heads=[];
      for(const [key,items] of buckets){
        while(items.length&&seen.has(items[0].row.seed))items.shift();
        if(items.length)heads.push({key,...items[0]});
      }
      if(!heads.length)break;
      heads.sort((x,y)=>(coverage.get(x.key)||0)-(coverage.get(y.key)||0)||
        Number(orders.has(x.row.orderIndex))-Number(orders.has(y.row.orderIndex))||sort(x,y));
      const best=heads[0];
      seen.add(best.row.seed);orders.add(best.row.orderIndex);
      coverage.set(best.key,1+(coverage.get(best.key)||0));
      selected.push({...best,kind});
    }
  }
  pick(queue.filter(x=>x.row.first&&x.row.a.rank>1),'败局',caseLimit);
  pick(controls,'对照',counterLimit);
  const losses=queue.map(({row,why,drop,loss})=>({seed:row.seed,rotation:row.rotation,hero:row.hero,
    why,drop,loss,changed:!!row.first,group:row.first?situation(row.first):'无动作分歧'}));
  return {selected,losses};
}

function lesson(item,index,plan,dir){
  const {row,kind,key,why}=item;
  const {a,b,first,...config}=row;
  const {handIndex,decisionIndex,player}=first;
  const id=row.seed+'-r'+row.rotation;
  const base=join(dir,id);
  require('node:fs').mkdirSync(base,{recursive:true});
  const match=compare(config,undefined,true);
  assert.deepEqual(match.row,row,'重演与轻记录不符');
  const {A,B}=match;
  const {makeCandidate,target}=policyFor(row.experiment);
  const candidate=makeCandidate(row.mode);
  const point={handIndex,decisionIndex,player,a:first.a,b:first.b};
  // Verify both complete match records before admitting a lesson.
  assert.deepEqual(firstDifference(A,B),point);
  const shadow=scan(A,player,(v,actions)=>target(v,row.mode)?candidate(v,actions):null);
  assert.equal(shadow.length,a.changes);
  assert.deepEqual([shadow[0].handIndex,shadow[0].decisionIndex],[handIndex,decisionIndex]);
  const {view,actions}=snapshot(A,handIndex,decisionIndex);
  const analysis=explain(view,actions,row.mode,row.experiment);
  assert(analysis.target);
  assert.deepEqual([analysis.a,analysis.b],[first.a,first.b]);
  write(join(base,'view.json'),{view,actions});
  write(join(base,'analysis.json'),analysis);
  A.lineup=config.lineup;
  B.lineup=config.lineup.map((name,i)=>i===player?b.version:name);
  A.experiment=B.experiment=row.experiment;
  for(const [side,g] of Object.entries({A,B}))write(join(base,side+'.json'),JSON.stringify(g)+'\n');
  const {samples,seed0}=plan.diagnostics;
  const fork=counterfactual(A,{handIndex,decisionIndex,alternative:first.b,lineup:config.lineup,
    samples,seed0:seed0+index*samples});
  assert.deepEqual([fork.observed.a.rank,fork.observed.a.score,fork.observed.a.handPoints],
    [a.rank,a.scores[player],first.deltaA]);
  const hand=A.hands[handIndex],other=B.hands[handIndex];
  function outcome(h){
    return {type:h.type,loser:h.loser,winners:h.winners,dealt:h.loser===player?h.wins[0].tile:null,
      wins:h.wins.map(w=>({tile:w.tile,yaku:w.yaku,player:w.player,points:w.points}))};
  }
  const info={id,kind,key,why,...config,first,fork,A:outcome(hand),B:outcome(other),
    final:[a,b].map(x=>({rank:x.rank,score:x.scores[player],changes:x.changes,hands:x.hands})),
    classification:'同一合法动作集上的评分分歧'};
  write(join(base,'outcome.json'),info);
  return info;
}
function lessons(plan,out){
  const {summary,rows}=loadStage(out,plan,'exploreAB');
  const dir=join(out,'exploreAB'),base=join(dir,'cases');
  const {selected,losses}=select(rows,plan.diagnostics);
  write(join(dir,'losses.jsonl'),losses.map(x=>JSON.stringify(x)).join('\n')+'\n');
  const notes=selected.map((item,i)=>{
    console.error('重演与换打 '+(i+1)+'/'+selected.length+' · '+item.row.seed+' r'+item.row.rotation);
    return lesson(item,i,plan,base);
  });
  const cert={study:summary.study,pairsHash:summary.pairsHash,verifiedPairs:notes.length,
    queued:losses.length,losses:notes.filter(x=>x.kind==='败局').length,
    controls:notes.filter(x=>x.kind==='对照').length,ids:notes.map(x=>x.id)};
  write(join(dir,'review-check.json'),cert);
  return cert;
}
module.exports={situation,reasons,select,lessons};
