'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {target,makeCandidate}=require('./policy');
const {explain}=require('./explain');
const {createBot}=require('../bots');
const {makeWall,playHand}=require('../referee');
const R=require('../riichi');
const eq=assert.deepEqual;
const A=createBot('tuned'),B=makeCandidate();
const discard=(tile,riichi=false)=>({type:'discard',tile,riichi});
const turn=(hand,props={})=>({
  ...R.normalize({hand,seat:2,round:2,remain:36,lastHand:true,
    scores:[30000,20100,27600,21300],...props}).idata,player:0,dealer:3,honba:0,sticks:1,safe:[]
});
const plain=turn('123456m22789p45s9m');
const options=['9m','2p','1m'].map(t=>discard(t));
options.push(discard('9m',true));
for(const delta of [-4100,0,100,2400,2900,3000,12000]){
  const v={...plain,scores:[27600+delta,20100,27600,21300]};
  eq(target(v),delta>0&&delta<3000);
  if(!target(v))assert.equal(A(v,options),B(v,options));
}
for(const props of [{player:3,seat:1},{dealer:2},{round:3},{lastHand:false},{round:1}]){
  const v={...plain,...props};
  assert(!target(v));assert.equal(A(v,options),B(v,options));
}
assert(target({...plain,player:2,seat:4,honba:3}));
assert(!target(plain,'east'));
assert.equal(makeCandidate('east')(plain,options),A(plain,options));
// Keep the original lastHand flag, which affects whether to declare riichi.
eq(A(plain,options),discard('9m'));eq(B(plain,options),discard('9m'));
eq(A({...plain,lastHand:false},options),discard('9m',true));
const response=turn('123456m22789p45s6s',{phase:'ron'});
const ron=[{type:'pass'},{type:'ron'}];
assert(!target(response));assert.equal(B(response,ron),ron[1]);
const win=[discard('6s'),{type:'tsumo'}];
assert.equal(B({...response,phase:'draw'},win),win[1]);
eq(explain(response,ron).rows,[]);
const locked=turn('123456m22789p45s0m',{locked:true});
const only=[discard('0m')];
assert.equal(B(locked,only),only[0]);
const red=turn('123405m22789p45s9m');
const redActions=[discard('5m'),discard('0m')];
const redResult=explain(red,redActions);
eq(redResult.rows.map(r=>r.lostDora),[0,1]);
assert.equal(redResult.b,redActions[0]);
const call=turn('123456m789p44s',{phase:'call',melds:['555z'],blocked:'1m4m'});
const legal=R.analyze(call).rows.map(r=>discard(r.tile));
assert(target(call));assert(legal.includes(B(call,legal)));
assert(explain(call,legal).rows.every(r=>!['1m','4m'].includes(r.tile)));
// Called-away discards still constrain ron, even when omitted from river.
const ex=turn('123m789p34567s11z7s',{safe:[],river:'9m8p',visible:'123s'});
ex.safe=['2s'];
const blocked=explain(ex,['3s','7s'].flatMap(t=>[discard(t),discard(t,true)]));
const furiten=blocked.rows.find(r=>r.tile==='7s');
assert(furiten.tenpai.furiten&&furiten.tenpai.values.length);
assert(furiten.tenpai.values.every(w=>!w.ron));
assert(furiten.tenpai.values.some(w=>w.tsumo));
assert(!furiten.A.riichi&&!furiten.B.riichi);
const threshold=redResult.thresholds[0];
eq([threshold.opponent,threshold.directRon,threshold.otherRon],['对家',800,1500]);
const tie=explain({...red,player:2,seat:4,honba:1},redActions).thresholds[0];
eq([tie.player,tie.directRon,tie.otherRon,tie.tsumoPlusLeaderShare],[0,400,1100,1000]);

// Change every concealed hand of the opponents and swap future draws without
// changing the current South 4 dealer's opening decision. Check the observed
// conditions again after mapping the same hand to a non-dealer seat.
function firstView(wall){
  let observed;
  const fallback=createBot('tsumogiri');
  const bots=[0,1,2,3].map(()=>(v,actions)=>{
    if(!observed)observed={v,actions};
    return fallback(v,actions);
  });
  playHand({wall,bots,round:2,dealer:3,lastHand:true});
  return observed;
}
const wall=makeWall(84);
const shuffled=wall.slice(0,39).reverse().concat(wall.slice(39,53),wall.slice(53,122).reverse(),wall.slice(122));
const visible=firstView(wall),other=firstView(shuffled);
eq(visible,other);
for(const {v,actions} of [visible,other]){
  const base={...v,seat:2,player:0,scores:plain.scores};
  const deny=new Proxy(base,{get(obj,key){
    assert(!['wall','replay','seed','hidden','result','ura','winner','future'].includes(key));
    return obj[key];
  }});
  assert(target(deny));
  eq(B(deny,actions),B({...visible.v,seat:2,player:0,scores:plain.scores},visible.actions));
}

// Check the scoring transcript on actual authorized views. No tuning or
// evaluation seeds are consumed by the tests.
let decisions=0;
for(let seed=100;seed<107;seed++){
  playHand({bots:[0,1,2,3].map(()=>(v,actions)=>{
    const result=explain(v,actions);
    assert.equal(result.a,A(v,actions));assert.equal(result.b,B(v,actions));
    assert(actions.includes(result.b));
    decisions++;
    return result.a;
  }),dealer:3,round:2,lastHand:true,scores:[25500,24500,25000,25000],seed});
}
if(process.env.LAB){
  const record=require(path.resolve(process.env.LAB,'WitchLab/pairs/91300033-trial.json'));
  const h=record.hands[10],rp=h.replay;
  let i=0,found=false;
  const bots=[0,1,2,3].map(()=>(v,actions)=>{
    if(i===39){
      assert(target(v));
      const x=explain(v,actions);
      eq([x.a.tile,x.b.tile],['6m','7p']);
      eq(x.rows.find(r=>r.tile==='6m').safe,['下家']);
      eq(x.rows.find(r=>r.tile==='7p').ukeire,42);
      assert.equal(makeCandidate('east')(v,actions),x.a);
      found=true;
    }
    return rp.decisions[i++].action;
  });
  eq(playHand({...rp.start,bots,trace:true}),h);
  assert(found);
}
console.log('S4 policy passed: boundaries, legality, hidden data, '+decisions+' scoring checks'+
  (process.env.LAB?', 91300033 (10,39) switch verified.':'. Set LAB to include the historical replay.'));
