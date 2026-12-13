import { __natlang } from "@natlang/node";
import { readFile, writeFile } from 'node:fs/promises';
import { match } from './match.js';
import vendor from "./vendor.nl.js";
import receipt from "./receipt.nl.js";
import cause from "./cause.nl.js";
import service from "./service.nl.js";
import { decideInvoice } from './policy.js';
export function triage(p) {
    return __natlang.own(() => {
        return decideInvoice(p, match(p), { vendor, receipt, cause, service });
    });
}
export async function main(context) {
    return __natlang.own(async () => {
        const { input, output, mode } = context.arguments;
        if (mode !== 'cold' && mode !== 'adapting')
            throw new Error('Expected cold or adapting mode');
        const packet = JSON.parse(await readFile(input, 'utf8'));
        const decision = await context.runtime.run(() => __natlang.own(() => (triage(packet))));
        const json = JSON.stringify(decision) + '\n';
        if (typeof output === 'string')
            await writeFile(output, json);
        else
            context.io.output.write(json);
        return 0;
    });
}
