import {readFileSync, writeFileSync} from 'node:fs';
const grammar = readFileSync(new URL('./expression-grammar.txt', import.meta.url), 'utf8');
const file = new URL('../src/core/operators.js', import.meta.url);
const original = readFileSync(file, 'utf8');
const start = '    // BEGIN GENERATED SHARED GRAMMAR\n';
const end = '    // END GENERATED SHARED GRAMMAR';
const a = original.indexOf(start), b = original.indexOf(end, a);
if (a < 0 || b < a) throw new Error('Missing SHARED grammar markers');
const body = grammar.split('\n').map(line => line ? '    ' + line : '').join('\n');
const result = original.slice(0, a + start.length) + body + original.slice(b);
if (process.argv.includes('--check')) {
    if (result !== original) throw new Error('Generated parser is stale');
} else writeFileSync(file, result);
