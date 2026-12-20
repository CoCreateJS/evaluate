import assert from "node:assert/strict";
import test from "node:test";
import { evaluateAsync, evaluateSync } from "../src/core/index.js";

test("structured operators stay immediate and preserve their owner", () => {
    const observed = [];
    const sandbox = {
        tools: { marker: 9, add(value) { observed.push(this.marker); return value + this.marker; } }
    };
    assert.equal(evaluateSync({ executeAST: { "$tools.add": 3 }, sandbox }), 12);
    assert.deepEqual(observed, [9]);
});

test("async structured arguments and results run once through nested operators", async () => {
    const events = [];
    const sandbox = {
        tools: {
            async source() { events.push("source"); await Promise.resolve(); return 4; },
            async add(value) { events.push(`add:${value}`); await Promise.resolve(); return value + 2; },
            finish(value) { events.push(`finish:${value}`); return value * 3; }
        }
    };
    const value = await evaluateAsync({
        executeAST: { "$tools.finish": { "$tools.add": { $await: { "$tools.source": [] } } } },
        sandbox
    });
    assert.equal(value, 18);
    assert.deepEqual(events, ["source", "add:4", "finish:6"]);
});

test("explicit await assimilates custom thenables and keeps its async boundary", async () => {
    const events = [];
    let thenCalls = 0;
    const thenable = { then(resolve) { thenCalls++; events.push("then"); resolve(7); } };
    const pending = evaluateAsync({ executeAST: { $await: "$value" }, sandbox: { value: thenable } });
    let settled = false;
    pending.then(() => { settled = true; });
    assert.equal(settled, false);
    assert.equal(await pending, 7);
    assert.equal(thenCalls, 1);
});

test("nullish selection short-circuits and preserves undefined candidates", async () => {
    const events = [];
    const sandbox = {
        tools: {
            first() { events.push("first"); return undefined; },
            second() { events.push("second"); return null; },
            third() { events.push("third"); return 11; }
        }
    };
    assert.equal(await evaluateAsync({ executeAST: { $null: [{ "$tools.first": [] }, { "$tools.second": [] }, { "$tools.third": [] }, { "$tools.never": [] }] }, sandbox }), 11);
    assert.deepEqual(events, ["first", "second", "third"]);
});

test("multi-key structured objects preserve sequential operator and assignment order", async () => {
    const events = [];
    const sandbox = {
        tools: {
            async first() { events.push("first:start"); await Promise.resolve(); events.push("first:end"); return 2; },
            second(value) { events.push(`second:${value}`); return value + 1; }
        }
    };
    const value = await evaluateAsync({
        sequential: true,
        sandbox,
        executeAST: {
            result: { "$tools.first": [] },
            next: { "$tools.second": "$result" }
        }
    });
    assert.deepEqual(events, ["first:start", "first:end", "second:2"]);
    assert.deepEqual(value, { result: 2, next: 3 });
});

test("operator suspension inside a conditional and loop does not replay work", async () => {
    const events = [];
    const result = await evaluateAsync({
        sandbox: {
            items: [1, 2, 3],
            tools: { async double(value) { events.push(value); await Promise.resolve(); return value * 2; } }
        },
        executeAST: {
            $for: { $items: { item: {
                $if: { "$item": { $eq: { "$(1)": { "$tools.double": "$item" }, $else: 0 } } }
            } } }
        }
    });
    assert.deepEqual(events, [1]);
    assert.equal(result, 0);
});

test("rejected structured operator promises propagate without retrying the operator", async () => {
    let calls = 0;
    await assert.rejects(evaluateAsync({
        executeAST: { "$tools.fail": [] },
        sandbox: { tools: { fail() { calls++; return Promise.reject(new Error("operator failed")); } } }
    }), /operator failed/);
    assert.equal(calls, 1);
});
