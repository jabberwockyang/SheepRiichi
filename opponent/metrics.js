'use strict';
// Evaluation only. These accumulators have no access to features or policies.
const assert=require('node:assert/strict');
const models=['B0','B1','B2','shuffle'];
const pairs=[['B2','B1'],['B1','B0'],['shuffle','B2']];
const uint32=x=>Number.isInteger(x)&&x>=0&&x<2**32;

// Sort only four pairs of numeric vectors. All observations with exactly
// the same probability enter together, so no tie is broken by label order.
function averagePrecision(positives,negatives){
  if(!positives.length)return null;
  const pos=Float64Array.from(positives).sort(),neg=Float64Array.from(negatives).sort();
  let i=pos.length,j=neg.length,area=0;
  while(i){
    const score=pos[i-1],before=i;
    while(i&&pos[i-1]===score)i--;
    while(j&&neg[j-1]>=score)j--;
    const tp=pos.length-i,fp=neg.length-j;
    area+=(before-i)*tp/(tp+fp);
  }
  return area/pos.length;
}

class Score {
  constructor(detailed){
    this.loss=this.log=this.correct=this.sum=0;
    this.highN=this.highFP=this.lowN=this.lowFN=0;
    if(detailed){
      this.scores=[[],[]];
      this.bins=Array.from({length:10},()=>({n:0,positive:0,sum:0}));
    }
  }
  add(p,y){
    this.loss+=(p-y)**2;
    this.log-=Math.log(Math.max(y?p:1-p,1e-15));
    this.correct+=Number((p>=.5)===(y===1));
    this.sum+=p;
    if(p>=.8){this.highN++;this.highFP+=1-y}
    if(p<=.2){this.lowN++;this.lowFN+=y}
    if(this.bins){
      this.scores[y].push(p);
      const bin=this.bins[Math.min(9,Math.floor(10*p))];
      bin.n++;bin.positive+=y;bin.sum+=p;
    }
  }
  finish(n){
    const {highN,highFP,lowN,lowFN}=this;
    const result={brier:this.loss/n,logLoss:this.log/n,accuracy:this.correct/n,
      mean:this.sum/n,highN,highFP,lowN,lowFN};
    if(this.bins){
      result.prAuc=averagePrecision(this.scores[1],this.scores[0]);
      result.ece=this.bins.reduce((s,b)=>s+Math.abs(b.sum-b.positive),0)/n;
      result.bins=this.bins.map(({n,positive,sum},i)=>({lo:i/10,hi:(i+1)/10,n,positive,
        mean:n?sum/n:null,rate:n?positive/n:null}));
    }
    return result;
  }
}

class Population {
  constructor(detailed=false){
    this.n=this.positive=0;
    this.scores=models.map(()=>new Score(detailed));
  }
  add(probs,y){
    this.n++;this.positive+=y;
    for(let i=0;i<models.length;i++)this.scores[i].add(probs[models[i]],y);
  }
  finish(){
    const {n,positive}=this;
    const result={n,positive,rate:positive/n};
    models.forEach((k,i)=>{result[k]=this.scores[i].finish(n)});
    return result;
  }
}

function random(seed){
  // Mulberry32, independent of the referee and all training randomness.
  return ()=>{
    let x=seed=(seed+0x6d2b79f5)>>>0;
    x=Math.imul(x^x>>>15,x|1);
    x^=x+Math.imul(x^x>>>7,x|61);
    return ((x^x>>>14)>>>0)/4294967296;
  };
}
function quantile(sorted,p){
  const i=(sorted.length-1)*p,lo=Math.floor(i);
  return sorted[lo]+(sorted[Math.ceil(i)]-sorted[lo])*(i-lo);
}

