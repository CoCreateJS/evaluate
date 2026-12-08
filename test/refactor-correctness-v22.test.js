import test from 'node:test';
import assert from 'node:assert/strict';
import {safeParse,processOperators,processOperatorsAsync} from '../src/modules/evaluate/operators.js';
test('malformed math does not return a partial value',()=>{for(const source of ['1 @ 2','1 2','1 +','(1 + 2']) assert.equal(safeParse(source),null);});
for(const run of [processOperators,processOperatorsAsync]) test(`${run.name}: deferred exclusion and method calls`,async()=>{let calls=0;const registry=new Map([['object',{bump(){calls++;return 7}}]]);const expr='$(true ? $add(1,2) : 0)';assert.equal(await run(null,expr,['$add'],null,[],registry),expr);assert.equal(await run(null,'$(false ? $object.bump() : 0)',[],null,[],registry),0);assert.equal(calls,0);assert.equal(await run(null,'$(true ? $object.bump() : 0)',[],null,[],registry),7);assert.equal(calls,1);});
