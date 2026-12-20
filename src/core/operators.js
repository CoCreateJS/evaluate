/********************************************************************************
 * Copyright (C) 2026 CoCreate and Contributors.
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 *
 ********************************************************************************/

import { dotNotationToObject, getValueFromObject, ObjectId } from "@cocreate/utils";
import { queryElements } from "@cocreate/utils/queryElements";
import { browserGlobals } from "./browserGlobals.js";
import { sharedGlobals } from "./sharedGlobals.js";
import { registerOperators } from "./globalOperators.js";

const isBrowser = typeof window !== "undefined";

// Late-binding references dynamically set at boot time to decouple circular import loops
let evaluateSyncRef = null;
let evaluateAsyncRef = null;

export function setEvaluators(syncFn, asyncFn) {
    evaluateSyncRef = syncFn;
    evaluateAsyncRef = asyncFn;
}

function parseExpression(expression) {
    if (typeof expression !== "string") return expression;

    try {
        return JSON.parse(expression);
    } catch (error) {
        console.warn("[Operator Engine] Invalid JSON passed to $evaluate.", error);
        return "";
    }
}

const mathConstants = { PI: Math.PI, E: Math.E };
const mathFunctions = {
    abs: Math.abs, ceil: Math.ceil, floor: Math.floor, round: Math.round,
    max: Math.max, min: Math.min, pow: Math.pow, sqrt: Math.sqrt,
    log: Math.log, sin: Math.sin, cos: Math.cos, tan: Math.tan,
    Number: (v) => Number(v)
};

// Shared property traversal. Projection is a string-parser policy, not an AST policy.
function isList(value) {
    return Array.isArray(value) ||
        (typeof NodeList !== "undefined" && value instanceof NodeList) ||
        (typeof HTMLCollection !== "undefined" && value instanceof HTMLCollection);
}

function readPath(value, path, project = false, lazy = false, index = 0, owner) {
    for (; index < path.length; index++) {
        if (value == null) return { found: false, value: undefined };
        const property = path[index];
        owner = value;
        if (project && isList(value) && !(property in value)) {
            value = Array.from(value, item => item ? item[property] : undefined);
        } else {
            if (!(property in Object(value))) {
                if (lazy && typeof value.load === "function") {
                    return Promise.resolve(value.load()).then(component => {
                        if (component == null || !(property in Object(component)))
                            return { found: false, value: undefined };
                        return readPath(component[property], path, project, lazy, index + 1, component);
                    });
                }
                if (!project) return { found: false, value: undefined };
            }
            value = value[property];
        }
    }
    return { found: true, value, owner };
}

// Callers retain their receiver, constructor and error-handling policies.
function invoke(value, receiver, args, construct = false) {
    return construct ? Reflect.construct(value, args) : Reflect.apply(value, receiver, args);
}

function argumentList(value) {
    return Array.isArray(value) ? value : [value];
}

class Ref {
    constructor(obj, prop) {
        this.obj = obj;
        this.prop = prop;

        this.isArrayContext = isList(obj) && !(prop in obj);

        if (this.isArrayContext && !Array.isArray(this.obj)) {
            this.obj = Array.from(this.obj);
        }
    }
    get() {
        if (this.isArrayContext) {
            return this.obj.map(item => item ? item[this.prop] : undefined);
        }
        return this.obj ? this.obj[this.prop] : undefined;
    }
    set(val) {
        if (this.isArrayContext) {
            this.obj.forEach(item => { if (item) item[this.prop] = val; });
            return val;
        }
        if (this.obj) this.obj[this.prop] = val;
        return val;
    }
}

function unref(val) {
    return val instanceof Ref ? val.get() : val;
}

function isQuotedStringLiteral(value) {
    const quote = value[0];
    if ((quote !== "'" && quote !== '"') || value.at(-1) !== quote) return false;

    for (let i = 1; i < value.length - 1; i++) {
        if (value[i] === "\\") {
            i++;
        } else if (value[i] === quote) {
            return false;
        }
    }

    return true;
}

const tokenCache = new Map();
const TOKEN_CACHE_LIMIT = 256;
const comparisonOperators = new Set([">", "<", ">=", "<=", "===", "!==", "==", "!="]);

