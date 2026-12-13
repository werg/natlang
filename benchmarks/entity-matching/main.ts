/** `natlang run benchmarks/entity-matching -- --dataset abt-buy --arm frozen ...` */
import type { TargetContext } from '@natlang/node';
import { parseBenchmarkCliArgs, runEntityMatchingBenchmark } from './engine.js';
import type { DatasetName } from './types.js';

export async function main(context: TargetContext): Promise<number> {
  const typed = (context.arguments ?? {}) as {
    dataset?: DatasetName;
    adaptDataset?: DatasetName;
    arm?: 'frozen' | 'adapting';
    corrections?: string;
    maxPairs?: number;
  };

  const cliOptions = parseBenchmarkCliArgs(context.args);
  const options = {
    ...cliOptions,
    ...(typed.dataset ? { dataset: typed.dataset } : {}),
    ...(typed.adaptDataset ? { adaptDataset: typed.adaptDataset } : {}),
    ...(typed.arm ? { arm: typed.arm } : {}),
    ...(typed.corrections
      ? { corrections: typed.corrections.split(',').map(s => Number.parseInt(s.trim(), 10)) }
      : {}),
    ...(typed.maxPairs !== undefined ? { maxPairs: typed.maxPairs } : {}),
    // Reuse the TargetContext runtime when no explicit --endpoint/--scripted-model override was passed.
    ...(!cliOptions.endpoint && !cliOptions.scriptedModel && !cliOptions.profile ? { runtime: context.runtime } : {}),
  };

  const { receipt } = await runEntityMatchingBenchmark(options);
  context.io.output.write(`${JSON.stringify(receipt, null, 2)}\n`);
  return 0;
}
