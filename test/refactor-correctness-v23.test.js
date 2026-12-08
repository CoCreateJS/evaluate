import test from 'node:test';
import assert from 'node:assert/strict';
import {safeParse,processOperators,processOperatorsAsync} from '../src/modules/evaluate/operators.js';
test('invalid direct math is validated before assignments, getters and calls',()=>{
 let calls=0; const object={authorize:false,bump(){calls++;return 1},get value(){calls++;return 1}}; const registry=new Map([['object',object]]);
 for(const expr of ['object.authorize = true 2','object.bump() +','object.value 2','object.bump() ? 1 :']) assert.equal(safeParse(expr,registry),null);
 assert.equal(object.authorize,false);assert.equal(calls,0);
});
for(const run of [processOperators,processOperatorsAsync]) test(`${run.name}: invalid outer conditional does not execute deferred calls`,async()=>{
 let calls=0; const registry=new Map([['object',{bump(){calls++;return 7}}]]);
 await run(null,'$(true ? $(object.bump()) : 0 2)',[],null,[],registry);assert.equal(calls,0);
 assert.equal(await run(null,'$(true ? $(object.bump()) : 0)',[],null,[],registry),7);assert.equal(calls,1);
});
