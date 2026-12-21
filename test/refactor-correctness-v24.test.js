import test from 'node:test';
import assert from 'node:assert/strict';
import { processOperators } from '../src/core/operators.js';
{
 test(`${processOperators.name}: nested math preflight prevents side effects`,async()=>{
  let calls=0; const registry=new Map([['object',{bump(){calls++;return 7}}]]);
  for(const expr of ['$( $(object.bump()) + )','$( $(object.bump()) + $(1 2))','$(true ? $(object.bump()) : 0 2)']) {
   await processOperators(null,expr,[],null,[],registry); assert.equal(calls,0);
  }
  assert.equal(await processOperators(null,'$( $(object.bump()) + 2)',[],null,[],registry),9);assert.equal(calls,1);
 });
 test(`${processOperators.name}: deferred param collection respects branch selection`,async()=>{
  const params=[];
  await processOperators(null,'$(false ? $param(7) : 0)',[],null,params,new Map());assert.deepEqual(params,[]);
  await processOperators(null,'$(true ? $param(7) : 0)',[],null,params,new Map());assert.deepEqual(params,[7]);
 });
}
