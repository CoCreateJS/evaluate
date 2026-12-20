import { registerOperators as registerDefinitions } from "./globalOperators.js";
import { getValueFromObject, queryData } from "@cocreate/utils";
import { queryElements } from "@cocreate/utils/queryElements";
import {
    getValue,
    resolveReference,
    invokeStructured,
    setEvaluators,
    customOperators,
    globalOperatorNames,
    baseSandboxScope,
    isomorphicSandbox
} from "./operators.js";

export { isomorphicSandbox };

export function registerOperators(definitions) {
    registerDefinitions(definitions, baseSandboxScope, customOperators, globalOperatorNames);
}

let workflowServer;

export function setWorkflowServer(server) {
    workflowServer = server;
}

function resolveExecute(payload) {
    return payload?.execute;
}

export function resolveExecution(payload) {
    return resolveExecute(payload);
}

function resolvePayloadData(payload, execute) {
    if (!payload || typeof payload !== "object") return undefined;
    const dataKey = typeof execute === "string" ? execute.split(".")[0] : undefined;
    return (dataKey && payload[dataKey]) || payload.data;
}

function normalizeEvaluationOptions(options = {}) {
    const originalSandbox = options.sandbox;
    const localScope = options.scope;
    const payload = options.payload;
    const execute = resolveExecute(payload);
    const data = resolvePayloadData(payload, execute);

    const scope = originalSandbox instanceof Map
        ? new Map()
        : Object.create(null);
    // Sandbox roots are additive; payload, data, and registered service roots own collisions.
    const setRoot = (key, value) => originalSandbox instanceof Map
        ? scope.set(key, value)
        : scope[key] = value;
    const addRoots = (value) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return;
        const entries = value instanceof Map ? value.entries() : Object.entries(value);
        for (const [key, entry] of entries) {
            const globalKey = typeof key === "string" && !key.startsWith("$") ? "$" + key : key;
            if (!(key in baseSandboxScope) && !(globalKey in baseSandboxScope)) setRoot(key, entry);
        }
    };
    addRoots(originalSandbox);
    addRoots(payload);
    if (data !== payload) addRoots(data);
    // Per-evaluation locals shadow payload-derived names without replacing
    // registered globals or the reserved payload roots.
    addRoots(localScope);

    setRoot("payload", payload);
    setRoot("$payload", payload);
    setRoot("data", data);
    setRoot("$data", data);
    setRoot("execute", execute);
    setRoot("$execute", execute);

    return { ...options, sandbox: scope };
}

function isWorkflowDefinition(options) {
    const definition = options?.executeAST;
    const execute = resolveExecute(options?.payload);
    return Boolean(
        definition && typeof definition === "object" &&
        typeof definition.name === "string" &&
        definition.actions && typeof definition.actions === "object" &&
        typeof execute === "string" && execute.startsWith("workflow.")
    );
}

async function executeWorkflowDefinition(definition, payload) {
    const organizationId = payload.organizationId;
    const host = payload.host;
    const server = workflowServer;

    const workflow = {
        ...definition,
        async execute(request = {}, { throwOnError = true } = {}) {
            const child = { ...request, organizationId, host };
            for (const field of ["socketId", "clientId", "uuid", "frameId",
                "broadcast", "broadcastClient", "broadcastSender", "subscription", "subscriptionKeys",
                "server", "worker", "cluster", "primary", "serverId", "workerId", "clusterId", "response"]) {
                delete child[field];
            }
            const result = await server.workflow.execute(child, { send: false });
            if (throwOnError && result.error?.length) {
                throw Object.assign(new Error("Child workflow failed."), { errors: result.error });
            }
            return result;
        }
    };

    const origin = server.socket?.sockets?.get(payload.socketId);
    const clientInfo = origin?.organizationId === organizationId && origin?.userId === payload.userId
        ? structuredClone(origin.clientInfo) : undefined;
    const roots = {
        workflow,
        $workflow: workflow,
        clientInfo,
        $clientInfo: clientInfo,
        actions: Array.isArray(definition.actions) ? [] : {}
    };
    const results = roots.actions;
    const steps = Array.isArray(definition.actions)
        ? definition.actions
        : Object.entries(definition.actions).map(([name, action]) => ({ [name]: action }));

    for (const [index, step] of steps.entries()) {
        const result = await executeAsync(normalizeEvaluationOptions({
            executeAST: step,
            payload,
            sandbox: roots
        }));
        if (Array.isArray(results)) results[index] = result;
        else if (result && typeof result === "object") {
            Object.assign(results, result);
            Object.assign(roots, result);
        }
    }

    return payload;
}

// Private signals unwind nested expressions until their owning loop or entry point.
class ASTControl {
    constructor(type, value) {
        this.type = type;
        this.value = value;
    }
}

function finishControl(control) {
    if (!(control instanceof ASTControl)) throw control;
    if (control.type === "$return") return control.value;
    throw new SyntaxError(`AST '${control.type}' requires an enclosing loop in the same function.`);
}