// One unit is an entire starting seed across all seats, hands and targets.
// Recompute the denominator after each stratified draw. In particular,
// short and long matches do not receive the same weight per observation.
function bootstrap(groups,samples,seed){
  assert(Number.isSafeInteger(samples)&&samples>=2&&uint32(seed),'无效的引导次数或随机种子');
  const strata=new Map(),rng=random(seed);
  for(const group of groups){
    if(!strata.has(group.orderIndex))strata.set(group.orderIndex,[]);
    strata.get(group.orderIndex).push(group);
  }
  const draws=pairs.map(()=>new Float64Array(samples));
  const losses=(totals,g)=>{
    totals[0]+=g.B2-g.B1;
    totals[1]+=g.B1-g.B0;
    totals[2]+=g.shuffle-g.B2;
  };
  const actual=[0,0,0];
  let count=0;
  for(const g of groups){count+=g.n;losses(actual,g)}
  for(let b=0;b<samples;b++){
    const totals=[0,0,0];
    let n=0;
    for(const layer of strata.values()){
      for(let j=0;j<layer.length;j++){
        const g=layer[Math.floor(rng()*layer.length)];
        n+=g.n;
        losses(totals,g);
      }
    }
    assert(n>0,'引导样本不含未立直目标');
    for(let i=0;i<draws.length;i++)draws[i][b]=totals[i]/n;
  }
  const paired={};
  pairs.forEach(([a,b],i)=>{
    const sorted=draws[i].sort(),ci95=[quantile(sorted,.025),quantile(sorted,.975)];
    paired[a+'-'+b]={difference:actual[i]/count,ci95,degenerate:ci95[0]===ci95[1]};
  });
  return {paired,bootstrap:{samples,seed,groups:groups.length,strata:strata.size}};
}

function slice(map,key,probs,y){
  let population=map.get(key);
  if(!population){population=new Population();map.set(key,population)}
  population.add(probs,y);
}
class Metrics {
  constructor(){
    this.known=0;
    this.main=new Population(true);
    this.groups=new Map();
    this.slices={band:new Map(),calls:new Map(),dealer:new Map(),bot:new Map(),open:new Map()};
  }
  add({seed,orderIndex,band,calls,dealer,bot,riichi,y,probs}){
    assert(uint32(seed)&&uint32(orderIndex)&&typeof band==='string'&&typeof bot==='string');
    assert(Number.isInteger(calls)&&calls>=0&&calls<=4&&typeof dealer==='boolean');
    assert(typeof riichi==='boolean'&&(y===0||y===1));
    for(const name of models){
      const p=probs[name];
      assert(Number.isFinite(p)&&p>=0&&p<=1,'无效预测概率');
      if(riichi)assert(y===1&&p===1,'已接受立直的标签和规则预测都应为 1');
    }
    let g=this.groups.get(seed);
    if(!g){
      g={seed,orderIndex,n:0,positive:0,B0:0,B1:0,B2:0,shuffle:0};
      this.groups.set(seed,g);
    }
    assert(g.orderIndex===orderIndex,'整组种子不得跨阵容');
    if(riichi){this.known++;return}
    g.n++;g.positive+=y;
    for(const k of models)g[k]+=(probs[k]-y)**2;
    this.main.add(probs,y);
    const s=this.slices;
    slice(s.band,band,probs,y);
    slice(s.calls,calls,probs,y);
    slice(s.dealer,dealer?'dealer':'nondealer',probs,y);
    slice(s.bot,bot,probs,y);
    slice(s.open,calls?'open':'closed',probs,y);
  }
  finish({bootstrapSamples=2000,bootstrapRngSeed=90231}={}){
    assert(this.main.n>0,'没有未立直目标');
    const groups=[...this.groups.values()].sort((a,b)=>a.orderIndex-b.orderIndex||a.seed-b.seed);
    const slices={};
    for(const [k,map] of Object.entries(this.slices)){
      const rows=[...map].map(([value,p])=>[value,p.finish()]);
      assert(rows.reduce((n,[,p])=>n+p.n,0)===this.main.n);
      slices[k]=Object.fromEntries(rows);
    }
    const main=this.main.finish();
    assert(groups.reduce((n,g)=>n+g.n,0)===main.n);
    return {total:main.n+this.known,riichi:{n:this.known,positive:this.known,violations:0},
      main,slices,...bootstrap(groups,bootstrapSamples,bootstrapRngSeed),groups};
  }
}
module.exports={Metrics};
