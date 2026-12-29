'use strict';
// Read-only diagnostics for the current tuned policy. Use only the view and
// legal choices present at decision time. Never substitute these for play().
const assert=require('node:assert/strict');
const R=require('../riichi');
const {createBot}=require('../bots');
const tuned=require('../tuned.json');
const {policyFor}=require('./strategies');
const relatives=['自己','下家','对家','上家'];
const simple=i=>i<27&&i%9!==0&&i%9!==8;

// Algebraic lower bounds for crossing one rival given today's deposits.
// A scoring table may not have an entry at exactly the bound. A subsequent
// dealer repeat or West extension can still reverse the immediate order.
function thresholds(v){
  if(![v.player,v.honba,v.sticks].every(Number.isInteger))return [];
  const ceil=x=>Math.max(0,Math.ceil(x/100)*100);
  return [1,2,3].map(j=>{
    const player=(v.player+j)%4,lead=v.scores[0]-v.scores[j];
    const ahead=lead>0||(lead===0&&v.player<player);
    const chaser=ahead?player:v.player,leader=ahead?v.player:player;
    const need=Math.abs(lead)+(chaser>leader?100:0)-1000*v.sticks;
    return {opponent:relatives[j],player,lead,ahead,
      directRon:ceil(need/2-300*v.honba),otherRon:ceil(need-300*v.honba),
      tsumoPlusLeaderShare:ceil(need-400*v.honba)};
  }).sort((x,y)=>Math.abs(x.lead)-Math.abs(y.lead)||x.player-y.player);
}

// In contrast to the Bot's shortlist we also count the unscored improvements.
// This exposes lost opportunities without pretending they affected the choice.
function describeRows(v,actions){
  const s=R.normalize(v),n=s.groups.length;
  const valueHonor=i=>i>=31||i===26+s.seat||i===26+s.round;
  const fixedValue=s.groups.some(g=>g.kind!=='seq'&&valueHonor(g.i));
  const threats=R.threats(s);
  return actions.filter(a=>a.type==='discard'&&!a.riichi).map(a=>{
    const tile=a.tile,i=R.idx(tile),hand=s.hand.slice();
    hand.splice(hand.lastIndexOf(tile),1);
    const c=R.count(hand),shanten=R.distance(c,n,s.fixed);
    const ids=R.effective(c,n,s.fixed,shanten);
    const outs=ids.map(k=>({tile:R.code(k),unseen:4-s.seen[k]}));
    const ukeire=outs.reduce((sum,o)=>sum+o.unseen,0);
    const risk=R.danger(tile,s,threats);
    const lostDora=Number(tile[0]==='0')+s.doras.filter(x=>x===i).length;
    const retainsPlan=s.closed||fixedValue||c.some((k,j)=>k>=3&&valueHonor(j))||
        c.every((k,j)=>!(k+s.fixed[j])||simple(j));
    const riichiLegal=actions.some(x=>x.type==='discard'&&x.riichi&&x.tile===tile);
    const row={tile,shanten,outs,ukeire,risk:risk.value,danger:risk.details,
      safe:risk.details.filter(x=>x.reasons.includes('现物')).map(x=>x.who),
      lostDora,shape:R.tieCost(i,c,s),planCost:!retainsPlan&&shanten>0?38:0,
      riichiLegal,tenpai:null};
    if(shanten!==0)return row;
    const furiten=[...s.river,...(v.safe||[]),tile].some(t=>ids.includes(R.idx(t)));
    // Reproduce play()'s plain five convention for recommendation only.
    let ronOuts=0,high=true;
    for(const {tile:t,unseen} of outs)if(unseen){
      const score=R.score([...hand,t],s,false,false);
      if(score)ronOuts+=unseen;
      if(!score||score.points<8000)high=false;
    }
    // Also give ordinary payments for every physically unseen wait, including
    // red fives. No invented ura, ippatsu or distribution of hidden tiles.
    const values=[];
    for(const [t,count] of s.stock)if(count&&ids.includes(R.idx(t))){
      for(const riichi of riichiLegal?[false,true]:[s.locked]){
        const win=self=>R.score([...hand,t],s,self,riichi)?.points??null;
        values.push({tile:t,count,riichi,ron:furiten||s.riichiPass?null:win(false),tsumo:win(true)});
      }
    }
    row.tenpai={furiten,riichiPass:s.riichiPass,ronOuts,high,values};
    return row;
  });
}

