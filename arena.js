/* 小羊雀室 · Duplicate-wall arena and parameter search, Node >=18. */
'use strict';
const fs=require('node:fs');
const {isDeepStrictEqual}=require('node:util');
const {Worker,workerData,parentPort,isMainThread}=require('node:worker_threads');
const {replayHand,makeWall}=require('./referee');
const {playMatch}=require('./match');
const {pack}=require('./riichi');
const {roster,game,empty,add,summary}=require('./tournament');
const {DEFAULTS,NAMES}=require('./bots');
const seats=[0,1,2,3], modes=['hand','east','hanchan'];
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const round=n=>Math.round(n*10000)/10000;
function range(seed,sets,workers){
  check(Number.isInteger(sets)&&sets>0&&sets<=1000000,'sets 应为 1 至 1000000 的整数');
  check(Number.isInteger(seed)&&seed>=0&&seed+sets<=2**32,'种子范围须在 0 到 4294967295 内');
  check(Number.isInteger(workers)&&workers>=1&&workers<=32,'workers 应为 1 至 32 的整数');
}
function collect({seed,sets,lineups,mode,reds}){
  const rows=lineups.map(()=>({stats:empty(),samples:[]}));
  for(let n=0;n<sets;n++)for(const [j,specs] of lineups.entries()){
    const row=rows[j];
    let sample=0;
    for(let r=0;r<4;r++){
      const g=game(specs,seed+n,r,mode,reds);
      add(row.stats,g,r);
      // One independent sample per wall, never per seating. In stand-alone
      // hands neutralize unclaimed riichi deposits equally for the metric.
      sample+=g.scores[(4-r)%4]-25000+(g.sticks||0)*250;
    }
    row.samples.push(sample/4);
  }
  return rows;
}
if(!isMainThread&&workerData?.sheepArena)parentPort.postMessage(collect(workerData));
function chunk(data){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:{...data,sheepArena:true}});
    worker.once('message',resolve);
    worker.once('error',reject);
    worker.once('exit',code=>{if(code)reject(Error('模拟线程异常退出 '+code))});
  });
}
async function evaluate({lineups,seed,sets,mode,reds,workers}){
  range(seed,sets,workers);
  check(modes.includes(mode)&&typeof reds==='boolean','mode 或 reds 无效');
  lineups=lineups.map(roster);
  const count=Math.min(sets,workers),base={lineups,mode,reds};
  const pieces=await Promise.all(Array.from({length:count},(_,j)=>{
    const from=Math.floor(j*sets/count),to=Math.floor((j+1)*sets/count);
    const data={...base,seed:seed+from,sets:to-from};
    return count===1?collect(data):chunk(data);
  }));
  return lineups.map((specs,j)=>{
    const s=empty(),samples=[];
    for(const piece of pieces){
      const sub=piece[j].stats;
      for(const k of ['games','hands','carried'])s[k]+=sub[k];
      for(const k in sub.ends)s.ends[k]+=sub.ends[k];
      for(const i of seats)for(const k in sub.players[i])s.players[i][k]+=sub.players[i][k];
      for(const x of piece[j].samples)samples.push(x);
    }
    return {samples,...summary(s,specs)};
  });
}
const standard=['tuned','balance','attack','defend'];
async function run({bots=standard,mode='hand',seed=1,sets=100,reds=true,workers=1}={}){
  const [{samples,...table}]=await evaluate({lineups:[bots],mode,seed,sets,reds,workers});
  return {mode,seed,sets,reds,...table,slot1Adjusted:interval(samples)};
}
function interval(diffs){
  const n=diffs.length,mean=diffs.reduce((x,y)=>x+y,0)/n;
  const variance=diffs.reduce((s,x)=>s+(x-mean)**2,0)/(n-1);
  const radius=1.96*Math.sqrt(variance/n);
  return {n,mean:round(mean),ci95:n<2?null:[round(mean-radius),round(mean+radius)]};
}
// Fixed search grid for repeatable comparisons. Each row changes a single
// factor or tests a combination of price, speed, shape and risk tolerance.
function grid(){
  return [
    {},{defense:0},{defense:.2},{defense:.5},{defense:1.75},{dora:14},
    {ukeire:1.7},{shape:3},{riichiMin:3},{callMax:-1},{callMax:0},{callMax:4},
    {defense:.25,dora:11,shape:2,ukeire:1.3,callMax:4},
    {defense:.55,dora:12,shape:2.5,ukeire:1.2,callMax:3},
    {defense:.8,dora:10,shape:2,ukeire:1.5,callMax:1},
    {defense:.35,dora:6,shape:1.5,ukeire:1.8,callMax:2},
    {defense:.1,dora:10,shape:3,ukeire:1.6,callMax:3},
    {defense:.45,dora:14,shape:3,ukeire:.85,callMax:1,riichiMin:2},
    {defense:.6,dora:8,shape:3,ukeire:1,callMax:4},
    {defense:.35,dora:9,shape:4,ukeire:1,callMax:0},
    {defense:.75,dora:9,shape:2.5,ukeire:.7,callMax:4,riichiMin:2},
    {defense:.7,dora:8,shape:4,ukeire:1.6,callMax:3},
    {defense:1.15,dora:12,shape:3,ukeire:1.5,callMax:4},
    {defense:1.4,dora:12,shape:4,ukeire:1.8,callMax:1,riichiMin:2}
  ].map(p=>({...DEFAULTS,...p}));
}
async function tune({seed=20261227,sets=256,holdout=2048,workers=1,reds=true,progress=()=>{}}={}){
  range(seed,sets,workers);
  range(seed+sets,sets*3,workers);
  range(seed+sets*4,holdout,workers);
  const rivals=['balance','attack','defend'];
  let totalHands=0;
  async function stage(label,start,size,params){
    progress(label+' · '+params.length+' 组参数 × '+size+' 副牌山 × 4 次轮座');
    const lineups=params.map(p=>[{name:'balance',params:p},...rivals]);
    const rows=await evaluate({lineups,mode:'hand',seed:start,sets:size,reds,workers});
    const hands=size*params.length*4;
    totalHands+=hands;
    return {seed:start,sets:size,hands,entries:rows.map(({samples,players},i)=>({
      ...players[0],vsDefault:interval(samples.map((x,k)=>x-rows[0].samples[k]))
    }))};
  }
  const shortlist=(stage,k)=>stage.entries.slice(1).sort((a,b)=>b.adjusted-a.adjusted).slice(0,k).map(x=>x.params);
  const screen=await stage('初选',seed,sets,grid());
  const finals=await stage('复选',seed+sets,sets*3,[DEFAULTS,...shortlist(screen,5)]);
  const candidate=shortlist(finals,1)[0];
  const validation=await stage('留出验证',seed+sets*4,holdout,[DEFAULTS,candidate]);
  const lower=validation.entries[1].vsDefault.ci95?.[0];
  const supported=validation.sets>=30&&lower>0&&
    Math.max(...finals.entries.slice(1).map(x=>x.adjusted))>finals.entries[0].adjusted;
  return {format:'sheep-tune/1',seed,sets,holdout,reds,rivals,totalHands,
    metric:'mean net points plus one quarter of carried deposits per hand',
    comparison:'candidate minus default, paired by wall over four cyclic seats, 95% normal interval',
    candidate,supported,screen,finals,validation};
}

