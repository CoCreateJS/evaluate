import {readFileSync, writeFileSync} from 'node:fs';
const grammar = readFileSync(new URL('./expression-grammar.txt', import.meta.url), 'utf8');
const file = new URL('../src/modules/evaluate/operators.js', import.meta.url);
const original = readFileSync(file, 'utf8');
const direct = grammar.replace(/        if \(deferred\?\.has\(token\)\) \{\n[\s\S]*?\n        \}\n\n/, '').replaceAll('function* ', 'function ').replaceAll('yield* ', '');
if (/\byield\b|\bdeferred\b/.test(direct)) throw new Error('Unsupported direct grammar transformation');
let result = original;
for (const [kind, body] of [['DIRECT', direct], ['DEFERRED', grammar]]) {
    const start = `    // BEGIN GENERATED ${kind} GRAMMAR\n`;
    const end = `    // END GENERATED ${kind} GRAMMAR`;
    const a = result.indexOf(start), b = result.indexOf(end);
    if (a < 0 || b < a) throw new Error(`Missing ${kind} markers`);
    result = result.slice(0,a+start.length)+body+result.slice(b);
}
if (process.argv.includes('--check')) {
    if (result !== original) throw new Error('Generated parser is stale');
} else writeFileSync(file,result);
