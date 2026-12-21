import test from 'node:test';
import assert from 'node:assert/strict';
import { Spatial, Density, createCentroidAccumulator } from '@cocreate/utils';
// Synthetic selected-sequence contract, not DB runtime.
const docs=Array.from({length:120},(_,i)=>({allowed:i%3!==0,point:{latitude:0,longitude:i<60?0:10},weight:1}));
const select=(limit=50,start=0)=>docs.filter(d=>d.allowed).slice(start,limit===0?undefined:start+limit);
test('accumulation respects selected page and explicit unlimited limit',async () =>{
 for(const [limit,start,count] of [[50,0,50],[0,0,80],[10,20,10],[0,20,60],[10,100,0]]){
 const page=select(limit,start),a=createCentroidAccumulator('spherical');for(const d of page)a.add(d.point,d.weight);
 assert.equal(a.result().count,count);const expected=Spatial.centroid(page.map(d=>d.point));
 if(expected)assert.ok(Math.abs(a.result().centroid.longitude-expected.longitude)<1e-10);else assert.equal(a.result().centroid,null);
 }
});
test('native ranking selects input before mathematical evaluation',async () =>{
 const origin={latitude:0,longitude:10};const selected=docs.filter(d=>d.allowed).sort((a,b)=>Spatial.distance(origin,a.point)-Spatial.distance(origin,b.point)).slice(0,50);
 assert.equal(selected.filter(d=>Spatial.distance(origin,d.point)===0).length,40);
 assert.equal(selected.length,50);
});
test('collection clustering uses only selected population',async () =>{
 for(const limit of [50,0]){const p=select(limit).map(d=>d.point);const r=Density.cluster(p,{metric:'spherical',radius:1000,minPoints:3});assert.equal(r.count,2);assert.equal(r.labels.length,p.length);}
});
