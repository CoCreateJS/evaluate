import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSync, evaluateAsync } from '../src/modules/evaluate/index.js';
import { safeParse, getValue, processOperators } from '../src/modules/evaluate/operators.js';

for (const evaluate of [evaluateSync, evaluateAsync]) {
    test(`${evaluate.name}: shared method receiver across representations`, async () => {
        const counter = { total: 3, add(n) { this.total += n; return this.total; } };
        assert.equal(await evaluate({ sandbox: { counter }, executeAST: '$(counter.add(4))' }), 7);
        assert.equal(await evaluate({ sandbox: { counter }, executeAST: { '$counter.add': [5] } }), 12);
        assert.equal(counter.total, 12);
    });
    test(`${evaluate.name}: native references and nested assignment`, async () => {
        const record = { nested: { count: 1 }, items: [{ count: 2 }] };
        assert.equal(await evaluate({ sandbox: { record }, executeAST: '$record.items[0]' }), record.items[0]);
        assert.equal(await evaluate({ sandbox: { record }, executeAST: '$(record.nested.count = 8)' }), 8);
        assert.equal(await evaluate({ sandbox: { record }, executeAST: { '$record.nested.count': 9 } }), 9);
        assert.equal(record.nested.count, 9);
    });
}
test('string parser retains projected reads and method receivers', () => {
    const items = [{ nested: { n: 2 }, get() { return this.nested.n; } }, { nested: { n: 3 }, get() { return this.nested.n; } }];
    const registry = new Map([['items', items]]);
    assert.deepEqual(safeParse('items.nested.n', registry), [2, 3]);
    assert.deepEqual(safeParse('items.get()', registry), [2, 3]);
});
test('structured constructors preserve native instances', async () => {
    class Plugin { constructor(options) { this.options = options; } }
    const options = { enabled: true };
    for (const evaluate of [evaluateSync, evaluateAsync]) {
        const instance = await evaluate({ sandbox: { Plugin, options }, executeAST: { '$Plugin': '$options' } });
        assert.ok(instance instanceof Plugin);
        assert.equal(instance.options, options);
    }
});
test('backtick values preserve nullish and async registry references', async () => {
    const registry = new Map([['record', { value: null }], ['pending', Promise.resolve(true)]]);
    assert.equal(getValue('`$record.value`', { registry }), 'null');
    assert.equal(await getValue("$(`$pending` === 'true' ? 'yes' : 'no')", { registry, async: true }), 'yes');
});
test('shared operators retain their argument semantics', () => {
    assert.equal(processOperators(null, '$add(1, 2, 3)'), 6);
    assert.equal(processOperators(null, '$round(1.234, 2)'), 1.23);
});
