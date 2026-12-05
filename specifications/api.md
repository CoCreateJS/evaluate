# API

## Evaluators

The default export is the asynchronous evaluator selected for the current environment.

`evaluateSync(options)` evaluates `options.executeAST` and returns its result.
`evaluateAsync(options)` evaluates the same format and awaits supported asynchronous
operations. `evaluateAST(options)` is an alias for asynchronous evaluation.

Options may include:

| Option | Description |
| --- | --- |
| `executeAST` | AST value or structure to evaluate. |
| `payload` | Request envelope used to resolve `execute` and the derived `data` root. |
| `node` | Optional host node used by node-aware operations. |
| `sandbox` | Additional named roots available during this evaluation. |

Both evaluators also support global roots registered for the selected package
entry. `registerASTGlobals(globals)` adds roots to the active evaluator scope.
The Node entry exports `init(server)` to bind the trusted server context and
its service roots for subsequent evaluations. Callers pass the request envelope
as `payload`. Evaluate resolves the operation as
`payload.execute`, and derives data as
`payload[operation.split(".")[1]]` when that property exists, with `payload.data`
as a compatibility fallback when it does not.
`resolveExecution(payload)` exposes the same operation lookup to integrations.
The operator helpers `processOperators`, `processOperatorsAsync`, and the
`customOperators` registry are exported for integrations that need to resolve
operator expressions directly.

## Environment selection

The package root selects the Node entry in Node.js and the browser entry in
browser-aware bundlers. Both entries expose the same evaluator API and shared
syntax. Browser globals are registered by the client entry; Node built-ins and
CoCreate KMS server helpers are registered by the server entry.
