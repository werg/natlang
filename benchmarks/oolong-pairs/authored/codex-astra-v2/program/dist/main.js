const __natlang = require("@natlang/node").__natlang;
"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.main = main;
const node_fs_1 = require("node:fs");
const node_1 = require("@natlang/node");
const parseQuestion_nl_1 = __importDefault(require("./parseQuestion.nl.js"));
const cache_js_1 = require("./cache.js");
const offline_js_1 = require("./offline.js");
const records_js_1 = require("./records.js");
const predicate_js_1 = require("./predicate.js");
async function main(ctx) {
    return __natlang.own(async () => {
        const args = ctx.arguments;
        const rows = (0, records_js_1.parseContext)((0, node_fs_1.readFileSync)(args.context, 'utf8'));
        const question = (0, node_fs_1.readFileSync)(args.question, 'utf8').trim();
        const mock = args['mock-labels'];
        const { query, labels, cache_hits, cache_misses } = await ctx.runtime.run(async () => __natlang.own(async () => {
            const query = (0, predicate_js_1.validate)(mock ? (0, offline_js_1.offlineQuery)(question) : await (0, parseQuestion_nl_1.default)((0, node_1.untrusted)(question, 'query')));
            const result = await (0, cache_js_1.classify)(ctx, rows.map(row => row.text), args.cache, mock);
            return { query, ...result };
        }));
        const users = (0, predicate_js_1.indexUsers)(rows, labels);
        const file = (0, node_fs_1.openSync)(args.output, 'w');
        let pairs_count = 0;
        try {
            let buffer = '';
            for (const line of (0, predicate_js_1.pairs)(users, query)) {
                buffer += line;
                pairs_count++;
                if (buffer.length >= 65536) {
                    (0, node_fs_1.writeFileSync)(file, buffer);
                    buffer = '';
                }
            }
            (0, node_fs_1.writeFileSync)(file, buffer);
        }
        finally {
            (0, node_fs_1.closeSync)(file);
        }
        const model_calls = mock ? 0 : 1 + cache_misses;
        ctx.io.output.write(JSON.stringify({ pairs_count, model_calls, cache_hits, cache_misses }) + '\n');
        return 0;
    });
}
