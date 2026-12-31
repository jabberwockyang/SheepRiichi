'use strict';
// Offline fitting only. Input matrices contain one row per target without
// accepted riichi. All versions use exactly the same train/dev/cal partitions.
const assert=require('node:assert/strict');
const {names,baseDim}=require('./features');
const {score,raw,sigmoid,logit}=require('./model');
const config=Object.freeze({
  priorCount:30,sdFloor:0.05,l2:Object.freeze([0.001,0.0001]),
  optimizer:'Adam',epochs:4,batch:1024,beta1:0.9,beta2:0.999,epsilon:1e-8,
  schedule:'cosine',lrStart:0.003,lrEnd:0.00003,blockRows:8,shuffleSeed:812773,
  selection:'minimum development Brier before calibration',
  calibration:'Platt scaling on calibration only',plattRidge:1e-8
});
const stride=names.length;
const versions=['B0','B1','B2'];
const bounded=p=>Math.min(1-1e-9,Math.max(1e-9,p));

function check({n,x,y,buckets}){
  assert(Number.isSafeInteger(n)&&n>0&&x instanceof Float32Array&&x.length>=n*stride);
  assert(y instanceof Uint8Array&&buckets instanceof Uint8Array&&y.length>=n&&buckets.length>=n);
  let count=0;
  for(let i=0;i<n;i++){if(y[i]>1)throw Error('形听标签不是二值');count+=y[i]}
  return count/n;
}

function baseline({n,y,buckets},rate){
  const prior=bounded(rate),counts=new Uint32Array(256),hits=new Uint32Array(256);
  let last=0;
  for(let i=0;i<n;i++){
    const b=buckets[i];
    counts[b]++;hits[b]+=y[i];last=Math.max(last,b);
  }
  const rates=Array.from({length:last+1},(_,b)=>counts[b]?
    (hits[b]+config.priorCount*prior)/(counts[b]+config.priorCount):prior);
  return {format:'RiverRead-v1',version:'B0',rates,prior,slope:1,shift:0};
}
function moments({x,n}){
  const mean=new Float64Array(stride),inv=new Float64Array(stride);
  for(let i=0;i<n*stride;i+=stride){
    for(let j=0;j<stride;j++){
      const value=x[i+j];
      mean[j]+=value;inv[j]+=value*value;
    }
  }
  for(let j=0;j<stride;j++){
    mean[j]/=n;
    const variance=Math.max(0,inv[j]/n-mean[j]*mean[j]);
    inv[j]=1/Math.max(config.sdFloor,Math.sqrt(variance));
    assert(Number.isFinite(mean[j])&&Number.isFinite(inv[j]),'非有限训练特征 '+names[j]);
  }
  return {mean,inv};
}

function loss(model,{n,x,y,buckets}){
  let sq=0,ll=0,sum=0;
  for(let i=0;i<n;i++){
    const p=score(model,x,buckets[i],i*stride);
    sum+=p;sq+=(p-y[i])**2;ll-=y[i]?Math.log(p):Math.log1p(-p);
  }
  return {brier:sq/n,logLoss:ll/n,mean:sum/n};
}

// Deterministic permutation shared across versions and regularization paths.
// Small contiguous blocks preserve locality in large Float32 matrices.
function batchOrder(n,epoch){
  let state=(config.shuffleSeed+epoch)>>>0;
  const order=new Uint32Array(Math.ceil(n/config.blockRows));
  for(let i=0;i<order.length;i++){
    state=(Math.imul(1664525,state)+1013904223)>>>0;
    const k=Math.floor((i+1)*state/4294967296);
    order[i]=order[k];order[k]=i*config.blockRows;
  }
  return order;
}

