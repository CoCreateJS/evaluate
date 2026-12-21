import assert from "node:assert/strict";
import test from "node:test";

globalThis.window = { location: {} };
globalThis.localStorage = { getItem: () => null };

const { evaluate } = await import("../src/core/index.js");
const { processOperators, getValue } = await import("../src/core/operators.js");

test("backticks stringify values without evaluating the returned text again", async () => {
    for (const value of [true, false, "true", "false", 0, 12, null, undefined,
        "$value", "a'b\"c`,()", { name: "example" }, [1, 2]]) {
        const node = { getValue: () => value };
        {
            assert.equal(await evaluate({ executeAST: "$value", node }), value);
            assert.equal(await evaluate({ executeAST: "`$value`", node }), String(value));
            assert.equal(await evaluate({ executeAST: "$(`$value`)", node }), String(value));
        }
    }
});

test("the badge ternary handles booleans and strings in AST", async () => {
    const expression = "$(`$value` === 'true' ? 'Enabled' : 'Disabled')";
    for (const [value, expected] of [[true, "Enabled"], [false, "Disabled"],
        ["true", "Enabled"], ["false", "Disabled"]]) {
        const node = { getValue: () => value };
        assert.equal(await evaluate({ executeAST: expression, node }), expected);
        assert.equal(await evaluate({
            executeAST: expression,
            node: { getValue: () => Promise.resolve(value) }
        }), expected);
    }
});

test("single and double quotes preserve operators and backticks verbatim", async () => {
    const node = { getValue: () => { throw new Error("Literal was evaluated"); } };
    for (const expression of ["'$value'", '"$value"', "'`$value`'", '"`$value`"',
        "'$setValue($value)'", '"$setValue($value)"']) {
        assert.equal(await processOperators(node, expression), expression);
        assert.equal(await evaluate({ executeAST: expression, node }), expression);
    }
    for (const expression of ["$('$value')", '$("$value")', "$concat('$value')"]) {
        assert.equal(await evaluate({ executeAST: expression, node }), "$value");
    }
});

test("backtick interpolation retains the AST sandbox and mixed literal text", async () => {
    {
        assert.equal(await evaluate({
            executeAST: "`$record.enabled`",
            sandbox: { $record: { enabled: false } }
        }), "false");
        assert.equal(await evaluate({
            executeAST: "`Hello $value`",
            node: { getValue: () => "world" }
        }), "Hello world");
        assert.equal(await evaluate({ executeAST: "`plain text`" }), "plain text");
    }
});

test("replacing an operator never modifies an identical occurrence inside quotes", async () => {
    const node = { getValue: () => "resolved" };
    {
        assert.equal(await evaluate({
            executeAST: "'$value' $value",
            node
        }), "'$value' resolved");
        assert.equal(await evaluate({
            executeAST: "'`$value`' `$value`",
            node
        }), "'`$value`' resolved");
        assert.equal(await evaluate({
            executeAST: "'$concat(\"literal\")' $concat(\"literal\")",
            node
        }), "'$concat(\"literal\")' literal");
    }
});

test("each AST evaluation removes one backtick layer before the final string conversion", async () => {
    {
        for (const layers of [2, 3, 5, 10]) {
            let expression = "`".repeat(layers) + "$value" + "`".repeat(layers);
            const node = { getValue: () => { throw new Error("Resolved before the last layer"); } };
            for (let remaining = layers - 1; remaining > 0; remaining--) {
                expression = await evaluate({ executeAST: expression, node });
                assert.equal(expression, "`".repeat(remaining) + "$value" + "`".repeat(remaining));
            }
            assert.equal(await evaluate({
                executeAST: expression,
                node: { getValue: () => true }
            }), "true");
        }
    }
});

test("backticks preserve single and double quotes at every layer", async () => {
    const node = { getValue: () => { throw new Error("Quoted operator was evaluated"); } };
    {
        for (const quoted of ["'$value'", '"$value"']) {
            assert.equal(await evaluate({
                executeAST: "`" + quoted + "`", node
            }), quoted);
            const intermediate = await evaluate({
                executeAST: "``" + quoted + "``", node
            });
            assert.equal(intermediate, "`" + quoted + "`");
            assert.equal(await evaluate({ executeAST: intermediate, node }), quoted);
        }
    }
});

test("embedded registry tokens assimilate promises and thenables", async () => {
    let calls = 0;
    const thenable = {
        then(resolve) {
            calls++;
            resolve("T");
        }
    };
    const registry = new Map([
        ["__OBJ_0__", thenable],
        ["__OBJ_1__", Promise.resolve("P")],
        ["__OBJ_2__", { name: "ordinary" }]
    ]);
    assert.equal(await getValue("A __OBJ_0__", { registry }), "A T");
    assert.equal(calls, 1);
    assert.equal(await getValue("A __OBJ_1__", { registry }), "A P");
    assert.equal(await getValue("A __OBJ_0__ __OBJ_1__ __OBJ_2__", {
        registry
    }), 'A T P {"name":"ordinary"}');
    assert.equal(calls, 2);
});
