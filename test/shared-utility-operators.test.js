import assert from "node:assert/strict";
import test from "node:test";
import { evaluateAsync as evaluateServer } from "../src/server.js";
import { evaluateAsync as evaluateBrowser } from "../src/client.js";

for (const [environment, evaluate] of [
    ["server", evaluateServer],
    ["browser", evaluateBrowser]
]) {
    test(`${environment} evaluator exposes the shared Utils operators`, async () => {
        assert.deepEqual(await evaluate({ executeAST: { "$documentSelector": ["legacy-id"] } }), { _id: "legacy-id" });
        assert.equal(await evaluate({ executeAST: { "$objectToSearchParams": [{ q: "a b", tag: ["one", "two"] }] } }), "?q=a+b&tag=one&tag=two");
        assert.deepEqual(await evaluate({ executeAST: { "$searchParamsToObject": ["?tag=one&tag=two"] } }), { tag: ["one", "two"] });
        const xml = await evaluate({ executeAST: { "$xmlToObject": ["<root><item>value</item></root>"] } });
        assert.deepEqual(JSON.parse(JSON.stringify(xml)), { root: { item: "value" } });
        assert.equal(await evaluate({ executeAST: { "$objectToXml": [{ root: { item: "value" } }] } }), "<root><item>value</item></root>");
    });
}
