import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSync,evaluateAsync} from '../src/modules/evaluate/index.js';
for (const evaluate of [evaluateSync,evaluateAsync]) {
 test(`${evaluate.name}: literal arguments preserve text and expression exceptions`, async()=>{
  const sandbox={identity:x=>x, name:'Frankie', __OBJ_0__:42};
  for(const [input,expected] of [['hello world','hello world'],['',''],['{{name}}','{{name}}'],['$name','Frankie'],['`$name`','Frankie'],['__OBJ_0__',42]]) {
   assert.equal(await evaluate({executeAST:{$identity:input},sandbox}),expected);
  }
 });
 test(`${evaluate.name}: nested registry remains a native independent Map`, async()=>{
  const sandbox={identity:x=>x, local:3, inspect:function(){assert.ok(this.registry instanceof Map);this.registry.set('local',9);return this.registry.get('local');}};
  assert.deepEqual(await evaluate({executeAST:{$identity:{$inspect:[]},after:'$local'},sandbox}),{$identity:9,after:3});
 });
}
