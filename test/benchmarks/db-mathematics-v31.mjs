import {performance} from 'node:perf_hooks';
import {Spatial,createCentroidAccumulator} from '../../src/modules/helpers/mathematics.js';
const docs=Array.from({length:100000},(_,i)=>({point:{latitude:i%80,longitude:i%170},allowed:i%3!==0}));
const times=[[],[]];
for(let r=0;r<9;r++)for(const k of r%2?[1,0]:[0,1]){const t=performance.now();let center;if(k){const a=createCentroidAccumulator('spherical');for(const d of docs)if(d.allowed)a.add(d.point);center=a.result().centroid;}else{center=Spatial.centroid(docs.filter(d=>d.allowed).map(d=>d.point));}if(!Number.isFinite(center.latitude))throw Error('invalid');if(r>=2)times[k].push(performance.now()-t);}
console.log('Synthetic 100000 document traversal; median ms batch/streaming',times.map(a=>a.sort((a,b)=>a-b)[3]));
