import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../src/core/index.js';
import { resolveReference, safeParse } from '../src/core/operators.js';

const thenable = value => ({ then(resolve) { resolve(value); } });

test('promise-aware references resolve roots and properties at every depth', async () => {
    const object = { nested: Promise.resolve({ value: thenable(7) }) };
    assert.equal(await evaluate({ executeAST: '$root', sandbox: { root: Promise.resolve(object) } }), object);
    assert.equal(await evaluate({ executeAST: '$root.nested.value', sandbox: { root: Promise.resolve(object) } }), 7);
    assert.equal((await resolveReference('$root.nested.value', new Map([['$root', Promise.resolve(object)]]))).value, 7);
});

test('promise-valued references work in expressions, arguments and projections', async () => {
    const records = Promise.resolve([
        Promise.resolve({ value: Promise.resolve(2) }),
        { value: thenable(3) }
    ]);
    const registry = new Map([['records', records], ['number', Promise.resolve(4)], ['math', {
        add(a, b) { assert.equal(this, registry.get('math')); return a + b; }
    }]]);
    assert.deepEqual(await safeParse('records.value', registry), [2, 3]);
    assert.equal(await safeParse('number + 1', registry), 5);
    assert.equal(await safeParse('math.add(number, records.0.value)', registry), 6);
    assert.equal(await evaluate({ executeAST: '$(root.value + 2)', sandbox: { root: Promise.resolve({ value: Promise.resolve(5) }) } }), 7);
});

test('methods and assignments use the resolved property owner', async () => {
    const child = {
        value: Promise.resolve(3),
        add(amount) { assert.equal(this, child); return amount + 1; }
    };
    const root = Promise.resolve({ child: Promise.resolve(child) });
    const registry = new Map([['root', root]]);
    assert.equal(await safeParse('root.child.add(4)', registry), 5);
    child.asyncAdd = Promise.resolve(function (amount) { assert.equal(this, child); return amount + 2; });
    assert.equal(await safeParse('root.child.asyncAdd(4)', registry), 6);
    assert.equal(await safeParse('root.child.value = 9', registry), 9);
    assert.equal(child.value, 9);
});

test('lazy loading composes with promise-valued properties and runs once', async () => {
    let loads = 0;
    const registry = new Map([['component', {
        async load() {
            loads++;
            return Promise.resolve({ nested: Promise.resolve({ value: 11 }) });
        }
    }]]);
    assert.equal((await resolveReference('$component.nested.value', registry)).value, 11);
    assert.equal(loads, 1);
});

test('rejections from Promise-aware references propagate', async () => {
    const failure = new Error('reference failed');
    await assert.rejects(evaluate({ executeAST: '$root.value', sandbox: { root: Promise.reject(failure) } }), error => error === failure);
    await assert.rejects(evaluate({ executeAST: '$(root.value + 1)', sandbox: { root: { value: Promise.reject(failure) } } }), error => error === failure);
});
