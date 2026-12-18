export { evaluateSync, evaluateAsync, init, resolveExecution } from "./core/server.js";
export { evaluateAST, registerOperators as registerASTGlobals, isomorphicSandbox } from "./core/index.js";
export { processOperators, processOperatorsAsync, customOperators } from "./core/operators.js";

import { evaluateAsync, init } from "./core/server.js";
export default Object.assign(evaluateAsync, { init });
