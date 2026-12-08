import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveReference, processOperators, processOperatorsAsync} from '../src/modules/evaluate/operators.js';
test('reference paths preserve root identity, numeric indexes and explicit undefined',()=>{
 const object={items:[{name:'A',missing:undefined}], 'a-b':false};
 const registry=new Map([['object',object]]);
 assert.equal(resolveReference('$object',registry).value,object);
 assert.equal(resolveReference('$object.items[0].name',registry).value,'A');
 assert.equal(resolveReference('$object.items.0.name',registry).value,'A');
 assert.equal(resolveReference('$object.a-b',registry).value,false);
 assert.equal(resolveReference('$object.items[0].missing',registry).found,true);
 assert.equal(resolveReference('$object.items[0].absent',registry).found,false);
});
test('mixed references and calls retain native values and literal surroundings',async()=>{
 for(const fn of [processOperators,processOperatorsAsync]){
 const registry=new Map([['object',{items:[{name:'A'}],width:25}]]);
 assert.equal(await fn(null,'$object.items[0].name: $(object.width * 2)px',[],null,[],registry),'A: 50px');
 }
});
