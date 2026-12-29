'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {relative,join}=require('node:path');
const {read,write}=require('./runner');
const {interval}=require('./statistics');
const {select}=require('./cases');
const {scan,firstDifference,snapshot,counterfactual}=require('./replay');
const {createBot}=require('../bots');
const {pack,label,cmp}=require('../riichi');
const {explain}=require('./explain');

const num=(x,n=5)=>x.toFixed(n);
const signed=(x,n=5)=>(x>0?'+':'')+num(x,n);
const percent=(x,n=3)=>num(x*100,n)+'%';
const size=n=>n.toLocaleString('en-US');
const ci=(x,n=5)=>!x.ci95||x.degenerate?'（样本差无变化，区间不可用）':'['+x.ci95.map(v=>signed(v,n)).join(', ')+']';
const effect=(x,n=5)=>signed(x.difference,n)+' '+ci(x,n);
const triple=x=>[x.better,x.same,x.worse].map(size).join(' / ');
const stages={smokeAA:'A/A 自检',exploreAB:'A/B 开发',confirmAB:'A/B 留出'};

function stageReport(s,stage,rows){
  const {a,b,delta:d}=s;
  const counts=(x,y)=>size(x)+' / '+size(y);
  const shifts=(from,to)=>rows.filter(x=>x[from].rank===4&&x[to].rank!==4).length;
  const out=shifts('a','b'),into=shifts('b','a');
  const moves=s.stage==='smokeAA'?'两边的动作、分数及顺位全部一致。':
    '候选让 '+out+' 对脱离第四，另有 '+into+' 对跌到第四。'+
    (out+into===0?'四位率差的正态近似区间退化，不能由此认定风险相等。':
      out+into<10?'只有 '+(out+into)+' 对改变了垫底状态，四位率差的正态近似区间尤其不稳定。':'');
  return [
    '### '+stages[s.stage]+' · '+size(s.pairs)+' 对',
    '',
    '种子 '+stage.seed0+'–'+(stage.seed0+s.groups-1)+'，每种排列 '+stage.repeatsPerOrder+' 组。'+
    '按全部配对计，改善 / 持平 / 退步为 **'+triple(s.all)+'**。'+
    '其中 '+s.changedSeeds+' 个种子有动作分歧，涉及 '+s.changedMatches+' 对，顺位为 '+triple(s.changed)+'。'+
    '有 '+s.nonzeroRankSeeds+' 个种子至少一对顺位不同。'+moves,
    '',
    '| 指标 | A · '+a.version+' | B · '+b.version+' | B − A，含可估计的 95% 区间 |',
    '| --- | ---: | ---: | ---: |',
    '| 平均终局顺位 | '+num(a.rank)+' | '+num(b.rank)+' | '+effect(d.rank)+' |',
    '| 一位率 | '+percent(a.firstRate)+' | '+percent(b.firstRate)+' | '+effect(d.firstPP,4)+' |',
    '| 四位率 | '+percent(a.lastRate)+' | '+percent(b.lastRate)+' | '+effect(d.lastPP,4)+' |',
    '| 场均净得点 | '+num(a.meanFinalNet,2)+' | '+num(b.meanFinalNet,2)+' | '+signed(d.net,2)+' |',
    '| 放铳率 | '+percent(a.dealInRate,4)+' | '+percent(b.dealInRate,4)+' | '+signed(d.dealInPP,4)+' |',
    '| 决策 P95（毫秒） | '+num(a.p95DecisionMs,3)+' | '+num(b.p95DecisionMs,3)+' | '+signed(d.p95Ms,3)+' |',
    '| 放铳局 / 对局数 | '+counts(a.dealIns,a.hands)+' | '+counts(b.dealIns,b.hands)+' | — |',
    '| 命中场数 / 命中决策 | '+counts(a.hitMatches,a.hits)+' | '+counts(b.hitMatches,b.hits)+' | — |',
    ...(a.blockedByRiichi===undefined?[]:['| 因立直保留原版的决策 | '+size(a.blockedByRiichi)+' | '+size(b.blockedByRiichi)+' | — |']),
    '| 同一视图异选次数 / 本家调用 | '+counts(a.changes,a.invocations)+' | '+counts(b.changes,b.invocations)+' | — |',
    '',
    '[实验清单]('+s.stage+'/manifest.json) · [逐对记录]('+s.stage+'/pairs.jsonl) · [耗时]('+s.stage+
      '/timings.jsonl) · [汇总]('+s.stage+'/summary.json)',''
  ];
}

