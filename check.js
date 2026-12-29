// Run from any directory after building both standalone pages with node build.js.
'use strict';
const {spawnSync}=require('node:child_process');
const path=require('node:path');
for(const suite of ['test','engine-test','view-test','referee-test','kan-test',
  'match-test','bots-test','arena-test','arena-view-test']){
  const child=spawnSync(process.execPath,[path.join(__dirname,suite+'.js')],{stdio:'inherit'});
  if(child.error)throw child.error;
  if(child.status!==0)process.exit(child.status??1);
}
console.log('All nine suites passed.');
