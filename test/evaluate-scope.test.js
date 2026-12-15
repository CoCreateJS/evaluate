import assert from "node:assert/strict";
import test from "node:test";
import { evaluateAST, evaluateAsync, evaluateSync, init } from "../src/server.js";

const records = [{ name: "Ada" }, { name: "Grace" }];
const payload = {
    execute: "db.object.read",
    object: records,
    data: { object: records }
};

for (const evaluate of [evaluateSync, evaluateAsync, evaluateAST]) {
    test(`${evaluate.name}: local scope shadows payload data and preserves the envelope`, async () => {
        const scope = { object: records[1] };
        assert.equal(await evaluate({ executeAST: "$object.name", payload, scope }), "Grace");
        assert.equal(await evaluate({ executeAST: "$payload.object.0.name", payload, scope }), "Ada");
        assert.equal(await evaluate({ executeAST: "$payload.object.1.name", payload, scope }), "Grace");
    });
}

test("local scope does not replace registered server roots or reserved payload roots", async () => {
    const result = await evaluateAsync({
        executeAST: {
            local: "$object.name",
            envelope: "$payload.object.0.name",
            operation: "$execute"
        },
        payload,
        scope: {
            object: records[1],
            payload: { wrong: true },
            $payload: { wrong: true },
            execute: "wrong",
            $execute: "wrong"
        }
    });

    assert.deepEqual(result, {
        local: "Grace",
        envelope: "Ada",
        operation: "db.object.read"
    });
});

test("scope leaves existing sandbox, payload, and derived-data precedence unchanged", async () => {
    const result = await evaluateAsync({
        executeAST: "$record.name",
        sandbox: { record: { name: "Sandbox" } },
        payload: {
            execute: "missing.read",
            record: { name: "Payload" },
            data: { record: { name: "Derived" } }
        }
    });

    assert.equal(result, "Derived");
});

test("explicit request and response scope survive when payload omits those roots", async () => {
    init({ db: { execute() {} }, send() {}, kms: {} });
    const request = { rawBody: Buffer.from("original") };
    const response = { writableEnded: false };
    const requestUrl = new URL("https://tenant.example/webhooks/provider");
    const result = await evaluateAsync({
        executeAST: {
            request: "$request",
            response: "$response",
            requestUrl: "$requestUrl"
        },
        payload: { organizationId: "tenant", host: "tenant.example" },
        scope: { request, response, requestUrl }
    });

    assert.equal(result.request, request);
    assert.equal(result.response, response);
    assert.equal(result.requestUrl, requestUrl);
    assert.equal(result.request.rawBody.toString(), "original");
});

test("local scope overrides payload request and response roots", async () => {
    init({ db: { execute() {} }, send() {}, kms: {} });
    const payloadRequest = { id: "payload" };
    const payloadResponse = { id: "payload" };
    const result = await evaluateAsync({
        executeAST: { request: "$request", response: "$response" },
        payload: { request: payloadRequest, response: payloadResponse },
        scope: { request: { id: "scope" }, response: { id: "scope" } }
    });

    assert.notEqual(result.request, payloadRequest);
    assert.notEqual(result.response, payloadResponse);
    assert.equal(result.request.id, "scope");
    assert.equal(result.response.id, "scope");
});

test("requestUrl scope does not replace native Node URL globals", async () => {
    init({ db: { execute() {} }, send() {}, kms: {} });
    const result = await evaluateAsync({
        executeAST: { urlModule: "$node.url", URLConstructor: "$URL" },
        payload: {},
        scope: { requestUrl: new URL("https://tenant.example/") }
    });

    assert.equal(result.urlModule.URL, URL);
    assert.equal(result.URLConstructor, URL);
});
