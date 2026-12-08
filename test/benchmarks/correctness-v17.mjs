import {evaluateSync,evaluateAsync} from '../../src/modules/evaluate/index.js';
import assert from 'node:assert/strict';
for(const evaluate of [evaluateSync,evaluateAsync]){
 for(const [expression,expected,expectedCalls] of [['$(true || false && false)',true,0],['$(false && object.bump())',false,0],['$(true || object.bump())',true,0],['$(true ? 1 : object.bump())',1,0]]){
 let calls=0;const actual=await evaluate({executeAST:expression,sandbox:{object:{bump(){calls++;return 2}}}});console.log(JSON.stringify({mode:evaluate.name,expression,expected,actual,calls,pass:actual===expected&&calls===expectedCalls}));}
 const callback=await evaluate({executeAST:{$async:{$function:{params:['value'],body:{$await:'$value'}}}}});assert.deepEqual(await Promise.all(Array.from({length:1000},(_,i)=>callback(Promise.resolve(i)))),Array.from({length:1000},(_,i)=>i));console.log(evaluate.name+': 1000 concurrent callbacks passed');
 const data={authorize:false};const result=await evaluate({sandbox:{allowed:true},payload:{data},executeAST:{$if:{$allowed:{$eq:{'$(true)':{'$data.authorize':true}}}}}});console.log(JSON.stringify({mode:evaluate.name,conditionalAssignment:result,data,pass:data.authorize===true}));
}