export function safeParse(expression, registry = new Map(), validateOnly = false) {
    if (typeof expression !== "string") return expression;

    let currentExpr = expression.trim();
    if (!currentExpr) return null;

    const tokenizerRegex = /('[^']*'|"[^"]*"|\d+(?:\.\d+)?|>=|<=|===|!==|==|!=|&&|\|\||[a-zA-Z_][a-zA-Z0-9_\.]*|[\+\-\*\/\%\(\)\?\:\>\<\!\,\=])/g;
    let tokens = tokenCache.get(currentExpr);
    if (!tokens) {
        tokens = currentExpr.match(tokenizerRegex) || [];
        if (currentExpr.replace(tokenizerRegex, "").trim()) return null;
        if (currentExpr.length <= 1024) {
            if (tokenCache.size >= TOKEN_CACHE_LIMIT) tokenCache.delete(tokenCache.keys().next().value);
            tokenCache.set(currentExpr, tokens);
        }
    }
    let pos = 0;

    function peek() { return tokens[pos]; }
    function consume() { return tokens[pos++]; }

    // BEGIN GENERATED DIRECT GRAMMAR
    function parse(active = true) {
        return (parseAssignment(active));
    }

    function parseAssignment(active) {
        const left = (parseTernary(active));
        if (peek() === "=") {
            consume();
            const right = (parseAssignment(active));
            if (!active) return undefined;
            const value = unref(right);
            return left instanceof Ref ? left.set(value) : value;
        }
        return left;
    }

    function parseTernary(active) {
        const left = (parseOr(active));
        if (peek() !== "?") return left;
        consume();
        const condition = active && Boolean(unref(left));
        const yes = (parseAssignment(condition));
        if (peek() !== ":") throw new SyntaxError("Expected ':'");
        consume();
        const no = (parseAssignment(active && !condition));
        return active ? unref(condition ? yes : no) : undefined;
    }

    function parseOr(active) {
        let left = (parseAnd(active));
        while (peek() === "||") {
            consume();
            const value = active ? unref(left) : undefined;
            const right = (parseAnd(active && !value));
            left = active ? value || unref(right) : undefined;
        }
        return left;
    }

    function parseAnd(active) {
        let left = (parseComparison(active));
        while (peek() === "&&") {
            consume();
            const value = active ? unref(left) : undefined;
            const right = parseComparison(active && Boolean(value));
            left = active ? value && unref(right) : undefined;
        }
        return left;
    }

    function parseComparison(active) {
        let left = (parseAdditive(active));
        while (comparisonOperators.has(peek())) {
            let op = consume();
            let right = (parseAdditive(active));
            if (!active) continue;
            let l = unref(left), r = unref(right);
            if (op === ">") left = l > r;
            if (op === "<") left = l < r;
            if (op === ">=") left = l >= r;
            if (op === "<=") left = l <= r;
            if (op === "===") left = l === r;
            if (op === "!==") left = l !== r;
            if (op === "==") left = l == r;
            if (op === "!=") left = l != r;
        }
        return left;
    }

    function parseAdditive(active) {
        let left = (parseMultiplicative(active));
        while (peek() === "+" || peek() === "-") {
            let op = consume();
            let right = (parseMultiplicative(active));
            if (!active) continue;
            if (op === "+") left = unref(left) + unref(right);
            if (op === "-") left = unref(left) - unref(right);
        }
        return left;
    }

    function parseMultiplicative(active) {
        let left = (parsePrimary(active));
        while (peek() === "*" || peek() === "/" || peek() === "%") {
            let op = consume();
            let right = (parsePrimary(active));
            if (!active) continue;
            if (op === "*") left = unref(left) * unref(right);
            if (op === "/") left = unref(left) / unref(right);
            if (op === "%") left = unref(left) % unref(right);
        }
        return left;
    }

    function parsePrimary(active) {
        let token = consume();
        if (!token || !/^(?:[\w]|['"(\-!])/.test(token)) throw new SyntaxError("Expected expression");

        // Consume skipped syntax without resolving bindings, getters or calls.
        if (!active) {
            if (token === "-" || token === "!") (parsePrimary(false));
            else if (token === "(") {
                (parse(false));
                if (peek() !== ")") throw new SyntaxError("Expected closing parenthesis");
                consume();
            } else if (peek() === "(") {
                consume();
                if (peek() !== ")") {
                    (parse(false));
                    while (peek() === ",") { consume(); (parse(false)); }
                }
                if (peek() !== ")") throw new SyntaxError("Expected closing parenthesis");
                consume();
            }
            return undefined;
        }


        if (/^\d/.test(token)) return parseFloat(token);

        if (token.startsWith("'") || token.startsWith('"')) {
            return token.slice(1, -1);
        }

        if (token === "true") return true;
        if (token === "false") return false;

        if (token === "(") {
            let expr = unref((parse()));
            if (peek() !== ")") throw new SyntaxError("Expected closing parenthesis");
                consume();
            return expr;
        }

        if (token === "-") return -unref((parsePrimary(true)));
        if (token === "!") return !unref((parsePrimary(true)));

        if (mathConstants.hasOwnProperty(token)) return mathConstants[token];

        if (peek() === "(" && mathFunctions.hasOwnProperty(token)) {
            consume();
            let args = [];
            if (peek() !== ")") {
                args.push(unref((parse())));
                while (peek() === ",") {
                    consume();
                    args.push(unref((parse())));
                }
            }
            if (peek() !== ")") throw new SyntaxError("Expected closing parenthesis");
                consume();
            return invoke(mathFunctions[token], mathFunctions, args);
        }

        let path = token.split(".");
        let baseToken = path[0];
        let val;

        if (registry && typeof registry.get === 'function' && registry.has(baseToken)) {
            val = registry.get(baseToken);
        } else if (typeof window !== "undefined" && window[baseToken]) {
            val = window[baseToken];
        } else {
            val = undefined;
        }

        if (path.length === 1) {
            if (peek() === "(" && typeof val === "function") {
                consume();
                let args = [];
                if (peek() !== ")") {
                    args.push(unref((parse())));
                    while (peek() === ",") {
                        consume();
                        args.push(unref((parse())));
                    }
                }
                if (peek() !== ")") throw new SyntaxError("Expected closing parenthesis");
                consume();
                return invoke(val, undefined, args);
            }
            return val;
        }

        const parent = readPath(val, path.slice(1, -1), true);
        if (!parent.found) return undefined;
        val = parent.value;

        let ref = new Ref(val, path[path.length - 1]);

        if (peek() === "(") {
            consume();
            let args = [];
            if (peek() !== ")") {
                args.push(unref((parse())));
                while (peek() === ",") {
                    consume();
                    args.push(unref((parse())));
                }
            }
            if (peek() !== ")") throw new SyntaxError("Expected closing parenthesis");
                consume();

            if (ref.isArrayContext) {
                return ref.obj.map(item => {
                    let func = item ? item[ref.prop] : undefined;
                    return typeof func === "function" ? invoke(func, item, args) : undefined;
                });
            } else {
                let func = ref.obj ? ref.obj[ref.prop] : undefined;
                if (typeof func === "function") {
                    return invoke(func, ref.obj, args);
                }
            }
        }

        return ref;
    }

    // END GENERATED DIRECT GRAMMAR
    try {
        parse(false);
        if (peek() !== undefined) return null;
        if (validateOnly) return true;
        pos = 0;
        const result = parse();
        if (peek() !== undefined) return null;
        return unref(result);
    } catch (error) {
        console.warn(`safeParse error: ${error.message} (Expr: "${expression}")`, error);
        return null;
    }
}

function safeParseDeferred(expression, registry = new Map(), deferred, lazy = false) {
    class Suspension {
        constructor(promise, resume) { this.promise = promise; this.resume = resume; }
    }
    if (typeof expression !== "string") return expression;

    let currentExpr = expression.trim();
    if (!currentExpr) return null;

    const tokenizerRegex = /('[^']*'|"[^"]*"|\d+(?:\.\d+)?|>=|<=|===|!==|==|!=|&&|\|\||[a-zA-Z_][a-zA-Z0-9_\.]*|[\+\-\*\/\%\(\)\?\:\>\<\!\,\=])/g;
    let tokens = tokenCache.get(currentExpr);
    if (!tokens) {
        tokens = currentExpr.match(tokenizerRegex) || [];
        if (currentExpr.replace(tokenizerRegex, "").trim()) return null;
        if (currentExpr.length <= 1024) {
            if (tokenCache.size >= TOKEN_CACHE_LIMIT) tokenCache.delete(tokenCache.keys().next().value);
            tokenCache.set(currentExpr, tokens);
        }
    }
    let pos = 0;

    function peek() { return tokens[pos]; }
    function consume() { return tokens[pos++]; }

    // BEGIN GENERATED DEFERRED GRAMMAR
    // Canonical deferred grammar. Each rule returns either a value or an internal
    // Suspension. Ordinary Promise-valued expression results are never unwrapped.
    function isSuspension(value) { return value instanceof Suspension; }
    function continueValue(value, continuation) {
        if (!isSuspension(value)) return continuation(value);
        const resume = value.resume;
        value.resume = result => continueValue(resume(result), continuation);
        return value;
    }
    function suspendOn(value, continuation = result => result) {
        return new Suspension(Promise.resolve(value), continuation);
    }
    function finish(value) {
        if (!isSuspension(value)) return value;
        return value.promise.then(result => finish(value.resume(result)));
    }

    function parse(active = true) {
        return parseAssignment(active);
    }

    function parseAssignment(active) {
        return continueValue(parseTernary(active), left => {
            if (peek() !== "=") return left;
            consume();
            return continueValue(parseAssignment(active), right => {
                if (!active) return undefined;
                const value = unref(right);
                return left instanceof Ref ? left.set(value) : value;
            });
        });
    }

    function parseTernary(active) {
        return continueValue(parseOr(active), left => {
            if (peek() !== "?") return left;
            consume();
            const condition = active && Boolean(unref(left));
            return continueValue(parseAssignment(condition), yes => {
                if (peek() !== ":") throw new SyntaxError("Expected ':'");
                consume();
                return continueValue(parseAssignment(active && !condition), no =>
                    active ? unref(condition ? yes : no) : undefined);
            });
        });
    }

    function parseOr(active) {
        return continueValue(parseAnd(active), first => {
            let left = first;
            function next() {
                if (peek() !== "||") return left;
                consume();
                const value = active ? unref(left) : undefined;
                return continueValue(parseAnd(active && !value), right => {
                    left = active ? value || unref(right) : undefined;
                    return next();
                });
            }
            return next();
        });
    }

    function parseAnd(active) {
        return continueValue(parseComparison(active), first => {
            let left = first;
            function next() {
                if (peek() !== "&&") return left;
                consume();
                const value = active ? unref(left) : undefined;
                return continueValue(parseComparison(active && Boolean(value)), right => {
                    left = active ? value && unref(right) : undefined;
                    return next();
                });
            }
            return next();
        });
    }

    function parseComparison(active) {
        return continueValue(parseAdditive(active), first => {
            let left = first;
            function next() {
                if (!comparisonOperators.has(peek())) return left;
                const op = consume();
                return continueValue(parseAdditive(active), right => {
                    if (active) {
                        const l = unref(left), r = unref(right);
                        if (op === ">") left = l > r;
                        if (op === "<") left = l < r;
                        if (op === ">=") left = l >= r;
                        if (op === "<=") left = l <= r;
                        if (op === "===") left = l === r;
                        if (op === "!==") left = l !== r;
                        if (op === "==") left = l == r;
                        if (op === "!=") left = l != r;
                    }
                    return next();
                });
            }
            return next();
        });
    }

    function parseAdditive(active) {
        return continueValue(parseMultiplicative(active), first => {
            let left = first;
            function next() {
                const op = peek();
                if (op !== "+" && op !== "-") return left;
                consume();
                return continueValue(parseMultiplicative(active), right => {
                    if (active) left = op === "+" ? unref(left) + unref(right) : unref(left) - unref(right);
                    return next();
                });
            }
            return next();
        });
    }

    function parseMultiplicative(active) {
        return continueValue(parsePrimary(active), first => {
            let left = first;
            function next() {
                const op = peek();
                if (op !== "*" && op !== "/" && op !== "%") return left;
                consume();
                return continueValue(parsePrimary(active), right => {
                    if (active) {
                        if (op === "*") left = unref(left) * unref(right);
                        if (op === "/") left = unref(left) / unref(right);
                        if (op === "%") left = unref(left) % unref(right);
                    }
                    return next();
                });
            }
            return next();
        });
    }

    function parseArguments(active, args = []) {
        if (peek() === ")") { consume(); return args; }
        return continueValue(parse(active), value => {
            args.push(active ? unref(value) : undefined);
            if (peek() === ",") { consume(); return parseArguments(active, args); }
            if (peek() !== ")") throw new SyntaxError("Expected closing parenthesis");
            consume();
            return args;
        });
    }

    function parsePrimary(active) {
        const token = consume();
        if (!token || !/^(?:[\w]|['"(\-!])/.test(token)) throw new SyntaxError("Expected expression");

        if (!active) {
            if (token === "-" || token === "!") return parsePrimary(false);
            if (token === "(") {
                return continueValue(parse(false), () => {
                    if (peek() !== ")") throw new SyntaxError("Expected closing parenthesis");
                    consume(); return undefined;
                });
            }
            if (peek() === "(") {
                consume();
                if (peek() === ")") { consume(); return undefined; }
                return continueValue(parseArguments(false), () => undefined);
            }
            return undefined;
        }

        if (deferred?.has(token)) {
            const value = deferred.get(token)();
            return value instanceof Promise || (value != null && (typeof value === "object" || typeof value === "function") && typeof value.then === "function")
                ? suspendOn(value) : value;
        }
        if (/^\d/.test(token)) return parseFloat(token);
        if (token.startsWith("'") || token.startsWith('"')) return token.slice(1, -1);
        if (token === "true") return true;
        if (token === "false") return false;
        if (token === "(") return continueValue(parse(), value => {
            if (peek() !== ")") throw new SyntaxError("Expected closing parenthesis");
            consume(); return unref(value);
        });
        if (token === "-") return continueValue(parsePrimary(true), value => -unref(value));
        if (token === "!") return continueValue(parsePrimary(true), value => !unref(value));
        if (mathConstants.hasOwnProperty(token)) return mathConstants[token];

        const path = token.split(".");
        const baseToken = path[0];
        let value;
        if (registry && typeof registry.get === "function" && registry.has(baseToken)) value = registry.get(baseToken);
        else if (typeof window !== "undefined" && window[baseToken]) value = window[baseToken];

        if (path.length === 1) {
            if (peek() === "(" && mathFunctions.hasOwnProperty(token)) {
                consume();
                return continueValue(parseArguments(true), args => invoke(mathFunctions[token], mathFunctions, args));
            }
            if (peek() === "(" && typeof value === "function") {
                consume();
                return continueValue(parseArguments(true), args => invoke(value, undefined, args));
            }
            return value;
        }

        let parent = readPath(value, path.slice(1, -1), true, lazy);
        const withParent = parent instanceof Promise
            ? suspendOn(parent, result => result) : parent;
        return continueValue(withParent, resolvedParent => {
            if (!resolvedParent.found) return undefined;
            let owner = resolvedParent.value;
            const property = path[path.length - 1];
            const getRef = target => {
                const ref = new Ref(target, property);
                if (peek() !== "(") return ref;
                consume();
                return continueValue(parseArguments(true), args => {
                    if (ref.isArrayContext) return ref.obj.map(item => {
                        const fn = item ? item[ref.prop] : undefined;
                        return typeof fn === "function" ? invoke(fn, item, args) : undefined;
                    });
                    const fn = ref.obj ? ref.obj[ref.prop] : undefined;
                    return typeof fn === "function" ? invoke(fn, ref.obj, args) : undefined;
                });
            };
            if (lazy && owner != null && !(property in Object(owner)) && !isList(owner) && typeof owner.load === "function") {
                return suspendOn(owner.load(), component => getRef(component));
            }
            return getRef(owner);
        });
    }
    // END GENERATED DEFERRED GRAMMAR
    // Syntax validation never resolves bindings or suspends.
    if (safeParse(currentExpr, registry, true) !== true) return null;
    try {
        const result = parse();
        const complete = value => peek() === undefined ? unref(value) : null;
        if (!isSuspension(result)) return complete(result);
        return finish(result).then(complete).catch(error => {
            console.warn(`safeParse error: ${error.message} (Expr: "${expression}")`, error);
            return null;
        });
    } catch (error) {
        console.warn(`safeParse error: ${error.message} (Expr: "${expression}")`, error);
        return null;
    }
}

export const globalOperatorNames = new Set();
export const isomorphicSandbox = {};
export const baseSandboxScope = Object.create(isomorphicSandbox);

export const customOperators = new Map([
    ...Object.entries({
        "ObjectId()": () => ObjectId().toString(),
        "$": function (expression) {
            return safeParse(expression, this.registry);
        },
        $evaluate: function (expression) {
            if (!evaluateSyncRef) {
                console.warn("[Operator Engine] Evaluate reference not registered.");
                return expression;
            }
            return evaluateSyncRef({
                executeAST: parseExpression(expression),
                node: this.element,
                registry: this.registry
            });
        },
        $evaluateAsync: async function (expression) {
            if (!evaluateAsyncRef) {
                console.warn("[Operator Engine] Evaluate async reference not registered.");
                return expression;
            }
            return await evaluateAsyncRef({
                executeAST: parseExpression(expression),
                node: this.element,
                registry: this.registry
            });
        },
        $param: function (...args) { return args.length === 1 ? args[0] : args; },
        $getObjectValue: function (obj, key) {
            return getValueFromObject(obj, key);
        },
    })
]
);

registerOperators(sharedGlobals, isomorphicSandbox, customOperators, globalOperatorNames);
if (isBrowser) registerOperators(browserGlobals, baseSandboxScope, customOperators);

const isConstructor = (func, name) => {
    try {
        if (typeof func !== 'function') return false;
        if (/^\s*class\s+/.test(func.toString())) return true;
        if (!func.prototype) return false;
        const n = name || func.name;
        if (n && /^[A-Z]/.test(n)) return true;
    } catch (e) { }
    return false;
};

// Locate conditional math before executing its nested operators. Quoted text
// is opaque; the ordinary matcher remains responsible for other expressions.
function quotedEnd(text, start) {
    const quote = text[start];
    let width = 1;
    if (quote === "`") while (text[start + width] === quote) width++;
    const delimiter = quote.repeat(width);
    for (let i = start + width; i < text.length; i++) {
        if (text[i] === "\\") { i++; continue; }
        if (text.startsWith(delimiter, i)) return i + width;
    }
    return text.length;
}

function callEnd(text, start) {
    let depth = 1;
    for (let i = start + 1; i < text.length; i++) {
        const c = text[i];
        if (c === "'" || c === '"' || c === "`") { i = quotedEnd(text, i) - 1; continue; }
        if (c === "(") depth++;
        if (c === ")" && --depth === 0) return i + 1;
    }
    return -1;
}

function conditionalMath(expression) {
    let candidate;
    for (let i = 0; i < expression.length; i++) {
        const c = expression[i];
        if (c === "\\") { i++; continue; }
        if (c === "'" || c === '"' || c === "`") { i = quotedEnd(expression, i) - 1; continue; }
        if (c !== "$" || /[\w$]/.test(expression[i - 1] || "")) continue;
        const match = expression.slice(i).match(/^\$\s*\(/);
        if (!match) continue;
        const open = i + match[0].length - 1;
        const end = callEnd(expression, open);
        if (end < 0) continue;
        const args = expression.slice(open + 1, end - 1);
        if (/[?]|&&|\|\|/.test(args) && /\$|`|ObjectId\(/.test(args)) {
            candidate = { operator: "$", start: i, args, fullMatch: expression.slice(i, end), lazyMath: true };
            i = end - 1;
        }
    }
    return candidate;
}

function evaluateConditionalMath(args, element, registry, exclude, params, validateOnly = false, lazy = false) {
    const deferred = new Map();
    let expression = "", start = 0;
    for (let i = 0; i < args.length; i++) {
        const c = args[i];
        if (c === "'" || c === '"') { i = quotedEnd(args, i) - 1; continue; }
        let end;
        if (c === "`") end = quotedEnd(args, i);
        else {
            const match = args.slice(i).match(/^(?:\$[\w-]*|ObjectId(?=\s*\())/);
            if (!match || /[\w$]/.test(args[i - 1] || "")) continue;
            end = i + match[0].length;
            end += args.slice(end).match(/^(?:\.[\w$-]+|\[\d+\])*/)[0].length;
            const call = args.slice(end).match(/^\s*\(/);
            if (call) end = callEnd(args, end + call[0].length - 1);
        }
        if (end <= i) continue;
        const source = args.slice(i, end);
        let token = `__LAZY_${deferred.size}__`;
        while (args.includes(token) || deferred.has(token)) token += "_";
        deferred.set(token, () => {
            const root = source.match(/^\$[\w-]*/)?.[0];
            if (exclude.includes(root)) return undefined;
            const method = source.match(/^\$([\w]+)(\.[\w.]+\(.*\))$/s);
            const input = method && registry.has(method[1]) ? `$( ${method[1]}${method[2]} )` : source;
            const localParams = [];
            const result = processOperators(element, input, exclude, null, localParams, registry, lazy);
            if (result?.params && Array.isArray(result.params) && result.objectRegistry === registry)
                return resumeOperators(element, result, exclude, null, registry, root === "$param" ? params : undefined, lazy);
            if (root === "$param") params.push(...localParams);
            return lazy && typeof result === "string" && result.includes("__OBJ_")
                ? unpackTokensAsync(result, registry)
                : result;
        });
        expression += args.slice(start, i) + token;
        start = end;
        i = end - 1;
    }
    const masked = expression + args.slice(start);
    return validateOnly ? safeParse(masked, registry, true) : safeParseDeferred(masked, registry, deferred, lazy);
}

// Validate nested math before the inside-out matcher can execute its children.
function invalidNestedMath(value, registry) {
    let outerEnd = -1;
    for (let i = 0; i < value.length; i++) {
        const c = value[i];
        if (c === "\\") { i++; continue; }
        if (c === "'" || c === '"' || c === "`") { i = quotedEnd(value, i) - 1; continue; }
        if (c !== "$" || /[\w$]/.test(value[i - 1] || "")) continue;
        const match = value.slice(i).match(/^\$\s*\(/);
        if (!match) continue;
        const open = i + match[0].length - 1;
        const end = callEnd(value, open);
        if (end < 0) return { start: i, end: value.length };
        const args = value.slice(open + 1, end - 1);
        const nested = /\$|`|ObjectId\(/.test(args);
        if ((nested || i < outerEnd) && evaluateConditionalMath(args, null, registry, [], [], true) !== true)
            return { start: i, end };
        if (nested) outerEnd = Math.max(outerEnd, end);
    }
}

const findInnermostOperator = (expression, registry) => {
    const conditional = (expression.includes("?") || expression.includes("&&") || expression.includes("||"))
        ? conditionalMath(expression) : undefined;
    if (conditional) return conditional;
    const parens = [];
    let stack = [];
    let inSQ = false, inDQ = false;

    for (let i = 0; i < expression.length; i++) {
        const char = expression[i];
        if (char === '\\') { i++; continue; }
        if (char === '"' && !inSQ) inDQ = !inDQ;
        if (char === "'" && !inDQ) inSQ = !inSQ;
        if (inSQ || inDQ) continue;

        if (char === "`") {
            let layers = 1;
            while (expression[i + layers] === "`") layers++;
            let delimiter = "`".repeat(layers);
            let end = expression.indexOf(delimiter, i + layers);
            // Two adjacent backticks can also represent an empty string.
            if (end === -1 && layers > 1) {
                layers = 1;
                delimiter = "`";
                end = i + 1;
            }
            while (end !== -1) {
                let escapes = 0;
                for (let j = end - 1; j >= 0 && expression[j] === "\\"; j--) escapes++;
                if (escapes % 2 === 0) break;
                end = expression.indexOf(delimiter, end + delimiter.length);
            }
            if (end !== -1) {
                return {
                    stringLiteral: true,
                    layers,
                    start: i,
                    args: expression.slice(i + layers, end),
                    fullMatch: expression.slice(i, end + layers)
                };
            }
        }

        if (char === '(') {
            stack.push(i);
        } else if (char === ')') {
            if (stack.length > 0) {
                const start = stack.pop();
                (parens[stack.length] ??= []).push({ start, end: i });
            }
        }
    }



    function stripParentheses(str) {
        let result = str.trim();
        if (result.startsWith("(") && result.endsWith(")")) {
            let balance = 0;
            let isMatchedPair = true;
            for (let i = 0; i < result.length - 1; i++) {
                if (result[i] === '(') balance++;
                else if (result[i] === ')') balance--;
                if (balance === 0) { isMatchedPair = false; break; }
            }
            if (isMatchedPair && balance === 1) {
                return result.substring(1, result.length - 1);
            }
        }
        return result;
    }

    for (let depth = parens.length - 1; depth >= 0; depth--) {
        const group = parens[depth];
        if (!group) continue;
        for (let j = group.length - 1; j >= 0; j--) {
            const p = group[j];
            const leftPart = expression.substring(0, p.start);

            const match = leftPart.match(/(?:^|[^\w\$])(\$[\w\-]*|ObjectId\b)\s*$/);

            if (match) {
                let opName = match[1] === 'ObjectId' ? 'ObjectId()' : match[1];
                if (customOperators.has(opName) || /^\$[\w\-]*$/.test(opName)) {
                    const fullMatchStart = match.index + match[0].indexOf(match[1]);
                    const fullMatch = expression.substring(fullMatchStart, p.end + 1);

                    return {
                        operator: opName,
                        start: fullMatchStart,
                        args: expression.substring(p.start + 1, p.end).trim(),
                        fullMatch,
                        rawContent: fullMatch
                    };
                }
            }
        }

    }

    const bareRegex = /(?:^|[^\w\$])(\$[\w\-]+|ObjectId\b)/g;
    let bareMatch;
    let bareCandidate;

    const unquotedExpression = expression.replace(
        /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g,
        literal => " ".repeat(literal.length)
    );
    while ((bareMatch = bareRegex.exec(unquotedExpression)) !== null) {
        let possibleOp = bareMatch[1];
        let opName = possibleOp === 'ObjectId' ? 'ObjectId()' : possibleOp;
        const rootEnd = bareMatch.index + bareMatch[0].length;
        const scoped = possibleOp.startsWith("$") && !customOperators.has(opName) &&
            (registry.has(possibleOp) || registry.has(possibleOp.slice(1)));
        if (scoped) {
            const path = expression.slice(rootEnd).match(/^(?:\.[\w$-]+|\[\d+\])*/)[0];
            possibleOp += path;
            bareRegex.lastIndex = rootEnd + path.length;
        }
        let remainder = expression.substring(bareRegex.lastIndex);
        if (!/^\s*\(/.test(remainder)) {
            if (scoped || customOperators.has(opName) || /^\$[\w\-]+$/.test(opName)) {
                bareCandidate = {
                    operator: opName,
                    scoped,
                    args: undefined,
                    rawContent: possibleOp,
                    fullMatch: possibleOp,
                    start: rootEnd - bareMatch[1].length
                };
            }
        }
    }

    if (bareCandidate) return bareCandidate;

    return { operator: null, args: stripParentheses(expression), rawContent: expression.trim() };
};

function splitArguments(args) {
    const parsedArgs = [];
    let start = 0;
    let inSQ = false, inDQ = false;
    let depth = 0;

    for (let i = 0; i < args.length; i++) {
        const char = args[i];
        if (char === '\\') {
            if (i + 1 < args.length) i++;
            continue;
        }
        if (char === "'" && !inDQ) inSQ = !inSQ;
        if (char === '"' && !inSQ) inDQ = !inDQ;

        if (!inSQ && !inDQ) {
            if (char === '(' || char === '[' || char === '{') depth++;
            else if (char === ')' || char === ']' || char === '}') depth--;
        }

        if (char === ',' && !inSQ && !inDQ && depth === 0) {
            parsedArgs.push(args.slice(start, i).trim());
            start = i + 1;
        }
    }
    const tail = args.slice(start).trim();
    if (tail !== "") parsedArgs.push(tail);
    return parsedArgs;
}

function processValues(elements, operator, args, parent, objectRegistry) {
    let parsedArgs;
    const hasCustomOperator = customOperators.has(operator);
    const customOp = customOperators.get(operator);
    let results = [];
    let hasValidProperty = hasCustomOperator;
    const preserveNullish = operator === "$undefined" || operator === "$null";

    for (const el of elements) {
        if (!el) continue;
        let rawValue = hasCustomOperator ? customOp : undefined;
        const propName = hasCustomOperator ? null : operator.substring(1);
        if (!hasCustomOperator) {
            if (propName in el) {
                hasValidProperty = true;
                rawValue = el[propName];
            } else {
                continue;
            }
        }

        let preparedArgs = [];
        const originalWasArray = Array.isArray(args);
        const hasArgs = originalWasArray || args !== undefined;

        if (operator === "$" && typeof args === "string") {
            // safeParse consumes the expression, including its string delimiters.
            preparedArgs = [args];
        } else if (originalWasArray) {
            preparedArgs = Array.from(args);
        } else if (typeof args === "string") {
            if (args === "") {
                preparedArgs = [""];
            } else {
                parsedArgs ??= splitArguments(args);

                preparedArgs = parsedArgs.map(arg => {
                    if (/^__OBJ_\d+__$/.test(arg) && objectRegistry && objectRegistry.has(arg)) {
                        return objectRegistry.get(arg);
                    }
                    if (!isNaN(arg) && arg.trim() !== "") {
                        return Number(arg);
                    }
                    if (arg === "true") return true;
                    if (arg === "false") return false;
                    if (arg === "null") return null;
                    if (arg === "undefined") return undefined;

                    if (isQuotedStringLiteral(arg)) {
                        let unquoted = arg.slice(1, -1);
                        if (unquoted.includes("__OBJ_")) {
                            return unquoted.replace(/__OBJ_\d+__/g, (match) => {
                                if (objectRegistry && objectRegistry.has(match)) {
                                    let val = objectRegistry.get(match);
                                    return typeof val === "object" ? JSON.stringify(val) : String(val);
                                }
                                return match;
                            });
                        }
                        return unquoted;
                    }

                    if (typeof arg === "string" && arg.includes("__OBJ_")) {
                        return arg.replace(/__OBJ_\d+__/g, (match) => {
                            if (objectRegistry && objectRegistry.has(match)) {
                                let val = objectRegistry.get(match);
                                return typeof val === "object" ? JSON.stringify(val) : String(val);
                            }
                            return match;
                        });
                    }
                    return arg;
                });
            }
        } else if (hasArgs) {
            preparedArgs = [args];
        }

        if (originalWasArray) {
            preparedArgs = preparedArgs.map(a => {
                if (typeof a === 'string' && /^__OBJ_\d+__$/.test(a) && objectRegistry && objectRegistry.has(a)) {
                    return objectRegistry.get(a);
                }
                return a;
            });
        }

        if (typeof rawValue === "function") {
            try {
                let execCtx = { element: el, registry: objectRegistry };
                const callArgs = !originalWasArray && preparedArgs.length === 1
                    ? preparedArgs[0] === undefined ? [] : Array.isArray(preparedArgs[0]) ? preparedArgs[0] : preparedArgs
                    : preparedArgs;
                rawValue = invoke(rawValue, execCtx, callArgs, isConstructor(rawValue, propName));
            } catch (err) {
                console.warn(`Operator Engine: Failed to execute method or operator "${operator}"`, err);
                continue;
            }
        } else if (hasArgs && propName) {
            try {
                el[propName] = originalWasArray || preparedArgs.length > 1 ? preparedArgs : preparedArgs[0];
                rawValue = el[propName];
            } catch (err) {
                console.warn(`Operator Engine: Failed to assign property "${propName}"`, err);
                continue;
            }
        }

        if (preserveNullish || (hasCustomOperator && rawValue === undefined) ||
            (rawValue !== undefined && rawValue !== null)) {
            results.push(rawValue);
        }
    }

    if (!hasValidProperty) return undefined;
    if (results.length === 0) return "";
    if (results.length === 1) return results[0];
    return results;
}

export function unpackTokens(val, registry) {
    if (typeof val === "string") {
        if (val.startsWith("__OBJ_") && registry.has(val) && /^__OBJ_\d+__$/.test(val)) {
            return registry.get(val);
        }
        if (val.includes("__OBJ_")) {
            return val.replace(/__OBJ_\d+__(?:\.[a-zA-Z0-9_]+)*(?:\([^)]*\))?/g, (match) => {
                const parsed = safeParse(match, registry);
                if (parsed !== null && parsed !== undefined) {
                    return typeof parsed === "object" ? JSON.stringify(parsed) : String(parsed);
                }
                const baseTokenMatch = match.match(/^__OBJ_\d+__/);
                if (baseTokenMatch && registry.has(baseTokenMatch[0])) {
                    const baseVal = registry.get(baseTokenMatch[0]);
                    return typeof baseVal === "object" ? JSON.stringify(baseVal) : String(baseVal);
                }
                return "";
            });
        }
    }
    return val;
}

function unpackTokensAsync(val, registry) {
    if (typeof val !== "string" || !val.includes("__OBJ_")) return val;
    if (/^__OBJ_\d+__$/.test(val) && registry.has(val)) return registry.get(val);
    return unpackEmbeddedTokensAsync(val, registry);
}

async function unpackEmbeddedTokensAsync(val, registry) {
    let result = "", end = 0;
    for (const match of val.matchAll(/__OBJ_\d+__(?:\.[a-zA-Z0-9_]+)*(?:\([^)]*\))?/g)) {
        result += val.slice(end, match.index);
        const base = match[0].match(/^__OBJ_\d+__/)[0];
        let parsed = match[0] === base
            ? registry.get(base)
            : safeParseDeferred(match[0], registry, new Map(), true);
        if (parsed != null && (typeof parsed === "object" || typeof parsed === "function"))
            parsed = await parsed;
        const value = parsed ?? registry.get(base);
        result += value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
        end = match.index + match[0].length;
    }
    return result + val.slice(end);
}

function resolveOperator(element, operator, args, parent, params, objectRegistry, exclude, lazy) {
    if (params.some((p) => p instanceof Promise)) return "";
    // Query operators receive selector syntax (for example "$closest form input").
    // Let queryElements interpret its traversal tokens instead of treating
    // them as nested AST operators.
    if (
        operator !== "$query" &&
        operator !== "$queryAll" &&
        args &&
        typeof args === "string" &&
        args.includes("$")
    ) {
        args = processOperators(element, args, exclude, operator, params, objectRegistry, lazy);
    }

    // Environment roots and `$()` do not require a DOM receiver.
    let targetElements = element ? [element]
        : operator === "$" || operator === "$param" || globalOperatorNames.has(operator) ? [{}] : [];
    if (args && typeof args === "string") {
        if (!globalOperatorNames.has(operator) && args.startsWith("__OBJ_") && objectRegistry.has(args) && /^__OBJ_\d+__$/.test(args)) {
            let registeredVal = objectRegistry.get(args);
            targetElements = isList(registeredVal) ? Array.from(registeredVal) : [registeredVal];
        } else if (!customOperators.has(operator) && (operator === "$query")) {
            let qResults = queryElements({ element, selector: args });
            if (!qResults) {
                targetElements = [];
            } else {
                targetElements = isList(qResults) ? Array.from(qResults) : [qResults];
            }
            if (!targetElements.length) return undefined;
        }
    }

    if (lazy && operator === "$" && typeof args === "string" && !params.some(p => p instanceof Promise))
        // Numeric expressions cannot traverse a loadable property.
        return /^[\d\s.+\-*/%()?:<>=!&|]+$/.test(args)
            ? safeParse(args, objectRegistry)
            : safeParseDeferred(args, objectRegistry, new Map(), true);
    let value = processValues(targetElements, operator, args, parent, objectRegistry);
    return value;
}

// A conservative lexical plan for independent references in plain text.
// Keep the general matcher for calls, quoting, escapes and special tokens.
function plainReferencePlan(value, registry) {
    if (/[()'"`\\]|ObjectId|__OBJ_|__UNRESOLVED_|\$\$/.test(value)) return;
    const pattern = /(?:^|[^\w$])(\$[\w-]+)((?:\.[\w$-]+|\[\d+\])*)/g;
    const matches = [];
    let match, end = 0;
    while ((match = pattern.exec(value))) {
        const root = match[1];
        const start = match.index + match[0].length - root.length - match[2].length;
        if (value.slice(end, start).includes("$") || customOperators.has(root) ||
            (!registry.has(root) && !registry.has(root.slice(1)))) return;
        const fullMatch = root + match[2];
        matches.push({ operator: root, scoped: true, start, fullMatch });
        end = pattern.lastIndex;
    }
    if (value.slice(end).includes("$") || matches.length < 2) return;
    return matches;
}

export function processOperators(element, value, exclude = [], parent, params = [], objectRegistry = new Map(), lazy = false) {
    if (typeof value !== "string" || (!value.includes("$") && !value.includes("ObjectId()") && !value.includes("`"))) return value;
    // Only nested expressions need this extra preflight; direct math validates itself.
    if (/\$\s*\(/.test(value) && /\$[\s\S]*\$|\$[\s\S]*`|ObjectId\(/.test(value)) {
        const invalid = invalidNestedMath(value, objectRegistry);
        if (invalid) return "";
    }
    let processedValue = value, hasPromise = false, unresolvedTokens;
    const firstDollar = value.indexOf("$");
    let plan = firstDollar !== -1 && value.indexOf("$", firstDollar + 1) !== -1
        ? plainReferencePlan(value, objectRegistry) : undefined;

    while (typeof processedValue === "string" && (processedValue.includes("$") || processedValue.includes("ObjectId()") || processedValue.includes("`"))) {
        const next = plan?.[plan.length - 1];
        if (next && (customOperators.has(next.operator) ||
            (!objectRegistry.has(next.operator) && !objectRegistry.has(next.operator.slice(1))))) plan = undefined;
        const { operator, args, rawContent, fullMatch, stringLiteral, layers, start, scoped, lazyMath } = plan ? (plan.pop() || {}) : findInnermostOperator(processedValue, objectRegistry);
        if ((!operator && !stringLiteral) || (operator === "$param" && !args)) break;

        const textToReplace = fullMatch || rawContent;
        const replaceMatch = replacement =>
            processedValue.slice(0, start) + replacement + processedValue.slice(start + textToReplace.length);
        if (exclude.includes(operator)) {
            unresolvedTokens ??= new Map();
            const token = `__UNRESOLVED_${unresolvedTokens.size}__`;
            unresolvedTokens.set(token, textToReplace);
            processedValue = replaceMatch(token);
            continue;
        }

        let resolvedValue;
        let foundReference = false;
        if (lazyMath) {
            resolvedValue = evaluateConditionalMath(args, element, objectRegistry, exclude, params, false, lazy);
        } else if (scoped) {
            const reference = resolveReference(textToReplace, objectRegistry, undefined, false, lazy);
            if (reference instanceof Promise) {
                resolvedValue = reference.then(result => result.value);
            } else {
                foundReference = reference.found;
                resolvedValue = reference.value;
            }
        } else if (stringLiteral && layers > 1) {
            const delimiter = "`".repeat(layers - 1);
            resolvedValue = delimiter + args + delimiter;
        } else if (stringLiteral) {
            const scope = Object.assign(
                Object.create(baseSandboxScope),
                { element }
            );
            const result = getValue(args, { node: element, registry: objectRegistry, sandbox: scope, async: lazy });
            resolvedValue = result instanceof Promise ? result.then(String) : String(result);
        } else {
            resolvedValue = resolveOperator(element, operator, args, parent, params, objectRegistry, exclude, lazy);
        }
        if (resolvedValue === undefined && !foundReference && !globalOperatorNames.has(operator)) {
            if (operator === "$undefined" && processedValue.trim() === operator)
                return undefined;
            unresolvedTokens ??= new Map();
            const token = `__UNRESOLVED_${unresolvedTokens.size}__`;
            unresolvedTokens.set(token, textToReplace);
            processedValue = replaceMatch(token);
            continue;
        }
        if (resolvedValue === undefined && globalOperatorNames.has(operator) &&
            processedValue.trim() === textToReplace) return undefined;
        if (resolvedValue === null && operator === "$null" && processedValue.trim() === operator) {
            return null;
        }
        if (resolvedValue instanceof Promise) {
            const paramIndex = params.length;
            params.push(resolvedValue);
            processedValue = replaceMatch(`$$PARAM_${paramIndex}$$`);
            hasPromise = true;
            break;
        }
        if (params.some((p) => p instanceof Promise)) { hasPromise = true; break; }

        if (foundReference && processedValue === textToReplace) return resolvedValue;
        let replacement = "";
        if (operator === "$param") params.push(resolvedValue);
        else if (resolvedValue !== null && (typeof resolvedValue === "object" || typeof resolvedValue === "function" || typeof resolvedValue === "string")) {
            const token = `__OBJ_${objectRegistry.size}__`;
            objectRegistry.set(token, resolvedValue);
            replacement = token;
        } else replacement = resolvedValue ?? "";

        if (processedValue === textToReplace) { processedValue = replacement; break; }
        processedValue = replaceMatch(replacement);
    }

    if (typeof processedValue === "string") {
        if (unresolvedTokens) {
            const keys = Array.from(unresolvedTokens.keys()).reverse();
            for (const token of keys) {
                processedValue = processedValue.replaceAll(token, unresolvedTokens.get(token));
            }
        }
        if (!hasPromise && !parent && !lazy) processedValue = unpackTokens(processedValue, objectRegistry);
    }

    if (hasPromise) return { value: processedValue, params, objectRegistry };
    return processedValue;
}

export async function processOperatorsAsync(element, value, exclude = [], parent, params = [], objectRegistry = new Map()) {
    let result = processOperators(element, value, exclude, parent, params, objectRegistry, true);
    const pending = result?.params === params ? params.filter(p => p instanceof Promise) : [];
    try { return await resumeOperators(element, result, exclude, parent, objectRegistry, undefined, true); }
    finally { for (const promise of pending) { const index = params.indexOf(promise); if (index !== -1) params.splice(index, 1); } }
}

async function resumeOperators(element, result, exclude, parent, objectRegistry, collected, lazy = false) {
    while (result && typeof result === "object" && result.params) {
        const resolvedParams = await Promise.all(result.params);
        objectRegistry = result.objectRegistry || objectRegistry;
        const resumedValue = result.value.replace(/\$\$PARAM_(\d+)\$\$/g, (_, index) => {
            const token = `__OBJ_${objectRegistry.size}__`;
            objectRegistry.set(token, resolvedParams[Number(index)]);
            return token;
        });
        const nextParams = [];
        result = processOperators(element, resumedValue, exclude, parent, nextParams, objectRegistry, lazy);
        if (collected && !(result && typeof result === "object" && result.params)) collected.push(...nextParams);
    }
    return parent ? result : lazy ? unpackTokensAsync(result, objectRegistry) : unpackTokens(result, objectRegistry);
}

// Shared AST reference lookup. Operation keys may resolve registered operators
// and missing assignment destinations; plain references do not.
export function resolveReference(expression, registry, sandbox, operation = false, lazy = false) {
    if (typeof expression !== "string" || (operation ? !expression.startsWith("$") : !/^\$[\w$-]+(?:\.[\w$-]+|\[\d+\])*$/.test(expression))) {
        return { found: false, value: undefined };
    }
    const path = (expression.includes("[") ? expression.replace(/\[(\d+)\]/g, ".$1") : expression).split(".");
    const root = path.shift();
    const bare = root.slice(1);
    let value;
    if (registry?.has(root)) value = registry.get(root);
    else if (registry?.has(bare)) value = registry.get(bare);
    else if (sandbox && root in Object(sandbox)) value = sandbox[root];
    else if (sandbox && bare in Object(sandbox)) value = sandbox[bare];
    else if (operation && customOperators.has(root)) value = customOperators.get(root);
    else if (operation && customOperators.has(bare)) value = customOperators.get(bare);
    else return { found: false, value: undefined };
    const assignmentScope = operation && path.length && value !== null &&
        (typeof value === "object" || typeof value === "function") ? { [root]: value } : undefined;
    const resolved = readPath(value, path, false, lazy);
    if (resolved instanceof Promise) return resolved.then(reference => ({ ...reference, assignmentScope }));
    return { ...resolved, assignmentScope };
}

export function getValue(expression, { node, registry = new Map(), sandbox, async = false } = {}) {
    if (typeof expression !== "string") return expression;
    const scoped = resolveReference(expression, registry, sandbox, false, async);
    if (scoped instanceof Promise) return scoped.then(reference => reference.value);
    if (scoped.found) {
        // Literal global operators are values in a leaf expression, not function references.
        if (["$true", "$false", "$null", "$undefined"].includes(expression) &&
            scoped.value === customOperators.get(expression)) return invoke(scoped.value, { element: node, registry }, []);
        return scoped.value;
    }
    // Direct callers may supply a sandbox without constructing a registry.
    if (sandbox && !(sandbox instanceof Map) && registry.size === 0) {
        for (const key of Object.keys(sandbox)) {
            if (!registry.has(key) && !registry.has(key.startsWith("$") ? key.slice(1) : "$" + key)) {
                registry.set(key, sandbox[key]);
            }
        }
    }
    if (async) return processOperatorsAsync(node || null, expression, [], null, [], registry);
    return unpackTokens(processOperators(node || null, expression, [], null, [], registry), registry);
}

function isClassLike(func) {
    if (typeof func !== "function") return false;

    const source = Function.prototype.toString.call(func);
    if (/^class\s|^class{/.test(source)) return true;

    return !!func.prototype && Object.getOwnPropertyNames(func.prototype)
        .some(member => member !== "constructor");
}


function invokeConstructorFallback(error, value, args) {
    if (error instanceof TypeError && /cannot be invoked without 'new'|class constructor/i.test(error.message)) return invoke(value, undefined, args, true);
    throw error;
}

export function invokeStructured(key, { value, owner, assignmentScope }, parameter, { node, registry, async = false }) {
    if (assignmentScope && typeof value !== "function") {
        dotNotationToObject({ [key]: parameter }, assignmentScope);
        return parameter;
    }
    if (typeof value !== "function") return value;
    const args = argumentList(parameter);
    if (owner == null && isClassLike(value)) return invoke(value, undefined, args, true);
    try {
        const result = invoke(value, owner ?? { element: node, registry }, args);
        return async ? Promise.resolve(result).catch(error => invokeConstructorFallback(error, value, args)) : result;
    } catch (error) {
        return invokeConstructorFallback(error, value, args);
    }
}