export function evaluateSync(options = {}) {
    try {
        return executeSync(normalizeEvaluationOptions(options));
    } catch (control) {
        return finishControl(control);
    }
}

export async function evaluate(options = {}) {
    try {
        if (isWorkflowDefinition(options)) {
            return await executeWorkflowDefinition(options.executeAST, options.payload);
        }
        return await executeAsync(normalizeEvaluationOptions(options));
    } catch (control) {
        return finishControl(control);
    }
}

const literalArrayItem = value => value === null || typeof value === "number" || typeof value === "boolean" || typeof value === "bigint" || typeof value === "symbol";

// Match the OperatorJS no-op path, including its internal token exception.
const literalArgument = value => literalArrayItem(value) ||
    (typeof value === "string" && !value.includes("$") &&
        !value.includes("ObjectId()") && !value.includes("`") &&
        !value.includes("__OBJ_"));


const conditionalOperators = new Set([
    "$eq",
    "$ne",
    "$not",
    "$lt",
    "$lte",
    "$gt",
    "$gte",
    "$in",
    "$nin",
    "$all",
    "$elemMatch",
    "$size",
    "$exists",
    "$regex",
    "$type",
    "$mod"
]);

function getForDefinition(definition) {
    let shouldAwait = false;
    const modifierEntries = Object.entries(definition || {});
    if (modifierEntries.length === 1 && modifierEntries[0][0] === "$await") {
        shouldAwait = true;
        definition = modifierEntries[0][1];
    }

    const sourceEntries = Object.entries(definition || {});
    if (sourceEntries.length !== 1) {
        throw new Error("AST '$for' requires exactly one iterable source.");
    }

    const [source, scope] = sourceEntries[0];
    if (!source.startsWith("$")) {
        throw new Error(`AST '$for' source '${source}' must be a scoped value.`);
    }

    const scopeEntries = Object.entries(scope || {});
    if (scopeEntries.length !== 1) {
        throw new Error("AST '$for' requires exactly one scoped variable and iteration body.");
    }

    const [variable, body] = scopeEntries[0];
    if (!/^[A-Za-z_][\w$]*$/.test(variable)) {
        throw new Error(`AST '$for' has an invalid scoped variable '${variable}'.`);
    }

    return { source, variable, body, shouldAwait };
}

function reservedDataKey(key) {
    return key === "$array" || key === "$storage" || key === "$database";
}

function getWhileDefinition(definition, keys) {
    if (keys.length !== 2 || !((keys[0] === "$do" && keys[1] === "$while") || (keys[0] === "$while" && keys[1] === "$do"))) {
        throw new Error("AST loops require exactly one '$do' body and one '$while' condition.");
    }
    return {
        body: definition.$do,
        condition: definition.$while,
        doFirst: keys[0] === "$do"
    };
}

function createIterationScope({ sandbox, registry, variable, value }) {
    const iterationSandbox = sandbox instanceof Map
        ? undefined
        : Object.create(sandbox || null);

    if (iterationSandbox) {
        iterationSandbox[variable] = value;
    }

    const iterationRegistry = new Map(registry);
    iterationRegistry.set(variable, value);
    iterationRegistry.set(`$${variable}`, value);

    return { iterationSandbox, iterationRegistry };
}

const LOOP_CONTINUE = Symbol("loop-continue");
const LOOP_BREAK = Symbol("loop-break");
const LOOP_SUSPENDED = Symbol("loop-suspended");

function createLoopContinuation(asyncMode) {
    let pending;
    let resume;
    let reject;

    function suspend(value, onResume, onReject) {
        if (!asyncMode) return onResume(value);
        pending = value;
        resume = onResume;
        reject = onReject;
        return LOOP_SUSPENDED;
    }

    async function continueLoop() {
        while (true) {
            let value;
            try {
                value = await pending;
            } catch (error) {
                const onReject = reject;
                pending = resume = reject = undefined;
                if (!onReject) throw error;
                const outcome = onReject(error);
                if (outcome !== LOOP_SUSPENDED) return outcome;
                continue;
            }

            const onResume = resume;
            pending = resume = reject = undefined;
            const outcome = onResume(value);
            if (outcome !== LOOP_SUSPENDED) return outcome;
        }
    }

    function run(step) {
        const outcome = step();
        return outcome === LOOP_SUSPENDED ? continueLoop() : outcome;
    }

    return { run, suspend };
}

function executeLoop(targetNode, keys, context, asyncMode) {
    const structuralKey = keys.length === 1 ? keys[0] : undefined;
    if (structuralKey === "$for") {
        const definition = getForDefinition(targetNode.$for);
        if (definition.shouldAwait && !asyncMode) {
            throw new Error("AST '$for' with '$await' requires evaluateAsync.");
        }
        const source = resolveConditionalValue(definition.source, context, asyncMode);
        return continuationFor(source, asyncMode, iterable =>
            executeForLoop(definition, iterable, context, asyncMode));
    }

    return executeWhileLoop(getWhileDefinition(targetNode, keys), context, asyncMode);
}

