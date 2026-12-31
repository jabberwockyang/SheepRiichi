'use strict';
const fs=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {hashes,read,write,visit,digest,initialize}=require('./data');
const {features,names,bucket,baseDim}=require('./features');
const {config,fit,calibrate}=require('./fit');

function matrix(out,name){
  assert(['train','development','calibration'].includes(name));
  const {primary:n}=read(join(out,name,'summary.json')).summary;
  const x=new Float32Array(n*names.length),buckets=new Uint8Array(n),y=new Uint8Array(n);
  let i=0;
  visit(out,name,(v,a,mask)=>{
    const rows=features(v,a);
    for(let j=0;j<3;j++){
      const target=v.opponents[j];
      if(target.riichi)continue;
      x.set(rows[j],i*names.length);buckets[i]=bucket(v,target);
      y[i++]=(mask>>j)&1;
    }
  });
  assert.equal(i,n);
  console.error(name+' · '+n+' × '+names.length);
  return {x,buckets,y,n};
}
function train(out){
  const schema={study:initialize(out),config,baseDim,dimensions:names.length,
    code:hashes(['opponent/features.js','opponent/model.js','opponent/fit.js','opponent/train.js']),
    inputs:['train','development'].map(name=>read(join(out,name,'summary.json')).summary.content)};
  const path=join(out,'fit.json'),file=join(out,'models-raw.json');
  if(fs.existsSync(path)){
    const old=read(path);
    assert.deepEqual(schema,old.schema);
    assert.equal(digest(read(file)),old.rawHash);
    return;
  }
  assert(!fs.existsSync(join(out,'freeze.json')));
  const {models,selection}=fit(matrix(out,'train'),matrix(out,'development'));
  write(file,models);
  write(path,{schema,selection,rawHash:digest(models)});
  for(const name of ['B0','B1','B2'])console.log(name,selection[name].chosen);
}
function calibration(out){
  train(out);
  const file=join(out,'models.json'),path=join(out,'calibrate.json');
  const raw=read(join(out,'models-raw.json')),rawHash=digest(raw);
  const input=read(join(out,'calibration','summary.json')).summary.content;
  if(fs.existsSync(path)){
    const old=read(path);
    assert.deepEqual([rawHash,input,digest(read(file))],[old.rawHash,old.input,old.modelHash]);
    return;
  }
  assert(!fs.existsSync(join(out,'freeze.json')));
  const {models,diagnostics}=calibrate(raw,matrix(out,'calibration'));
  write(file,models);
  write(path,{input,rawHash,diagnostics,modelHash:digest(models)});
  console.log('独立校准完成',digest(models));
}
module.exports={train,calibration};
