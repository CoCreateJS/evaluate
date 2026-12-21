import assert from "node:assert/strict";
import test from "node:test";
import { evaluate } from "../src/core/index.js";

test("AST preserves explicit undefined and null operators", async () => {
    const node = {};

    assert.equal(await evaluate({ executeAST: "$undefined", node }), undefined);
    assert.equal(await evaluate({ executeAST: "$null", node }), null);
    assert.equal(await evaluate({ executeAST: "$undefined", node }), undefined);
    assert.equal(await evaluate({ executeAST: "$null", node }), null);
});

test("AST preserves an unknown operator instead of treating it as undefined", async () => {
    const node = {};

    assert.equal(await evaluate({ executeAST: "$unknownOperator", node }), "$unknownOperator");
    assert.equal(
        await evaluate({ executeAST: "$unknownOperator", node }),
        "$unknownOperator"
    );
});
