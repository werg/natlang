const __natlang = require("@natlang/node").__natlang;
"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.classify = classify;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_1 = require("@natlang/node");
const std_1 = require("@natlang/node/std");
const classifyInstance_nl_1 = __importDefault(require("./classifyInstance.nl.js"));
const predicate_js_1 = require("./predicate.js");
function hash(...parts) {
    return __natlang.own(() => {
        return (0, node_crypto_1.createHash)('sha256').update(JSON.stringify(parts)).digest('hex');
    });
}
function dictionary(raw) {
    return __natlang.own(() => {
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object' || Array.isArray(data))
            throw new Error('Expected JSON object');
        return data;
    });
}
async function classify(ctx, texts, path, mockPath) {
    return __natlang.own(async () => {
        const raw = mockPath ? (0, node_fs_1.readFileSync)(mockPath, 'utf8') : undefined;
        const mock = raw === undefined ? undefined : dictionary(raw);
        const root = ctx.package?.root ?? ctx.workspace;
        const identity = mock ? hash('mock', raw) : hash('natlang', ctx.executorIdentity, ctx.modelEndpoint, process.env.NATLANG_PROFILE, process.env.NATLANG_MODEL, process.env.NATLANG_PROVIDER, (0, node_fs_1.readFileSync)((0, node_path_1.join)(root, 'classifyInstance.nl'), 'utf8'), (0, node_fs_1.readFileSync)((0, node_path_1.join)(root, 'types.ts'), 'utf8'));
        const cache = path && (0, node_fs_1.existsSync)(path) ? dictionary((0, node_fs_1.readFileSync)(path, 'utf8')) : {};
        const labels = new Map();
        const missing = [];
        for (const text of new Set(texts)) {
            const key = hash(identity, text);
            if (Object.hasOwn(cache, key))
                labels.set(text, (0, predicate_js_1.category)(cache[key]));
            else
                missing.push(text);
        }
        const cache_hits = labels.size;
        const results = mock
            ? missing.map(text => __natlang.own(() => ((0, predicate_js_1.category)(mock[text]))))
            : await (0, std_1.semanticMap)(missing, text => __natlang.own(() => ((0, classifyInstance_nl_1.default)((0, node_1.untrusted)(text, 'instance')))), { concurrency: 8 });
        missing.forEach((text, i) => __natlang.own(() => {
            const label = (0, predicate_js_1.category)(results[i]);
            labels.set(text, label);
            if (path)
                cache[hash(identity, text)] = label;
        }));
        if (path && (missing.length || !(0, node_fs_1.existsSync)(path))) {
            const temp = path + '.' + (0, node_crypto_1.randomUUID)();
            (0, node_fs_1.writeFileSync)(temp, JSON.stringify(cache));
            (0, node_fs_1.renameSync)(temp, path);
        }
        return { labels, cache_hits, cache_misses: missing.length };
    });
}
