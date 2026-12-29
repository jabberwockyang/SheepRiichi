/* Exercise the bundled offline page without a browser or external modules. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const R=require('./riichi');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
const html=read('小羊竞技场.html');
const scripts=Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g),m=>m[1]);
assert.equal(scripts.length,2);
assert.equal(scripts[1].trim(),read('arena-ui.js').trim());
for(const file of ['riichi.js','referee.js','match.js','tournament.js','bots.js','tiles.js','tuned.json'])
  assert(scripts[0].includes(read(file).trim()),'Rebuild stale '+file);
const elements={},$=id=>{assert(elements[id],'Missing '+id);return elements[id]};
class Element{
  constructor(id){this.id=id;this.children=[];this.dataset={}}
  setAttribute(k,v){this[k]=String(v)}
  removeAttribute(k){delete this[k]}
  set innerHTML(html){
    this.html=html;
    if(this.id==='log')this.children=Array.from(html.matchAll(/data-index="(\d+)"/g),m=>{
      const b=new Element();b.dataset.index=m[1];return b;
    });
  }
  get innerHTML(){return this.html}
  insertAdjacentHTML(_,html){
    const el=new Element(/id="(bot\d)"/.exec(html)[1]);
    el.value=/value="([^"]+)" selected/.exec(html)[1];elements[el.id]=el;
  }
}
const page=html.split('<script>')[0];
for(const m of page.matchAll(/ id="([^"]+)"([^>]*)>/g)){
  const el=elements[m[1]]=new Element(m[1]);
  el.value=/value="([^"]+)"/.exec(m[2])?.[1]||'';el.hidden=m[2].includes('hidden');
}
$('modes').children=Array.from(page.matchAll(/data-mode="(\w+)"/g),m=>{
  const el=new Element();el.dataset.mode=m[1];return el;
});
let tick,download;
const context=vm.createContext({
  window:{},document:{getElementById:$,createElement:()=>({click(){}})},
  URL:{createObjectURL:blob=>{download=blob;return 'blob:test'},revokeObjectURL(){}},Blob,
  setInterval:fn=>(tick=fn,1),clearInterval:()=>{tick=null},setTimeout:fn=>queueMicrotask(fn)
});
scripts.forEach(script=>vm.runInContext(script,context));
const click=id=>$(id).onclick();
const countTiles=()=>($('board').innerHTML.match(/class="tile[ "]/g)||[]).length;
async function test(){
  assert($('message').hidden,$('message').textContent);
  assert(!$('benchmark').hidden);
  assert($('effect').textContent.includes('+50.5'));
  const board=$('board').innerHTML;
  click('first');assert.equal(countTiles(),52);
  click('next');assert.equal(countTiles(),53);
  click('back');assert.equal(countTiles(),52);
  click('play');tick();assert.equal(countTiles(),53);click('play');assert.equal(tick,null);
  click('river');assert.equal(countTiles(),0);
  $('log').onclick({target:{closest:()=>$('log').children[2]}});
  assert.equal(countTiles(),1);
  click('river');click('last');assert.equal($('board').innerHTML,board);
  $('seed').value='-1';click('start');assert(!$('message').hidden);
  $('seed').value='2';$('modes').children[2].onclick();click('start');
  assert($('message').hidden,$('message').textContent);
  assert($('standings').innerHTML.includes('精算点'));
  const options=$('hands').innerHTML.match(/<option/g).length;
  assert(options>1);
  for(let j=0;j<options;j++){
    $('hands').value=String(j);$('hands').onchange();
    click('export');
    const hand=JSON.parse(await download.text());
    assert.deepEqual(require('./referee').replayHand(hand.replay),hand);
    const body=$('board').innerHTML;
    const shown=()=>$('board').innerHTML.split('<div class="player').slice(1)
      .map(row=>Array.from(row.matchAll(/title="([^"]+)"/g),m=>m[1]).sort());
    assert.deepEqual(shown(),hand.replay.end.map((p,i)=>{
      const faces=R.parse(p.hand).concat(p.melds.flatMap(m=>R.group(m).tiles));
      if(hand.type==='ron'&&hand.winners.includes(i))faces.push(hand.wins.find(w=>w.player===i).tile);
      return faces.map(R.label).sort();
    }));
    click('river');assert.deepEqual(shown(),hand.replay.end.map(p=>p.river.map(R.label).sort()));click('river');
    $('seek').value='0';$('seek').oninput();assert.equal(countTiles(),52);click('last');
    assert.equal($('board').innerHTML,body);
  }
  $('modes').children[1].onclick();click('start');assert($('title').textContent.includes('东风'));
  $('modes').children[0].onclick();$('bot0').value='random';
  click('batchToggle');assert(!$('batch').hidden);
  $('groups').value='2';
  const run=click('batchRun');click('cancel');await run;
  assert($('status').textContent.includes('已停止'));assert.equal($('totals').innerHTML,'');
  await click('batchRun');
  assert($('message').hidden,$('message').textContent);
  assert($('status').textContent.includes('8 场 · 8 局'));
  assert($('totals').innerHTML.includes('东 · 随机'));
  assert(!$('start').disabled);
  console.log('Arena UI passed: replay navigation, all formats, JSON export, four-seat rotation and cancellation.');
}
test().catch(e=>{console.error(e);process.exitCode=1});
