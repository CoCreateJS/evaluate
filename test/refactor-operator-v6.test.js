import test from 'node:test';
import assert from 'node:assert/strict';
import { processOperators, customOperators, globalOperatorNames } from '../src/core/operators.js';
test('argument boundaries preserve long JSON, escapes and empty fields',async () =>{
 const name='$v6args'; customOperators.set(name,(...args)=>args);globalOperatorNames.add(name);
 try {
 const payload=JSON.stringify({items:Array.from({length:100},(_,i)=>({id:i,name:'a,b\\c"'}))});
 assert.deepEqual(await processOperators(null,`${name}(${payload},, 'a,b', 3,)`),[payload,'','a,b',3]);
 } finally {customOperators.delete(name);globalOperatorNames.delete(name);}
});
