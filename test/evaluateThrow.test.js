import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate } from '../src/core/index.js';

test('AST can stop a pipeline with a defined error in async evaluation', async () => {
    const pipeline = {
        check: { $throw: 'The required record is unavailable.' },
        request: { '$send': [] }
    };
    const sandbox = { send: () => assert.fail('Execution must stop before sending') };
    await assert.rejects(evaluate({ executeAST: pipeline, sandbox }), /required record is unavailable/);
    await assert.rejects(evaluate({ executeAST: pipeline, sandbox }), /required record is unavailable/);
});
