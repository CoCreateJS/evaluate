import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSync,evaluateAsync} from '../src/modules/evaluate/index.js';
for(const evaluate of [evaluateSync,evaluateAsync]) {
 test(`${evaluate.name}: reserved data values and dynamic keys retain classification`,async()=>{
  const executeAST={storage:'$storage',database:'$database',array:'$array',filter:'filter','$field':42};
  assert.deepEqual(await evaluate({executeAST,sandbox:{storage:'other',database:'other',array:'other',field:'quantity'}}),{storage:'$storage',database:'$database',array:'$array',filter:'filter',quantity:42});
 });
 test(`${evaluate.name}: loop key ordering and malformed pairs`,async()=>{
  assert.equal(await evaluate({executeAST:{$while:false,$do:42}}),undefined);
  assert.equal(await evaluate({executeAST:{$do:42,$while:false}}),42);
  await assert.rejects(async()=>evaluate({executeAST:{$do:42,extra:false}}),/exactly one/);
 });
}