// Mirror bots.js play() in two passes, preserving stable sort and exact float
// evaluation order. Reject a stale explanation if it disagrees with the Bot.
function evaluate(rows,v,defense,key,choice){
  const min=Math.min(...rows.map(r=>r.shanten));
  const leading=v.lastHand&&v.scores[0]>Math.max(...v.scores.slice(1));
  for(const row of rows){
    const sh=row.shanten;
    const riskCost=row.risk*defense*(sh===0?.52:sh===1?1:1.54);
    const base=-48*sh-(sh?17:0)-row.shape*tuned.shape-tuned.dora*row.lostDora-riskCost-row.planCost;
    row[key]={defense,riskCost,base,scanned:false,ukeireBonus:0,tenpaiCost:0,riichi:false,score:base};
  }
  const ordered=rows.slice().sort((x,y)=>y[key].base-x[key].base);
  let best=null,scanned=0;
  for(const row of ordered){
    const z=row[key],sh=row.shanten,live=row.ukeire;
    if(sh===min&&(sh<=1||++scanned<=3)){
      z.scanned=true;
      z.ukeireBonus=tuned.ukeire*Math.min(65,live)*(sh===0?4.5:sh===1?1.25:.84);
      z.score+=z.ukeireBonus;
      if(sh===0){
        const {furiten,ronOuts,high}=row.tenpai;
        const closed=v.melds.every(m=>m.startsWith('!'));
        const penalize=n=>{z.tenpaiCost+=n;z.score-=n};
        if(furiten)penalize(28);
        if(!live||(!closed&&!ronOuts))penalize(113);
        if(!closed)penalize((live-ronOuts)*4);
        z.riichi=row.riichiLegal&&!furiten&&live>=tuned.riichiMin&&!high&&!(leading&&ronOuts===live);
      }
    }
    if(!best||z.score>best[key].score)best=row;
  }
  assert.deepEqual({type:'discard',tile:best.tile,riichi:best[key].riichi},choice,'复盘评分与实际动作不符');
}

function pointsText(row,key){
  if(!row.tenpai)return '未知（未听）';
  const values=row.tenpai.values.filter(w=>w.riichi===row[key].riichi||!row.riichiLegal);
  if(!values.length)return '待牌已见光';
  function range(kind){
    const a=values.map(w=>w[kind]).filter(Boolean);
    if(!a.length)return '无';
    return Math.min(...a)===Math.max(...a)?a[0]:Math.min(...a)+'–'+Math.max(...a);
  }
  return (row.tenpai.furiten||row.tenpai.riichiPass?'振听，':'')+'荣和'+range('ron')+'，自摸'+range('tsumo');
}

function render(result){
  const {a,b,rows,thresholds:targets}=result;
  if(!rows.length)return '此步无需比较弃牌分数，打点和进张未评估。';
  const chosen=rows.filter(r=>r.tile===a.tile||r.tile===b.tile);
  if(chosen.length===1&&rows.length>1){
    chosen.push(rows.filter(r=>r!==chosen[0]).sort((x,y)=>y.B.score-x.B.score)[0]);
  }
  const fixed=x=>Number(x.toFixed(3));
  const describe=action=>(action.riichi?'立直切':'切')+R.label(action.tile);
  const lines=['A '+describe(a)+'，B '+describe(b)+'。两版使用的防守权重分别是 '+
    fixed(rows[0].A.defense)+' 和 '+fixed(rows[0].B.defense)+'。'+
    (a===b&&chosen.length>1?'另列 B 的次选作对照。':''),'',
    '| 弃牌 | 向听 | 未见进张 | 现物对象 | 危险度 | A 风险扣分 / 总分 | B 风险扣分 / 总分 | 常规打点 |',
    '| --- | ---: | ---: | --- | ---: | ---: | ---: | --- |'];
  for(const r of chosen){
    const score=z=>fixed(z.riskCost)+' / '+fixed(z.score)+(z.scanned?'':'＊');
    lines.push('| '+R.label(r.tile)+' | '+r.shanten+' | '+r.ukeire+' | '+(r.safe.join('、')||'无')+
      ' | '+r.risk+' | '+score(r.A)+' | '+score(r.B)+' | '+pointsText(r,r.tile===b.tile?'B':'A')+' |');
  }
  lines.push('','危险度是启发式指数，不能解读成放铳概率。总分越高越优。'+
    (chosen.some(r=>!r.A.scanned||!r.B.scanned)?'＊ 表示该版没有把进张计入总分。':'')+
    (chosen.some(r=>r.tenpai)?'打点按相应弃牌方案，未计里宝、本场、供托和偶发役。':''));
  if(targets.length){
    const x=targets[0],atCross=x.ahead?x.opponent+'超过我':'我超过'+x.opponent;
    const direct=x.ahead?'直击我':'直击'+x.opponent;
    lines.push('',atCross+'的点差门槛为'+direct+' '+x.directRon+' 点，荣和第三家 '+x.otherRon+
      ' 点，或自摸总额加被追赶方支付额达到 '+x.tsumoPlusLeaderShare+
      ' 点。已计当前本场和供托，按同点起家优先，仅推算单家和牌的即时顺位，实际可和点数须满足计分规则。');
  }
  return lines.join('\n');
}
function explain(view,actions,mode='hanchan',experiment){
  const {target,makeCandidate}=policyFor(experiment);
  const a=createBot('tuned')(view,actions),b=makeCandidate(mode)(view,actions);
  assert(actions.includes(a)&&actions.includes(b),'所选动作不在裁判选项中');
  const match=target(view,mode);
  if(!match)assert.equal(a,b);
  const rows=a.type==='discard'&&actions.length>1?describeRows(view,actions):[];
  if(rows.length){
    const leading=view.lastHand&&view.scores[0]>Math.max(...view.scores.slice(1));
    const last=view.lastHand&&view.scores[0]<Math.min(...view.scores.slice(1));
    const defense=tuned.defense*(leading?1.5:last?.55:1);
    evaluate(rows,view,defense,'A',a);
    evaluate(rows,view,match?tuned.defense/1.5*1.5:defense,'B',b);
  }
  const result={a,b,target:match,rows,thresholds:thresholds(view)};
  result.markdown=render(result);
  return result;
}
module.exports={explain};