function outcomes(rows,summary){
  const matrix=Array.from({length:4},()=>[0,0,0,0]);
  for(const {a,b} of rows)matrix[a.rank-1][b.rank-1]++;
  const lines=['### 留出集的顺位变化','',
    '每行是原版的终局顺位，每列是 v2 的终局顺位。对角线包含动作改变但顺位相同的场次。','',
    '| 原版 ↓ ／ v2 → | 第一 | 第二 | 第三 | 第四 |','| --- | ---: | ---: | ---: | ---: |',
    ...matrix.map((r,i)=>'| 第'+(i+1)+'位 | '+r.map(size).join(' | ')+' |'),''];
  if(rows.every(r=>(r.a.rank===4)===(r.b.rank===4))){
    // For independent seeds with potentially different risks p_i, the
    // probability of no changes is product(1-p_i) <= (1-mean(p_i))^N.
    const bound=100*(-Math.expm1(Math.log(.05)/summary.groups));
    lines.push('**补充风险估计**　'+size(summary.groups)+' 个种子组中，观察到 0 组改变任一轮座的垫底状态。'+
      '在种子组独立的假设下，这类变化的平均概率单侧 95% 上限为 '+num(bound,4)+'%。'+
      '这也为同一对手分布下的四位率绝对差提供了保守上限。'+
      '计算按种子组计，利用各组不发生变化的概率之积至多为 (1 − 平均变化概率) 的 '+summary.groups+' 次方。'+
      '这是事后补充，未用于修改预先规定的判断标准。','');
  }
  lines.push('候选有 '+size(summary.b.blockedByRiichi)+' 次决策满足首轮场况但已有立直，运行中已逐次核对，全部选择与同一视图下的原版一致。'+
    '两轮采用不同的起始种子，不能用本轮与首轮的差值推断 v2 相对 v1 的直接收益。','');
  return lines;
}

