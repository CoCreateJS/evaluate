import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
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
const baseline=await import(pathToFileURL(resolve(process.argv[2],'src/modules/evaluate/index.js')));
const current=await import('../../src/modules/evaluate/index.js');
for(const [name,executeAST,context,expected] of workloads) for(const mode of name==='async workflow'?['evaluateAsync']:['evaluateSync','evaluateAsync']) {
 const times=[[],[]];const engines=[baseline[mode],current[mode]];
 for(let r=0;r<7;r++) for(const j of r%2?[1,0]:[0,1]) {
 const start=performance.now();for(let i=0;i<5000;i++){const sandbox=context(i);const result=await engines[j]({executeAST,sandbox});if(r===0)assert.deepEqual(name==='authorization'?sandbox.data.authorize:result,name==='authorization'?i%2===0:expected(i));}if(r>=2)times[j].push(performance.now()-start);
 } const [a,b]=times.map(t=>t.sort((a,b)=>a-b)[2]);console.log(JSON.stringify({name,mode,baseline:a,current:b,change:(b/a-1)*100,rounds:times}));
}
