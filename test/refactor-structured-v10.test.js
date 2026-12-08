import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSync,evaluateAsync} from '../src/modules/evaluate/index.js';
for(const evaluate of [evaluateSync,evaluateAsync]) {
 test(`${evaluate.name}: literal and executable array entries`,async()=>{
 const symbol=Symbol('value'); const input=[0,false,null,2n,symbol,'$object.quantity',{'$Math.max':[3,4]}];
 const result=await evaluate({executeAST:input,sandbox:{object:{quantity:9}}});
 assert.deepEqual(result,[0,false,null,2n,symbol,9,4]); assert.notEqual(result,input);
 });
}
