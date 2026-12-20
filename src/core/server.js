import {
    evaluateSync as evaluateSyncBase,
    evaluate as evaluateBase,
    registerOperators,
    setWorkflowServer,
    resolveExecution
} from "./index.js";
import { serverGlobals, setServerGlobals } from "./serverGlobals.js";

registerOperators(serverGlobals);

// Keep registration with the server entry when bundlers follow these exports.
export function evaluateSync(options) {
    return evaluateSyncBase(options);
}

export function evaluate(options) {
    return evaluateBase(options);
}

export { evaluate as evaluateAsync };

/**
 * Initializes server service operators and internal workflow execution.
 * @param {Object} server - The initialized server context.
 * @returns {typeof evaluate} The server evaluator.
 */
export function init(server) {
    if (!server || typeof server !== "object") {
        throw new TypeError("Evaluate.init requires a server context object");
    }
    setServerGlobals(server);
    setWorkflowServer(server);
    return evaluate;
}

export { resolveExecution };

export default evaluate;
