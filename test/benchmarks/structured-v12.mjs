import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const mods=await Promise.all(process.argv.slice(2).map(p=>import(pathToFileURL(resolve(p,'src/modules/evaluate/index.js')))));
if(mods.length!==2) throw Error('Provide baseline and candidate repository paths');
const cases=[['mixed scalar',{label:'x',$identity:42},{label:'x',$identity:42}],['mixed array',{label:'x','$Math.max':[1,2,3]},{label:'x','$Math.max':3}],['mixed nested',{label:'x',$identity:{a:1}},{label:'x',$identity:{a:1}}]];
for(const [name,executeAST,expected] of cases) for(const mode of ['evaluateSync','evaluateAsync']) {
 const sandbox={identity:x=>x}; if(name.startsWith('large')) for(let i=0;i<100;i++)sandbox['key'+i]=i;
 const times=[[],[]];
 for(let r=0;r<7;r++)for(const i of r%2?[1,0]:[0,1]) {
 const run=async n=>{for(let j=0;j<n;j++){let v=mods[i][mode]({executeAST,sandbox});if(mode==='evaluateAsync')v=await v;if(JSON.stringify(v)!==JSON.stringify(expected))throw Error(name);}};
 await run(500);const t=performance.now();await run(3000);times[i].push(performance.now()-t);
 }
 console.log(name,mode,...times.map(t=>t.sort((a,b)=>a-b)[3].toFixed(2)));
}
