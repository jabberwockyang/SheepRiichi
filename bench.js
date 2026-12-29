/* Run with node bench.js. Synthetic exercises, no game client or network. */
const {performance}=require('node:perf_hooks');
const R=require('./riichi');
let seed=20261227;
const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const inputs=Array.from({length:500},(_,k)=>{
 const w=R.shuffle(R.fullSet(),rand);
 return {hand:w.slice(0,14),indicators:[w[14]],seat:1+k%4,remain:37,river:w.slice(15,23),opponents:[{river:w.slice(23,31),riichi:k%3===0},{river:w.slice(31,39)},{river:w.slice(39,47)}]};
});
const times=inputs.map(s=>{const t=performance.now();R.analyze(s);return performance.now()-t}).sort((a,b)=>a-b);
console.log({engine:R.VERSION,node:process.version,samples:times.length,unit:'ms',median:times[249].toFixed(2),p95:times[474].toFixed(2),max:times.at(-1).toFixed(2)});
