'use strict';
// Replay through the referee's callbacks. A decision index counts actual
// choices at all four seats, never automatic actions or public log events.
const {isDeepStrictEqual:same}=require('node:util');
const {playHand}=require('../referee');
const {playMatch}=require('../match');
const {verify}=require('../arena');
const {createBot}=require('../bots');
const {policyFor,isCandidate}=require('./strategies');
const {parse,shuffle}=require('../riichi');
const seats=[0,1,2,3];
const check=(ok,message)=>{if(!ok)throw Error(message)};
const index=(i,n)=>Number.isInteger(i)&&i>=0&&i<n;

function walk(hand,visit){
  const rp=hand.replay;
  let pos=0;
  const bots=seats.map(id=>(view,actions)=>{
    const j=pos++,d=rp.decisions[j];
    check(d?.player===id,'回放时行动座位不符');
    visit(j,view,actions,d.action);
    return d.action;
  });
  const result=playHand({...rp.start,bots,trace:true});
  check(pos===rp.decisions.length&&same(result,hand),'局面还原或单局结算与记录不符');
}

function snapshot(game,handIndex,decisionIndex){
  check(index(handIndex,game.hands.length),'局索引越界');
  const hand=game.hands[handIndex];
  check(index(decisionIndex,hand.replay.decisions.length),'决策索引越界');
  let point;
  walk(hand,(j,view,actions,action)=>{
    if(j===decisionIndex)point={view,actions,action};
  });
  return point;
}

function scan(game,player,choose){
  check(seats.includes(player)&&typeof choose==='function','需要绝对座位和对照策略');
  verify(game);
  const rows=[];
  game.hands.forEach((hand,handIndex)=>walk(hand,(decisionIndex,view,actions,a)=>{
    if(view.player!==player)return;
    // A policy may mutate its own copy. Do not pass it the recorded action.
    const b=choose(structuredClone(view),actions.slice());
    if(b==null||same(a,b))return;
    check(actions.some(x=>same(x,b)),'影子策略选择了非法动作');
    rows.push({handIndex,decisionIndex,player,view,actions,a,b});
  }));
  return rows;
}

const changedKeys=(a,b)=>[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>!same(a[k],b[k]));
// Compare a *local* position explicitly requested after the two paths split.
// This reports differences, it does not presume that later hands align.
function compareAt(left,right,handIndex,decisionIndex){
  const point=g=>snapshot(g,handIndex,decisionIndex);
  const a=point(left),b=point(right);
  const x=left.hands[handIndex].replay,y=right.hands[handIndex].replay;
  return {samePlayer:a.view.player===b.view.player,
    samePrefix:same(x.decisions.slice(0,decisionIndex),y.decisions.slice(0,decisionIndex)),
    sameActions:same(a.actions,b.actions),
    differentViewFields:changedKeys(a.view,b.view),differentStartFields:changedKeys(x.start,y.start),a,b};
}

function firstDifference(left,right){
  verify(left);verify(right);
  check(left.mode===right.mode&&left.reds===right.reds&&left.seed===right.seed,'比赛规则或起始种子不一致');
  for(let i=0;i<Math.min(left.hands.length,right.hands.length);i++){
    const a=left.hands[i],b=right.hands[i];
    if(same(a,b))continue;
    const x=a.replay,y=b.replay;
    check(same(x.start,y.start),'动作分叉前局初状态已不同');
    for(let j=0;j<Math.min(x.decisions.length,y.decisions.length);j++){
      if(same(x.decisions[j],y.decisions[j]))continue;
      const pair=compareAt(left,right,i,j);
      check(pair.samePlayer&&pair.samePrefix&&pair.sameActions&&!pair.differentViewFields.length,
        '动作前缀、视图或合法动作无法对齐');
      return {handIndex:i,decisionIndex:j,player:pair.a.view.player,a:pair.a.action,b:pair.b.action};
    }
    throw Error('动作相同但牌谱长度或结算不符');
  }
  check(left.hands.length===right.hands.length,'共同前缀后半庄长度不一致');
  return null;
}

// Ordinary draws consume from the front. Every completed replacement draw
// removes a tile from the tail. At a robbing decision the proposed kan has
// not yet consumed a replacement tile. Count draws strictly up to this view.
function liveRange(rp,view){
  const draws=rp.events.filter(e=>e.type==='draw').slice(0,70-view.remain);
  const kans=draws.filter(e=>e.rinshan).length;
  const start=52+draws.length-kans,end=122-kans;
  check(end-start===view.remain&&(!draws.length||draws.at(-1).remain===view.remain),'未摸活牌范围异常');
  return {start,end,liveCount:view.remain};
}