// Replay decisions, never call the original policies. For a match also
// recompute all hand boundaries, wall seeds, final ranks and deposits.
function verify(data){
  const hands=data.hands??[data];
  check(Array.isArray(hands)&&hands.length>0&&hands.length<=128,'牌谱局数无效');
  const results=hands.map(hand=>{
    const r=replayHand(hand.replay??hand);
    if(hand.replay)check(isDeepStrictEqual(r,hand),'牌谱结算与重演不符');
    return {type:r.type,scores:r.scores,sticks:r.sticks};
  });
  if(data.hands){
    const {mode,seed,reds}=data;
    check(modes.includes(mode),'牌谱赛制无效');
    let index=0;
    function next({bots,trace,...options}){
      const h=hands[index++];
      const start={...options,wall:pack(makeWall(options.seed,options.reds))};
      check(isDeepStrictEqual(h?.replay?.start,start),'第 '+index+' 局起始状态不符');
      return h;
    }
    if(mode==='hand'){
      const h=next({seed,reds,dealer:0,round:1,scores:[25000,25000,25000,25000],honba:0,sticks:0,lastHand:false});
      check(isDeepStrictEqual(data.scores,h.scores)&&data.sticks===h.sticks,'单局总分不符');
    }else{
      const g=playMatch({mode,seed,reds,bots:seats.map(()=>()=>{}),trace:true},next);
      for(const k of ['scores','ranks','matchPoints','reason'])check(isDeepStrictEqual(g[k],data[k]),'终局结算不符 '+k);
    }
    check(index===hands.length,'终局后有多余牌谱');
  }
  return {verified:results.length,results};
}
module.exports={run,tune,interval,verify};

