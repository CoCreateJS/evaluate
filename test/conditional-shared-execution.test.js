import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAsync, evaluateSync } from "../src/core/index.js";

test("conditional execution stays immediate for synchronous conditions and branches", () => {
    let calls = 0;
    const result = evaluateSync({
        executeAST: {
            $if: {
                $condition: {
                    $eq: {
                        "$true": "$(callback())",
                        $else: "not selected"
                    }
                }
            }
        },
        sandbox: {
            condition: true,
            callback() {
                calls++;
                return 9;
            }
        }
    });

    assert.equal(result, 9);
    assert.equal(calls, 1);
});

test("async conditional execution assimilates a scoped thenable once", async () => {
    let thenCalls = 0;
    const value = {
        then(resolve) {
            thenCalls++;
            resolve(1);
        }
    };

    const result = await evaluateAsync({
        executeAST: {
            $if: {
                $value: {
                    $eq: {
                        "$(1)": 7,
                        $else: 0
                    }
                }
            }
        },
        sandbox: { value }
    });

    assert.equal(result, 7);
    assert.equal(thenCalls, 1);
});
