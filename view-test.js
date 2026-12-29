/* Pure view-model smoke tests using local in-memory stubs. No browser,
   no client access or external calls, no layout or clipboard assumptions. */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const path=require('node:path'),load=p=>fs.readFileSync(path.join(__dirname,p),'utf8');
const html=load('小羊雀室.html');
const scripts=Array.from(html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g),m=>m[1]);
assert.equal(scripts.length,4);
for(const [i,f] of ['riichi.js','examples.js','tiles.js','ui.js'].entries())assert.equal(scripts[i].trim(),load(f).trim());
const handlers={},els=new Map();
function register(s){
 for(const m of s.matchAll(/\bid="([^"]+)"/g)){
   const id=m[1];
   let h='';
   els.set(id,{id,value:'',disabled:false,checked:false,textContent:'',classList:{toggle(){}},addEventListener(){},querySelectorAll(){return []},
    set innerHTML(s){h=s;register(s)},get innerHTML(){return h},
    close(){this.open=false},showModal(){this.open=true}});
 }
}
register(html.split('<script')[0]);
const el=id=>{assert(els.has(id),'Missing '+id);return els.get(id)};
let timers=[];
const context=vm.createContext({document:{getElementById:el,addEventListener:(k,f)=>handlers[k]=f,querySelectorAll:()=>[]},console,setTimeout:f=>{timers.push(f)},clearTimeout:()=>{}});
scripts.forEach(s=>vm.runInContext(s,context));
const get=s=>vm.runInContext(s,context);
const run=dataset=>{
 const button={dataset,closest:()=>null};
 handlers.click({target:{closest:()=>button}});
 assert(!el('toast').textContent,el('toast').textContent);
};
const act=k=>run({do:k});
assert(el('bottom').innerHTML.includes('切三索'));
run({slot:'14'});assert(el('panels').innerHTML.includes('切七索之后'));assert(el('panels').innerHTML.includes('所有待牌都不能荣和'));
act('confirm');assert.equal(get('receipt.performed.slot'),14);
act('undo');assert.equal(get('receipt'),null);
act('best');act('confirm');act('next');assert.equal(get('historyStack.length'),1);act('blind');
act('blind');assert(!get('shown'));run({slot:'14'});act('reveal');assert.equal(get('guessed'),14);
act('agent');act('sample');const cmd=el('payload').value;act('apply');assert.equal(get('receipt.performed.tile'),'3s');act('undo');
el('cases').value='1';el('cases').onchange();el('payload').value=cmd;act('apply');assert(el('verify').textContent.includes('拒绝'));assert.equal(get('receipt'),null);act('human');
for(let i=0;i<8;i++){
 el('cases').value=String(i);el('cases').onchange();
 const id=get('A.id');
 act('edit');act('generate');act('load');act('submit');assert.equal(id,get('A.id'));
 if(get('A.rows.length')){act('more');act('simulate');timers.splice(0).forEach(t=>t());assert.equal(get('sim.trials'),200)}
 act('agent');act('runPacket');assert(get('receipt.performed.action===A.decision.action'));act('undo');act('human');
}
act('random');act('edit');act('clean');
for(const t of get("R.parse('123456m22789p45s6s')"))run({tile:t});
act('submit');assert.equal(get('A.decision.action'),'tsumo');
console.log('Offline view logic passed: all 8 round trips, both executors, rejection, undo, next draw, simulation, blind pick, keypad.');