function executeWhileLoop({ body, condition, doFirst }, context, asyncMode) {
    const continuation = createLoopContinuation(asyncMode);
    let firstIteration = true;
    let result;

    function handle(control) {
        if (!(control instanceof ASTControl)) throw control;
        if (control.type === "$break") return result;
        if (control.type === "$continue") return step();
        throw control;
    }

    function runBody() {
        let value;
        try {
            value = executeRecursive({ executeAST: body, ...context, sequential: true }, asyncMode);
        } catch (control) {
            if (!(control instanceof ASTControl)) throw control;
            if (control.type === "$break") return LOOP_BREAK;
            if (control.type === "$continue") return LOOP_CONTINUE;
            throw control;
        }

        const pending = asyncMode ? toExecutionPromise(value) : undefined;
        return pending
            ? continuation.suspend(pending, resolved => { result = resolved; return step(); }, handle)
            : (result = value, LOOP_CONTINUE);
    }

    function runBodyAfterCondition() {
        const outcome = runBody();
        if (outcome === LOOP_BREAK) return result;
        if (outcome === LOOP_CONTINUE) return step();
        return outcome;
    }

    function step() {
        while (true) {
            let shouldRun;
            if (firstIteration && doFirst) {
                shouldRun = true;
            } else {
                shouldRun = resolveConditionalValue(condition, context, asyncMode);
            }
            firstIteration = false;

            const pending = asyncMode ? toExecutionPromise(shouldRun) : undefined;
            if (pending) {
                return continuation.suspend(pending, value => value ? runBodyAfterCondition() : result);
            }
            if (!shouldRun) return result;

            const outcome = runBody();
            if (outcome === LOOP_BREAK) return result;
            if (outcome === LOOP_CONTINUE) continue;
            return outcome;
        }
    }

    return continuation.run(step);
}

function executeForLoop({ body, variable, shouldAwait }, source, context, asyncMode) {
    const continuation = createLoopContinuation(asyncMode);
    const asyncIteratorMethod = shouldAwait && source &&
        typeof source[Symbol.asyncIterator] === "function" && source[Symbol.asyncIterator];
    const iteratorMethod = asyncIteratorMethod || (source && source[Symbol.iterator]);
    if (typeof iteratorMethod !== "function") {
        throw new TypeError(shouldAwait
            ? "AST '$for' '$await' source is not iterable."
            : "AST '$for' source is not synchronously iterable.");
    }

    const awaitIteratorClose = shouldAwait;
    const isLiteralBody = literalArrayItem(body);
    let result;

    if (!shouldAwait && isLiteralBody) {
        for (const value of source) result = body;
        return result;
    }

    const iterator = Reflect.apply(iteratorMethod, source, []);

    function closeWith(action) {
        if (!iterator || typeof iterator.return !== "function") return action();
        const closed = Reflect.apply(iterator.return, iterator, []);
        const pending = awaitIteratorClose ? toExecutionPromise(closed) : undefined;
        return pending ? continuation.suspend(pending, action) : action();
    }

    function handle(control) {
        if (control instanceof ASTControl) {
            if (control.type === "$break") return closeWith(() => result);
            if (control.type === "$continue") return step();
        }
        return closeWith(() => { throw control; });
    }

    function runBody(value) {
        if (literalArrayItem(body)) {
            result = body;
            return LOOP_CONTINUE;
        }

        const { iterationSandbox, iterationRegistry } = createIterationScope({
            sandbox: context.sandbox,
            registry: context.registry,
            variable,
            value
        });
        let bodyResult;
        try {
            bodyResult = executeRecursive({
                executeAST: body,
                sandbox: iterationSandbox,
                node: context.node,
                registry: iterationRegistry,
                sequential: true
            }, asyncMode);
        } catch (control) {
            if (!(control instanceof ASTControl)) return handle(control);
            if (control.type === "$break") return LOOP_BREAK;
            if (control.type === "$continue") return LOOP_CONTINUE;
            return handle(control);
        }

        const pending = asyncMode ? toExecutionPromise(bodyResult) : undefined;
        return pending
            ? continuation.suspend(pending, resolved => { result = resolved; return step(); }, handle)
            : (result = bodyResult, LOOP_CONTINUE);
    }

    function runValue(value) {
        if (shouldAwait && !asyncIteratorMethod) {
            const pending = toExecutionPromise(value);
            if (pending) return continuation.suspend(pending, runBody, handle);
        }
        return runBody(value);
    }

    function step() {
        while (true) {
            let item;
            try {
                item = iterator.next();
            } catch (error) {
                return handle(error);
            }

            if (shouldAwait) {
                const pending = toExecutionPromise(item) || Promise.resolve(item);
                return continuation.suspend(pending, next => {
                    if (next.done) return result;
                    if (isLiteralBody) {
                        result = body;
                        return step();
                    }
                    const outcome = runValue(next.value);
                    if (outcome === LOOP_BREAK) return closeWith(() => result);
                    if (outcome === LOOP_CONTINUE) return step();
                    return outcome === undefined ? step() : outcome;
                }, handle);
            }

            if (item.done) return result;
            if (isLiteralBody) {
                result = body;
                continue;
            }
            const outcome = runValue(item.value);
            if (outcome === LOOP_BREAK) return closeWith(() => result);
            if (outcome === LOOP_CONTINUE) continue;
            return outcome === undefined ? step() : outcome;
        }
    }

    return continuation.run(step);
}

