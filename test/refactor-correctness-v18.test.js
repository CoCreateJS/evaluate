import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSync,evaluateAsync} from '../src/modules/evaluate/index.js';
for(const evaluate of [evaluateSync,evaluateAsync]) test(`${evaluate.name}: nested conditional boundaries`,async()=>{
 let calls=0; const object={value:0,bump(){calls++;return 7},get danger(){throw Error('skipped getter')}};
 for(const [expression,expected] of [['false && $(object.bump())',false],['true || $(object.bump())',true],['true ? 1 : $(object.bump())',1],['false ? $object.danger : 2',2],['false && $(object.value = 9)',false],['true ? 3 : $(false || $(object.bump()))',3],['false || $(object.bump())',7],['true ? $(object.bump()) + 2 : 0',9]]) assert.equal(await evaluate({executeAST:`$(${expression})`,sandbox:{object}}),expected,expression);
 assert.equal(calls,2);assert.equal(object.value,0);
});
test('selected asynchronous nested expression resumes without replay',async()=>{
 let calls=0;const object={async bump(){calls++;return 7}};
 assert.equal(await evaluateAsync({executeAST:'$(false && $(object.bump()))',sandbox:{object}}),false);
 assert.equal(await evaluateAsync({executeAST:'$(true ? $(object.bump()) + 2 : 0)',sandbox:{object}}),9);
 assert.equal(calls,1);
});
