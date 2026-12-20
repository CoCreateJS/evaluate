import {readFileSync, writeFileSync} from 'node:fs';
const grammar = readFileSync(new URL('./expression-grammar.txt', import.meta.url), 'utf8');
const file = new URL('../src/core/operators.js', import.meta.url);
const original = readFileSync(file, 'utf8');
const start = '    // BEGIN GENERATED DEFERRED GRAMMAR\n';
const end = '    // END GENERATED DEFERRED GRAMMAR';
const a = original.indexOf(start), b = original.indexOf(end);
if (a < 0 || b < a) throw new Error('Missing DEFERRED grammar markers');
const result = original.slice(0, a + start.length) + grammar.split('\n').map(line => line ? '    ' + line : '').join('\n') + original.slice(b);
if (process.argv.includes('--check')) {
    if (result !== original) throw new Error('Generated parser is stale');
} else writeFileSync(file, result);
