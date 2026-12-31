'use strict';
// Repeat the archived diagnostic without loading the handoff or its answer key.
const assert=require('node:assert/strict');
const {isDeepStrictEqual:same}=require('node:util');
const {join}=require('node:path');
const {read}=require('./data');
const {playHand}=require('../referee');
const {verify}=require('../arena');
const {createBot}=require('../bots');
const {policyFor}=require('../review/strategies');
const {snapshot}=require('../review/replay');
const {explain}=require('../review/explain');
const R=require('../riichi');
const dir=n=>join(__dirname,'..','results','S4-lead-v'+n,'exploreAB');
const game=(n,id)=>read(join(dir(n),'cases',id,'A.json'));
function risk(v,tiles){
  const melds=v.melds.flatMap(m=>R.group(m).tiles);
  const seen=R.count([...v.hand,...melds,...v.visible,...v.indicators,...v.river,...v.opponents.flatMap(o=>o.river)]);
  const doras=v.indicators.map(t=>R.dora(R.idx(t))),others=R.threats(v);
  return tiles.map(t=>R.danger(t,{seen,doras},others).value);
}
function measure(n){
  const stats={matches:0,positions:0,choices:0,baselineReplayDisagreements:0,riskChangesAfterReverse:0,
    tunedChangesAfterReverse:0,v2ChangesAfterReverse:0,positionsWithRiskChangeAfterRotation:0,tunedChangesAfterRotation:0};
  for(const id of read(join(dir(n),'review-check.json')).ids){
    const g=game(n,id),seat=(4-Number(id.split('-r')[1]))%4;
    const a=createBot('tuned'),b=policyFor('S4-lead-v2').makeCandidate(g.mode);
    assert.equal(verify(g).verified,g.hands.length);
    stats.matches++;
    for(const h of g.hands){
      let j=0;
      const bots=[0,1,2,3].map(i=>(v,actions)=>{
        const recorded=h.replay.decisions[j++];
        assert.equal(recorded.player,i);
        const tiles=[...new Set(actions.filter(x=>x.type==='discard'&&!x.riichi).map(x=>x.tile))];
        if(i!==seat||tiles.length<2||!['draw','call'].includes(v.phase))return recorded.action;
        const edit=f=>({...v,opponents:v.opponents.map((o,k)=>({...o,river:f(o,k)}))});
        const rev=edit(o=>o.river.slice().reverse());
        if(same(v,rev))return recorded.action;
        const shift=edit((o,k)=>v.opponents[(k+1)%3].river.slice());
        const before=risk(v,tiles),after=risk(rev,tiles),pick=a(v,actions);
        stats.positions++;stats.choices+=tiles.length;
        stats.baselineReplayDisagreements+=+!same(pick,recorded.action);
        stats.riskChangesAfterReverse+=after.filter((x,k)=>x!==before[k]).length;
        stats.tunedChangesAfterReverse+=+(pick!==a(rev,actions));
        stats.v2ChangesAfterReverse+=+(b(v,actions)!==b(rev,actions));
        stats.positionsWithRiskChangeAfterRotation+=+!same(before,risk(shift,tiles));
        stats.tunedChangesAfterRotation+=+(pick!==a(shift,actions));
        return recorded.action;
      });
      assert.deepEqual(playHand({...h.replay.start,bots,trace:true}),h);
    }
  }
  return stats;
}
function sixPin(){
  const id='152000213-r2',g=game(2,id),handIndex=8,decisionIndex=55;
  const {view,actions,action}=snapshot(g,handIndex,decisionIndex);
  const row=explain(view,actions,g.mode,'S4-lead-v2').rows.find(x=>x.tile==='6p');
  const reply=snapshot(g,8,56);
  assert.equal(reply.view.player,1);
  assert.equal(reply.action.type,'ron');
  const hidden=reply.view.hand.slice(0,-1),groups=reply.view.melds.map(R.group);
  const fixed=R.count(groups.flatMap(m=>m.tiles));
  assert.equal(R.pack(hidden.sort(R.cmp)),'6p678s');
  const upstreamWaits=R.waitsOf(R.count(hidden),{groups,fixed}).map(R.code);
  return {id,handIndex,decisionIndex,hero:view.player,upstreamMelds:view.opponents[2].melds,
    recordedDiscard:action.tile,oldRiskIndex:row.risk,upstreamReasons:row.danger[2].reasons,
    heroShantenAfterDiscard:row.shanten,labelsOnly:{upstreamWaits,
      legalRonOn6p:reply.view.hand.at(-1)==='6p'&&reply.actions.some(x=>x.type==='ron'),heroDelta:g.hands[8].delta[view.player]}};
}
function history(){
  const v1=measure(1),v2=measure(2);
  const total=Object.fromEntries(Object.keys(v1).map(k=>[k,v1[k]+v2[k]]));
  return {reference:require('./plan.json').referenceCommit,v1,v2,total,case6p:sixPin()};
}
if(require.main===module){
  const data=history();
  assert.deepEqual(data,require('../results/RiverRead-v1/history.json'));
  console.log('Historical reversal, cyclic rotation and 6p fixture reproduced.',data.total);
}
module.exports={history};