function createNestedScope(sandbox, registry) {
    return {
        nestedSandbox: sandbox instanceof Map
            ? undefined
            : Object.create(sandbox || null),
        nestedRegistry: new Map(registry)
    };
}

function getFunctionDefinition(definition) {
    if (!definition || typeof definition !== "object" || Array.isArray(definition)) {
        throw new TypeError("AST '$function' requires an object definition.");
    }

    const params = definition.params || [];
    if (!Array.isArray(params) || params.some(param => typeof param !== "string")) {
        throw new TypeError("AST '$function.params' must be an array of names.");
    }
    if (!Object.prototype.hasOwnProperty.call(definition, "body")) {
        throw new Error("AST '$function' requires a body.");
    }

    if (Object.prototype.hasOwnProperty.call(definition, "async")) {
        throw new TypeError("AST '$function.async' is not supported; wrap '$function' in '$async' instead.");
    }

    return { params, body: definition.body, bind: definition.bind };
}

function createFunctionScope({ sandbox, registry, params, args, thisArg }) {
    const functionSandbox = sandbox instanceof Map
        ? undefined
        : Object.create(sandbox || null);
    const functionRegistry = new Map(registry);

    functionRegistry.set("$this", thisArg);
    functionRegistry.set("this", thisArg);
    if (functionSandbox) functionSandbox.$this = thisArg;

    params.forEach((param, index) => {
        const name = param.replace(/^\$/, "");
        const value = args[index];
        functionRegistry.set(name, value);
        functionRegistry.set(`$${name}`, value);
        if (functionSandbox) {
            functionSandbox[name] = value;
            functionSandbox[`$${name}`] = value;
        }
    });

    return { functionSandbox, functionRegistry };
}

function createASTFunction(expression, { sandbox, node, registry }) {
    const isAsync = Object.prototype.hasOwnProperty.call(expression, "$async");
    let functionExpression = expression;
    if (isAsync) {
        functionExpression = expression.$async;
        if (
            !functionExpression || typeof functionExpression !== "object" ||
            Array.isArray(functionExpression) || Object.keys(functionExpression).length !== 1 ||
            !Object.prototype.hasOwnProperty.call(functionExpression, "$function")
        ) {
            throw new TypeError("AST '$async' requires a nested '$function' definition.");
        }
    }

    const { params, body, bind } = getFunctionDefinition(functionExpression.$function);
    const evaluator = isAsync ? evaluate : evaluateSync;
    const execute = (thisArg, args) => {
        const { functionSandbox, functionRegistry } = createFunctionScope({
            sandbox, registry, params, args, thisArg
        });
        return evaluator({
            executeAST: body,
            sandbox: functionSandbox,
            node,
            registry: functionRegistry,
            sequential: true
        });
    };
    const callback = isAsync
        ? async function (...args) { return execute(this, args); }
        : function (...args) { return execute(this, args); };

    return { callback, bind };
}

function getIfDefinition(definition, expression = "$if") {
    if (expression !== "$if") {
        const parts = expression.split(".");
        const operator = parts.pop();
        const source = parts.slice(1).join(".");

        if (parts[0] !== "$if" || !source.startsWith("$") || !conditionalOperators.has(operator)) {
            throw new Error(`Invalid AST conditional expression '${expression}'.`);
        }

        return { source, operator, branches: definition };
    }

    const sourceEntries = Object.entries(definition || {});
    if (sourceEntries.length !== 1) {
        throw new Error("AST '$if' requires exactly one condition source.");
    }

    const [source, comparison] = sourceEntries[0];
    if (!source.startsWith("$")) {
        throw new Error(`AST '$if' source '${source}' must be a scoped value.`);
    }

    const comparisonEntries = Object.entries(comparison || {});
    if (comparisonEntries.length !== 1) {
        throw new Error("AST '$if' requires exactly one comparison operator.");
    }

    const [operator, branches] = comparisonEntries[0];
    if (!conditionalOperators.has(operator)) {
        throw new Error(`AST '$if' does not support comparison operator '${operator}'.`);
    }

    return { source, operator, branches };
}

function parseConditionalValue(value, evaluate) {
    if (value === "$true") return true;
    if (value === "$false") return false;
    if (value === "$null") return null;
    if (value === "$undefined") return undefined;
    if (value.startsWith("$")) return evaluate(value);
    return value;
}

function resolveConditionalValue(value, context, asyncMode) {
    if (typeof value === "string" && value.startsWith("$")) {
        const resolved = resolveReference(value, context.registry, context.sandbox, false, asyncMode);
        const read = scoped => {
            if (scoped.found || /^\$[\w$-]+(?:\.[\w$-]+|\[\d+\])*$/.test(value)) {
                return asyncMode ? toExecutionPromise(scoped.value) || scoped.value : scoped.value;
            }
            return resolveConditionalResult(executeRecursive({ executeAST: value, ...context }, asyncMode), asyncMode);
        };
        return resolved instanceof Promise ? resolved.then(read) : read(resolved);
    }

    return resolveConditionalResult(executeRecursive({ executeAST: value, ...context }, asyncMode), asyncMode);
}

