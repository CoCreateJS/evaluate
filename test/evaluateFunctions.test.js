import assert from "node:assert/strict";
import test from "node:test";
import { evaluate } from "../src/core/index.js";

const name = "evaluate";
{
    test(`${name}: $function callback returns resolved values through async evaluation`, async () => {
        const callback = await evaluate({
            executeAST: { $function: { params: ["value"], body: "$value" } }
        });
        assert.equal(await callback("Returned value"), "Returned value");
        const promise = Promise.resolve("Promise returned without awaiting");
        assert.equal(await callback(promise), "Promise returned without awaiting");
    });

    test(`${name}: $async creates a deferred async callback that can await`, async () => {
        let calls = 0;
        const callback = await evaluate({
            sandbox: { record(value) { calls++; return value; } },
            executeAST: {
                $async: {
                    $function: {
                        params: ["value"],
                        body: { $record: { $await: "$value" } }
                    }
                }
            }
        });
        assert.equal(calls, 0);
        const result = callback(Promise.resolve("Awaited value"));
        assert.ok(result instanceof Promise);
        assert.equal(await result, "Awaited value");
        assert.equal(calls, 1);
        assert.deepEqual(await Promise.all([callback(Promise.resolve("A")), callback(Promise.resolve("B"))]), ["A", "B"]);
    });

    for (const isAsync of [false, true]) {
        test(`${name}: ${isAsync ? "$async" : "$function"} preserves scope, parameters, and binding`, async () => {
            const definition = {
                $function: {
                    params: ["value"],
                    bind: "$receiver",
                    body: { $concat: [["$prefix", ": ", "$this.label", ": ", "$value"]] }
                }
            };
            const callback = await evaluate({
                sandbox: { receiver: { label: "Bound" }, prefix: "Captured" },
                executeAST: isAsync ? { $async: definition } : definition
            });
            const result = callback("result");
            assert.ok(result instanceof Promise);
            assert.equal(await result, "Captured: Bound: result");
        });
    }

    test(`${name}: ordinary and explicitly async AST function errors reject`, async () => {
        const definition = { $function: { body: { $throw: "Defined failure" } } };
        const syncCallback = await evaluate({ executeAST: definition });
        await assert.rejects(syncCallback(), /Defined failure/);
        const asyncCallback = await evaluate({ executeAST: { $async: definition } });
        await assert.rejects(asyncCallback(), /Defined failure/);
    });

    test(`${name}: $await in an ordinary callback requires explicit $async`, async () => {
        const callback = await evaluate({
            executeAST: { $function: { params: ["value"], body: { $await: "$value" } } }
        });
        assert.equal(await callback(Promise.resolve("value")), "value");
    });

    test(`${name}: removed async flags and invalid wrappers fail clearly`, async () => {
        for (const async of [true, false]) {
            await assert.rejects(async () => await evaluate({
                executeAST: { $function: { async, body: "value" } }
            }), /wrap '\$function' in '\$async'/);
        }
        for (const wrapped of [null, [], "value", {}, { body: "value" }, { $function: { body: "value" }, extra: true }]) {
            await assert.rejects(async () => await evaluate({ executeAST: { $async: wrapped } }), /nested '\$function'/);
        }
    });
}

test("async initialization still awaits existing library functions", async () => {
    const library = { async initialize() { return { ready: true }; } };
    const result = await evaluate({
        sandbox: { library },
        executeAST: { "$library.initialize": [] }
    });
    assert.deepEqual(result, { ready: true });
});

test("an AST callback highlights supported code and returns a fallback", async () => {
    const calls = [];
    const grammar = { keyword: /const/ };
    const Prism = {
        languages: { javascript: grammar },
        highlight(code, receivedGrammar, language) {
            assert.equal(this, Prism);
            assert.equal(receivedGrammar, grammar);
            calls.push({ code, language });
            return "<span>Highlighted</span>";
        }
    };
    const callback = await evaluate({
        sandbox: { Prism },
        executeAST: {
            $function: {
                params: ["code", "language"],
                body: {
                    grammar: { $getObjectValue: ["$Prism.languages", "$language"] },
                    $return: {
                        $if: {
                            $grammar: {
                                $eq: {
                                    $undefined: "",
                                    $else: { "$Prism.highlight": ["$code", "$grammar", "$language"] }
                                }
                            }
                        }
                    }
                }
            }
        }
    });
    assert.equal(await callback("const value = 1;", "javascript"), "<span>Highlighted</span>");
    assert.equal(await callback("<button>", "unknown"), "");
    assert.equal(await callback("<button>", ""), "");
    assert.equal(await callback("const other = 2;", "javascript"), "<span>Highlighted</span>");
    assert.equal(calls.length, 2);
});
