'use strict';
const assert=require('node:assert/strict');
const {isDeepStrictEqual:same}=require('node:util');
const {createHash}=require('node:crypto');
const {isMainThread,parentPort,workerData}=require('node:worker_threads');
const {createBot}=require('../bots');
const {playMatch}=require('../match');
const {playHand}=require('../referee');
const {policyFor}=require('./strategies');
const {target:narrowLead}=require('./policy');
const seats=[0,1,2,3];
const orders=pool=>pool.flatMap(a=>pool.filter(b=>b!==a).flatMap(b=>
  pool.filter(c=>c!==a&&c!==b).map(c=>[a,b,c])));
const rankAt=(scores,i)=>1+scores.filter((x,j)=>x>scores[i]||x===scores[i]&&j<i).length;
const leadOf=v=>v.scores[0]-Math.max(...v.scores.slice(1));
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');

function table(plan,stage,t,r){
  const k=t%plan.orderCount;
  const order=['tuned',...orders(plan.opponentPool)[k]];
  const lineup=seats.map(i=>order[(i+r)%4]);
  return {experiment:plan.experiment,stage:stage.name,mode:plan.mode,reds:plan.reds,
    seed:stage.seed0+t,orderIndex:k,repeatIndex:Math.floor(t/plan.orderCount),rotation:r,
    hero:(4-r)%4,lineup};
}

// The match callback is an observer. Neither a policy nor a shadow policy sees
// anything except the exact two arguments of a referee decision.
function runSide(config,candidate,{trace=false,timing=null}={}){
  const {hero,lineup,mode,seed,reds}=config;
  const {name:version,makeCandidate,target}=policyFor(config.experiment);
  const v2=version==='S4-lead-v2';
  const shadow=candidate||config.stage==='smokeAA'?createBot('tuned'):makeCandidate(mode);
  const choices=[],changes=[],starts=[];
  let handIndex=-1,decisionIndex,hits=0,invocations=0,blockedByRiichi=0;
  const bots=lineup.map((name,i)=>{
    const policy=i===hero&&candidate?makeCandidate(mode):createBot(name);
    return (v,actions)=>{
      const j=decisionIndex++;
      let action;
      if(i===hero){
        const before=process.hrtime.bigint();
        action=policy(v,actions);
        const us=Math.ceil(Number(process.hrtime.bigint()-before)/1000);
        if(timing)timing[us]=(timing[us]||0)+1;
        invocations++;
        if(v2&&narrowLead(v,mode)&&(v.locked||v.opponents.some(o=>o.riichi))){
          blockedByRiichi++;
          assert(!target(v,mode));
          if(candidate)assert.equal(action,shadow(v,actions),'立直后未恢复原版');
        }
        if(target(v,mode)){
          hits++;
          // This extra evaluation is excluded from the timed call and has no
          // effect on either game. Both policies are deterministic/stateless.
          const other=shadow(v,actions);
          assert(actions.includes(other));
          if(other!==action){
            const [a,b]=candidate?[other,action]:[action,other];
            changes.push({handIndex,decisionIndex:j,player:i,a,b,phase:v.phase,
              lead:leadOf(v),score:v.scores[0],remain:v.remain,honba:v.honba,sticks:v.sticks,
              riichi:v.opponents.filter(o=>o.riichi).length,maxCalls:Math.max(...v.opponents.map(o=>o.calls))});
          }
        }
      }else action=policy(v,actions);
      assert(actions.includes(action),'策略返回了裁判列表之外的动作');
      choices.push([handIndex,j,i,action]);
      return action;
    };
  });
  const game=playMatch({bots,seed,mode,reds,trace},opts=>{
    handIndex++;decisionIndex=0;
    starts.push(opts.scores);
    return playHand(opts);
  });
  let dealIns=0,maxDealIn=0,dealHand=null;
  const south4=[];
  game.hands.forEach((h,i)=>{
    if(h.loser===hero){
      dealIns++;
      if(-h.delta[hero]>maxDealIn){maxDealIn=-h.delta[hero];dealHand=i}
    }
    if(h.round===2&&h.dealer===3){
      const x=starts[i],score=x[hero],lead=score-Math.max(...x.filter((_,j)=>j!==hero));
      south4.push({i,score,lead,rank:rankAt(x,hero),delta:h.delta[hero],dealIn:h.loser===hero});
    }
  });
  const summary={version:candidate?version:'tuned',scores:game.scores,ranks:game.ranks,
    hands:game.hands.length,reason:game.reason,rank:game.ranks[hero],net:game.scores[hero]-25000,
    dealIns,maxDealIn,dealHand,south4,finalStartRank:rankAt(starts.at(-1),hero),
    hits,changes:changes.length,invocations,decisions:choices.length,decisionHash:digest(choices)};
  if(v2)summary.blockedByRiichi=blockedByRiichi;
  return {game,choices,changes,summary};
}
function compare(config,timing={a:{},b:{}},trace=false){
  const ab=config.stage!=='smokeAA';
  const play=side=>runSide(config,side==='b'&&ab,{timing:timing[side],trace});
  // Alternate which side pays the cold-cache cost. Both are always played.
  let left,right;
  if(config.rotation%2){right=play('b');left=play('a')}else{left=play('a');right=play('b')}
  const a=left.summary,b=right.summary;
  let first=null;
  if(a.decisionHash===b.decisionHash){
    if(!ab)assert.deepEqual(left.choices,right.choices);
    assert.deepEqual(left.game,right.game);
    if(ab)assert.equal(a.changes+b.changes,0,'同路径不应有异选');
  }else{
    assert(ab,'A/A 动作分歧');
    const index=left.choices.findIndex((d,i)=>!same(d,right.choices[i]));
    assert(index>=0&&right.choices[index]);
    first=left.changes[0];
    assert(first,'非目标局面分歧');
    assert.deepEqual(first,right.changes[0]);
    const pos=[first.handIndex,first.decisionIndex,config.hero];
    assert.deepEqual(left.choices[index],[...pos,first.a]);
    assert.deepEqual(right.choices[index],[...pos,first.b]);
    assert.deepEqual(left.game.hands.slice(0,first.handIndex),right.game.hands.slice(0,first.handIndex));
    const h=left.game.hands[first.handIndex];
    first={...first,deltaA:h.delta[config.hero],deltaB:right.game.hands[first.handIndex].delta[config.hero],
      dealtA:h.loser===config.hero,dealtB:right.game.hands[first.handIndex].loser===config.hero};
  }
  const row={...config,a,b,first};
  return trace?{row,A:left.game,B:right.game}:row;
}

function group(plan,stage,t){
  const timing={a:{},b:{}},rows=seats.map(r=>compare(table(plan,stage,t,r),timing));
  return {t,rows,timing};
}
if(!isMainThread&&workerData?.reviewWorker){
  const {plan,stage}=workerData;
  parentPort.on('message',t=>parentPort.postMessage(group(plan,stage,t)));
}
module.exports={orders,table,runSide,compare,group,digest};
