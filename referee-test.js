'use strict';
const assert=require('node:assert/strict');
const R=require('./riichi');
const {makeWall,playHand,replayHand}=require('./referee');
const {createBot}=require('./bots');
const eq=assert.deepStrictEqual;
const seats=[0,1,2,3],ready='123456m22789p45s';
let scripted=0;
function rig(hands,draws,fn,opts={},extra={}){
  const free=makeWall(529),wall=Array(136);
  function place(start,tiles){
    for(const t of R.parse(tiles)){
      const at=free.indexOf(t);
      assert(at>=0,'cannot place '+t);
      assert.equal(wall[start],undefined);
      wall[start++]=free.splice(at,1)[0];
    }
  }
  for(const [id,hand] of Object.entries(hands)){
    assert(R.parse(hand).length<=13);
    place(13*id,hand);
  }
  place(52,draws);
  for(const [i,ts] of Object.entries(extra))place(+i,ts);
  for(let i=0;i<136;i++)if(!wall[i])wall[i]=free.pop();
  const bot=(v,a)=>{
    R.normalize(v);
    const pick=(type,riichi=false,tile=v.hand.at(-1))=>a.find(x=>x.type===type&&
      (type!=='discard'||x.riichi===riichi&&x.tile===tile));
    return fn(v,pick,a)||pick('pass')||pick('discard');
  };
  const g=playHand({wall,trace:true,bots:seats.map(()=>bot),...opts});
  eq(replayHand(JSON.parse(JSON.stringify(g.replay))),g);
  scripted++;
  return g;
}
const skip=()=>null;
const selectWin=(v,pick)=>pick('tsumo')||pick('ron');

