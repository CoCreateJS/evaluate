# CoCreate Evaluate

`@cocreate/evaluate` is a declarative execution language for browser and Node.js applications. It supports two complementary representations: OperatorJS strings for references, calculations, calls and interpolation, and structured Evaluate (AST) for composition, assignments, control flow and workflows. Both can be combined in the same evaluation and share reference resolution and invocation mechanisms. The language interprets its own expression grammar and structured data; it is not a general JavaScript source interpreter or a security sandbox.

```js
import { evaluateAsync } from '@cocreate/evaluate';

const result = await evaluateAsync({
    executeAST: { '$concat': ['Hello, ', '$name'] },
    sandbox: { '$name': 'CoCreate' }
});
```

The package exports `evaluateSync` and `evaluateAsync` as the primary evaluators. Use the
async evaluator when AST operations may await asynchronous functions. Pass the
request envelope as `payload`; use `sandbox` only for additional roots that are
not already part of that envelope or the evaluator's default context:

```js
await evaluateAsync({
    node: element,
    sandbox: { '$loadRecord': loadRecord, '$recordId': 'record-123' },
    executeAST: {
        record: { '$loadRecord': ['$recordId'] },
        '$return': '$record'
    }
});
```

Use `scope` for values local to one evaluation. Local scope roots can shadow
payload-derived roots while `$payload` continues to reference the original
envelope. Registered globals, trusted server roots and reserved `$payload`,
`$data` and `$execute` roots keep their precedence.

## Package entry points

Node.js selects the server entry, and browser bundlers select the client entry
from the same package root. Each entry registers the built-in roots for its
environment.

```js
import Evaluate, { evaluateSync, evaluateAsync } from "@cocreate/evaluate";

const result = await Evaluate({ executeAST: "$value" });
```

The Node.js entry can be bound once to the initialized server context. Server
evaluations then receive the server context and its services as default roots.
Pass the request envelope as `payload`; Evaluate resolves the operation and
data roots from it:

```js
import evaluate from "@cocreate/evaluate";

server.evaluate = evaluate.init(server);
const result = await server.evaluate({ executeAST, payload });
```

The operation is `payload.execute`. Its data root is
`payload[operation.split(".")[0]] || payload.data`.

## Evaluator API

| Export | Description |
| --- | --- |
| `Evaluate(options)` (default) | Async evaluator selected for the current environment. |
| `init(server)` (Node.js) | Bind the trusted server context as the default `$server` root. |
| `evaluateSync(options)` | Evaluate an AST synchronously. |
| `evaluateAsync(options)` | Evaluate an AST and await asynchronous operations. |
| `evaluateAST(options)` | Async evaluator alias accepting `node`, `executeAST`, `payload`, `sandbox`, and `scope`. |
| `resolveExecution(payload)` | Resolve `payload.execute`. |
| `registerASTGlobals(globals)` | Register additional named roots in the active evaluator scope. |
| `processOperators(element, value, ...)` | Resolve CoCreate operator expressions synchronously. |
| `processOperatorsAsync(element, value, ...)` | Resolve CoCreate operator expressions asynchronously. |
| `customOperators` | Registry used by the operator evaluator. |
| `isomorphicSandbox` | Shared base scope for browser and server environments. |

Both evaluators accept an options object with `executeAST`, optional `payload`,
`node`, `sandbox`, and `scope` fields. Evaluate derives its data root from the
payload; `scope` supplies evaluation-local values that may shadow payload-derived
roots without replacing registered or reserved roots. See the [API specification](specifications/api.md)
and [architecture](specifications/architecture.md) for details.

## Syntax and capabilities

CoCreate Evaluate accepts strings, native values and JSON-compatible structures with named `$` operations. It
supports nested values, property access and assignment, conditionals, functions,
iteration, and control flow such as `$return`, `$break`, and `$continue`. The
available roots depend on the environment: shared JavaScript and Web APIs are
available in both, browser roots are registered in a browser, and documented
Node.js modules are registered by the server entry.

The evaluator parses its own expression syntax, not arbitrary JavaScript source. Calls resolve from
registered roots, additional sandbox bindings, or values constructed by the AST.
Server roots expose process capabilities; they are not a security boundary
around workflow execution.

