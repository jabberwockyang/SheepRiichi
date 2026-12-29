'use strict';
// Fully specified critical tiles, deterministic filler, no referee internals.
const assert=require('node:assert/strict');
const R=require('./riichi');
const {makeWall,playHand,replayHand}=require('./referee');
const eq=assert.deepStrictEqual;
let tested=0;
function scenario({hands,draws,rinshan='',indicators='2z6z4m2p',last='',honba=0,sticks=0},decide){
  const free=makeWall(905),wall=Array(136);
  function place(offset,tiles){
    R.parse(tiles).forEach((t,j)=>{
      const i=free.indexOf(t);
      assert(i>=0,'牌山缺少 '+t);
      assert(!wall[offset+j]);
      wall[offset+j]=free.splice(i,1)[0];
    });
  }
  for(const [seat,hand] of Object.entries(hands)){
    eq(R.parse(hand).length,13);
    place(+seat*13,hand);
  }
  place(52,draws);place(121,last);place(122,rinshan);place(126,indicators);
  for(let i=0;i<136;i++)if(!wall[i])wall[i]=free.pop();
  const bot=(v,actions)=>{
    const pick=(type,tile,riichi=false)=>actions.find(a=>a.type===type&&
      (!tile||a.tile===tile)&&(type!=='discard'||a.riichi===riichi));
    return decide(v,pick)||pick('pass')||pick('discard',v.hand.at(-1));
  };
  const game=playHand({wall,honba,sticks,bots:Array(4).fill(bot),trace:true});
  eq(replayHand(JSON.parse(JSON.stringify(game.replay))),game);
  tested++;
  return game;
}
const eventTypes=game=>game.replay.events.map(e=>e.type);
const ready='555m123p456s11z34m';

// A normal pinfu wait on the fourth five cannot rob a concealed kan.
{
  const g=scenario({hands:{0:ready,1:'123p456s44z34m789s'},draws:'0m',rinshan:'2m'},
    (v,pick)=>pick('ron')||pick('ankan')||pick('tsumo'));
  eq(eventTypes(g),['draw','ankan','dora','draw','tsumo']);
  eq(g.replay.end[0].melds,['!5550m']);
  eq(g.remain,68);
  eq(g.wins[0].yaku,['门前清自摸和','岭上开花']);
  eq(g.wins[0].bonus,5); // red five and four copies of the new dora
}
{
  const g=scenario({hands:{0:'111m123p456s11z34m',1:'9m19p19s12345677z'},draws:'1m'},
    (v,pick)=>pick('ankan')||pick('ron'));
  eq([g.type,g.loser,g.winners],['ron',0,[1]]);
  eq(g.wins[0].yaku,['国士无双']);
  eq(g.delta,[-32000,32000,0,0]);
  eq(g.kans,[0,0,0,0]);eq(g.remain,69);
  eq(eventTypes(g),['draw','ankan']);
}

// An open kan reveals its indicator at the discard or next kan, not on
// its own replacement draw. The new dora counts for ron on that discard.
{
  const g=scenario({hands:{1:ready},draws:'0m',rinshan:'2m'},
    (v,pick)=>v.player===1&&(pick('daiminkan')||pick('tsumo')));
  eq(eventTypes(g),['draw','discard','daiminkan','draw','tsumo']);
  eq(g.replay.end[1].melds,['5550m']);
  eq(g.replay.end[0].called,['0m']);
  eq(g.wins[0].yaku,['岭上开花']);
  eq([g.wins[0].bonus,g.wins[0].fu,g.wins[0].points],[1,40,2700]);
}
{
  const g=scenario({hands:{1:ready,2:'123m456p22z45s789m'},draws:'0m',rinshan:'6s',indicators:'2z6z5s'},
    (v,pick)=>v.player===1?pick('daiminkan'):v.player===2&&pick('ron'));
  eq(eventTypes(g),['draw','discard','daiminkan','draw','discard','dora']);
  eq([g.loser,g.winners,g.wins[0].bonus],[1,[2],1]);
}
{
  const g=scenario({hands:{1:'555m999p123p11z34s'},draws:'0m',rinshan:'9p2s',indicators:'2z6z4m2p8p'},
    (v,pick)=>v.player===1&&(pick('daiminkan')||pick('ankan')||pick('tsumo')));
  eq(eventTypes(g),['draw','discard','daiminkan','draw','ankan','dora','dora','draw','tsumo']);
  eq(g.wins[0].bonus,9);
  eq(g.remain,67);
}

