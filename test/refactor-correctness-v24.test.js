import test from 'node:test';
import assert from 'node:assert/strict';
import {processOperators,processOperatorsAsync} from '../src/modules/evaluate/operators.js';
for (const run of [processOperators,processOperatorsAsync]) {
 test(`${run.name}: nested math preflight prevents side effects`,async()=>{
  let calls=0; const registry=new Map([['object',{bump(){calls++;return 7}}]]);
  for(const expr of ['$( $(object.bump()) + )','$( $(object.bump()) + $(1 2))','$(true ? $(object.bump()) : 0 2)']) {
   await run(null,expr,[],null,[],registry); assert.equal(calls,0);
  }
  assert.equal(await run(null,'$( $(object.bump()) + 2)',[],null,[],registry),9);assert.equal(calls,1);
 });
 test(`${run.name}: deferred param collection respects branch selection`,async()=>{
  const params=[];
  await run(null,'$(false ? $param(7) : 0)',[],null,params,new Map());assert.deepEqual(params,[]);
  await run(null,'$(true ? $param(7) : 0)',[],null,params,new Map());assert.deepEqual(params,[7]);
 });
}
