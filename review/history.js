'use strict';
// Run from the project with the unpacked handoff, e.g.
// node review/history.js --lab ../SheepRiichi-Handoff --out /tmp/check-s4 [--full --workers 6]
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {parseArgs}=require('node:util');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(p,'utf8');
const json=p=>JSON.parse(read(p));

function seedRanges(archive){
  const ranges=[];
  function add(name,seed0,count){
    assert(Number.isInteger(seed0)&&seed0>=0&&Number.isInteger(count)&&count>0&&seed0+count<=2**32);
    ranges.push({name,seed0,count});
  }
  const local=name=>json(path.join(root,'results',name+'.json'));
  const old=name=>json(path.join(archive,'results',name+'.json'));
  for(const key of ['hanchan','mixed']){
    const data=local(key);
    add(key,data.seed,data.sets);
  }
  const r=local('ranking');
  add('ranking',r.seed0,r.combos*r.ordersPerCombo*r.wallSeedsPerOrder);
  const search=local('search');
  for(const stage of ['screen','finals','validation'])add('search/'+stage,search[stage].seed,search[stage].sets);
  const south=old('south4'),p99=old('test99');
  add('WitchLab/south4',south.seed0,south.N);
  add('WitchLab/p99',p99.seed,p99.sampleWalls);
  for(const name of ['trial','holdout']){
    const data=old(name);
    add('WitchLab/'+name,data.seed0,data.groups);
  }
  // Archive south4.cjs uses a second common stream for subsequent hands.
  const later=Array.from({length:south.N},(_,j)=>(south.seed0+j)^0x31245678).sort((a,b)=>a-b);
  for(const seed of later){
    const last=ranges.at(-1);
    if(last.name==='WitchLab/south4-next'&&last.seed0+last.count===seed)last.count++;
    else add('WitchLab/south4-next',seed,1);
  }
  return ranges;
}
function groupRows(file){
  return read(file).trim().split('\n').map(row=>JSON.parse(row)).sort((a,b)=>a.seed-b.seed);
}
function history({lab,out,full=false,workers='6',schedule}){
  assert(lab&&out,'请传 --lab 交接包解压目录 --out 新目录');
  assert(Number.isInteger(+workers)&&+workers>=1&&+workers<=32);
  assert(!schedule||full,'--schedule 用于完整核验时复用一次已完成的榜单重跑');
  lab=path.resolve(lab);
  const dir=path.join(lab,'WitchLab');
  const ref=name=>path.join(dir,'results',name);
  const plan=json(path.join(lab,'next-run.json'));
  const report={mode:full?'full':'quick',reference:plan.reference,node:process.version,commands:[]};
  assert(!fs.existsSync(out),'核验输出目录已存在，请使用新路径');
  fs.mkdirSync(out,{recursive:true});
  const save=(name,data)=>fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
  function run(file,...args){
    const start=Date.now();
    const cmd=path.join(file==='verify-handoff'?lab:dir,file+'.cjs');
    const p=spawnSync(process.execPath,[cmd,...args.map(String)],{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024});
    report.commands.push({script:file+'.cjs',args:args.map(a=>typeof a==='string'&&path.isAbsolute(a)?path.basename(a):a),
      exitCode:p.status,elapsedMs:Date.now()-start});
    if(p.stderr)fs.writeFileSync(path.join(out,file+'.log'),p.stderr,{flag:'a'});
    if(p.error)throw p.error;
    assert.equal(p.status,0,file+' 核验失败 '+p.stderr.slice(-1500));
    return p.stdout?JSON.parse(p.stdout):null;
  }
  try{
    const result=run('verify-handoff');
    save('verify',result);
    assert.equal(result.status,'reference-ok','核心文件与交接包版本不同，详见 verify.json');
    report.fingerprints=Object.keys(json(path.join(lab,'reference-files.json')));
    report.verifiedHands=result.pairs.flatMap(g=>g.verifiedHands).reduce((s,n)=>s+n,0);
    const ranges=seedRanges(dir);
    save('seeds',ranges);
    for(const s of plan.stages)for(const h of ranges)
      assert(s.seed0>=h.seed0+h.count||s.seed0+s.groups<=h.seed0,s.name+' 与 '+h.name+' 种子重合');
    const table=run('standings',ref('all.jsonl'));
    assert.deepEqual(table,json(ref('table.json')));
    const rank=json(path.join(root,'results','ranking.json'));
    assert.equal(table.all.hands,rank.hands);
    assert.equal(table.all.games,rank.games);
    for(const r of rank.board)assert.deepEqual(r.rankCounts,table.all.board.find(x=>x.name===r.name).ranks);
    report.ranking={games:table.all.games,hands:table.all.hands,excludingWeak:table.strong.board
      .filter(r=>['tuned','attack'].includes(r.name)).map(({name,games,totalRank})=>({name,games,totalRank}))};
    const p99=run('p99',full?12000:12,Math.min(+workers,full?32:12),81200000);
    assert.deepEqual(p99.results.map(x=>x.branch),['pass','8p','6p']);
    assert.deepEqual(p99.shapes.map(x=>x.total),[8,11,11]);
    assert.deepEqual(p99.original,json(ref('test99.json')).original);
    const south=run('south4',full?4800:12,58100000);
    assert.deepEqual(south.observed,json(ref('south4.json')).observed);
    assert.equal(south.withoutLeaderDefenseBoost,'7p');
    report.p99={sampleWalls:p99.sampleWalls,branches:p99.results.map(x=>x.branch),outs:p99.shapes.map(x=>x.total)};
    report.south4={samples:south.N,observedRanks:south.observed.map(x=>x.rank)};
    if(full){
      assert.deepEqual(p99,json(ref('test99.json')));
      assert.deepEqual(south,json(ref('south4.json')));
      report.p99.sixVsPass=p99.results.find(x=>x.branch==='6p').vsPass.net;
      report.south4.rank=south.stats.rank;
      for(const [name,repeats,first] of [['trial',30,91300000],['holdout',60,97600000]]){
        const row=run('trial',repeats,+workers,first);
        assert.deepEqual(row,json(ref(name+'.json')));
        const {pairedMatches,matchesWithExtraChi,betterRank,worseRank,rank}=row;
        report[name]={pairedMatches,matchesWithExtraChi,betterRank,worseRank,rank};
      }
      // Reproduction emits groups in worker completion order. Compare by seed.
      const tmp=schedule?null:fs.mkdtempSync(path.join(os.tmpdir(),'sheep-ranking-'));
      const replay=schedule?path.resolve(schedule):path.join(tmp,'replay.jsonl');
      if(tmp)run('reproduce',+workers,replay);
      const groups=groupRows(replay);
      assert.deepEqual(groups,groupRows(ref('all.jsonl')));
      assert.deepEqual(run('standings',replay),table);
      report.ranking.groupsMatched=groups.length;
      report.ranking.source=tmp?'reproduce.cjs':'supplied rerun';
      if(tmp){fs.unlinkSync(replay);fs.rmdirSync(tmp)}
    }
    report.status=full?'all-reference-data-matched':'reference-and-smoke-ok';
    return report;
  }catch(e){
    report.status='failed';
    report.error=e.stack;
    throw e;
  }finally{save('history',report)}
}
if(require.main===module){
  const {values}=parseArgs({options:{lab:{type:'string',default:process.env.LAB},
    out:{type:'string'},workers:{type:'string'},full:{type:'boolean'},schedule:{type:'string'}}});
  console.log(JSON.stringify(history(values),null,2));
}
module.exports={history,seedRanges};
