import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSync, evaluateAsync } from "../src/server.js";
import { uid, uuid } from "@cocreate/utils";

for (const evaluate of [evaluateSync, evaluateAsync]) {
    test(`${evaluate.name}: UUID utilities use the authoritative compact implementation`, async () => {
        const generated = await evaluate({ executeAST: "$uuid()" });
        assert.match(generated, /^[0-9a-f]{32}$/);
        assert.equal(await evaluate({ executeAST: { "$uuid.decode": [generated] } }), uuid.decode(generated));
        const identifier = await evaluate({ executeAST: "$uid(8)" });
        assert.match(identifier, /^[0-9a-f]{8}$/);
        assert.equal(identifier.length, uid().length);
    });
}
