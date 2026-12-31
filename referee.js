/* 小羊雀室 · Offline four-player referee. Only this module owns the wall,
   concealed hands, claims, furiten flags and payments. No strategy imports. */
'use strict';
const R=require('./riichi');
const seats=[0,1,2,3], zeros=()=>[0,0,0,0];
const terminal=i=>i>=27||i%9===0||i%9===8;
const sum=a=>a.reduce((x,y)=>x+y,0);
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const uint=n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff;
const seatWind=(id,dealer)=>1+((id-dealer+4)%4);
// Choices and traces only contain JSON values. Compare all fields, including
// array order, without giving an untrusted return value a toJSON hook.
function same(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
}

function makeWall(seed,reds=true){
  check(uint(seed)&&typeof reds==='boolean','需要 uint32 种子与布尔赤牌设置');
  // Mulberry32. The shuffle never draws from a Bot's random stream.
  let s=seed;
  return R.shuffle(R.fullSet(reds),()=>{
    let x=s=(s+0x6d2b79f5)>>>0;
    x=Math.imul(x^x>>>15,x|1);
    x^=x+Math.imul(x^x>>>7,x|61);
    return ((x^x>>>14)>>>0)/4294967296;
  });
}
function customWall(input,reds){
  const w=R.parse(input);
  check(w.length===136&&w.slice().sort().join('')===R.fullSet(reds).sort().join(''),'自定义牌山须与整副 136 枚牌完全一致');
  return w;
}
function player(id,hand){
  return {id,hand:hand.sort(R.cmp),counts:R.count(hand),fixed:R.count([]),
    groups:[],melds:[],used:[],closed:true,river:[],called:[],discards:[],safe:[],
    locked:false,doubleRiichi:false,ippatsu:false,temporary:false,riichiPass:false,
    waits:[],furiten:false,pao:null};
}
function remove(p,t){
  const j=p.hand.lastIndexOf(t);
  check(j>=0,'手牌中没有 '+t);
  p.hand.splice(j,1);
  p.counts[R.idx(t)]--;
}
function meld(p,tiles,closed=false,replace=-1){
  const m=(closed?'!':'')+R.pack(tiles.slice().sort(R.cmp)), g=R.group(m);
  if(replace<0){p.groups.push(g);p.melds.push(m)}
  else {p.groups[replace]=g;p.melds[replace]=m}
  p.closed=p.groups.every(x=>!x.open);
  p.used=p.groups.flatMap(x=>x.tiles);
  p.fixed=R.count(p.used);
}
function refreshWaits(p){
  p.waits=R.distance(p.counts,p.groups.length,p.fixed)===0?R.waitsOf(p.counts,p):[];
  p.furiten=p.waits.length>0&&p.discards.some(t=>p.waits.includes(R.idx(t)));
}
function canKanLocked(p,i){
  // A riichi kan must use the just-drawn fourth tile and preserve every wait.
  if(R.idx(p.hand.at(-1))!==i)return false;
  const counts=p.counts.slice(), fixed=p.fixed.slice();
  counts[i]-=4;fixed[i]+=4;
  const next=R.effective(counts,p.groups.length+1,fixed,0);
  return next.length===p.waits.length&&next.every((x,j)=>x===p.waits[j]);
}
function ownActions(p,blocked,canRiichi,canKan,first,win){
  const a=[],c=p.counts,k=p.groups.length;
  if(win)a.push({type:'tsumo'});
  if(first&&c.filter((n,i)=>n&&terminal(i)).length>=9)a.push({type:'kyuushu'});
  if(canKan){
    for(let i=0;i<34;i++)if(c[i]===4&&(!p.locked||canKanLocked(p,i))){
      const tiles=p.hand.filter(t=>R.idx(t)===i);
      a.push({type:'ankan',tile:tiles.at(-1),tiles});
    }
    for(const g of p.groups)if(g.kind==='trip'&&c[g.i]){
      const tile=p.hand.find(t=>R.idx(t)===g.i);
      a.push({type:'kakan',tile,tiles:[tile]});
    }
  }
  if(p.locked){a.push({type:'discard',tile:p.hand.at(-1),riichi:false});return a}
  for(const tile of new Set(p.hand)){
    const i=R.idx(tile);
    if(blocked.includes(i))continue;
    a.push({type:'discard',tile,riichi:false});
    if(canRiichi){
      c[i]--;const ready=R.distance(c,k,p.fixed)===0;c[i]++;
      if(ready)a.push({type:'discard',tile,riichi:true});
    }
  }
  return a;
}
// Enumerate color-distinct calls, excluding kuikae and calls leaving no discard.
function calls(p,tile,next,canKan,a){
  const i=R.idx(tile),c=p.counts;
  function add(type,tiles,blocked){
    if(p.hand.some(t=>!blocked.includes(R.idx(t))&&p.hand.filter(x=>x===t).length>tiles.filter(x=>x===t).length))
      a.push({type,tile,tiles,blocked:blocked.map(R.code)});
  }
  if(c[i]>=2){
    const same=p.hand.filter(t=>R.idx(t)===i).sort(R.cmp);
    add('pon',same.slice(0,2),[i]);
    if(same.length===3){
      if(same[2]!==same[0])add('pon',same.slice(1),[i]);
      if(canKan)a.push({type:'daiminkan',tile,tiles:same});
    }
  }
  if(!next||i>=27)return;
  const base=i-i%9;
  for(let lo=Math.max(base,i-2);lo<=Math.min(i,base+6);lo++){
    const j=lo===i?lo+1:lo,k=lo+2===i?lo+1:lo+2;
    if(!c[j]||!c[k])continue;
    const blocked=[i];
    if(i===lo&&lo+3<base+9)blocked.push(lo+3);
    if(i===lo+2&&lo>base)blocked.push(lo-1);
    const variants=n=>new Set(p.hand.filter(t=>R.idx(t)===n));
    for(const x of variants(j))for(const y of variants(k))add('chi',[x,y],blocked);
  }
}
function playHand({bots,seed=1,reds=true,wall:input,dealer=0,round=1,scores:initial=[25000,25000,25000,25000],
                   honba=0,sticks=0,lastHand=false,trace=false}={},offline){
  check(Array.isArray(bots)&&bots.length===4&&seats.every(i=>typeof bots[i]==='function'),'需要四位 Bot');
  check(seats.includes(dealer)&&seats.includes(round-1)&&Number.isInteger(round),'庄家或场风无效');
  check(uint(honba)&&uint(sticks)&&uint(seed)&&[reds,trace,lastHand].every(x=>typeof x==='boolean'),'局参数无效');
  check(Array.isArray(initial)&&initial.length===4&&seats.every(i=>uint(initial[i])&&initial[i]%100===0),'需要四个非负整百点数');
  const wall=input==null?makeWall(seed,reds):customWall(input,reds);
  // 0..51 deal, 52..121 live, 122..125 replacement, then five dora/ura pairs.
  const P=seats.map(i=>player(i,wall.slice(13*i,13*i+13)));
  P.forEach(refreshWaits);
  const scores=initial.slice(),mass=sum(scores)+sticks*1000;
  const counters={riichi:zeros(),calls:zeros(),kans:zeros(),draws:zeros()};
  let cursor=52,tail=122,kans=0,firstCycle=true,pendingDora=false,declaringRiichi=false;
  const indicators=[wall[126]],ura=[wall[127]];
  const replay=trace?{start:{seed,reds,wall:R.pack(wall),dealer,round,scores:initial.slice(),honba,sticks,lastHand},events:[],decisions:[]}:null;
  const remain=()=>tail-cursor;
  function reveal(){
    const index=126+indicators.length*2;
    indicators.push(wall[index]);ura.push(wall[index+1]);
    pendingDora=false;
    if(trace)replay.events.push({type:'dora',tile:wall[index]});
  }
  function view(p,phase,from,tile,blocked,rinshan,kan){
    const ids=[1,2,3].map(d=>(p.id+d)%4),others=ids.map(i=>P[i]);
    return {player:p.id,dealer,round,seat:seatWind(p.id,dealer),honba,sticks,lastHand,
      scores:[scores[p.id],...ids.map(i=>scores[i])],remain:remain(),reds,
      hand:phase==='ron'?p.hand.concat(tile):p.hand.slice(),melds:p.melds.slice(),
      river:p.river.slice(),safe:p.called.slice(),indicators:indicators.slice(),
      visible:others.flatMap(o=>o.used),opponents:others.map(o=>({
        river:o.river.slice(),safe:o.called.concat(o.safe),riichi:o.locked,
        calls:counters.calls[o.id],melds:o.melds.slice()})),
      phase,from,declaringRiichi,blocked:blocked.map(R.code),locked:p.locked,ippatsu:p.ippatsu,
      temporary:phase==='ron'&&p.temporary,riichiPass:p.riichiPass,
      rinshan,haitei:remain()===0&&!rinshan,chankan:kan==='kakan',doubleRiichi:p.doubleRiichi};
  }
  function choose(p,actions,phase,from=null,tile=null,blocked=[],rinshan=false,kan=null){
    if(actions.length===1)return actions[0];
    check(actions.length>0,'无合法动作');
    // Never accept a Bot's own unvalidated tiles, points or list of options.
    for(const a of actions){
      if(a.tiles)Object.freeze(a.tiles);
      if(a.blocked)Object.freeze(a.blocked);
      Object.freeze(a);
    }
    const decide=bots[p.id],v=view(p,phase,from,tile,blocked,rinshan,kan);
    // Optional offline scoring channel. Never serialize it into a replay or
    // pass it to a bot. Only a three-bit value leaves the referee.
    if(offline && p.id===offline.seat && (phase==='draw'||phase==='call') &&
       actions.filter(a=>a.type==='discard'&&!a.riichi).length>=2){
      let mask=0;
      for(let j=0;j<3;j++){
        const q=P[(p.id+j+1)%4];
        if(offline.audit){
          // Reconstruct independently from the current physical tiles.
          const c=R.count(q.hand),groups=q.melds.map(R.group);
          const fixed=R.count(groups.flatMap(g=>g.tiles));
          const waits=R.distance(c,groups.length,fixed)===0?R.waitsOf(c,{groups,fixed}):[];
          check(same(waits,q.waits),'离线重算与当前形听状态不符');
        }
        check(!q.locked||q.waits.length,'立直家形听标签错误');
        if(q.waits.length)mask|=1<<j;
      }
      offline.label(mask);
    }
    let choice;
    try{choice=decide(v,actions.slice())}
    catch(e){throw Error('Bot '+p.id+' 决策失败（种子 '+seed+'，'+phase+'） '+e.message,{cause:e})}
    const action=actions.includes(choice)?choice:actions.find(a=>same(a,choice));
    check(action,'Bot '+p.id+' 返回非法动作（种子 '+seed+'，'+phase+'，余 '+remain()+'）');
    if(trace)replay.decisions.push({player:p.id,action});
    return action;
  }
  function value(p,tiles,tsumo,rinshan=false,kan=null){
    const doras=(p.locked?indicators.concat(ura):indicators).map(t=>R.dora(R.idx(t)));
    return R.score(tiles,{groups:p.groups,used:p.used,closed:p.closed,seat:seatWind(p.id,dealer),
      round,doras,ippatsu:p.ippatsu,doubleRiichi:p.doubleRiichi,rinshan,
      haitei:remain()===0&&!rinshan,chankan:kan==='kakan',
      firstTurn:firstCycle&&!p.discards.length},tsumo,p.locked,true);
  }
  function finish(type,details={}){
    check(sum(scores)+sticks*1000===mass&&scores.every(s=>Number.isInteger(s)&&s%100===0),'点数或供托不守恒');
    const result={seed,dealer,round,honba,type,scores,delta:scores.map((s,i)=>s-initial[i]),sticks,
      remain:remain(),winners:[],loser:null,tenpai:[],wins:[],...counters,...details};
    if(trace){
      replay.end=P.map(p=>({hand:R.pack(p.hand),melds:p.melds,river:p.river,called:p.called}));
      result.replay=replay;
    }
    return result;
  }
  function pay(from,to,n){scores[from]-=n;scores[to]+=n}
  function settle(wins,loser=null){
    if(wins.length===3)return finish('abort',{reason:'tripleRon'});
    const winners=wins.map(w=>w.player);
    for(const w of wins){
      const id=w.player,extra=id===winners[0]?honba*300:0;
      const pao=P[id].pao;
      if(pao!=null&&(w.yaku.includes('大三元')||w.yaku.includes('大四喜'))){
        w.pao=pao;
        if(loser!==null)pay(loser,id,w.points/2);
        pay(pao,id,(loser===null?w.points:w.points/2)+extra);
      }else if(loser!==null)pay(loser,id,w.ron+extra);
      else for(const i of seats)if(i!==id)pay(i,id,(i===dealer?w.parent:w.child)+extra/3);
      if(P[id].locked)w.ura=ura.slice();
    }
    scores[winners[0]]+=sticks*1000;sticks=0;
    return finish(loser===null?'tsumo':'ron',{wins,winners,loser});
  }
  function exhaust(){
    const tenpai=seats.filter(i=>P[i].waits.length);
    const winners=seats.filter(i=>P[i].discards.length&&!P[i].called.length&&P[i].discards.every(t=>terminal(R.idx(t))));
    if(winners.length){
      for(const i of winners)for(const j of seats)if(i!==j)pay(j,i,i===dealer||j===dealer?4000:2000);
      return finish('nagashi',{tenpai,winners});
    }
    const n=tenpai.length;
    if(n>0&&n<4)for(const i of seats)scores[i]+=tenpai.includes(i)?3000/n:-3000/(4-n);
    return finish('draw',{tenpai});
  }
  // Collect all replies against the same pre-claim position. Resolve ron
  // before pon/kan, then chi. Even a yaku-less wait can cause same-turn furiten.
  function respond(from,tile,kan=null,ronOnly=false){
    const i=R.idx(tile),wins=[];
    let claim=null;
    for(let d=1;d<4;d++){
      const p=P[(from+d)%4],actions=[{type:'pass'}];
      let hit=false,w=null;
      if(p.waits.includes(i)&&!p.furiten&&!p.temporary&&!p.riichiPass){
        w=value(p,p.hand.concat(tile),false,false,kan);
        hit=kan!=='ankan'||!!w?.yaku.includes('国士无双');
        if(hit&&w)actions.push({type:'ron'});
      }
      if(!kan&&!ronOnly&&remain()>0&&!p.locked)calls(p,tile,d===1,kans<4,actions);
      const a=choose(p,actions,'ron',from,tile,[],false,kan);
      if(a.type==='ron')wins.push({player:p.id,tile,...w});
      else{
        if(hit){
          if(p.locked)p.riichiPass=true;
          else p.temporary=true;
        }
        if(a.type!=='pass'&&(!claim||claim.action.type==='chi'))claim={player:p,action:a};
      }
    }
    return {wins,claim};
  }
  function interrupt(){
    firstCycle=false;
    for(const p of P)p.ippatsu=false;
  }
  function declareKan(p,closed){
    interrupt();
    if(pendingDora)reveal();
    if(closed)reveal();else pendingDora=true;
    counters.kans[p.id]++;
    tail--;kans++;
  }
  let turn=dealer,phase='draw',blocked=[],rinshan=false;
  while(true){
    const p=P[turn],drawing=phase==='draw';
    if(drawing){
      const t=rinshan?wall[121+kans]:wall[cursor++];
      p.temporary=false;
      p.hand.push(t);p.counts[R.idx(t)]++;
      counters.draws[turn]++;
      if(trace)replay.events.push({type:'draw',player:turn,tile:t,rinshan,remain:remain()});
    }
    const distance=drawing?R.distance(p.counts,p.groups.length,p.fixed):null;
    const win=distance===-1?value(p,p.hand,true,rinshan):null;
    const mayDeclare=drawing&&distance<=0&&p.closed&&!p.locked&&scores[turn]>=1000&&remain()>=4;
    const fourKans=kans===4&&!counters.kans.includes(4);
    const actions=ownActions(p,blocked,mayDeclare,drawing&&remain()>0&&kans<4,
      drawing&&firstCycle&&!p.discards.length,win);
    const a=choose(p,actions,phase,null,null,blocked,rinshan);
    if(trace)replay.events.push({player:turn,...a});
    if(a.type==='tsumo')return settle([{player:turn,tile:p.hand.at(-1),...win}]);
    if(a.type==='kyuushu')return finish('abort',{reason:'kyuushu'});
    if(a.type==='ankan'||a.type==='kakan'){
      const {wins}=respond(turn,a.tile,a.type);
      if(wins.length)return settle(wins,turn);
      for(const t of a.tiles)remove(p,t);
      if(a.type==='ankan')meld(p,a.tiles,true);
      else{
        const j=p.groups.findIndex(g=>g.i===R.idx(a.tile)&&g.kind==='trip');
        meld(p,p.groups[j].tiles.concat(a.tile),false,j);
      }
      declareKan(p,a.type==='ankan');
      rinshan=true;continue;
    }
    if(pendingDora)reveal();
    const t=a.tile,i=R.idx(t);
    remove(p,t);
    p.ippatsu=false;p.discards.push(t);
    // A declaration discard can still deal in. Don't take its deposit yet.
    declaringRiichi=a.riichi;
    const {wins,claim}=respond(turn,t,null,fourKans);
    declaringRiichi=false;
    p.river.push(t);
    if(wins.length)return settle(wins,turn);
    if(!p.locked)refreshWaits(p);
    else if(p.waits.includes(i))p.furiten=true;
    if(a.riichi){
      check(p.waits.length,'立直必须听牌');
      scores[turn]-=1000;sticks++;counters.riichi[turn]++;
      p.locked=p.ippatsu=true;
      p.doubleRiichi=firstCycle&&p.discards.length===1;
      if(trace)replay.events.push({type:'accepted',player:turn});
    }
    for(const o of P)if(o!==p&&o.locked)o.safe.push(t);
    if(fourKans)return finish('abort',{reason:'fourKans'});
    if(P.every(o=>o.locked))return finish('abort',{reason:'fourRiichi'});
    if(firstCycle&&i>=27&&i<=30&&P.every(o=>o.discards.length===1&&o.discards[0]===t))
      return finish('abort',{reason:'fourWinds'});
    if(!remain())return exhaust();
    blocked=[];rinshan=false;phase='draw';
    if(!claim){turn=(turn+1)%4;continue}
    const {player:q,action:b}=claim;
    if(trace)replay.events.push({player:q.id,from:turn,...b});
    p.called.push(p.river.pop());
    interrupt();
    for(const x of b.tiles)remove(q,x);
    meld(q,b.tiles.concat(t));counters.calls[q.id]++;
    if(i>=27&&b.type!=='chi'){
      const visible=q.groups.filter(g=>g.kind!=='seq');
      if((i>=31&&visible.filter(g=>g.i>=31).length===3)||
         (i<31&&visible.filter(g=>g.i>=27&&g.i<31).length===4))q.pao=turn;
    }
    turn=q.id;
    if(b.type==='daiminkan'){
      declareKan(q,false);rinshan=true;
    }else{
      phase='call';blocked=b.blocked.map(R.idx);
    }
  }
}
// Recompute every legal choice and payment from a complete local trace.
function replayHand(replay){
  check(replay?.start&&Array.isArray(replay.decisions),'需要带决策记录的单局牌谱');
  let n=0;
  const bots=seats.map(id=>()=>{
    const d=replay.decisions[n++];
    check(d&&d.player===id,'牌谱行动顺序不符');
    return d.action;
  });
  const result=playHand({...replay.start,bots,trace:true});
  check(n===replay.decisions.length&&same(result.replay,replay),'牌谱与重演不符');
  return result;
}
module.exports={makeWall,playHand,replayHand};
