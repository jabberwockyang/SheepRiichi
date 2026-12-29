'use strict';
const R=Sheep,$=id=>document.getElementById(id), icons={
 help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4M12 17v.1"/>',
 shuffle:'<path d="M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3c2 0 3-2 4-3m4-6c1-2 2-3 4-3h3m-4-4 4 4-4 4"/>',
 edit:'<path d="M14 5l5 5M4 20l5-1L21 7c1-1-3-5-4-4L5 15l-1 5ZM12 20h8"/>',
 x:'<path d="M5 5l14 14M19 5 5 19"/>',down:'<path d="m6 9 6 6 6-6"/>',next:'<path d="m9 5 7 7-7 7"/>',
 right:'<path d="M3 12h17m-6-6 6 6-6 6"/>',back:'<path d="m8 4-5 5 5 5M3 9h10a7 7 0 0 1 7 7v2"/>',
 hand:'<path d="M8 12V5a2 2 0 1 1 4 0v6-2a2 2 0 1 1 4 0v3-1a2 2 0 0 1 4 0v5a6 6 0 0 1-6 6h-1c-3 0-4-1-6-4l-4-5a2 2 0 0 1 3-2l2 2"/>',
 agent:'<rect x="3" y="6" width="18" height="15" rx="4"/><path d="M12 6V2m-2 0h4M8 11v2m8-2v2m-6 4h4"/>',
 eye:'<path d="M2 12Q12-3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>',
 hide:'<path d="M3 3l18 18M2 12Q5 8 7 7m4-2q6-1 11 7l-3 4M2 12q6 10 14 6"/>',
 done:'<path d="m4 12 5 5L20 6"/>',copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V3H3v13h5"/>',
 file:'<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>'
};
const icon=i=>'<svg viewBox="0 0 24 24" aria-hidden="true" class="ico">'+icons[i]+'</svg>';
document.querySelectorAll('[data-i]').forEach(el=>el.outerHTML=icon(el.dataset.i));

