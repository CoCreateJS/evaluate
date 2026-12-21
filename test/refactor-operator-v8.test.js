import test from 'node:test';
import assert from 'node:assert/strict';
import { processOperators } from '../src/core/operators.js';
const run=(expr,object,fn=processOperators)=>fn(null,expr,[],null,[],new Map([['object',object]]));
test('plain references preserve whitespace, missing values and literal results',async () =>{
 const object={a:'$object.b',b:'B',n:0,f:false};
 assert.equal(await run('$object.a\t$object.b\n$object.n $object.f $object.missing',object),'$object.b\tB\n0 false $object.missing');
});
test('plain references preserve right-to-left getter order and read once',async () =>{
 const calls=[];const object={get a(){calls.push('a');return 'A'},get b(){calls.push('b');return 'B'}};
 assert.equal(await run('$object.a $object.b',object),'A B');assert.deepEqual(calls,['b','a']);
});
test('async references resume and preserve values',async()=>{
 assert.equal(await run('$object.a $object.b',{a:'A',b:Promise.resolve('B')},processOperators),'A B');
});
test('repeated render contexts',async () =>{for(let i=0;i<10000;i++)assert.equal(await run('$object.a $object.b',{a:i,b:i+1}),`${i} ${i+1}`)});
