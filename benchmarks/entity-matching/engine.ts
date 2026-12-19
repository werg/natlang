/**
 * Core Entity Matching benchmark execution engine.
 *
 * Orchestrates:
 * 1. Official dataset loading + zero-leakage train/test invariant verification.
 * 2. Crisp exact blocking (`evaluateBlocking`) with optional `--no-blocking` ablation.
 * 3. Typed NatLang decision execution via `same_entity.nl` (`readout: decision`) and `runtime.decide(...)`,
 *    supporting OpenAI-compatible endpoints (SGLang, llama-server, Tinker proxy), NatLang profiles,
 *    and deterministic scripted decision scorers for offline testing.
 * 4. Frozen (`k = 0`) vs. runtime-adapting stream loops (`k in [0, 20, 50, 100, 200]`) using `CorrectionMemory`
 *    strictly from the official `train` split (including cross-domain transfer via `--adapt-dataset`),
 *    plus optional `@natlang/node/adaptation` artifact binding.
 * 5. Exact F1, calibration (ECE, Brier, AUROC), escalation curve, token/latency accounting, and provenance receipt.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createNatlangRuntime,
  decide,
  natlangRuntime,
  openAICompatibleModelTurn,
  type DecisionRequest,
  type DecisionScores,
  type ModelTurnRequest,
  type NatlangRuntime,
} from '@natlang/node';
import { bindAdaptation, loadAdaptation } from '@natlang/node/adaptation';
import sameEntity from './same_entity.nl';
import { CorrectionMemory, selectTrainingCorrections } from './adaptation.js';
import { evaluateBlocking, extractSkuTokens, jaccardSimilarity, normalizeTokens } from './blocking.js';
import {
  assertZeroLeakage,
  loadDataset,
  selectEvaluationPairs,
} from './datasets.js';
import {
  computeEscalationCurve,
  emptyFailureCounts,
  percentile,
  scoreCalibration,
  scoreClassification,
} from './scorer.js';
import type {
  BenchmarkReceipt,
  CorrectionStepReport,
  DatasetName,
  FailureCategory,
  LabeledPair,
  PairPrediction,
  ProductRecord,
  ReferencePair,
  WdcTestVariant,
} from './types.js';

export type ScriptedModelKind = 'oracle' | 'lexical' | 'constant-true' | 'constant-false' | 'inverted';

export type BenchmarkRunOptions = {
  dataset: DatasetName;
  adaptDataset?: DatasetName;
  wdcTestVariant?: WdcTestVariant;
  split?: 'valid' | 'test';
  arm: 'frozen' | 'adapting';
  corrections?: number[];
  dataDir?: string;
  endpoint?: string;
  model?: string;
  apiKey?: string;
  profile?: string;
  scriptedModel?: ScriptedModelKind;
  adaptationArtifactPath?: string;
  maxPairs?: number | null;
  blocking?: boolean;
  concurrency?: number;
  topKExamples?: number;
  seed?: number;
  temperature?: number;
  decisionSamples?: number;
  inputPricePerMillion?: number;
  outputPricePerMillion?: number;
  outPath?: string;
  savePredictionsPath?: string;
  /** Optional already-configured runtime (used by `natlang run` TargetContext). */
  runtime?: NatlangRuntime;
  /** Suppress progress stderr logs. */
  quiet?: boolean;
};

type TraceEventLike = {
  kind?: string;
  phase?: string;
  prompt_tokens?: number;
  completion_tokens?: number;
  work?: { requests?: number; completion_tokens?: number };
};

type TraceRecordLike = {
  parentCallId?: string | null;
  events?: TraceEventLike[];
};

function parsePositiveIntList(raw: string): number[] {
  const parts = raw
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => Number.parseInt(s, 10));
  if (parts.length === 0 || parts.some(n => !Number.isInteger(n) || n < 0)) {
    throw new Error(`Invalid --corrections list: "${raw}". Expected comma-separated non-negative integers.`);
  }
  return parts;
}

function classifyFailure(error: unknown): FailureCategory {
  const msg = String(error instanceof Error ? error.message : error).toLowerCase();
  if (msg.includes('timeout') || msg.includes('abort')) return 'timeout';
  if (msg.includes('type') || msg.includes('schema') || msg.includes('coerce')) return 'type_check_rejection';
  if (msg.includes('verif') || msg.includes('leakage') || msg.includes('invariant')) return 'verifier_rejection';
  if (msg.includes('json') || msg.includes('parse')) return 'parse_error';
  if (msg.includes('http') || msg.includes('fetch') || msg.includes('model') || msg.includes('decision') || msg.includes('rate')) {
    return 'model_error';
  }
  return 'crash';
}

