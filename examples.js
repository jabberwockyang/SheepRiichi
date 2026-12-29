const CASES=[
 {name:'一张牌的分岔',state:{hand:'123m789p34567s11z7s',river:'9m8p2s',indicators:'6s',opponents:[{river:'19p4z'},{river:'8m1p3z'},{river:'7z9s9m'}],seat:2,round:1,remain:56}},
 {name:'上家立直',state:{hand:'24689m1348p256s3z5m',river:'7z1p9s9m3p7p4z',indicators:'4m',opponents:[{river:'98m91p6z3s2m'},{river:'5z1s4m2z3p8s1m'},{river:'3z7z9s7p2p1s0s',riichi:true}],seat:2,round:2,remain:38,lastHand:true,scores:[37200,16400,24000,22400]}},
 {name:'七对还是两杯口',state:{hand:'112233m440566p8s8p',river:'1s9p6z2s',indicators:'7s',seat:3,round:1,remain:50}},
 {name:'十三面听',state:{hand:'19m19p19s1234567z5p',indicators:'9m',seat:4,round:1,remain:62}},
 {name:'副露后的取舍',state:{hand:'23467m2238p7s8m',melds:['666z'],indicators:'1p',river:'1s3z1z9m7s',seat:3,round:1,remain:46}},
 {name:'振听也能自摸',state:{hand:'123456m22789p45s6s',river:'3s1z',indicators:'1p',seat:2,round:1,remain:57}},
 {name:'明明没切过这张',state:{hand:'123456m22789p45s6s',river:'3s1z',indicators:'1p',seat:2,round:1,remain:57,phase:'ron'}},
 {name:'立直后摸到赤五',state:{hand:'123456m22789p45s0m',river:'1z9s',indicators:'4m',seat:2,round:1,remain:57,locked:true}}
];
if(typeof module!=='undefined'&&module.exports)module.exports=CASES;
