'use strict';
const assert=require('node:assert/strict');
const {orders,table}=require('./paired');
const {policyFor}=require('./strategies');
const sum=xs=>xs.reduce((x,y)=>x+y,0);
const mean=xs=>sum(xs)/xs.length;

function validate(plan){
  const {opponentPool:pool,orderCount,stages,priorSeeds,diagnostics}=plan;
  assert.equal(plan.mode,'hanchan');assert.equal(plan.reds,true);
  assert.equal(plan.heroSlot,0);assert.equal(plan.baseline,'tuned');
  assert.deepEqual(plan.seatRotations,[0,1,2,3]);
  const version=policyFor(plan.experiment).name;
  const expected={...require('./plan.json').candidate};
  if(version==='S4-lead-v2'){
    expected.only+=', nobody in riichi (including self)';
    expected.requireNoRiichi=true;
    assert.deepEqual(priorSeeds.slice(0,require('./plan-v2.json').priorSeeds.length),
      require('./plan-v2.json').priorSeeds,'缺少 v1 及历史实验种子');
  }
  assert.deepEqual(plan.candidate,expected);
  assert(pool.every(x=>['attack','balance','defend','efficiency','sheep'].includes(x)));
  assert(pool.length>=3&&new Set(pool).size===pool.length);
  assert.equal(orders(pool).length,orderCount);
  assert.deepEqual(stages.map(s=>s.name),['smokeAA','exploreAB','confirmAB']);
  const used=priorSeeds.slice();
  function reserve(name,seed0,count){
    assert(Number.isInteger(seed0)&&seed0>=0&&Number.isInteger(count)&&count>0&&seed0+count<=2**32);
    for(const p of used){
      assert(Number.isInteger(p.seed0)&&Number.isInteger(p.count)&&p.count>0);
      assert(seed0+count<=p.seed0||p.seed0+p.count<=seed0,name+' 与 '+p.name+' 种子重叠');
    }
    used.push({name,seed0,count});
  }
  for(const s of stages){
    assert(Number.isInteger(s.repeatsPerOrder)&&s.repeatsPerOrder>=2);
    assert.equal(s.groups,s.repeatsPerOrder*orderCount);
    assert.equal(s.pairedMatches,s.groups*4);
    reserve(s.name,s.seed0,s.groups);
  }
  assert(Number.isInteger(diagnostics.samples)&&diagnostics.samples>=2);
  assert(diagnostics.caseLimit===10&&diagnostics.counterLimit===3);
  reserve('diagnostics',diagnostics.seed0,diagnostics.samples*13);
  assert(Number.isFinite(plan.gates.upper95RankDifferenceExclusive)&&Number.isFinite(plan.gates.upper95LastRateDifferenceInclusive));
  return used;
}

function audit(plan,stage,t,rows,timing){
  assert.equal(rows.length,4,'轮座不完整');
  for(const [r,row] of rows.entries()){
    const {a,b,first,...config}=row;
    assert.deepEqual(config,table(plan,stage,t,r),'座次、种子或版本不符');
    assert.equal(a.version,'tuned');
    assert.equal(b.version,stage.name==='smokeAA'?'tuned':plan.experiment);
    for(const x of [a,b]){
      if(plan.experiment==='S4-lead-v2'){
        assert(Number.isInteger(x.blockedByRiichi)&&x.blockedByRiichi>=0&&x.hits+x.blockedByRiichi<=x.invocations);
      }
      assert.equal(sum(x.scores),100000);
      assert.equal(x.net,x.scores[row.hero]-25000);
      assert.deepEqual(x.ranks,x.scores.map((s,i)=>1+x.scores.filter((y,j)=>y>s||y===s&&j<i).length));
      assert.equal(x.rank,x.ranks[row.hero]);
      assert(x.changes>=0&&x.changes<=x.hits&&x.hits<=x.invocations&&x.invocations<=x.decisions);
      assert(x.dealIns>=0&&x.dealIns<=x.hands&&x.hands>0);
    }
    assert.equal(!!first,a.decisionHash!==b.decisionHash);
    assert.equal(!!first,a.changes>0&&b.changes>0);
    if(first){
      if(plan.experiment==='S4-lead-v2')assert.equal(first.riichi,0);
      assert(['draw','call'].includes(first.phase));
      assert.equal(first.player,row.hero);
      assert.notDeepEqual(first.a,first.b);
      assert(first.lead>0&&first.lead<3000&&first.player!==3);
    }else assert.deepEqual({...a,version:b.version},b);
    if(stage.name==='smokeAA')assert.deepEqual(a,b);
  }
  for(const k of ['a','b'])assert.equal(sum(Object.values(timing[k])),sum(rows.map(r=>r[k].invocations)));
}

