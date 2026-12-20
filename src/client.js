export { evaluate, evaluateSync, evaluateAsync, evaluateAST, registerOperators as registerASTGlobals, resolveExecution, isomorphicSandbox } from "./core/index.js";
export { processOperators, processOperatorsAsync, customOperators } from "./core/operators.js";

import { evaluate } from "./core/index.js";
export default evaluate;
