import { dotNotationToObject } from "../helpers/dotNotationToObject.js";
import { getValueFromObject } from "../helpers/getValueFromObject.js";
import { queryData } from "../helpers/dataQuery.js";
import { queryElements } from "../helpers/queryElements.js";
import { browserGlobalsScope } from "./browserGlobals.js";
import { sharedGlobalsScope } from "./sharedGlobals.js";
import {
    processOperators,
    processOperatorsAsync,
    unpackTokens,
    setEvaluators,
    customOperators,
    globalOperatorNames
} from "./operators.js";

const isBrowser = typeof window !== 'undefined';
export const isomorphicSandbox = sharedGlobalsScope;
let baseSandboxScope = isBrowser ? Object.setPrototypeOf(browserGlobalsScope, sharedGlobalsScope) : Object.create(sharedGlobalsScope);

// Register environment roots without adding server imports to the browser graph.
export function registerASTGlobals(globals) {
    const descriptors = Object.getOwnPropertyDescriptors(globals);
    Object.defineProperties(baseSandboxScope, descriptors);
    for (const [name, descriptor] of Object.entries(descriptors)) {
        globalOperatorNames.add(name);
        customOperators.set(name, descriptor.get
            ? function (...args) {
                const value = descriptor.get.call(this);
                return typeof value === "function" ? value.apply(this, args) : value;
            }
            : descriptor.value);
    }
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
            if (!(key in baseSandboxScope)) setRoot(key, entry);
        }
    };

    addRoots(originalSandbox);
    addRoots(payload);
    if (data !== payload) addRoots(data);
    const serverRoots = createServerEvaluationRoots(payload || {});
    for (const [key, value] of Object.entries(serverRoots)) setRoot(key, value);

    setRoot("payload", payload);
    setRoot("$payload", payload);
    setRoot("data", data);
    setRoot("$data", data);
    setRoot("execute", execute);
    setRoot("$execute", execute);

    return { ...options, sandbox: scope };
}

function tenantService(target, organizationId, host) {
    if (!target) return undefined;
    return new Proxy(target, {
        get(targetObject, property) {
            const original = targetObject[property];
            if (typeof original !== "function") return original;
            return function (...args) {
                const request = args[0] && typeof args[0] === "object"
                    ? { ...args[0] }
                    : {};
                request.organizationId = organizationId ?? request.organizationId;
                request.host = host ?? request.host;
                if (args.length) args[0] = request;
                else args.push(request);
                return Reflect.apply(original, targetObject, args);
            };
        }
    });
}

