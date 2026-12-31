'use strict';
// No arguments exercises synthetic weights. Passing models.json re-runs
// exactly these checks with the frozen fitted models. Never use a non-pilot
// split to test observation callbacks.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {predictor}=require('./model');
const {names,baseDim}=require('./features');
const {playHand,makeWall}=require('../referee');
const {createBot}=require('../bots');
const R=require('../riichi');
const {simulate,eligible,plan,seating,split}=require('./data');
const eq=assert.deepEqual;
const versions=['B0','B1','B2'];
function synthetic(version){
  const common={version,format:'RiverRead-v1',slope:1,shift:0};
  if(version==='B0')return {...common,prior:.18,rates:Array.from({length:20},(_,i)=>(i+1)/24)};
  const keys=names.slice(0,version==='B1'?baseDim:names.length);
  return {...common,intercept:-1,names:keys,weights:keys.map((_,i)=>Math.cos(i)/30)};
}
const source=process.argv[2]?JSON.parse(readFileSync(process.argv[2],'utf8')):null;
const predictors=versions.map(version=>{
  const model=source?source[version]:synthetic(version);
  eq(model.version,version);
  return predictor(model);
});

// No module in the inference dependency tree may import offline data,
// the referee, fixture files, or its answer-generation hooks.
function checkImports(module,seen=new Set()){
  if(seen.has(module))return;
  seen.add(module);
  assert(['./model','./features','../riichi'].some(f=>require.resolve(f)===module.filename),
    'unexpected predictor dependency '+module.filename);
  for(const child of module.children)checkImports(child,seen);
}
checkImports(require.cache[require.resolve('./model')]);

const viewKeys=new Set(('player dealer round seat honba sticks lastHand scores remain reds hand melds river safe '+
  'indicators visible opponents phase from declaringRiichi blocked locked ippatsu temporary riichiPass rinshan '+
  'haitei chankan doubleRiichi').split(' '));
const opponentKeys=new Set(['river','safe','riichi','calls','melds']);
const actionKeys=new Set(['type','tile','tiles','riichi','blocked']);
function predict(v,actions){
  assert(eligible(v,actions));
  assert(Object.keys(v).every(k=>viewKeys.has(k)));
  assert(v.opponents.length===3&&v.opponents.every(o=>Object.keys(o).every(k=>opponentKeys.has(k))));
  assert(actions.every(a=>Object.keys(a).every(k=>actionKeys.has(k))));
  return predictors.map((fn,i)=>{
    const out=fn(v,actions);
    eq(out.length,3);
    out.forEach(({relative,version,probability},j)=>{
      eq(relative,j+1);eq(version,versions[i]);
      assert(probability>=0&&probability<=1);
      if(v.opponents[j].riichi)eq(probability,1);
    });
    return out;
  });
}

// Four legal starts per seat. Only the opponents' concealed tiles and
// the unseen future live wall change. Keep the initial draw and dora fixed.
function opening(hero,ready){
  const free=makeWall(529),wall=Array(136);
  function place(offset,str){
    for(const t of R.parse(str)){
      const at=free.indexOf(t);
      assert(at>=0&&wall[offset]===undefined);
      wall[offset++]=free.splice(at,1)[0];
    }
  }
  const hands=['1469m137p248s123z','123456m22789p45s','147m147p147s2467z','258m258p258s1356z'];
  if(!ready)hands[1]='12346m22789p45s4z';
  else [hands[1],hands[ready]]=[hands[ready],hands[1]];
  hands.forEach((h,k)=>place(13*((hero+k)%4),h));
  place(52,'9p');place(126,'9s');
  for(let i=0;i<wall.length;i++)if(!wall[i])wall[i]=free.pop();
  if(!ready)wall.splice(53,69,...wall.slice(53,122).reverse());
  let mask,point;
  const bots=[0,1,2,3].map(i=>{
    const bot=createBot('tsumogiri');
    return (v,actions)=>{
      if(i===hero&&!point){
        assert(v.remain===69&&v.phase==='draw');
        assert(Number.isInteger(mask));
        point={v,actions,probabilities:predict(v,actions)};
      }
      return bot(v,actions);
    };
  });
  playHand({dealer:hero,bots,wall},{seat:hero,audit:true,label(value){if(!point)mask=value}});
  assert(point);
  eq(mask,ready?1<<(ready-1):0);
  return point;
}
for(let hero=0;hero<4;hero++){
  const blind=opening(hero,0);
  for(const ready of [1,2,3])eq(opening(hero,ready),blind);
}

