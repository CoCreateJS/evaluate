import assert from "node:assert/strict";
import test from "node:test";
import { evaluateAST, evaluateAsync, evaluateSync } from "../src/server.js";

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
