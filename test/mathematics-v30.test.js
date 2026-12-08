import test from 'node:test';
import assert from 'node:assert/strict';
import {Density,createCentroidAccumulator} from '@cocreate/evaluate/mathematics';
import {evaluateSync,evaluateAsync} from '../src/modules/evaluate/index.js';
test('DBSCAN core expansion, border and noise',()=>{
 const points=[[0],[1],[2],[10],[11],[12],[50]];
 assert.deepEqual(Density.cluster(points,{radius:1,minPoints:3}),{labels:[0,0,0,1,1,1,-1],count:2});
 assert.deepEqual(Density.cluster([],{radius:1}),{labels:[],count:0});
});
test('spherical and cosine clustering',()=>{
 assert.deepEqual(Density.cluster([{latitude:0,longitude:179},{latitude:0,longitude:-179}],{radius:230000,metric:'spherical',minPoints:2}).labels,[0,0]);
 assert.deepEqual(Density.cluster([[1,0],[2,0],[-1,0]],{radius:0,metric:'cosine',minPoints:2}).labels,[0,0,-1]);
});
test('accumulator rollback and scratch reuse',()=>{
 const a=createCentroidAccumulator();a.add([1,2]);a.add([3,4]);const before=a.result();assert.throws(()=>a.add([8,NaN]));assert.deepEqual(a.result(),before);a.add([5,6]);assert.deepEqual(a.result(),{count:3,totalWeight:3,centroid:[3,4]});
});
test('structured clustering sync and async',async()=>{for(const run of [evaluateSync,evaluateAsync])assert.deepEqual(await run({executeAST:{'$Density.cluster':['$points','$options']},sandbox:{points:[[0],[1],[10]],options:{radius:1,minPoints:2}}}),{labels:[0,0,-1],count:1});});
