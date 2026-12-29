'use strict';
// S4-lead-v1. The wrapper sees the same public observation and legal options
// as tuned. Targeting discards only keeps the call and riichi rules intact.
const {createBot}=require('../bots');
const tuned=require('../tuned.json');

function target(v,mode='hanchan'){
  if(mode!=='hanchan'||!v.lastHand||v.round!==2||v.dealer!==3||v.player===v.dealer||
     (v.phase!=='draw'&&v.phase!=='call'))return false;
  const lead=v.scores[0]-Math.max(v.scores[1],v.scores[2],v.scores[3]);
  return lead>0&&lead<3000;
}
function makeCandidate(mode='hanchan'){
  const normal=createBot('tuned');
  // play() still sees lastHand and leading. Cancel its 1.5 factor just once.
  const narrow=createBot('tuned',{defense:tuned.defense/1.5});
  return (view,actions)=>(target(view,mode)?narrow:normal)(view,actions);
}
module.exports={target,makeCandidate};