// Estimate conditional means with the same stratified, four-seat design.
// Linearize E[I * loss] / E[I] with influence I * (loss - mean) / frequency.
function diagnostic(rows,K,filter){
  const selected=rows.filter(x=>x.first&&filter(x.first));
  const n=selected.length;
  if(!n)return null;
  const freq=n/rows.length;
  function estimate(value){
    const m=selected.reduce((s,x)=>s+value(x),0)/n;
    const spread=interval(rows,K,x=>x.first&&filter(x.first)?(value(x)-m)/freq:0);
    return {...spread,difference:m,ci95:spread.ci95?.map(y=>m+y)};
  }
  return {n,freq,losses:selected.filter(x=>x.a.rank>1).length,
    drop:estimate(x=>x.a.rank-1),gap:estimate(x=>x.b.rank-x.a.rank)};
}
function development(plan,rows,out){
  const v2=plan.experiment==='S4-lead-v2';
  const groups=[
    ['有人立直',f=>f.riichi>0],['无人立直、有明副露',f=>!f.riichi&&f.maxCalls>0],
    ['无立直、无明副露',f=>!f.riichi&&!f.maxCalls],
    ['领先不足 1,000',f=>f.lead<1000],['领先 1,000–1,900',f=>f.lead>=1000&&f.lead<2000],
    ['领先 2,000–2,900',f=>f.lead>=2000],['本家未满 30,000',f=>f.score<30000],['本家至少 30,000',f=>f.score>=30000]
  ];
  if(v2){
    rows=require('./dev-profile').profiles(rows);
    const details=rows.filter(x=>x.first).map(x=>x.first.profile);
    write(join(out,'exploreAB','first-profiles.json'),details);
    const same=f=>f.profile.a.shanten===f.profile.b.shanten;
    groups.push(['同向听，未见进张增加',f=>same(f)&&f.profile.b.ukeire>f.profile.a.ukeire],
      ['同向听，未见进张相同',f=>same(f)&&f.profile.b.ukeire===f.profile.a.ukeire],
      ['同向听，未见进张减少',f=>same(f)&&f.profile.b.ukeire<f.profile.a.ukeire],
      ['向听数改变',f=>!same(f)],['计入进张分的弃牌集合改变',f=>f.profile.changedScan]);
  }
  const lines=['## 下轮选题只看开发集','',
    '按首次分歧时的公开信息分组。频率的分母是全部 '+size(rows.length)+' 对开发半庄。组内从第一到终局的平均跌位含守成的零值。'+
    '最后一栏比较整套策略。威胁、点差及分数等维度可以重叠。'+
    (v2?'[首处分歧明细](exploreAB/first-profiles.json)来自重演全部异选开发局的原版视图，已逐场检查动作指纹。':''),
    '',
    '| 分歧情境 | 对数（占开发集） | A 失首 | A 平均跌位 [95%] | 顺位差 B − A [95%] |',
    '| --- | ---: | ---: | ---: | ---: |'];
  for(const [name,pred] of groups){
    const g=diagnostic(rows,plan.orderCount,pred);
    if(!g)continue;
    lines.push('| '+name+' | '+g.n+'（'+percent(g.freq,2)+'） | '+g.losses+' | '+effect(g.drop,2)+' | '+effect(g.gap,2)+' |');
  }
  lines.push('','均值区间按种子轮座与对手排列分层，使用比值估计的一阶近似。分歧样本少，区间可能超出自然范围，未做多重比较校正。'+
    '这些类别只帮助选题。失首还会受到流局、庄家连庄、西入和后续决策影响。不能把全部跌位算作某一手的失误。','',
    v2?
    '**下一轮可检验的问题**　保留 v2 的场况限制，仅在两种弃牌向听数相同且候选有更多未见进张时才换牌，能否提高平均顺位？'+
    '其余情况用原版，沿用全样本配对和避四门槛，重新分配种子。未见进张含对手手牌和王牌，不能直接当作可摸牌数。'+
    '另一个需单独验证的问题是二向听以上只对前三项计算进张的做法。改变防守权重会改变入选项，可能同时改变进张评分。':
    '**下一轮可检验的问题**　把降低防守倍率的条件限定在无人立直时，能否改善终局顺位？'+
    '先在开发资料上逐次定位立直出现前后的现物、向听损失和真正放铳的那张牌，保留推进后反超的反例。'+
    '以原版为对照，维持点差范围和鸣牌逻辑，重新预登记并使用全新的留出种子。'+
    '副露数及 30,000 点返还线先作为记录字段，分开研究。','');
  return lines;
}
function historic(out){
  const file='history/full/history.json';
  if(!fs.existsSync(join(out,file)))return [];
  const h=read(join(out,file));
  assert.equal(h.status,'all-reference-data-matched');
  const {ranking:r,p99:p,south4:s,holdout:c}=h;
  const boardFile='history/standings.json';
  const board=fs.existsSync(join(out,boardFile))?read(join(out,boardFile)).all:null;
  const leader=board?.board.slice().sort((a,b)=>a.avgRank-b.avgRank)[0];
  return ['## 历史复现','',
    '参考提交 '+h.reference.slice(0,7)+' 的 '+h.fingerprints.length+' 个核心文件与交接包一致。四份旧谱共 '+h.verifiedHands+
    ' 局验证通过，原榜 '+size(r.groupsMatched)+' 组、'+size(r.games)+' 场、'+size(r.hands)+' 局逐组一致。'+
    (leader?'[八 Bot 全榜]('+boardFile+')中 '+leader.name+' 的平均顺位 '+num(leader.avgRank)+' 最靠前。':'')+
    '排除随机型和摸切型后，'+r.excludingWeak.map(b=>b.name+' 出场 '+size(b.games)+' 次、顺位总和 '+size(b.totalRank)).join('，')+'。','',
    '- 第 99 页的固定题形中，过、吃三万切八筒、吃三万切六筒的未见进张分别为 '+p.outs.join(' / ')+'。'+
    size(p.sampleWalls)+' 组中，吃后切六筒相对过平均多 '+p.sixVsPass.mean+' 点。',
    '- 旧鸣牌规则开发 '+size(h.trial.pairedMatches)+' 对，独立验证 '+size(c.pairedMatches)+' 对。新增吃牌 '+c.matchesWithExtraChi+
    ' 对中，改善 / 持平 / 退步为 '+[c.betterRank,c.matchesWithExtraChi-c.betterRank-c.worseRank,c.worseRank].join(' / ')+
    '。全样本顺位差 '+signed(c.rank.gap)+' '+ci(c.rank)+'，未纳入本轮策略。',
    '- 91300002 的首次分歧在 (11, 43)，过改为吃九筒切三索，终局四位变三位。91300033 在 (8, 6) 从过改为吃八万切三筒，终局一位变四位。',
    '- 后一例在 (10, 39) 余 36 张，局内前缀、合法动作相同，可见字段只差分数。落后 4,100 点切七筒，领先 2,400 点切六万。'+
    '六万是现物，后来七万放铳。用领先视图仅换成七筒时原牌山从第四变第一。旧脚本重洗 '+size(s.samples)+
    ' 次的七筒减六万顺位差为 '+signed(s.rank.gap7pMinus6m)+' '+ci(s.rank)+'，只能用来提出假设。','',
    '[核验数据]('+file+') · [核心指纹与牌谱定位](history/full/verify.json) · [旧种子表](history/full/seeds.json)',''];
}

