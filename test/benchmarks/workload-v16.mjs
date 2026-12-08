import {evaluateSync,evaluateAsync} from '../../src/modules/evaluate/index.js';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
const workloads=[
 ['filter','$(object.active && object.amount >= 50)',i=>({object:{active:i%2===0,amount:i%100}}),i=>i%2===0&&i%100>=50],
 ['transform',{name:'$object.name',total:'$(object.amount * 2)'},i=>({object:{name:'record'+i,amount:i}}),i=>({name:'record'+i,total:i*2})],
 ['authorization',{$if:{$allowed:{$eq:{'$(true)':{$grant:[]}}}}},i=>{const data={authorize:false};return {allowed:i%2===0,data,grant:()=>data.authorize=true}},i=>i%2===0?true:undefined],
 ['workflow',{'$Math.max':['$(object.amount * 2)',{'$Math.min':[10,20]}]},i=>({object:{amount:i}}),i=>Math.max(i*2,10)],
 ['render','$object.firstName $object.lastName: $(object.amount * 2)px',i=>({object:{firstName:'Frankie',lastName:'Pagan',amount:i}}),i=>`Frankie Pagan: ${i*2}px`],
 ['async workflow',{$await:{$load:'$object.amount'}},i=>({object:{amount:i},load:async x=>x*2}),i=>i*2]
];
for(const [name,executeAST,context,expected] of workloads){for(const evaluate of name==='async workflow'?[evaluateAsync]:[evaluateSync,evaluateAsync]){let failures=0,first;const times=[];for(let r=0;r<6;r++){const start=performance.now();for(let i=0;i<5000;i++){const sandbox=context(i);const result=await evaluate({executeAST,sandbox});if(r===0){try{assert.deepEqual(name==='authorization'?sandbox.data.authorize:result,name==='authorization'?i%2===0:expected(i));}catch{failures++;first??=result;}}}if(r)times.push(performance.now()-start);}times.sort((a,b)=>a-b);console.log(JSON.stringify({name,mode:evaluate.name,ms:times[2],failures,first}));}}
if(global.gc){global.gc();const before=process.memoryUsage();for(let i=0;i<100000;i++)evaluateSync({executeAST:workloads[1][1],sandbox:workloads[1][2](i)});global.gc();console.log(JSON.stringify({memoryBefore:before,memoryAfter:process.memoryUsage()}));}