// Replay the old hand in strict order. Run public prediction at (8,55)
// before inspecting the next callback for the independent 6p answer.
function sixPin(){
  const g=require('../results/S4-lead-v2/exploreAB/cases/152000213-r2/A.json');
  const hand=g.hands[8],rp=hand.replay;
  let pos=0,pending,point,blind,sawRon=false;
  const bots=[0,1,2,3].map(i=>(v,actions)=>{
    const j=pos++;
    eq(i,v.player);
    const sampled=i===2&&eligible(v,actions);
    eq(pending!==undefined,sampled);
    if(j===55){
      assert(sampled);
      eq([v.remain,v.player,v.round,v.dealer,v.scores[0]],[25,2,2,3,30700]);
      eq(v.opponents[2].melds,['333z','6666z','789m']);
      assert(!v.opponents[2].riichi);
      point={view:v,actions};
      blind=predict(v,actions);
      assert(pending&4);
      eq(rp.decisions[j].action,{type:'discard',tile:'6p',riichi:false});
    }
    if(j===56){
      assert(blind);
      eq([i,v.phase,v.from,v.hand.at(-1)],[1,'ron',2,'6p']);
      const hand=v.hand.slice(0,-1),groups=v.melds.map(R.group),fixed=R.count(groups.flatMap(g=>g.tiles));
      eq(R.pack(hand.slice().sort(R.cmp)),'6p678s');
      eq(R.waitsOf(R.count(hand),{groups,fixed}).map(R.code),['6p']);
      assert(actions.some(a=>a.type==='ron'));
      eq(rp.decisions[j].action.type,'ron');
      sawRon=true;
    }
    pending=undefined;
    eq(rp.decisions[j].player,i);
    return rp.decisions[j].action;
  });
  const restored=playHand({...rp.start,bots,trace:true},{seat:2,audit:true,label(mask){
    eq(pending,undefined);pending=mask;
  }});
  eq(pos,rp.decisions.length);eq(restored,hand);assert(sawRon);
  eq(hand.delta[2],-3200);
  eq(predict(point.view,point.actions),blind);
  return blind.map(rows=>rows[2].probability);
}
const casePredictions=sixPin();
console.log((source?'Fitted':'Synthetic')+' isolation passed: 16 constructed starts; 6p fixture at (8,55), '+
  'ron at (8,56). Blind upstream probabilities B0/B1/B2 '+JSON.stringify(casePredictions));

// Each observer callback has exactly one independent truth callback.
// Predictions are computed before inspecting the mask and never returned
// to any of the four bots. Compare the entire match including trace.
const pilot=split('fixturePilot');
eq([pilot.groups,pilot.matches,plan.orders,plan.rotations],[60,240,60,[0,1,2,3]]);
let games=0,hands=0,decisions=0,riichi=0,calls=0;
for(let k=0;k<plan.orders;k++)for(const r of plan.rotations){
  const seed=pilot.seed0+k,{hero,lineup}=seating(k,r);
  eq(hero,(4-r)%4);eq(lineup[hero],'tuned');
  const plain=simulate(seed,k,r,{trace:true});
  let pending,observed=0,labels=0;
  const active=simulate(seed,k,r,{
    trace:true,audit:true,
    truth(mask){
      eq(pending,undefined);
      assert(Number.isInteger(mask)&&mask>=0&&mask<8);
      pending=mask;labels++;
    },
    observe(v,actions,i,j){
      eq(v.player,hero);
      predict(v,actions);
      assert(pending!==undefined);
      eq(plain.result.hands[i].replay.decisions[j].player,hero);
      for(let q=0;q<3;q++)if(v.opponents[q].riichi){
        assert(pending&(1<<q));riichi++;
      }
      calls+=+(v.phase==='call');
      pending=undefined;observed++;
    }
  });
  eq(pending,undefined);eq(observed,labels);assert(observed>0);
  eq(active,plain,'observer changed pilot trace at group '+k+' rotation '+r);
  games++;hands+=plain.result.hands.length;decisions+=observed;
}
eq(games,pilot.matches);assert(riichi>0&&calls>0);
console.log('Pilot equality passed: '+games+' matches, '+hands+' hands, '+decisions+' prediction points ('+
  calls+' after calls), '+(decisions*3)+' labels, '+riichi+' accepted riichi; all decisions, replays, results and ranks identical.');
