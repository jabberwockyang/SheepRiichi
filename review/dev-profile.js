'use strict';
// Only development rows are profiled. Recover the first shared observation
// without storing another set of private full-wall traces.
const assert=require('node:assert/strict');
const {playHand}=require('../referee');
const {playMatch}=require('../match');
const {createBot}=require('../bots');
const {digest}=require('./paired');
const {explain}=require('./explain');

function firstProfile(row){
  const {stage,seed,mode,reds,hero,lineup,first:f,experiment}=row;
  assert.equal(stage,'exploreAB');
  let i=-1,j,profile;
  const decisions=[];
  const bots=lineup.map((name,seat)=>{
    const bot=createBot(name);
    return (v,actions)=>{
      const action=bot(v,actions);
      decisions.push([i,j,seat,action]);
      if(i===f.handIndex&&j===f.decisionIndex){
        assert.equal(seat,hero);
        const e=explain(v,actions,mode,experiment);
        assert(e.target);
        assert.deepEqual([action,e.a,e.b],[f.a,f.a,f.b]);
        const feature=move=>{
          const r=e.rows.find(x=>x.tile===move.tile);
          return {tile:r.tile,shanten:r.shanten,ukeire:r.ukeire,risk:r.risk,lostDora:r.lostDora,
            scoredA:r.A.scanned,scoredB:r.B.scanned};
        };
        const a=feature(f.a),b=feature(f.b);
        profile={seed,rotation:row.rotation,handIndex:i,decisionIndex:j,a,b,
          changedScan:e.rows.some(r=>r.A.scanned!==r.B.scanned)};
      }
      j++;
      return action;
    };
  });
  const game=playMatch({seed,mode,reds,bots},opts=>{i++;j=0;return playHand(opts)});
  assert.equal(digest(decisions),row.a.decisionHash);
  assert.deepEqual(game.scores,row.a.scores);
  assert(profile);
  return profile;
}
function profiles(rows){
  return rows.map(x=>x.first?{...x,first:{...x.first,profile:firstProfile(x)}}:x);
}
module.exports={profiles};
