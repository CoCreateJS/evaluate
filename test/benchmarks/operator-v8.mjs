import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const mods=await Promise.all(process.argv.slice(2).map(p=>import(pathToFileURL(resolve(p,'src/modules/evaluate/operators.js')))));
const cases=[['single','$object.firstName','Frankie'],['two','$object.firstName $object.lastName','Frankie Pagan'],['eight',Array(8).fill('$object.firstName').join(' '),Array(8).fill('Frankie').join(' ')],['mixed','$object.firstName: $(object.width * 2)px','Frankie: 50px'],['math','$(object.width * 2)',50]];
for(const [name,expr,expected] of cases){const times=[[],[]];for(let r=0;r<7;r++)for(const i of r%2?[1,0]:[0,1]){const run=()=>mods[i].processOperators(null,expr,[],null,[],new Map([['object',{firstName:'Frankie',lastName:'Pagan',width:25}]]));for(let j=0;j<1000;j++)run();const t=performance.now();for(let j=0;j<10000;j++)if(run()!==expected)throw Error(name);times[i].push(performance.now()-t);}console.log(name,...times.map(t=>t.sort((a,b)=>a-b)[3].toFixed(2)));}
