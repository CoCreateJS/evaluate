import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSync, evaluateAsync, init, registerASTGlobals, processOperators, processOperatorsAsync } from "../src/server.js";
import { customOperators, globalOperatorNames } from "../src/modules/evaluate/operators.js";

const fakeServer = {
    organizationId: "server-organization",
    host: "server.example",
    db: { execute() {} },
    send() {}
};

for (const evaluate of [evaluateSync, evaluateAsync]) {
    test(`${evaluate.name}: missing context remains unresolved across progressive structured passes`, async () => {
        init(fakeServer);
        const value = {
            organizationId: "$organizationId",
            host: "$host",
            timestamp: "$Date.now()",
            nested: [{ organizationId: "$organizationId", text: "org={{$organizationId}} host={{$host}}" }]
        };
        try {
            const first = await evaluate({ executeAST: value });
            assert.equal(first.organizationId, "$organizationId");
            assert.equal(first.host, "$host");
            assert.notEqual(first.timestamp, "$Date.now()");
            Object.assign(value, first);

            const second = await evaluate({ executeAST: value, payload: { organizationId: "org-1" } });
            assert.equal(second.organizationId, "org-1");
            assert.equal(second.host, "$host");
            assert.equal(second.timestamp, first.timestamp);
            Object.assign(value, second);

            const third = await evaluate({ executeAST: value, payload: { organizationId: "org-1", host: "tenant.example" } });
            assert.equal(third.organizationId, "org-1");
            assert.equal(third.host, "tenant.example");
            assert.equal(third.timestamp, first.timestamp);
            assert.deepEqual(third.nested[0], {
                organizationId: "org-1",
                text: "org=org-1 host=tenant.example"
            });
        } finally {
            registerASTGlobals({ $server: undefined });
        }
    });

    test(`${evaluate.name}: supplied falsy and undefined values differ from missing references`, async () => {
        init(fakeServer);
        try {
            const result = await evaluate({
                payload: { organizationId: null, host: false, zero: 0, empty: "", explicit: undefined },
                sandbox: { nil: null, flag: false, count: 0, blank: "", explicit: undefined },
                executeAST: {
                    values: ["$organizationId", "$host", "$zero", "$empty", "$explicit", "$nil", "$flag", "$count", "$blank", "$missing"],
                    nested: { missingPath: "$payload.absent.child", explicit: "$payload.explicit" },
                    interpolation: "[$missing] [{{$blank}}] [{{$count}}]"
                }
            });
            assert.deepEqual(result.values, [null, false, 0, "", undefined, null, false, 0, "", "$missing"]);
            assert.equal(result.nested.missingPath, "$payload.absent.child");
            assert.equal(result.nested.explicit, undefined);
            assert.equal(result.interpolation, "[$missing] [] [0]");
            assert.equal(await evaluate({ executeAST: "$missing" }), "$missing");

            const operator = "$contextPresenceUndefined";
            customOperators.set(operator, () => undefined);
            globalOperatorNames.add(operator);
            try {
                assert.equal(await evaluate({ executeAST: { [operator]: [] } }), undefined);
            } finally {
                customOperators.delete(operator);
                globalOperatorNames.delete(operator);
            }
        } finally {
            registerASTGlobals({ $server: undefined });
        }
    });

    test(`${evaluate.name}: string expressions preserve missing roots and resolve later supplied roots`, async () => {
        init(fakeServer);
        try {
            assert.equal(await evaluate({ executeAST: "$organizationId" }), "$organizationId");
            assert.equal(await evaluate({ executeAST: "$host" }), "$host");
            assert.equal(await evaluate({ executeAST: "tenant=$organizationId", payload: { organizationId: "org-2" } }), "tenant=org-2");
            assert.equal(await evaluate({ executeAST: "host=$host", payload: { host: "tenant.example" } }), "host=tenant.example");
        } finally {
            registerASTGlobals({ $server: undefined });
        }
    });
}

test("registered falsy and undefined operators remain distinct from missing operators", async () => {
    registerASTGlobals({
        $operatorPresenceUndefined: undefined,
        $operatorPresenceReturnsUndefined: () => undefined,
        $operatorPresenceFalse: false,
        $operatorPresenceZero: 0,
        $operatorPresenceEmpty: ""
    });
    for (const evaluate of [evaluateSync, evaluateAsync]) {
        assert.equal(await evaluate({ executeAST: "$operatorPresenceUndefined()" }), undefined);
        assert.equal(await evaluate({ executeAST: "$operatorPresenceReturnsUndefined()" }), undefined);
        assert.equal(await evaluate({ executeAST: "$operatorPresenceFalse()" }), false);
        assert.equal(await evaluate({ executeAST: "$operatorPresenceZero()" }), 0);
        assert.equal(await evaluate({ executeAST: "$operatorPresenceEmpty()" }), "");
        assert.equal(await evaluate({ executeAST: "$operatorPresenceMissing()" }), "$operatorPresenceMissing()");
    }
    assert.equal(processOperators(null, "$operatorPresenceUndefined()"), undefined);
    assert.equal(await processOperatorsAsync(null, "$operatorPresenceReturnsUndefined()"), undefined);
});
