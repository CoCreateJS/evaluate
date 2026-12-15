# API

## Public package exports

Import from `@cocreate/evaluate`. The package root selects the server entry for Node and Deno conditions, the client entry for the browser condition, and the server entry by default. Deno compatibility has not been independently verified.

| Export | Contract |
| --- | --- |
| Default export | Asynchronous evaluator; Node entry also exposes `.init`. |
| `evaluateSync(options = {})` | Synchronous structured or string evaluation. Not an await boundary. |
| `evaluateAsync(options = {})` | Asynchronous evaluation, awaiting supported operations. |
| `evaluateAST({ node, executeAST, payload, sandbox, scope })` | Async convenience wrapper. |
| `registerASTGlobals(globals)` | Register named roots in the shared evaluator scope. |
| `resolveExecution(payload)` | Return `payload?.execute`. |
| `isomorphicSandbox` | Shared globals scope. |
| `init(server)` | Server entry only: register trusted `$server` and return the async evaluator. |
| `customOperators` | Mutable Map of registered string operators. |
| `processOperators` / `processOperatorsAsync` | Lower-level string operator helpers. |

## Evaluation options

| Option | Meaning |
| --- | --- |
| `executeAST` | String, native value, array or structured operation to evaluate. |
| `payload` | Request envelope, used to derive reserved roots and server context. |
| `sandbox` | Additional named bindings, supplied as an object or Map. |
| `scope` | Evaluation-local named bindings, supplied as an object or Map. These can shadow payload-derived roots. |
| `node` | Optional host node for node-aware operations; also internal fallback when executeAST is undefined. |

The current data lookup is `payload[execute.split('.')[0]] || payload.data` when `execute` is a string; otherwise it falls back to `payload.data`. This is a truthiness fallback, not a nullish or own-property lookup. The evaluator does not select a different path segment based on the method name.

Roots are added from sandbox, payload and derived data, then evaluation-local `scope` roots. Scope roots can shadow payload-derived names for a single evaluation. Registered base roots and initialized server roots retain precedence. Reserved `payload`, `data`, `execute` and their dollar-prefixed aliases are set explicitly, including when undefined. Supply authorization data through `payload`, not a competing sandbox binding. Referenced objects may be mutated; evaluation is not a deep copy or transaction.

Use `scope` to evaluate a current record while keeping its containing request envelope available through `$payload`:

```js
const payload = {
    execute: "db.object.read",
    object: [{ name: "Ada" }, { name: "Grace" }]
};

evaluateSync({
    executeAST: "$object.name",
    payload,
    scope: { object: payload.object[0] }
}); // "Ada"
// `$payload.object` still refers to both records.
```

```js
const payload = { data: { authorize: false } };
evaluateSync({ payload, executeAST: { "$data.authorize": true } });
// payload.data.authorize === true
```

## Operator helpers

```js
processOperators(element, value, exclude = [], parent, params = [], objectRegistry = new Map())
processOperatorsAsync(element, value, exclude = [], parent, params = [], objectRegistry = new Map())
```

`element` is the optional host, `value` is the input, `exclude` lists operator names to skip, `parent` controls nested processing/unpacking, `params` is a mutable parameter collection, and `objectRegistry` carries named bindings and internal native-value tokens. Prefer a fresh registry per independent execution. The synchronous helper can return a pending descriptor `{ value, params, objectRegistry }` when encountering promises; the asynchronous helper resumes supported pending operations. `$param` collects arguments rather than acting as an ordinary interpolated value. Complex parent propagation and multi-stage asynchronous parameter collection are not fully verified.

## Results and failures

Standalone references may return native values, including objects, functions, null and undefined. Interpolation produces text. Unknown operators may remain unresolved. Malformed math returns null at the internal parser boundary and can become an empty string at the operator boundary; it is not guaranteed to throw. Structured errors and explicit `$throw` can propagate. Do not use truthiness of arbitrary returned text as an authorization decision; require an explicit authorized state and handle failures at the caller boundary. Validation does not roll back effects of valid operations.

### Density clustering

`Density.cluster(points, options)` uses the neighborhood options and returns `{labels, count}`. Noise is `-1`, cluster IDs start at zero, and ambiguous border points follow input order. Core eligibility is based on count, not weight. The implementation is exact, quadratic in distance comparisons and linear in auxiliary storage. Available through the existing shared namespace; direct helper imports come from `@cocreate/utils`.
