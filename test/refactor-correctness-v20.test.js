import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {evaluateSync,evaluateAsync} from '../src/modules/evaluate/index.js';
test('generated expression grammar is current',()=>execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/generate-expression-parser.mjs',import.meta.url)),'--check']));
for(const evaluate of [evaluateSync,evaluateAsync]) test(`${evaluate.name}: direct and deferred grammar parity`,async()=>{
 for(const [expr,expected] of [['2 + 3 * 4',14],['true || false && false',true],['false ? 1 : 2 + 3',5],['max(2, 3) + 1',4],['!(2 > 3)',true]]) {
  assert.equal(await evaluate({executeAST:`$(${expr})`}),expected);
  assert.equal(await evaluate({executeAST:`$(true ? (${expr}) : $(object.fail()))`,sandbox:{object:{fail(){throw Error('unexpected')}}}}),expected);
 }
});
