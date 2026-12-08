# Experimental Evaluate refactor

Baseline: supplied evaluate-main.zip (not verified as dev). Node 22.16.0.

Changes: unified AST reference lookup in operators.js; added getValue for AST string leaves and invokeStructured for sync/async AST calls and assignment. Existing global definitions, control flow and parser behavior retained. This is a first extraction, not a complete unification: safeParse and processValues retain separate reference/invocation logic, and AST object key handling remains structural. No browser runtime or full server entry validation.

Original suite: 108 pass, 4 fail (missing @cocreate/kms, nullish operator, backtick conversion, badge ternary). No dependency stubs. New tests: hybrid order calculation, structured call with inline argument, reference identity. See test/refactor-hybrid.test.js.

## Version 2

Shared readPath, isList, invoke and argumentList primitives across parser, string operators and structured execution. Retained distinct projection, constructor detection, receiver and error policies; AST dot-notation assignment still differs from parser Ref.set (creation/deletion semantics). Backtick interpolation now calls getValue directly with the element and registry, preserving nullish and promise values; exact literal global functions resolve to their values. Existing global definition files unchanged. Added eight tests for receiver identity, assignment, projection, constructors, async interpolation and operator arguments. Node 22.16.0: 124 pass, 1 failed test file (missing @cocreate/kms); no stubs. No full browser or server integration, performance or security validation. Parser eager branches, precedence and tokenizer validation remain unchanged. Archive baseline is main, not dev; no unrelated dev payload fix applied. V2 is a semantic consolidation, not a substantial line-count reduction (2001 to 2000 combined engine lines). Backtick interpolation no longer re-enters AST control-flow dispatch; intended for string values, not control statements. No GitHub changes.
