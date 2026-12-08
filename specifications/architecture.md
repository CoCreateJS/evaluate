# Architecture

CoCreate Evaluate supports one declarative language through two complementary representations: OperatorJS expressions and structured Evaluate (AST). A structured node can contain inline expressions; string operators can invoke structured evaluation through `$evaluate` and `$evaluateAsync`. The package is not a general JavaScript interpreter.

## Runtime components

| Component | Responsibility |
| --- | --- |
| `src/client.js` | Browser package entry and public exports. |
| `src/server.js` | Server package entry and initialization. |
| `src/modules/evaluate/index.js` | Scope normalization, structured traversal, functions, loops, conditions and workflows. |
| `src/modules/evaluate/operators.js` | String matching, tokenization, interpolation, math parsing, reference lookup and invocation helpers. |
| `sharedGlobals.js`, `browserGlobals.js`, `serverGlobals.js` | Environment-specific roots and operators. |

Structured execution uses shared `resolveReference`, `getValue` and `invokeStructured` helpers. String and structured execution share underlying path reading and invocation mechanisms, while retaining representation-specific argument handling and control flow. Native values are preserved through registry tokens during string substitution. Ordinary text and independent bare references have specialized paths; the token cache is bounded and stores syntax, not evaluated data.

## Mathematical execution

The canonical grammar lives in `scripts/expression-grammar.txt`. `scripts/generate-expression-parser.mjs` generates direct and deferred parser bodies inside `operators.js`. The direct path avoids generator overhead; conditional expressions with nested operators use deferred execution to avoid running unselected branches and to resume supported asynchronous calls. Both implementations derive from one maintained grammar, but the distributed runtime still contains two specialized bodies.

Syntax validation uses inactive grammar traversal before mathematical execution. Nested mathematical preflight checks outer expressions before ordinary nested calls in the tested cases. This is not a universal validator for all operator strings or a transaction mechanism. See the language specification for limitations.

Maintainers run `node scripts/generate-expression-parser.mjs` after editing the grammar and `node scripts/generate-expression-parser.mjs --check` to verify consistency. Generation occurs at development time; no runtime source generation or native eval is required. The generator and tests are included in the development archive, not the package's published file list.

## Scope and environment

The browser and server entries share the evaluator and shared globals. Browser roots expose DOM and browser APIs; server roots include enabled Node built-ins. Server initialization registers `$server` and evaluation reads `$kms` from `server.kms`; normalized request scopes also expose service wrappers and request context. The async evaluator recognizes workflow definitions with a string name, actions and a `workflow.` execution prefix; actions run sequentially and the workflow returns the payload. This server-specific path requires initialized services.

Structured functions and loops create local bindings; async arrays may run concurrently except in sequential contexts such as function and loop bodies. Native methods retain their receiver in supported invocation forms.

## Trust boundary

Registered roots are capabilities. Server evaluation can access process privileges and trusted services. The evaluator is not an isolation boundary, authorization engine, resource limiter or transaction manager. Restrict who can supply executable definitions, enforce tenant and authorization boundaries externally, and isolate untrusted execution outside this runtime. Full server dependency and actual DB, Authorize, Render, Elements and Worker integration validation remain necessary before production deployment.
