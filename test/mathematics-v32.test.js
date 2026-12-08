import test from 'node:test';
import assert from 'node:assert/strict';
import {Spatial,Density,createCentroidAccumulator} from '../src/modules/helpers/mathematics.js';
test('all Utils coordinate formats agree across spatial operations',()=>{
 const points=[{latitude:40,longitude:-74},{lat:40,lng:-74},{lat:40,lon:-74},[-74,40],{type:'Point',coordinates:[-74,40]}];
 for(const p of points)assert.equal(Spatial.distance(points[0],p),0);
 const a=createCentroidAccumulator('spherical');for(const p of points)a.add(p);
 assert.ok(Math.abs(a.result().centroid.latitude-40)<1e-10);
 assert.ok(Math.abs(Spatial.centroid(points).longitude+74)<1e-10);
 assert.equal(Density.cluster(points,{metric:'spherical',radius:0,minPoints:5}).count,1);
});
test('distance units, radius override and invalid coordinate contract',()=>{
 assert.ok(Math.abs(Spatial.distance([179,0],[-179,0])-222390.160467)<1e-3);
 assert.ok(Math.abs(Spatial.distance([0,0],[90,0],1)-Math.PI/2)<1e-12);
 for(const p of [null,[0,91],{lat:0,lng:181},{lat:'0',lng:0}])assert.throws(()=>Spatial.distance(p,[0,0]));
});
