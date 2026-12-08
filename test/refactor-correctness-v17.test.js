import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSync,evaluateAsync} from '../src/modules/evaluate/index.js';
for (const evaluate of [evaluateSync,evaluateAsync]) {
 test(`${evaluate.name}: logical precedence and lazy branches`,async()=>{
  let calls=0; const object={value:0,bump(){calls++;return 7},get dangerous(){throw Error('unselected getter')}};
  for(const [expression,expected] of [['true || false && false',true],['false && object.bump()',false],['true || object.bump()',true],['true ? 1 : object.bump()',1],['false ? object.dangerous : 2',2],['false && (object.value = 9)',false],['true ? 3 : (object.value = 9)',3],['false ? object.bump() : true ? 4 : object.bump()',4],['false || object.bump()',7]]) assert.equal(await evaluate({executeAST:`$(${expression})`,sandbox:{object}}),expected,expression);
  assert.equal(calls,1);assert.equal(object.value,0);
 });
 test(`${evaluate.name}: conditional payload assignment`,async()=>{
  for(const allowed of [true,false]){const data={authorize:false};await evaluate({payload:{data},sandbox:{allowed},executeAST:{$if:{$allowed:{$eq:{'$(true)':{'$data.authorize':true}}}}}});assert.equal(data.authorize,allowed);}
 });
}
