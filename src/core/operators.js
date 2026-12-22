import { evaluate } from "./index.js";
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

const referenceRejection = Symbol("reference rejection");

async function awaitReference(value) {
    try {
        return await value;
    } catch (error) {
        throw { [referenceRejection]: true, error };
    }
}

async function readPath(value, path, project = false) {
    let owner = value;
    for (const property of path) {
        if (value == null) return { found: false, value: undefined };
        owner = value;
        if (project && isList(value) && !(property in value)) {
            value = await Promise.all(Array.from(value, async item => {
                item = await item;
                return item == null ? undefined : item[property];
            }));
            continue;
        }
        if (!(property in Object(owner))) {
            if (typeof owner.load === "function") {
                owner = await owner.load();
                if (owner == null || !(property in Object(owner)))
                    return { found: false, value: undefined };
            } else if (!project) {
                return { found: false, value: undefined };
            }
        }
        value = owner[property];
        if (value != null && (typeof value === "object" || typeof value === "function"))
            value = await value;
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
    set(val) {
        if (this.isArrayContext) {
            this.obj.forEach(item => { if (item) item[this.prop] = val; });
            return val;
        }
        if (this.obj) this.obj[this.prop] = val;
        return val;
    }
}

async function unref(val) {
    if (!(val instanceof Ref)) return val;
    if (val.isArrayContext) {
        return Promise.all(val.obj.map(async item => {
            item = await awaitReference(item);
            return item == null ? undefined : awaitReference(item[val.prop]);
        }));
    }
    const value = val.obj ? val.obj[val.prop] : undefined;
    try {
        return await value;
    } catch (error) {
        throw { [referenceRejection]: true, error };
    }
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

export function safeParse(expression, registry = new Map(), validateOnly = false, deferred) {
    if (typeof expression !== "string") return expression;
    const currentExpr = expression.trim();
    if (!currentExpr) return null;

    const tokenizerRegex = /('[^']*'|"[^"]*"|\d+(?:\.\d+)?|>=|<=|===|!==|==|!=|&&|\|\||[a-zA-Z_][a-zA-Z0-9_\.]*|[\+\-\*\/\%\(\)\?\:\<\>\!\,\=])/g;
    let tokens = tokenCache.get(currentExpr);
    if (!tokens) {
        tokens = currentExpr.match(tokenizerRegex) || [];
        if (currentExpr.replace(tokenizerRegex, "").trim()) return null;
        if (currentExpr.length <= 1024) {
            if (tokenCache.size >= TOKEN_CACHE_LIMIT) tokenCache.delete(tokenCache.keys().next().value);
            tokenCache.set(currentExpr, tokens);
        }
    }
    return new ExpressionParser(tokens, registry, deferred, expression).run(validateOnly);
}

class ExpressionParser {
    constructor(tokens, registry, deferred, expression) {
        this.tokens = tokens;
        this.position = 0;
        this.registry = registry;
        this.deferred = deferred;
        this.expression = expression;
    }
    peek() { return this.tokens[this.position]; }
    consume() { return this.tokens[this.position++]; }
    async run(validateOnly) {
        try {
            if (this.tokens.syntaxValid !== true) {
                await this.parse(false);
                if (this.peek() !== undefined) return null;
                this.tokens.syntaxValid = true;
            }
            if (validateOnly) return true;
            this.position = 0;
            const result = await this.parse();
            return this.peek() === undefined ? result instanceof Ref ? await unref(result) : result : null;
        } catch (error) {
            if (error?.[referenceRejection]) throw error.error;
            console.warn(`safeParse error: ${error.message} (Expr: "${this.expression}")`, error);
            return null;
        }
    }

    // BEGIN GENERATED SHARED GRAMMAR
    // Canonical asynchronous expression grammar.
    async parse(active = true, minPrecedence = 1) {
        let left = await this.parsePrimary(active);
        while (true) {
            const op = this.peek();
            const precedence = op === "=" ? 1 : op === "?" ? 2 :
                op === "||" ? 3 : op === "&&" ? 4 :
                comparisonOperators.has(op) ? 5 : op === "+" || op === "-" ? 6 :
                op === "*" || op === "/" || op === "%" ? 7 : 0;
            if (precedence < minPrecedence) break;
            this.consume();
            if (op === "=") {
                const right = await this.parse(active);
                if (!active) return undefined;
                const value = right instanceof Ref ? await unref(right) : right;
                return left instanceof Ref ? left.set(value) : value;
            }
            if (op === "?") {
                const condition = active && Boolean(left instanceof Ref ? await unref(left) : left);
                const yes = await this.parse(condition);
                if (this.peek() !== ":") throw new SyntaxError("Expected ':'");
                this.consume();
                const no = await this.parse(active && !condition);
                const selected = condition ? yes : no;
                return active ? selected instanceof Ref ? unref(selected) : selected : undefined;
            }
            const value = active && precedence <= 4 ? left instanceof Ref ? await unref(left) : left : undefined;
            const right = await this.parse(active && (op === "||" ? !value :
                op === "&&" ? Boolean(value) : true), precedence + 1);
            if (!active) continue;
            if (op === "||") left = value || (right instanceof Ref ? await unref(right) : right);
            else if (op === "&&") left = value && (right instanceof Ref ? await unref(right) : right);
            else {
                if (left instanceof Ref) left = await unref(left);
                const r = right instanceof Ref ? await unref(right) : right;
                if (precedence === 5) left = this.comparisonValue(left, op, r);
                else if (op === "+") left += r;
                else if (op === "-") left -= r;
                else if (op === "*") left *= r;
                else if (op === "/") left /= r;
                else left %= r;
            }
        }
        return left;
    }
    comparisonValue(l, op, r) {
        if (op === ">") return l > r;
        if (op === "<") return l < r;
        if (op === ">=") return l >= r;
        if (op === "<=") return l <= r;
        if (op === "===") return l === r;
        if (op === "!==") return l !== r;
        if (op === "==") return l == r;
        if (op === "!=") return l != r;
        return l;
    }

    async parseArguments(active) {
        const args = [];
        if (this.peek() !== ")") {
            do {
                const value = await this.parse(active);
                args.push(active ? value instanceof Ref ? await unref(value) : value : undefined);
                if (this.peek() !== ",") break;
                this.consume();
            } while (true);
        }
        if (this.peek() !== ")") throw new SyntaxError("Expected closing parenthesis");
        this.consume();
        return args;
    }

    async parsePrimary(active) {
        const token = this.consume();
        if (!token || !/^(?:[\w]|['"(\-!])/.test(token)) throw new SyntaxError("Expected expression");
        if (token === "(") {
            const value = await this.parse(active);
            if (this.peek() !== ")") throw new SyntaxError("Expected closing parenthesis");
            this.consume();
            return active ? value instanceof Ref ? unref(value) : value : undefined;
        }
        if (token === "-" || token === "!") {
            let value = await this.parsePrimary(active);
            if (!active) return undefined;
            if (value instanceof Ref) value = await unref(value);
            return token === "-" ? -value : !value;
        }
        if (!active) {
            if (this.peek() === "(") {
                this.consume();
                await this.parseArguments(false);
            }
            return undefined;
        }
        if (this.deferred?.has(token)) return this.deferred.get(token)();
        if (/^\d/.test(token)) return parseFloat(token);
        if (token.startsWith("'") || token.startsWith('"')) return token.slice(1, -1);
        if (token === "true") return true;
        if (token === "false") return false;
        if (mathConstants.hasOwnProperty(token)) return mathConstants[token];

        const path = token.split(".");
        const baseToken = path[0];
        let value;
        if (this.registry?.has(baseToken)) value = this.registry.get(baseToken);
        else if (typeof window !== "undefined" && window[baseToken]) value = window[baseToken];
        value = await awaitReference(value);
        if (path.length === 1) {
            if (this.peek() === "(" && mathFunctions.hasOwnProperty(token)) {
                this.consume();
                return invoke(mathFunctions[token], mathFunctions, await this.parseArguments(true));
            }
            if (this.peek() === "(" && typeof value === "function") {
                this.consume();
                return invoke(value, undefined, await this.parseArguments(true));
            }
            return value;
        }

        let owner = value;
        if (path.length > 2) {
            const parent = await awaitReference(readPath(value, path.slice(1, -1), true));
            if (!parent.found) return undefined;
            owner = parent.value;
        }
        const property = path[path.length - 1];
        if (owner != null && !(property in Object(owner)) && !isList(owner) && typeof owner.load === "function")
            owner = await awaitReference(owner.load());
        const ref = new Ref(owner, property);
        if (this.peek() !== "(") return ref;
        this.consume();
        return this.invokeReference(ref, await this.parseArguments(true));
    }
    async invokeReference(ref, args) {
        if (ref.isArrayContext) return Promise.all(ref.obj.map(async item => {
            item = await awaitReference(item);
            const fn = item == null ? undefined : await awaitReference(item[ref.prop]);
            return typeof fn === "function" ? await invoke(fn, item, args) : undefined;
        }));
        const owner = ref.obj;
        const fn = owner == null ? undefined : await awaitReference(owner[ref.prop]);
        return typeof fn === "function" ? invoke(fn, owner, args) : undefined;
    }
    // END GENERATED SHARED GRAMMAR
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
            return evaluate({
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

function evaluateConditionalMath(args, element, registry, exclude, params, validateOnly = false) {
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
        deferred.set(token, async () => {
            const root = source.match(/^\$[\w-]*/)?.[0];
            if (exclude.includes(root)) return undefined;
            const method = source.match(/^\$([\w]+)(\.[\w.]+\(.*\))$/s);
            const input = method && registry.has(method[1]) ? `$( ${method[1]}${method[2]} )` : source;
            const localParams = [];
            const result = await processOperators(element, input, exclude, null, localParams, registry);
            if (root === "$param") params.push(...localParams);
            return result;
        });
        expression += args.slice(start, i) + token;
        start = end;
        i = end - 1;
    }
    const masked = expression + args.slice(start);
    return safeParse(masked, registry, validateOnly, deferred);
}

// Validate nested math before the inside-out matcher can execute its children.
async function invalidNestedMath(value, registry) {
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
        if ((nested || i < outerEnd) && await evaluateConditionalMath(args, null, registry, [], [], true) !== true)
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

function processValues(elements, operator, args, objectRegistry) {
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

export async function unpackTokens(val, registry) {
    if (typeof val !== "string" || !val.includes("__OBJ_")) return val;
    if (/^__OBJ_\d+__$/.test(val) && registry.has(val)) return registry.get(val);

    let result = "", end = 0;
    for (const match of val.matchAll(/__OBJ_\d+__(?:\.[a-zA-Z0-9_]+)*(?:\([^)]*\))?/g)) {
        result += val.slice(end, match.index);
        const base = match[0].match(/^__OBJ_\d+__/)[0];
        const parsed = await (match[0] === base
            ? registry.get(base) : safeParse(match[0], registry, false, new Map()));
        const value = parsed ?? registry.get(base);
        result += value === undefined
            ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
        end = match.index + match[0].length;
    }
    return result + val.slice(end);
}

async function resolveOperator(element, operator, args, params, objectRegistry, exclude) {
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
        args = await processOperators(element, args, exclude, operator, params, objectRegistry);
    }

    // Environment roots and `$()` do not require a DOM receiver.
    let targetElements = element ? [element]
        : operator === "$" || operator === "$param" || globalOperatorNames.has(operator) ? [{}] : [];
    if (args && typeof args === "string") {
        if (!globalOperatorNames.has(operator) && args.startsWith("__OBJ_") && objectRegistry.has(args) && /^__OBJ_\d+__$/.test(args)) {
            let registeredVal = objectRegistry.get(args);
            targetElements = isList(registeredVal) ? Array.from(registeredVal) : [registeredVal];
        } else if (!customOperators.has(operator) && (operator === "$query")) {
            const qResults = queryElements({ element, selector: args });
            if (!qResults) return undefined;
            targetElements = isList(qResults) ? Array.from(qResults) : [qResults];
            if (!targetElements.length) return undefined;
        }
    }

    if (operator === "$" && typeof args === "string")
        return safeParse(args, objectRegistry);
    return processValues(targetElements, operator, args, objectRegistry);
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

export async function processOperators(element, value, exclude = [], parent, params = [], objectRegistry = new Map(), attemptedReference) {
    if (typeof value !== "string" || (!value.includes("$") && !value.includes("ObjectId()") && !value.includes("`") && !value.includes("__OBJ_"))) return value;
    // Only nested expressions need this extra preflight; direct math validates itself.
    if (/\$\s*\(/.test(value) && /\$[\s\S]*\$|\$[\s\S]*`|ObjectId\(/.test(value)) {
        const invalid = await invalidNestedMath(value, objectRegistry);
        if (invalid) return "";
    }
    let processedValue = value, unresolvedTokens;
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
        const preserveMatch = () => {
            unresolvedTokens ??= new Map();
            const token = `__UNRESOLVED_${unresolvedTokens.size}__`;
            unresolvedTokens.set(token, textToReplace);
            processedValue = replaceMatch(token);
        };
        if (exclude.includes(operator)) {
            preserveMatch();
            continue;
        }

        let resolvedValue;
        let foundReference = false;
        if (lazyMath) {
            resolvedValue = evaluateConditionalMath(args, element, objectRegistry, exclude, params, false);
        } else if (scoped) {
            const reference = attemptedReference && textToReplace === value
                ? attemptedReference : await resolveReference(textToReplace, objectRegistry);
            foundReference = reference.found;
            resolvedValue = reference.value;
        } else if (stringLiteral && layers > 1) {
            const delimiter = "`".repeat(layers - 1);
            resolvedValue = delimiter + args + delimiter;
        } else if (stringLiteral) {
            const scope = Object.assign(
                Object.create(baseSandboxScope),
                { element }
            );
            resolvedValue = String(await getValue(args, { node: element, registry: objectRegistry, sandbox: scope }));
        } else {
            resolvedValue = resolveOperator(element, operator, args, params, objectRegistry, exclude);
        }
        resolvedValue = await resolvedValue;
        if (resolvedValue === undefined && !foundReference && !globalOperatorNames.has(operator)) {
            if (operator === "$undefined" && processedValue.trim() === operator)
                return undefined;
            preserveMatch();
            continue;
        }
        if (resolvedValue === undefined && globalOperatorNames.has(operator) &&
            processedValue.trim() === textToReplace) return undefined;
        if (resolvedValue === null && operator === "$null" && processedValue.trim() === operator) {
            return null;
        }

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

    if (typeof processedValue === "string" && unresolvedTokens) {
        for (const [token, original] of Array.from(unresolvedTokens).reverse())
            processedValue = processedValue.replaceAll(token, original);
    }

    return parent ? processedValue : unpackTokens(processedValue, objectRegistry);
}

// Shared AST reference lookup. Operation keys may resolve registered operators
// and missing assignment destinations; plain references do not.
export async function resolveReference(expression, registry, sandbox, operation = false) {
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
    value = await value;
    if (!path.length)
        return { found: true, value, owner: undefined, assignmentScope: undefined, attempted: true };

    const assignmentScope = operation && value !== null &&
        (typeof value === "object" || typeof value === "function") ? { [root]: value } : undefined;
    return { ...await readPath(value, path), assignmentScope, attempted: true };
}

export async function getValue(expression, { node, registry = new Map(), sandbox } = {}) {
    if (typeof expression !== "string") return expression;
    const scoped = await resolveReference(expression, registry, sandbox);
    if (scoped.found) {
        // Literal global operators are values in a leaf expression, not function references.
        if (["$true", "$false", "$null", "$undefined"].includes(expression) &&
            scoped.value === customOperators.get(expression)) return invoke(scoped.value, { element: node, registry }, []);
        return scoped.value;
    }
    // Direct callers may supply a sandbox without constructing a registry.
    if (!scoped.attempted && sandbox && !(sandbox instanceof Map) && registry.size === 0) {
        for (const key of Object.keys(sandbox)) {
            if (!registry.has(key) && !registry.has(key.startsWith("$") ? key.slice(1) : "$" + key)) {
                registry.set(key, sandbox[key]);
            }
        }
    }
    return processOperators(node || null, expression, [], null, [], registry, scoped.attempted ? scoped : undefined);
}

function isClassLike(func) {
    if (typeof func !== "function") return false;

    const source = Function.prototype.toString.call(func);
    if (/^class\s|^class{/.test(source)) return true;

    return !!func.prototype && Object.getOwnPropertyNames(func.prototype)
        .some(member => member !== "constructor");
}


export async function invokeStructured(key, { value, owner, assignmentScope }, parameter, { node, registry }) {
    if (assignmentScope && typeof value !== "function") {
        dotNotationToObject({ [key]: parameter }, assignmentScope);
        return parameter;
    }
    if (typeof value !== "function") return value;
    const args = argumentList(parameter);
    if (owner == null && isClassLike(value)) return invoke(value, undefined, args, true);
    try {
        return await invoke(value, owner ?? { element: node, registry }, args);
    } catch (error) {
        if (error instanceof TypeError && /cannot be invoked without 'new'|class constructor/i.test(error.message)) return invoke(value, undefined, args, true);
        throw error;
    }
}
