import {performance} from 'node:perf_hooks';
import {Density,Vector,createCentroidAccumulator} from '@cocreate/utils';
import assert from 'node:assert/strict';
for(const n of [100,500,1000,2000]){const p=Array.from({length:n},(_,i)=>[i%100,Math.floor(i/100)]);const times=[];for(let r=0;r<7;r++){const t=performance.now();const result=Density.neighborhood(p,{radius:2});if(r>=2)times.push(performance.now()-t);assert.equal(result.length,n);}console.log(JSON.stringify({n,pairs:n*(n-1)/2,medianMs:times.sort((a,b)=>a-b)[2]}));}
const p=Array.from({length:10000},(_,i)=>[i,i%10,1]);for(const mode of ['batch','stream']){const times=[];for(let r=0;r<7;r++){const t=performance.now();let result;if(mode==='batch')result=Vector.centroid(p);else{const a=createCentroidAccumulator();for(const x of p)a.add(x);result=a.result().centroid;}if(r>=2)times.push(performance.now()-t);assert.deepEqual(result,[4999.5,4.5,1]);}console.log(JSON.stringify({mode,n:p.length,medianMs:times.sort((a,b)=>a-b)[2]}));}
