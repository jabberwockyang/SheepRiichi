'use strict';
// Render the frozen study from its public summaries. No training or collection.
const fs=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {plan,read,write,seating}=require('./data');
const {predictor}=require('./model');
const {snapshot}=require('../review/replay');
const R=require('../riichi');
const models=['B0','B1','B2'];
const fmt=(x,n=6)=>x.toFixed(n);
const sign=x=>(x<0?'−':'+')+fmt(Math.abs(x),7);
const pct=(x,n=2)=>fmt(x*100,n)+'%';
const num=x=>x.toLocaleString('en-US');
const code=x=>String.fromCharCode(96)+x+String.fromCharCode(96);
const list=a=>a.length?code(a.join(' ')):'—';
const diff=g=>g.B2.brier-g.B1.brier;
const relative=['本家','下家','对家','上家'];
const winds='东南西北';
const round=v=>winds[v.round-1]+'一二三四'[v.dealer]+'，'+v.honba+' 本场，'+v.sticks+' 供托';
const modelsText=p=>models.map(k=>k+' '+pct(p[k])).join('、');
const table=(heads,rows)=>{
  const line=xs=>'| '+xs.join(' | ')+' |';
  return [line(heads),line(heads.map((_,i)=>i?'---:':'---')),...rows.map(line)].join('\n');
};
const binCell=b=>b.n?[num(b.n),pct(b.mean),pct(b.rate)].join(' / '):'0 / — / —';

function exercise(get,id,title,d){
  const path='predictionHoldout/'+id;
  const {view:v,target:t,predictions:p}=get(path+'-view.json'),answer=get(path+'-answer.json');
  const {seed,orderIndex,rotation,handIndex,decisionIndex,targetSeat,shapeTenpai}=answer;
  const name=seating(orderIndex,rotation).lineup[targetSeat];
  const shown=[{...v,riichi:v.locked},...v.opponents];
  const draw=v.phase==='draw',hand=draw?v.hand.slice(0,-1):v.hand.slice();
  const bin=d.main.B2.bins[Math.min(9,Math.floor(10*p.B2))];
  const rate=d.slices.calls[v.opponents[t-1].calls].rate;
  const rows=shown.map((o,i)=>[relative[i]+(i===t?'（目标）':'')+((v.player+i)%4===v.dealer?' · 庄':''),
    num(v.scores[i]),o.riichi?'已立直':'未立直',list(o.melds),list(o.river),list(o.safe)]);
  const o=v.opponents[t-1],last=o.river.slice(-3).map(t=>R.label(t)).join('、');
  const describe=relative[t]+(o.calls?'有 '+o.calls+' 组明副露':'门清未立直')+'，最后三张是'+last+'。'+
    'B2 比 B1 '+(p.B2<p.B1?'低 ':'高 ')+fmt(100*Math.abs(p.B2-p.B1),2)+' 个百分点。'+
    (shapeTenpai?'末段连打幺九牌也无法排除门清听牌。':'即使临近尾巡，两副露的庄家仍可能没有听牌。');
  return [
    '### '+title,
    `${round(v)}，余 ${v.remain} 张。本家绝对座位 ${v.player}，${winds[v.seat-1]}家。宝牌指示 ${list(v.indicators)}。手牌 ${code(R.pack(hand.sort(R.cmp)))}${draw?'，摸入 '+code(v.hand.at(-1)):'，鸣牌后待打'}。请估计**${relative[t]}**此刻是否形听。`,
    table(['座位','点数','立直','面子','现存牌河，从早到晚','额外安全记录'],rows),
    `[出牌前视图与合法动作](${path}-view.json) · ${modelsText(p)}。`,
    '<details><summary>展开裁判真值与复盘</summary>',
    `**${shapeTenpai?'低估，实际已形听':'高估，实际未形听'}。** ${describe}同样明副露数的全部样本中，实际形听率为 ${pct(rate)}。B2 同一概率箱的 ${num(bin.n)} 条记录里，预测均值为 ${pct(bin.mean)}，实际为 ${pct(bin.rate)}。两种分组分别统计。`,
    `[独立答案](${path}-answer.json) · 种子 ${seed}，阵容 ${orderIndex}，轮座 ${rotation}，坐标 ${code('('+handIndex+','+decisionIndex+')')}，目标绝对座位 ${targetSeat}（${name}）。身份只用于事后核查。`,
    '</details>'
  ].join('\n\n');
}

