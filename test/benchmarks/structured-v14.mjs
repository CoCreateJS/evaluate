import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
const old=await import(pathToFileURL(process.argv[2]+'/src/modules/evaluate/index.js'));
const current=await import('../../src/modules/evaluate/index.js');
for(const mode of ['evaluateSync','evaluateAsync']) for(const [label,body] of [['literal',42],['reference','$item'],['call',{$identity:'$item'}]]) {
 const sandbox={items:Array.from({length:1000},(_,i)=>i),identity:x=>x};
 const executeAST={$for:{$items:{item:body}}};
 const times=[[],[]];
 for(let r=-2;r<7;r++) for(const i of (r%2===0?[0,1]:[1,0])) {
  const fn=[old,current][i][mode];const start=performance.now();
  for(let n=0;n<30;n++) await fn({executeAST,sandbox});
  if(r>=0)times[i].push(performance.now()-start);
 }
 console.log(mode,label,...times.map(t=>t.sort((a,b)=>a-b)[3].toFixed(2)));
}
