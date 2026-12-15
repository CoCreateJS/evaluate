import assert from "node:assert/strict";
import test from "node:test";
import { evaluateSync, evaluateAsync, isomorphicSandbox } from "../src/modules/evaluate/index.js";

// Import the shared evaluator directly so server registration cannot mask gaps.
test("shared native roots work without importing the server entry", async () => {
    assert.equal(evaluateSync({ executeAST: "$Promise" }), Promise);
    assert.equal(evaluateSync({ executeAST: "$crypto" }), globalThis.crypto);
    assert.equal(evaluateSync({ executeAST: "$TextEncoder" }), TextEncoder);
    assert.equal(evaluateSync({ executeAST: "$globalThis" }), globalThis);
    const result = await evaluateAsync({ executeAST: {
        encoder: { "$TextEncoder": [] },
        bytes: { "$encoder.encode": ["abc"] },
        $return: { "$crypto.subtle.digest": ["SHA-256", "$bytes"] }
    } });
    assert.equal(Buffer.from(result).toString("hex"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("native global functions retain their initialized reference", async t => {
    const fetch = isomorphicSandbox.$fetch;
    t.mock.method(globalThis, "fetch", async () => {
        throw new Error("Late replacement should not affect the registered operator");
    });
    assert.equal(isomorphicSandbox.$fetch, fetch);
    assert.equal(await evaluateAsync({ executeAST: {
        response: { "$fetch": ["data:text/plain,native%20response"] },
        $return: { "$response.text": [] }
    } }), "native response");
});
