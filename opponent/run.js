#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {resolve,join}=require('node:path');
const {execFileSync}=require('node:child_process');
const {parseArgs}=require('node:util');
const {plan,hashes,read,write,initialize,collect,auditWalls,digest}=require('./data');
const {train,calibration}=require('./train');
const {evaluate}=require('./evaluate');
const {predictor}=require('./model');
const splits=plan.splits.map(s=>s.name);
const stages=['pilot','collect','train','calibrate','freeze','holdout','report'];
const root=resolve(__dirname,'..');
function tests(out){
  const log=[];
  for(const f of ['features-test','fit-test','metrics-test','isolation-test']){
    try{
      const args=['opponent/'+f+'.js'];
      if(f==='isolation-test')args.push(join(out,'models.json'));
      log.push(execFileSync(process.execPath,args,{cwd:root,encoding:'utf8'}));
    }catch(e){
      write(join(out,'failed-'+f+'.log'),log.join('')+e.stdout+e.stderr);
      throw e;
    }
  }
  write(join(out,'tests.log'),log.join(''));
  console.log(log.join(''));
}
function frozenSpec(out){
  const code=hashes(['model','features','train','fit','evaluate','metrics','run'].map(f=>'opponent/'+f+'.js'));
  const inputs=['fit.json','calibrate.json','models.json','development/metrics.json','tests.log'];
  return {study:initialize(out),code,inputs:Object.fromEntries(inputs.map(f=>[f,digest(fs.readFileSync(join(out,f),'utf8'))])),
    scoring:plan.prediction,selection:'Independent natural tables. Closest B2 errors to 90% and 5% with >=6 retained discards.'};
}
function frozen(out){
  const m=read(join(out,'freeze.json'));
  assert.deepEqual(m.spec,frozenSpec(out),'冻结后的模型、数据或验证代码已修改。请另用种子和目录。');
  assert.equal(m.id,digest(m.spec));
  return m.id;
}
function freeze(out){
  const path=join(out,'freeze.json');
  if(fs.existsSync(path))return frozen(out);
  assert(!fs.existsSync(join(out,'predictionHoldout')),'留出集已有记录');
  calibration(out);
  auditWalls(out,splits.slice(0,4));
  tests(out);
  const models=read(join(out,'models.json'));
  const d=evaluate(out,'development',models);
  console.log('开发集',d.main.n,d.paired['B2-B1']);
  const spec=frozenSpec(out);
  write(path,{id:digest(spec),spec,created:new Date().toISOString()});
  return frozen(out);
}
async function holdout(out,workers){
  const id=frozen(out),path=join(out,'validation.json');
  if(fs.existsSync(path)){
    const v=read(path);
    assert.equal(v.id,id);
    assert.equal(v.result,digest(read(join(out,'predictionHoldout','metrics.json'))));
    return;
  }
  await collect(out,'predictionHoldout',workers);
  auditWalls(out,splits);
  assert.equal(id,frozen(out));
  const result=evaluate(out,'predictionHoldout',read(join(out,'models.json')));
  assert.equal(id,frozen(out));
  write(path,{id,result:digest(result),completed:new Date().toISOString()});
  console.log('独立验证',result.main.n,result.paired,result.judgment);
}
async function main(){
  const {values:v}=parseArgs({options:{stage:{type:'string'},out:{type:'string'},workers:{type:'string',default:'8'},
    view:{type:'string'},model:{type:'string',default:'B2'},help:{type:'boolean'}}});
  if(v.help||(!v.stage&&!v.view)){
    console.log('node opponent/run.js --stage '+[...stages,'all'].join('|')+' --out 研究目录 [--workers 8]\n'+
      'node opponent/run.js --view 题面.json --model B2 --out 研究目录');return;
  }
  assert(v.out,'指定独立研究目录 --out');
  const out=resolve(v.out),workers=Number(v.workers);
  if(v.view){
    const {view,actions}=read(v.view);
    const predict=predictor(read(join(out,'models.json'))[v.model]);
    console.log(JSON.stringify(predict(view,actions),null,2));return;
  }
  assert([...stages,'all'].includes(v.stage));
  for(const name of stages){
    if(v.stage!==name&&v.stage!=='all')continue;
    if(name==='report'){
      const validation=read(join(out,'validation.json'));
      assert.equal(validation.result,digest(read(join(out,'predictionHoldout','metrics.json'))));
      require('./report').report(out);
    }else if(name==='pilot'){
      await collect(out,splits[0],workers);
      if(!fs.existsSync(join(out,'wall-audit.json')))auditWalls(out,[splits[0]]);
    }else if(name==='collect'){
      for(const s of splits.slice(1,4))await collect(out,s,workers);
      auditWalls(out,fs.existsSync(join(out,'validation.json'))?splits:splits.slice(0,4));
    }else if(name==='train')train(out);
    else if(name==='calibrate')calibration(out);
    else if(name==='freeze')console.log('冻结指纹',freeze(out));
    else if(name==='holdout')await holdout(out,workers);
  }
}
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1});