// Dealer and non-dealer first draws, payments, honba and carried deposits.
{
  const g=rig({0:ready},'6s',selectWin,{honba:2,sticks:3});
  eq(g.wins[0].yaku,['天和']);eq(g.delta,[51600,-16200,-16200,-16200]);
  eq(g.remain,69);eq(g.sticks,0);
  const h=rig({1:ready},'9s6s',selectWin);
  eq(h.wins[0].yaku,['地和']);eq(h.delta,[-16000,32000,-8000,-8000]);
}
// Declare only after the discard survives all ron responses. A double ron
// pays both hands but only the nearest winner gets honba and deposits.
{
  const hands={0:'789m123s678p77z34m',1:ready,2:'234678m123p44z45s'};
  const g=rig(hands,'6s',(v,p)=>v.player===0?p('discard',true):p('ron'),{honba:2,sticks:1},{126:'1z'});
  eq(g.winners,[1,2]);eq(g.riichi,[0,0,0,0]);eq(g.loser,0);
  eq(g.delta,[-2600,2600,1000,0]);eq(g.sticks,0);
  assert(g.replay.events[1].riichi);
  const triple=rig({...hands,3:'456789m456p11z40s'},'6s',(v,p)=>p('ron'),{sticks:1});
  eq([triple.type,triple.reason,triple.sticks],['abort','tripleRon',1]);
  eq(triple.delta,[0,0,0,0]);
}
{
  const decl=(v,p)=>v.player===0?p('discard',true)||p('ron'):null;
  const g=rig({0:ready},'1s6s',decl,{}, {126:'1z1p'});
  eq(g.wins[0].yaku,['双立直','一发','平和']);
  eq(g.wins[0].bonus,2);eq(g.wins[0].ura,['1p']);
  eq(g.delta,[18000,-18000,0,0]);eq(g.riichi,[1,0,0,0]);
  const insufficient=rig({0:ready},'1s6s',decl,{scores:[900,25000,25000,25000]});
  eq(insufficient.riichi,[0,0,0,0]);assert(!insufficient.wins[0].ura);
  const called=rig({0:ready,2:'77z6s'},'7z',(v,p)=>{
    if(v.player===2){
      if(p('pon'))assert(v.declaringRiichi);
      return p('pon')||p('discard',false,'6s');
    }
    return decl(v,p);
  });
  eq(called.wins[0].yaku,['双立直','平和']);eq(called.replay.end[0].called,['7z']);
}
// A pass blocks the other side of the wait. A normal draw clears temporary
// furiten, while a riichi pass or a called-away own discard does not.
{
  const seen=[];
  const g=rig({0:ready},'1s3s6s9s1s6s',(v,p)=>{
    if(v.player!==0||!p('ron'))return;
    seen.push(v.remain);
    if(seen.length>1)return p('ron');
  });
  eq(seen,[68,64]);eq(g.loser,1);
  for(const draws of ['1s3s6s9s1s6s','1s89s9m3s6s']){
    const locked=rig({0:ready},draws,(v,p)=>{
      if(v.player===0)return p('discard',true)||(v.remain<68&&p('ron'));
    });
    eq(locked.riichi[0],1);eq(locked.type,'draw');eq(locked.sticks,1);
  }
  const lost=rig({0:ready,1:'33s6s'},'3s',(v,p)=>{
    if(v.player===1)return p('pon')||p('discard',false,'6s');
    if(v.player===0)assert(!p('ron'));
  });
  eq(lost.replay.end[0].called,['3s']);assert(lost.tenpai.includes(0));
}
// Calls use a public, unduplicated discard and exact colors. Pon
// overrides chi even if the player claiming chi sits closer.
{
  let sawChi=false;
  const g=rig({1:'40567m',2:'33m9s'},'3m',(v,p,a)=>{
    if(v.remain!==69)return;
    if(v.phase==='ron'&&v.player===1&&v.from===0){
      const choices=a.filter(x=>x.type==='chi');
      eq(choices.length,2);
      eq(choices.map(x=>x.tiles[1]).sort(),['0m','5m']);
      eq(choices[0].blocked,['3m','6m']);
      sawChi=true;return choices[0];
    }
    if(v.player===2&&v.phase==='call'){
      assert(!a.some(x=>x.riichi||x.tile==='3m'));
      return p('discard',false,'9s');
    }
    if(v.player===2)return p('pon');
  });
  assert(sawChi);eq(g.calls,[0,0,1,0]);eq(g.replay.events[2].type,'pon');
  const h=rig({1:'3456m9s'},'3m',(v,p,a)=>{
    if(v.player!==1||v.remain!==69)return;
    if(v.phase==='call'){
      assert(a.every(x=>!['3m','6m'].includes(x.tile)));
      return p('discard',false,'9s');
    }
    return a.find(x=>x.type==='chi'&&x.tiles.includes('4m')&&x.tiles.includes('5m'));
  });
  eq(h.replay.end[1].melds,['345m']);
}
{
  const g=rig({0:'19m19p19s123z'},'4z',(v,p)=>p('kyuushu'));
  eq(g.reason,'kyuushu');
  eq(rig({},'2222z',skip).reason,'fourWinds');
  const hands={0:ready,1:'234678m123p44z45s',2:'456789m456p11z40s',3:'123m333p888s33z67s'};
  const all=rig(hands,'19s12z',(v,p)=>p('discard',true));
  eq([all.type,all.reason,all.sticks],['abort','fourRiichi',4]);
  eq(all.delta,[-1000,-1000,-1000,-1000]);
}
{
  const g=rig({0:ready},'1234p',skip);
  eq([g.type,g.remain,g.tenpai],['draw',0,[0]]);
  eq(g.delta,[3000,-1000,-1000,-1000]);eq(g.draws,[18,18,17,17]);
  const last=rig({0:ready},'1234p',(v,p,a)=>{
    if(v.remain<4)assert(!a.some(x=>x.riichi));
    if(!v.remain&&v.player===0)return p('ron');
  },{},{121:'6s3333666s'});
  eq(last.loser,1);assert(last.wins[0].yaku.includes('河底捞鱼'));
  const ends=Object.fromEntries(R.parse('11119999m11119999p19s').map((x,i)=>[52+4*i,x]));
  const n=rig({},'',skip,{sticks:2},ends);
  eq(n.type,'nagashi');eq(n.winners,[0]);eq(n.delta,[12000,-4000,-4000,-4000]);eq(n.sticks,2);
}
// Changing a detached observation, an offered list or a replay cannot change
// the referee's hidden state or create a legal win.
{
  const bots=seats.map(()=>createBot('balance'));
  const baseline=playHand({bots,seed:13,trace:true});
  const probes=bots.map(decide=>(v,a)=>{
    assert(!['wall','seed','ura','waits','replay'].some(k=>Object.hasOwn(v,k)));
    assert(v.opponents.every(o=>!('hand' in o)));
    const choice=decide(v,a);
    v.hand.length=0;v.scores.fill(0);v.opponents[0].river.push('1m');
    a.splice(0,a.length,{type:'tsumo'});
    return {...choice};
  });
  eq(playHand({bots:probes,seed:13,trace:true}),baseline);
  assert.throws(()=>playHand({bots:[()=>({type:'ron'}),...bots.slice(1)]}),/非法动作/);
  assert.throws(()=>playHand({bots,wall:makeWall(1).slice(1)}),/136/);
  const bad=structuredClone(baseline.replay);
  bad.decisions[0].action={type:'ron'};
  assert.throws(()=>replayHand(bad),/非法动作/);
  bad.decisions=baseline.replay.decisions;bad.events.pop();
  assert.throws(()=>replayHand(bad),/重演不符/);
}
for(let seed=0;seed<120;seed++){
  const names=seed%2?['tuned','attack','defend','random']:['efficiency','balance','random','tuned'];
  const opts={bots:names.map(name=>createBot(name,{},seed)),reds:seed%3!==0,seed,trace:true};
  const g=playHand(opts);
  eq(g.scores.reduce((s,n)=>s+n,g.sticks*1000),100000);
  eq(replayHand(g.replay),g);
  const tiles=g.replay.end.flatMap(p=>[...R.parse(p.hand),...p.river,...p.melds.flatMap(m=>R.group(m).tiles)]);
  const wall=R.parse(g.replay.start.wall),k=g.kans.reduce((s,x)=>s+x);
  eq(tiles.concat(wall.slice(122-k-g.remain,122),wall.slice(122+k)).sort(),R.fullSet(opts.reds).sort());
}
console.log('Referee passed: '+scripted+' scripted walls, privacy, rejection, 120 randomized tile and point audits.');
