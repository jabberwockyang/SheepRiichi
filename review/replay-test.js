'use strict';
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {playMatch}=require('../match');
const {createBot}=require('../bots');
const {snapshot,scan,firstDifference,compareAt,counterfactual}=require('./replay');
const eq=assert.deepStrictEqual;

// Independent deterministic fixture. The second replacement draw in this
// hand follows an added kan and a concealed kan. Change a single discard by
// running all four policies from the start, then compare the replay fork.
const lineup=['tuned','attack','balance','defend'];
function match(seed,intervene=false){
  let used=false;
  const bots=lineup.map((name,i)=>{
    const bot=createBot(name);
    return (v,actions)=>{
      if(intervene&&!used&&i===2&&v.rinshan&&v.remain===40){
        used=true;
        return actions.find(x=>x.type==='discard'&&x.tile==='3m');
      }
      return bot(v,actions);
    };
  });
  const game=playMatch({bots,seed,mode:'hanchan',trace:true});
  eq(used,intervene);
  return game;
}
const a=match(4),b=match(4,true),original=structuredClone(a);
const handIndex=7,decisionIndex=34,player=2;
const at=snapshot(a,handIndex,decisionIndex);
eq([at.view.player,at.view.remain,at.view.rinshan,at.action.tile],[2,40,true,'1s']);
const alternative=at.actions.find(x=>x.tile==='3m');
eq(firstDifference(a,b),{handIndex,decisionIndex,player,a:at.action,b:alternative});
eq(firstDifference(a,original),null);
assert.throws(()=>firstDifference(a,match(1)),/种子/);
assert.throws(()=>snapshot(a,-1,0),/局索引/);
assert.throws(()=>snapshot(a,0,a.hands[0].replay.decisions.length),/决策索引/);
const broken=structuredClone(a);
broken.hands[handIndex].delta[0]+=100;
assert.throws(()=>snapshot(broken,handIndex,decisionIndex),/不符/);
assert.throws(()=>firstDifference(a,broken),/不符/);

// The shadow policy receives exactly the referee arguments. It cannot see
// the chosen historical action or modify the observation saved for review.
let visited=0;
const changes=scan(a,player,function(v,actions){
  visited++;
  eq(arguments.length,2);
  eq(v.player,player);
  assert(!['seed','wall','replay','action','rank','ura'].some(k=>k in v));
  assert(v.opponents.every(o=>!('hand' in o)));
  if(!v.rinshan||v.remain!==40)return null;
  const pick=actions.find(x=>x.tile==='3m');
  v.scores.fill(-1);v.hand.length=0;actions.length=0;
  return pick;
});
eq(visited,a.hands.flatMap(h=>h.replay.decisions).filter(d=>d.player===player).length);
eq(changes,[{handIndex,decisionIndex,player,view:at.view,actions:at.actions,a:at.action,b:alternative}]);
eq(scan(a,player,createBot(lineup[player])),[]);
assert.throws(()=>scan(a,player,()=>({type:'discard',tile:'9z'})),/非法动作/);

const opts={handIndex,decisionIndex,alternative,lineup,samples:4,seed0:42};
const report=counterfactual(a,opts);
for(const [game,result] of [[a,report.observed.a],[b,report.observed.b]]){
  const {delta,winners,loser}=game.hands[handIndex],rank=game.ranks[player];
  eq(result,{rank,score:game.scores[player],handPoints:delta[player],dealIn:+(loser===player),
    win:+winners.includes(player),first:+(rank===1),last:+(rank===4),hands:game.hands.length});
}
const s=report.sampling;
eq([s.start,s.end,s.liveCount],[80,120,40]);
eq(s.better+s.tied+s.worse,s.samples);
eq(s.rank.difference,s.rank.b-s.rank.a);
eq(counterfactual(a,opts),report);
eq(counterfactual(a,{...opts,samples:0}).sampling,null);
assert.throws(()=>counterfactual(a,{...opts,alternative:at.action}),/替换动作/);
assert.throws(()=>counterfactual(a,{...opts,alternative:{type:'ron'}}),/合法选择/);
assert.throws(()=>counterfactual(a,{...opts,seed0:2**32-1}),/种子/);
assert.throws(()=>counterfactual(a,{...opts,lineup:Array(4).fill('random')}),/随机策略/);
eq(a,original);
console.log('Replay passed: decision coordinates, private shadow scan, full-match fork, two kans, invalid inputs.');

if(process.env.LAB){
  const read=(seed,side)=>require(resolve(process.env.LAB,'WitchLab','pairs',seed+'-'+side+'.json'));
  for(const [seed,i,j,claim,discard] of [[91300002,11,43,'9p','3s'],[91300033,8,6,'8m','3p']]){
    const [base,trial]=['tuned','trial'].map(side=>read(seed,side));
    const diff=firstDifference(base,trial);
    eq([diff.handIndex,diff.decisionIndex,diff.player,diff.a.type,diff.b.type,diff.b.tile],[i,j,0,'pass','chi',claim]);
    const next=trial.hands[i].replay.decisions.slice(j+1).find(d=>d.player===0);
    eq(next.action.tile,discard);
    if(seed!==91300033)continue;
    const pair=compareAt(base,trial,10,39);
    assert(pair.samePlayer&&pair.samePrefix&&pair.sameActions);
    eq(pair.differentViewFields,['scores']);eq(pair.differentStartFields,['scores']);
    eq([pair.a.action.tile,pair.b.action.tile,pair.b.view.remain],['7p','6m',36]);
    assert(pair.b.view.opponents[0].riichi&&pair.b.view.opponents[0].river.includes('6m'));
    eq(trial.hands[10].loser,0);
    eq(trial.hands[10].replay.events.at(-1).tile,'7m');
    const cf=counterfactual(trial,{handIndex:10,decisionIndex:39,alternative:pair.a.action,
      lineup:['tuned','defend','sheep','attack'],samples:12,seed0:58100000});
    eq([cf.sampling.start,cf.sampling.end,cf.sampling.liveCount],[86,122,36]);
    // Compare with the archived experimental results, independently of
    // whether a new strategy would ever select the forced alternative.
    const archive=require(resolve(process.env.LAB,'WitchLab/results/south4.json'));
    for(const [k,row] of archive.observed.entries()){
      const result=k===0?cf.observed.a:cf.observed.b;
      eq([result.rank,result.score,result.handPoints,result.dealIn],[row.rank,row.score,row.hand,row.deal]);
    }
  }
  console.log('Handoff replay passed: both chi divergences, later score-only difference, one-action South 4 replay.');
}
