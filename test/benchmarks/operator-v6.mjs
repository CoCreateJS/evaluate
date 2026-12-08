import {performance} from 'node:perf_hooks';
const mods=await Promise.all(process.argv.slice(2).map(p=>import(new URL(p+'/src/modules/evaluate/operators.js','file://'+process.cwd()+'/').href)));
if(mods.length!==2)throw Error('Pass two repository paths');
const payload=JSON.stringify({items:Array.from({length:100},(_,i)=>({id:i,name:'example, value'}))});
for(const m of mods){m.customOperators.set('$v6echo',x=>x);m.globalOperatorNames.add('$v6echo');}
const expr=`$v6echo(${payload})`;
const cases=[['long JSON',m=>m.processOperators(null,expr),payload],['record filter', (m,i)=>m.safeParse('record.active && record.amount >= 50',new Map([['record',{active:i%2===0,amount:i%100}]])),i=>i%2===0&&i%100>=50]];
for(const [name,fn,expected] of cases){const times=[[],[]];for(let r=0;r<7;r++)for(const i of r%2?[1,0]:[0,1]){for(let j=0;j<1000;j++)fn(mods[i],j);const t=performance.now();for(let j=0;j<5000;j++)if(fn(mods[i],j)!==(typeof expected==='function'?expected(j):expected))throw Error(name);times[i].push(performance.now()-t);}console.log(name,...times.map(t=>t.sort((a,b)=>a-b)[3].toFixed(2)));}