function sampleWall(wall,{start,end},seed){
  let state=seed;
  const rng=()=>{
    state=(state+0x6D2B79F5)>>>0;
    let x=Math.imul(state^(state>>>15),1|state);
    x^=x+Math.imul(x^(x>>>7),61|x);
    return ((x^(x>>>14))>>>0)/4294967296;
  };
  return wall.slice(0,start).concat(shuffle(wall.slice(start,end),rng),wall.slice(end));
}

function counterfactual(game,{handIndex,decisionIndex,alternative,lineup=game.lineup,samples=0,seed0=1}){
  check(['hanchan','east'].includes(game.mode),'终局反事实需要完整半庄或东风战牌谱');
  check(Array.isArray(lineup)&&lineup.length===4,'续打策略需按绝对座位提供四位 Bot');
  check(Number.isInteger(samples)&&samples>=0&&Number.isInteger(seed0)&&seed0>=0&&
    seed0<2**32&&seed0+samples<=2**32,'抽样次数或种子范围错误');
  verify(game);
  const {view,actions,action:original}=snapshot(game,handIndex,decisionIndex);
  const player=view.player,rp=game.hands[handIndex].replay;
  check(actions.some(x=>same(x,alternative))&&!same(original,alternative),'替换动作须为另一项合法选择');
  const policy=lineup.map(x=>typeof x==='string'?{name:x}:x);
  check(!policy.some(p=>p.name==='random'),'未保存随机策略的决策流状态，无法保证同策略续打');
  const stock=parse(rp.start.wall),range=liveRange(rp,view);

  // Advance the real match controller over the unchanged completed hands.
  // Before the target, follow ALL actual choices, including responses by
  // other players. After it, instantiate the same continuation on both paths.
  function branch(wall,seed,forced){
    let h=-1,pos=0,reached=false;
    const bots=policy.map(({name,params},seat)=>{
      const decide=isCandidate(name)?policyFor(name).makeCandidate(game.mode):createBot(name,params);
      return (v,allowed)=>{
        if(h!==handIndex||reached)return decide(v,allowed);
        const j=pos++;
        check(rp.decisions[j].player===seat,'换打前行动座位不符');
        if(j<decisionIndex)return rp.decisions[j].action;
        check(same(v,view)&&same(allowed,actions),'重洗改变了目标时刻的视图或合法动作');
        reached=true;
        return forced;
      };
    });
    const result=playMatch({bots,seed,mode:game.mode,reds:game.reds},opts=>{
      if(++h<handIndex)return game.hands[h];
      if(h>handIndex)return playHand(opts);
      for(const k of ['dealer','round','scores','honba','sticks','lastHand','reds'])
        check(same(opts[k],rp.start[k]),'局初还原不符 '+k);
      return playHand({...opts,seed:rp.start.seed,wall});
    });
    check(reached,'重演未到达替换决策');
    const hand=result.hands[handIndex],rank=result.ranks[player];
    return {rank,score:result.scores[player],handPoints:hand.delta[player],
      dealIn:Number(hand.loser===player),win:Number(hand.winners.includes(player)),
      first:Number(rank===1),last:Number(rank===4),hands:result.hands.length};
  }

  const pair=(wall,seed)=>({a:branch(wall,seed,original),b:branch(wall,seed,alternative)});
  const observed=pair(stock,game.seed);
  const report={handIndex,decisionIndex,player,original,alternative,lineup,observed,sampling:null};
  if(!samples)return report;
  const seedXor=0x31245678;
  const sampling={samples,seed0,seedXor,...range,
    fixed:'固定起手、已摸牌、对手暗牌和王牌，杠后移入王牌的尾牌不重洗。后续局共用每组新种子。',
    better:0,tied:0,worse:0};
  const totals=Object.fromEntries(Object.keys(observed.a).map(k=>[k,{a:0,b:0,squared:0}]));
  for(let i=0;i<samples;i++){
    const seed=seed0+i;
    const {a,b}=pair(sampleWall(stock,range,seed),(seed^seedXor)>>>0);
    sampling[b.rank<a.rank?'better':b.rank>a.rank?'worse':'tied']++;
    for(const k in totals){
      totals[k].a+=a[k];totals[k].b+=b[k];
      totals[k].squared+=(b[k]-a[k])**2;
    }
  }
  for(const [k,{a,b,squared}] of Object.entries(totals)){
    const difference=(b-a)/samples;
    const variance=Math.max(0,squared-(b-a)*difference)/(samples-1);
    const radius=1.96*Math.sqrt(variance/samples);
    sampling[k]={a:a/samples,b:b/samples,difference,
      ci95:samples>1&&radius>0?[difference-radius,difference+radius]:null};
  }
  report.sampling=sampling;
  return report;
}

module.exports={snapshot,scan,compareAt,firstDifference,counterfactual};