// Input is in schedule order. The four rotations are one independent unit.
function interval(rows,K,delta){
  assert(rows.length%(4*K)===0);
  const blocks=Array.from({length:K},()=>[]);
  for(let i=0;i<rows.length;i+=4)blocks[(i/4)%K].push(mean(rows.slice(i,i+4).map(delta)));
  const n=rows.length/4,d=mean(blocks.flat());
  if(n<2*K)return {difference:d,ci95:null,degenerate:true};
  const variance=sum(blocks.map(xs=>{
    const m=mean(xs);
    return xs.length*sum(xs.map(x=>(x-m)**2))/(xs.length-1);
  }));
  const se=Math.sqrt(variance)/n;
  return {difference:d,se,ci95:[d-1.96*se,d+1.96*se],degenerate:se===0};
}

function summarize(plan,stage,groups){
  assert.equal(groups.length,stage.groups,'缺少种子组');
  groups.forEach(({rows,timing},i)=>audit(plan,stage,i,rows,timing));
  const rows=groups.flatMap(g=>g.rows),changed=rows.filter(r=>r.first),n=rows.length;
  const count=(arr,p)=>arr.filter(p).length;
  function side(k){
    const data=rows.map(r=>r[k]),total=f=>sum(data.map(f));
    const hands=total(x=>x.hands),dealIns=total(x=>x.dealIns),invocations=total(x=>x.invocations);
    const hist={};
    for(const g of groups)for(const [us,num] of Object.entries(g.timing[k]))hist[us]=(hist[us]||0)+num;
    let acc=0;
    const us=Object.keys(hist).map(Number).sort((a,b)=>a-b).find(u=>(acc+=hist[u])>=Math.ceil(.95*invocations));
    return {version:data[0].version,hands,dealIns,dealInRate:dealIns/hands,
      ...(plan.experiment==='S4-lead-v2'?{blockedByRiichi:total(x=>x.blockedByRiichi)}:{}),
      rank:total(x=>x.rank)/n,firstRate:count(data,x=>x.rank===1)/n,lastRate:count(data,x=>x.rank===4)/n,
      meanFinalNet:total(x=>x.net)/n,hits:total(x=>x.hits),hitMatches:count(data,x=>x.hits),
      changes:total(x=>x.changes),invocations,p95DecisionMs:us/1000};
  }
  const a=side('a'),b=side('b');
  const rank=interval(rows,plan.orderCount,x=>x.b.rank-x.a.rank);
  const lastPP=interval(rows,plan.orderCount,x=>100*((x.b.rank===4)-(x.a.rank===4)));
  const firstPP=interval(rows,plan.orderCount,x=>100*((x.b.rank===1)-(x.a.rank===1)));
  const delta={rank,lastPP,firstPP,net:b.meanFinalNet-a.meanFinalNet,
    dealInPP:100*(b.dealInRate-a.dealInRate),p95Ms:b.p95DecisionMs-a.p95DecisionMs};
  const outcomes=xs=>({better:count(xs,x=>x.a.rank>x.b.rank),same:count(xs,x=>x.a.rank===x.b.rank),
    worse:count(xs,x=>x.a.rank<x.b.rank)});
  const thresholds=plan.gates,limit=100*thresholds.upper95LastRateDifferenceInclusive;
  const changedSeeds=new Set(changed.map(x=>x.seed)).size;
  const nonzeroRankSeeds=new Set(rows.filter(x=>x.a.rank!==x.b.rank).map(x=>x.seed)).size;
  let verdict='开发观察';
  if(stage.name==='smokeAA')verdict='自检通过';
  if(stage.name==='confirmAB'){
    verdict='证据不足，保留原版';
    if(!rank.degenerate&&rank.ci95[0]>0||!lastPP.degenerate&&lastPP.ci95[0]>limit)verdict='放弃本轮候选';
    else if(!rank.degenerate&&!lastPP.degenerate&&nonzeroRankSeeds>=10&&
      rank.ci95[1]<thresholds.upper95RankDifferenceExclusive&&lastPP.ci95[1]<=limit)verdict='达到数值门槛，需核对测试后再建议采用';
  }
  return {stage:stage.name,groups:groups.length,pairs:n,a,b,delta,changedMatches:changed.length,
    changedSeeds,nonzeroRankSeeds,all:outcomes(rows),changed:outcomes(changed),verdict};
}
module.exports={validate,audit,interval,summarize};
