import {performance} from 'node:perf_hooks';
const paths=process.argv.slice(2).map(p=>new URL(p.endsWith('/')?p:p+'/', 'file://'+process.cwd()+'/').pathname); if(paths.length!==2) throw Error('Pass baseline and candidate repository paths');
const mods=await Promise.all(paths.map(p=>import(p+'/src/modules/evaluate/operators.js')));
const cases=[['simple','$add(1, 2, 3)',6],['math','$(round((25 * 4 - 10) * 1.13 + 5))',107],['nested', '$add('.repeat(12)+'1'+', 1)'.repeat(12),13],['siblings',Array(12).fill('$add(1, 2)').join(' '),Array(12).fill('3').join(' ')],['bare','$true $false','true false']];
for(const [name,expr,expected] of cases){let times=[[],[]];for(let r=0;r<7;r++){for(const i of r%2?[1,0]:[0,1]){const f=mods[i].processOperators;for(let j=0;j<1000;j++)f(null,expr);let t=performance.now();for(let j=0;j<5000;j++){let v=f(null,expr);if(v!==expected)throw Error(name+': '+v);}times[i].push(performance.now()-t);}} console.log(name,...times.map(t=>t.sort((a,b)=>a-b)[3].toFixed(2)));}
