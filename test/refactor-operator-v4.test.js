import test from 'node:test';
import assert from 'node:assert/strict';
import {safeParse, processOperators, processOperatorsAsync, customOperators, globalOperatorNames} from '../src/modules/evaluate/operators.js';
test('cached tokens never cache values or side effects', () => {
  const a={n:1}, b={n:10};
  for(const record of [a,b,a]) assert.equal(safeParse('record.n = record.n + 1',new Map([['record',record]])),record.n);
  assert.equal(a.n,3); assert.equal(b.n,11);
  for(let i=0;i<300;i++) assert.equal(safeParse(`${i} + 1`),i+1);
  assert.equal(safeParse('record.n',new Map([['record',b]])),11);
});
test('nested operators preserve deepest then rightmost order', () => {
  const seen=[]; const name='$v4trace';
  customOperators.set(name,x=>{seen.push(x);return x}); globalOperatorNames.add(name);
  try { assert.equal(processOperators(null,'$add($v4trace(1), $v4trace($v4trace(2)))'),3); assert.deepEqual(seen,[2,2,1]); }
  finally {customOperators.delete(name);globalOperatorNames.delete(name);}
});
test('async nested operator and native result remain supported', async () => {
  const name='$v4async'; customOperators.set(name,async x=>x); globalOperatorNames.add(name);
  try { assert.equal(await processOperatorsAsync(null,'$add($v4async(2), $v4async(3))'),5); }
  finally {customOperators.delete(name);globalOperatorNames.delete(name);}
});