const help=`小羊竞技场 · Node.js 18+
  node arena.js play [--mode hand|east|hanchan] [--seed 1] [--bots tuned,balance,attack,defend] [--out game.json]
  node arena.js replay game.json
  node arena.js run [--sets 100] [--workers 1] [--mode hand] [--seed 1] [--bots ...]
  node arena.js tune [--sets 256] [--holdout 2048] [--workers 1] [--seed 20261227] [--out search.json]
  Bot 可选 ${NAMES.join('、')}。play 和 run 支持 --lineup 四人配置.json 代替 --bots。
  --no-reds 关闭赤五，--out 将 JSON 输出到文件。每组牌山循环轮座四次。`;
async function cli(argv){
  const [command,...args]=argv;
  if(!command||command==='--help'||command==='-h'){console.log(help);return}
  if(command==='replay'){
    check(args.length===1,'replay 需要一个牌谱文件名');
    const data=JSON.parse(fs.readFileSync(args[0],'utf8'));
    console.log(JSON.stringify(verify(data),null,2));return;
  }
  const allowed={play:['mode','bots','lineup'],run:['mode','bots','lineup','sets','workers'],tune:['sets','holdout','workers']};
  check(Object.hasOwn(allowed,command),'未知命令，用 --help 查看用法');
  const opts={},seen=new Set();
  let out;
  while(args.length){
    const flag=args.shift(),k=flag.slice(2);
    check(flag.startsWith('--')&&[...allowed[command],'out','seed','no-reds'].includes(k)&&!seen.has(k),'未知或重复参数 '+flag);
    seen.add(k);
    if(k==='no-reds'){opts.reds=false;continue}
    const x=args.shift();check(x&&!x.startsWith('--'),flag+' 缺参数');
    if(k==='out')out=x;
    else if(k==='mode')opts.mode=x;
    else if(k==='bots'||k==='lineup'){
      check(!opts.bots,'--bots 与 --lineup 不能同时使用');
      opts.bots=k==='bots'?x.split(','):JSON.parse(fs.readFileSync(x,'utf8'));
    }else{
      check(/^\d+$/.test(x),flag+' 须为非负整数');
      opts[k]=Number(x);
    }
  }
  let result;
  if(command==='tune')result=await tune({...opts,progress:console.error});
  else if(command==='run')result=await run(opts);
  else{
    const {bots=standard,seed=1,mode='hand',reds=true}=opts;
    range(seed,1,1);check(modes.includes(mode),'mode 无效');
    const specs=roster(bots);
    result={lineup:specs,mode,seed,reds,...game(specs,seed,0,mode,reds,true)};
  }
  const data=JSON.stringify(result,null,2)+'\n';
  if(out){
    fs.writeFileSync(out,data);
    console.log('已保存 '+out);
    if(command==='tune')console.log(JSON.stringify({totalHands:result.totalHands,candidate:result.candidate,
      supported:result.supported,validation:result.validation.entries[1].vsDefault},null,2));
  }else process.stdout.write(data);
}
if(require.main===module&&isMainThread)cli(process.argv.slice(2)).catch(e=>{
  console.error(e.message);process.exitCode=1;
});
