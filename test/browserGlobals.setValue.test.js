import test from "node:test";
import assert from "node:assert/strict";
import { browserGlobals } from "../src/core/browserGlobals.js";

test("$setValue waits for the element setter and returns its resolved value", async () => {
    const calls = [];
    const element = {
        async setValue(...args) {
            await Promise.resolve();
            calls.push(args);
            return "updated";
        }
    };

    const result = await browserGlobals.setValue.call({ element }, "next", { dispatch: false });

    assert.equal(result, "updated");
    assert.deepEqual(calls, [["next", { dispatch: false }]]);
});

test("$setValue keeps the empty-string fallback", async () => {
    assert.equal(await browserGlobals.setValue.call({}, "next"), "");
    assert.equal(await browserGlobals.setValue.call({ element: { setValue: async () => undefined } }, "next"), "");
});