### OperatorJS and hybrid expressions

```js
const object = { firstName: "Frankie", lastName: "Pagan", quantity: 10 };
const sandbox = { object };
evaluateSync({ executeAST: "$object.quantity", sandbox }); // 10 (number)
evaluateSync({ executeAST: "$object.firstName $object.lastName", sandbox }); // "Frankie Pagan"
evaluateSync({ executeAST: "width: $(object.quantity * 5)px;", sandbox }); // "width: 50px;"
evaluateSync({ executeAST: { "$object.total": "$(object.quantity * 5)" }, sandbox }); // 50
```

A standalone resolved reference preserves its native value and object identity. Embedded references interpolate into surrounding text. Ordinary text is not parsed as mathematics; `$()` explicitly selects the expression grammar. Logical AND binds more tightly than OR; supported conditional branches short-circuit, including nested operators. See the [language specification](specifications/evaluate.md) for syntax, validation and limitations.

### Assign nested AST results

A dotted operator key identifies a property on an existing scoped object. When
that member is not a function, AST evaluates the nested value, assigns the
result to the property, and returns that result:

```js
await evaluateAsync({
    node: element,
    sandbox: { $this: element, $ExamplePlugin: ExamplePlugin },
    executeAST: {
        "$this.myInstance": { "$ExamplePlugin": ["$this", {}] }
    }
});
```

This works in both `evaluateSync` and `evaluateAsync`, including multiple sibling keys,
nested paths, numeric array indices, and `items[]` appends. AST resolves the
root from its sandbox or registry and delegates writes to `dotNotationToObject`.
The root object must exist; missing parent objects are created by the shared
helper. Its conventions apply: `undefined` deletes a property, and assigning
`undefined` to an indexed array entry splices that entry out.
Existing callable members retain method invocation semantics. A string such as
`"$this.myInstance"` still reads a value; ordinary keys still store values in
the AST result and scope. Returned results are not automatically assigned to
the host element by the plugin loader.

### Browser globals in AST

In browser evaluations, `$window` reads the browser window and `$CoCreate`
reads its current `window.CoCreate` namespace. Both support dotted property
reads, assignment keys, and method calls in `evaluateSync` and `evaluateAsync`:

```js
evaluateSync({ executeAST: "$window.location.origin" });
evaluateSync({ executeAST: "$CoCreate" });
await evaluateAsync({ executeAST: { "$window.exampleSettings": { enabled: true } } });
```

The globals resolve at evaluation time, so CoCreate may load after AST.
OperatorJS expressions can also use `$($window.innerWidth)` and
`$($CoCreate.someProperty)`, or the browser's normal `window` and `CoCreate`
names inside `$()`.

### Synchronous and asynchronous callbacks

`$function` creates a synchronous callback in both `evaluateSync` and `evaluateAsync`.
Creating the callback does not execute its body. Wrap it in `$async` to create
an asynchronous callback whose body uses `evaluateAsync` and returns a Promise:

```json
{
    "$async": {
        "$function": {
            "params": ["value"],
            "body": { "$await": "$value" }
        }
    }
}
```

Both forms preserve the surrounding scope, parameters, and optional `bind`.
`$await` requires asynchronous evaluation; a synchronous callback rejects it.
A synchronous callback can still return a Promise directly without awaiting
it. Async configuration evaluation does not change a callback's declaration.

### Loop and function control

Use `"$break"` to exit the nearest `$for`, and `"$continue"` to skip the rest
of its current iteration. Both work inside nested `$if` branches:

```json
{
    "$for": {
        "$items": {
            "item": {
                "skip": {
                    "$if": {
                        "$item.status": {
                            "$eq": { "disabled": "$continue" }
                        }
                    }
                },
                "stop": {
                    "$if": {
                        "$item.status": {
                            "$eq": { "finished": "$break" }
                        }
                    }
                },
                "process": { "$processItem": "$item" }
            }
        }
    }
}
```