function report(out){
  const get=f=>read(join(out,f)),exists=f=>fs.existsSync(join(out,f));
  if(!exists('history.json'))write(join(out,'history.json'),require('./history').history());
  const hist=get('history.json'),h=hist.total,c=hist.case6p;
  if(exists('after-hook.json'))assert.deepEqual(hist,get('after-hook.json'));
  const modelsFile=get('models.json'),fit=get('fit.json'),cal=get('calibrate.json').diagnostics;
  const dev=get('development/metrics.json'),d=get('predictionHoldout/metrics.json');
  const v=get('validation.json'),walls=get('wall-audit.json'),man=get('manifest.json');
  const splits=plan.splits.map(s=>get(s.name+'/summary.json').summary);
  const total=(k,start=0)=>splits.slice(start).reduce((n,s)=>n+s[k],0);
  const main=d.main,{B1,B2}=main,test=d.paired['B2-B1'],open=d.slices.open.open;
  const prob=k=>pct(main[k].mean,3);
  const path='S4-lead-v2/exploreAB/cases/'+c.id+'/A.json';
  const {view,actions}=snapshot(read(join(__dirname,'..','results',path)),c.handIndex,c.decisionIndex);
  const six=Object.fromEntries(models.map(k=>[k,predictor(modelsFile[k])(view,actions)[2].probability]));
  const lines=[],add=(...parts)=>lines.push(...parts);
  add('# RiverRead-v1 研究报告 · 牌河先后顺序能帮助判断听牌吗？',
    `**${d.judgment.supportsOrder?'有帮助，幅度有限。':'证据尚不足。'}** 在 ${num(splits[4].matches)} 场新种子半庄里，同一批未立直对手的 Brier 分数从无序模型的 ${fmt(B1.brier)} 变为顺序模型的 ${fmt(B2.brier)}（越低越好）。配对差 B2 − B1 为 **${sign(test.difference)}**，95% 区间 **[${test.ci95.map(sign).join('，')}]**，相对降幅 ${pct(-test.difference/B1.brier)}。结论限于本模拟器和这五种对手。下一步用冻结模型对决策逻辑独立的对手复测，重点检查副露和高概率段。`,
    `本轮只预测当前手牌在结构上是否已听牌，简称“形听”。模型不判断等哪张、能否荣和或会输多少点。所有比赛的本家仍由原版 tuned 决策。S4-lead-v3 保留为候选，尚未运行。`,
    '## 1　历史复现与六筒验收',
    `从两轮南四局各取 13 场原版牌谱，逐局重放。仅本项诊断要求倒序后牌河实际改变。共核对 ${num(h.positions)} 个决策、${num(h.choices)} 个候选。原版重放与记录分歧 ${h.baselineReplayDisagreements} 次。下面只改三家的牌河字段 river，保留立直、安全记录和面子，未用改造视图续打。`,
    table(['操纵及统计单位','首轮','第二轮','合计'],[
      ['各家内部倒序，危险度改变的候选','riskChangesAfterReverse'],
      ['各家内部倒序，tuned 改选的决策','tunedChangesAfterReverse'],
      ['各家内部倒序，v2 改选的决策','v2ChangesAfterReverse'],
      ['三家循环互换，危险度改变的决策','positionsWithRiskChangeAfterRotation'],
      ['三家循环互换，tuned 改选的决策','tunedChangesAfterRotation']
    ].map(([label,k])=>[label,...[hist.v1,hist.v2,h].map(x=>num(x[k]))])),
    `[复现数据](history.json)表明，旧算法区分牌河归属，本组未见顺序影响。旧题库经过筛选，仅作诊断。`,
    `**六筒题面**　${round(view)}，本家 ${num(view.scores[0])} 点，领先 ${num(view.scores[0]-Math.max(...view.scores.slice(1)))} 点，余 ${view.remain} 张。上家未立直，明示 ${list(c.upstreamMelds)}。在 ${code('(8,55)')} 切六筒可听牌。旧算法对上家给出“${c.upstreamReasons.join('、')}”，综合危险度 ${c.oldRiskIndex}，这个分数没有概率单位。仅输入此时题面，预测上家形听的概率为 ${modelsText(six)}。`,
    '<details><summary>展开六筒单骑答案</summary>',
    `[原版牌谱](../${path})中，${code('(8,44)')} 是策略首次分歧。切六筒后，${code('(8,56)')} 上家能合法荣和。离线从响应手牌移除来牌得到 ${code('6p678s')}，只等 ${code(c.labelsOnly.upstreamWaits.join(' '))}，本家损失 ${num(-c.labelsOnly.heroDelta)} 点。筋与壁能限制部分顺子等待，单骑仍然存在。B2 的 ${pct(six.B2)} 只对应上家整体形听，无法由此换算六筒放铳率。`,
    '</details>',
    '## 2　独立验证',
    `共 ${num(d.timing.calls)} 次本家出牌决策，三家合计 ${num(d.total)} 条。目标已立直且宣言成立的 ${num(d.riichi.n)} 条全部形听，按规则返回 1，单列在主评测之外。余 ${num(main.n)} 条中，${num(main.positive)} 条形听，比例 **${pct(main.rate,3)}**。其他对手可以已立直。`,
    table(['模型','Brier ↓','对数损失 ↓','PR-AUC ↑','准确率 ↑','预测均值','ECE ↓','三家 P95'],[...models,'shuffle'].map(k=>{
      const a=main[k];
      return [k==='shuffle'?'B2 打乱':k,fmt(a.brier),fmt(a.logLoss),fmt(a.prAuc),pct(a.accuracy,3),
        prob(k),pct(a.ece,3),k==='shuffle'?'—':d.timing.p95[k]+' μs'];
    })),
    `一律猜未听也有 ${pct(1-main.rate,3)} 准确率，因此以概率误差 Brier 为主。准确率按 0.5 划分，PR-AUC 用同分合并的阶梯式平均精确率（AP），对数损失取自然对数。P95 按本机逐次调用计时，含一次三家特征提取及推理。B1、B2 共用完整提取器，B1 只读无序前缀，微小耗时差不宜用于排序。`,
    table(['按 50% 判听','正确判听','误报','漏报','判听精确率','形听召回率'],models.map(k=>{
      const high=main[k].bins.slice(5);
      const tp=high.reduce((n,b)=>n+b.positive,0),called=high.reduce((n,b)=>n+b.n,0);
      const fp=called-tp,fn=main.positive-tp;
      assert.equal(main[k].accuracy,(main.n-fp-fn)/main.n);
      return [k,num(tp),num(fp),num(fn),pct(tp/called),pct(tp/main.positive)];
    })),
    '判听精确率表示判为听牌的记录中有多少确实听牌，召回率表示真实听牌记录中有多少被判出。这里的 50% 仅用于评价预测，实战防守阈值尚未研究。',
    table(['同样本配对','Brier 差','95% 区间'],Object.entries(d.paired).map(([k,p])=>
      [k.replace('shuffle','打乱').replace('-',' − '),sign(p.difference),'['+p.ci95.map(sign).join('，')+']'])),
    `[逐种子损失与完整指标](predictionHoldout/metrics.json)按 ${d.bootstrap.strata} 个有序阵容分层，每层有放回抽取 10 组种子。每组保留四个座位及全部决策，按抽中样本总数重算配对差。固定随机种子 ${d.bootstrap.seed}，重复 ${num(d.bootstrap.samples)} 次，取 2.5% 和 97.5% 分位数。独立抽样单位是 ${d.bootstrap.groups} 个种子组，不能把同一局相邻决策视作独立。`,
    `B1 对 B0 的改善更大，体现了额外可见信息的价值。检验顺序只看自然牌局 B2 对 B1。另以随机种子 ${d.orderCheck.shuffleSeed} 逐决策打乱每家现存牌河，其他输入和权重固定。B1 改变 ${d.orderCheck.unorderedChanged} 次，B2 改变 ${num(d.orderCheck.orderedChanged)} 条。打乱会产生不自然的牌河，只用于检查敏感性。`);

  const b=B2.bins[8],guard=plan.prediction;
  add('## 3　校准与高置信误差',
    `冻结前把“校准无明显退化”具体化为两项要求，B2 的十箱加权绝对校准误差（ECE）最多比 B1 高 0.003，对数损失不高于 B1。实测 ECE 从 ${pct(B1.ece,3)} 变为 ${pct(B2.ece,3)}，对数损失从 ${fmt(B1.logLoss)} 变为 ${fmt(B2.logLoss)}，${d.judgment.calibrated?'通过':'未通过'}。整体均值接近真实比例，高概率段仍偏乐观。`,
    '同一行按各自预测分箱，样本成员可能不同。每格依次为 **样本数 / 平均预测 / 实际形听率**。区间左闭右开，末箱含 1。',
    table(['预测区间',...models],B2.bins.map((x,i)=>[pct(x.lo,0)+'–'+pct(x.hi,0),...models.map(k=>binCell(main[k].bins[i]))])),
    `B2 在 80%–90% 箱的预测均值为 ${pct(b.mean)}，实测 ${pct(b.rate)}，高出 ${fmt((b.mean-b.rate)*100,2)} 个百分点。高分段的局部偏差会被大量低概率样本稀释。`,
    table(['模型','高估次数 / p ≥ 80%','该组未听率','漏报次数 / p ≤ 20%','该组形听率'],models.map(k=>{
      const a=main[k];
      return [k,num(a.highFP)+' / '+num(a.highN),pct(a.highFP/a.highN),num(a.lowFN)+' / '+num(a.lowN),pct(a.lowFN/a.lowN)];
    })),
    `低概率组内的形听比例虽低，但覆盖面很大。全部真实形听记录中，有 ${pct(B2.lowFN/main.positive)} 被 B2 估为 ${pct(guard.low,0)} 或更低。各项计数的单位是“决策 × 目标对手”，同一人同一局可能出现多次。`,
    '## 4　分组观察',
    '按余牌数反映局面进度。明副露数为零时仍可有暗杠。每个维度分别覆盖整个主样本。对手名称只在预测结束后联表，用来观察模型对不同打法的偏差。',
    table(['分组','样本','实际形听','B2 均值','B1 Brier','B2 Brier','B2 − B1'],
      Object.entries(d.slices).flatMap(([group,cells])=>Object.entries(cells).map(([k,g])=>{
        const label={band:'余 '+k+' 张',calls:k+' 明副露',open:k==='open'?'有明副露':'门清',
          dealer:k==='dealer'?'庄家':'闲家',bot:k}[group];
        return [label,num(g.n),pct(g.rate),pct(g.B2.mean),fmt(g.B1.brier),fmt(g.B2.brier),sign(diff(g))];
      }))),
    `有明副露者占 ${pct(open.n/main.n)}，按“该组样本数 × 平均损失差”计算，贡献了总改善的 **${pct(open.n*diff(open)/(main.n*diff(main)),1)}**。剩 0–13 张时改善比早段更大。五种对手的 Brier 点估计均下降，但对 sheep 的平均预测只有 ${pct(d.slices.bot.sheep.B2.mean)}，实测为 ${pct(d.slices.bot.sheep.rate)}。这些是留出集的描述性发现，未逐组做显著性检验。`,
    '## 5　两道出牌前的盲测题',
    '选例规则在评测前固定。目标牌河至少六张，在高置信误报和低置信漏报中分别取最接近 90% 与 5% 的一条。两题只展示当时可见内容，展开后可核查真值。m、p、s、z 为万、筒、索、字，0 表示赤五。安全记录可能包含已被鸣走的牌，不能与牌河相加当作额外实体。',
    exercise(get,'falseAlarm','甲 · 两副露，余牌不多',d),
    exercise(get,'miss','乙 · 南四局，门清未立直',d),
    '## 6　样本、训练与隔离',
    `采用 ${man.config.node}，三赤半庄，25,000 点起、30,000 点返。观察席固定为原始槽位 0 的 tuned。从 ${plan.opponentPool.join('、')} 中取三家且不重复，枚举 60 种排列。按“起始种子 + 阵容索引 + 60 × 重复索引”发牌，每种子轮座四次。正式四区共 ${num(total('matches',1))} 场、${num(total('hands',1))} 局、${num(total('primary',1))} 条未立直记录，另有试跑。每场只走自然策略轨迹。`,
    table(['分区 · 逐场记录','首种子','种子组','半庄','局','决策','三家样本','未立直','重算标签'],splits.map((s,i)=>[
      '['+['试跑（排除）','训练','开发','校准','独立留出'][i]+']('+s.name+'/games.jsonl)',plan.splits[i].seed0,
      ...['groups','matches','hands','decisions','rows','primary','checkedLabels'].map(k=>num(s[k]))])),
    `同一初始种子的全部轮座、局、决策与对手均留在同一区。检查[起始种子台账](seed-ledger.json)及全部 ${num(total('hands'))} 局的实际局种子和牌山摘要，共 ${num(walls.uniqueWalls)} 副不同牌山，[跨组重用](wall-audit.json)为 ${walls.overlap}。同一种子组内轮座共用对应局牌山。试跑用 ${get('fixturePilot/summary.json').workers} 个线程，采集耗时 ${fmt(get('fixturePilot/summary.json').elapsedMs/1000,2)} 秒，进程峰值 RSS 约 ${fmt(get('fixturePilot/summary.json').peakRSSKiB/1024,0)} MiB。`,
    '### 三组模型怎样比较',
    '- **B0** 按五段余牌数和 0、1、2、3+ 明副露估计训练集经验率，加入相当于 30 个全局先验样本的平滑项。',
    `- **B1** 共有 ${fit.schema.baseDim} 维。加入可见牌、本家手牌、目标牌河的无序计数、花色、役牌、可见宝牌、面子、点差和庄位等。已在 visible 中的面子牌只计一次。`,
    `- **B2** 保留全部 B1 特征，另加 ${fit.schema.dimensions-fit.schema.baseDim} 维顺序特征，包括末三张及缺失标志、前后段花色变化、关键牌切出位置和连续同色长度。只利用仍在牌河中的顺序。被鸣牌会从河中移除，无法恢复完整时间线，也未推断手切或摸切。`,
    'B1、B2 均以训练区统计量标准化后做 L2 正则逻辑回归。Adam 每批 1,024 条，以 812773 为洗牌种子，正则系数 0.001 和 0.0001 各训练四轮。按开发区校准前 Brier 最小选择，两者均选 0.001 的第 4 轮。随后三组分别在独立校准区做 Platt 校准，冻结后一次验收。',
    table(['模型','开发区选择时 Brier','校准区 Brier 前 → 后','校准区对数损失前 → 后','开发区校准后 Brier'],models.map(k=>{
      const a=cal[k],pair=f=>fmt(a.before[f])+' → '+fmt(a.after[f]);
      return [k,fmt(fit.selection[k].chosen.brier),pair('brier'),pair('logLoss'),fmt(dev.main[k].brier)];
    })),
    'Platt 直接优化对数损失，校准区 B1 与 B2 的 Brier 略升。保留既定流程。开发和校准结果只说明训练过程，主要结论来自独立留出。',
    '### 预测器能看到什么',
    `只在本家摸牌或鸣牌后，有至少两种不同合法非立直弃牌时采集。赤五和普通五按牌码区分。每次只记三家各一条，不按候选数加权。纳入首巡、和牌、流局等所有符合条件的时点，不靠事后输赢筛样。`,
    `1. 推理只收本家视图与合法动作，返回下、对、上三条记录。特征不含种子、阵容名、暗牌真值、他家摸牌、未来牌山、结算或文件路径。模型模块只依赖特征模块和基础牌理。`,
    `2. 裁判在行动前按当前等待集合是否为空给出三位标签。即便无役、振听或待牌全见，也可能形听。独立重算 ${num(total('checkedLabels'))} 条标签。视图、真值、索引分开存储，标签仅供离线监督和核验。`,
    `3. 16 个构造起手保持可见信息和动作相同，改变对手暗牌及未来牌山，预测逐项相同。试跑 ${num(splits[0].matches)} 场逐场比较启用与关闭预测、标注的完整牌谱，动作、结算和顺位全部相同。见[隔离测试](tests.log)。`,
    '## 7　下一阶段优先级',
    '1. **能否迁移到不同对手？** 五种对手共享部分代码。先锁住当前模型，另用新种子和未参加训练、决策逻辑独立的对手，重测 B2 − B1、门清与副露的校准，以及高置信误报。真人和半庄顺位改善均未验证。',
    '2. **哪段公开行动最有用？** 预先区分副露发生时点、被鸣走的牌、立直前后弃牌，做只增加一组输入的对照。单独记录公开事件，保留无法辨识的手切或摸切为未知。检验能否缓解尾巡高估和门清漏报。',
    '3. **具体哪张能荣和？** 分开标注 34 种形状等待和每个合法弃牌动作的荣和选项。先用相同前缀独立重放、每次只换一个动作建立标准答案。无役、振听、红五、宣言、多响都需单独核验。现阶段不改攻守评分。',
    '## 复核入口',
    `[使用说明](../../opponent/README.md) · [分区计划](../../opponent/plan.json) · [运行环境和源文件摘要](manifest.json) · [模型选择](fit.json) · [校准](calibrate.json) · [冻结权重](models.json) · [冻结清单](freeze.json) · [验证回执](validation.json)`,
    `冻结标识 ${code(v.id)}。原始逐决策训练缓存保留在本机。仓库包含可重建的数据索引、种子和摘要，重复执行同一批种子不增加独立证据。`);
  if(exists('audit.log'))add('[完整回归与只读核验日志](audit.log)');
  write(join(out,'report.md'),lines.join('\n\n').replace(/\n\n- \*\*/g,'\n- **')+'\n');
}
module.exports={report};
