import assert from "node:assert/strict";
import test from "node:test";
import { evaluateAsync, init } from "../src/server.js";

test("shared utility operators resolve through Evaluate", async () => {
    assert.deepEqual(await evaluateAsync({ executeAST: { "$documentSelector": ["legacy-id"] } }), { _id: "legacy-id" });
    assert.equal(await evaluateAsync({ executeAST: { "$objectToSearchParams": [{ q: "a b", tag: ["one", "two"] }] } }), "?q=a+b&tag=one&tag=two");
    assert.deepEqual(await evaluateAsync({ executeAST: { "$searchParamsToObject": ["?tag=one&tag=two"] } }), { tag: ["one", "two"] });
    assert.deepEqual(JSON.parse(JSON.stringify(await evaluateAsync({ executeAST: { "$xmlToObject": ["<root><item>value</item></root>"] } }))), { root: { item: "value" } });
    assert.equal(await evaluateAsync({ executeAST: { "$objectToXml": [{ root: { item: "value" } }] } }), "<root><item>value</item></root>");
});

test("server fetch operator preserves native Response buffering and streaming", async () => {
    const requests = [];
    const nativeFetch = globalThis.fetch;
    const server = {
        fetch: async (...args) => {
            requests.push(args);
            return new Response(new ReadableStream({
                start(controller) {
                    controller.enqueue(new TextEncoder().encode("streamed body"));
                    controller.close();
                }
            }), { headers: { "content-type": "text/plain" } });
        }
    };
    const evaluate = init(server);
    const response = await evaluate({ executeAST: { "$fetch": ["https://service.example.test"] } });
    assert.ok(response instanceof Response);
    assert.equal(await response.text(), "streamed body");

    const chunk = await evaluate({ executeAST: {
        body: { "$fetch": ["https://service.example.test/stream"] },
        reader: { "$body.body.getReader": [] },
        $return: { "$reader.read": [] }
    } });
    assert.equal(new TextDecoder().decode(chunk.value), "streamed body");
    assert.equal(chunk.done, false);
    assert.equal(requests.length, 2);
    assert.equal(await evaluate({ executeAST: "$globalThis.fetch" }), nativeFetch);
});

test("server KMS exposes managed operations and security helpers", async () => {
    const kms = {
        security: { signHmac: (value) => `signed:${value}` },
        encrypt: (value) => `encrypted:${value}`
    };
    const evaluate = init({ kms });
    assert.equal(await evaluate({ executeAST: { "$kms.encrypt": ["value"] } }), "encrypted:value");
    assert.equal(await evaluate({ executeAST: { "$kms.security.signHmac": ["value"] } }), "signed:value");
});

test("tenant service bindings keep payload scope over operation fields", async () => {
    const requests = [];
    const evaluate = init({
        db: { execute: async request => { requests.push(request); return request; } },
        send: async request => { requests.push(request); return request; }
    });
    await evaluate({
        executeAST: {
            database: { "$db.execute": [{ execute: "db.object.read", organizationId: "forged", host: "forged.test" }] },
            $return: { "$socket.send": [{ execute: "notification", organizationId: "forged", host: "forged.test" }] }
        },
        payload: { organizationId: "trusted-org", host: "tenant.example.test" }
    });
    assert.deepEqual(requests.map(({ organizationId, host }) => ({ organizationId, host })), [
        { organizationId: "trusted-org", host: "tenant.example.test" },
        { organizationId: "trusted-org", host: "tenant.example.test" }
    ]);
});
