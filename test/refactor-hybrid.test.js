import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSync, evaluateAsync } from '../src/modules/evaluate/index.js';
import { getValue } from '../src/modules/evaluate/operators.js';

for (const evaluate of [evaluateSync, evaluateAsync]) {
    test(`${evaluate.name}: hybrid order calculation and assignment`, async () => {
        const order = { price: 25, quantity: 4, discount: 10, tax: .13, shipping: 5 };
        const expression = '$(round((max(order.price * order.quantity - order.discount, 0) * (1 + order.tax) + (order.quantity >= 10 ? 0 : order.shipping)) * 100) / 100)';
        const result = await evaluate({ sandbox: { order }, executeAST: { '$order.total': expression } });
        assert.equal(result, 106.7);
        assert.equal(order.total, 106.7);
    });
    test(`${evaluate.name}: structured call with inline argument`, async () => {
        assert.equal(await evaluate({ executeAST: { '$Math.max': ['$(2 * 5)', 20] } }), 20);
    });
}
test('getValue preserves native reference identity and literal values', () => {
    const data = { items: [1, 2] };
    assert.equal(getValue('$data.items', { registry: new Map([['data', data]]) }), data.items);
    assert.equal(getValue('literal'), 'literal');
});
