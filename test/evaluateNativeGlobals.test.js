import assert from "node:assert/strict";
import test from "node:test";
import { builtinModules } from "node:module";
import { getBuiltinModule } from "node:process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateSync, evaluateAsync, init, processOperators } from "../src/server.js";
import { serverModules } from "../src/modules/evaluate/serverGlobals.js";
import { isomorphicSandbox } from "../src/server.js";

const hash = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

test("server registry accounts for public top-level modules and deliberate exclusions", () => {
    const intentionallyExcludedModules = new Set(["dgram", "ffi", "quic", "sqlite", "repl"]);
    const deprecatedModules = new Set(["constants", "domain", "punycode", "sys"]);
    const modules = builtinModules.map(name => name.replace(/^node:/, ""))
        .filter(name => !name.startsWith("_") && !name.includes("/"));
    assert.deepEqual(modules.filter(name => !serverModules.includes(name) && !intentionallyExcludedModules.has(name) && !deprecatedModules.has(name)), []);
    for (const name of deprecatedModules) assert.equal(serverModules.includes(name), false);
});

test("server roots preserve native APIs and leave shared scope free of Node modules", () => {
    for (const name of ["crypto", "fs", "buffer", "util", "process", "path", "module"]) {
        assert.equal(evaluateSync({ executeAST: `$node.${name}` }), getBuiltinModule(`node:${name}`));
    }
    assert.equal(evaluateSync({ executeAST: "$Buffer" }), Buffer);
    assert.equal(evaluateSync({ executeAST: "$crypto" }), globalThis.crypto);
    assert.equal(isomorphicSandbox.$crypto, globalThis.crypto);
    assert.equal("$fs" in isomorphicSandbox, false);
    assert.equal("$Buffer" in isomorphicSandbox, false);
    if (typeof globalThis.EventSource === "undefined") {
        assert.equal(evaluateSync({ executeAST: "$EventSource" }), undefined);
        assert.equal(evaluateSync({ executeAST: "$EventSource()" }), undefined);
    }
});

for (const evaluate of [evaluateSync, evaluateAsync]) {
    test(`${evaluate.name}: native objects can be created, chained, and exported`, async () => {
        const result = await evaluate({ executeAST: {
            hash: { "$node.crypto.createHash": ["sha256"] },
            updated: { "$hash.update": ["abc"] },
            $return: { "$updated.digest": ["hex"] }
        } });
        assert.equal(result, hash);
        assert.equal(await evaluate({ executeAST: {
            bytes: { "$Buffer.from": ["hello", "utf8"] },
            $return: { "$bytes.toString": ["base64"] }
        } }), "aGVsbG8=");
    });

    test(`${evaluate.name}: sandbox roots do not replace default globals`, async () => {
        const node = { crypto: { randomUUID: () => "supplied" } };
        assert.notEqual(await evaluate({ sandbox: { node }, executeAST: { "$node.crypto.randomUUID": [] } }), "supplied");
        assert.notEqual(await evaluate({ sandbox: { $node: node }, executeAST: { "$node.crypto.randomUUID": [] } }), "supplied");
        assert.equal(await evaluate({ executeAST: "$node.crypto" }), getBuiltinModule("node:crypto"));
    });

    test(`${evaluate.name}: shared constructors and native method receivers work`, async () => {
        assert.equal(await evaluate({ executeAST: {
            url: { "$URL": ["/example", "https://example.test"] },
            $return: "$url.href"
        } }), "https://example.test/example");
        assert.equal(await evaluate({ executeAST: {
            values: { "$Map": [[["key", 42]]] },
            $return: { "$values.get": ["key"] }
        } }), 42);
        assert.deepEqual(await evaluate({ executeAST: { "$Uint8Array": [[0, 128, 255]] } }), Uint8Array.of(0, 128, 255));
    });
}

test("native server modules also resolve through the string operator engine", () => {
    assert.equal(processOperators(null, "$($node.process.version)"), process.version);
    assert.equal(evaluateSync({ executeAST: "$($node.process.version)" }), process.version);
});

test("native util.promisify and crypto compose into async key generation", async () => {
    const result = await evaluateAsync({ executeAST: {
        generate: { "$node.util.promisify": "$node.crypto.generateKeyPair" },
        pair: { "$generate": ["ed25519", {}] },
        publicKey: { "$pair.publicKey.export": { type: "spki", format: "pem" } },
        $return: "$publicKey"
    } });
    assert.match(result, /^-----BEGIN PUBLIC KEY-----/);
});

test("native fs promise methods compose without dedicated AST helpers", async () => {
    const directory = await mkdtemp(join(tmpdir(), "cocreate-evaluate-native-"));
    const pathname = join(directory, "value.txt");
    try {
        assert.equal(await evaluateAsync({ sandbox: { pathname }, executeAST: {
            write: { "$node.fs.promises.writeFile": ["$pathname", "native bytes", "utf8"] },
            $return: { "$node.fs.promises.readFile": ["$pathname", "utf8"] }
        } }), "native bytes");
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("shared Web Crypto and byte encoders remain directly composable", async () => {
    const digest = await evaluateAsync({ executeAST: {
        encoder: { "$TextEncoder": [] },
        bytes: { "$encoder.encode": ["abc"] },
        digest: { "$crypto.subtle.digest": ["SHA-256", "$bytes"] },
        buffer: { "$Buffer.from": "$digest" },
        $return: { "$buffer.toString": ["hex"] }
    } });
    assert.equal(digest, hash);
    assert.equal(await evaluateAsync({ executeAST: { "$Promise.resolve": [42] } }), 42);
});

test("KMS comes from the initialized server", async () => {
    const kms = { generateKeyPair: () => "server result" };
    const evaluate = init({ kms });
    assert.equal(evaluateSync({ executeAST: "$kms" }), kms);
    assert.equal(await evaluate({ executeAST: { "$kms.generateKeyPair": [] } }), "server result");
    init({});
    assert.equal(evaluateSync({ executeAST: "$kms" }), undefined);
});

test("server service getters follow services initialized after Evaluate", async () => {
    const server = {};
    const evaluate = init(server);
    try {
        for (const name of ["db", "kms", "api", "socket"]) {
            const service = { name, identify() { return this.name; } };
            server[name] = service;
            for (const run of [evaluateSync, evaluate]) {
                assert.equal(await run({ executeAST: `$${name}` }), service);
                assert.equal(await run({ executeAST: { [`$${name}.identify`]: [] } }), name);
            }
        }
    } finally {
        init({});
    }
});