const who=['自己','下家','对家','上家'];
const tileAction=a=>a.type==='discard'?(a.riichi?'立直切':'切')+label(a.tile):a.type;
const coord=f=>'('+f.handIndex+', '+f.decisionIndex+')';
const end=x=>'第 '+x.rank+' 位，'+size(x.score)+' 点';
const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
const command=(base,side)=>'node review.js --game '+quote(base+'/'+side+'.json');
function branchText(x,side){
  const f=x.first,info=x[side];
  const kind={draw:'荒牌流局',abort:'中途流局',ron:'荣和',tsumo:'自摸',nagashi:'流局满贯'};
  const event=info.dealt?'本家打'+label(info.dealt)+'放铳':
    (info.winners||[]).map(i=>who[(i-x.hero+4)%4]).join('、')+(kind[info.type]||info.type);
  return event+'，本局 '+signed(f['delta'+side],0)+' 点，终局'+end(x.final[side==='A'?0:1]);
}
function reason({rows,a,b}){
  const x=rows.find(r=>r.tile===a.tile),y=rows.find(r=>r.tile===b.tile);
  if(!x||!y)return '';
  let why='防守扣分差从 '+num(y.A.riskCost-x.A.riskCost,2)+' 缩到 '+num(y.B.riskCost-x.B.riskCost,2)+'。';
  if(x.shanten>y.shanten)why+='B 保住了更低的向听数。';
  if(x.shanten===y.shanten&&x.ukeire===y.ukeire)why+='两种打法的向听和未见进张相同，需再看牌形与宝牌损失。';
  if(x.A.scanned!==x.B.scanned||y.A.scanned!==y.B.scanned)why+='倍率也改变了进张计算的入选顺序，不能仅用危险度解释。';
  return why;
}

