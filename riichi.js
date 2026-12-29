/* 小羊雀室 · dependency-free riichi study engine. Node >=18 or modern browser.
   This module consumes local, explicit positions. It never reads a game client. */
(function(root, make) {
  const api=make();
  if(typeof module==='object' && module.exports) {
    module.exports=api;
    if(require.main===module) api.cli(process.argv.slice(2));
  } else root.Sheep=api;
})(typeof globalThis!=='undefined'?globalThis:this, function(){
'use strict';
const VERSION='1.0.0', SUITS='mpsz', Z='东南西北白发中', DIGITS='一二三四五六七八九', ORPHANS=[0,8,9,17,18,26,27,28,29,30,31,32,33];
const all=Array.from({length:34},(_,i)=>i), zero=()=>Array(34).fill(0), pos=['下家','对家','上家'];
const num=i=>i%9+1,suit=i=>Math.floor(i/9),code=i=>num(i)+SUITS[suit(i)],idx=t=>9*SUITS.indexOf(t[1])+(+t[0]||5)-1;
const label=t=> t[1]==='z'? Z[+t[0]-1] : (t[0]==='0'?'赤五':DIGITS[+t[0]-1])+'万筒索'[SUITS.indexOf(t[1])];
const terminal=i=>i>=27||i%9===0||i%9===8, count=xs=>{const c=zero();for(const t of xs)c[idx(t)]++;return c};
const dora=i=>i<27?(i%9===8?i-8:i+1):i<31?(i===30?27:i+1):(i===33?31:i+1);
const cmp=(a,b)=>idx(a)-idx(b)||Number(a[0]==='0')-Number(b[0]==='0');
function check(ok,msg){if(!ok)throw Error(msg)}
function parse(v,what='牌') {
  if(Array.isArray(v))return v.flatMap(x=>{check(typeof x==='string',what+'必须为牌码');return parse(x,what)});
  check(typeof v==='string',what+'必须是字符串或牌码数组');
  let s=v.toLowerCase().replace(/[\s,，|、]/g,'').replace(/[东東南西北白发發中]/g,x=>(Z.indexOf(x==='東'?'东':x==='發'?'发':x)+1)+'z');
  const arr=[];
  for(let p=0;p<s.length;){
    const m=/^(\d+)([mpsz])/.exec(s.slice(p));
    check(m,what+'的「'+s.slice(p,p+8)+'」无法识别。示例 123m456p789s11z');
    for(const n of m[1]){check(m[2]!=='z'||n>='1'&&n<='7','字牌只用 1z 到 7z');arr.push(n+m[2])}
    p+=m[0].length;
  }
  return arr;
}
function pack(ts){let a='',last='';for(const t of ts){if(t[1]!==last)a+=last;a+=t[0];last=t[1]}return a+last}
function group(s) {
  check(typeof s==='string','每组副露用一个牌码串');
  const closed=s.startsWith('!'), tiles=parse(closed?s.slice(1):s,'面子').sort(cmp), ids=tiles.map(idx);
  const i=ids[0],length=ids.length;
  check(length===3||length===4,'每组吃碰须 3 张，杠须 4 张');
  check(!closed||length===4,'! 只用于暗杠');
  const same=ids.every(j=>j===i);
  check(same||(length===3&&i<27&&i%9<7&&ids[1]===i+1&&ids[2]===i+2),'无效的固定面子 '+s);
  return {i,kind:same?length===4?'kan':'trip':'seq',open:!closed,tiles};
}
function fullSet(reds=true){
  return all.flatMap(i=>Array.from({length:4},(_,k)=>reds&&i<27&&num(i)===5&&k===0?'0'+code(i)[1]:code(i)));
}
function normalize(input){
  const s=typeof input==='string'?{hand:input}:input;
  check(s&&typeof s==='object'&&!Array.isArray(s),'需要局面对象或手牌串');
  const hand=parse(s.hand,'手牌'), melds=typeof s.melds==='string'?s.melds.trim().split(/[\s,，]+/).filter(Boolean):s.melds??[];
  check(Array.isArray(melds)&&melds.length<=4,'固定面子最多四组');
  const groups=melds.map(group),closed=groups.every(g=>!g.open);
  check(hand.length===14-3*groups.length,'目前有 '+hand.length+' 张手牌。固定 '+groups.length+' 组时须填 '+(14-3*groups.length)+' 张，含末尾的摸牌或来牌。');
  const phase=s.phase??'draw',style=s.style??'balance';
  check(['draw','call','ron'].includes(phase),'phase 仅支持 draw、call、ron');
  check(['attack','balance','defend'].includes(style),'未知打法');
  check(phase!=='call'||groups.some(g=>g.open&&g.kind!=='kan'),'吃碰后切牌须有已吃碰的面子');
  const river=parse(s.river??'','自己牌河'),indicators=parse(s.indicators??'','指示牌'),visible=parse(s.visible??'','其他明牌');
  check(indicators.length<=5,'指示牌最多五枚');
  check(s.opponents==null||Array.isArray(s.opponents)&&s.opponents.length<=3,'对手最多三位，按下、对、上顺序');
  const opponents=pos.map((_,j)=>{
    const o=s.opponents?.[j]??{};
    check(typeof o==='object' && !Array.isArray(o),'请为每家填写牌河与立直状态');
    check(o.riichi==null||typeof o.riichi==='boolean','立直标记必须为布尔值');
    return {river:parse(o.river??'',pos[j]+'牌河'),riichi:!!o.riichi,safe:parse(o.safe??'',pos[j]+'额外现物'),calls:o.calls??0};
  });
  for(const o of opponents)check(Number.isInteger(o.calls)&&o.calls>=0&&o.calls<=4&&!(o.riichi&&o.calls),'对手明副露数应为 0 至 4，副露后无法立直');
  for(const b of ['reds','locked','riichiPass','temporary','lastHand','rinshan','haitei','ippatsu'])check(s[b]===undefined||typeof s[b]==='boolean',b+' 必须是布尔值');
  const reds=s.reds!==false,locked=!!s.locked, seat=s.seat??1, round=s.round??1, remain=s.remain??null;
  check(Number.isInteger(seat)&&seat>=1&&seat<=4&&Number.isInteger(round)&&round>=1&&round<=4,'自风、场风均用 1 至 4');
  check(remain===null||Number.isInteger(remain)&&remain>=0&&remain<=70,'剩余巡摸牌数须为 0 至 70');
  check(!locked||closed,'明副露后不能立直');
  check(!s.riichiPass||locked,'立直后漏和须勾选已立直');
  check(!s.ippatsu||locked,'一发须已立直');
  check(!s.temporary||phase==='ron'&&!locked,'同巡振听仅适用于未立直的荣和检查');
  check(!s.rinshan||phase==='draw'&&groups.some(g=>g.kind==='kan')&&!s.haitei&&!s.ippatsu,'岭上摸牌需要有杠，不能与海底或一发并存');
  check(!s.haitei||phase!=='call'&&(remain===0||remain===null),'海底或河底须为最后一张');
  const scores=s.scores??[25000,25000,25000,25000];
  check(Array.isArray(scores)&&scores.length===4&&scores.every(x=>Number.isFinite(x)&&x>=0&&x<1000000),'请按自、下、对、上填写四个非负分数');
  const blocked=parse(s.blocked??'','禁止切牌').map(idx);
  check(!blocked.length||phase==='call','禁切只用于吃碰后');
  const used=groups.flatMap(g=>g.tiles),allVisible=[...hand,...used,...river,...indicators,...visible,...opponents.flatMap(o=>o.river)];
  const stock=new Map();
  for(const t of fullSet(reds))stock.set(t,1+(stock.get(t)||0));
  for(const t of allVisible) {
    const n=stock.get(t)||0;
    check(n>0,label(t)+' 数量超出牌组。检查重复记录、副露和赤五设置。');stock.set(t,n-1);
  }
  const seen=count(allVisible), unseen=Array.from(stock,([k,n])=>Array(n).fill(k)).flat();
  check(remain===null||remain<=unseen.length,'余牌数超过未见牌总数');
  const idata={hand, melds:groups.map(g=>(g.open?'':'!')+pack(g.tiles)),river,indicators,visible,opponents,reds,locked,seat,round,remain,phase,style,scores,
    blocked:blocked.map(code),lastHand:!!s.lastHand,temporary:!!s.temporary,riichiPass:!!s.riichiPass,haitei:!!s.haitei,rinshan:!!s.rinshan,ippatsu:!!s.ippatsu};
  return {...idata,groups,closed,used,fixed:count(used),seen,unseen,stock,doras:indicators.map(t=>dora(idx(t))),idata};
}

/* Exact distance to a complete hand, minus one. Each suit is scanned left to
   right. a,b are outstanding copies due on this and the next rank from
   sequences started previously. Cap targets by one's own declared melds.
   Vector [2*melds + pair] stores minimum missing tiles for that target. */
const memo=new Map(), INF=60, BASE=[0,INF,INF,INF,INF,INF,INF,INF,INF,INF];
function block(h,f,n,a=0,b=0,honor=false){
  if(n===0)return BASE;
  const k=((((h*1953125+f)*10+n)*5+a)*5+b)*2+Number(honor);
  let saved=memo.get(k); if(saved)return saved;
  const v=new Array(10).fill(INF),cap=4-f%5-a,own=h%5, hn=Math.floor(h/5),fn=Math.floor(f/5);
  for(let trip=0;trip<=1;trip++)for(let pair=0;pair<=1;pair++){
    const single=trip*3+pair*2,space=cap-single;
    if(space<0)continue;
    const most=honor||n<3?0:space;
    for(let seq=0;seq<=most;seq++){
      const next=block(hn,fn,n-1,b+seq,seq,honor);
      const add=Math.max(0,a+single+seq-own),j=(trip+seq)*2+pair;
      for(let r=0;r+j<=9;r+=1+pair)if(add+next[r]<v[r+j])v[r+j]=add+next[r];
    }
  }
  if(memo.size>160000)memo.clear();
  memo.set(k,v);return v;
}
// Even targets require two pair-free halves. Odd targets require the pair
// in exactly one half. Every whole-suit vector costs 0 at index 0.
function merge(A,B,limit){
  const v=[0,Math.min(A[1],B[1]),0,0,0,0,0,0,0,0];
  for(let m=2;m<limit;m+=2){
    let plain=INF,pair=INF;
    for(let x=0;x<=m;x+=2){
      const y=m-x;
      plain=Math.min(plain,A[x]+B[y]);
      pair=Math.min(pair,A[x]+B[y+1],A[x+1]+B[y]);
    }
    v[m]=plain;v[m+1]=pair;
  }
  return v;
}
function combined(A,B,limit){
  let best=INF;
  for(let j=0;j<=limit;j++)best=Math.min(best,A[j]+B[limit-j]);
  return best-1;
}
function keyOf(c,o,n){let k=0;for(let i=o+n-1;i>=o;i--)k=5*k+c[i];return k}
function keys(c){return [keyOf(c,0,9),keyOf(c,9,9),keyOf(c,18,9),keyOf(c,27,7)]}
const empty=zero(),noFixed=keys(empty),powers=Array.from({length:9},(_,j)=>5**j);
// Reuse common whole-suit results independently of the recursive search
// cache. Its entries turn over rapidly when the bots declare many melds.
const suitMemo=new Map();
function suitBlock(h,f,honor){
  const key=h+1953125*f+(honor?1953125**2:0);
  let v=suitMemo.get(key);
  if(!v){
    v=block(h,f,honor?7:9,0,0,honor);
    if(suitMemo.size>50000)suitMemo.clear();
    suitMemo.set(key,v);
  }
  return v;
}
function special(c){
  let pairs=0,distinct=0,orphans=0,hasPair=0;
  for(let i=0;i<34;i++){if(c[i]>0)distinct++;if(c[i]>1)pairs++}
  for(const i of ORPHANS){if(c[i]>0)orphans++;if(c[i]>1)hasPair=1}
  return {seven:6-pairs+Math.max(0,7-distinct),kokushi:13-orphans-hasPair,distinct,hasPair};
}
function distance(c,openN=0,fixed=empty,detail=false){
  const lim=9-2*openN, f=openN?keys(fixed):noFixed;
  const left=merge(suitBlock(keyOf(c,0,9),f[0],false),suitBlock(keyOf(c,9,9),f[1],false),lim);
  const right=merge(suitBlock(keyOf(c,18,9),f[2],false),suitBlock(keyOf(c,27,7),f[3],true),lim);
  const regular=combined(left,right,lim);
  const {seven,kokushi}=openN?{seven:null,kokushi:null}:special(c);
  const shanten=openN?regular:Math.min(regular,seven,kokushi);
  return detail?{shanten,regular,seven,kokushi}:shanten;
}
function shanten(hand,melds=[]){
  const arr=parse(hand), fixed=melds.map(group).flatMap(g=>g.tiles);
  check(melds.length<=4&&[13,14].includes(arr.length+3*melds.length),'手牌数与固定面子不符');
  check(count([...arr,...fixed]).every(n=>n<=4),'牌超出四枚');
  return distance(count(arr),melds.length,count(fixed),true);
}
/* Enumerate all winning decompositions, including which group receives the
   winning tile. A ron-completed triplet is open only for fu and concealed trips. */
function decompositions(c,need){
  const out=[],bag=[];
  function dfs(p){
    let i=0;while(i<34&&!c[i])i++;
    if(i===34){if(p>=0&&bag.length===need)out.push({p,sets:bag.slice()});return}
    if(p<0&&c[i]>=2){c[i]-=2;dfs(i);c[i]+=2}
    if(bag.length===need)return;
    if(c[i]>=3){c[i]-=3;bag.push({i,kind:'trip',open:false});dfs(p);bag.pop();c[i]+=3}
    if(i<27&&i%9<7&&c[i+1]&&c[i+2]){
      c[i]--;c[i+1]--;c[i+2]--;bag.push({i,kind:'seq',open:false});dfs(p);
      bag.pop();c[i]++;c[i+1]++;c[i+2]++;
    }
  }
  dfs(-1);return out;
}
function settle(fu,han,yakuman,dealer,tsumo) {
  const base=yakuman?8000*yakuman:han>=13?8000:han>=11?6000:han>=8?4000:han>=6?3000:han>=5?2000:Math.min(2000,fu*2**(han+2));
  const pay=x=>Math.ceil(base*x/100)*100;
  if(!tsumo)return {points:pay(dealer?6:4),ron:pay(dealer?6:4)};
  const child=pay(dealer?2:1),parent=pay(2);
  return {points:2*child+parent,child,parent:dealer?null:parent};
}
// Rule primitive for a complete hand. The referee supplies any eligible ura
// dora in state.doras (tile indices) and sets transient flags only at the win.
function score(tiles,state,tsumo,riichi=state.locked,now=false) {
  const c=count(tiles), win=idx(tiles.at(-1)), allTiles=[...tiles,...state.used], a=count(allTiles),ids=all.filter(i=>a[i]);
  const closed=state.closed, seat=26+state.seat,round=26+state.round;
  const bonus=state.doras.reduce((n,k)=>n+a[k],0)+allTiles.filter(t=>t[0]==='0').length;
  const suits=new Set(ids.filter(i=>i<27).map(suit)), honors=ids.some(i=>i>=27);
  const common=[],add=(arr,y,n=1)=>arr.push({name:y,han:n});
  if(closed&&tsumo)add(common,'门前清自摸和');
  if(closed&&riichi){
    if(now&&state.doubleRiichi)add(common,'双立直',2);
    else add(common,'立直');
  }
  if(now&&state.ippatsu&&riichi)add(common,'一发');
  if(now&&state.chankan&&!tsumo)add(common,'抢杠');
  if(now&&state.rinshan&&tsumo)add(common,'岭上开花');
  if(now&&state.haitei)add(common,tsumo?'海底摸月':'河底捞鱼');
  if(ids.every(i=>!terminal(i)))add(common,'断幺九');
  if(suits.size===1)add(common,honors?'混一色':'清一色',(honors?3:6)-(closed?0:1));
  if(ids.every(terminal))add(common,'混老头',2);
  const ultra=[];
  if(now&&tsumo&&state.firstTurn&&!state.groups.length)ultra.push(state.seat===1?'天和':'地和');
  if(ids.every(i=>i>=27))ultra.push('字一色');
  if(ids.every(i=>i<27&&terminal(i)))ultra.push('清老头');
  if(ids.every(i=>[19,20,21,23,25,32].includes(i)))ultra.push('绿一色');
  if(!state.groups.length&&!honors&&suits.size===1){
    const off=9*suit(ids[0]);if([3,1,1,1,1,1,1,1,3].every((n,i)=>a[off+i]>=n))ultra.push('九莲宝灯');
  }
  let best=null;
  function save(list,fu,limit){
    const baseHan=list.reduce((n,y)=>n+y.han,0);
    if(!baseHan&&!limit.length)return;
    const han=limit.length?0:baseHan+bonus;
    const v={yaku:limit.length?limit:list.map(x=>x.name),han,fu:limit.length?0:fu,bonus:limit.length?0:bonus,yakuman:limit.length,
             ...settle(fu,han,limit.length,state.seat===1,tsumo)};
    if(!best||v.points>best.points||v.points===best.points&&v.han>best.han)best=v;
  }
  if(!state.groups.length){
    if(ORPHANS.every(i=>c[i])&&ORPHANS.some(i=>c[i]===2))save([],0,[...ultra,'国士无双']);
    if(ids.length===7&&ids.every(i=>c[i]===2))save([...common,{name:'七对子',han:2}],25,ultra);
  }
  for(const {p,sets} of decompositions(c,4-state.groups.length)){
    const allSets=sets.concat(state.groups),seqs=allSets.filter(g=>g.kind==='seq').map(g=>g.i);
    const trips=allSets.filter(g=>g.kind!=='seq'),tri=trips.map(g=>g.i);
    const receives=[];if(p===win)receives.push(-1);
    sets.forEach((g,i)=>{if(win===g.i||g.kind==='seq'&&win>g.i&&win<=g.i+2)receives.push(i)});
    for(const w of receives){
      const g=sets[w],list=common.slice(),limit=ultra.slice();
      const pairFu=2*(Number(p>=31)+Number(p===seat)+Number(p===round));
      const waitFu=(w===-1||g.kind==='seq'&&(win===g.i+1||g.i%9===0&&win===g.i+2||g.i%9===6&&win===g.i))?2:0;
      const pinfu=closed&&!pairFu&&!waitFu&&seqs.length===4;
      let fu=20+pairFu+waitFu+(closed&&!tsumo?10:0)+(tsumo&&!pinfu?2:0),concealed=0;
      if(pinfu)add(list,'平和');
      const dragons=tri.filter(i=>i>=31).length,winds=tri.filter(i=>i>=27&&i<31).length;
      if(dragons===3)limit.push('大三元');else if(dragons===2&&p>=31)add(list,'小三元',2);
      if(winds===4)limit.push('大四喜');else if(winds===3&&p>=27&&p<31)limit.push('小四喜');
      const k=trips.filter(g=>g.kind==='kan').length;
      if(k===4)limit.push('四杠子');else if(k===3)add(list,'三杠子',2);
      for(const t of trips){
        if(t.i>=31)add(list,'役牌·'+Z[t.i-27]);
        if(t.i===seat)add(list,'自风');
        if(t.i===round)add(list,'场风');
        const isOpen=t.open||!tsumo&&t===g;
        if(!isOpen)concealed++;
        fu+=(t.kind==='kan'?8:2)*(isOpen?1:2)*(terminal(t.i)?2:1);
      }
      if(concealed===4)limit.push('四暗刻');else if(concealed===3)add(list,'三暗刻',2);
      if(!seqs.length)add(list,'对对和',2);
      const triple=arr=>arr.some(i=>i<9&&arr.includes(i+9)&&arr.includes(i+18));
      if(triple(seqs))add(list,'三色同顺',closed?2:1);
      if(triple(tri))add(list,'三色同刻',2);
      if([0,9,18].some(i=>seqs.includes(i)&&seqs.includes(i+3)&&seqs.includes(i+6)))add(list,'一气通贯',closed?2:1);
      if(closed){
        const pairs=[...new Set(seqs)].reduce((n,i)=>n+Math.floor(seqs.filter(k=>k===i).length/2),0);
        if(pairs>=2)add(list,'二杯口',3);else if(pairs===1)add(list,'一杯口');
      }
      if(seqs.length&&terminal(p)&&tri.every(terminal)&&seqs.every(i=>i%9===0||i%9===6))add(list,honors?'混全带幺九':'纯全带幺九',(honors?2:3)-(closed?0:1));
      if(!closed&&fu===20)fu=30;
      save(list,Math.ceil(fu/10)*10,limit);
    }
  }
  return best;
}
// Effective draw indices for a 13-tile equivalent hand, including exhausted
// waits. Compute the cost of the other three suits once per changed suit.
// A single draw can improve each form by at most one shanten, so only forms
// tied at the current minimum matter. Passing 0 restricts results to wins.
function effective(c,openN=0,fixed=empty,sh=distance(c,openN,fixed)){
  const lim=9-2*openN,h=keys(c),f=openN?keys(fixed):noFixed;
  const v=h.map((k,j)=>suitBlock(k,f[j],j===3));
  const left=merge(v[0],v[1],lim),right=merge(v[2],v[3],lim);
  const regular=combined(left,right,lim)===sh;
  const spec=openN?null:special(c),seven=spec?.seven===sh,kokushi=spec?.kokushi===sh;
  const result=[];
  if(!regular&&!seven&&!kokushi)return result;
  for(let j=0;j<4;j++){
    const rest=regular?merge(v[j^1],j<2?right:left,lim):null;
    for(let k=0;k<(j===3?7:9);k++){
      const i=j*9+k;
      if(c[i]+fixed[i]>=4)continue;
      if(seven&&(c[i]===1||!c[i]&&spec.distinct<7)||
         kokushi&&terminal(i)&&(!c[i]||c[i]===1&&!spec.hasPair)||
         regular&&combined(suitBlock(h[j]+powers[k],f[j],j===3),rest,lim)<sh)result.push(i);
    }
  }
  return result;
}
function waitsOf(c,S){return effective(c,S.groups.length,S.fixed,0)}
function furiten(S,waits,discard=-1){
  const inRiver=new Set(S.river.map(idx));inRiver.add(discard);
  const matches=waits.filter(i=>inRiver.has(i)).map(code);
  return {blocked:matches.length>0||S.riichiPass||S.temporary,matches,riichiPass:S.riichiPass,temporary:S.temporary};
}
function emptyFuri(){return {blocked:false,matches:[],riichiPass:false,temporary:false}}
function shape(d){
  const tags=[];
  if(d.regular===d.shanten)tags.push('普通型');
  if(d.seven===d.shanten)tags.push('七对子');
  if(d.kokushi===d.shanten)tags.push('国士无双');
  return tags;
}
function threats(S){
  return S.opponents.map((o,j)=>{
    const safe=new Set([...o.river,...o.safe].map(idx));
    const late=S.remain!==null?S.remain<=24:o.river.length>=11;
    return {name:pos[j],safe,active:o.riichi||o.calls>=2,weight:o.riichi?1:o.calls>=3?.82:o.calls===2?.55:o.calls===1?.23:late?.20:.07,
            riichi:o.riichi,dealer:(S.seat-1+j+1)%4===0};
  });
}
function danger(t,S,enemies) {
  const i=idx(t), val=num(i), bonus=Number(t[0]==='0')+S.doras.filter(d=>d===i).length;
  let total=0,max=0;
  const details=enemies.map(o=>{
    const reasons=[];let r=0;
    if(o.safe.has(i))reasons.push('现物');
    else {
      if(i>=27){
        r=[0,48,29,12,4][S.seen[i]];reasons.push('字牌已见'+S.seen[i]+'枚');
      }else{
        r=[0,48,60,73,79,84,79,73,60,48][val];
        const sides=[];if(val>=4)sides.push(i-3);if(val<=6)sides.push(i+3);
        const safeSides=sides.filter(d=>o.safe.has(d)).length;
        if(safeSides){const full=safeSides===sides.length;reasons.push(full?'筋':'半筋');r*=full?.58:.82}
        const seqs=[i-2,i-1,i].filter(a=>a>=0&&suit(i)===suit(a)&&a%9<=6);
        const possible=seqs.filter(a=>[a,a+1,a+2].every(b=>b===i||S.seen[b]<4)).length;
        if(possible<seqs.length){reasons.push('壁');r*=.52+.48*possible/seqs.length}
        if(S.seen[i]>=3)r*=.90;
      }
      if(bonus){r+=10*bonus;reasons.push('宝牌')}
      if(!reasons.length)reasons.push('无筋');
      r=Math.min(99,Math.round(r));
    }
    const weighted=r*o.weight*(o.dealer?1.12:1);total+=weighted;max=Math.max(max,weighted);
    return {who:o.name,riichi:o.riichi,active:o.active,index:r,reasons};
  });
  return {value:Math.min(145,Math.round(max*.75+total*.45)),details};
}
function profile(S,enemies) {
  const lead=S.scores[0]-Math.max(...S.scores.slice(1)), last=S.scores[0]<Math.min(...S.scores.slice(1));
  let pressure=enemies.filter(o=>o.active).length, weight=1;
  if(S.lastHand&&lead>0)weight=lead>=8000?1.7:1.35;
  if(S.lastHand&&last)weight=.55;
  if(S.style==='defend')weight*=2.6;
  if(S.style==='attack')weight*=.12;
  return {lead,last,pressure,weight};
}
function tieCost(i,c,S) {
  let w=0;
  if(i<27)for(let k=-2;k<=2;k++)if(k&&i+k>=0&&suit(i+k)===suit(i))w+=c[i+k]*(Math.abs(k)===1?1.2:.6);
  if(i>=31||i===26+S.round||i===26+S.seat)w+=S.seen[i]>=3?.1:1.6;
  return w+1.8*c[i]+(terminal(i)?0:.35);
}
function winData(S,rem,entry){
  let tsumo=0,ron=0,withRiichi=0,total=0;
  for(const info of entry.effective){
    const i=idx(info.tile),live=info.left;
    const variants=i<27&&num(i)===5&&S.reds?[code(i),'0'+code(i)[1]]:[code(i)];
    const best=variants.find(t=>S.stock.get(t))||code(i);
    info.ron=score([...rem,best],S,false,S.locked);
    info.tsumo=score([...rem,best],S,true,S.locked);
    if(live){
      if(info.ron)ron+=live;
      if(info.tsumo)tsumo+=live;
      total+=live*(info.tsumo?.points||0);
      if(S.closed&&!S.locked)withRiichi+=live*(score([...rem,best],S,true,true)?.points||0);
    }
    info.exampleTile=best;
  }
  entry.tsumoOuts=tsumo;entry.ronOuts=entry.furiten.blocked?0:ron;
  entry.noYakuOuts=entry.ukeire-ron;
  entry.tsumoPoints=tsumo?Math.round(total/tsumo):0;
  entry.riichiPoints=entry.ukeire?Math.round(withRiichi/entry.ukeire):0;
  const enough=S.remain!==null&&S.remain>=4&&!S.haitei;
  entry.canRiichi=Boolean(S.closed&&!S.locked&&S.phase==='draw'&&S.scores[0]>=1000&&enough);
}
function makeRow(S,t,enemies,plan) {
  const i=idx(t), slot=S.hand.lastIndexOf(t)+1;
  const rest=S.hand.slice();rest.splice(slot-1,1);const c=count(rest);
  const d=distance(c,S.groups.length,S.fixed,true);
  const e=effective(c,S.groups.length,S.fixed,d.shanten).map(j=>({tile:code(j),left:4-S.seen[j]}));
  const u=e.reduce((a,b)=>a+b.left,0), dangerInfo=danger(t,S,enemies);
  const row={tile:t,label:label(t),slot,from:S.phase==='draw'&&slot===S.hand.length?'draw':'hand',
    shanten:d.shanten,paths:shape(d),ukeire:u,effective:e,types:e.filter(b=>b.left>0).length,
    furiten:d.shanten===0?furiten(S,e.map(b=>idx(b.tile)),i):emptyFuri(),risk:dangerInfo.value,vs:dangerInfo.details,
    lostDora:Number(t[0]==='0')+S.doras.filter(v=>v===i).length,canRiichi:false,recommendRiichi:false};
  if(!row.shanten)winData(S,rest,row);
  const kept=rest.concat(S.used).reduce((n,a)=>n+Number(a[0]==='0')+S.doras.filter(v=>v===idx(a)).length,0);
  const tempo=d.shanten===0?0:d.shanten===1?-65:-65-46*(d.shanten-1);
  let power=tempo+Math.min(u,65)*(d.shanten===0?4.5:d.shanten===1?1.25:.84)+row.types*.4;
  if(d.shanten===0) {
    if(!u||!row.tsumoOuts)power-=113;
    if(row.furiten.blocked)power-=28;
    if(!S.closed)power-=(u-row.ronOuts)*2;
    const damaCost=plan.pressure>0&&u<5||S.lastHand&&plan.lead>0;
    row.recommendRiichi=!!(row.canRiichi&&u>0&&!row.furiten.blocked&&
      (row.ronOuts<u||(!damaCost&&row.tsumoPoints<8000&&S.remain>=8)));
    const pts=row.recommendRiichi?row.riichiPoints:row.tsumoPoints;
    power+=Math.min(24,Math.log2(1+pts/1000)*5.5);
  }
  const riskRate=(d.shanten===0?.52:d.shanten===1?1.0:1.54)/(1+Math.min(4,kept)*.09);
  const defense=row.risk*riskRate*plan.weight;
  const eff=power-row.lostDora*7-tieCost(i,c,S);
  row.attackScore=+eff.toFixed(3);
  row.score=+(eff-defense).toFixed(3);
  return row;
}
function stateId(S) {
  // A quick mismatch check for a copied exercise, not an authentication token.
  const s=JSON.stringify(S.idata);
  let h=2166136261;
  for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);
  return (h>>>0).toString(16).padStart(8,'0').toUpperCase();
}
function packet(S,action,row=null){
  return {format:'sheep/1',id:stateId(S),action,tile:row?row.tile:S.hand.at(-1),slot:row?row.slot:null,
    label:row?row.label:label(S.hand.at(-1)),from:row?row.from:S.phase==='ron'?'offered':'draw',
    riichi:!!row?.recommendRiichi,hand:pack(S.hand)};
}
function describe(row,S,plan,attack){
  const lines=[];
  if(S.locked)lines.push('已立直，本次摸牌没有和牌，只考虑摸切。');
  else if(attack.tile!==row.tile&&row.risk<attack.risk)lines.push('若只看进攻会切'+attack.label+'。改切'+row.label+'，可降低当前的防守风险。');
  if(!row.shanten){
    if(row.furiten.matches.length)lines.push('舍牌振听。待牌中有'+row.furiten.matches.map(label).join('、')+'出现在自己的舍牌里，整组无法荣和。');
    if(row.furiten.riichiPass)lines.push('立直后漏和，本局只能自摸。');
    if(!row.ukeire)lines.push('形听，但待牌已全部可见。');
    if(row.noYakuOuts&&!row.furiten.blocked&&!S.locked)lines.push('当前不立直有 '+row.noYakuOuts+' 枚形听进张无役，不能靠宝牌单独荣和。');
    if(S.remain===null&&!S.haitei&&S.closed&&!S.locked)lines.push('未填余牌数，暂不建议宣言立直。');
    if(row.recommendRiichi)lines.push(row.ronOuts<row.ukeire?'建议立直，给无役的待牌增加役。':'建议立直，提高这手牌的打点。');
    else if(row.canRiichi&&!row.furiten.blocked&&row.ukeire)lines.push('倾向默听，保留换牌或撤退的余地。');
  }
  const safe=row.vs.filter(v=>v.active&&!v.index).map(v=>v.who);
  if(safe.length)lines.push('这张是'+safe.join('、')+'的现物。');
  if(S.lastHand&&plan.lead>0)lines.push('末局领先 '+plan.lead+' 点，防守权重提高。');
  if(S.lastHand&&plan.last)lines.push('末局暂列第四，进攻权重提高。');
  if(row.lostDora)lines.push('会打掉 '+row.lostDora+' 番宝牌。');
  if(!lines.length)lines.push(row.shanten?'优先推进'+row.paths.join('或')+'，兼顾有效进张、宝牌和牌形。':'此切法保持听牌，先比较未见的待牌和打点。');
  return lines;
}
function analyze(input){
  const S=normalize(input),tiles=S.hand,cr=count(tiles), n=S.groups.length;
  const enemies=threats(S),plan=profile(S,enemies), base={version:VERSION,id:stateId(S),hand:tiles,dora:S.doras.map(code),closed:S.closed,profile:plan,rows:[],notes:[]};
  const pre=count(tiles.slice(0,-1));
  if(S.locked)check(distance(pre,n,S.fixed)===0,'勾选了已立直，但去掉最后一张后未听牌。请核对手牌顺序。');
  if(S.phase==='ron'){
    const w=waitsOf(pre,S),f=furiten(S,w);
    const fits=w.includes(idx(tiles.at(-1)));
    const value=fits?score(tiles,S,false,S.locked,true):null;
    const ok=fits&&!!value&&!f.blocked;
    const why=!fits?'这张牌无法组成和牌牌形。':f.matches.length?'舍牌振听，'+f.matches.map(label).join('、')+'也在待牌中，整组都无法荣和。':f.temporary?'同巡漏和，尚未轮到自己摸牌。':f.riichiPass?'立直后漏和，不能再荣和。':!value?'牌形已成，但没有役。宝牌不能单独构成役。':'可以荣和。';
    return {...base,decision:packet(S,ok?'ron':'pass'),win:ok?value:null,waits:w.map(code),furiten:f,notes:[why]};
  }
  let noYaku=false;
  if(S.phase==='draw'&&distance(cr,n,S.fixed)<0){
    const value=score(tiles,S,true,S.locked,true);
    if(value)return {...base,decision:packet(S,'tsumo'),win:value,notes:['牌形完整且有役。振听不限制自摸。']};
    noYaku=true;
  }
  const forbidden=new Set(S.blocked.map(idx));
  const actions=[...new Set(S.locked?[tiles.at(-1)]:tiles)].filter(t=>!forbidden.has(idx(t)));
  check(actions.length,'没有可切的牌，请核对禁切设置');
  const rows=actions.map(t=>makeRow(S,t,enemies,plan));
  const order=(a,b)=>b.score-a.score||b.ukeire-a.ukeire||a.lostDora-b.lostDora||b.slot-a.slot;
  rows.sort(order);
  const best=rows[0],attack=rows.slice().sort((a,b)=>b.attackScore-a.attackScore||order(a,b))[0];
  const notes=describe(best,S,plan,attack);
  if(noYaku)notes.unshift('当前无役，不能自摸。');
  if(S.phase==='call'&&!S.blocked.length)notes.push('未提供禁切牌，请核对食替限制。');
  return {...base,decision:packet(S,'discard',best),notes,rows};
}
function brief(p){
  if(p.action==='discard')return (p.riichi?'立直，':'')+'切'+p.label+'（左起第 '+p.slot+' 张，'+(p.from==='draw'?'摸切':'手切')+'）';
  return {ron:'荣和',tsumo:'自摸',pass:'不荣和'}[p.action]+' · '+p.label;
}
function execute(input,proposed=null,manual=null){
  // Pure, local transition. Bind BOTH the ordered hand and the current position.
  const S=normalize(input),a=analyze(input),expected=a.decision;
  check(S.phase!=='call'||S.blocked.length,'吃碰后需要先填写食替禁切牌，才可执行。');
  let p;
  if(manual!==null) {
    check(expected.action==='discard','当前无需切牌');
    const slot=manual.slot,tile=S.hand[slot-1],r=a.rows.find(r=>r.tile===tile);
    check(Number.isInteger(slot)&&r&&(!S.locked||slot===S.hand.length),'该位置不允许切牌');
    check(!manual.riichi||r.canRiichi,'该位置不能宣言立直');
    p={...packet(S,'discard',r),slot,from:S.phase==='draw'&&slot===S.hand.length?'draw':'hand',riichi:!!manual.riichi};
  }else{
    p=proposed?.decision??proposed;
    check(p&&typeof p==='object','请传入本题的动作 JSON');
    check(p.id===a.id&&p.hand===expected.hand,'局面已变，拒绝旧指令。请重新获取本题动作。');
    for(const k of Object.keys(expected))check(p[k]===expected[k],'动作不匹配（'+k+'）。请核对赤牌、牌序和位置。');
    p=expected;
  }
  const hand=S.hand.slice(),river=S.river.slice(),scores=S.scores.slice();
  if(p.action==='discard'){hand.splice(p.slot-1,1);river.push(p.tile);if(p.riichi)scores[0]-=1000}
  if(p.action==='pass')hand.pop();
  return {id:a.id,performed:p,hand:pack(hand),river:pack(river),scores,locked:S.locked||p.riichi,win:a.win||null};
}
function randomSource(seed){
  let a=seed>>>0;
  return ()=>{a=(Math.imul(a,1664525)+1013904223)>>>0;return a/4294967296};
}
function shuffle(array,rng=Math.random){
  const a=array.slice();for(let j=a.length-1;j>0;j--){const k=Math.floor(rng()*(j+1));[a[j],a[k]]=[a[k],a[j]]}return a;
}
/* Paired rollouts on the same unseen draws. Once ready, hold the wait.
   This is a solo exercise about tenpai speed, not an estimate of match equity. */
function simulate(input,{trials=200,draws=5,seed=2026}={}){
  check(Number.isInteger(trials)&&trials>=1&&trials<=5000,'试算次数 1 至 5000');
  check(Number.isInteger(draws)&&draws>=1&&draws<=12,'试算步数 1 至 12');
  check(Number.isInteger(seed),'种子须为整数');
  const S=normalize(input),a=analyze(input),rng=randomSource(seed),n=S.groups.length;
  const k=Math.min(draws,S.unseen.length,S.haitei?0:S.remain===null?12:Math.floor(S.remain/4));
  check(k>0,'余牌不足以再自摸一巡');
  check(a.rows.length,'该局面没有可试算的切牌');
  const rows=a.rows.slice(0,3).map(r=>{
    const c=count(S.hand);c[idx(r.tile)]--;
    return {tile:r.tile,c,sh:r.shanten,tenpai:0,winShape:0};
  });
  const cache=new Map();
  for(let j=0;j<trials;j++){
    const wall=S.unseen.slice(),path=[];
    for(let i=0;i<k;i++){const m=Math.floor(rng()*wall.length);path.push(idx(wall[m]));wall[m]=wall.at(-1);wall.pop()}
    for(const r of rows){
      let sh=r.sh;const c=r.c.slice();
      for(const x of path){
        c[x]++;
        const d=distance(c,n,S.fixed);
        if(d<0){sh=-1;break}
        if(sh===0){c[x]--;continue}
        const key=c.join('');
        let cut=cache.get(key);
        if(cut===undefined){
          let value=Infinity;
          for(const t of all)if(c[t]){
            c[t]--;
            const z=distance(c,n,S.fixed)*100+tieCost(t,c,S)+3*Number(S.doras.includes(t));
            c[t]++;if(z<value){value=z;cut=t}
          }
          cache.set(key,cut);
        }
        c[cut]--;sh=d;
      }
      if(sh<=0)r.tenpai++;
      if(sh<0)r.winShape++;
    }
  }
  return {trials,draws:k,seed,rows:rows.map(({tile,tenpai,winShape})=>({tile,tenpai,winShape}))};
}
function cli(args) {
  const fs=require('node:fs');
  try{
    if(args.includes('--help')||args.includes('-h')){
      console.log('node riichi.js [hand | state.json | -] [--brief | --packet | --apply action.json | --manual N | --trials 200]\n省略输入或使用 - 可从标准输入读取局面 JSON。只处理本地数据。');return;
    }
    function option(k){
      const i=args.indexOf(k);if(i<0)return undefined;
      check(args[i+1]!==undefined,k+' 缺参数');return args.splice(i,2)[1];
    }
    const apply=option('--apply'),manual=option('--manual'),trials=option('--trials');
    const flags=args.filter(s=>s.startsWith('--')),src=args.filter(s=>!s.startsWith('--'));
    check(src.length<=1&&flags.every(f=>['--packet','--brief'].includes(f))&&flags.length+Number(apply!==undefined)+Number(manual!==undefined)+Number(trials!==undefined)<=1,'命令格式不正确。用 --help 查看。');
    const s=src[0]??'-',raw=s==='-'?fs.readFileSync(0,'utf8'):s.endsWith('.json')?fs.readFileSync(s,'utf8'):s;
    const input=raw.trim().startsWith('{')?JSON.parse(raw):raw.trim();
    let value;
    if(apply!==undefined)value=execute(input,JSON.parse(fs.readFileSync(apply,'utf8')));
    else if(manual!==undefined)value=execute(input,null,{slot:Number(manual)});
    else if(trials!==undefined)value=simulate(input,{trials:Number(trials)});
    else{
      value=analyze(input);
      if(flags.includes('--brief')){console.log(brief(value.decision)+'\n'+value.notes.join(' '));return}
      if(flags.includes('--packet'))value=value.decision;
    }
    console.log(JSON.stringify(value,null,2));
  }catch(err){console.error(JSON.stringify({error:err.message}));process.exitCode=1}
}
return {VERSION,parse,pack,idx,code,label,cmp,dora,fullSet,normalize,shanten,analyze,execute,simulate,shuffle,brief,cli,
        count,distance,group,effective,waitsOf,score,threats,danger,tieCost};
});
