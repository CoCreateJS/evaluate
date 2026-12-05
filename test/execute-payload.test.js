import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAsync } from '../src/server.js';

test('Evaluate takes the data root from the second execute segment', async () => {
    const payload = { execute: 'workflow.agent', agent: { value: 7 }, workflow: { value: 3 } };
    assert.equal(await evaluateAsync({ executeAST: '$data.value', payload }), 7);
});

test('Evaluate preserves falsy values in the execute-key payload property', async () => {
    const payload = { execute: 'workflow.unique', unique: false, data: true };
    assert.equal(await evaluateAsync({ executeAST: '$data', payload }), false);
});

test('Evaluate preserves null in the execute-key payload property', async () => {
    const payload = { execute: 'workflow.unique', unique: null, data: true };
    assert.equal(await evaluateAsync({ executeAST: '$data', payload }), null);
});