// Probe later disagreements on the candidate's own trajectory. Never
// transplant a later action across different trajectories by its index.
function later(B,player,base,count){
  const points=scan(B,player,createBot('tuned'));
  assert.equal(points.length,count);
  return points.slice(1).flatMap(next=>probe(B,base,player,next));
}
function probe(B,base,player,next){
  const {handIndex,decisionIndex,view,actions,a,b}=next;
  const e=explain(view,actions,B.mode,B.experiment);
  assert.deepEqual([e.a,e.b],[b,a]);
  const {observed}=counterfactual(B,{handIndex,decisionIndex,alternative:b});
  assert.equal(observed.a.score,B.scores[player]);
  const old=e.rows.find(r=>r.tile===b.tile);
  const safe=old?.safe.length?'，是'+old.safe.join('、')+'的现物':'';
  const outcome=observed.a.score===observed.b.score&&observed.a.rank===observed.b.rank?
    '两路均为'+end(observed.a):'从'+end(observed.a)+'变为'+end(observed.b);
  const danger=view.opponents.filter(o=>o.riichi).length;
  return ['沿 B 的实际牌谱到 '+coord(next)+'，余 '+view.remain+' 张，'+danger+' 家立直。B '+tileAction(a)+
    '，同一视图下原版会'+tileAction(b)+safe+'。只在这里改一次，随后两路继续用 B，原牌山终局'+outcome+'。','',
    '~~~sh',command(base,'B')+' --hand '+handIndex+' --decision '+decisionIndex+' --action '+quote(JSON.stringify(b)),'~~~',''];
}

function lesson(out,item,index,plan){
  const {row,kind,key,why}=item,{first:f,hero}=row;
  const id=row.seed+'-r'+row.rotation,folder='exploreAB/cases/'+id;
  const load=name=>read(join(out,folder,name+'.json'));
  const x=load('outcome'),A=load('A'),B=load('B'),{view:v,actions}=load('view'),e=load('analysis');
  const {observed:o,sampling:s}=x.fork;
  assert.deepEqual([x.id,x.first,x.kind,x.key,x.why],[id,f,kind,key,why]);
  assert.deepEqual([s.samples,s.seed0],[plan.diagnostics.samples,plan.diagnostics.seed0+index*plan.diagnostics.samples]);
  assert.deepEqual(firstDifference(A,B),{handIndex:f.handIndex,decisionIndex:f.decisionIndex,player:hero,a:f.a,b:f.b});
  assert.deepEqual(snapshot(A,f.handIndex,f.decisionIndex),{view:v,actions,action:f.a});
  assert.deepEqual(e,explain(v,actions,row.mode,row.experiment));
  const base=relative(process.cwd(),join(out,folder));
  const draw=v.phase==='draw';
  const hand=pack((draw?v.hand.slice(0,-1):v.hand.slice()).sort(cmp));
  const lines=['### 第 '+(index+1)+' 题 · '+id+' · '+coord(f),'',
    '南四局 '+v.honba+' 本场，供托 '+v.sticks+' 根，余 '+v.remain+' 张。本家绝对座位 '+hero+'，自风'+
    '东南西北'[v.seat-1]+'，领先 '+size(f.lead)+' 点。宝牌指示牌 '+pack(v.indicators)+'。','',
    '| 位置 | 分数 | 立直 | 牌河 | 副露及暗杠 | 另记安牌 |',
    '| --- | ---: | --- | --- | --- | --- |'];
  for(const [j,p] of [v,...v.opponents].entries()){
    lines.push('| '+who[j]+((hero+j)%4===v.dealer?'（庄）':'')+' | '+size(v.scores[j])+' | '+
      ((j?p.riichi:v.locked)?'立直':'—')+' | '+(pack(p.river)||'—')+' | '+(p.melds.join(' ')||'—')+' | '+(pack(p.safe)||'—')+' |');
  }
  lines.push('','**手牌 '+hand+(draw?'　摸 '+v.hand.at(-1):'　鸣牌后')+'**　[仅看题面]('+folder+'/view.json)','',
    '合法选择共 '+actions.length+' 项。'+actions.map(a=>a.type==='discard'?tileAction(a):JSON.stringify(a)).join('、')+'。','',
    '<details><summary>展开评分、换打结果和重演命令</summary>','',
    kind+' · '+why.join('、')+'。'+x.classification+'。'+reason(e),'',e.markdown,'',
    '**原牌山只改这一步**　后续两路都按 A 版阵容。原选本局 '+signed(o.a.handPoints,0)+' 点，终局'+end(o.a)+
      '。替代动作本局 '+signed(o.b.handPoints,0)+' 点，终局'+end(o.b)+'。','',
    '**共享重洗**　'+s.samples+' 对，平均顺位 '+num(s.rank.a,3)+' → '+num(s.rank.b,3)+'，差 '+effect(s.rank,3)+
      '。改善 / 持平 / 退步为 '+[s.better,s.tied,s.worse].join(' / ')+'。仅反映固定暗牌、王牌下的波动。','',
    '**整套策略**　A '+branchText(x,'A')+'。B '+branchText(x,'B')+'。两条路径上各自与另一策略的异选次数为 '+
      x.final.map(y=>y.changes).join(' / ')+'。','');
  if(row.b.changes>1)lines.push(...later(B,hero,base,row.b.changes));
  lines.push('[评分细节]('+folder+'/analysis.json) · [换打数据]('+folder+'/outcome.json) · [完整 A 谱]('+folder+
    '/A.json) · [完整 B 谱]('+folder+'/B.json)','',
    '~~~sh',command(base,'A')+' --against '+quote(base+'/B.json')+' --samples '+s.samples+' --seed '+s.seed0,
    '~~~','','</details>','');
  return lines;
}

