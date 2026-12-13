import { __natlang } from "@natlang/node";
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { untrusted } from '@natlang/node';
import extract from "./extract.nl.js";
import category from "./category.nl.js";
import { normalize } from './normalize.js';
async function interpret(item) {
    return __natlang.own(async () => {
        const payload = untrusted(JSON.stringify(item.raw_payload), 'vendor payload');
        const [fields, department] = await Promise.all([extract(payload), category(payload)]);
        return { fields, department };
    });
}
// Only reuse semantic readings for identical vendor data. Always reapply the
// current allowlist, rates and invariants, even on a cache hit.
async function adapt(item, directory) {
    return __natlang.own(async () => {
        const key = createHash('sha256').update(JSON.stringify([item.vendor_id, item.raw_payload])).digest('hex');
        const file = join(directory, 'catalog-v1-' + key + '.json');
        try {
            return JSON.parse(await readFile(file, 'utf8'));
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                throw error;
        }
        const reading = await interpret(item);
        await mkdir(directory, { recursive: true });
        const temp = file + '.' + randomUUID();
        await writeFile(temp, JSON.stringify(reading), { mode: 0o600 });
        await rename(temp, file);
        return reading;
    });
}
export async function main(context) {
    return __natlang.own(async () => {
        const args = context.arguments;
        if (args.mode !== 'cold' && args.mode !== 'adapting')
            throw new Error('Expected --mode cold or adapting');
        const item = JSON.parse(await readFile(String(args.input), 'utf8'));
        const directory = String(args['state-dir'] ?? context.stateDirectory);
        const { fields, department } = await context.runtime.run(() => __natlang.own(() => (args.mode === 'adapting' ? adapt(item, directory) : interpret(item))));
        const result = JSON.stringify(normalize(item, fields, department)) + '\n';
        if (args.output)
            await writeFile(String(args.output), result);
        else
            context.io.output.write(result);
        return 0;
    });
}
