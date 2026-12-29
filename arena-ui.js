/* Offline viewer. The game finishes before any private hands are displayed. */
(function(){
'use strict';
const {R,tile,NAMES,DEFAULTS,tuned,game,empty,add,summary}=window.Arena;
const $=id=>document.getElementById(id), seats=[0,1,2,3], winds='东南西北';
const names={balance:'均衡',tuned:'调优',attack:'进攻',defend:'防守',efficiency:'牌效',sheep:'何切原版',random:'随机',tsumogiri:'摸切'};
const modes={hand:'单局',east:'东风',hanchan:'半庄'};
const outcomes={tsumo:'自摸',ron:'荣和',nagashi:'流局满贯',draw:'荒牌流局',abort:'途中流局'};
const reasons={tripleRon:'三家和',fourKans:'四杠散了',kyuushu:'九种九牌',fourWinds:'四风连打',fourRiichi:'四家立直',
  bust:'击飞',dealerTenpai:'庄家听牌终局',dealerWin:'庄家和牌终局',target:'达到返还点',limit:'延长结束'};
const acts={draw:'摸',discard:'切',tsumo:'自摸',chi:'吃',pon:'碰',daiminkan:'大明杠',ankan:'暗杠',
  kakan:'加杠',kyuushu:'九种九牌',accepted:'立直成立',dora:'翻指示牌'};
const num=n=>n.toLocaleString('zh-CN',{maximumFractionDigits:1}),pct=n=>(100*n).toFixed(1)+'%';
const signed=n=>'<span class="'+(n>0?'plus':n<0?'minus':'')+'">'+(n>0?'+':'')+num(n)+'</span>';
function table(head,rows){
  return '<table><thead><tr>'+head.map(t=>'<th>'+t+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row=>'<tr>'+row.map(t=>'<td>'+t+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
}
let mode='hand',current,h,step=0,river=false,clock=null,running=false,stop=false;
const player=i=>names[current.specs[i].name],wind=i=>winds[(i+4-h.dealer)%4],who=i=>wind(i)+' · '+player(i);
const result=()=>h.winners.map(who).join('、')+' '+outcomes[h.type]+(h.reason?' · '+reasons[h.reason]:'');
const end=()=>h.replay.events.length+1;
const defaults=['tuned','balance','attack','defend'];
for(const i of seats){
  const options=NAMES.map(name=>'<option value="'+name+'"'+(defaults[i]===name?' selected':'')+'>'+names[name]+'</option>').join('');
  $('start').insertAdjacentHTML('beforebegin','<label class="seat"><span class="badge">'+winds[i]+'</span><select aria-label="起始'+winds[i]+'家策略" id="bot'+i+'">'+options+'</select></label>');
}
function message(s=''){$('message').hidden=!s;$('message').textContent=s}
function settings(){
  const s=$('seed').value.trim();
  if(!/^\d+$/.test(s)||Number(s)>4294967295)throw Error('种子请填 0 到 4294967295 的整数。');
  return {mode,seed:Number(s),specs:seats.map(i=>({name:$('bot'+i).value,params:{}}))};
}
function setBusy(busy){
  running=busy;
  for(const id of ['seed','shuffle','start','batchRun','batchToggle','groups','bot0','bot1','bot2','bot3'])$(id).disabled=busy;
  for(const btn of $('modes').children)btn.disabled=busy;
}
for(const btn of $('modes').children)btn.onclick=()=>{
  mode=btn.dataset.mode;
  for(const b of $('modes').children)b.setAttribute('aria-pressed',String(b===btn));
};
$('shuffle').onclick=()=>{$('seed').value=String(Math.floor(Math.random()*4294967096));message()};
function start(){
  if(running)return;
  pause();message();
  try{
    const s=settings(),g=game(s.specs,s.seed,0,s.mode,true,true);
    current={...s,...g};
    $('hands').innerHTML=g.hands.map((a,i)=>'<option value="'+i+'">'+winds[a.round-1]+(a.dealer+1)+' 局 · '+a.honba+' 本场</option>').join('');
    $('hands').disabled=g.hands.length===1;
    $('hands').value='0';
    showHand();standings();
  }catch(e){message(e.message)}
}
$('start').onclick=start;
$('hands').onchange=showHand;
function standings(){
  const {hands,seed,scores,ranks,matchPoints,reason}=current;
  $('title').textContent=modes[current.mode]+'成绩';
  $('matchInfo').textContent='种子 '+seed+' · 共 '+hands.length+' 局'+(reason?' · '+reasons[reason]:'')+
    (hands.at(-1).sticks?' · 供托 '+hands.at(-1).sticks+' 根'+(ranks?'归首位':'留桌'):'');
  const head=['初始座位','点数','净点','和牌','放铳','立直','副露局'];
  if(ranks)head.push('顺位','精算点');
  $('standings').innerHTML=table(head,seats.map(i=>{
    const total=fn=>hands.reduce((n,x)=>n+Number(fn(x)),0);
    const row=[winds[i]+' · '+player(i),num(scores[i]),signed(scores[i]-25000),total(x=>x.winners.includes(i)),
      total(x=>x.loser===i),total(x=>x.riichi[i]),total(x=>x.calls[i]>0)];
    if(ranks)row.push(ranks[i],signed(matchPoints[i]));
    return row;
  }));
}
function settlement(){
  let text='<div class="result">'+result()+'</div>';
  if(h.loser!=null)text+='<p class="sub">'+who(h.loser)+' 放铳</p>';
  for(const w of h.wins){
    const hand=w.yakuman?w.yakuman+' 倍役满':w.han+' 番 '+w.fu+' 符';
    text+='<p class="row wrap">'+tile(w.tile)+(h.wins.length>1?wind(w.player)+'家 ':'')+'<span class="pill">'+hand+'</span><b>'+num(w.points)+' 点</b></p>'+
      '<p>'+w.yaku.join(' · ')+(w.bonus?' · 宝牌 × '+w.bonus:'')+'</p>';
    if(w.ura?.length)text+='<p class="cluster sub">里宝指示 '+w.ura.map(tile).join('')+'</p>';
    if(w.pao!=null)text+='<p class="sub">'+who(w.pao)+' 包牌</p>';
  }
  if(h.type==='draw'||h.type==='nagashi')text+='<p>'+(h.tenpai.length?h.tenpai.map(who).join('、')+' 听牌':'四家未听')+'</p>';
  if(h.sticks)text+='<p class="sub">供托留桌 '+h.sticks+' 根</p>';
  $('summary').innerHTML=text;
}
function description(e,graphic){
  if(!e)return '配牌';
  const name=e.riichi?'立直切':e.rinshan?'岭上摸':acts[e.type];
  const face=e.tile?(graphic?tile(e.tile):R.label(e.tile)):'';
  return name+' '+face;
}
function showHand(){
  pause();
  h=current.hands[Number($('hands').value)];
  $('seek').max=end();
  $('source').textContent=modes[current.mode]+' · 局种子 '+h.seed;
  settlement();
  const events=[null,...h.replay.events,null];
  $('log').innerHTML=events.map((e,k)=>{
    const key=e&&(e.riichi||!['draw','discard'].includes(e.type));
    const seat=e?.player!=null?who(e.player):'裁判';
    return '<button data-index="'+k+'"'+(key?' class="key"':'')+'><small>'+String(k).padStart(3,'0')+
      '</small><span>'+seat+'</span><span class="cluster">'+(k===end()?outcomes[h.type]:description(e,true))+'</span></button>';
  }).join('');
  seek(end());
}
// Rebuild the displayed position from the recorded deal and accepted actions.
// No Bot is queried during playback. A robbed kan never becomes a meld.
function frame(pos){
  const {start,events}=h.replay,wall=R.parse(start.wall),dora=[wall[126]];
  const ps=seats.map(i=>({hand:wall.slice(i*13,i*13+13),river:[],melds:[],score:start.scores[i]}));
  let remain=70,sticks=start.sticks;
  for(let j=0;j<Math.min(pos,events.length);j++){
    const e=events[j],p=ps[e.player];
    if(e.type==='draw'){p.hand.push(e.tile);remain=e.remain}
    else if(e.type==='discard'){p.hand.splice(p.hand.lastIndexOf(e.tile),1);p.river.push(e.tile)}
    else if(e.type==='accepted'){p.riichi=true;p.score-=1000;sticks++}
    else if(e.type==='dora')dora.push(e.tile);
    else if(e.tiles){
      if(j===events.length-1&&(h.type==='ron'||h.reason==='tripleRon'))continue;
      for(const t of e.tiles)p.hand.splice(p.hand.lastIndexOf(t),1);
      if(e.type==='kakan'){
        const g=p.melds.find(m=>m.kind==='trip'&&m.i===R.idx(e.tile));
        g.tiles.push(e.tile);g.kind='kan';
      }else{
        const tiles=e.tiles.slice();
        if(e.from!=null)tiles.push(ps[e.from].river.pop());
        p.melds.push(R.group((e.type==='ankan'?'!':'')+R.pack(tiles)));
      }
    }
  }
  if(pos===end()){
    sticks=h.sticks;remain=h.remain;
    for(const i of seats)ps[i].score=h.scores[i];
  }
  return {ps,remain,sticks,dora};
}
function seek(pos){
  const log=$('log');
  log.children[step]?.removeAttribute('aria-current');
  step=Math.min(end(),Math.max(0,pos));
  const active=log.children[step];
  active.setAttribute('aria-current','true');
  log.scrollTop=active.offsetTop-(log.clientHeight-active.offsetHeight)/2;
  $('seek').value=step;
  const {ps,dora,sticks,remain}=frame(step),done=step===end(),e=h.replay.events[step-1];
  $('context').textContent='余 '+remain+' 枚 · 供托 '+sticks+' 根';
  $('dora').innerHTML='<small>指示</small>'+dora.map(tile).join('');
  $('board').innerHTML=ps.map((p,i)=>{
    const won=done&&h.winners.includes(i),hot=e?.player===i||won;
    const mark=won?outcomes[h.type]:done&&i===h.loser?'放铳':p.riichi?'立直':done&&h.tenpai.includes(i)?'听牌':'';
    const draw=won&&h.type==='ron'?h.wins.find(w=>w.player===i).tile:
      (e?.player===i&&['draw','tsumo','kyuushu'].includes(e.type)||won&&h.type==='tsumo')?p.hand.pop():null;
    const hand=p.hand.sort(R.cmp).map(tile).join('')+(draw?'<span class="drawn">'+tile(draw)+'</span>':'')+
      p.melds.map(g=>'<span class="set'+(g.open?'':' closed')+'">'+g.tiles.map(tile).join('')+'</span>').join('');
    return '<div class="player'+(won?' won':'')+(hot?' hot':'')+'"><div class="identity cluster"><span class="badge'+
      (i===h.dealer?' dealer':'')+'">'+wind(i)+'</span><div><b>'+player(i)+'</b><small>'+mark+'</small></div></div>'+
      '<div class="tiles'+(river?' river':'')+'">'+(river?p.river.map(tile).join('')||'<small>暂无舍牌</small>':hand)+'</div>'+
      '<div class="score">'+num(p.score)+(done?'<small>'+signed(h.delta[i])+'</small>':'')+'</div></div>';
  }).join('');
  $('caption').textContent=done?result():e?(e.player==null?'裁判':who(e.player))+'　'+description(e,false):'配牌 · 四家各 13 张';
  $('position').textContent=step+' / '+end();
  $('first').disabled=$('back').disabled=step===0;
  $('next').disabled=$('last').disabled=done;
  if(done)pause();
}
function pause(){clearInterval(clock);clock=null;$('play').textContent='播放'}
function jump(n){pause();seek(n)}
$('first').onclick=()=>jump(0);
$('last').onclick=()=>jump(end());
$('back').onclick=()=>jump(step-1);
$('next').onclick=()=>jump(step+1);
$('seek').oninput=()=>jump(Number($('seek').value));
$('log').onclick=e=>{const row=e.target.closest('button');if(row)jump(Number(row.dataset.index))};
$('play').onclick=()=>{
  if(clock!==null)return pause();
  if(step===end())seek(0);
  $('play').textContent='暂停';
  clock=setInterval(()=>seek(step+1),450);
};
$('river').onclick=()=>{
  river=!river;
  $('river').setAttribute('aria-pressed',String(river));
  $('river').textContent=river?'看手牌':'看牌河';seek(step);
};
$('export').onclick=()=>{
  const a=document.createElement('a');
  a.download='sheep-'+h.seed+'.json';
  a.href=URL.createObjectURL(new Blob([JSON.stringify(h,null,2)],{type:'application/json'}));
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
$('batchToggle').onclick=()=>{
  $('batch').hidden=!$('batch').hidden;
  $('batchToggle').setAttribute('aria-expanded',String(!$('batch').hidden));
};
$('cancel').onclick=()=>{stop=true};
function totals(stats,s){
  if(!stats.games)return;
  const {players}=summary(stats,s.specs),match=s.mode!=='hand';
  const head=['初始座位','场均净点','和牌率','放铳率','立直率','副露率'];
  if(match)head.push('平均顺位','一位率');
  $('totals').innerHTML=table(head,players.map((p,i)=>{
    const row=[winds[i]+' · '+names[p.name],signed(p.avgPoints),pct(p.winRate),pct(p.dealInRate),pct(p.riichiRate),pct(p.openRate)];
    if(match)row.push(p.avgRank.toFixed(2),pct(p.firstRate));
    return row;
  }));
}
$('batchRun').onclick=async()=>{
  if(running)return;
  pause();message();
  try{
    const s=settings(),n=Number($('groups').value);
    if(!Number.isInteger(n)||n<1||n>200)throw Error('组数请填 1 到 200 的整数。');
    if(s.seed+n>4294967296)throw Error('最后一组的种子超过 4294967295，请减小起始种子。');
    setBusy(true);stop=false;
    $('cancel').hidden=false;$('totals').innerHTML='';
    const bar=$('progress'),stats=empty();
    bar.hidden=false;bar.max=4*n;bar.value=0;
    const update=state=>{
      $('status').textContent=state+' · '+modes[s.mode]+' · 起始种子 '+s.seed+' · '+stats.games/4+' / '+n+' 组 · '+
        stats.games+' 场 · '+stats.hands+' 局'+(stats.carried?' · 留桌 '+num(stats.carried)+' 点':'');
      totals(stats,s);
    };
    update('运行中');
    for(let j=0;j<n&&!stop;j++){
      const group=[];
      for(let r=0;r<4;r++){
        await new Promise(resolve=>setTimeout(resolve,0));
        if(stop)break;
        group.push(game(s.specs,s.seed+j,r,s.mode,true));
        bar.value=4*j+r+1;
      }
      if(group.length===4){
        group.forEach((g,r)=>add(stats,g,r));
        update('运行中');
      }
    }
    bar.value=stats.games;
    update(stop?'已停止':'已完成');
  }catch(e){message(e.message)}
  finally{setBusy(false);$('cancel').hidden=true}
};
const parameterNames={defense:'防守',dora:'宝牌',ukeire:'进张',shape:'牌形',riichiMin:'立直最低余张',callMax:'首次副露最高向听'};
$('params').textContent='均衡 → 调优　'+Object.keys(DEFAULTS).map(k=>parameterNames[k]+' '+DEFAULTS[k]+' → '+tuned[k]).join('，')+'。';
$('tune').innerHTML='小样本容易受牌山影响。要做分组搜索和独立验证，在项目目录用 Node.js 18+ 运行<br><code>node arena.js tune --sets 1024 --holdout 10000 --workers 8 --out my-search.json</code>';
const benchmark=window.Arena.benchmark;
if(benchmark?.entries[1].vsDefault.ci95){
  const [base,trial]=benchmark.entries,{mean,ci95}=trial.vsDefault;
  const rate=x=>(100*x).toFixed(2)+'%';
  $('benchmark').hidden=false;
  $('effect').textContent='相对均衡每局 '+(mean>0?'+':'')+num(mean)+' 点';
  $('comparison').textContent='和牌率 '+rate(base.winRate)+' → '+rate(trial.winRate)+'，放铳率 '+
    rate(base.dealInRate)+' → '+rate(trial.dealInRate)+'。局均点差的 95% 置信区间为 '+ci95.map(num).join(' 至 ')+' 点。';
  $('sample').textContent=num(benchmark.sets)+' 副未参与选参的牌山，每副轮坐四次，对手为 '+
    benchmark.rivals.map(n=>names[n]).join('、')+'。仅统计时均分留桌供托。';
}
start();
})();
