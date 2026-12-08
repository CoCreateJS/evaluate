# OperatorJS V4
Baseline: evaluate-refactor-v2.zip. Only operators.js changed in production source. AST and globals byte-identical. Node 22.16.0.

Retained: bounded FIFO token cache (256 expressions, maximum 1024 UTF-16 code units per key; tokens only, never values), direct arithmetic token checks, shared comparison set, depth buckets instead of sorting parentheses, defer argument substring until match, retain only rightmost bare candidate. Existing matching, substitution, Promise continuation and argument semantics preserved. Cache introduces bounded retention of expression text; do not embed secrets in expressions if retention is undesirable.

Rejected experiments: match call prefix at every opening parenthesis (nested/sibling workloads slower); local backward prefix scan (no convincing benefit). No full single-pass parser replacement attempted. Existing eager ternary/logical execution, precedence and permissive tokenization remain unchanged; correcting these is a separate semantic change. No browser integration, cold-cache workload, memory benchmark or full server integration validation. Existing KMS dependency missing. No operator removals or GitHub changes.

Benchmark: node benchmarks/operator-v4.mjs /absolute/path/to/v2 /absolute/path/to/v4. Seven alternating-order rounds, 1000 warmups and 5000 measured evaluations per version per round; median milliseconds. Assertions included in timing. Results are microbenchmarks, not production throughput.
