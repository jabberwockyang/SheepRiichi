'use strict';
// Runtime feature extraction. No table seed, policy, replay, labels or file IO.
// The unordered prefix uses only counts and sums of integer-valued attributes.
const {idx,code,dora,group}=require('../riichi');
const bands=Object.freeze(['56–70','42–55','28–41','14–27','0–13']);
const remainBand=remain=>Math.max(0,Math.min(4,Math.floor((69-remain)/14)));
const bucket=(view,o)=>4*remainBand(view.remain)+Math.min(o.calls,3);
const kinds=Array.from({length:34},(_,i)=>code(i));
const suits=['m','p','s','z'];
const columns=(prefix,keys)=>keys.map(x=>prefix+'.'+x);
const positions=['honor','middle','terminal'];
const names=[
  ...bands.flatMap(b=>columns('remain'+b+'.calls',[0,1,2,'3+'])),
  ...columns('own',kinds),...columns('seen',kinds),...columns('river',kinds),
  'progress','logDraws','progressOpen','progressThreat','endGame','honba','sticks',
  'dealer','lastHand','scoreGap','scoreLeader','scoreUnderTarget','scoreLow','otherRiichi',
  'otherMaxCalls','ownerCalls','calls','open','openThreat','riverLength','extraSafe',
  'ownerRed','seenRed','seenDora','riverDora','riverRed','riverYakuhai',
  'riverPairs','riverUnique','riverAdjacent','riverSafeVsRiichi',
  ...columns('riverShare',[...suits,'terminal','terminalOrHonor','middle','simple']),
  ...columns('meld',[...suits,'triplet','sequence','quad','concealedQuad','honor','yakuhai','dora','red','terminalOrHonor']),
  'openMiddle','openHonor','openTerminal','openRiverPairs','openRiverDora','openRiverSafe',
  'openDealer','openLogDraws','openRiverLength'
];
const baseDim=names.length;
for(let n=1;n<=3;n++){
  names.push(...columns('last'+n,['present',...suits,...Array.from({length:9},(_,i)=>'rank'+(i+1)),
    'red','dora','yakuhai','terminal','middle','seen','repeat','nearPrior','safeVsRiichi',
    'openMiddle','openHonor','openTerminal','openRepeat']));
}
names.push(...columns('firstHalfShare',suits),...columns('lastHalfShare',suits),
  ...columns('suitShift',suits),
  ...positions.flatMap(type=>columns(type,['present','firstPosition','lastPosition','meanPosition'])),
  'sameSuitSuffix','maxSameSuitRun','consecutiveSameSuit','consecutiveRepeat','consecutiveNear',
  'repeatInLastThree','nearInLastThree','middleInLastThree','honorInLastThree',
  'safeInLastThree','doraInLastThree','openNearInLastThree','openMiddleInLastThree');
Object.freeze(names);

const suit=i=>Math.floor(i/9);
const terminal=i=>i<27&&(i%9===0||i%9===8);
const middle=i=>i<27&&i%9>=2&&i%9<=6;
const yakuhai=(i,seat,round)=>i>=31||i===26+seat||i===26+round;
const counts=()=>new Uint8Array(34);
const near=(a,b)=>a<27&&suit(a)===suit(b)&&a!==b&&Math.abs(a-b)<=2;

// "seen" counts physical tiles exactly once. The other three players' sets
// are already in visible. Safe records include called-away tiles and may
// contain the same physical tile as a meld or another player's river.
function context(v){
  const own=counts(),seen=counts(),bonus=counts(),safe=counts();
  let ownRed=0,seenRed=0,riichi=0,ownerCalls=0;
  function add(tiles){
    for(const t of tiles){seen[idx(t)]++;seenRed+=+(t[0]==='0')}
  }
  for(const t of v.hand){own[idx(t)]++;ownRed+=+(t[0]==='0')}
  add(v.hand);add(v.river);add(v.visible);add(v.indicators);
  for(const t of v.indicators)bonus[dora(idx(t))]++;
  for(const m of v.melds){add(group(m).tiles);ownerCalls+=+(m[0]!=='!')}
  for(const o of v.opponents){
    add(o.river);
    if(o.riichi){
      riichi++;
      for(const t of o.river)safe[idx(t)]=1;
      for(const t of o.safe)safe[idx(t)]=1;
    }
  }
  let seenDora=seenRed;
  for(let i=0;i<34;i++)seenDora+=seen[i]*bonus[i];
  return {own,seen,bonus,safe,ownRed,seenRed,seenDora,riichi,ownerCalls};
}

