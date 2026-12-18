import {processOperators,processOperatorsAsync} from '../../src/core/operators.js';
for(const run of [processOperators,processOperatorsAsync]) for(const expr of ['$( $(object.bump()) +','$( $(object.bump()) + )','prefix $( $(object.bump()) + ) suffix','$(true ? $param(7) : 0)','$(true ? $param($(object.load())) : 0)','$(false ? $param($(object.load())) : 0)','$(true ? $add(1,2) : 0)','$(true ? `hello` : 0)']) {
 let calls=0;const params=[];const registry=new Map([['object',{bump(){calls++;return 7},async load(){calls++;return 7}}]]);try{const result=await run(null,expr,expr.includes('$add')?['$add']:[],null,params,registry);console.log(JSON.stringify({mode:run.name,expr,result,calls,params}));}catch(e){console.log(JSON.stringify({mode:run.name,expr,error:e.message,calls,params}));}
}
