import test from 'node:test';
import assert from 'node:assert/strict';
import {processOperators,processOperatorsAsync} from '../src/modules/evaluate/operators.js';
for(const run of [processOperators,processOperatorsAsync]) test(`${run.name}: incomplete outer math skips nested calls`,async()=>{
 let calls=0;const registry=new Map([['object',{bump(){calls++;return 7}}]]);
 for(const expression of ['$( $(object.bump()) +','$ ( $(object.bump()) +']) {assert.equal(await run(null,expression,[],null,[],registry),'');assert.equal(calls,0);}
});
test('deferred async parameter collects one resolved value',async()=>{
 let calls=0;const params=[3];const registry=new Map([['object',{async load(){calls++;return 7}}]]);
 await processOperatorsAsync(null,'$(false ? $param($(object.load())) : 0)',[],null,params,registry);assert.equal(calls,0);assert.deepEqual(params,[3]);
 await processOperatorsAsync(null,'$(true ? $param($(object.load())) : 0)',[],null,params,registry);assert.equal(calls,1);assert.deepEqual(params,[3,7]);
});