let state=CASES[0].state,number=0,A,S,mode='human',blind=false,shown=true,choice=0,decl=false,guessed=0,receipt=null,historyStack=[],showAll=false,showRivers=false,sim=null,waiting=false,toastTimer;
const winds='东南西北',sname=s=>s===0?'听牌':s+' 向听',bySlot=i=>A.rows.find(x=>x.tile===S.hand[i-1]),names=['下家','对家','上家'];
const pickHTML=(cmd,t,cls='outline')=>'<button class="'+cls+'" data-do="'+cmd+'">'+t+'</button>';
function toast(t){clearTimeout(toastTimer);$('toast').textContent=t;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,3400)}
function reset(input,n=-1,preserve=false){
 const r=R.analyze(input);S=R.normalize(input);A=r;state=S.idata;number=n;
 receipt=null;showAll=false;shown=!blind;guessed=0;sim=null;waiting=false;
 if(!preserve)historyStack=[];
 choice=shown?A.decision.slot||0:0;decl=!!(shown&&A.decision.riichi);render();
}
function reveal(){
 guessed=choice;shown=true;
 if(!choice)choice=A.decision.slot||0;
 decl=!!bySlot(choice)?.recommendRiichi;
 render();
}
function selectSlot(i){
 if(receipt||mode==='agent'||!bySlot(i)||S.locked&&i!==S.hand.length)return;
 choice=i;decl=shown&&!!bySlot(i)?.recommendRiichi;render();
}
function commit(p=null){
 const performed=p?R.execute(state,p):A.decision.action==='discard'?R.execute(state,null,{slot:choice,riichi:decl}):R.execute(state,A.decision);
 receipt=performed;render();
}
function nextDraw(){
 if(!receipt||receipt.performed.action!=='discard')return;
 const nextRiver=receipt.river,src=R.parse(receipt.hand);
 const left=S.remain==null?null:S.remain-4;
 if(left!=null&&left<0||!S.unseen.length)throw Error('本题没有下一巡摸牌机会。');
 const t=S.unseen[Math.floor(Math.random()*S.unseen.length)];
 historyStack.push({state,number});
 reset({...state,hand:[...src.sort(R.cmp),t],river:nextRiver,remain:left,phase:'draw',blocked:[],scores:receipt.scores,locked:receipt.locked,
   haitei:left===0,rinshan:false,ippatsu:receipt.performed.riichi,temporary:false,opponents:S.opponents.map(o=>({...o,safe:o.riichi?o.safe:[]}))},-3,true);
}
function presentContext(){
 const rival=S.opponents.map((o,j)=>o.riichi?names[j]+'立直':'').filter(Boolean);
 const meld=S.groups.length;
 $('context').innerHTML='<div class="group wrap"><b>'+winds[S.round-1]+'场</b><i class="dot"></i><span>'+winds[S.seat-1]+'家</span><i class="dot"></i><span>余 '+(S.remain??'—')+' 枚</span>'+
  [...(S.lastHand?['末局']:[]),...(S.locked?['已立直']:[]),...rival].map(t=>'<span class="tag">'+t+'</span>').join('')+pickHTML('river',(showRivers?'收起':'看')+'牌河'+(meld?' · '+meld+' 组面子':''),'')+'</div>'+
  (S.indicators.length?'<div class="dora flex">指示 '+S.indicators.map(tile).join('')+icon('right')+'宝牌 '+A.dora.map(tile).join('')+'</div>':'');
 $('rivers').hidden=!showRivers;
 $('rivers').innerHTML=[['自己',S.river],...S.opponents.map((o,i)=>[names[i]+(o.riichi?'立直':''),o.river]),...S.groups.map(g=>[g.open?'自己副露':'暗杠',g.tiles]),...(S.visible.length?[['其他明牌',S.visible]]:[])].map(([name,ts])=>'<div class="riverline"><span>'+name+'</span>'+ (ts.map(tile).join('')||'未填')+'</div>').join('');
}
function presentHand(){
 const act=A.decision.action,can=act==='discard',height=S.hand.length;
 $('hand').innerHTML=S.hand.map((t,i)=>{
  const slot=i+1,drawn=slot===height&&S.phase!=='call',picked=choice===slot||!can&&shown&&drawn;
  const cue=shown&&slot===A.decision.slot;
  const disabled=mode==='agent'||receipt||S.locked&&!drawn||!bySlot(slot);
  const lbl=String(slot).padStart(2,'0')+(drawn?(S.phase==='draw'?' 摸':' 来'):'');
  return '<button aria-label="第 '+slot+' 张 '+R.label(t)+(drawn?(S.phase==='draw'?' 摸牌':' 来牌'):'')+'" aria-pressed="'+picked+'" data-slot="'+slot+'" class="piece'+(drawn?' drawn':'')+(picked?' picked':'')+(cue?' suggested':'')+'"'+(disabled?' disabled':'')+'>'+tile(t)+'<span class="index">'+lbl+'</span></button>';
 }).join('');
}
function presentAction(){
 const D=A.decision,discard=D.action==='discard',row=bySlot(choice);
 let main='',sub='',face='',actions='',tag='';
 if(receipt){
   const d=receipt.performed;face=tile(d.tile);
   main=d.action==='discard'?'已切'+d.label:R.brief(d);tag='本题已执行';
   sub=d.action==='discard'?(d.riichi?'立直 · ':'')+'左起第 '+d.slot+' 张 · '+(d.from==='draw'?'摸切':'手切'):'仅在本页记录';
   actions=pickHTML('undo',icon('back')+'撤回','whiteBtn')+
    (d.action==='discard'&&S.unseen.length&&(!S.haitei&&(S.remain==null||S.remain>=4))?pickHTML('next','续摸一张'+icon('right'),'gold'):pickHTML('random','随机一手','gold'));
 }else if(!shown){
   face=choice?tile(S.hand[choice-1]):'';
   main=choice?'我选'+R.label(S.hand[choice-1]):discard?'你会切哪张？':'这张能和吗？';
   sub=discard?'点选手牌，暂不显示建议。':'想好再看理由。';
   actions=pickHTML('reveal','揭晓答案'+icon('eye'),'gold');
 }else if(discard){
   const match=D.tile===row.tile;
   tag=mode==='agent'?'Skydive 指令':match?'G 老师建议':'你的选择';face=tile(row.tile);main='切'+row.label;
   sub='左起第 '+choice+' 张 · '+(choice===S.hand.length&&S.phase==='draw'?'摸切':'手切')+' · '+sname(row.shanten)+(row.furiten.blocked?' · 振听':'');
   if(S.phase==='call'&&!S.blocked.length){actions=pickHTML('edit','填写禁切牌','gold')}
   else if(mode==='human'){
     if(!match||choice!==D.slot)actions+=pickHTML('best','回到建议','whiteBtn');
     if(row.canRiichi)actions+='<label class="miniCheck"><input id="declare" type="checkbox" '+(decl?'checked':'')+'>立直</label>';
     actions+=pickHTML('confirm','切这张'+icon('right'),'gold');
   }else actions=pickHTML('runPacket','执行本题'+icon('right'),'gold');
 }else{
  face=tile(D.tile);main=R.brief(D);sub=A.win?'和牌检查通过':'仅检查荣和，不判断吃碰杠';
  actions=pickHTML(mode==='agent'?'runPacket':'confirm',mode==='agent'?'执行本题':D.action==='pass'?'跳过荣和':'确认和牌','gold');
 }
 $('bottom').innerHTML='<div class="pickline">'+face+'<div><h2>'+(tag?'<span class="over">'+tag+'</span>':'')+main+'</h2><small>'+sub+'</small></div></div><div class="group wrap">'+actions+'</div>';
}
function riskTag(r){
 const active=r.vs.filter(v=>v.active);
 if(active.length&&active.every(v=>v.index===0))return '<span class="strong">较低</span>';
 const value=active.length?r.risk:Math.max(...r.vs.map(v=>v.index))*.45;
 return '<span class="risk '+(value>63?'high':value>28?'med':'')+'"><em></em>'+(value>63?'较高':value>28?'中等':'较低')+'</span>';
}
function compare(){
 const hasMore=A.rows.length>5;
 return '<section class="card"><div class="cardHead between"><h2>切牌比较</h2><div class="switch">'+[['balance','均衡'],['attack','进攻'],['defend','防守']].map(([v,l])=>'<button data-style="'+v+'" class="'+(S.style===v?'active':'')+'"'+(receipt?' disabled':'')+'>'+l+'</button>').join('')+'</div></div>'+
 '<div class="compare c-head"><span>切出</span><span>向听</span><span>未见进张</span><span>风险估计</span><span></span></div>'+
 A.rows.map((r,i)=>!showAll&&i>=5&&bySlot(choice)!==r?'':'<button class="compare '+(bySlot(choice)===r?'active':'')+'" data-row="'+r.slot+'" '+(mode==='agent'||receipt?'disabled':'')+'><span class="group">'+tile(r.tile)+'<span>'+r.label+'</span>'+(r.furiten.blocked?'<span class="badge hot">振听</span>':i===0?'<span class="badge">首选</span>':r.tsumoOuts===0?'<span class="badge hot">无役</span>':'')+'</span><span class="'+(r.shanten?'':'strong')+'">'+sname(r.shanten)+'</span><span>'+r.types+' 种 '+r.ukeire+' 枚</span>'+riskTag(r)+icon('next')+'</button>').join('')+
 (hasMore?pickHTML('more',showAll?'收起候选':'查看全部 '+A.rows.length+' 种切法 '+icon('down'),'more'):'')+'</section>';
}
function compared(r){
 const best=A.rows[0],lines=[];
 if(guessed)lines.push(S.hand[guessed-1]===best.tile?'盲选与首选一致。':'你盲选了'+R.label(S.hand[guessed-1])+'，脚本首选'+best.label+'。');
 if(r===best){
   lines.push(...A.notes);
   const alt=A.rows.find(t=>t.shanten===0&&t.ukeire>r.ukeire&&t.furiten.blocked);
   if(!r.shanten&&!r.furiten.blocked&&alt)lines.push('切'+alt.label+'虽有 '+alt.ukeire+' 枚未见，但自己打过'+alt.furiten.matches.map(R.label).join('、')+'，整组待牌都不能荣和。');
 }else{
  const delta=r.ukeire-best.ukeire;
  lines.push('首选切'+best.label+'。'+(r.shanten===best.shanten?(delta===0?'两种切法的未见进张一样多。':'改切'+r.label+'，未见进张'+(delta>0?'多':'少')+Math.abs(delta)+'枚。'):'切'+best.label+'后是'+sname(best.shanten)+'，共 '+best.ukeire+' 枚进张。'));
  if(r.furiten.blocked)lines.push('舍牌振听。自己打过'+r.furiten.matches.map(R.label).join('、')+'，所有待牌都不能荣和，仍可自摸。');
  if(!r.furiten.blocked&&r.noYakuOuts)lines.push('当前有 '+r.noYakuOuts+' 枚待牌无役，无法直接荣和。');
  if(r.lostDora)lines.push('会打掉 '+r.lostDora+' 番宝牌。');
  if(r.risk>best.risk+12)lines.push('对当前对手，这张的防守风险也偏高。');
 }
 return lines.join(' ');
}
function scoreText(w){return w?(w.yakuman?(w.yakuman===1?'役满':w.yakuman+' 倍役满'):w.han+' 番 '+w.fu+' 符')+' · '+w.points+' 点':'无役'}
function simulation(){
 const info=sim?'<p class="muted">每种切法共试 '+sim.trials+' 次，每次接下来摸 '+sim.draws+' 张。三种切法使用相同的抽牌序列。</p>'+
 sim.rows.map(b=>'<div class="miniLine"><b>切'+R.label(b.tile)+'</b><span>听牌或成形 '+(b.tenpai/sim.trials*100).toFixed(1)+'%</span><span>成形 '+(b.winShape/sim.trials*100).toFixed(1)+'%</span></div>').join(''):'';
 return '<details id="simPanel" '+(sim||waiting?'open':'')+'><summary>向后试摸 · 蒙特卡洛</summary>'+info+
 '<p class="muted">只比较前三种切法练到听牌或完成牌形的速度。忽略役种、鸣牌和对手行动，不能当作和牌率。</p>'+
 (waiting?'<p>正在试摸…</p>':sim?'':S.haitei||S.remain!=null&&S.remain<4?'<p class="muted">余牌不足一巡。</p>':'<div style="margin-top:10px">'+pickHTML('simulate','每种试摸 200 次','soft')+'</div>')+'</details>';
}
function details(){
 const r=bySlot(choice),isReady=r.shanten===0;
 const lines=r.vs.map(v=>'<div class="miniLine"><span>'+v.who+(v.riichi?' <span class="badge hot">立直</span>':'')+'</span><span>'+v.reasons.join(' · ')+'</span><b>'+v.index+' / 99</b></div>').join('');
 return '<section class="card detail"><div class="between"><h2>切'+r.label+'之后</h2><span class="badge '+(r.furiten.blocked?'hot':'')+'">'+(r.furiten.blocked?'振听':r.paths.join(' / '))+'</span></div>'+
 '<div class="stats"><div><small>手牌状态</small><b>'+sname(r.shanten)+'</b></div><div><small>'+(isReady?'待牌未见':'有效进张')+'</small><b>'+r.ukeire+' 枚</b></div><div><small>'+(isReady?(S.locked?'可荣未见':'目前可荣'):'进张种类')+'</small><b class="'+(r.furiten.blocked?'hot':'')+'">'+(isReady?r.ronOuts+' 枚':r.types+' 种')+'</b></div></div>'+
 '<div class="c-head">'+(isReady?'待牌':'能推进向听数的牌')+' · 下方数字为未见枚数</div><div class="outs">'+r.effective.map(e=>'<div class="out'+(!e.left?' dead':'')+'">'+tile(e.tile)+'<b>×'+e.left+'</b></div>').join('')+'</div>'+
 '<div class="note'+(r.furiten.blocked?' warn':'')+'">'+compared(r)+'</div>'+
 (isReady?'<details><summary>逐张查看役种与打点</summary>'+r.effective.map(e=>'<div class="miniLine"><b>'+R.label(e.exampleTile)+'</b><div style="text-align:right">自摸　'+scoreText(e.tsumo)+'<br>荣和　'+(r.furiten.blocked?'振听':scoreText(e.ron))+'<br><small>自摸役　'+(e.tsumo?.yaku.join('、')||'无役')+'</small></div></div>').join('')+'<p class="muted">按当前立直状态估算，不计未来宣言、里宝和本场。五优先按普通五估算，零枚的待牌仅展示理论点数。</p></details>':'')+
 '<details '+(A.profile.pressure?'open':'')+'><summary>对三家的防守依据</summary>'+lines+'<p class="muted">分数越低越安全，仅为启发式估计，不是放铳概率。某家的现物对其他人不一定安全。</p></details>'+simulation()+'</section>';
}
function presentPanels(){
 const d=A.decision,w=A.win;
 let body='';
 if(!shown)body='<section class="card winCard"><h2>先选自己的答案</h2><p style="margin-top:10px">建议和候选排名已隐藏。你们可以先各自报一张，再一起揭晓。</p></section>';
 else if(d.action==='discard')body='<div class="cards">'+compare()+details()+'</div>';
 else body='<section class="card winCard"><h2>'+R.brief(d)+'</h2>'+(w?'<p class="big">'+scoreText(w)+'</p><p>'+w.yaku.join(' · ')+(w.bonus?' · 宝牌 '+w.bonus:'')+'</p>':'')+
  '<p class="note '+(!w?'warn':'')+'">'+A.notes.join(' ')+'</p>'+
  (A.waits?.length?'<div class="group wrap"><span>完整待牌</span>'+A.waits.map(tile).join('')+'</div>':'')+
  (w?'<small>不含本场、供托和里宝，具体规则见用法。</small>':'')+'</section>';
 $('panels').innerHTML=body;
}
function promptAgent(){
 const D=A.decision;
 return '仅在本地的「小羊雀室」练习页操作，保持 Skydive 模式。核对题号 '+D.id+' 和从左至右的手牌 '+D.hand+'，核对建议为「'+R.brief(D)+'」。把下方整段 JSON 粘进“粘贴动作 JSON”框，点击“校验并执行”。若页面不对、校验失败、已执行或牌序不符就停止，不要换题。只执行一次，回报结果。不要操作其他应用或线上对局。\n'+JSON.stringify(D);
}
function presentAgent(){
 $('assistant').hidden=mode!=='agent'||!shown;
 if($('assistant').hidden)return;
 $('assistant').innerHTML='<div class="between wrap"><h2>Skydive 交接</h2><b class="badge">题号 '+A.id+'</b></div>'+
 '<p>按当前牌序执行　<b>'+R.brief(A.decision)+'</b></p><p class="muted">将指令交给能操作此本地页面的助手。没有连接助手时，可点上方“执行本题”做同样的本地演练。换题后旧指令失效。</p>'+
 '<div class="actionRow actions">'+pickHTML('copyAgent',icon('copy')+'复制给 Skydive','solid')+pickHTML('copyPacket','复制动作 JSON')+pickHTML('saveState',icon('file')+'导出局面')+'</div>'+
 '<details style="margin-top:14px" open><summary>粘贴动作 JSON</summary><textarea id="payload" placeholder="粘贴本题动作，或点下方“填入示例”" aria-label="粘贴动作 JSON" spellcheck="false"></textarea><div class="actionRow">'+pickHTML('sample','填入示例','soft')+'<button data-do="apply" class="solid" '+(receipt?'disabled':'')+'>校验并执行</button><span class="muted" id="verify"></span></div></details>';
 if(receipt)$('verify').textContent='已执行 · '+R.brief(receipt.performed);
}
function render(){
 $('caseNum').textContent=number>=0?'题 '+String(number+1).padStart(2,'0'):number===-2?'随机':number===-3?'续摸':'自选';
 $('caseName').textContent=number>=0?CASES[number].name:number===-2?'随机一手':number===-3?'第 '+historyStack.length+' 次续摸':'我的牌局';
 $('cases').value=number<0?'':String(number);
 presentContext();presentHand();presentAction();
 $('modes').querySelectorAll('button').forEach(b=>{b.classList.toggle('active',b.dataset.do===mode);b.setAttribute('aria-pressed',b.dataset.do===mode)});
 $('hint').textContent=mode==='agent'?'核对题号与动作后执行':receipt?'可撤回，或只练自己下一巡的摸切。':A.rows.length?'点手牌看差别，金色箭头是建议。':'先判断能否和牌。';
 if(!shown)$('hint').textContent='建议已隐藏。';
 $('blind').innerHTML=historyStack.length?icon('back')+'回到上巡':icon(blind?'eye':'hide')+(blind?(shown?'退出盲选':'显示建议'):'先盲选');
 $('blind').disabled=mode==='agent'&&!historyStack.length||!!receipt&&!historyStack.length;
 presentAgent();presentPanels();
}
const fieldNames={fhand:'手牌',friver:'自己牌河',findicators:'指示牌',fvisible:'其他明牌',fblocked:'禁切牌'};
let target='fhand';
function initForm(){
 const opts=[...'东南西北'].map((w,i)=>'<option value="'+(i+1)+'">'+w+'</option>').join('');
 $('fround').innerHTML=$('fseat').innerHTML=opts;
 $('other').innerHTML=names.map((n,i)=>{
   fieldNames['or'+i]=n+'牌河';fieldNames['os'+i]=n+'额外现物';
   return '<div class="opp"><b>'+n+'</b><input type="text" id="or'+i+'" placeholder="牌河" aria-label="'+n+'牌河"><label class="miniCheck"><input id="ori'+i+'" type="checkbox">立直</label><select id="oc'+i+'" aria-label="'+n+'明副露数">'+[0,1,2,3,4].map(x=>'<option value="'+x+'">'+x+' 副露</option>').join('')+'</select></div>';
 }).join('');
 $('otherSafe').innerHTML=names.map((n,i)=>'<label class="field" style="margin-top:8px">'+n+'额外现物 · 仅作标记，不重复计数<input id="os'+i+'" type="text"></label>').join('');
 $('keys').innerHTML=[...'mpsz'].map(s=>[...(s==='z'?'1234567':'1234567890')].map(n=>'<button data-tile="'+n+s+'" aria-label="添加'+R.label(n+s)+'">'+tile(n+s)+'</button>').join('')).join('');
 Object.keys(fieldNames).forEach(k=>{
   $(k).addEventListener('focus',()=>{target=k;mini()});
   $(k).addEventListener('input',()=>{target=k;mini()});
 });
 $('cases').innerHTML='<option disabled value="">选择例题</option>'+CASES.map((c,i)=>'<option value="'+i+'">'+String(i+1).padStart(2,'0')+' · '+c.name+'</option>').join('');
 $('cases').onchange=()=>{const n=+$('cases').value;reset(CASES[n].state,n)};
}
function mini(){
 try{
  const ts=R.parse($('fhand').value);
  $('miniHand').innerHTML=ts.slice(0,14).map(tile).join('')+'<small>　'+ts.length+' 张</small>';
 }catch(e){$('miniHand').textContent=e.message}
 $('targetLabel').textContent='正在输入 · '+fieldNames[target];
}
function fill(s){
 target='fhand';
 for(const k of ['hand','river','indicators','visible','blocked'])$('f'+k).value=R.pack(s[k]||[]);
 $('fmelds').value=(s.melds||[]).join(' ');
 for(const k of ['round','seat','phase','style','remain'])$('f'+k).value=s[k]??'';
 $('fscores').value=s.scores.join(' ');$('fclosedRiichi').checked=!!s.locked;
 for(const k of ['reds','lastHand','temporary','riichiPass','ippatsu','rinshan','haitei'])$('f'+k).checked=!!s[k];
 s.opponents.forEach((o,i)=>{$('or'+i).value=R.pack(o.river);$('ori'+i).checked=o.riichi;$('os'+i).value=R.pack(o.safe);$('oc'+i).value=o.calls});
 $('editError').textContent='';$('stateText').value=JSON.stringify(s,null,2);mini();
}
function read(){
 const s={};
 for(const k of ['hand','river','indicators','visible','blocked','melds','phase','style'])s[k]=$('f'+k).value;
 for(const k of ['round','seat','remain'])s[k]=$('f'+k).value===''?null:+$('f'+k).value;
 for(const k of ['reds','lastHand','temporary','riichiPass','ippatsu','rinshan','haitei'])s[k]=$('f'+k).checked;
 s.locked=$('fclosedRiichi').checked;s.scores=$('fscores').value.trim().split(/[\s,，]+/).map(Number);
 s.opponents=names.map((_,i)=>({river:$('or'+i).value,riichi:$('ori'+i).checked,safe:$('os'+i).value,calls:+$('oc'+i).value}));
 return s;
}
function copy(text){
 const done=()=>toast('已复制');
 function alt(){
  const b=document.createElement('textarea');b.value=text;document.body.appendChild(b);b.select();
  try{if(!document.execCommand('copy'))throw Error();done()}catch(e){$('payload').value=text;$('payload').select();toast('已选中内容，请手动复制')}b.remove();
 }
 if(navigator.clipboard?.writeText)navigator.clipboard.writeText(text).then(done,alt);else alt();
}
function download(){
 const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'});
 const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='sheep-'+A.id+'.json';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),2000);
}
function change(w){
 const a=$(target);if(w==='clearField')a.value='';
 else{const arr=R.parse(a.value);if(w==='back')arr.pop();else arr.push(w);a.value=R.pack(arr)}
 mini();
}
document.addEventListener('change',e=>{if(e.target.id==='declare')decl=e.target.checked});
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||b.disabled)return;
 const {do:cmd,slot,row,tile:face,style}=b.dataset;
 try{
   if(b.closest('#editor'))$('editError').textContent='';
   if(slot||row){selectSlot(Number(slot||row));return}
   if(style){if(!receipt){const old=blind;blind=blind&&!shown;reset({...state,style},number,true);blind=old;render()}return}
   if(face){change(face);return}
   switch(cmd){
    case 'help':$('help').showModal();break;
    case 'close':b.closest('dialog').close();break;
    case 'edit':fill(state);$('adv').open=state.phase==='call';$('jsonDetails').open=false;$('editor').showModal();$('editor').scrollTop=0;break;
    case 'clean':fill({...R.normalize('123456m789p345s11z').idata,hand:[]});$('stateText').value='';$('editor').scrollTop=0;break;
    case 'submit':reset(read());$('editor').close();break;
    case 'back':case 'clearField':change(cmd);break;
    case 'generate':$('stateText').value=JSON.stringify(R.normalize(read()).idata,null,2);break;
    case 'load':fill(R.normalize(JSON.parse($('stateText').value)).idata);$('editor').scrollTop=0;break;
    case 'random':{
     const deck=R.shuffle(R.fullSet());
     reset({hand:deck.slice(0,13).sort(R.cmp).concat(deck[13]),indicators:[deck[14]],seat:1,round:1,remain:69},-2);break;
    }
    case 'river':showRivers=!showRivers;presentContext();break;
    case 'best':selectSlot(A.decision.slot);break;
    case 'more':showAll=!showAll;presentPanels();break;
    case 'human':mode='human';render();break;
    case 'agent':
      mode='agent';shown=true;blind=false;
      if(!receipt){choice=A.decision.slot||0;decl=A.decision.riichi}
      render();break;
    case 'confirm':commit();break;
    case 'runPacket':commit(A.decision);break;
    case 'undo':receipt=null;if(mode==='agent'){choice=A.decision.slot||0;decl=A.decision.riichi}render();break;
    case 'next':nextDraw();break;
    case 'reveal':reveal();break;
    case 'blind':
      if(historyStack.length){const prev=historyStack.pop();reset(prev.state,prev.number,true);break}
      if(!shown){reveal();break}
      blind=!blind;reset(state,number);break;
    case 'copyAgent':copy(promptAgent());break;
    case 'copyPacket':copy(JSON.stringify(A.decision));break;
    case 'saveState':download();break;
    case 'sample':$('payload').value=JSON.stringify(A.decision);break;
    case 'apply':{
      try{commit(JSON.parse($('payload').value))}catch(err){$('verify').textContent=err instanceof SyntaxError?'请粘贴完整的动作 JSON。':err.message;$('verify').className='hot'}
      break;
    }
    case 'simulate':{
      const a=A;waiting=true;$('simPanel').outerHTML=simulation();
      setTimeout(()=>{if(a!==A)return;try{sim=R.simulate(state)}catch(err){toast(err.message)}finally{waiting=false;const h=$('simPanel');if(h)h.outerHTML=simulation()}},60);
      break;
    }
   }
 }catch(err){if($('editor').open)$('editError').textContent=err.message;else toast(err.message)}
});
initForm();reset(state,number);
