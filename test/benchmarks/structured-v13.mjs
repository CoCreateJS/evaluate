import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const mods=await Promise.all(process.argv.slice(2).map(p=>import(pathToFileURL(resolve(p,'src/modules/evaluate/index.js')))));
if(mods.length!==2) throw Error('Provide baseline and candidate paths');
for(const [name,input,size] of [['literal','hello world',0],['large scope literal','hello world',200],['reference','$name',0],['array',[1,2,3],0]]) for(const mode of ['evaluateSync','evaluateAsync']) {
 const sandbox={identity:x=>x,name:'Frankie'}; for(let i=0;i<size;i++)sandbox['key'+i]=i;
 const executeAST={$identity:input}; const expected=input==='$name'?'Frankie':Array.isArray(input)?input[0]:input;
 const times=[[],[]];
 for(let r=0;r<7;r++)for(const i of r%2?[1,0]:[0,1]) {
 const run=async n=>{for(let j=0;j<n;j++){let v=mods[i][mode]({executeAST,sandbox});if(mode==='evaluateAsync')v=await v;assert.deepEqual(v,expected);}};
 await run(500);const t=performance.now();await run(3000);times[i].push(performance.now()-t);
 }
 console.log(name,mode,...times.map(t=>t.sort((a,b)=>a-b)[3].toFixed(2)));
}