function gitProvenance(cwd: string): { commit: string | null; dirty: boolean | null } {
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const status = execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return { commit: commit || null, dirty: status.length > 0 };
  } catch {
    return { commit: null, dirty: null };
  }
}

function computeProgramSha256(projectDir: string): string {
  const files = ['same_entity.nl', 'types.ts', 'blocking.ts', 'adaptation.ts', 'scorer.ts', 'datasets.ts', 'engine.ts'];
  const hash = createHash('sha256');
  for (const name of files) {
    const p = join(projectDir, name);
    if (existsSync(p)) {
      hash.update(name);
      hash.update('\0');
      hash.update(readFileSync(p));
      hash.update('\0');
    }
  }
  return hash.digest('hex');
}

function clampProb(p: number): number {
  return Math.min(1 - 1e-6, Math.max(1e-6, p));
}

function extractMessagesText(messages: readonly unknown[]): string {
  const chunks: string[] = [];
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') continue;
    const content = (msg as { content?: unknown }).content;
    if (typeof content === 'string') {
      chunks.push(content);
    } else if (Array.isArray(content)) {
      for (const part of content) {
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          chunks.push((part as { text: string }).text);
        }
      }
    }
  }
  return chunks.join('\n');
}

/**
 * Convert a NatLang JS-object-literal snippet (e.g. `{ id: "1", name: "Sony" }`) into strict JSON
 * without `eval`, preserving string literals untouched.
 */
