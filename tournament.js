/* Shared offline table runner and duplicate-wall accounting for Node and HTML. */
'use strict';
const {playHand}=require('./referee');
const {playMatch}=require('./match');
const {createBot}=require('./bots');
const seats=[0,1,2,3];
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const round=n=>Math.round(n*10000)/10000;
function roster(lineup){
  check(Array.isArray(lineup)&&lineup.length===4,'每桌需要四个 Bot');
  return seats.map(i=>{
    const spec=typeof lineup[i]==='string'?{name:lineup[i]}:lineup[i];
    check(spec&&typeof spec.name==='string','Bot 需要 name');
    createBot(spec.name,spec.params);
    return {name:spec.name,params:spec.params??{}};
  });
}
function game(specs,seed,rotation,mode,reds,trace=false){
  // Position in the initial lineup identifies a player, even for four copies
  // of the same policy. A Bot's random draws stay with it when seats rotate.
  const bots=seats.map(i=>{
    const j=(i+rotation)%4,b=specs[j];
    return createBot(b.name,b.params,(seed^Math.imul(j+1,0x9e3779b9))>>>0);
  });
  const opts={bots,seed,reds,trace};
  if(mode==='hand'){
    const h=playHand(opts);
    return {hands:[h],scores:h.scores,sticks:h.sticks};
  }
  return playMatch({...opts,mode});
}
function empty(){
  return {games:0,hands:0,carried:0,ends:{ron:0,tsumo:0,draw:0,abort:0,nagashi:0},
    players:seats.map(()=>({points:0,wins:0,tsumo:0,dealIn:0,riichi:0,open:0,kans:0,rank:0,first:0,last:0}))};
}
function add(stats,g,rotation){
  stats.games++;stats.hands+=g.hands.length;
  stats.carried+=(g.sticks||0)*1000;
  for(const h of g.hands)stats.ends[h.type]++;
  for(const i of seats){
    const s=stats.players[(i+rotation)%4];
    s.points+=g.scores[i]-25000;
    if(g.ranks){
      s.rank+=g.ranks[i];s.first+=Number(g.ranks[i]===1);s.last+=Number(g.ranks[i]===4);
    }
    for(const h of g.hands){
      s.wins+=Number(h.winners.includes(i));
      s.tsumo+=Number(h.type==='tsumo'&&h.winners[0]===i);
      s.dealIn+=Number(h.loser===i);
      s.riichi+=h.riichi[i];s.open+=Number(h.calls[i]>0);s.kans+=h.kans[i];
    }
  }
}
function summary(stats,specs){
  const {games,hands,carried,ends}=stats;
  check(stats.players.reduce((n,p)=>n+p.points,carried)===0,'统计点数不守恒');
  return {games,hands,carried,ends,players:stats.players.map((p,i)=>({
    ...specs[i],slot:i+1,net:p.points,avgPoints:round(p.points/games),adjusted:round((p.points+carried/4)/games),
    wins:p.wins,dealIns:p.dealIn,winRate:round(p.wins/hands),tsumoRate:round(p.tsumo/hands),
    dealInRate:round(p.dealIn/hands),riichiRate:round(p.riichi/hands),openRate:round(p.open/hands),kans:p.kans,
    ...(p.rank?{avgRank:round(p.rank/games),firstRate:round(p.first/games),lastRate:round(p.last/games)}:{})
  }))};
}
module.exports={roster,game,empty,add,summary};
