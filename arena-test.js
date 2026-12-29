'use strict';
const assert=require('node:assert/strict'),cp=require('node:child_process'),path=require('node:path');
const {run,tune,verify,interval}=require('./arena');
const {game,roster}=require('./tournament');
const eq=assert.deepStrictEqual;
const sum=xs=>xs.reduce((a,b)=>a+b,0);
async function test(){
  for(const mode of ['hand','east','hanchan']){
    const opts={mode,bots:Array(4).fill('balance'),seed:1000,sets:2};
    const r=await run(opts);
    eq(r.slot1Adjusted,{n:2,mean:0,ci95:[0,0]});
    eq(r.games,8);eq(sum(Object.values(r.ends)),r.hands);
    for(const p of r.players){
      eq(p.adjusted,0);
      if(mode!=='hand'){eq(p.avgRank,2.5);eq(p.firstRate,.25);eq(p.lastRate,.25)}
    }
    const data={mode,seed:1000,reds:true,...game(roster(opts.bots),1000,0,mode,true,true)};
    eq(verify(data).verified,data.hands.length);
    const bad=structuredClone(data);
    bad.scores[0]++;
    assert.throws(()=>verify(bad));
    if(mode!=='hand'){
      data.hands.reverse();
      assert.throws(()=>verify(data),/起始状态/);
    }
  }
  const bots=['random',{name:'balance',params:{callMax:0}},'tuned','attack'];
  const opts={bots,sets:7,seed:2,reds:false};
  const one=await run(opts);
  eq(await run({...opts,workers:3}),one);
  eq(one.players[0].adjusted,one.slot1Adjusted.mean);
  eq(sum(one.players.map(x=>x.net))+one.carried,0);
  eq(one.players.map(x=>x.slot),[1,2,3,4]);
  eq(interval([5]),{n:1,mean:5,ci95:null});
  eq(interval([-1,1]),{n:2,mean:0,ci95:[-1.96,1.96]});
  const sweep=await tune({seed:23,sets:2,holdout:3});
  eq(sweep.totalHands,360);eq(sweep.supported,false);
  eq(sweep,await tune({seed:23,sets:2,holdout:3,workers:2}));
  eq([sweep.screen.seed,sweep.finals.seed,sweep.validation.seed],[23,25,31]);
  eq(sweep.validation.entries[1].params,sweep.candidate);
  eq(sweep.candidate,sweep.finals.entries.slice(1).sort((a,b)=>b.adjusted-a.adjusted)[0].params);
  const report=require('./results/search.json');
  eq(report.candidate,require('./tuned.json'));assert(report.supported);
  eq(report.totalHands,report.screen.hands+report.finals.hands+report.validation.hands);
  for(const invalid of [{sets:0},{workers:-1},{bots:['unknown',...bots.slice(1)]},{bots:bots.slice(1)},
    {mode:'south'},{seed:-1},{seed:2**32-1,sets:2}]){
    await assert.rejects(run(invalid));
  }
  await assert.rejects(tune({seed:2**32-1}));
  const cli=(...args)=>cp.spawnSync(process.execPath,[path.join(__dirname,'arena.js'),...args],{encoding:'utf8'});
  const parsed=JSON.parse(cli('play','--mode','east','--bots','tuned,balance,attack,defend','--seed','5','--no-reds').stdout);
  eq(parsed.reds,false);eq(verify(parsed).verified,parsed.hands.length);
  eq(cli('run','--unknown').status,1);
  eq(cli('run','--sets','-1').status,1);
  eq(cli('run','--sets','2','--sets','5').status,1);
  console.log('Arena passed: duplicate boards, held-out search, replay, CLI and parallel reproducibility.');
}
test().catch(e=>{console.error(e);process.exitCode=1});
