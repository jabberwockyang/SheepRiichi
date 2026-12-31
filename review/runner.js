'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {execFileSync}=require('node:child_process');
const {Worker}=require('node:worker_threads');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {group,orders,digest}=require('./paired');
const {audit,summarize}=require('./statistics');
const {ledger}=require('./ledger');
const root=resolve(__dirname,'..');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
function write(file,data){
  const tmp=file+'.tmp-'+process.pid;
  fs.writeFileSync(tmp,typeof data==='string'?data:JSON.stringify(data,null,2)+'\n');
  fs.renameSync(tmp,file);
}
function identity(plan,archived=false){
  const files=['riichi.js','referee.js','match.js','bots.js','tuned.json','arena.js','tournament.js',
    'review/policy.js','review/paired.js','review/statistics.js'];
  if(archived!=='S4-lead-v1')files.push('review/strategies.js','review/ledger.js','review/runner.js');
  const hashes=Object.fromEntries(files.map(f=>[f,sha(join(root,f))]));
  // Only completed archives may verify files changed since their run
  // against the original commit. Never use this path to start or resume.
  if(archived){
    assert.equal(plan.experiment,archived);
    const first=archived==='S4-lead-v1';
    const commit=first?'cdc86467ef4a63960d85af59c5cec758d4aca2dd':'36a95be0ad0e765e445e8cde5373972a5ab40cb8';
    const changed=first?['review/paired.js','review/statistics.js']:['review/runner.js'];
    for(const file of ['referee.js',...changed]){
      const ref=commit+':'+file;
      const source=execFileSync('git',['show',ref],{cwd:root});
      hashes[file]=createHash('sha256').update(source).digest('hex');
    }
  }
  return {node:process.version,plan,hashes};
}
function manifestFor(plan,stage,workers){
  const spec=identity(plan);
  return {...spec,study:digest(spec),stage,workers,created:new Date().toISOString(),
    git:{head:git('rev-parse','HEAD'),workingTree:git('status','--short')},
    parameters:require('../tuned.json'),orders:orders(plan.opponentPool),
    rules:'三赤四人半庄，25000 起始，30000 返还，按当前 match.js 和 referee.js 规则结算',
    method:'独立跑完每对半庄。每个种子轮座四次，按对手排列分层。两版交替先行。耗时仅计本家实际调用，向上取整至微秒。'};
}

