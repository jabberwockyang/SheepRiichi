'use strict';
const assert=require('node:assert/strict');
const {playMatch}=require('./match');
const bots=Array(4).fill(()=>{throw Error('脚本测试不应调用 Bot')});
const eq=assert.deepStrictEqual;

// Supply already settled hands to isolate progression from wall and bot luck.
function scripted(script,options={}){
  const starts=[];
  const game=playMatch({bots,mode:'east',...options},s=>{
    const next=script[starts.length];
    assert(next,'unexpected extra hand');
    starts.push(s);
    return {type:'draw',winners:[],tenpai:[],scores:s.scores,sticks:s.sticks,...next};
  });
  eq(game.hands.length,script.length);
  eq(game.scores.reduce((n,x)=>n+x),100000);
  eq(game.matchPoints.reduce((n,x)=>n+Math.round(x*10),0),0);
  return {...game,starts};
}

const pass={},east4=[pass,pass,pass];
{
  const game=scripted([
    {type:'abort',sticks:4,scores:[24000,24000,24000,24000]},
    {type:'ron',winners:[1,0],sticks:0,scores:[26000,31000,19000,24000]},
    {tenpai:[0]},pass,
    {type:'tsumo',winners:[2],scores:[24000,29000,31000,16000]},
    {type:'nagashi',winners:[2],tenpai:[0]},
    pass
  ],{reds:false,trace:true});
  eq(game.starts.map(s=>[s.dealer,s.honba,s.sticks]),[
    [0,0,0],[0,1,4],[0,2,0],[0,3,0],[1,4,0],[2,0,0],[3,1,0]
  ]);
  eq(game.starts[1].scores,[24000,24000,24000,24000]);
  assert(game.starts.every(s=>!s.reds&&s.trace&&s.bots===bots));
  eq(game.reason,'target');
  eq(game.ranks,[3,2,1,4]);
  eq(game.matchPoints,[-16,9,41,-34]);
}
{
  // No one crosses the threshold until after a dealer repeat in overtime.
  const game=scripted([
    ...east4,{type:'tsumo',winners:[3],scores:[24000,24000,24000,28000]},
    pass,{type:'nagashi',tenpai:[0],winners:[3],scores:[20000,22000,22000,36000]},pass
  ]);
  eq(game.starts.map(s=>[s.round,s.dealer]),[[1,0],[1,1],[1,2],[1,3],[1,3],[2,0],[2,0]]);
  eq(game.starts.map(s=>s.lastHand),[false,false,false,true,true,true,true]);
  eq(game.reason,'target');
}
{
  const scores=[22000,24000,24000,30000];
  const win=scripted([...east4,{type:'ron',winners:[3],scores}]);
  eq(win.reason,'dealerWin');
  const draw=scripted([...east4,{type:'abort',scores},{tenpai:[3]}]);
  eq(draw.reason,'dealerTenpai');
  const tie=scripted([...east4,{type:'ron',winners:[0,3],scores:[30000,20000,20000,30000]},pass]);
  eq(tie.reason,'target');
  eq(tie.ranks,[1,3,4,2]);
}
{
  // Deposits are excluded from the target check and awarded once, on exit.
  const game=scripted([...east4,{scores:[20000,20000,29000,29000],sticks:2},...east4,pass]);
  eq(game.reason,'limit');
  eq(game.ranks,[3,4,1,2]);
  eq(game.scores,[20000,20000,31000,29000]);
  eq(game.hands.at(-1).scores,[20000,20000,29000,29000]);
  eq(game.hands.at(-1).sticks,2);
}
{
  const game=scripted([
    {type:'ron',winners:[1],scores:[0,50000,25000,25000]},
    {type:'tsumo',winners:[1],scores:[-500,51500,24500,24500]}
  ],{mode:'hanchan'});
  eq(game.reason,'bust');
  eq(game.scores[0],-500);
}
{
  // A full hanchan reaches West 4. The dealer may still repeat there.
  const script=[...Array(11).fill(pass),{tenpai:[3]},pass];
  const game=scripted(script,{mode:'hanchan',seed:0xffffffff});
  eq(game.reason,'limit');
  eq(game.starts.findIndex(s=>s.lastHand),7);
  eq(game.starts.at(-1).round,3);
  eq(game.starts.at(-1).dealer,3);
  const seeds=game.starts.map(s=>s.seed);
  eq(seeds[0],0xffffffff);
  eq(new Set(seeds).size,seeds.length);
  eq(scripted(script,{mode:'hanchan',seed:0xffffffff,bots:bots.slice()}).starts.map(s=>s.seed),seeds);
  eq(scripted(Array(8).fill(pass),{seed:0xffffffff}).starts.map(s=>s.seed),seeds.slice(0,8));
}
for(const bad of [{mode:'south'},{bots:Array(4)},{bots:bots.slice(1)},{seed:-1},{seed:2**32},{reds:0},{trace:1}]){
  assert.throws(()=>playMatch({bots,...bad},()=>assert.fail('invalid options reached the referee')),/mode|Bot|seed|布尔/);
}
assert.throws(()=>scripted([{sticks:1}]),/不守恒/);
assert.throws(()=>playMatch({bots},s=>({type:'abort',scores:s.scores,sticks:0})),/128/);

// Real hands with deterministic players. Replaying only the current wall and
// starting balances must be sufficient, without replaying preceding hands.
{
  const {playHand}=require('./referee');
  const auto=(view,actions)=>actions.find(a=>['tsumo','ron','pass'].includes(a.type))||
    actions.find(a=>a.type==='discard'&&!a.riichi&&a.tile===view.hand.at(-1));
  const opts={bots:Array(4).fill(auto),mode:'hanchan',seed:0,trace:true};
  const game=playMatch(opts);
  eq(playMatch(opts),game);
  for(const [i,hand] of game.hands.entries()){
    const {start}=hand.replay;
    eq(start.scores,i===0?Array(4).fill(25000):game.hands[i-1].scores);
    eq(start.sticks,i===0?0:game.hands[i-1].sticks);
    eq(playHand({...start,bots:opts.bots,trace:true}),hand);
  }
}
console.log('Match progression passed: repeats, draws, deposits, overtime, tie order, bust, seed replay and settlement.');
