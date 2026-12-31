'use strict';
// Offline orchestration only. No label-bearing module is imported by the predictor.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {createHash}=require('node:crypto');
const {gzipSync,gunzipSync}=require('node:zlib');
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const {execFileSync}=require('node:child_process');
const {playMatch}=require('../match');
const {playHand,makeWall}=require('../referee');
const {createBot}=require('../bots');
const plan=require('./plan.json');
const root=resolve(__dirname,'..');
const hash=x=>createHash('sha256').update(x).digest('hex');
const digest=o=>hash(JSON.stringify(o));
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const write=(f,v)=>{
  const tmp=f+'.tmp-'+process.pid;
  fs.writeFileSync(tmp,typeof v==='string'||Buffer.isBuffer(v)?v:JSON.stringify(v,null,2)+'\n');
  fs.renameSync(tmp,f);
};
const pool=plan.opponentPool;
const orders=pool.flatMap(a=>pool.filter(b=>b!==a).flatMap(b=>pool.filter(c=>c!==a&&c!==b).map(c=>[a,b,c])));
const split=name=>{
  const s=plan.splits.find(x=>x.name===name);assert(s,'未知分区');return s;
};
const files=['referee.js','riichi.js','match.js','bots.js','tuned.json','opponent/plan.json','opponent/data.js',plan.priorLedger];
const hashes=paths=>Object.fromEntries(paths.map(f=>[f,hash(fs.readFileSync(join(root,f)))]));
function spec(){return {node:process.version,plan,files:hashes(files)}}
function initialize(out){
  const ledger=read(join(root,plan.priorLedger));
  assert.equal(orders.length,60);
  assert.equal(new Set(orders.map(x=>x.join())).size,60);
  assert.deepEqual(plan.rotations,[0,1,2,3]);
  assert(plan.observerSlot===0&&plan.mode==='hanchan'&&plan.reds===true&&plan.observerPolicy==='tuned');
  for(const {name,seed0,groups:count,repeatsPerOrder,matches} of plan.splits){
    assert(Number.isInteger(seed0)&&seed0>=0&&seed0+count<=2**32&&count===60*repeatsPerOrder&&matches===4*count);
    for(const p of ledger)assert(seed0+count<=p.seed0||p.seed0+p.count<=seed0,'种子区间重叠 '+name);
    ledger.push({name:plan.experiment+'/'+name,seed0,count});
  }
  const config=spec(),id=digest(config),manifest=join(out,'manifest.json');
  fs.mkdirSync(out,{recursive:true});
  if(fs.existsSync(manifest)){
    const m=read(manifest);
    assert.equal(m.id,id,'采集代码、版本或计划变动，请使用独立目录及新种子');
    assert.deepEqual(m.config,config);assert.deepEqual(m.orders,orders);
    assert.deepEqual(read(join(out,'seed-ledger.json')),ledger);
  }else{
    const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
    write(join(out,'seed-ledger.json'),ledger);
    write(manifest,{id,config,orders,head:git('rev-parse','HEAD'),dirty:git('status','--short'),
      created:new Date().toISOString(),rules:'三赤半庄，原版 tuned 观察席，四轮座，25000 起始，30000 返还'});
  }
  return id;
}
function seating(k,r){
  const names=[plan.observerPolicy,...orders[k]];
  return {hero:(4-r)%4,lineup:[0,1,2,3].map(i=>names[(i+r)%4])};
}
function eligible(v,actions){
  return (v.phase==='draw'||v.phase==='call')&&new Set(actions.filter(a=>a.type==='discard'&&!a.riichi).map(a=>a.tile)).size>=2;
}
function simulate(seed,k,r,{observe,truth,trace=false,audit=false}={}){
  const {hero,lineup}=seating(k,r),handSeeds=[],wallHashes=[];
  let i=-1,j;
  const bots=lineup.map((name,seat)=>{
    const bot=createBot(name);
    return (v,actions)=>{
      const decision=j++;
      if(observe&&seat===hero&&eligible(v,actions))observe(v,actions,i,decision);
      return bot(v,actions);
    };
  });
  const result=playMatch({mode:plan.mode,reds:plan.reds,seed,bots,trace},opts=>{
    ++i;j=0;
    handSeeds.push(opts.seed);
    wallHashes.push(hash(makeWall(opts.seed,opts.reds).join('')));
    return playHand(opts,truth?{seat:hero,label:truth,audit}:undefined);
  });
  return {result,handSeeds,wallHashes};
}
const pathFor=(out,s,seed)=>join(out,'cache',s.name,String(seed));
const paths=['views.gz','truth.bin','keys.gz'];
function verifyBlock(dir,id,seed){
  const meta=read(join(dir,'meta.json'));
  assert.equal(meta.seed,seed);
  assert.equal(meta.id,id);
  for(const f of paths)assert.equal(hash(fs.readFileSync(join(dir,f))),meta.files[f],'缓存损坏 '+dir+'/'+f);
  assert.deepEqual(meta.games.map(g=>g.rotation),plan.rotations);
  return meta;
}
function block(out,id,s,t){
  const seed=s.seed0+t,k=t%60,dir=pathFor(out,s,seed);
  if(fs.existsSync(join(dir,'meta.json')))return verifyBlock(dir,id,seed);
  fs.mkdirSync(dir,{recursive:true});
  const lines=[],labels=[],keys=[],games=[];
  let accepted=0,audited=0;
  for(const r of plan.rotations){
    const {hero}=seating(k,r),start=lines.length;
    const audit=s.name==='fixturePilot'||(t%25===0&&r===0);
    const {result,handSeeds,wallHashes}=simulate(seed,k,r,{
      audit,truth:mask=>labels.push(mask),
      observe(v,actions,i,j){
        assert.equal(v.player,hero);
        assert.equal(labels.length,lines.length+1);
        const mask=labels.at(-1);
        for(let h=0;h<3;h++)if(v.opponents[h].riichi){
          assert(mask&(1<<h));accepted++;
        }
        if(audit)audited+=3;
        // Index and truth are separate streams, never embedded in public JSON.
        keys.push([r,i,j,hero]);
        lines.push(JSON.stringify([v,actions]));
      }
    });
    assert.equal(lines.length,labels.length);
    games.push({rotation:r,hero,decisions:lines.length-start,scores:result.scores,ranks:result.ranks,handSeeds,wallHashes});
  }
  const buffers=[gzipSync(lines.join('\n'),{level:3}),Buffer.from(labels),gzipSync(JSON.stringify(keys))];
  const sums={};
  paths.forEach((f,i)=>{write(join(dir,f),buffers[i]);sums[f]=hash(buffers[i])});
  const meta={id,seed,orderIndex:k,games,files:sums,accepted,audited,decisions:lines.length};
  write(join(dir,'meta.json'),meta);
  return meta;
}
if(!isMainThread&&workerData?.river){
  const {out,id,s}=workerData;
  parentPort.on('message',t=>parentPort.postMessage(block(out,id,s,t)));
}
async function collect(out,name,workers){
  const s=split(name),id=initialize(out),dir=join(out,name);
  assert(Number.isInteger(workers)&&workers>=1&&workers<=24);
  if(s.name==='predictionHoldout')assert(fs.existsSync(join(out,'freeze.json')),'须先冻结模型');
  fs.mkdirSync(dir,{recursive:true});
  const dest=join(dir,'summary.json'),blocks=new Array(s.groups),threads=[];
  let cursor=0,count=0;
  const begin=Date.now();
  try{
    await Promise.all(Array.from({length:workers},()=>new Promise((ok,fail)=>{
      const w=new Worker(__filename,{workerData:{river:true,out,id,s}});threads.push(w);
      let idx;
      const next=()=>{if(cursor>=s.groups)return ok();idx=cursor++;w.postMessage(idx)};
      w.on('error',fail).once('exit',code=>fail(Error('采集线程退出 '+code)));
      w.on('message',m=>{
        try{
          assert.equal(m.seed,s.seed0+idx);assert(!blocks[idx]);blocks[idx]=m;
          if(++count%60===0)console.error(name+' '+count+'/'+s.groups);
          next();
        }catch(e){fail(e)}
      });next();
    })));
  }finally{await Promise.all(threads.map(w=>w.terminate()))}
  assert.equal(id,digest(spec()));
  const games=blocks.flatMap(b=>b.games);
  assert.equal(games.length,s.matches);
  const decisions=blocks.reduce((n,b)=>n+b.decisions,0),riichi=blocks.reduce((n,b)=>n+b.accepted,0);
  const summary={id,name,groups:s.groups,matches:games.length,hands:games.reduce((n,g)=>n+g.handSeeds.length,0),
    decisions,rows:decisions*3,riichi,primary:3*decisions-riichi,checkedLabels:blocks.reduce((n,b)=>n+b.audited,0),
    content:digest(blocks)};
  if(fs.existsSync(dest))assert.deepEqual(summary,read(dest).summary,'重建的数据与原记录不符');
  else write(dest,{summary,workers,elapsedMs:Date.now()-begin,peakRSSKiB:process.resourceUsage().maxRSS});
  // Archive actual hand seeds, per-game scores and hashes. Raw views and
  // answer masks stay in the local cache and are reproducible by group.
  const publicIndex=blocks.map(({seed,orderIndex,games,files})=>JSON.stringify({seed,orderIndex,files,
    games:games.map(({wallHashes,...g})=>({...g,walls:digest(wallHashes)}))})).join('\n')+'\n';
  write(join(dir,'games.jsonl'),publicIndex);
  console.log(JSON.stringify(summary));
  return summary;
}
function auditWalls(out,names){
  const seenSeeds=new Map(),seenWalls=new Map(),stats=[];
  const id=digest(spec());
  for(const name of names){
    const s=split(name),blocks=[],start=seenSeeds.size;
    for(let t=0;t<s.groups;t++){
      const seed=s.seed0+t,m=read(join(pathFor(out,s,seed),'meta.json'));
      assert.equal(m.seed,seed);assert.equal(m.orderIndex,t%60);assert.equal(m.id,id);
      assert.deepEqual(m.games.map(g=>g.rotation),plan.rotations);
      for(const g of m.games){
        assert.equal(g.hero,(4-g.rotation)%4);
        assert.equal(g.wallHashes.length,g.handSeeds.length);assert.equal(g.handSeeds[0],seed);
        g.handSeeds.forEach((h,i)=>{
          const key=seed+'/'+i,wall=g.wallHashes[i];
          assert(!seenSeeds.has(h)||seenSeeds.get(h)===key,'局种子复用 '+h);
          assert(!seenWalls.has(wall)||seenWalls.get(wall)===key,'牌山复用 '+h);
          seenSeeds.set(h,key);seenWalls.set(wall,key);
        });
      }
      blocks.push(m);
    }
    assert.equal(read(join(out,name,'summary.json')).summary.content,digest(blocks));
    stats.push({name,uniqueWalls:seenSeeds.size-start});
  }
  const result={stats,uniqueWalls:seenWalls.size,overlap:0};
  write(join(out,'wall-audit.json'),result);
  return result;
}
// Joins are local to the offline pipeline. Predictors receive only v and actions.
function visit(out,name,fn){
  const s=split(name),blocks=[],id=digest(spec());
  for(let t=0;t<s.groups;t++){
    const seed=s.seed0+t,dir=pathFor(out,s,seed),m=verifyBlock(dir,id,seed);
    const keys=JSON.parse(gunzipSync(fs.readFileSync(join(dir,'keys.gz'))));
    const truth=fs.readFileSync(join(dir,'truth.bin'));
    const lines=gunzipSync(fs.readFileSync(join(dir,'views.gz'))).toString().split('\n');
    assert.equal(m.decisions,keys.length);assert.equal(m.decisions,truth.length);assert.equal(m.decisions,lines.length);
    const seats=plan.rotations.map(r=>seating(t%60,r));
    let prior=null;
    for(let i=0;i<lines.length;i++){
      const [v,a]=JSON.parse(lines[i]),[r,h,j,hero]=keys[i];
      assert.equal(hero,seats[r].hero);assert.equal(hero,v.player);
      assert(eligible(v,a)&&truth[i]<8);
      assert(!prior||r>prior[0]||r===prior[0]&&(h>prior[1]||h===prior[1]&&j>prior[2]));
      prior=keys[i];
      fn(v,a,truth[i],{seed,orderIndex:t%60,rotation:r,handIndex:h,decisionIndex:j,hero,lineup:seats[r].lineup});
    }
    blocks.push(m);
  }
  assert.equal(read(join(out,name,'summary.json')).summary.content,digest(blocks));
}
module.exports={plan,orders,seating,split,spec,hash,hashes,digest,read,write,initialize,collect,visit,simulate,eligible,auditWalls};
