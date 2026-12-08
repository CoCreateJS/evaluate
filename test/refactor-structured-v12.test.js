import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSync,evaluateAsync} from '../src/modules/evaluate/index.js';
for(const evaluate of [evaluateSync,evaluateAsync]) {
 test(`${evaluate.name}: mixed object resolves method once and preserves receiver`,async()=>{
  let reads=0; const object={n:4,get add(){reads++;return function(x){return this.n+x}}};
  assert.deepEqual(await evaluate({executeAST:{label:'literal','$object.add':3},sandbox:{object}}),{label:'literal','$object.add':7});
  assert.equal(reads,1);
 });
 test(`${evaluate.name}: mixed object assignment and nested argument scope`,async()=>{
  const object={n:1};
  const result=await evaluate({executeAST:{'$object.n':5,'$identity':{local:9},after:'$local'},sandbox:{object,identity:x=>x,local:3}});
  assert.deepEqual(result,{'$object.n':5,'$identity':{local:9},after:3}); assert.equal(object.n,5);
 });
}
