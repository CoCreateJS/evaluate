import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAsync, evaluateSync } from "../src/core/index.js";

const when = (source, value, branch) => ({
    $if: { [source]: { $eq: { [typeof value === "number" ? `$(${value})` : value]: branch } } }
});

test("unified loop keeps large immediate iteration stack flat and handles empty input", () => {
    const items = Array.from({ length: 20_000 }, (_, index) => index);
    const seen = [];
    assert.equal(evaluateSync({
        sandbox: { items, record: value => { seen.push(value); return value; } },
        executeAST: { $for: { $items: { item: { $record: "$item" } } } }
    }), 19_999);
    assert.equal(seen.length, 20_000);
    assert.equal(seen.at(-1), 19_999);
    assert.equal(evaluateSync({
        sandbox: { items: [] },
        executeAST: { $for: { $items: { item: "$item" } } }
    }), undefined);
});

test("unified loop serializes mixed immediate and suspended body work", async () => {
    const seen = [];
    let active = 0;
    let maximumActive = 0;
    const items = [1, Promise.resolve(2), {
        then(resolve) { resolve(3); }
    }];
    const result = await evaluateAsync({
        sandbox: {
            items,
            async record(value) {
                active++;
                maximumActive = Math.max(maximumActive, active);
                await Promise.resolve();
                seen.push(value);
                active--;
                return value;
            }
        },
        executeAST: { $for: { $items: { item: { $record: { $await: "$item" } } } } }
    });

    assert.deepEqual(seen, [1, 2, 3]);
    assert.equal(maximumActive, 1);
    assert.equal(result, 3);
});

test("unified loop waits only for suspended iterations and does not repeat body reads", async () => {
    const events = [];
    const item = (id, suspend = false) => ({
        get value() {
            events.push(`read ${id}`);
            if (!suspend) return id;
            return {
                then(resolve) {
                    events.push(`start ${id}`);
                    queueMicrotask(() => {
                        events.push(`finish ${id}`);
                        resolve(id);
                    });
                }
            };
        }
    });

    const result = await evaluateAsync({
        sandbox: { items: [item(1), item(2, true), item(3)] },
        executeAST: { $for: { $items: { item: "$item.value" } } }
    });

    assert.equal(result, 3);
    assert.deepEqual(events, ["read 1", "read 2", "start 2", "finish 2", "read 3"]);
});

test("unified nested loops preserve continue, break, ordering, and return", async () => {
    const seen = [];
    const result = await evaluateAsync({
        sandbox: {
            outerItems: [1, 2],
            innerItems: [1, 2, 3, 4],
            async pause() { await Promise.resolve(); },
            record: (outer, inner) => seen.push([outer, inner])
        },
        executeAST: {
            $for: { $outerItems: { outer: {
                $for: { $innerItems: { inner: [
                    { $pause: [] },
                    when("$inner", 2, "$continue"),
                    when("$inner", 4, "$break"),
                    { $record: ["$outer", "$inner"] },
                    when("$outer", 2, when("$inner", 3, { $return: "done" }))
                ] } }
            } } }
        }
    });

    assert.equal(result, "done");
    assert.deepEqual(seen, [[1, 1], [1, 3], [2, 1], [2, 3]]);
});

test("unified while and do loops resume async conditions and bodies without replay", async () => {
    const state = { checks: 0, bodies: 0 };
    await evaluateAsync({
        sandbox: {
            state,
            async check() { state.checks++; return state.bodies < 4; },
            async work() { state.bodies++; await Promise.resolve(); }
        },
        executeAST: {
            $while: { $check: [] },
            $do: { $work: [] }
        }
    });

    assert.deepEqual(state, { checks: 5, bodies: 4 });
});

test("explicit await consumes async iterables and closes them on break and rejection", async () => {
    let closedOnBreak = false;
    async function* values() {
        try { yield 1; yield 2; yield 3; }
        finally { closedOnBreak = true; }
    }
    const result = await evaluateAsync({
        sandbox: { items: values() },
        executeAST: { $for: { $await: { $items: { item: [when("$item", 2, "$break")] } } } }
    });
    assert.deepEqual(result, [undefined]);
    assert.equal(closedOnBreak, true);

    let closedOnError = false;
    async function* failingValues() {
        try { yield 1; yield 2; }
        finally { closedOnError = true; }
    }
    await assert.rejects(evaluateAsync({
        sandbox: {
            items: failingValues(),
            async fail() { throw new Error("loop body failed"); }
        },
        executeAST: { $for: { $await: { $items: { item: { $fail: [] } } } } }
    }), /loop body failed/);
    assert.equal(closedOnError, true);
});

test("loop bodies resolve lazy dependencies once per iteration and preserve scope", async () => {
    let loads = 0;
    const seen = [];
    const lazy = {
        load() {
            loads++;
            return Promise.resolve({ value: loads });
        }
    };
    await evaluateAsync({
        sandbox: { items: ["a", "b", "c"], lazy, record: value => seen.push(value) },
        executeAST: { $for: { $items: { item: { $record: "$lazy.value" } } } }
    });

    assert.equal(loads, 3);
    assert.deepEqual(seen, [1, 2, 3]);
});
