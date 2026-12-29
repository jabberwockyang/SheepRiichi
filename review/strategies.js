'use strict';
const v1=require('./policy');
const {createBot}=require('../bots');
const tuned=require('../tuned.json');

// Re-evaluate from the live public observation at each decision. Once a
// declaration is accepted the original policy takes over, even mid-hand.
function target(v,mode){
  return v1.target(v,mode)&&!v.locked&&!v.opponents.some(o=>o.riichi);
}
function makeCandidate(mode='hanchan'){
  const normal=createBot('tuned'),narrow=createBot('tuned',{defense:tuned.defense/1.5});
  return (v,actions)=>(target(v,mode)?narrow:normal)(v,actions);
}
const policies=new Map([
  ['S4-lead-v1',{name:'S4-lead-v1',...v1}],
  ['S4-lead-v2',{name:'S4-lead-v2',target,makeCandidate}]
]);
function policyFor(name='S4-lead-v1'){
  const entry=policies.get(name);
  if(!entry)throw Error('未知候选版本 '+name);
  return entry;
}
module.exports={policyFor,isCandidate:name=>policies.has(name)};
