'use strict';
// Inference has no dependency on the referee, collection, training or results.
const {features,bucket,names,baseDim}=require('./features');
const sigmoid=z=>1/(1+Math.exp(-z));
const logit=p=>Math.log(p/(1-p));

function raw(model,x,b,offset=0){
  if(model.version==='B0')return logit(model.rates[b]??model.prior);
  // Training folds centering and scaling into these coefficients. Match
  // training's Float32 input, including when features() returns JS numbers.
  let z=model.intercept;
  const w=model.weights;
  for(let j=0;j<w.length;j++)z+=w[j]*Math.fround(x[offset+j]);
  return z;
}
function score(model,x,b,offset=0){
  const z=raw(model,x,b,offset);
  const p=sigmoid(model.slope*z+model.shift);
  if(!Number.isFinite(p))throw Error('无效的听牌预测');
  return Math.min(1-1e-9,Math.max(1e-9,p));
}

function predictor(model){
  const {version}=model;
  if(model.format!=='RiverRead-v1'||!['B0','B1','B2'].includes(version))
    throw Error('听牌模型版本不符');
  if(version!=='B0'){
    const width=version==='B1'?baseDim:names.length;
    if(model.weights.length!==width||model.names.length!==width||
       model.names.some((name,j)=>name!==names[j]))throw Error('听牌模型特征不符');
  }
  return function predict(view,actions){
    if(view.opponents.length!==3)throw Error('需要三家可见牌河');
    const rows=version==='B0'?null:features(view,actions);
    return view.opponents.map((o,j)=>({
      relative:j+1,version,
      probability:o.riichi?1:score(model,rows?.[j],bucket(view,o))
    }));
  };
}
module.exports={predictor,score,raw,sigmoid,logit};
