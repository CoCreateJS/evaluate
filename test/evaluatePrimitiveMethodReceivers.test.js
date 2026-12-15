import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSync, evaluateAsync } from '../src/server.js';

for (const evaluate of [evaluateSync, evaluateAsync]) {
    test(`${evaluate.name}: falsy primitive methods retain their receiver`, async () => {
        const sandbox = { zero: 0, no: false, empty: '' };

        assert.equal(await evaluate({ executeAST: { '$zero.toString': [] }, sandbox }), '0');
        assert.equal(await evaluate({ executeAST: { '$no.valueOf': [] }, sandbox }), false);
        assert.equal(await evaluate({ executeAST: { '$empty.toUpperCase': [] }, sandbox }), '');
    });

    test(`${evaluate.name}: falsy primitive method owners are not constructors`, async () => {
        const method = function () { return this.valueOf() === 0; };
        method.prototype.marker = true;
        const previous = Object.getOwnPropertyDescriptor(Number.prototype, 'phase2Method');
        Object.defineProperty(Number.prototype, 'phase2Method', {
            configurable: true,
            value: method
        });
        try {
            assert.equal(await evaluate({
                executeAST: { '$zero.phase2Method': [] },
                sandbox: { zero: 0 }
            }), true);
        } finally {
            if (previous) Object.defineProperty(Number.prototype, 'phase2Method', previous);
            else delete Number.prototype.phase2Method;
        }
    });
}
