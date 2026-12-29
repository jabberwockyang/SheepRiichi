'use strict';
const fs=require('node:fs'),path=require('node:path');
const load=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const write=(name,s)=>fs.writeFileSync(path.join(__dirname,name),s);
const html=load('page.in').replace('/*ENGINE*/',()=>load('riichi.js'))
  .replace('/*EXAMPLES*/',()=>load('examples.js')).replace('/*TILES*/',()=>load('tiles.js'))
  .replace('/*UI*/',()=>load('ui.js'));
write('小羊雀室.html',html);
fs.mkdirSync(path.join(__dirname,'examples'),{recursive:true});
require('./examples').forEach(({state},n)=>write('examples/'+String(n+1).padStart(2,'0')+'.json',JSON.stringify(state,null,2)+'\n'));

// Inline just the shared CommonJS modules. The browser never loads a worker,
// Node's command-line driver or a remote dependency.
const sources=['riichi','referee','match','bots','tournament'].map(name=>
  "modules['./"+name+"']=(function(module,require){\n"+load(name+'.js')+
  "\nreturn module.exports;\n})({exports:{}},require);"
);
const search=JSON.parse(load('results/search.json'));
const benchmark=require('node:util').isDeepStrictEqual(search.candidate,require('./tuned.json'))?
  {sets:search.validation.sets,entries:search.validation.entries,rivals:search.rivals}:null;
const bundle=`(function(){
'use strict';
const modules={'./tuned.json':${load('tuned.json')}};
function require(name){
  if(!Object.hasOwn(modules,name))throw Error('缺少内置模块 '+name);
  return modules[name];
}
${sources.join('\n')}
const R=require('./riichi');
${load('tiles.js')}
window.Arena={R,tile,tuned:require('./tuned.json'),benchmark:${JSON.stringify(benchmark)},...require('./bots'),...require('./referee'),
  ...require('./match'),...require('./tournament')};
})();`;
write('小羊竞技场.html',load('arena.in').replace('/*BUNDLE*/',()=>bundle).replace('/*UI*/',()=>load('arena-ui.js')));
