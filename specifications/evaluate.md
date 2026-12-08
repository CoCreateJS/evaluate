# Language specification

## Representations

OperatorJS strings express references, calls, interpolation and calculations. Structured Evaluate uses native values and JSON-compatible objects and arrays to express operations and control flow. They may be mixed without converting native results to JSON.

## OperatorJS

| Input (object has quantity 10, active true) | Result |
| --- | --- |
| `$object.quantity` | Number 10 |
| `$object.active` | Boolean true |
| `$object` | Original object reference |
| `Quantity: $object.quantity` | String `Quantity: 10` |
| `$(object.quantity * 5)` | Number 50 |
| `width: $(object.quantity * 5)px;` | String `width: 50px;` |
| `$object.items[0].name` | Numeric-index path lookup when present |
| `$add(1, 2)` | Number 3 |

Dollar-prefixed names resolve available roots and operators. Dotted paths and numeric bracket paths are supported for bare references; do not assume arbitrary JavaScript computed-property syntax. Calls may target registered operators or scoped methods. Quoted arguments can contain commas; backticks stringify evaluated content. Unresolved references can remain as text. Returned strings are not automatically interpreted again as executable expressions. Arbitrary surrounding text is preserved in valid interpolation, including whitespace and punctuation.

### Mathematical grammar

`$(...)` selects the expression grammar. From lowest to highest precedence: assignment `=`, ternary `? :`, logical OR `||`, logical AND `&&`, comparisons/equality, addition/subtraction, multiplication/division/remainder, unary operations and primary values/calls/grouping. Consult the canonical grammar for exact token support; this is a restricted language, not the complete JavaScript grammar.

Logical AND, OR and ternary skip unselected branches in supported direct and nested forms. For example, `$(false && $(object.bump()))` does not call `bump`. Syntax is validated before mathematical execution in the tested direct and nested cases. Invalid math may yield an empty string through the public operator helper and may discard surrounding interpolation text. No general rollback or guarantee of validation across every possible operator composition is provided.

## Structured operations

Ordinary keys build result objects and expose named results to subsequent steps. A resolved callable `$` key invokes the callable; a non-callable dotted key assigns the evaluated value to an existing root. Array arguments represent argument lists, and scalar arguments are supported. Constructors are recognized by the runtime's class/constructor detection. See the README for assignment helper conventions, including append and undefined deletion.

```json
{ "$object.total": "$(object.quantity * 5)" }
```

The example assigns the native numeric result to the existing object. A bare string `$object.total` reads rather than assigns.

### Conditions and nullish selection

```json
{
  "$if": {
    "$allowed": {
      "$eq": {
        "$true": { "$data.authorize": true },
        "$else": false
      }
    }
  }
}
```

A condition has one source and one comparison operator. Branch keys are evaluated as literals or scoped expressions; the first matching branch executes, otherwise `$else` is selected if present. The dotted form `$if.$allowed.$eq` is also supported. Comparisons use the query helper: `$eq`, `$ne`, `$not`, `$lt`, `$lte`, `$gt`, `$gte`, `$in`, `$nin`, `$all`, `$elemMatch`, `$size`, `$exists`, `$regex`, `$type`, `$mod`. `$exists` checks reference existence. Structured `$null` supports nullish selection; explicit `$null` and `$undefined` strings return their native values.

### Functions, iteration and sequencing

`$function` accepts an object with `params`, `body` and optional `bind`. It creates a synchronous callback; `$async` wrapping `$function` creates an asynchronous callback. `$await` requires async evaluation. `$return` exits the current function or entry evaluation; `$break` and `$continue` target the nearest loop in the same function. Object forms of break and continue ignore their payloads.

```json
{ "$for": { "$items": { "item": { "$processItem": "$item" } } } }
```

`$for` requires one iterable source and one named iteration binding. Wrap the source definition in `$await` for async iteration. A while loop has exactly two keys: `$while` then `$do` for pre-test, or `$do` then `$while` for post-test. Key order matters. Conditions are reevaluated each iteration. There is no iteration limit.

Async arrays may run concurrently; loop and function bodies execute sequentially. Use named object steps when ordering matters. Native promises and registered functions are available according to environment capabilities.

## Integration limitations

The current implementation has regression coverage for ordinary interpolation, nested conditionals, balanced and selected incomplete malformed expressions, exclusions and selected async parameter collection. Complete parent-context propagation, multiple asynchronous suspension stages, caller-owned promises and all quoting/delimiter combinations remain unverified. Actual browser and server module integration must be tested separately. See [API](api.md) and [architecture](architecture.md) for scope and trust boundaries.