function resolveConditionalResult(value, asyncMode) {
    return asyncMode ? toExecutionPromise(value) || value : value;
}

function isConditionalKey(key) {
    return key === "$if" || key?.startsWith("$if.");
}

function executeConditional(targetNode, structuralKey, context, asyncMode) {
    const selected = selectConditionalBranch({
        definition: getIfDefinition(targetNode[structuralKey], structuralKey),
        evaluate: value => resolveConditionalValue(value, context, asyncMode),
        exists: value => {
            const resolved = resolveReference(
                value,
                context.registry,
                context.sandbox,
                false,
                asyncMode
            );
            return resolved instanceof Promise
                ? resolved.then(result => result.found)
                : resolved.found;
        }
    });
    const executeBranch = result => result.found
        ? executeRecursive({ executeAST: result.branch, ...context }, asyncMode)
        : undefined;
    return selected instanceof Promise ? selected.then(executeBranch) : executeBranch(selected);
}

function resolveNullish(values, context, asyncMode) {
    if (!Array.isArray(values)) {
        throw new TypeError("AST '$null' requires an array of candidate values.");
    }

    function next(index = 0) {
        for (; index < values.length; index++) {
            const resolved = resolveConditionalValue(values[index], context, asyncMode);
            if (resolved instanceof Promise) {
                return resolved.then(value => value ?? next(index + 1));
            }
            if (resolved !== null && resolved !== undefined) return resolved;
        }
        return undefined;
    }
    return next();
}

function selectConditionalBranch({ definition, evaluate, exists }) {
    const { source, operator, branches } = definition;
    if (!branches || typeof branches !== "object" || Array.isArray(branches)) {
        throw new TypeError("AST '$if' comparison branches must be an object.");
    }

    const entries = Object.entries(branches);
    function select(sourceValue, sourceExists, index = 0) {
        for (; index < entries.length; index++) {
            const [condition, branch] = entries[index];
            if (condition === "$else") continue;

            const matches = conditionValue => operator === "$exists"
                ? sourceExists === Boolean(conditionValue)
                : queryData(
                    { value: sourceValue },
                    { value: { [operator]: conditionValue } }
                );
            const conditionValue = parseConditionalValue(condition, evaluate);
            if (conditionValue instanceof Promise) {
                return conditionValue.then(value => matches(value)
                    ? { found: true, branch }
                    : select(sourceValue, sourceExists, index + 1));
            }
            if (matches(conditionValue)) return { found: true, branch };
        }

        return Object.prototype.hasOwnProperty.call(branches, "$else")
            ? { found: true, branch: branches.$else }
            : { found: false };
    }

    function resolveExists(sourceValue) {
        const sourceExists = operator === "$exists" ? exists(source) : false;
        return sourceExists instanceof Promise
            ? sourceExists.then(value => select(sourceValue, value))
            : select(sourceValue, sourceExists);
    }

    const sourceValue = evaluate(source);
    return sourceValue instanceof Promise
        ? sourceValue.then(resolveExists)
        : resolveExists(sourceValue);
}

// Preserve structural dispatch and validation for keys previously re-entering the AST.
function requiresStructuralDispatch(key) {
    return key.includes(".$") || key.startsWith("$if.") ||
        key === "$if" || key === "$null" || key === "$await" ||
        key === "$function" || key === "$async" || key === "$for";
}

function invokeOperator(key, resolvedOperator, param, sandbox, node, registry, sequential, execute, async) {
    const invoke = value => invokeStructured(key, resolvedOperator, value, { node, registry, async });
    if (literalArgument(param)) return invoke(param);

    const { nestedSandbox, nestedRegistry } = createNestedScope(sandbox, registry);
    const evaluatedParam = execute({
        executeAST: param,
        sandbox: nestedSandbox,
        node,
        registry: nestedRegistry,
        sequential
    });
    return async && evaluatedParam instanceof Promise
        ? evaluatedParam.then(invoke)
        : invoke(evaluatedParam);
}

function executeSync(options = {}) { return executeRecursive(options, false); }
function executeAsync(options = {}) { return executeRecursive(options, true); }

