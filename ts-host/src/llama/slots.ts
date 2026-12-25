/**
 * Slot sizing for the managed local model server (plans/BATCHED_EXECUTION.md §3.2).
 *
 * llama.cpp divides `-c` among `--parallel` slots, so N slots of C tokens each need `-c N*C`. The slot count is
 * therefore the number of C-token KV caches that fit in the memory we may spend beyond the model's weights:
 *
 *   default:  kvBudget = min(availableMemory / 2, 4 GiB);  slots = clamp(floor(kvBudget / (contextTokens * kvBytesPerToken)), 1, maxSlots)
 *   explicit (local.memoryBudgetMiB / NATLANG_MODEL_MEMORY_BUDGET_MIB, unbounded; covers weights and KV):
 *             slots = clamp(floor((budget - modelBytes) / (contextTokens * kvBytesPerToken)), 1, maxSlots)
 *
 * The default cap exists because on unified-memory machines (DGX) admitted jobs claim memory after the server starts.
 *
 * Defaults: memoryFraction 0.5, kvBytesPerToken the stock model's measured figure (LFM3 1.7B served with --swa-full: 23,000), else 65536 (64 KiB,
 * a conservative figure for sub-2B models; set
 * `local.kvBytesPerToken` or NATLANG_MODEL_KV_BYTES_PER_TOKEN for a model whose cache is larger), maxSlots 8. An
 * explicit `local.parallel` always wins. On unified-memory machines (DGX) available memory is the GPU's, so the
 * budget must be agreed with the GPU ledger: set `local.memoryBudgetMiB` to the ledger's grant.
 */
import { freemem } from 'node:os';

/** A managed server's settings: a profile's `local` object (model/config.ts) carries these and adds what selects the model. */
export type LocalServerSettings = { contextTokens?: number; gpuLayers?: number; parallel?: number; cacheRamMiB?: number; args?: string[];
  memoryBudgetMiB?: number; kvBytesPerToken?: number;
  /** Shared-Basis LoRA GGUF/safetensors basis files (`--shared-basis`, repeated; implies `--lora-per-sequence`). */
  sharedBasisFiles?: readonly string[];
  /** Position-Memory artifact bundle directory or `.gguf` file (`--position-memory-dir`). */
  positionMemoryPath?: string;
  /** Optional scope label override for `--position-memory-dir` (`--position-memory-scope`). */
  positionMemoryScope?: string;
  /** Optional top-k retrieval count override for `--position-memory-dir` (`--position-memory-top-k`). */
  positionMemoryTopK?: number;
  /** Optional cosine/verifier retrieval threshold override for `--position-memory-dir` (`--position-memory-threshold`). */
  positionMemoryThreshold?: number;
  /** Multimodal vision projector GGUF (`--mmproj`). */
  mmprojPath?: string;
  /** Visual-presence-gated LoRA GGUF (`--visual-lora`, implies `--lora-init-without-apply`). */
  visualLoraPath?: string };

export type SlotPlan = { budgetSource: 'configured-parallel' | 'memoryBudgetMiB' | 'NATLANG_MODEL_MEMORY_BUDGET_MIB' | 'default';
  slots: number; contextPerSlot: number; totalContext: number; source: 'configured' | 'memory';
  budgetBytes: number | null; modelBytes: number; kvBytesPerToken: number; formula: string };

export const DEFAULT_KV_BYTES_PER_TOKEN = 65536;
export const DEFAULT_MEMORY_FRACTION = 0.5;
export const DEFAULT_MAX_SLOTS = 8;
/** The default KV budget never exceeds this, so a server started from momentary free memory cannot crowd out later jobs. */
export const DEFAULT_KV_BUDGET_CAP_BYTES = 4 * 2 ** 30;

/** Explicit per-slot capacity, shared by profile resolution and direct llama hosts. No model capacity is inferred. */
export function configuredContextTokens(local: Pick<LocalServerSettings, 'contextTokens'> | undefined,
  environment: NodeJS.ProcessEnv = {}): number | undefined {
  const fromEnvironment = environment.NATLANG_MODEL_CONTEXT_TOKENS;
  const value = fromEnvironment === undefined ? local?.contextTokens : Number(fromEnvironment);
  if (value !== undefined && (!Number.isSafeInteger(value) || value < 1))
    throw new Error(`${fromEnvironment === undefined ? 'local.contextTokens' : 'NATLANG_MODEL_CONTEXT_TOKENS'} must be an integer >= 1`);
  return value;
}

export function planServerSlots(input: { local?: LocalServerSettings; modelBytes: number; defaultContextTokens: number;
  /** The served model's measured figure (model-catalog.ts), used before the generic default. */
  defaultKvBytesPerToken?: number; availableMemoryBytes?: number; environment?: NodeJS.ProcessEnv }): SlotPlan {
  const { local, modelBytes } = input, environment = input.environment ?? process.env;
  const contextPerSlot = configuredContextTokens(local, environment) ?? input.defaultContextTokens;
  const kvBytesPerToken = local?.kvBytesPerToken ?? (Number(environment.NATLANG_MODEL_KV_BYTES_PER_TOKEN) || input.defaultKvBytesPerToken || DEFAULT_KV_BYTES_PER_TOKEN);
  const envBudget = Number(environment.NATLANG_MODEL_MEMORY_BUDGET_MIB) || 0;
  const budgetMiB = local?.memoryBudgetMiB ?? (envBudget > 0 ? envBudget : undefined);
  const available = input.availableMemoryBytes ?? freemem();
  const explicit = budgetMiB !== undefined;
  const budgetBytes = explicit ? budgetMiB * 2 ** 20 : Math.min(Math.floor(available * DEFAULT_MEMORY_FRACTION), DEFAULT_KV_BUDGET_CAP_BYTES);
  if (local?.parallel !== undefined)
    return { budgetSource: 'configured-parallel', slots: local.parallel, contextPerSlot, totalContext: contextPerSlot * local.parallel, source: 'configured',
      budgetBytes: null, modelBytes, kvBytesPerToken, formula: 'local.parallel' };
  // An explicit budget covers weights and KV (and is unbounded); the default budget is for the KV caches alone.
  const fit = Math.floor((budgetBytes - (explicit ? modelBytes : 0)) / (contextPerSlot * kvBytesPerToken));
  const slots = Math.max(1, Math.min(DEFAULT_MAX_SLOTS, Number.isFinite(fit) ? fit : 1));
  return { budgetSource: !explicit ? 'default' : local?.memoryBudgetMiB !== undefined ? 'memoryBudgetMiB' : 'NATLANG_MODEL_MEMORY_BUDGET_MIB',
    slots, contextPerSlot, totalContext: contextPerSlot * slots, source: 'memory', budgetBytes, modelBytes, kvBytesPerToken,
    formula: `clamp(floor((${budgetBytes} - ${explicit ? modelBytes : 0}) / (${contextPerSlot} * ${kvBytesPerToken})), 1, ${DEFAULT_MAX_SLOTS}) = ${slots}` };
}
