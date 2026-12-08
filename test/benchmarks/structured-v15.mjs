import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
const old=await import(pathToFileURL(process.argv[2]+'/src/modules/evaluate/index.js'));
const current=await import('../../src/modules/evaluate/index.js');
for(const mode of ['evaluateSync','evaluateAsync']) for(const [label,executeAST] of [['data',{name:'Frankie',active:true}],['wide',Object.fromEntries(Array.from({length:40},(_,i)=>['key'+i,i]))],['operator',{$identity:42}],['nested',{a:{b:{c:1}},d:{$identity:2}}],['while',{$while:false,$do:42}]]) {
 const times=[[],[]];
 for(let r=-2;r<7;r++) for(const i of (r%2===0?[0,1]:[1,0])) {
 const fn=[old,current][i][mode];const start=performance.now();
 for(let n=0;n<10000;n++) await fn({executeAST,sandbox:{identity:x=>x}});
 if(r>=0)times[i].push(performance.now()-start);
 }
 console.log(mode,label,...times.map(t=>t.sort((a,b)=>a-b)[3].toFixed(2)));
}