function jsObjectLiteralToJson(literal: string): string {
  let out = '';
  let i = 0;
  while (i < literal.length) {
    const ch = literal[i]!;
    if (ch === '"') {
      // Copy double-quoted string verbatim.
      out += ch;
      i++;
      while (i < literal.length) {
        const sc = literal[i]!;
        out += sc;
        i++;
        if (sc === '\\' && i < literal.length) {
          out += literal[i]!;
          i++;
        } else if (sc === '"') {
          break;
        }
      }
      continue;
    }
    if (ch === '{' || ch === ',') {
      out += ch;
      i++;
      // Copy whitespace after `{` or `,`, then check for an unquoted identifier key followed by `:`.
      let ws = '';
      while (i < literal.length && /\s/.test(literal[i]!)) {
        ws += literal[i]!;
        i++;
      }
      out += ws;
      const identMatch = /^([A-Za-z_$][A-Za-z0-9_$]*)(\s*:)/.exec(literal.slice(i));
      if (identMatch) {
        out += `"${identMatch[1]!}"${identMatch[2]!}`;
        i += identMatch[0].length;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function parseJsonInputFromPrompt(text: string): {
  left?: ProductRecord;
  right?: ProductRecord;
  examples?: ReferencePair[];
} {
  // NatLang renders structured arguments as `argName: Type = { ... }` (JS object literals) or JSON.
  const extractNamedValue = (name: string): unknown => {
    const patterns = [
      new RegExp(`(?:^|\\n)${name}\\s*:[^=\\n]+?=\\s*`),
      new RegExp(`"${name}"\\s*:\\s*`),
      new RegExp(`\\b${name}\\s*=\\s*`),
    ];
    for (const pat of patterns) {
      const m = pat.exec(text);
      if (!m) continue;
      const start = m.index + m[0].length;
      const open = text[start];
      if (open !== '{' && open !== '[') continue;
      const close = open === '{' ? '}' : ']';
      let depth = 0;
      let inStr = false;
      let esc = false;
      for (let i = start; i < text.length; i++) {
        const ch = text[i]!;
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
        } else if (ch === '"') {
          inStr = true;
        } else if (ch === open) {
          depth++;
        } else if (ch === close) {
          depth--;
          if (depth === 0) {
            const slice = text.slice(start, i + 1);
            try {
              return JSON.parse(slice);
            } catch {
              try {
                return JSON.parse(jsObjectLiteralToJson(slice));
              } catch {
                break;
              }
            }
          }
        }
      }
    }
    return undefined;
  };

  return {
    left: extractNamedValue('left') as ProductRecord | undefined,
    right: extractNamedValue('right') as ProductRecord | undefined,
    examples: extractNamedValue('examples') as ReferencePair[] | undefined,
  };
}

/**
 * Deterministic scripted NatLang ModelDriver with genuine `decide` scorer (`DecisionScorer`)
 * for offline unit tests and smoke runs.
 */
export function createScriptedDecisionDriver(
  kind: ScriptedModelKind,
  goldByPairId?: ReadonlyMap<string, 0 | 1>,
) {
  const scoreProbability = (request: DecisionRequest): { pTrue: number; promptTokens: number } => {
    const promptText = extractMessagesText(request.messages);
    const promptTokens = Math.max(16, Math.ceil(promptText.length / 4));
    const parsed = parseJsonInputFromPrompt(promptText);
    const left = parsed.left;
    const right = parsed.right;
    const examples = Array.isArray(parsed.examples) ? parsed.examples : [];

    if (kind === 'constant-true') return { pTrue: 0.9, promptTokens };
    if (kind === 'constant-false') return { pTrue: 0.1, promptTokens };

    if ((kind === 'oracle' || kind === 'inverted') && left && right && goldByPairId) {
      const gold = goldByPairId.get(`${left.id}#${right.id}`) ?? goldByPairId.get(`${right.id}#${left.id}`) ?? 0;
      const base = gold === 1 ? 0.92 : 0.08;
      return { pTrue: kind === 'inverted' ? 1 - base : base, promptTokens };
    }

    // `lexical` scripted model: realistic calibrated token + SKU similarity scorer that also genuinely
    // incorporates retrieved `examples` when running in `adapting` mode!
    if (!left || !right) return { pTrue: 0.5, promptTokens };

    const lt = new Set(normalizeTokens(`${left.name} ${left.brand ?? ''}`));
    const rt = new Set(normalizeTokens(`${right.name} ${right.brand ?? ''}`));
    const jac = jaccardSimilarity(lt, rt);

    const lSkus = new Set(extractSkuTokens(`${left.name} ${left.description ?? ''}`));
    const rSkus = new Set(extractSkuTokens(`${right.name} ${right.description ?? ''}`));
    let sharedSkus = 0;
    for (const s of lSkus) if (rSkus.has(s)) sharedSkus++;
    const skuConflict = lSkus.size > 0 && rSkus.size > 0 && sharedSkus === 0;

    // Base logit from lexical overlap and SKU agreement.
    let logit = -1.6 + 4.4 * jac + 2.2 * Math.min(2, sharedSkus) - (skuConflict ? 1.8 : 0);

    // Runtime adaptation effect: similar retrieved training examples shift the logit proportionally.
    if (examples.length > 0) {
      const queryToks = new Set([...lt, ...rt]);
      let weightedVote = 0;
      let totalWeight = 0;
      for (const ex of examples) {
        const exToks = new Set([
          ...normalizeTokens(`${ex.left.name} ${ex.left.brand ?? ''}`),
          ...normalizeTokens(`${ex.right.name} ${ex.right.brand ?? ''}`),
        ]);
        const exLeftToks = new Set(normalizeTokens(`${ex.left.name} ${ex.left.brand ?? ''}`));
        const exRightToks = new Set(normalizeTokens(`${ex.right.name} ${ex.right.brand ?? ''}`));
        const exJac = jaccardSimilarity(exLeftToks, exRightToks);
        // Weight examples that are both topically similar and have comparable pair similarity.
        const topicalSim = jaccardSimilarity(queryToks, exToks);
        const simCloseness = Math.max(0, 1 - Math.abs(jac - exJac) * 2);
        const w = 0.2 + topicalSim * 1.5 + simCloseness * 0.8;
        weightedVote += w * (ex.sameProduct ? 1 : -1);
        totalWeight += w;
      }
      if (totalWeight > 0) {
        logit += 1.2 * (weightedVote / totalWeight);
      }
    }

    const pTrue = 1 / (1 + Math.exp(-logit));
    return { pTrue: clampProb(pTrue), promptTokens };
  };

  const turn = async (request: ModelTurnRequest) => {
    const promptText = extractMessagesText(request.messages);
    const { pTrue, promptTokens } = scoreProbability({
      messages: request.messages,
      options: ['true', 'false'],
    });
    return {
      text: JSON.stringify(pTrue >= 0.5),
      prompt_tokens: promptTokens,
      completion_tokens: 1,
    };
  };

  const decide = async (request: DecisionRequest): Promise<DecisionScores> => {
    const { pTrue, promptTokens } = scoreProbability(request);
    const pClamped = clampProb(pTrue);
    const logProbs = request.options.map(opt => {
      const lower = opt.toLowerCase();
      if (lower.includes('true')) return Math.log(pClamped);
      if (lower.includes('false')) return Math.log(1 - pClamped);
      return Math.log(0.5);
    });
    return {
      log_probs: logProbs,
      prompt_tokens: promptTokens,
      work: { requests: 1, completion_tokens: 0 },
    };
  };

  return Object.assign(turn, { decide, model: `scripted:${kind}` });
}

async function mapBounded<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const idx = next++;
      out[idx] = await fn(items[idx]!, idx);
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return out;
}

function isDecisionDeclineError(error: unknown): boolean {
  const msg = String(error instanceof Error ? error.message : error);
  return (
    msg.includes('decision-unsupported') ||
    msg.includes('decision-model-required') ||
    msg.includes('systemone-decision-unsupported') ||
    msg.includes('prompt_logprobs')
  );
}

async function judgeOnePair(
  runtime: NatlangRuntime,
  pair: LabeledPair,
  examples: ReferencePair[] | undefined,
  domainNotes: string[] | undefined,
): Promise<PairPrediction> {
  const began = Date.now();
  let traceEvents: TraceEventLike[] = [];
  const sink = (trace: unknown) => {
    const rec = trace as TraceRecordLike | undefined;
    if (rec && (rec.parentCallId === null || rec.parentCallId === undefined) && Array.isArray(rec.events)) {
      traceEvents = rec.events;
    }
  };

  const extractUsage = () => {
    let inputTokens = 0;
    let outputTokens = 0;
    let modelCalls = 0;
    for (const ev of traceEvents) {
      if ((ev.kind === 'model_request' || ev.kind === 'decision_request') && ev.phase === 'end') {
        modelCalls++;
        inputTokens += ev.prompt_tokens ?? 0;
        outputTokens += ev.completion_tokens ?? ev.work?.completion_tokens ?? 0;
      }
    }
    return { inputTokens, outputTokens, modelCalls: Math.max(1, modelCalls) };
  };

  const callArgs: [ProductRecord, ProductRecord, ReferencePair[]?, string[]?] =
    examples && examples.length > 0
      ? [pair.left, pair.right, examples, domainNotes && domainNotes.length > 0 ? domainNotes : undefined]
      : domainNotes && domainNotes.length > 0
        ? [pair.left, pair.right, undefined, domainNotes]
        : [pair.left, pair.right];

  try {
    const decision = await runtime.run(
      () => decide(sameEntity, ...callArgs),
      { trace: sink },
    );
    const pTrueEntry = decision.probabilities.find(entry => entry.value === true);
    const pTrue = pTrueEntry
      ? pTrueEntry.probability
      : decision.value === true
        ? decision.confidence
        : 1 - decision.confidence;
    const predicted = pTrue >= 0.5;
    const confidence = Math.max(pTrue, 1 - pTrue);
    const usage = extractUsage();
    return {
      pairId: pair.pairId,
      leftId: pair.leftId,
      rightId: pair.rightId,
      label: pair.label,
      predicted,
      pTrue,
      confidence,
      blocked: false,
      scored: true,
      latencyMs: Date.now() - began,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      modelCalls: usage.modelCalls,
      retrievedExamples: examples?.length ?? 0,
    };
  } catch (err) {
    // Graceful fallback ONLY when an OpenAI-compatible proxy declines prompt_logprobs / decision scoring.
    if (isDecisionDeclineError(err)) {
      try {
        traceEvents = [];
        const rawBool = await runtime.run(() => sameEntity(...callArgs), { trace: sink });
        const predicted = Boolean(rawBool);
        const pTrue = predicted ? 1.0 : 0.0;
        const usage = extractUsage();
        return {
          pairId: pair.pairId,
          leftId: pair.leftId,
          rightId: pair.rightId,
          label: pair.label,
          predicted,
          pTrue,
          confidence: 1.0,
          blocked: false,
          scored: false,
          latencyMs: Date.now() - began,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          modelCalls: usage.modelCalls,
          retrievedExamples: examples?.length ?? 0,
        };
      } catch (fallbackErr) {
        const usage = extractUsage();
        return {
          pairId: pair.pairId,
          leftId: pair.leftId,
          rightId: pair.rightId,
          label: pair.label,
          predicted: false,
          pTrue: 0.0,
          confidence: 0.5,
          blocked: false,
          scored: false,
          latencyMs: Date.now() - began,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          modelCalls: usage.modelCalls,
          retrievedExamples: examples?.length ?? 0,
          failureCategory: classifyFailure(fallbackErr),
          error: fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr),
        };
      }
    }

    const usage = extractUsage();
    return {
      pairId: pair.pairId,
      leftId: pair.leftId,
      rightId: pair.rightId,
      label: pair.label,
      predicted: false,
      pTrue: 0.0,
      confidence: 0.5,
      blocked: false,
      scored: false,
      latencyMs: Date.now() - began,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      modelCalls: usage.modelCalls,
      retrievedExamples: examples?.length ?? 0,
      failureCategory: classifyFailure(err),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Run the full Entity Matching benchmark and return the structured provenance receipt. */
export async function runEntityMatchingBenchmark(options: BenchmarkRunOptions): Promise<{
  receipt: BenchmarkReceipt;
  predictionsByStep: Record<number, PairPrediction[]>;
}> {
  const here = dirname(fileURLToPath(import.meta.url));
  const projectDir = existsSync(join(here, 'same_entity.nl'))
    ? here
    : resolve(process.env.NATLANG_REPO ?? process.cwd(), 'benchmarks', 'entity-matching');

  const datasetName = options.dataset;
  const adaptDatasetName = options.adaptDataset ?? datasetName;
  const splitName = options.split ?? 'test';
  const blockingEnabled = options.blocking !== false;
  const concurrency = Math.max(1, options.concurrency ?? 8);
  const topKExamples = Math.max(0, options.topKExamples ?? 4);
  const seed = options.seed ?? 42;
  const temperature = options.temperature ?? 0;
  const decisionSamples = options.decisionSamples ?? 0;
  const maxPairs = options.maxPairs ?? null;
  const correctionSchedule =
    options.arm === 'frozen'
      ? [0]
      : options.corrections && options.corrections.length > 0
        ? options.corrections
        : [0, 20, 50, 100, 200];

  const evalDataset = loadDataset(datasetName, {
    dataDir: options.dataDir,
    wdcVariant: options.wdcTestVariant,
  });
  const adaptDataset =
    adaptDatasetName === datasetName
      ? evalDataset
      : loadDataset(adaptDatasetName, {
          dataDir: options.dataDir,
          wdcVariant: options.wdcTestVariant,
        });

  const fullEvalSplit = splitName === 'valid' ? evalDataset.valid : evalDataset.test;
  const evalPairs = selectEvaluationPairs(fullEvalSplit, maxPairs, seed);

  // Zero train/test leakage invariant checked BEFORE any adaptation or inference runs.
  const leakageOpts = {
    unorderedIds: datasetName === 'wdc-hard',
    sameNamespace: adaptDatasetName === datasetName,
    checkContentOverlap: true,
  };
  const maxCorrections = Math.max(...correctionSchedule, 0);
  const maxSelectedCorrections = selectTrainingCorrections(adaptDataset.train, maxCorrections, seed);
  assertZeroLeakage(maxSelectedCorrections, evalPairs, leakageOpts);

  // Evaluate blocking once on the frozen evaluation split.
  const { passedFlags, stats: blockingStats } = evaluateBlocking(evalPairs, {
    enabled: blockingEnabled,
    tableA: evalDataset.tableA,
    tableB: evalDataset.tableB,
  });

  // Configure runtime (explicit runtime > scripted > OpenAI endpoint > NatLang profile).
  let runtime: NatlangRuntime;
  let closeRuntime: (() => Promise<void>) | undefined;
  let modelLabel = options.model ?? 'default';
  let endpointLabel: string | null = options.endpoint ?? null;
  let profileLabel: string | null = options.profile ?? null;
  let adaptationArtifactDigest: string | null = null;

  // Optional @natlang/node/adaptation artifact loading.
  let loadedArtifact: ReturnType<typeof loadAdaptation> | undefined;
  if (options.adaptationArtifactPath) {
    loadedArtifact = loadAdaptation(resolve(options.adaptationArtifactPath));
    adaptationArtifactDigest = createHash('sha256')
      .update(readFileSync(resolve(options.adaptationArtifactPath)))
      .digest('hex');
  }

  if (options.runtime) {
    runtime = options.runtime;
    modelLabel = options.model ?? 'context-runtime';
  } else if (options.scriptedModel) {
    const goldMap = new Map<string, 0 | 1>();
    for (const p of evalPairs) goldMap.set(p.pairId, p.label);
    const driver = createScriptedDecisionDriver(options.scriptedModel, goldMap);
    runtime = createNatlangRuntime({
      model: {
        driver,
        id: `scripted:${options.scriptedModel}`,
        temperature,
        decisionSamples,
      },
    });
    modelLabel = `scripted:${options.scriptedModel}`;
    endpointLabel = null;
    closeRuntime = async () => runtime.close();
  } else if (options.endpoint) {
    const modelName = options.model ?? process.env.NATLANG_MODEL ?? 'default';
    const driver = openAICompatibleModelTurn({
      endpoint: options.endpoint,
      model: modelName,
      ...(options.apiKey ? { apiKey: options.apiKey } : {}),
      concurrency,
      scoreEndpoint: 'discover',
    });
    runtime = createNatlangRuntime({
      model: {
        driver,
        id: modelName,
        temperature,
        decisionSamples,
        decisionGeneration: 'json',
      },
    });
    modelLabel = modelName;
    closeRuntime = async () => runtime.close();
  } else {
    const configured = await natlangRuntime({
      ...(options.profile ? { profile: options.profile } : {}),
      ...(options.model ? { model: options.model } : {}),
    });
    runtime = configured.runtime;
    if (runtime.options.model && typeof runtime.options.model === 'object') {
      runtime.options.model.temperature = temperature;
      runtime.options.model.decisionSamples = decisionSamples;
    }
    modelLabel = configured.selection.choice.model;
    profileLabel = configured.selection.name;
    closeRuntime = () => configured.close();
  }

  // Validate artifact compatibility if an adaptation artifact was supplied with program descriptor metadata.
  if (loadedArtifact && runtime.options.program && runtime.options.executorIdentity) {
    bindAdaptation(loadedArtifact, runtime.options.program, runtime.options.executorIdentity);
  }

  const steps: CorrectionStepReport[] = [];
  const predictionsByStep: Record<number, PairPrediction[]> = {};

  try {
    for (const correctionCount of correctionSchedule) {
      const stepBegan = Date.now();
      const corrections = selectTrainingCorrections(adaptDataset.train, correctionCount, seed);
      // Re-verify zero leakage per step as defense in depth.
      assertZeroLeakage(corrections, evalPairs, leakageOpts);

      const memory = new CorrectionMemory(corrections);
      const domainNotes = memory.domainNotes();

      const predictions = await mapBounded(evalPairs, concurrency, async (pair, idx) => {
        if (!passedFlags[idx]) {
          return {
            pairId: pair.pairId,
            leftId: pair.leftId,
            rightId: pair.rightId,
            label: pair.label,
            predicted: false,
            pTrue: 0.0,
            confidence: 1.0,
            blocked: true,
            scored: false,
            latencyMs: 0,
            inputTokens: 0,
            outputTokens: 0,
            modelCalls: 0,
            retrievedExamples: 0,
          };
        }
        const examples = memory.size > 0 && topKExamples > 0 ? memory.retrieve(pair.left, pair.right, topKExamples) : undefined;
        return judgeOnePair(runtime, pair, examples, domainNotes.length > 0 ? domainNotes : undefined);
      });

      predictionsByStep[correctionCount] = predictions;

      const unordered = datasetName === 'wdc-hard';
      const classification = scoreClassification(predictions, { unorderedPairs: unordered });
      const calibration = scoreCalibration(predictions, { unorderedPairs: unordered });
      const escalationCurve = computeEscalationCurve(predictions, undefined, unordered);

      const failuresByCategory = emptyFailureCounts();
      let failuresTotal = 0;
      let calls = 0;
      let scoredPairs = 0;
      let unscoredModelPairs = 0;
      let blockedPairs = 0;
      let inputTokens = 0;
      let outputTokens = 0;
      const modelLatencies: number[] = [];

      for (const pred of predictions) {
        if (pred.blocked) {
          blockedPairs++;
        } else {
          calls += pred.modelCalls;
          inputTokens += pred.inputTokens;
          outputTokens += pred.outputTokens;
          modelLatencies.push(pred.latencyMs);
          if (pred.scored) scoredPairs++;
          else unscoredModelPairs++;
        }
        if (pred.failureCategory) {
          failuresTotal++;
          failuresByCategory[pred.failureCategory]++;
        }
      }

      let costUsdPer1kPairs: number | null = null;
      if (options.inputPricePerMillion !== undefined && options.outputPricePerMillion !== undefined && evalPairs.length > 0) {
        const totalCost =
          (inputTokens / 1_000_000) * options.inputPricePerMillion +
          (outputTokens / 1_000_000) * options.outputPricePerMillion;
        costUsdPer1kPairs = (totalCost / evalPairs.length) * 1000;
      }

      const stepReport: CorrectionStepReport = {
        corrections: correctionCount,
        correctionPositives: memory.positiveCount,
        correctionNegatives: memory.negativeCount,
        domainNotes,
        classification,
        calibration,
        blocking: blockingStats,
        escalationCurve,
        calls,
        scoredPairs,
        unscoredModelPairs,
        blockedPairs,
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        costUsdPer1kPairs,
        wallSeconds: (Date.now() - stepBegan) / 1000,
        p50LatencyMs: percentile(modelLatencies, 50),
        p95LatencyMs: percentile(modelLatencies, 95),
        failuresTotal,
        failuresByCategory,
      };
      steps.push(stepReport);

      if (!options.quiet) {
        process.stderr.write(
          `[entity-matching] ${datasetName} (adapt=${adaptDatasetName}, arm=${options.arm}, k=${correctionCount}) ` +
          `F1=${classification.f1.toFixed(4)} P=${classification.precision.toFixed(4)} R=${classification.recall.toFixed(4)} ` +
          `ECE=${calibration.ece.toFixed(4)} Brier=${calibration.brier.toFixed(4)} ` +
          `AUROC=${calibration.auroc === null ? 'n/a' : calibration.auroc.toFixed(4)} ` +
          `calls=${calls} blocked=${blockedPairs} p50=${stepReport.p50LatencyMs.toFixed(1)}ms\n`,
        );
      }
    }
  } finally {
    if (closeRuntime) await closeRuntime();
  }

  const git = gitProvenance(projectDir);
  const receipt: BenchmarkReceipt = {
    schema: 'natlang.benchmark.entity-matching/v1',
    timestampUtc: new Date().toISOString(),
    gitCommit: git.commit,
    gitDirty: git.dirty,
    programSha256: computeProgramSha256(projectDir),
    dataset: datasetName,
    adaptDataset: adaptDatasetName,
    crossDomainTransfer: adaptDatasetName !== datasetName,
    ...(datasetName === 'wdc-hard' ? { wdcTestVariant: evalDataset.wdcVariant } : {}),
    split: splitName,
    datasetManifestSha256: evalDataset.manifestSha256,
    datasetSourceUrl: evalDataset.sourceUrl,
    datasetArchiveSha256: evalDataset.archiveSha256,
    adaptDatasetArchiveSha256: adaptDataset.archiveSha256,
    arm: options.arm,
    model: modelLabel,
    endpoint: endpointLabel,
    profile: profileLabel,
    adaptationArtifactPath: options.adaptationArtifactPath ? resolve(options.adaptationArtifactPath) : null,
    adaptationArtifactDigest,
    blockingEnabled,
    maxPairs,
    seed,
    topKExamples,
    temperature,
    decisionSamples,
    concurrency,
    zeroLeakageVerified: true,
    steps,
  };

  if (options.outPath) {
    const absOut = resolve(options.outPath);
    mkdirSync(dirname(absOut), { recursive: true });
    writeFileSync(absOut, JSON.stringify(receipt, null, 2) + '\n', 'utf8');
  }

  if (options.savePredictionsPath) {
    const absPreds = resolve(options.savePredictionsPath);
    mkdirSync(dirname(absPreds), { recursive: true });
    const lines: string[] = [];
    for (const step of steps) {
      const preds = predictionsByStep[step.corrections] ?? [];
      for (const pred of preds) {
        lines.push(JSON.stringify({ corrections: step.corrections, ...pred }));
      }
    }
    writeFileSync(absPreds, lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
  }

  return { receipt, predictionsByStep };
}

/** Parse CLI flags into `BenchmarkRunOptions`. */
export function parseBenchmarkCliArgs(argv: readonly string[]): BenchmarkRunOptions {
  const args = [...argv];
  const getFlag = (name: string): string | undefined => {
    const idx = args.indexOf(name);
    if (idx < 0) return undefined;
    return args[idx + 1];
  };
  const hasFlag = (name: string): boolean => args.includes(name);

  if (hasFlag('--help') || hasFlag('-h')) {
    process.stdout.write(
      `Usage: run_benchmark.mjs [options]\n` +
      `  --dataset abt-buy|amazon-google|wdc-hard   Evaluation dataset (default: abt-buy)\n` +
      `  --adapt-dataset <dataset>                  Source dataset for training corrections (cross-domain transfer)\n` +
      `  --wdc-test 100un|050un|000un               WDC gold-standard split (default: 100un)\n` +
      `  --split test|valid                         Evaluation split (default: test)\n` +
      `  --arm frozen|adapting                      Benchmark arm (default: frozen)\n` +
      `  --corrections 0,20,50,100,200              Training correction counts for adapting arm\n` +
      `  --endpoint <url>                           OpenAI-compatible endpoint (SGLang / llama-server / Tinker)\n` +
      `  --model <name>                             Model identifier for endpoint or profile\n` +
      `  --api-key <key>                            Optional Bearer API key\n` +
      `  --profile <name>                           NatLang model profile name\n` +
      `  --scripted-model <kind>                    Offline scripted model: oracle|lexical|constant-true|constant-false|inverted\n` +
      `  --adaptation <artifact.json>               Optional @natlang/node/adaptation artifact\n` +
      `  --data-dir <dir>                           Dataset cache directory (default: /mnt/external/benchmarks/entity-matching)\n` +
      `  --max-pairs <N>                            Max evaluation pairs (stratified smoke subset)\n` +
      `  --no-blocking                              Disable pair-level exact blocking\n` +
      `  --concurrency <N>                          Max concurrent calls (default: 8)\n` +
      `  --top-k-examples <N>                       Retrieved corrections per pair (default: 4)\n` +
      `  --seed <N>                                 Deterministic seed (default: 42)\n` +
      `  --temperature <float>                      Sampling temperature (default: 0)\n` +
      `  --decision-samples <N>                     Reasoning samples before decision readout (default: 0)\n` +
      `  --out <receipt.json>                       Write full provenance receipt JSON\n` +
      `  --save-predictions <preds.jsonl>           Write per-pair predictions JSONL\n` +
      `  --quiet                                    Suppress stderr progress lines\n`,
    );
    process.exit(0);
  }

  const dataset = (getFlag('--dataset') ?? 'abt-buy') as DatasetName;
  if (!['abt-buy', 'amazon-google', 'wdc-hard'].includes(dataset)) {
    throw new Error(`Invalid --dataset "${dataset}". Must be abt-buy, amazon-google, or wdc-hard.`);
  }
  const adaptDatasetRaw = getFlag('--adapt-dataset') as DatasetName | undefined;
  if (adaptDatasetRaw && !['abt-buy', 'amazon-google', 'wdc-hard'].includes(adaptDatasetRaw)) {
    throw new Error(`Invalid --adapt-dataset "${adaptDatasetRaw}".`);
  }
  const arm = (getFlag('--arm') ?? 'frozen') as 'frozen' | 'adapting';
  if (arm !== 'frozen' && arm !== 'adapting') {
    throw new Error(`Invalid --arm "${arm}". Must be frozen or adapting.`);
  }
  const split = (getFlag('--split') ?? 'test') as 'valid' | 'test';
  if (split !== 'valid' && split !== 'test') {
    throw new Error(`Invalid --split "${split}". Must be valid or test.`);
  }
  const wdcTestVariant = (getFlag('--wdc-test') ?? '100un') as WdcTestVariant;
  const correctionsRaw = getFlag('--corrections');
  const maxPairsRaw = getFlag('--max-pairs');
  const scriptedModel = getFlag('--scripted-model') as ScriptedModelKind | undefined;

  const parseIntFlag = (flag: string, fallback: number, min = 0): number => {
    const raw = getFlag(flag);
    if (raw === undefined) return fallback;
    const val = Number.parseInt(raw, 10);
    if (!Number.isInteger(val) || val < min) {
      throw new Error(`Invalid ${flag} "${raw}". Expected an integer >= ${min}.`);
    }
    return val;
  };
  const parseFloatFlag = (flag: string, fallback: number, min = 0): number => {
    const raw = getFlag(flag);
    if (raw === undefined) return fallback;
    const val = Number.parseFloat(raw);
    if (!Number.isFinite(val) || val < min) {
      throw new Error(`Invalid ${flag} "${raw}". Expected a finite number >= ${min}.`);
    }
    return val;
  };
  const maxPairs = maxPairsRaw !== undefined ? parseIntFlag('--max-pairs', 0, 1) : null;
  const inputPriceRaw = getFlag('--input-price-per-m');
  const outputPriceRaw = getFlag('--output-price-per-m');

  return {
    dataset,
    ...(adaptDatasetRaw ? { adaptDataset: adaptDatasetRaw } : {}),
    wdcTestVariant,
    split,
    arm,
    ...(correctionsRaw ? { corrections: parsePositiveIntList(correctionsRaw) } : {}),
    ...(getFlag('--data-dir') ? { dataDir: getFlag('--data-dir') } : {}),
    ...(getFlag('--endpoint') ? { endpoint: getFlag('--endpoint') } : {}),
    ...(getFlag('--model') ? { model: getFlag('--model') } : {}),
    ...(getFlag('--api-key') ? { apiKey: getFlag('--api-key') } : {}),
    ...(getFlag('--profile') ? { profile: getFlag('--profile') } : {}),
    ...(scriptedModel ? { scriptedModel } : {}),
    ...(getFlag('--adaptation') ? { adaptationArtifactPath: getFlag('--adaptation') } : {}),
    maxPairs,
    blocking: !hasFlag('--no-blocking'),
    concurrency: parseIntFlag('--concurrency', 8, 1),
    topKExamples: parseIntFlag('--top-k-examples', 4, 0),
    seed: parseIntFlag('--seed', 42, 0),
    temperature: parseFloatFlag('--temperature', 0, 0),
    decisionSamples: parseIntFlag('--decision-samples', 0, 0),
    ...(inputPriceRaw !== undefined ? { inputPricePerMillion: parseFloatFlag('--input-price-per-m', 0, 0) } : {}),
    ...(outputPriceRaw !== undefined ? { outputPricePerMillion: parseFloatFlag('--output-price-per-m', 0, 0) } : {}),
    ...(getFlag('--out') ? { outPath: getFlag('--out') } : {}),
    ...(getFlag('--save-predictions') ? { savePredictionsPath: getFlag('--save-predictions') } : {}),
    quiet: hasFlag('--quiet'),
  };
}

/** CLI entry point invoked by `run_benchmark.mjs`. */
export async function runBenchmarkCli(argv: readonly string[]): Promise<number> {
  const options = parseBenchmarkCliArgs(argv);
  const { receipt } = await runEntityMatchingBenchmark(options);
  process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
  return 0;
}