function unordered(x,v,j,o,river,ctx,seat,open){
  const {own,seen,bonus,safe,ownRed,seenRed,seenDora,riichi,ownerCalls}=ctx;
  const key=bucket(v,o),progress=(70-v.remain)/70,logDraws=Math.log(71-v.remain);
  const score=v.scores[j+1],dealer=+(seat===1),threat=riichi-(+o.riichi);
  const otherCalls=Math.max(v.opponents[(j+1)%3].calls,v.opponents[(j+2)%3].calls);
  for(let i=0;i<20;i++)x.push(+(key===i));
  for(let i=0;i<34;i++)x.push(own[i]);
  for(let i=0;i<34;i++)x.push(seen[i]);
  const tiles=counts(),colors=[0,0,0,0];
  let red=0,value=0,edges=0,mid=0,duplicates=0,unique=0,adjacent=0,safeCount=0,doras=0;
  for(let k=0;k<river.length;k++){
    tiles[river[k]]++;
    red+=+(o.river[k][0]==='0');
  }
  for(let i=0;i<34;i++){
    const n=tiles[i];x.push(n);
    if(!n)continue;
    colors[suit(i)]+=n;
    edges+=terminal(i)?n:0;
    mid+=middle(i)?n:0;
    value+=yakuhai(i,seat,v.round)?n:0;
    doras+=bonus[i]*n;safeCount+=safe[i]*n;
    duplicates+=+(n>1);unique++;
    if(i<27&&i%9!==8&&tiles[i+1])adjacent++;
  }
  const len=river.length,den=len||1;
  x.push(progress,logDraws,progress*open,progress*threat,+(v.remain<4),v.honba,v.sticks,
    dealer,+v.lastHand,(score-v.scores[0])/10000,+(score===Math.max(...v.scores)),+(score<30000),+(score<1000),threat,
    otherCalls,ownerCalls,o.calls,open,open*threat,len,o.safe.length,
    ownRed,seenRed,seenDora,doras+red,red,value,duplicates,unique,adjacent,safeCount,
    colors[0]/den,colors[1]/den,colors[2]/den,colors[3]/den,edges/den,(edges+colors[3])/den,
    mid/den,(len-edges-colors[3])/den);
  const suitsInMelds=[0,0,0,0];
  let pon=0,chi=0,kan=0,concealed=0,honor=0,yaku=0,doraCount=0,reds=0,outside=0;
  for(const m of o.melds){
    const g=group(m);
    suitsInMelds[suit(g.i)]++;
    pon+=+(g.kind==='trip');chi+=+(g.kind==='seq');kan+=+(g.kind==='kan');
    concealed+=+(!g.open);honor+=+(g.i>=27);yaku+=+yakuhai(g.i,seat,v.round);
    for(const t of g.tiles){
      const i=idx(t);
      doraCount+=bonus[i];reds+=+(t[0]==='0');outside+=+(i>=27||terminal(i));
    }
  }
  x.push(...suitsInMelds,pon,chi,kan,concealed,honor,yaku,doraCount+reds,reds,outside,
    open*mid,open*colors[3],open*edges,open*duplicates,open*(doras+red),open*safeCount,
    open*dealer,open*logDraws,open*len);
}

// Sequence is strictly the currently retained river of this opponent.
// Safety means safe against the current riichi river(s), not necessarily
// safe at the time of the original discard. No draw source is inferred.
function ordered(x,v,o,river,{seen,safe,bonus},seat,open){
  const n=river.length;
  let lastRepeat=0,lastNear=0,lastMiddle=0,lastHonor=0,lastSafe=0,lastDora=0;
  for(let k=n-1;k>=n-3;k--){
    if(k<0){for(let i=0;i<27;i++)x.push(0);continue}
    const t=river[k],s=suit(t),red=+(o.river[k][0]==='0');
    const rank=t<27?t%9+1:t-26;
    let repeat=0,related=0;
    for(let h=0;h<k;h++){
      if(river[h]===t)repeat=1;
      if(near(t,river[h]))related=1;
    }
    x.push(1);
    for(let a=0;a<4;a++)x.push(+(s===a));
    for(let a=1;a<=9;a++)x.push(+(rank===a));
    x.push(red,bonus[t]+red,+yakuhai(t,seat,v.round),+terminal(t),+middle(t),seen[t],repeat,related,safe[t],
      open*middle(t),open*(s===3),open*terminal(t),open*repeat);
    lastRepeat+=repeat;lastNear+=related;lastMiddle+=+middle(t);lastHonor+=+(s===3);
    lastSafe+=safe[t];lastDora+=bonus[t]+red;
  }
  const early=[0,0,0,0],late=[0,0,0,0],split=Math.floor(n/2);
  const first=[0,0,0],last=[0,0,0],sum=[0,0,0],count=[0,0,0];
  let run=0,longest=0,consecutive=0,pairs=0,neighbors=0;
  for(let k=0;k<n;k++){
    const t=river[k],s=suit(t);
    (k<split?early:late)[s]++;
    const type=s===3?0:middle(t)?1:terminal(t)?2:-1;
    if(type!==-1){
      if(!count[type])first[type]=k+1;
      last[type]=k+1;
      count[type]++;sum[type]+=k+1;
    }
    const sameSuit=k>0&&s!==3&&s===suit(river[k-1]);
    run=s===3?0:sameSuit?run+1:1;
    longest=Math.max(longest,run);
    consecutive+=+sameSuit;
    if(k){pairs+=+(t===river[k-1]);neighbors+=+near(t,river[k-1])}
  }
  for(let s=0;s<4;s++)x.push(early[s]/(split||1));
  for(let s=0;s<4;s++)x.push(late[s]/(n-split||1));
  for(let s=0;s<4;s++)x.push(late[s]/(n-split||1)-early[s]/(split||1));
  for(let i=0;i<3;i++)x.push(+(count[i]>0),first[i]/(n||1),last[i]/(n||1),sum[i]/(n*count[i]||1));
  x.push(run,longest,consecutive,pairs,neighbors,lastRepeat,lastNear,lastMiddle,lastHonor,lastSafe,lastDora,
    open*lastNear,open*lastMiddle);
}

function features(view,actions){
  // Keep the public two-argument API. Eligibility is checked by the sampler,
  // the discard action order and any selected action are never features.
  const ctx=context(view);
  return view.opponents.map((o,j)=>{
    const seat=1+(view.player+j+1-view.dealer+4)%4,open=+(o.calls>0);
    const x=[],river=o.river.map(idx);
    unordered(x,view,j,o,river,ctx,seat,open);
    if(x.length!==baseDim)throw Error('B1 feature schema mismatch');
    ordered(x,view,o,river,ctx,seat,open);
    if(x.length!==names.length)throw Error('B2 feature schema mismatch');
    return x;
  });
}
module.exports={features,names,baseDim,bucket,remainBand,bands};