Object forms such as `{ "$break": true }` and `{ "$continue": false }` also
execute unconditionally. Their payloads are ignored and never evaluated.
A conditional belongs in `$if`; setting the payload to `false` does not disable
the command. These names are reserved when used as executable values or keys.

`{ "$return": value }` evaluates its value and exits the current AST function,
including through nested conditions and loops. Bare `"$return"` exits with
`undefined`. At an AST entry point outside a callback, return ends that
evaluation. Existing implicit function results remain supported.

Break and continue cannot cross a `$function` or `$async` function boundary;
using either without an enclosing loop in that function throws a `SyntaxError`.
All forms work in `evaluateSync` and `evaluateAsync`, including `$for` with `$await` in
async evaluation. Breaking or returning closes the iterator as JavaScript does.
Labeled break and continue are not supported.

Async arrays inside loop and function bodies execute in order so later steps
do not start after break, continue, or return. Other async arrays retain their
concurrent evaluation; use an object for sequential steps at an entry point.

### While and do-while loops

Put `$do` before `$while` to run the body once before testing whether to repeat.
For example, poll an API until it returns the boolean `true`:

```json
{
    "$do": {
        "ready": { "$TestAPI": [] }
    },
    "$while": "$($ready !== true)"
}
```

`TestAPI` is an application function supplied in the sandbox, not a built-in
operator. Use `evaluateAsync` for asynchronous requests: each call is awaited before
testing the condition, and requests execute one at a time. The example is
equivalent to:

```js
let ready;
do {
    ready = await TestAPI();
} while (ready !== true);
```

Put `$while` before `$do` for a JavaScript-style `while` loop that checks first
and may execute zero times:

```json
{
    "$while": "$($state.count < 10)",
    "$do": {
        "$state.count": "$($state.count + 1)"
    }
}
```

The pair must be the only two keys in its object; their order determines which
loop runs. Nest that object under a named step when composing a larger flow.
The condition is reevaluated on every check using JavaScript truthiness. It
can be an expression, a scoped value, or another AST operation. Async
evaluation also awaits condition results.

The body shares its surrounding scope, so values such as `ready` written in
the body are available to the condition and following steps. Body arrays run
sequentially. `$continue` jumps to the next condition check; `$break` exits the
nearest `$while` or `$for` without checking again. `$return` exits the current
function or AST entry point. Function boundaries still isolate loop control.

There is no iteration limit. A condition of `true` repeats until the body
breaks, returns, or throws; the AST author controls termination.

### Native AST roots

AST exposes native APIs as top-level roots, so their methods can be composed
without adding an operator for each method. Shared roots include `$Promise`,
`$URL`, `$TextEncoder`, typed arrays, Fetch APIs, Web Streams, timers, and the
standard JavaScript collections and error constructors. Optional globals are
`undefined` when the environment does not provide them. Existing CoCreate
helpers remain available.

