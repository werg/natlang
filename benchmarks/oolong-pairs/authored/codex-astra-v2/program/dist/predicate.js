const __natlang = require("@natlang/node").__natlang;
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.categories = void 0;
exports.category = category;
exports.validate = validate;
exports.indexUsers = indexUsers;
exports.pairs = pairs;
const records_js_1 = require("./records.js");
exports.categories = ['description and abstract concept', 'entity', 'human being',
    'numeric value', 'location', 'abbreviation'];
function category(value) {
    return __natlang.own(() => {
        if (!exports.categories.includes(value))
            throw new Error(`Invalid category: ${value}`);
        return value;
    });
}
function validate(query) {
    return __natlang.own(() => {
        if (!Array.isArray(query.first) || !query.first.length || !Array.isArray(query.other)
            || !Array.isArray(query.dates))
            throw new Error('Invalid pair requirements');
        for (const rule of [...query.first, ...query.other]) {
            if (!Array.isArray(rule.categories) || !rule.categories.length ||
                new Set(rule.categories).size !== rule.categories.length ||
                !['at least', 'exactly'].includes(rule.comparison) ||
                !Number.isSafeInteger(rule.count) || rule.count < 0)
                throw new Error('Invalid count requirement');
            rule.categories.forEach(category);
        }
        const dates = query.dates.map(rule => __natlang.own(() => {
            category(rule.category);
            if (!['before', 'after'].includes(rule.direction))
                throw new Error('Invalid date comparison');
            return { ...rule, cutoff: (0, records_js_1.dayKey)(rule.date) };
        }));
        return { ...query, dates };
    });
}
function indexUsers(rows, labels) {
    return __natlang.own(() => {
        const users = new Map();
        for (const { id, day, text } of rows) {
            const label = category(labels.get(text));
            const stats = users.get(id) ?? new Map();
            const bucket = stats.get(label) ?? { count: 0, min: day, max: day };
            bucket.count++;
            bucket.min = Math.min(bucket.min, day);
            bucket.max = Math.max(bucket.max, day);
            stats.set(label, bucket);
            users.set(id, stats);
        }
        return users;
    });
}
function qualifies(stats, rules) {
    return __natlang.own(() => {
        return rules.every(rule => __natlang.own(() => {
            const total = rule.categories.reduce((n, c) => __natlang.own(() => (n + (stats.get(c)?.count ?? 0))), 0);
            return rule.comparison === 'exactly' ? total === rule.count : total >= rule.count;
        }));
    });
}
function* pairs(users, query) {
    const candidates = [];
    for (const [id, stats] of users) {
        const allowed = query.dates.every(({ category, direction, cutoff }) => __natlang.own(() => {
            const bucket = stats.get(category);
            return !bucket || (direction === 'after' ? bucket.min > cutoff : bucket.max < cutoff);
        }));
        if (!allowed)
            continue;
        const first = qualifies(stats, query.first);
        const other = query.other.length ? qualifies(stats, query.other) : first;
        if (first || other)
            candidates.push({ id, first, other });
    }
    candidates.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    // For a single-role user, visit only later users who satisfy the opposite role.
    // A dual-role user can pair with every later candidate, each exactly once.
    const firstIds = candidates.filter(c => c.first).map(c => c.id);
    const otherIds = candidates.filter(c => c.other).map(c => c.id);
    const allIds = candidates.map(c => c.id);
    let firstSeen = 0, otherSeen = 0;
    for (const [i, a] of candidates.entries()) {
        if (a.first)
            firstSeen++;
        if (a.other)
            otherSeen++;
        const partners = a.first && a.other ? allIds : a.first ? otherIds : firstIds;
        const start = a.first && a.other ? i + 1 : a.first ? otherSeen : firstSeen;
        for (let j = start; j < partners.length; j++)
            yield `(${a.id}, ${partners[j]})\n`;
    }
}
