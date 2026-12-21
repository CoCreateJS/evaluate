import {
    evaluate,
    registerOperators,
    setWorkflowServer,
    resolveExecution
} from "./index.js";
import { serverGlobals, setServerGlobals } from "./serverGlobals.js";

registerOperators(serverGlobals);

export { evaluate };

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
