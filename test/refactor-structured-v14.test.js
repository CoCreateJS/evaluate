import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSync,evaluateAsync} from '../src/modules/evaluate/index.js';
for(const evaluate of [evaluateSync,evaluateAsync]) {
 test(`${evaluate.name}: literal loop bodies preserve iteration and empty results`,async()=>{
  for(const body of [null,0,false,42,3n,Symbol('x')]) {
   let count=0;
   const items={*[Symbol.iterator](){for(let i=0;i<3;i++){count++;yield i;}}};
   const executeAST={$for:{$items:{item:body}}};
   assert.equal(await evaluate({executeAST,sandbox:{items}}),body);
   assert.equal(count,3);
   assert.equal(await evaluate({executeAST,sandbox:{items:[]}}),undefined);
  }
 });
}
test('async iterable literal body consumes all values and propagates errors',async()=>{
 let count=0;
 const items={async *[Symbol.asyncIterator](){count++;yield 1;count++;yield 2;}};
 const executeAST={$for:{$await:{$items:{item:false}}}};
 assert.equal(await evaluateAsync({executeAST,sandbox:{items}}),false);
 assert.equal(count,2);
 await assert.rejects(evaluateAsync({executeAST,sandbox:{items:{async *[Symbol.asyncIterator](){yield 1;throw Error('iterator failure');}}}}),/iterator failure/);
});