function practice(plan,out,dev){
  const dir=join(out,'exploreAB');
  const cert=read(join(dir,'review-check.json'));
  const {selected,losses}=select(dev.rows,plan.diagnostics);
  assert.deepEqual([cert.study,cert.pairsHash,cert.queued,cert.ids],
    [dev.summary.study,dev.summary.pairsHash,losses.length,selected.map(({row})=>row.seed+'-r'+row.rotation)]);
  assert.equal(fs.readFileSync(join(dir,'losses.jsonl'),'utf8'),losses.map(x=>JSON.stringify(x)+'\n').join(''));
  const lines=['## 先选牌，再看结果','',
    '开发集共有 ['+size(cert.queued)+' 场进入复盘队列](exploreAB/losses.jsonl)。触发条件为南四领先后失首、最终第四、末局跌位或单局放铳净损失至少 '+
    size(plan.diagnostics.largeLoss)+' 点，重复条件只记一场。从发生分歧的场次中按威胁和点差分组，优先跌位多、失点多的例子，'+
    '兼顾不同对手顺序，同种子只取一场。收录 '+cert.losses+' 场败局、'+cert.controls+' 场原版守成的对照。','',
    '每题标注种子、轮座和从零开始的（局索引，四家决策索引）。唯一合法动作不计入。m、p、s、z 表示万、筒、索、字，0 为赤五，! 为暗杠。'+
    '另记安牌包括被鸣走的弃牌与立直后的安全记录，不重复计入可见张数。若门槛算得 0，表示已有供托等足以跨越点差，仍需合法和牌。','',
    '所有入选例都通过裁判、状态和合法动作校验。评分出现分歧不能证明输家犯错，未听的打点保留为未知。'+
    '原牌山只强制一次合法动作，重洗只动尚可摸到的活牌，对手暗牌、王牌及已被杠移走的尾牌保持原样。'+
    '每组后续局共用新种子，保留连庄和西入。单题区间用共享采样的配对差近似，未校正选题偏差。',''];
  selected.forEach((item,i)=>lines.push(...lesson(out,item,i,plan)));
  return lines;
}

