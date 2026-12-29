'use strict';
const assert=require('node:assert/strict');
const {validate}=require('./statistics');

// After the target hand, both arms use the same XOR-derived match seed.
// An aligned power-of-two block maps to one block of the same size.
function ledger(plan){
  const used=validate(plan);
  const {seed0,samples,caseLimit,counterLimit}=plan.diagnostics;
  const end=seed0+samples*(caseLimit+counterLimit);
  for(let start=seed0;start<end;){
    let count=1;
    while(start%(2*count)===0&&start+2*count<=end)count*=2;
    const next=Math.floor(((start^0x31245678)>>>0)/count)*count;
    for(const p of used)assert(next+count<=p.seed0||p.seed0+p.count<=next,
      '重洗后的续局种子与 '+p.name+' 重叠');
    used.push({name:'diagnostics-next',seed0:next,count});
    start+=count;
  }
  return used.map((x,i)=>i<plan.priorSeeds.length?x:{...x,name:plan.experiment+'/'+x.name});
}
module.exports={ledger};
