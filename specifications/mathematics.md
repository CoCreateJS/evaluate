# Mathematical capabilities

See the README mathematical operator sections for the public namespaces, argument contracts and examples. Pure mathematical helpers and the request-local centroid accumulator are exported by `@cocreate/utils`; Evaluate registers them as expression operators. No native database filtering is implemented here.

## DB integration

Filter determines the selected sequence, including ordering and pagination. Evaluate consumes that sequence only. Explicit limit 0 requests unrestricted results from the specified offset. Streaming accumulation and batch computation must agree on that sequence. See [DB integration](db-integration.md) for the shared Utils migration and remaining work.
