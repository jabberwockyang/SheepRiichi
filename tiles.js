'use strict';
const ink='#172e3e',red='#c83325',jade='#087055',blue='#20568d';
const txt=(x,y,sz,t,c)=>'<text text-anchor="middle" x="'+x+'" y="'+y+'" font-size="'+sz+'" font-family="Kaiti SC,STKaiti,KaiTi,Songti SC,Noto Serif CJK SC,serif" font-weight="900" fill="'+c+'" stroke="'+c+'" stroke-width=".55">'+t+'</text>';
function pip(x,y,r,c){
 return '<g transform="translate('+x+' '+y+')"><circle r="'+r+'" fill="'+c+'"/><circle r="'+(r*.66)+'" fill="none" stroke="#fffdfa" stroke-width="'+(r*.14)+'"/><circle r="'+(r*.24)+'" fill="#fffaf1"/></g>';
}
function stick(x,y,w,h,c,a=0){
 return '<g transform="translate('+x+' '+y+') rotate('+a+')"><rect x="'+(-w*.38)+'" y="'+(-h*.5)+'" width="'+(w*.76)+'" height="'+h+'" rx="2" fill="'+c+'"/>'+[-.4,0,.4].map(v=>'<rect x="'+(-w*.5)+'" y="'+(h*v-1.8)+'" width="'+w+'" height="3.6" rx="1.3" fill="'+c+'"/><path d="M'+(-w*.25)+' '+(h*v+2)+'h'+(w*.5)+'" stroke="white" stroke-width=".9"/>').join('')+'</g>';
}
const memoTiles={};
function tile(t){
 if(memoTiles[t])return memoTiles[t];
 const n=Number(t[0])||5,isRed=t[0]==='0',s=t[1];let body='';
 if(s==='m')body=txt(30,35,32,'一二三四五六七八九'[n-1],isRed?red:ink)+txt(30,70,33,'萬',red);
 if(s==='z')body=n===5?'<rect x="10" y="10" width="40" height="60" rx="3" fill="none" stroke="'+blue+'" stroke-width="4"/><rect x="14" y="14" width="32" height="52" fill="none" stroke="'+blue+'" stroke-width="1"/>':txt(30,56,43,'東南西北白發中'[n-1],n===6?jade:n===7?red:ink);
 if(s==='p'){
   if(n===1)body=pip(30,40,23,blue)+pip(30,40,12,jade)+pip(30,40,6,red);
   if(n===2)body=pip(30,22,13,jade)+pip(30,58,13,blue);
   if(n===3)body=pip(16,17,11,blue)+pip(30,40,11,red)+pip(44,63,11,jade);
   if(n===4||n===5){for(const x of [16,44])for(const y of [17,63])body+=pip(x,y,10.8,isRed?red:y===17?blue:jade);if(n===5)body+=pip(30,40,11,red)}
   if(n===6)for(const x of [17,43])for(const y of [16,40,64])body+=pip(x,y,10.5,y===16?jade:red);
   if(n===7){for(let j=0;j<3;j++)body+=pip(13+17*j,12+10*j,8,jade);for(let x of [18,42])for(let y of [48,67])body+=pip(x,y,8.5,red)}
   if(n===8)for(const x of [18,42])for(let y=13;y<=67;y+=18)body+=pip(x,y,8.4,blue);
   if(n===9)for(const x of [13,30,47])for(const y of [17,40,63])body+=pip(x,y,7.6,y<25?jade:y<45?red:blue);
 }
 if(s==='s'){
   if(n===1)body='<path fill="'+jade+'" d="M15 72Q3 37 32 25Q35 6 45 13Q51 18 40 27Q52 50 29 57L24 71L20 56Z"/><path d="M13 52Q18 24 35 37Q29 46 13 52Z" fill="'+blue+'" stroke="#fcf4e1" stroke-width="2"/><path d="M33 55l10 10m-18-6 4 9M38 12l-3-6m6 6 3-6m2 11 8 3-8 2" fill="none" stroke="'+red+'" stroke-width="3"/><circle cx="41" cy="18" r="2" fill="white"/>';
   if(n===2)body=stick(30,22,14,29,jade)+stick(30,58,14,29,jade);
   if(n===3)body=stick(30,22,12,27,blue)+stick(17,57,12,27,jade)+stick(43,57,12,27,jade);
   if(n===4||n===5){for(const x of [14,46])for(const y of [21,59])body+=stick(x,y,11,28,isRed?red:jade);if(n===5)body+=stick(30,40,11,27,red)}
   if(n===6)for(const x of [14,30,46])for(const y of [21,59])body+=stick(x,y,10,29,x===30?blue:jade);
   if(n===7){body=stick(30,16,10,20,red);for(const x of [14,30,46])for(const y of [39,63])body+=stick(x,y,10,20,jade)}
   if(n===8)for(const x of [13,24,36,47])for(const y of [22,58])body+=stick(x,y,7.3,25,x===13||x===47?jade:blue,((x===13||x===36)?1:-1)*(y===22?18:-18));
   if(n===9)for(const x of [14,30,46])for(const y of [16,40,64])body+=stick(x,y,10,20,x===30?red:jade);
 }
 if(isRed)body+='<circle cx="53" cy="6" r="3.2" fill="'+red+'"/>';
 return memoTiles[t]='<span class="tile'+(isRed?' red':'')+'" title="'+R.label(t)+'" role="img" aria-label="'+R.label(t)+'"><svg aria-hidden="true" viewBox="0 0 60 80">'+body+'</svg></span>';
}
