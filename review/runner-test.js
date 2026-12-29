'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const {group,orders,digest,table}=require('./paired');
const {execute,recover,identity}=require('./runner');
const {audit,interval,validate,summarize}=require('./statistics');
const {ledger}=require('./ledger');
const plan=require('./plan.json');
const eq=assert.deepEqual;
async function test(){
  validate(plan);
  const reserved=ledger(plan).filter(x=>x.name.endsWith('/diagnostics-next'));
  const next=Array.from({length:plan.diagnostics.samples*13},(_,i)=>(plan.diagnostics.seed0+i)^0x31245678);
  eq(new Set(reserved.flatMap(x=>Array.from({length:x.count},(_,i)=>x.seed0+i))),new Set(next));
  const overlap=structuredClone(plan);
  overlap.priorSeeds.push({name:'old',seed0:next.at(-1),count:1});
  assert.throws(()=>ledger(overlap),/续局种子/);
  const collision=structuredClone(plan);collision.stages[2].seed0=plan.stages[1].seed0;
  assert.throws(()=>validate(collision),/重叠/);
  const historical=structuredClone(plan);historical.stages[1].seed0=97600000;
  assert.throws(()=>validate(historical),/重叠/);
  const v2=require('./plan-v2.json');
  eq(v2.priorSeeds,ledger(plan));
  ledger(v2);
  const oldRange=structuredClone(v2);
  oldRange.stages[2].seed0=plan.stages[2].seed0;
  assert.throws(()=>ledger(oldRange),/重叠/);
  assert.throws(()=>ledger({...v2,candidate:plan.candidate}));
  assert.throws(()=>ledger({...v2,experiment:'unknown'}),/未知候选/);
  const lineup=orders(plan.opponentPool);
  eq(lineup.length,60);eq(new Set(lineup.map(x=>x.join())).size,60);
  eq(lineup[0],['attack','balance','defend']);
  const stage={...plan.stages[1],seed0:120000000};
  for(const i of [0,59,60,719])for(const r of [0,1,2,3]){
    const x=table(plan,stage,i,r);
    eq(x.hero,(4-r)%4);eq(x.lineup[x.hero],'tuned');eq(x.seed,120000000+i);
    eq(x.repeatIndex,Math.floor(i/60));eq(x.orderIndex,i%60);
  }
  const blocks=[];
  // Use reserved development fixtures outside all three planned intervals.
  const indices=[0,7,11,50];
  await execute(plan,stage,indices,2,b=>blocks.push(b));
  for(const b of blocks){
    const single=group(plan,stage,b.t);
    eq(single.rows,b.rows);
    audit(plan,stage,b.t,b.rows,b.timing);
  }
  // Identical test-only seats and seeds exercise the v2 worker selector.
  await execute(v2,stage,indices,2,b=>{
    eq(group(v2,stage,b.t).rows,b.rows);
    audit(v2,stage,b.t,b.rows,b.timing);
    assert(b.rows.every(x=>x.b.version==='S4-lead-v2'));
  });
  const s=blocks[0];
  assert.throws(()=>audit(plan,stage,s.t,s.rows.slice(1),s.timing));
  assert.throws(()=>audit(plan,stage,s.t,[s.rows[0],...s.rows.slice(0,3)],s.timing));
  assert.throws(()=>summarize(plan,stage,blocks));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sheep-review-')),file=path.join(dir,'partial');
  const key=digest(identity(plan));
  const line=JSON.stringify({key:digest([key,s]),block:s})+'\n';
  fs.writeFileSync(file,line+'{"broken":');
  eq(recover(file,plan,stage,key).get(s.t),s);
  eq(fs.readFileSync(file,'utf8'),line);
  assert.throws(()=>recover(file,plan,stage,'different'));
  fs.appendFileSync(file,line);
  assert.throws(()=>recover(file,plan,stage,key),/重复/);
  fs.unlinkSync(file);fs.rmdirSync(dir);
  // Two strata with block means [1,3] and [4,4]. SE=sqrt(2*2+2*0)/4.
  const sample=[1,4,3,4].flatMap(m=>[m-1,m+1,m,m]);
  const ci=interval(sample,2,x=>x);
  eq(ci.difference,3);eq(ci.se,.5);eq(ci.ci95,[3-.98,3+.98]);
  assert(interval(sample,2,()=>0).degenerate);
  console.log('Paired tests passed: seed ledger, all seats, stratified SE, single/multithread equivalence, partial group and duplicate checks.');
}
test().catch(e=>{console.error(e);process.exitCode=1});
