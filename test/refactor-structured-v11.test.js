import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSync,evaluateAsync} from '../src/modules/evaluate/index.js';
for(const evaluate of [evaluateSync,evaluateAsync]) {
 test(`${evaluate.name}: scalar operator arguments retain values`,async()=>{
  for(const value of [0,false,null,42,2n,Symbol('x')]) {
   assert.equal(await evaluate({executeAST:{$identity:value},sandbox:{identity:x=>x}}),value);
  }
 });
 test(`${evaluate.name}: nested argument bindings remain isolated`,async()=>{
  const result=await evaluate({executeAST:{first:{$identity:{local:9}},second:'$local'},sandbox:{identity:x=>x,local:3}});
  assert.deepEqual(result,{first:{local:9},second:3});
 });
}
