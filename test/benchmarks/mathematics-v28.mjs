import {performance} from 'node:perf_hooks';
import {Vector} from '../../src/modules/helpers/mathematics.js';
import {evaluateSync} from '../../src/modules/evaluate/index.js';
for(const n of [128,768,1536,3072]){const a=Array.from({length:n},(_,i)=>Math.sin(i)),b=Array.from({length:n},(_,i)=>Math.cos(i));const sandbox={a,b};for(const [name,fn] of [['direct',()=>Vector.dot(a,b)],['structured',()=>evaluateSync({executeAST:{'$Vector.dot':['$a','$b']},sandbox})],['string',()=>evaluateSync({executeAST:'$Vector.dot($a,$b)',sandbox})]]){for(let i=0;i<1000;i++)fn();const times=[];for(let r=0;r<5;r++){const t=performance.now();for(let i=0;i<5000;i++)fn();times.push(performance.now()-t);}console.log(n,name,times.sort((a,b)=>a-b)[2].toFixed(2),'ms / 5000');}}