function executeRecursive({ executeAST, sandbox, node, registry, sequential = false } = {}, asyncMode) {
    const targetNode = executeAST !== undefined ? executeAST : node;
    if (targetNode === null || targetNode === undefined || literalArrayItem(targetNode)) return targetNode;
    if (!registry) {
        if (!(sandbox instanceof Map)) {
            const activeScope = Object.create(baseSandboxScope);
            Object.assign(activeScope, sandbox || {});
            if (node && activeScope.element === undefined) activeScope.element = node;
            sandbox = activeScope;
        }
        registry = sandbox instanceof Map ? sandbox : new Map(Object.entries(sandbox));
    }
    const context = { sandbox, node, registry, sequential };
    if (typeof targetNode === "string") {
        if (targetNode === "$break" || targetNode === "$continue" || targetNode === "$return") throw new ASTControl(targetNode);
        return getValue(targetNode, { node, registry, sandbox, async: asyncMode });
    }
    if (Array.isArray(targetNode)) return executeArray(targetNode, context, asyncMode ? executeAsync : executeSync, asyncMode);
    if (typeof targetNode !== "object") return targetNode;
    if (targetNode instanceof Date || targetNode instanceof RegExp) return targetNode;
    const keys = Object.keys(targetNode);
    const structuralKey = keys.length === 1 ? keys[0] : undefined;
    if (isConditionalKey(structuralKey)) {
        return executeConditional(targetNode, structuralKey, context, asyncMode);
    }
    if (structuralKey === "$break" || structuralKey === "$continue") {
        throwLoopControl(structuralKey);
    }
    if (structuralKey === "$return") {
        return executeReturn(targetNode.$return, context, asyncMode);
    }
    if (structuralKey === "$for") {
        return executeLoop(targetNode, keys, context, asyncMode);
    }
    const executionKind = requiresComplexExecution(keys);
    if (executionKind === "loop") {
        return executeLoop(targetNode, keys, context, asyncMode);
    }
    if (executionKind) {
        const complexContext = { executeAST: targetNode, sandbox, node, registry, sequential };
        return asyncMode ? executeControlAsync(complexContext) : executeControlSync(complexContext);
    }
    return executeOrdinaryObject(targetNode, keys, context, asyncMode ? executeAsync : executeSync, asyncMode);
}

function requiresComplexExecution(keys) {
    let isComplex = false;
    let isLoop = false;
    for (const key of keys) {
        if (key === "$do" || key === "$while") {
            isLoop = true;
            isComplex = true;
        } else if (key === "$break" || key === "$continue" || key === "$return" ||
            key === "$await" || key === "$function" || key === "$async" || key === "$for" ||
            key === "$null" || (key.startsWith("$") && !reservedDataKey(key))) {
            isComplex = true;
        }
    }
    return isLoop ? "loop" : isComplex;
}

function toExecutionPromise(value) {
    if (value instanceof Promise) return value;
    if (value === null || (typeof value !== "object" && typeof value !== "function")) return undefined;
    let then;
    try { then = value.then; } catch (error) { return Promise.reject(error); }
    if (typeof then !== "function") return undefined;
    return new Promise((resolve, reject) => {
        let settled = false;
        const fulfill = result => { if (!settled) { settled = true; resolve(result); } };
        const fail = error => { if (!settled) { settled = true; reject(error); } };
        try { Reflect.apply(then, value, [fulfill, fail]); }
        catch (error) { fail(error); }
    });
}

function continuationFor(value, asyncMode, next) {
    if (!asyncMode) return next(value);
    const pending = toExecutionPromise(value);
    return pending ? pending.then(next) : next(value);
}

function throwLoopControl(key) {
    if (key === "$break" || key === "$continue") throw new ASTControl(key);
}

function raiseReturn(value) {
    throw new ASTControl("$return", value);
}

function executeReturn(value, context, asyncMode) {
    const result = executeRecursive({ executeAST: value, ...context }, asyncMode);
    return continuationFor(result, asyncMode, raiseReturn);
}

function executeArray(items, context, execute, asyncMode) {
    if (asyncMode && !context.sequential) {
        const results = items.map(item => literalArrayItem(item) ? item : execute({ ...context, executeAST: item }));
        const pending = results.map(toExecutionPromise);
        return pending.some(Boolean) ? Promise.all(results.map((value, index) => pending[index] || value)) : results;
    }
    const results = [];
    function next(index) {
        for (; index < items.length; index++) {
            const item = items[index];
            const value = literalArrayItem(item) ? item : execute({ ...context, executeAST: item });
            const pending = asyncMode ? toExecutionPromise(value) : undefined;
            if (pending) return pending.then(resolved => { results.push(resolved); return next(index + 1); });
            results.push(value);
        }
        return results;
    }
    return next(0);
}

function executeOrdinaryObject(target, keys, context, execute, asyncMode) {
    const resolvedObject = {};
    function assign(index, finalKey, finalValue) {
        resolvedObject[finalKey] = finalValue;
        context.registry.set(finalKey, finalValue);
        if (context.sandbox && typeof context.sandbox === "object") context.sandbox[finalKey] = finalValue;
        return next(index + 1);
    }
    function resolveValue(index, key, finalKey) {
        let value = target[key];
        if (typeof value === "string") {
            if (value.startsWith("$") && !reservedDataKey(value)) value = execute({ ...context, executeAST: value });
            else if (value.includes("{{") && value.includes("}}")) value = resolveInlinePlaceholders(value, context, execute,
                input => resolveReference(input, context.registry, context.sandbox, false, asyncMode));
        } else if (Array.isArray(value) || (typeof value === "object" && value !== null)) value = execute({ ...context, executeAST: value });
        return continuationFor(value, asyncMode, result => assign(index, finalKey, result));
    }
    function resolveKey(index, key) {
        if (!key.includes("{{") || !key.includes("}}")) return resolveValue(index, key, key);
        const value = resolveInlinePlaceholders(key, context, execute,
            input => resolveReference(input, context.registry, context.sandbox, false, asyncMode));
        return continuationFor(value, asyncMode, result =>
            resolveValue(index, key, typeof result === "string" || typeof result === "number" ? String(result) : key));
    }
    function next(index) {
        return index >= keys.length ? resolvedObject : resolveKey(index, keys[index]);
    }
    return next(0);
}

