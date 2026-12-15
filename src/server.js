export { evaluateSync, evaluateAsync, init, resolveExecution } from "./modules/evaluate/server.js";
export { evaluateAST, registerOperators as registerASTGlobals, isomorphicSandbox } from "./modules/evaluate/index.js";
export { processOperators, processOperatorsAsync, customOperators } from "./modules/evaluate/operators.js";

import { evaluateAsync, init } from "./modules/evaluate/server.js";
export default Object.assign(evaluateAsync, { init });
