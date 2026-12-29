'use strict';

// Seats never move in the result arrays. Seat 0 is East in the first hand.
const START=25000, TARGET=30000, MAX_HANDS=128;
const UMA=[20,10,-10,-20];

// The first hand uses the supplied seed. Later walls depend on hand index,
// independent of bot RNG consumption and the number of draws in earlier hands.
function handSeed(seed,index){
  let x=Math.imul(index,0x9e3779b9);
  x=Math.imul(x^(x>>>16),0x85ebca6b);
  x=Math.imul(x^(x>>>13),0xc2b2ae35);
  return (seed^x^(x>>>16))>>>0;
}

function finish(seed,mode,reds,hands,reason){
  const last=hands.at(-1),scores=last.scores.slice();
  const order=[0,1,2,3].sort((a,b)=>scores[b]-scores[a]||a-b);
  const ranks=scores.map((_,seat)=>order.indexOf(seat)+1);
  // Unclaimed deposits are awarded only after deciding the winner.
  scores[order[0]]+=1000*last.sticks;
  const matchPoints=scores.map((score,i)=>{
    const oka=ranks[i]===1?4*(TARGET-START):0;
    return (score-TARGET+oka+1000*UMA[ranks[i]-1])/1000;
  });
  return {seed,mode,reds,scores,ranks,matchPoints,hands,reason};
}

function playMatch({bots,seed=1,mode='hanchan',reds=true,trace=false},runHand=require('./referee').playHand){
  if(!Array.isArray(bots)||bots.length!==4||![...bots].every(b=>typeof b==='function'))
    throw Error('比赛需要四位 Bot');
  if(mode!=='east'&&mode!=='hanchan')throw Error('mode 仅支持 east、hanchan');
  if(!Number.isInteger(seed)||seed<0||seed>0xffffffff)throw Error('seed 须为 32 位无符号整数');
  if(typeof reds!=='boolean'||typeof trace!=='boolean')throw Error('reds 和 trace 须为布尔值');

  const finalRound=mode==='east'?1:2,hands=[];
  let round=1,dealer=0,honba=0,sticks=0,scores=Array(4).fill(START);
  while(hands.length<MAX_HANDS){
    const lastHand=round>finalRound||(round===finalRound&&dealer===3);
    const currentSeed=handSeed(seed,hands.length);
    const result=runHand({bots,seed:currentSeed,round,dealer,honba,sticks,scores:scores.slice(),reds,trace,lastHand});
    hands.push(result);
    ({scores,sticks}=result);
    if(!Number.isInteger(sticks)||sticks<0||!Array.isArray(scores)||scores.length!==4||![...scores].every(Number.isInteger)||
       scores.reduce((sum,n)=>sum+n,sticks*1000)!==4*START)
      throw Error('单局结算异常，点数与供托不守恒。局种子 '+currentSeed);

    const abort=result.type==='abort';
    const draw=result.type==='draw'||result.type==='nagashi';
    const repeat=abort||(draw?result.tenpai:result.winners).includes(dealer);
    const best=Math.max(...scores);
    let reason;
    if(scores.some(n=>n<0))reason='bust';
    else if(lastHand&&!abort){
      // Dealer continuation takes priority even in overtime. A first-place
      // dealer reaching the target on a win or tenpai stops automatically.
      if(repeat){
        if(best>=TARGET&&scores.indexOf(best)===dealer)reason=draw?'dealerTenpai':'dealerWin';
      }else if(best>=TARGET)reason='target';
      else if(round>finalRound&&dealer===3)reason='limit';
    }
    if(reason)return finish(seed,mode,reds,hands,reason);

    honba=repeat||draw?honba+1:0;
    if(!repeat){
      dealer=(dealer+1)%4;
      if(!dealer)round++;
    }
  }
  throw Error('单场超过 '+MAX_HANDS+' 局，停止统计。比赛种子 '+seed);
}

module.exports={playMatch};