function createServerEvaluationRoots(payload = {}) {
    const server = baseSandboxScope.$server;
    if (!server || typeof server !== "object") return {};

    const organizationId = payload.organizationId;
    const host = payload.host;
    const db = tenantService({ execute: request => server.db.execute(request) }, organizationId, host);
    const socket = tenantService({ send: request => server.send(request) }, organizationId, host);
    const context = {
        payload,
        event: payload.event,
        request: payload.request,
        response: payload.response,
        header: payload.request?.headers ?? payload.header ?? {},
        searchParams: payload.searchParams,
        key: payload.key,
        config: payload.config,
        organization: payload.organization,
        organizationId,
        host,
        db,
        socket
    };
    const api = server.api?.send
        ? { execute: request => server.api.send(request, context) }
        : undefined;

    return {
        server,
        $server: server,
        organizationId,
        host,
        db,
        $db: db,
        crud: { send: db?.execute },
        $crud: { send: db?.execute },
        socket,
        $socket: socket,
        api,
        $api: api,
        kms: server.kms ?? baseSandboxScope.$kms,
        $kms: server.kms ?? baseSandboxScope.$kms,
        fetch: (...args) => globalThis.fetch(...args),
        URL: globalThis.URL,
        request: payload.request,
        response: payload.response,
        header: payload.request?.headers ?? payload.header ?? {},
        searchParams: payload.searchParams,
        key: payload.key,
        config: payload.config,
        $payload: payload,
        $data: resolvePayloadData(payload, resolveExecute(payload)),
        $event: payload.event,
        $request: payload.request,
        $response: payload.response,
        $header: payload.request?.headers ?? payload.header ?? {},
        $searchParams: payload.searchParams,
        $key: payload.key,
        $config: payload.config,
        $organizationId: organizationId,
        $host: host
    };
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
    const server = baseSandboxScope.$server;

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

export async function evaluateAsync(options = {}) {
    try {
        if (isWorkflowDefinition(options)) {
            return await executeWorkflowDefinition(options.executeAST, options.payload);
        }
        return await executeAsync(normalizeEvaluationOptions(options));
    } catch (control) {
        return finishControl(control);
    }
}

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

function resolveScopedPath(expression, registry, sandbox, bindFunction = false) {
    if (typeof expression !== "string" || !/^\$[\w$-]+(?:\.[\w$-]+|\[\d+\])*$/.test(expression)) {
        return { found: false, value: undefined };
    }

    const path = expression.slice(1).replace(/\[(\d+)\]/g, ".$1").split(".");
    const root = path.shift();
    const prefixedRoot = `$${root}`;
    let value;

    if (registry?.has(prefixedRoot)) {
        value = registry.get(prefixedRoot);
    } else if (registry?.has(root)) {
        value = registry.get(root);
    } else if (sandbox && (prefixedRoot in sandbox || root in sandbox)) {
        value = prefixedRoot in sandbox ? sandbox[prefixedRoot] : sandbox[root];
    } else {
        return { found: false, value: undefined };
    }

    let owner = null;
    for (const property of path) {
        if (value === null || value === undefined || !(property in Object(value))) {
            return { found: false, value: undefined };
        }
        owner = value;
        value = value[property];
    }

    if (bindFunction && owner && typeof value === "function") {
        value = value.bind(owner);
    }

    return { found: true, value };
}

function resolveOperator(expression, registry, sandbox) {
    if (typeof expression !== "string" || !expression.startsWith("$")) {
        return { found: false, value: undefined };
    }

    const [root, ...path] = expression
        .replace(/\[(\d+)\]/g, ".$1")
        .split(".");
    const unprefixedRoot = root.slice(1);
    let value;

    if (registry?.has(root)) {
        value = registry.get(root);
    } else if (registry?.has(unprefixedRoot)) {
        value = registry.get(unprefixedRoot);
    } else if (sandbox && root in Object(sandbox)) {
        value = sandbox[root];
    } else if (sandbox && unprefixedRoot in Object(sandbox)) {
        value = sandbox[unprefixedRoot];
    } else if (customOperators.has(root)) {
        value = customOperators.get(root);
    } else if (customOperators.has(unprefixedRoot)) {
        value = customOperators.get(unprefixedRoot);
    } else {
        return { found: false, value: undefined };
    }

    // Keep the root reference so the shared dot-notation writer can update
    // sandbox or registry objects, including paths whose parents do not exist.
    const assignmentScope = path.length && value !== null &&
        (typeof value === "object" || typeof value === "function")
        ? { [root]: value }
        : undefined;
    let owner = null;
    for (const property of path) {
        if (value === null || value === undefined || !(property in Object(value))) {
            return { found: false, value: undefined, assignmentScope };
        }
        owner = value;
        value = value[property];
    }

    if (owner && typeof value === "function") {
        value = value.bind(owner);
    }

    return { found: true, value, assignmentScope };
}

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

function getWhileDefinition(definition, keys) {
    if (keys.length !== 2 || !keys.includes("$do") || !keys.includes("$while")) {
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
    const evaluate = isAsync ? evaluateAsync : evaluateSync;
    const execute = (thisArg, args) => {
        const { functionSandbox, functionRegistry } = createFunctionScope({
            sandbox, registry, params, args, thisArg
        });
        return evaluate({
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

function isClassLike(func) {
    if (typeof func !== "function") return false;

    const source = Function.prototype.toString.call(func);
    if (/^class\s|^class{/.test(source)) return true;

    return !!func.prototype && Object.getOwnPropertyNames(func.prototype)
        .some(member => member !== "constructor");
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

function resolveConditionalValueSync(value, context) {
    if (typeof value === "string" && value.startsWith("$")) {
        const scoped = resolveScopedPath(value, context.registry, context.sandbox);
        if (scoped.found || /^\$[\w$-]+(?:\.[\w$-]+|\[\d+\])*$/.test(value)) {
            return scoped.value;
        }
    }

    return executeSync({ executeAST: value, ...context });
}

async function resolveConditionalValueAsync(value, context) {
    if (typeof value === "string" && value.startsWith("$")) {
        const scoped = resolveScopedPath(value, context.registry, context.sandbox);
        if (scoped.found || /^\$[\w$-]+(?:\.[\w$-]+|\[\d+\])*$/.test(value)) {
            return scoped.value;
        }
    }

    return await executeAsync({ executeAST: value, ...context });
}

function selectConditionalBranch({ definition, evaluate, exists }) {
    const { source, operator, branches } = definition;
    if (!branches || typeof branches !== "object" || Array.isArray(branches)) {
        throw new TypeError("AST '$if' comparison branches must be an object.");
    }

    const sourceValue = evaluate(source);
    const sourceExists = exists(source);
    for (const [condition, branch] of Object.entries(branches)) {
        if (condition === "$else") continue;

        const conditionValue = parseConditionalValue(condition, evaluate);
        const matches = operator === "$exists"
            ? sourceExists === Boolean(conditionValue)
            : queryData(
                { value: sourceValue },
                { value: { [operator]: conditionValue } }
            );
        if (matches) {
            return { found: true, branch };
        }
    }

    return Object.prototype.hasOwnProperty.call(branches, "$else")
        ? { found: true, branch: branches.$else }
        : { found: false };
}

async function selectConditionalBranchAsync({ definition, evaluate, exists }) {
    const { source, operator, branches } = definition;
    if (!branches || typeof branches !== "object" || Array.isArray(branches)) {
        throw new TypeError("AST '$if' comparison branches must be an object.");
    }

    const sourceValue = await evaluate(source);
    const sourceExists = exists(source);
    for (const [condition, branch] of Object.entries(branches)) {
        if (condition === "$else") continue;

        const conditionValue = await parseConditionalValue(condition, evaluate);
        const matches = operator === "$exists"
            ? sourceExists === Boolean(conditionValue)
            : queryData(
                { value: sourceValue },
                { value: { [operator]: conditionValue } }
            );
        if (matches) {
            return { found: true, branch };
        }
    }

    return Object.prototype.hasOwnProperty.call(branches, "$else")
        ? { found: true, branch: branches.$else }
        : { found: false };
}

function resolveNullishSync(values, context) {
    if (!Array.isArray(values)) {
        throw new TypeError("AST '$null' requires an array of candidate values.");
    }

    for (const value of values) {
        const resolved = resolveConditionalValueSync(value, context);
        if (resolved !== null && resolved !== undefined) return resolved;
    }
}

async function resolveNullishAsync(values, context) {
    if (!Array.isArray(values)) {
        throw new TypeError("AST '$null' requires an array of candidate values.");
    }

    for (const value of values) {
        const resolved = await resolveConditionalValueAsync(value, context);
        if (resolved !== null && resolved !== undefined) return resolved;
    }
}

function executeSync({ executeAST, sandbox, node, registry, sequential = false } = {}) {
    const targetNode = executeAST !== undefined ? executeAST : node;
    if (targetNode === null || targetNode === undefined) return targetNode;

    if (!registry) {
        if (!(sandbox instanceof Map)) {
            const activeScope = Object.create(baseSandboxScope);
            Object.assign(activeScope, sandbox || {});
            if (node && activeScope.element === undefined) activeScope.element = node;
            sandbox = activeScope;
        }
        registry = sandbox instanceof Map ? sandbox : new Map(Object.entries(sandbox));
    }

    // Leaf String Evaluator: route to OperatorJS engine
    if (typeof targetNode === "string") {
        if (targetNode === "$break" || targetNode === "$continue" || targetNode === "$return") {
            throw new ASTControl(targetNode);
        }
        const scoped = resolveScopedPath(targetNode, registry, sandbox);
        if (scoped.found) return scoped.value;

        if (targetNode.includes("$") || targetNode.includes("ObjectId()") || targetNode.includes("`")) {
            let resolved = processOperators(node || null, targetNode, [], null, [], registry);
            return unpackTokens(resolved, registry);
        }
        return targetNode;
    }

    // List Evaluator: maps items sequentially in a synchronous pipeline
    if (Array.isArray(targetNode)) {
        return targetNode.map(item => executeSync({ executeAST: item, sandbox, node, registry, sequential }));
    }

    if (typeof targetNode === "object") {
        if (targetNode instanceof Date || targetNode instanceof RegExp) {
            return targetNode;
        }

        const keys = Object.keys(targetNode);
        if (keys.includes("$do") || keys.includes("$while")) {
            const { body, condition, doFirst } = getWhileDefinition(targetNode, keys);
            const context = { sandbox, node, registry, sequential: true };
            let firstIteration = true;
            let result;
            while ((firstIteration && doFirst) || resolveConditionalValueSync(condition, context)) {
                firstIteration = false;
                try {
                    result = executeSync({ executeAST: body, ...context });
                } catch (control) {
                    if (!(control instanceof ASTControl)) throw control;
                    if (control.type === "$break") break;
                    if (control.type === "$continue") continue;
                    throw control;
                }
            }
            return result;
        }

        const structuralKey = keys.length === 1 ? keys[0] : undefined;

        const isConditionalExpression = structuralKey === "$if" || structuralKey?.startsWith("$if.");

        if (structuralKey?.startsWith("$") && structuralKey.includes(".$") && !isConditionalExpression) {
            throw new Error(`AST operators must be composed as nested objects, not '${structuralKey}'.`);
        }

        if (structuralKey === "$break" || structuralKey === "$continue") {
            throw new ASTControl(structuralKey);
        }

        if (structuralKey === "$return") {
            throw new ASTControl("$return", executeSync({
                executeAST: targetNode.$return, sandbox, node, registry, sequential
            }));
        }

        if (structuralKey === "$null") {
            return resolveNullishSync(targetNode.$null, { sandbox, node, registry, sequential });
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

        if (isConditionalExpression) {
            const context = { sandbox, node, registry, sequential };
            const selected = selectConditionalBranch({
                definition: getIfDefinition(targetNode[structuralKey], structuralKey),
                evaluate: (value) => resolveConditionalValueSync(value, context),
                exists: (value) => resolveScopedPath(value, registry, sandbox).found
            });
            return selected.found
                ? executeSync({ executeAST: selected.branch, ...context })
                : undefined;
        }

        if (structuralKey === "$for") {
            const {
                source: sourceExpression,
                variable,
                body,
                shouldAwait
            } = getForDefinition(targetNode.$for);
            if (shouldAwait) {
                throw new Error("AST '$for' with '$await' requires evaluateAsync.");
            }
            const source = resolveConditionalValueSync(sourceExpression, { sandbox, node, registry, sequential });
            if (!source || typeof source[Symbol.iterator] !== "function") {
                throw new TypeError("AST '$for' source is not synchronously iterable.");
            }

            let result;
            for (const value of source) {
                const { iterationSandbox, iterationRegistry } = createIterationScope({
                    sandbox,
                    registry,
                    variable,
                    value
                });
                try {
                    result = executeSync({
                        executeAST: body,
                        sandbox: iterationSandbox,
                        node,
                        registry: iterationRegistry,
                        sequential: true
                    });
                } catch (control) {
                    if (!(control instanceof ASTControl)) throw control;
                    if (control.type === "$break") break;
                    if (control.type === "$continue") continue;
                    throw control;
                }
            }
            return result;
        }

        // Context Function/Operator Evaluation for single key objects
        if (keys.length === 1 && keys[0].startsWith("$")) {
            const key = keys[0];

            const resolvedOperator = resolveOperator(key, registry, sandbox);
            let opFunc = resolvedOperator.value;
            const { assignmentScope } = resolvedOperator;

            if (opFunc !== undefined || assignmentScope) {
                const { nestedSandbox, nestedRegistry } = createNestedScope(sandbox, registry);
                const evaluatedParam = executeSync({
                    executeAST: targetNode[key],
                    sandbox: nestedSandbox,
                    node,
                    registry: nestedRegistry,
                    sequential
                });
                if (assignmentScope && typeof opFunc !== "function") {
                    dotNotationToObject({ [key]: evaluatedParam }, assignmentScope);
                    return evaluatedParam;
                }
                let opCtx = { element: node, registry };
                if (typeof opFunc === "function") {
                    const args = Array.isArray(evaluatedParam) ? evaluatedParam : [evaluatedParam];

                    if (isClassLike(opFunc)) {
                        return new opFunc(...args);
                    }

                    // Attempt invocation as function, fallback to constructor on TypeError
                    try {
                        return opFunc.call(opCtx, ...args);
                    } catch (e) {
                        if (e instanceof TypeError && /cannot be invoked without 'new'|class constructor/i.test(e.message)) {
                            return new opFunc(...args);
                        }
                        throw e;
                    }
                }
                return opFunc;
            }
        }

        const resolvedObject = {};
        for (const key of keys) {
            if (key === "$break" || key === "$continue") {
                throw new ASTControl(key);
            }
            if (key === "$return") {
                throw new ASTControl("$return", executeSync({
                    executeAST: targetNode[key],
                    sandbox,
                    node,
                    registry,
                    sequential
                }));
            }

            if (key !== "$return" && key.startsWith("$")) {
                const operator = resolveOperator(key, registry, sandbox);
                if (
                    typeof operator.value === "function" ||
                    operator.assignmentScope
                ) {
                    resolvedObject[key] = executeSync({
                        executeAST: { [key]: targetNode[key] },
                        sandbox,
                        node,
                        registry,
                        sequential
                    });
                    continue;
                }
            }

            let finalKey = key;

            if (key.startsWith("$") && !["$array", "filter", "$storage", "$database"].includes(key)) {
                const resolvedKey = executeSync({ executeAST: key, sandbox, node, registry, sequential });
                if (typeof resolvedKey === "string" || typeof resolvedKey === "number") {
                    finalKey = String(resolvedKey);
                }
            } else if (key.includes('{{') && key.includes('}}')) {
                finalKey = resolveInlinePlaceholdersSync(key, { sandbox, node, registry, sequential });
            }

            let finalValue = targetNode[key];
            if (typeof finalValue === "string") {
                if (finalValue.startsWith("$") && !["$array", "filter", "$storage", "$database"].includes(finalValue)) {
                    finalValue = executeSync({ executeAST: finalValue, sandbox, node, registry, sequential });
                } else if (finalValue.includes('{{') && finalValue.includes('}}')) {
                    finalValue = resolveInlinePlaceholdersSync(finalValue, { sandbox, node, registry, sequential });
                }
            } else if (Array.isArray(finalValue) || (typeof finalValue === "object" && finalValue !== null)) {
                finalValue = executeSync({ executeAST: finalValue, sandbox, node, registry, sequential });
            }

            if (finalKey === '$return') {
                throw new ASTControl("$return", finalValue);
            }

            resolvedObject[finalKey] = finalValue;
            registry.set(finalKey, finalValue);
            if (sandbox && typeof sandbox === 'object') {
                sandbox[finalKey] = finalValue;
            }
        }
        return resolvedObject;
    }

    return targetNode;
}

async function executeAsync({ executeAST, sandbox, node, registry, sequential = false } = {}) {
    const targetNode = executeAST !== undefined ? executeAST : node;
    if (targetNode === null || targetNode === undefined) return targetNode;

    if (!registry) {
        if (!(sandbox instanceof Map)) {
            const activeScope = Object.create(baseSandboxScope);
            Object.assign(activeScope, sandbox || {});
            if (node && activeScope.element === undefined) activeScope.element = node;
            sandbox = activeScope;
        }
        registry = sandbox instanceof Map ? sandbox : new Map(Object.entries(sandbox));
    }

    // Leaf String Evaluator: route to OperatorJS engine
    if (typeof targetNode === "string") {
        if (targetNode === "$break" || targetNode === "$continue" || targetNode === "$return") {
            throw new ASTControl(targetNode);
        }
        const scoped = resolveScopedPath(targetNode, registry, sandbox);
        if (scoped.found) return scoped.value;

        if (targetNode.includes("$") || targetNode.includes("ObjectId()") || targetNode.includes("`")) {
            let resolved = await processOperatorsAsync(node || null, targetNode, [], null, [], registry);
            return unpackTokens(resolved, registry);
        }
        return targetNode;
    }

    // Statement arrays execute sequentially inside loops and functions.
    if (Array.isArray(targetNode)) {
        if (sequential) {
            const results = [];
            for (const item of targetNode) {
                results.push(await executeAsync({ executeAST: item, sandbox, node, registry, sequential }));
            }
            return results;
        }
        return await Promise.all(
            targetNode.map(item => executeAsync({ executeAST: item, sandbox, node, registry, sequential }))
        );
    }

    if (typeof targetNode === "object") {
        if (targetNode instanceof Date || targetNode instanceof RegExp) {
            return targetNode;
        }

        const keys = Object.keys(targetNode);
        if (keys.includes("$do") || keys.includes("$while")) {
            const { body, condition, doFirst } = getWhileDefinition(targetNode, keys);
            const context = { sandbox, node, registry, sequential: true };
            let firstIteration = true;
            let result;
            while ((firstIteration && doFirst) || await resolveConditionalValueAsync(condition, context)) {
                firstIteration = false;
                try {
                    result = await executeAsync({ executeAST: body, ...context });
                } catch (control) {
                    if (!(control instanceof ASTControl)) throw control;
                    if (control.type === "$break") break;
                    if (control.type === "$continue") continue;
                    throw control;
                }
            }
            return result;
        }

        const structuralKey = keys.length === 1 ? keys[0] : undefined;

        const isConditionalExpression = structuralKey === "$if" || structuralKey?.startsWith("$if.");

        if (structuralKey?.startsWith("$") && structuralKey.includes(".$") && !isConditionalExpression) {
            throw new Error(`AST operators must be composed as nested objects, not '${structuralKey}'.`);
        }

        if (structuralKey === "$break" || structuralKey === "$continue") {
            throw new ASTControl(structuralKey);
        }

        if (structuralKey === "$return") {
            throw new ASTControl("$return", await executeAsync({
                executeAST: targetNode.$return, sandbox, node, registry, sequential
            }));
        }

        if (structuralKey === "$null") {
            return await resolveNullishAsync(targetNode.$null, { sandbox, node, registry, sequential });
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

        if (isConditionalExpression) {
            const context = { sandbox, node, registry, sequential };
            const selected = await selectConditionalBranchAsync({
                definition: getIfDefinition(targetNode[structuralKey], structuralKey),
                evaluate: (value) => resolveConditionalValueAsync(value, context),
                exists: (value) => resolveScopedPath(value, registry, sandbox).found
            });
            return selected.found
                ? await executeAsync({ executeAST: selected.branch, ...context })
                : undefined;
        }

        if (structuralKey === "$for") {
            const {
                source: sourceExpression,
                variable,
                body,
                shouldAwait
            } = getForDefinition(targetNode.$for);
            const source = await resolveConditionalValueAsync(sourceExpression, { sandbox, node, registry, sequential });
            let result;
            if (shouldAwait) {
                const isIterable = source && (
                    typeof source[Symbol.asyncIterator] === "function" ||
                    typeof source[Symbol.iterator] === "function"
                );
                if (!isIterable) {
                    throw new TypeError("AST '$for' '$await' source is not iterable.");
                }

                for await (const value of source) {
                    const { iterationSandbox, iterationRegistry } = createIterationScope({
                        sandbox,
                        registry,
                        variable,
                        value
                    });
                    try {
                        result = await executeAsync({
                            executeAST: body,
                            sandbox: iterationSandbox,
                            node,
                            registry: iterationRegistry,
                            sequential: true
                        });
                    } catch (control) {
                        if (!(control instanceof ASTControl)) throw control;
                        if (control.type === "$break") break;
                        if (control.type === "$continue") continue;
                        throw control;
                    }
                }
            } else {
                if (!source || typeof source[Symbol.iterator] !== "function") {
                    throw new TypeError("AST '$for' source is not synchronously iterable.");
                }

                for (const value of source) {
                    const { iterationSandbox, iterationRegistry } = createIterationScope({
                        sandbox,
                        registry,
                        variable,
                        value
                    });
                    try {
                        result = await executeAsync({
                            executeAST: body,
                            sandbox: iterationSandbox,
                            node,
                            registry: iterationRegistry,
                            sequential: true
                        });
                    } catch (control) {
                        if (!(control instanceof ASTControl)) throw control;
                        if (control.type === "$break") break;
                        if (control.type === "$continue") continue;
                        throw control;
                    }
                }
            }
            return result;
        }

        // Context Function/Operator Evaluation for single key objects
        if (keys.length === 1 && keys[0].startsWith("$")) {
            const key = keys[0];

            const resolvedOperator = resolveOperator(key, registry, sandbox);
            let opFunc = resolvedOperator.value;
            const { assignmentScope } = resolvedOperator;

            if (opFunc !== undefined || assignmentScope) {
                const { nestedSandbox, nestedRegistry } = createNestedScope(sandbox, registry);
                const evaluatedParam = await executeAsync({
                    executeAST: targetNode[key],
                    sandbox: nestedSandbox,
                    node,
                    registry: nestedRegistry,
                    sequential
                });
                if (assignmentScope && typeof opFunc !== "function") {
                    dotNotationToObject({ [key]: evaluatedParam }, assignmentScope);
                    return evaluatedParam;
                }
                let opCtx = { element: node, registry };
                if (typeof opFunc === "function") {
                    const args = Array.isArray(evaluatedParam) ? evaluatedParam : [evaluatedParam];

                    if (isClassLike(opFunc)) {
                        return new opFunc(...args);
                    }

                    // Attempt invocation as function, fallback to constructor on TypeError
                    try {
                        return await opFunc.call(opCtx, ...args);
                    } catch (e) {
                        if (e instanceof TypeError && /cannot be invoked without 'new'|class constructor/i.test(e.message)) {
                            return new opFunc(...args);
                        }
                        throw e;
                    }
                }
                return opFunc;
            }
        }

        const resolvedObject = {};
        for (const key of keys) {
            if (key === "$break" || key === "$continue") {
                throw new ASTControl(key);
            }
            if (key === "$return") {
                throw new ASTControl("$return", await executeAsync({
                    executeAST: targetNode[key],
                    sandbox,
                    node,
                    registry,
                    sequential
                }));
            }

            if (key !== "$return" && key.startsWith("$")) {
                const operator = resolveOperator(key, registry, sandbox);
                if (
                    typeof operator.value === "function" ||
                    operator.assignmentScope
                ) {
                    resolvedObject[key] = await executeAsync({
                        executeAST: { [key]: targetNode[key] },
                        sandbox,
                        node,
                        registry,
                        sequential
                    });
                    continue;
                }
            }

            let finalKey = key;

            if (key.startsWith("$") && !["$array", "filter", "$storage", "$database"].includes(key)) {
                const resolvedKey = await executeAsync({ executeAST: key, sandbox, node, registry, sequential });
                if (typeof resolvedKey === "string" || typeof resolvedKey === "number") {
                    finalKey = String(resolvedKey);
                }
            } else if (key.includes('{{') && key.includes('}}')) {
                finalKey = await resolveInlinePlaceholdersAsync(key, { sandbox, node, registry, sequential });
            }

            let finalValue = targetNode[key];
            if (typeof finalValue === "string") {
                if (finalValue.startsWith("$") && !["$array", "filter", "$storage", "$database"].includes(finalValue)) {
                    finalValue = await executeAsync({ executeAST: finalValue, sandbox, node, registry, sequential });
                } else if (finalValue.includes('{{') && finalValue.includes('}}')) {
                    finalValue = await resolveInlinePlaceholdersAsync(finalValue, { sandbox, node, registry, sequential });
                }
            } else if (Array.isArray(finalValue) || (typeof finalValue === "object" && finalValue !== null)) {
                finalValue = await executeAsync({ executeAST: finalValue, sandbox, node, registry, sequential });
            }

            if (finalKey === '$return') {
                throw new ASTControl("$return", finalValue);
            }

            resolvedObject[finalKey] = finalValue;
            registry.set(finalKey, finalValue);
            if (sandbox && typeof sandbox === 'object') {
                sandbox[finalKey] = finalValue;
            }
        }
        return resolvedObject;
    }

    return targetNode;
}

function resolveInlinePlaceholdersSync(str, { sandbox, node, registry, sequential }) {
    let result = str;
    const regex = /\{\{\s*([\w\W]+?)\s*\}\}/g;
    let match;

    while ((match = regex.exec(str)) !== null) {
        const placeholder = match[0];
        const variablePath = match[1];
        const evaluatedValue = executeSync({ executeAST: variablePath, sandbox, node, registry, sequential });
        const replacement = typeof evaluatedValue === 'object' ? JSON.stringify(evaluatedValue) : String(evaluatedValue);
        result = result.replace(placeholder, replacement);
    }
    return result;
}

async function resolveInlinePlaceholdersAsync(str, { sandbox, node, registry, sequential }) {
    let result = str;
    const regex = /\{\{\s*([\w\W]+?)\s*\}\}/g;
    let match;

    while ((match = regex.exec(str)) !== null) {
        const placeholder = match[0];
        const variablePath = match[1];
        const evaluatedValue = await executeAsync({ executeAST: variablePath, sandbox, node, registry, sequential });
        const replacement = typeof evaluatedValue === 'object' ? JSON.stringify(evaluatedValue) : String(evaluatedValue);
        result = result.replace(placeholder, replacement);
    }
    return result;
}

export async function evaluateAST({ node, executeAST, payload, sandbox = {} } = {}) {
    return await evaluateAsync({ node, executeAST, payload, sandbox });
}

setEvaluators(evaluateSync, evaluateAsync);

export default evaluateSync;
