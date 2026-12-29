#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {parseArgs}=require('node:util');
const assert=require('node:assert/strict');
const {verify}=require('./arena');
const {execFileSync}=require('node:child_process');
const {runStage,loadStage,read,write}=require('./review/runner');
const {ledger}=require('./review/ledger');
const {snapshot,compareAt,scan,firstDifference,counterfactual}=require('./review/replay');
const {policyFor,isCandidate}=require('./review/strategies');
const {createBot}=require('./bots');
const {explain}=require('./review/explain');
const {lessons}=require('./review/cases');

const usage=`小羊雀室 · 离线自动复盘
  node review.js --plan review/plan.json --stage smokeAA|exploreAB|confirmAB|all|report --out 研究目录 [--workers 6]
  node review.js --game 原版.json [--against 候选.json] [--player 0] [--plan review/plan-v2.json]
  node review.js --game 半庄.json --hand 10 --decision 39 [--against 另一份.json]
      [--tile 7p | --action '{"type":"discard","tile":"7p","riichi":false}']
      [--lineup tuned,defend,sheep,attack] [--samples 256 --seed 123]
批次共用一个输出根目录。完整种子组自动续跑。指定牌谱时下标从 0 开始，结果以 JSON 输出。`;

function inspect(args){
  const game=read(args.game),other=args.against?read(args.against):null;
  assert(Array.isArray(game.hands),'请提供含 hands 的竞技场完整对局 JSON');
  verify(game);
  const result={seed:game.seed};
  const explicit=args.plan?read(args.plan).experiment:undefined;
  const {name,makeCandidate,target}=policyFor(explicit??game.experiment??other?.experiment);
  if(other)result.firstDifference=firstDifference(game,other);
  assert((args.hand===undefined)===(args.decision===undefined),'--hand 与 --decision 需成对指定');
  const player=Number(args.player??0);
  if(args.hand===undefined&&!other){
    assert(!args.action&&!args.tile&&!args.samples,'换打需要决策坐标');
    const hero=game.lineup?.[player];
    const choose=isCandidate(hero?.name??hero)?createBot('tuned'):makeCandidate(game.mode);
    result.shadow=scan(game,player,(v,a)=>target(v,game.mode)?choose(v,a):null);
    result.first=result.shadow[0]??null;
    return result;
  }
  if(args.hand===undefined&&!result.firstDifference)return result;
  const i=Number(args.hand??result.firstDifference.handIndex);
  const j=Number(args.decision??result.firstDifference.decisionIndex);
  const point=snapshot(game,i,j);
  Object.assign(result,{handIndex:i,decisionIndex:j,...point});
  if(other)result.localComparison=compareAt(game,other,i,j);
  if(point.view.phase!=='ron')result.tunedComparison=explain(point.view,point.actions,game.mode,name);
  assert(!(args.action&&args.tile),'只指定一个替代动作');
  let alternative;
  if(args.tile){
    alternative=point.actions.find(a=>a.type==='discard'&&a.tile===args.tile&&!a.riichi);
    assert(alternative,'该牌不能直接切出');
  }else if(args.action)alternative=JSON.parse(args.action);
  else if(args.samples!==undefined){
    if(other){
      const c=result.localComparison;
      assert(c.samePlayer&&c.sameActions&&c.samePrefix&&!c.differentViewFields.length,'局面不可直接对齐，请指定合法替代动作');
      alternative=c.b.action;
    }else if(result.tunedComparison){
      const {a,b}=result.tunedComparison;
      alternative=require('node:util').isDeepStrictEqual(point.action,b)?a:b;
    }
    assert(alternative,'没有自动识别到备选动作');
  }
  if(alternative)result.fork=counterfactual(game,{handIndex:i,decisionIndex:j,alternative,
    lineup:args.lineup?.split(',')??game.lineup,samples:Number(args.samples??0),seed0:Number(args.seed??1)});
  return result;
}
function preflight(out,plan){
  // Run only on entry to a fresh holdout. No trial games or holdout
  // scenarios are used to exercise the test fixtures.
  const prior=plan.stages.slice(0,2).map(x=>loadStage(out,plan,x.name));
  assert(prior[1].summary.changedMatches>0,'开发集未发生动作分歧');
  require('./review/report').report(plan,out,prior);
  const log=[];
  const tests=['review/policy-test.js','review/replay-test.js','review/runner-test.js','check.js'];
  if(plan.experiment==='S4-lead-v2')tests.unshift('review/policy-v2-test.js');
  for(const file of tests){
    try{
      log.push(execFileSync(process.execPath,[file],{cwd:__dirname,encoding:'utf8'}));
    }catch(e){
      write(join(out,'preflight.log'),log.join('')+(e.stdout||'')+(e.stderr||'')+e.message);
      throw e;
    }
  }
  write(join(out,'preflight.log'),log.join(''));
}
async function main(){
  const options=Object.fromEntries(['plan','stage','out','workers','game','against','player','hand',
    'decision','tile','action','lineup','samples','seed'].map(k=>[k,{type:'string'}]));
  const {values:v}=parseArgs({options:{...options,help:{type:'boolean'}}});
  if(v.help||(!v.stage&&!v.game)){console.log(usage);return}
  if(v.game){
    assert(!v.stage&&!v.out,'单场复盘输出到标准输出，可用 > 另存');
    console.log(JSON.stringify(inspect(v),null,2));return;
  }
  const plan=read(v.plan??join(__dirname,'review','plan.json'));
  assert(v.out,'请指定 --out 研究根目录');
  const out=resolve(v.out),workers=Number(v.workers??6);
  const stages=plan.stages.map(x=>x.name);
  const ranges=ledger(plan);
  assert([...stages,'all','report'].includes(v.stage),'阶段名无效');
  for(const name of stages){
    if(v.stage!==name&&v.stage!=='all')continue;
    if(name==='confirmAB'&&!fs.existsSync(join(out,name,'manifest.json')))preflight(out,plan);
    const {summary}=await runStage({plan,name,out,workers});
    console.log(JSON.stringify(summary,null,2));
    if(name==='exploreAB'&&!fs.existsSync(join(out,name,'review-check.json')))lessons(plan,out);
  }
  const available=stages.filter(n=>fs.existsSync(join(out,n,'summary.json')));
  if(available.length){
    assert.deepEqual(available,stages.slice(0,available.length),'缺少前一阶段数据');
    const data=available.map(n=>loadStage(out,plan,n));
    require('./review/report').report(plan,out,data);
    write(join(out,'seed-ledger.json'),ranges);
    console.error('报告已生成 '+join(out,'review.md'));
  }else throw Error('没有完成的实验');
}
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1});
module.exports={inspect};