function addedKan(rob){
  const hands={1:'55m123p456s11z34m9p'};
  if(rob)hands[2]='123p456s11z46m789s';
  return scenario({hands,draws:'0m888s5m',rinshan:'2m'},(v,pick)=>{
    if(v.player===1)return pick('pon')||pick('discard','9p')||pick('kakan')||pick('tsumo');
    if(rob&&v.player===2&&v.chankan)return pick('ron');
  });
}
{
  const g=addedKan(false);
  eq(eventTypes(g).slice(-3),['kakan','draw','tsumo']);
  eq(g.replay.end[1].melds,['5550m']);
  eq(g.calls,[0,1,0,0]);eq(g.kans,[0,1,0,0]);
  eq(g.wins[0].bonus,1);
}
{
  const g=addedKan(true);
  eq([g.type,g.loser,g.winners],['ron',1,[2]]);
  eq(g.wins[0].yaku,['抢杠']);
  eq(g.wins[0].bonus,0);
  eq(g.replay.end[1].melds,['550m']);
  eq(g.kans,[0,0,0,0]);eq(g.remain,65);
  eq(eventTypes(g).at(-1),'kakan');
}

// Riichi permits only a newly completed quad with identical waits.
function locked(hand,tile,allowed){
  return scenario({hands:{0:hand},draws:'9p888s'+tile,rinshan:'2s'},(v,pick)=>{
    if(v.player!==0||v.phase!=='draw')return;
    if(!v.locked)return pick('discard','9p',true);
    if(!v.rinshan)eq(!!pick('ankan'),allowed);
    return pick('ankan')||pick('tsumo');
  });
}
{
  const g=locked('555m123p789s11z34s','0m',true);
  eq(g.kans,[1,0,0,0]);
  eq(g.wins[0].yaku,['门前清自摸和','双立直','岭上开花']);
  eq(g.wins[0].ura,['6z','2p']);
  eq(g.wins[0].bonus,6);
}
for(const [hand,tile] of [[ready,'0m'],['1111223m456p789s','3m']]){
  // First case loses the 5m wait. Second case preserves 2m/3m but the
  // proposed quad of 1m is already present before drawing 3m.
  const g=locked(hand,tile,false);
  eq(g.kans,[0,0,0,0]);
  assert(g.wins[0].yaku.includes('一发'));
}
{
  const g=scenario({hands:{1:ready},draws:'1234s',last:'0m'},(v,pick)=>{
    if(v.remain===0){assert(!pick('ankan'));return pick('tsumo')}
  });
  eq(g.remain,0);assert(g.wins[0].yaku.includes('海底摸月'));
}

// A fourth kan by a second player aborts after the discard unless it deals in.
for(const ron of [false,true]){
  const hands={0:'111222333m456p7z',1:'444m123p456s11z34p',2:'123p567m44z67s789p'};
  const g=scenario({hands,draws:'14m',rinshan:'23m98s',indicators:''},
    (v,pick)=>pick('ankan')||(ron&&v.player===2&&pick('ron')));
  eq(g.kans,[3,1,0,0]);eq(g.remain,64);
  eq(eventTypes(g).filter(t=>t==='dora').length,4);
  if(ron)eq([g.type,g.loser,g.winners],['ron',1,[2]]);
  else eq([g.type,g.reason],['abort','fourKans']);
}
{
  // One player declaring all four kans may still win several turns later.
  const g=scenario({hands:{0:'111222333444m7z'},draws:'1m2p7z',rinshan:'234m9s',indicators:''},
    (v,pick)=>v.player===0&&(pick('ankan')||pick('ron')));
  eq(g.kans,[4,0,0,0]);eq(g.remain,63);
  eq([g.type,g.loser,g.winners],['ron',2,[0]]);
  assert(g.wins[0].yaku.includes('四杠子'));
}

// The third dragon or fourth wind is supplied by seat 2. Honba stays with
// the liable player on a split payment, and deposits go to the winner once.
for(const winds of [false,true])for(const tsumo of [false,true]){
  const hand=winds?'11223344z4s6789p':'556677z123m4s789p';
  const draws=(winds?'1234z':'567z')+(tsumo?'888s4s':'8s4s');
  const g=scenario({hands:{1:hand},draws,honba:2,sticks:1},(v,pick)=>{
    if(v.player!==1)return;
    if(v.phase==='call')return pick('discard',(v.melds.length+(winds?5:6))+'p');
    return pick('pon')||pick('tsumo')||pick('ron');
  });
  eq(g.wins[0].yaku,[winds?'大四喜':'大三元']);
  eq(g.wins[0].pao,2);
  eq(g.loser,tsumo?null:3);eq(g.sticks,0);
  eq(g.delta,tsumo?[0,33600,-32600,0]:[0,33600,-16600,-16000]);
}
console.log('Kan and pao passed: '+tested+' scripted walls, including replay and settlement.');