function executeControlSync({ executeAST, sandbox, node, registry, sequential = false } = {}) {
    const targetNode = executeAST;
    const keys = Object.keys(targetNode);
        const structuralKey = keys.length === 1 ? keys[0] : undefined;
        if (structuralKey?.startsWith("$") && structuralKey.includes(".$")) {
            throw new Error(`AST operators must be composed as nested objects, not '${structuralKey}'.`);
        }

        if (structuralKey === "$null") {
            return resolveNullish(targetNode.$null, { sandbox, node, registry, sequential }, false);
        }

        if (structuralKey === "$await") {
            throw new Error("AST '$await' requires evaluateAsync.");
        }

        if (structuralKey === "$function" || structuralKey === "$async") {
            const { callback, bind } = createASTFunction(targetNode, { sandbox, node, registry });
            if (bind === undefined) return callback;
            const thisArg = executeSync({ executeAST: bind, sandbox, node, registry, sequential });
            return callback.bind(thisArg);
        }

        // Context Function/Operator Evaluation for single key objects
        if (structuralKey?.startsWith("$")) {
            const key = structuralKey;

            const resolvedOperator = resolveReference(key, registry, sandbox, true);
            if (resolvedOperator.found || resolvedOperator.assignmentScope) {
                return invokeOperator(key, resolvedOperator, targetNode[key], sandbox, node, registry, sequential, executeSync, false);
            }
        }

        const resolvedObject = {};
        for (const key of keys) {
            throwLoopControl(key);
            if (key === "$return") {
                return executeReturn(targetNode[key], { sandbox, node, registry, sequential }, false);
            }

            if (key.startsWith("$")) {
                const operator = resolveReference(key, registry, sandbox, true);
                if (
                    typeof operator.value === "function" ||
                    operator.assignmentScope
                ) {
                    if (requiresStructuralDispatch(key)) {
                        resolvedObject[key] = executeSync({
                            executeAST: { [key]: targetNode[key] },
                            sandbox,
                            node,
                            registry,
                            sequential
                        });
                    } else {
                        resolvedObject[key] = invokeOperator(key, operator, targetNode[key], sandbox, node, registry, sequential, executeSync, false);
                    }
                    continue;
                }
            }

            let finalKey = key;

            if (key.startsWith("$") && !reservedDataKey(key)) {
                const resolvedKey = executeSync({ executeAST: key, sandbox, node, registry, sequential });
                if (typeof resolvedKey === "string" || typeof resolvedKey === "number") {
                    finalKey = String(resolvedKey);
                }
            } else if (key.includes('{{') && key.includes('}}')) {
                finalKey = resolveInlinePlaceholders(key, { sandbox, node, registry, sequential }, executeSync, value => resolveReference(value, registry, sandbox));
            }

            let finalValue = targetNode[key];
            if (typeof finalValue === "string") {
                if (finalValue.startsWith("$") && !reservedDataKey(finalValue)) {
                    finalValue = executeSync({ executeAST: finalValue, sandbox, node, registry, sequential });
                } else if (finalValue.includes('{{') && finalValue.includes('}}')) {
                    finalValue = resolveInlinePlaceholders(finalValue, { sandbox, node, registry, sequential }, executeSync, value => resolveReference(value, registry, sandbox));
                }
            } else if (Array.isArray(finalValue) || (typeof finalValue === "object" && finalValue !== null)) {
                finalValue = executeSync({ executeAST: finalValue, sandbox, node, registry, sequential });
            }

            if (finalKey === '$return') {
                raiseReturn(finalValue);
            }

            resolvedObject[finalKey] = finalValue;
            registry.set(finalKey, finalValue);
            if (sandbox && typeof sandbox === 'object') {
                sandbox[finalKey] = finalValue;
            }
        }
        return resolvedObject;
}
async function executeControlAsync({ executeAST, sandbox, node, registry, sequential = false } = {}) {
    const targetNode = executeAST;
    const keys = Object.keys(targetNode);
        const structuralKey = keys.length === 1 ? keys[0] : undefined;
        if (structuralKey?.startsWith("$") && structuralKey.includes(".$")) {
            throw new Error(`AST operators must be composed as nested objects, not '${structuralKey}'.`);
        }

        if (structuralKey === "$null") {
            return await resolveNullish(targetNode.$null, { sandbox, node, registry, sequential }, true);
        }

        if (structuralKey === "$await") {
            return await executeAsync({
                executeAST: targetNode.$await,
                sandbox,
                node,
                registry,
                sequential
            });
        }

        if (structuralKey === "$function" || structuralKey === "$async") {
            const { callback, bind } = createASTFunction(targetNode, { sandbox, node, registry });
            if (bind === undefined) return callback;
            const thisArg = await executeAsync({ executeAST: bind, sandbox, node, registry, sequential });
            return callback.bind(thisArg);
        }

        // Context Function/Operator Evaluation for single key objects
        if (structuralKey?.startsWith("$")) {
            const key = structuralKey;

            let resolvedOperator = resolveReference(key, registry, sandbox, true, true);
            if (resolvedOperator instanceof Promise) resolvedOperator = await resolvedOperator;
            if (resolvedOperator.found || resolvedOperator.assignmentScope) {
                return await invokeOperator(key, resolvedOperator, targetNode[key], sandbox, node, registry, sequential, executeAsync, true);
            }
        }

        const resolvedObject = {};
        for (const key of keys) {
            throwLoopControl(key);
            if (key === "$return") {
                return executeReturn(targetNode[key], { sandbox, node, registry, sequential }, true);
            }

            if (key.startsWith("$")) {
                let operator = resolveReference(key, registry, sandbox, true, true);
                if (operator instanceof Promise) operator = await operator;
                if (
                    typeof operator.value === "function" ||
                    operator.assignmentScope
                ) {
                    if (requiresStructuralDispatch(key)) {
                        resolvedObject[key] = await executeAsync({
                            executeAST: { [key]: targetNode[key] },
                            sandbox,
                            node,
                            registry,
                            sequential
                        });
                    } else {
                        resolvedObject[key] = await invokeOperator(key, operator, targetNode[key], sandbox, node, registry, sequential, executeAsync, true);
                    }
                    continue;
                }
            }

            let finalKey = key;

            if (key.startsWith("$") && !reservedDataKey(key)) {
                const resolvedKey = await executeAsync({ executeAST: key, sandbox, node, registry, sequential });
                if (typeof resolvedKey === "string" || typeof resolvedKey === "number") {
                    finalKey = String(resolvedKey);
                }
            } else if (key.includes('{{') && key.includes('}}')) {
                finalKey = await resolveInlinePlaceholders(key, { sandbox, node, registry, sequential }, executeAsync, value => resolveReference(value, registry, sandbox, false, true));
            }

            let finalValue = targetNode[key];
            if (typeof finalValue === "string") {
                if (finalValue.startsWith("$") && !reservedDataKey(finalValue)) {
                    finalValue = await executeAsync({ executeAST: finalValue, sandbox, node, registry, sequential });
                } else if (finalValue.includes('{{') && finalValue.includes('}}')) {
                    finalValue = await resolveInlinePlaceholders(finalValue, { sandbox, node, registry, sequential }, executeAsync, value => resolveReference(value, registry, sandbox, false, true));
                }
            } else if (Array.isArray(finalValue) || (typeof finalValue === "object" && finalValue !== null)) {
                finalValue = await executeAsync({ executeAST: finalValue, sandbox, node, registry, sequential });
            }

            if (finalKey === '$return') {
                raiseReturn(finalValue);
            }

            resolvedObject[finalKey] = finalValue;
            registry.set(finalKey, finalValue);
            if (sandbox && typeof sandbox === 'object') {
                sandbox[finalKey] = finalValue;
            }
        }
        return resolvedObject;
}
function resolveInlinePlaceholders(str, context, execute, reference) {
    let result = str;
    const regex = /\{\{\s*([\w\W]+?)\s*\}\}/g;

    function replace(placeholder, value) {
        const replacement = typeof value === "object" ? JSON.stringify(value) : String(value);
        result = result.replace(placeholder, replacement);
    }

    function next() {
        let match;
        while ((match = regex.exec(str)) !== null) {
            const [placeholder, variablePath] = match;
            const evaluate = () => execute({ executeAST: variablePath, ...context });
            if (/^\$[\w$-]+(?:\.[\w$-]+|\[\d+\])*$/.test(variablePath)) {
                const resolved = reference(variablePath);
                if (resolved instanceof Promise) {
                    return resolved.then(value => {
                        if (!value.found || value.value === variablePath) return next();
                        return Promise.resolve(evaluate()).then(value => {
                            replace(placeholder, value);
                            return next();
                        });
                    });
                }
                if (!resolved.found || resolved.value === variablePath) continue;
            }
            const value = evaluate();
            if (value instanceof Promise) {
                return value.then(value => {
                    replace(placeholder, value);
                    return next();
                });
            }
            replace(placeholder, value);
        }
        return result;
    }

    return next();
}

export async function evaluateAST({ node, executeAST, payload, sandbox = {}, scope } = {}) {
    return await evaluate({ node, executeAST, payload, sandbox, scope });
}

setEvaluators(evaluateSync, evaluate);

// Transitional alias until the public entry points are consolidated.
export { evaluate as evaluateAsync };

export default evaluate;
