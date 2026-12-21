import test from 'node:test';
import assert from 'node:assert/strict';
import { processOperators, customOperators, globalOperatorNames, safeParse } from '../src/core/operators.js';
test('operator whitespace and repeated identical calls preserve positions',async () =>{
 assert.equal(await processOperators(null,'$add (1, 2) $add (1, 2)'), '3 3');
});
test('argument splitting preserves quoted commas and nested JSON',async () =>{
 const name='$v5args'; customOperators.set(name,(...args)=>args); globalOperatorNames.add(name);
 try {assert.deepEqual(await processOperators(null,`$v5args('a,b', {"x":[1,2]}, 3)`),['a,b','{"x":[1,2]}',3]);}
 finally {customOperators.delete(name);globalOperatorNames.delete(name);}
});
test('excluded and unknown operators are restored',async () =>{
 assert.equal(await processOperators(null,'$add(1,2) $v5unknown', ['$add']), '$add(1,2) $v5unknown');
});
test('database-like filtering uses fresh record context',async () =>{
 let count=0; for(let i=0;i<10000;i++) if(await safeParse('record.active && record.amount >= 50',new Map([['record',{active:i%2===0,amount:i%100}]]))) count++;
 assert.equal(count,2500);
});
