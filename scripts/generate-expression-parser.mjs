import {readFileSync, writeFileSync} from 'node:fs';
const grammar = readFileSync(new URL('./expression-grammar.txt', import.meta.url), 'utf8');
const file = new URL('../src/core/operators.js', import.meta.url);
const original = readFileSync(file, 'utf8');
const direct = grammar.replace("        let parent = readPath(val, path.slice(1, -1), true, lazy);\n        if (parent instanceof Promise) parent = yield parent;\n        if (!parent.found) return undefined;\n        val = parent.value;\n\n        const property = path[path.length - 1];\n        if (lazy && val != null && !(property in Object(val)) &&\n            !isList(val) && typeof val.load === \"function\") {\n            val = yield val.load();\n        }\n        let ref = new Ref(val, property);\n\n", "        const parent = readPath(val, path.slice(1, -1), true);\n        if (!parent.found) return undefined;\n        val = parent.value;\n\n        let ref = new Ref(val, path[path.length - 1]);\n\n").replace(/        if \(deferred\?\.has\(token\)\) \{\n[\s\S]*?\n        \}\n\n/, '').replaceAll('function* ', 'function ').replaceAll('yield* ', '');
if (/\byield\b|\bdeferred\b/.test(direct)) throw new Error('Unsupported direct grammar transformation');
function optimizeDeferred(body) {
    const leaf = `    function readPrimaryLeaf(active) {
        const token = peek();
        if (!active || !token || peekNext() === "(") return null;
        if (deferred?.has(token)) {
            consume();
            const value = resolveDeferredPrimary(token);
            return { value, pending: value instanceof Promise };
        }
        if (/^\\d/.test(token)) {
            consume();
            return { value: parseFloat(token) };
        }
        if (token.startsWith("'") || token.startsWith('"')) {
            consume();
            return { value: token.slice(1, -1) };
        }
        if (token === "true" || token === "false") {
            consume();
            return { value: token === "true" };
        }
        return null;
    }

`;
    return body.replace("    function* parseMultiplicative(active) {", leaf + "    function* parseMultiplicative(active) {")
        .replace("        let left = (yield* parsePrimary(active));", "        let leaf = readPrimaryLeaf(active);\n        let left = leaf ? (leaf.pending ? yield leaf.value : leaf.value) : yield* parsePrimary(active);")
        .replace("            let right = (yield* parsePrimary(active));", "            leaf = readPrimaryLeaf(active);\n            let right = leaf ? (leaf.pending ? yield leaf.value : leaf.value) : yield* parsePrimary(active);");
}
let result = original;
for (const [kind, body] of [['DIRECT', direct], ['DEFERRED', optimizeDeferred(grammar)]]) {
    const start = `    // BEGIN GENERATED ${kind} GRAMMAR\n`;
    const end = `    // END GENERATED ${kind} GRAMMAR`;
    const a = result.indexOf(start), b = result.indexOf(end);
    if (a < 0 || b < a) throw new Error(`Missing ${kind} markers`);
    result = result.slice(0,a+start.length)+body+result.slice(b);
}
if (process.argv.includes('--check')) {
    if (result !== original) throw new Error('Generated parser is stale');
} else writeFileSync(file,result);