Import `evaluateSync` or `evaluateAsync` from `@cocreate/evaluate` in Node to register the
server scope. It adds `$crypto`, `$fs`, `$buffer`, `$Buffer`, `$util`, `$process`,
and the other enabled public top-level Node modules. After calling `init(server)`,
`$kms` resolves to the KMS service at `server.kms`, when provided.
Native modules load on access using Node's
[`process.getBuiltinModule`](https://nodejs.org/api/process.html#processgetbuiltinmoduleid).
The explicit list is in `src/modules/evaluate/serverGlobals.js`; unsupported entries
such as `ffi` remain commented beside the active entries. Currently unused
`dgram`, `sqlite`, and `repl` are also commented out and can be enabled later.
Deprecated modules (`constants`, `domain`, `punycode`, and `sys`) are omitted.
Each registry entry includes a short description of its purpose.

```json
{
    "generate": { "$util.promisify": "$crypto.generateKeyPair" },
    "pair": { "$generate": ["ed25519", {}] },
    "$return": {
        "$pair.publicKey.export": { "type": "spki", "format": "pem" }
    }
}
```

Use `evaluateAsync` for this example. Namespaced methods retain their native receiver,
and return values can be stored and used in later steps. APIs such as
`$fs.promises.readFile` are available through their module root. Sandbox
bindings add roots for an individual evaluation.

In a browser, `$crypto` is native Web Crypto, also reachable as `$window.crypto`.
On the server, `$crypto` is Node's crypto module; its Web Crypto API is available
under `$crypto.webcrypto`. Node-only imports stay out of the browser bundle.
The package root selects the client entry in browser bundlers and the server
entry in Node.js. Both expose the same evaluator API; the server entry registers
additional Node roots.

Server APIs execute with the Node process's permissions. Registering these roots
provides capabilities; it does not isolate workflow execution from the host.

For the complete API contract, see the [API specification](specifications/api.md)
and [architecture](specifications/architecture.md).

## Specifications and development

See the [specification index](specifications/README.md) for the language, API and architecture contracts. Run `npm test` after installing dependencies. Maintainers regenerate the expression parsers with `node scripts/generate-expression-parser.mjs` and verify them with the `--check` flag. The development archive contains the generator and test evidence; these are not included in the published package file list.

## Mathematical operators (V28 development)

Shared `$Statistics`, `$Vector` and `$Spatial` namespaces expose pure numerical helpers. For native result types use structured calls, e.g. `{ "$Vector.dot": ["$a", "$b"] }`; string calls can interpolate their results into text. Statistics accepts finite numeric arrays or typed arrays; variance defaults to population variance (second argument `true` selects sample variance). Weighted operations accept parallel nonnegative weights. Vector methods are add, subtract, scale, dot, magnitude, normalize, euclidean, manhattan, cosineSimilarity, cosineDistance and centroid (optional weights). Spatial methods are radians, degrees, distance and centroid (optional weights); points accept `{latitude, longitude}`, `{lat, lng}`, `{lat, lon}`, GeoJSON `[longitude, latitude]` arrays and GeoJSON Point objects in degrees; distance defaults to meters with spherical radius 6371008.8. Empty means, zero-weight means and undefined directions return null. Invalid dimensions and nonfinite input throw in direct helpers. These are development APIs; extreme-value precision and evaluator error propagation require further validation.

### Neighborhood analysis and streaming accumulation

`$Density.neighborhood` accepts a points array and an options object with required nonnegative `radius`, optional `metric` (`euclidean`, `manhattan`, `cosine`, `spherical`), parallel nonnegative `weights`, and positive integer `minPoints` (default 1). Spherical radii are meters. Each point includes itself in its neighborhood; radius is inclusive. Results contain `index`, `count`, `weight`, and `core` (count meets threshold). `$Density.peak` returns the highest-weight core point, breaking ties by input order, or null. This is neighborhood mass, not area-normalized density or full clustering. Exact analysis takes quadratic pair comparisons and linear auxiliary memory.

```json
{"$Density.peak":["$points",{"radius":100000,"metric":"spherical","minPoints":3}]}
```

Pure helpers can be imported without initializing Evaluate:

```js
import { Spatial, Density, createCentroidAccumulator } from '@cocreate/evaluate/mathematics';
const accumulator = createCentroidAccumulator('spherical');
accumulator.add({latitude: 10, longitude: 20}, 3);
const result = accumulator.result();
```

The accumulator retains only dimension-sized sums and returns count, totalWeight and centroid. It is request-local; DB lifecycle integration is not yet implemented. The default geometry is Euclidean. Invalid inputs throw in direct helpers.

### Density clustering (V30)

`$Density.cluster` accepts the same points and options as `neighborhood` and returns `{labels, count}`. Labels are zero-based cluster IDs; `-1` denotes noise. DBSCAN expands connected core points and attaches reachable border points. Ambiguous border assignments follow input order. Weights affect neighborhood mass, not the `minPoints` core threshold. Exact clustering uses quadratic distance work and linear auxiliary storage; it is not indexed retrieval.

```json
{"$Density.cluster":["$points",{"radius":100000,"metric":"spherical","minPoints":3}]}
```

Streaming centroid accumulation reuses two buffers while preserving state on invalid input. DB integration is not implemented here: a future request-local traversal can feed matching documents to an accumulator and finalize after the intended selection scope, respecting the selected page or explicit unlimited query.