function optimize(train,stats,prior,version,lambda,checkpoint){
  const {mean,inv}=stats,{x,n,y}=train;
  const d=version==='B1'?baseDim:stride;
  const w=new Float64Array(d+1),a=new Float64Array(d+1),g=new Float64Array(d+1);
  const m=new Float64Array(d+1),v=new Float64Array(d+1);
  const {beta1,beta2,epsilon,batch,blockRows,epochs,lrEnd,lrStart}=config;
  const steps=epochs*Math.ceil(n/batch);
  let t=0;
  w[d]=logit(prior);
  // For z=b+sum(w*(x-mean)/sd), use a=w/sd and adjust the intercept.
  // Center gradients after reduction to avoid a second full matrix in RAM.
  function fold(){
    let bias=w[d];
    for(let j=0;j<d;j++){a[j]=w[j]*inv[j];bias-=mean[j]*a[j]}
    a[d]=bias;
  }
  fold();
  for(let epoch=1;epoch<=epochs;epoch++){
    const order=batchOrder(n,epoch);
    for(let start=0;start<order.length;start+=batch/blockRows){
      const end=Math.min(order.length,start+batch/blockRows);
      g.fill(0);
      let total=0,count=0;
      for(let index=start;index<end;index++){
        const stop=Math.min(n,order[index]+blockRows);
        for(let i=order[index];i<stop;i++){
          const offset=i*stride;
          let z=a[d];
          for(let j=0;j<d;j++)z+=a[j]*x[offset+j];
          const e=sigmoid(z)-y[i];
          for(let j=0;j<d;j++)g[j]+=e*x[offset+j];
          total+=e;count++;
        }
      }
      const lr=lrEnd+(lrStart-lrEnd)*0.5*(1+Math.cos(Math.PI*t/(steps-1)));
      t++;
      const c1=1/(1-beta1**t),c2=1/(1-beta2**t);
      for(let j=0;j<=d;j++){
        const grad=j===d?total/count:(g[j]-mean[j]*total)*inv[j]/count+lambda*w[j];
        m[j]=beta1*m[j]+(1-beta1)*grad;
        v[j]=beta2*v[j]+(1-beta2)*grad*grad;
        w[j]-=lr*(m[j]*c1)/(Math.sqrt(v[j]*c2)+epsilon);
      }
      fold();
    }
    checkpoint({format:'RiverRead-v1',version,lambda,epoch,names:names.slice(0,d),
      weights:Array.from(a.subarray(0,d)),intercept:a[d],slope:1,shift:0});
  }
  assert.equal(t,steps);
}

function fit(train,dev){
  const positiveRate=check(train);
  check(dev);
  const stats=moments(train);
  const models={},selection={nTrain:train.n,nDev:dev.n,positiveRate};
  for(const version of versions){
    const record=selection[version]={trials:[],chosen:null};
    function checkpoint(model){
      const metrics={lambda:model.lambda??null,epoch:model.epoch??null,...loss(model,dev)};
      record.trials.push(metrics);
      if(!record.chosen||metrics.brier<record.chosen.brier){
        record.chosen=metrics;models[version]=model;
      }
    }
    if(version==='B0')checkpoint(baseline(train,positiveRate));
    else for(const lambda of config.l2)
      optimize(train,stats,models.B0.prior,version,lambda,checkpoint);
  }
  return {models,selection};
}

// Fit intercept and slope against raw logits only. Weak regularization toward
// identity keeps the Hessian finite on tiny or separable fixture datasets.
function platt(z,y,rate){
  const n=z.length,r=config.plattRidge;
  let same=true;
  for(let i=1;i<n;i++)if(z[i]!==z[0]){same=false;break}
  if(same||rate===0||rate===1)return {slope:0,shift:logit(bounded(rate))};
  function objective(s,b){
    let sum=0;
    for(let i=0;i<n;i++){
      const t=s*z[i]+b;
      sum+=Math.max(0,t)-y[i]*t+Math.log1p(Math.exp(-Math.abs(t)));
    }
    return sum/n+0.5*r*((s-1)**2+b*b);
  }
  let slope=1,shift=0,best=objective(1,0);
  for(let k=0;k<30;k++){
    let gs=0,gb=0,hss=0,hsb=0,hbb=0;
    for(let i=0;i<n;i++){
      const p=sigmoid(slope*z[i]+shift),e=p-y[i],h=p*(1-p);
      gs+=e*z[i];gb+=e;hss+=h*z[i]*z[i];hsb+=h*z[i];hbb+=h;
    }
    gs+=r*n*(slope-1);gb+=r*n*shift;hss+=r*n;hbb+=r*n;
    const det=hss*hbb-hsb*hsb;
    if(det<=0||Math.max(Math.abs(gs),Math.abs(gb))<1e-10*n)break;
    const ds=(hbb*gs-hsb*gb)/det,db=(hss*gb-hsb*gs)/det;
    let moved=false;
    for(let step=1;step>=1/65536;step*=0.5){
      const s=slope-step*ds,b=shift-step*db,value=objective(s,b);
      if(value<best){
        slope=s;shift=b;best=value;moved=true;break;
      }
    }
    if(!moved)break;
  }
  return {slope,shift};
}

function calibrate(fitted,cal){
  const rate=check(cal),{x,y,buckets,n}=cal;
  const models={},diagnostics={},z=new Float64Array(n);
  for(const version of versions){
    const model=fitted[version];
    assert.equal(model.version,version);
    for(let i=0;i<n;i++)z[i]=raw(model,x,buckets[i],i*stride);
    const {slope,shift}=platt(z,y,rate);
    models[version]={...model,slope,shift};
    diagnostics[version]={n,rate,slope,intercept:shift,before:loss(model,cal),after:loss(models[version],cal)};
  }
  return {models,diagnostics};
}
module.exports={config,fit,calibrate};