function report(plan,out,data){
  const find=name=>data.find(x=>x.summary.stage===name);
  const holdout=find('confirmAB')?.summary,dev=find('exploreAB');
  const lines=['# 小羊雀室 · '+plan.experiment+' 南四局小幅领先时的防守',''];
  if(holdout){
    const {pairs,groups,delta:d,verdict,changedMatches,changed}=holdout;
    const fourth=d.lastPP.degenerate?'**'+signed(d.lastPP.difference,4)+' 个百分点**，常规区间退化':
      '**'+effect(d.lastPP,4)+' 个百分点**';
    lines.push('**'+verdict+'。** 独立留出 '+size(groups)+' 组、'+size(pairs)+' 对半庄。平均终局顺位从 '+
      num(holdout.a.rank)+' 到 '+num(holdout.b.rank)+'，候选减原版为 **'+effect(d.rank)+'**。四位率差为 '+
      fourth+'。方括号内均为近似 95% 区间。','',
      '真实动作发生变化的有 '+changedMatches+' 对（'+percent(changedMatches/pairs,2)+'），改善 / 持平 / 退步为 '+
      triple(changed)+'。全样本只有 '+(changed.better+changed.worse)+' 对终局顺位不同。'+
      (d.rank.ci95[0]<=0&&d.rank.ci95[1]>=0?'平均顺位差的区间跨零，无法确认有益或有害。':'')+'原版 tuned 保持默认。','');
  }else lines.push('**留出验证未运行或尚未完成，保留原版。**','');
  const g=plan.gates;
  const gate=plan.candidate.requireNoRiichi?'，且四家均未立直':'';
  lines.push('A 采用原版 tuned。B 只在半庄南四局（含连庄）、闲家严格领先不足 3,000 点'+gate+'时，将摸牌或鸣牌后弃牌的额外防守倍率从 1.5 调到 1.0。'+
    (gate?'每一步重新检查，任一家立直后即恢复原版。副露不触发回退。':'')+
    '领先状态、立直规则、鸣牌和三家对手不变。策略只接收裁判发给本家的可见局面及合法动作。','',
    '换版须同时满足顺位差区间上界小于 '+g.upper95RankDifferenceExclusive+'、四位率差上界不超过 '+
    signed(100*g.upper95LastRateDifferenceInclusive,2)+' 个百分点、确有异选且测试和完整性检查通过。'+
    '程序额外要求区间非退化且至少 10 个种子出现顺位差异。只给建议，工具不会改写默认策略。','',
    '## 配对验证','',
    '三赤半庄。从 '+plan.opponentPool.join('、')+' 不重复有序取三，按 '+plan.orderCount+' 种顺序分层。'+
    '每组从同种子独立打完两场并轮座四次，第一阶段两侧都用原版。配对均按 B 减 A，顺位差为负表示改善。'+
    '先对每个种子的四座取平均差 d。令 n 为层内种子数，s² 为层内 d 的样本方差，N 为总种子数。标准误为 √Σ(n × s²) / N，区间取均值 ± 1.96 倍标准误。','',
    '率差单位为百分点。顺位、一位率、四位率和净得点按半庄，净得点从 25,000 起算。放铳率按实际局数。'+
    'P95 只计本家实际调用，向上取整至微秒，受线程调度和缓存影响。A/A 零差用于查错。'+
    '每条路径都在目标决策用同一视图询问另一策略，异选次数包含分叉后的连锁变化。','');
  for(const stage of plan.stages){
    const d=find(stage.name);
    if(d)lines.push(...stageReport(d.summary,stage,d.rows));
    else lines.push(stages[stage.name]+'未运行或尚未完成。','');
  }
  if(gate&&holdout)lines.push(...outcomes(find('confirmAB').rows,holdout));
  lines.push(...historic(out));
  for(const file of ['preflight.log','tests.log','audit.log'])if(fs.existsSync(join(out,file)))lines.push('[测试记录 '+file+']('+file+')','');
  if(dev)lines.push(...development(plan,dev.rows,out),...practice(plan,out,dev));
  write(join(out,'review.md'),lines.join('\n'));
}
module.exports={report,diagnostic};
