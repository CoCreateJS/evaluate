import {performance} from 'node:perf_hooks';
import {createCentroidAccumulator,Density} from '../../src/modules/helpers/mathematics.js';
const old=await import(process.argv[2]);
const points=Array.from({length:10000},(_,i)=>[i%100,i%73]);
function run(fn){const t=performance.now();fn();return performance.now()-t;}
function median(a){return a.sort((a,b)=>a-b)[Math.floor(a.length/2)];}
const times=[[],[]];
for(let r=0;r<11;r++)for(const i of r%2?[1,0]:[0,1]){const t=run(()=>{for(let k=0;k<20;k++){const a=(i?createCentroidAccumulator:old.createCentroidAccumulator)();for(const p of points)a.add(p);a.result();}});if(r>2)times[i].push(t);}
console.log('20 x 10000 points, median ms V29/V30',times.map(median));
for(const n of [100,500,1000,2000]){const p=points.slice(0,n);const a=[];for(let r=0;r<7;r++){const t=run(()=>Density.cluster(p,{radius:2,minPoints:3}));if(r>1)a.push(t);}console.log('cluster',n,median(a));}