// A single writer appends a complete four-seat block per line. Incomplete
// final writes after a crash are discarded. Interior corruption is fatal.
function recover(file,plan,stage,study){
  const data=new Map();
  if(!fs.existsSync(file))return data;
  const text=fs.readFileSync(file,'utf8');
  const end=text.lastIndexOf('\n')+1;
  for(const line of text.slice(0,end).split('\n').slice(0,-1)){
    const {key,block}=JSON.parse(line);
    assert.equal(key,digest([study,block]),'检查点指纹不符');
    const {t,rows,timing}=block;
    assert(Number.isInteger(t)&&t>=0&&t<stage.groups&&!data.has(t),'种子重复或越界');
    audit(plan,stage,t,rows,timing);
    data.set(t,block);
  }
  if(end<text.length)fs.truncateSync(file,Buffer.byteLength(text.slice(0,end)));
  return data;
}
async function execute(plan,stage,tasks,workers,save){
  assert(Number.isInteger(workers)&&workers>=1&&workers<=32,'workers 须为 1 到 32');
  if(!tasks.length)return;
  if(workers===1){for(const t of tasks)save(group(plan,stage,t));return}
  let cursor=0;
  const pool=[];
  try{
    await Promise.all(Array.from({length:Math.min(workers,tasks.length)},()=>new Promise((ok,fail)=>{
      const w=new Worker(require.resolve('./paired'),{workerData:{reviewWorker:true,plan,stage}});
      pool.push(w);
      let expected;
      function next(){
        if(cursor===tasks.length){ok();return}
        expected=tasks[cursor++];w.postMessage(expected);
      }
      w.on('error',fail).once('exit',code=>fail(Error('工作线程退出 '+code)));
      w.on('message',block=>{
        try{assert.equal(block.t,expected);save(block);next()}catch(e){fail(e)}
      });
      next();
    })));
  }finally{await Promise.all(pool.map(w=>w.terminate()))}
}
const lines=file=>fs.readFileSync(file,'utf8').trimEnd().split('\n').map(s=>JSON.parse(s));
function checkManifest(man,plan,stage,completed=false){
  const archived=completed&&({
    '9abe006946c35aec3da2beee7fd9d795ca9d01489d394c79fec7c54fd84fd7c2':'S4-lead-v1',
    '59a0d0ebeb709ac636a6ba357ced9cce246e5db00154f7ab7065d376f69c518c':'S4-lead-v2'
  })[man.study];
  const spec=identity(plan,archived);
  assert.equal(man.study,digest(spec),'代码、环境或计划已更改，请另用新实验和种子');
  assert.deepEqual({node:man.node,plan:man.plan,hashes:man.hashes},spec,'清单与记录指纹不匹配');
  assert.deepEqual(man.orders,orders(plan.opponentPool));
  assert.deepEqual(man.parameters,require('../tuned.json'));
  assert.deepEqual(man.stage,stage);
}
function loadStage(out,plan,name){
  const dir=join(out,name),man=read(join(dir,'manifest.json')),summary=read(join(dir,'summary.json'));
  const stage=plan.stages.find(s=>s.name===name);
  checkManifest(man,plan,stage,true);
  const rows=lines(join(dir,'pairs.jsonl')),timing=lines(join(dir,'timings.jsonl'));
  assert.equal(rows.length,stage.pairedMatches);
  const blocks=timing.map(({seed,...hist},i)=>{
    assert.equal(seed,i+stage.seed0);
    return {rows:rows.slice(4*i,4*i+4),timing:hist};
  });
  const checked=summarize(plan,stage,blocks);
  assert.deepEqual(summary,{...checked,study:man.study,pairsHash:digest(rows),timingsHash:digest(timing)});
  return {summary,rows};
}
function prerequisites(out,plan,stage){
  if(stage.name==='smokeAA')return;
  const aa=loadStage(out,plan,'smokeAA').summary;
  assert.equal(aa.changedMatches,0);
  if(stage.name==='confirmAB'){
    const dev=loadStage(out,plan,'exploreAB').summary;
    assert(dev.changedMatches>0,'开发集没有分歧，停止');
    const cert=read(join(out,'exploreAB','review-check.json'));
    assert(cert.pairsHash===dev.pairsHash&&cert.verifiedPairs>0&&cert.study===dev.study,'先完成开发集重演');
  }
}
async function runStage({plan,name,out,workers}){
  ledger(plan);
  const stage=plan.stages.find(s=>s.name===name);
  assert(stage,'未知阶段 '+name);
  prerequisites(out,plan,stage);
  const dir=join(out,name),manifest=join(dir,'manifest.json'),pending=join(dir,'.pending');
  fs.mkdirSync(dir,{recursive:true});
  const expected=manifestFor(plan,stage,workers);
  if(fs.existsSync(manifest)){
    if(fs.existsSync(join(dir,'summary.json')))return loadStage(out,plan,name);
    checkManifest(read(manifest),plan,stage);
  }else{
    assert(!fs.readdirSync(dir).length,'输出目录已有其他文件');
    write(manifest,expected);
  }
  const blocks=recover(pending,plan,stage,expected.study);
  const tasks=Array.from({length:stage.groups},(_,i)=>i).filter(i=>!blocks.has(i));
  console.error(name+' 已核对 '+blocks.size+' 组，待运行 '+tasks.length+' 组');
  await execute(plan,stage,tasks,workers,block=>{
    const {t,rows,timing}=block;
    assert(!blocks.has(t));audit(plan,stage,t,rows,timing);
    fs.appendFileSync(pending,JSON.stringify({key:digest([expected.study,block]),block})+'\n');
    blocks.set(t,block);
    if(blocks.size%120===0)console.error(name+' '+blocks.size+'/'+stage.groups);
  });
  assert.equal(digest(identity(plan)),expected.study,'运行期间代码有变');
  const sorted=[...blocks.values()].sort((x,y)=>x.t-y.t);
  const rows=sorted.flatMap(g=>g.rows),timing=sorted.map(g=>({seed:g.rows[0].seed,...g.timing}));
  const summary={...summarize(plan,stage,sorted),study:expected.study,pairsHash:digest(rows),timingsHash:digest(timing)};
  for(const [file,list] of [['pairs',rows],['timings',timing]])write(join(dir,file+'.jsonl'),list.map(x=>JSON.stringify(x)).join('\n')+'\n');
  write(join(dir,'summary.json'),summary);
  const result=loadStage(out,plan,name);
  fs.unlinkSync(pending);
  return result;
}
module.exports={runStage,loadStage,read,write,recover,execute,identity};
