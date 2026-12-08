import {processOperators,processOperatorsAsync,safeParse} from '../../src/modules/evaluate/operators.js';
import {evaluateSync,evaluateAsync} from '../../src/modules/evaluate/index.js';
import {isDeepStrictEqual} from 'node:util';
for(const run of [processOperators,processOperatorsAsync]) {
 for(const [expr,exclude,expected,expectedCalls] of [
 ['$(true ? $add(1,2) : 0)',['$add'],undefined,0],
 ['$(true ? $object.bump() : 0)',[],7,1],
 ['$(false ? $object.bump() : 0)',[],0,0],
 ['$(false && $(object.bump()))',[],false,0],
 ['$(true ? $(object.bump()) : 0) $(object.bump())',[],'7 7',2],
 ["$(true ? 'a,b' : $(object.bump()))",[],'a,b',0],
 ['$add(1,2)',['$add'],'$add(1,2)',0],
 ]) {let calls=0;const registry=new Map([['object',{bump(){calls++;return 7}}]]);try{const actual=await run(null,expr,exclude,null,[],registry);console.log(JSON.stringify({mode:run.name,expr,exclude,actual,calls,expected,expectedCalls,pass:expected===undefined?null:isDeepStrictEqual(actual,expected)&&calls===expectedCalls}));}catch(e){console.log(JSON.stringify({mode:run.name,expr,error:e.message}));}}
}
for(const expr of ['1 @ 2','1 2','1 +','(1 + 2','true ? 1 : 0']) console.log(JSON.stringify({expr,result:String(safeParse(expr))}));
for(const run of [evaluateSync,evaluateAsync]) {const order=[];const object={a(){order.push('a');return 1},b(){order.push('b');return 2}};const result=await run({executeAST:'$(true ? $(object.a()) : 0) $(object.b())',sandbox:{object}});console.log(JSON.stringify({mode:run.name,siblingOrder:order,result}));}
