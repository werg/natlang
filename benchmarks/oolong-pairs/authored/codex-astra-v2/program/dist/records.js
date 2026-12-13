const __natlang = require("@natlang/node").__natlang;
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dayKey = dayKey;
exports.parseContext = parseContext;
const months = 'January February March April May June July August September October November December'.split(' ');
// YYYYMMDD is ordered without timezone conversions or permissive date rollover.
function dayKey(text) {
    return __natlang.own(() => {
        const match = /^([a-z]+) (\d{1,2}), (\d{4})$/i.exec(text);
        if (!match)
            throw new Error(`Invalid date: ${text}`);
        const name = match[1].toLowerCase();
        const month = months.findIndex(m => __natlang.own(() => ([m, m.slice(0, 3)].some(s => __natlang.own(() => (s.toLowerCase() === name)))))) + 1;
        const day = Number(match[2]), year = Number(match[3]);
        const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
        const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        if (!year || !month || !day || day > days[month - 1])
            throw new Error(`Invalid date: ${text}`);
        return year * 10000 + month * 100 + day;
    });
}
function parseContext(source) {
    return __natlang.own(() => {
        const rows = [];
        for (const [i, line] of source.split(/\r?\n/).entries()) {
            if (!line.trim() || (!rows.length && !/^\s*Date\b/i.test(line) && !line.includes('|| User:')))
                continue;
            const match = /^Date: ([A-Za-z]{3} \d{2}, \d{4}) \|\| User: (-?\d+) \|\| Instance: (.+)$/.exec(line);
            if (!match || !match[3].trim())
                throw new Error(`Invalid record on line ${i + 1}`);
            rows.push({ id: BigInt(match[2]), day: dayKey(match[1]), text: match[3] });
        }
        return rows;
    });
}
