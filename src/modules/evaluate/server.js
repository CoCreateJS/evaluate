import {
    evaluateSync as evaluateSyncBase,
    evaluateAsync as evaluateAsyncBase,
    registerASTGlobals,
    setWorkflowServer,
    resolveExecution
} from "./index.js";
import { serverGlobalsScope, setServerGlobals } from "./serverGlobals.js";

registerASTGlobals(serverGlobalsScope);

// Keep registration with the server entry when bundlers follow these exports.
export function evaluateSync(options) {
    return evaluateSyncBase(options);
}

export async function evaluateAsync(options) {
    return await evaluateAsyncBase(options);
}

/**
 * Initializes server service operators and internal workflow execution.
 * @param {Object} server - The initialized server context.
 * @returns {typeof evaluateAsync} The server evaluator.
 */
export function init(server) {
    if (!server || typeof server !== "object") {
        throw new TypeError("Evaluate.init requires a server context object");
    }
    setServerGlobals(server);
    setWorkflowServer(server);
    return evaluateAsync;
}

export { resolveExecution };

export default evaluateSync;
