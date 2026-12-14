import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cloneData, fingerprint } from '../adaptation/identity.js';
import type { Candidate, ExecutorIdentity, ComponentValue } from '../adaptation/types.js';
import { exportAdaptationPatch } from './export-patch.js';
import { candidateArtifact, evaluate } from '../evaluation/runner.js';
import { pairedChanges } from '../evaluation/report.js';
import type { EvaluationBatch, PreparedSuite } from '../evaluation/types.js';
import type { UsageGateway } from '../evaluation/usage.js';
import { formatStageADemonstrations, type RetrievedExperience } from '../memory/experience-kb.js';
import { wrapDriver } from '../runtime/driver.js';
import type { ModelDriver, NatlangRuntimeOptions } from '../runtime/runtime.js';
import type { CompiledDecisionArtifact } from '../tune/decision-compile.js';
import { pairedBootstrapCI, type PairedBootstrapCI } from './pareto.js';

export const SKILL_BUNDLE_SCHEMA = 'natlang.skill-bundle/1' as const;

export type SkillBundleContract = {
  /** Normalized input shape or domain summary (e.g. "conversation+commitment", "ticket+policy"). */
  inputShape: string;
  /** Normalized output shape (e.g. "structured-commitment", "finite-label"). */
  outputShape: string;
  /** Semantic capability & failure-signature tags used for cross-app retrieval. */
  tags: readonly string[];
  /** Component kinds this bundle applies to (e.g. ['lambda.instructions']). */
  componentKinds: readonly string[];
};

export type SkillBundlePayload = {
  /** Exact compiler contract and selected instruction template of an authored function. */
  instruction?: { contractHash: string; value: ComponentValue };
  /** Optional transferable natural-language instruction guidance / rule addendum. */
  instructionGuidance?: string;
  /** Optional verified contrastive demonstrations (Stage-A format). */
  demonstrations?: readonly RetrievedExperience[];
  /** Optional pointer to a shared-basis or hierarchical native adapter release. */
  adapterReleaseRef?: string;
  /** Optional compiled single-pass decision artifact. */
  compiledDecision?: CompiledDecisionArtifact;
  /** Optional promoted crisp fast-path module source. */
  crispCasesSource?: string;
};

export type SkillBundle = {
  schema: typeof SKILL_BUNDLE_SCHEMA;
  id: string;
  name: string;
  digest: string;
  createdAt: string;
  contract: SkillBundleContract;
  /** Portable contrastive inputs (no private expected labels) for quick transfer probing. */
  contrastInputs: readonly unknown[];
  payload: SkillBundlePayload;
  sourceEvidence: {
    originApp: string;
    verifiedLift: number;
    regressions: number;
    notes?: string;
  };
};

export type SkillBundleMatch = {
  bundle: SkillBundle;
  score: number;
  matchedTags: readonly string[];
  contractMatched: boolean;
};

export type SkillTransferScreenResult = {
  bundleId: string;
  bundleDigest: string;
  accepted: boolean;
  reason: string;
  screenCases: number;
  baselineQuality: number;
  transferredQuality: number;
  pairedDelta: number;
  regressions: number;
  improvements: number;
  pairedCI95: PairedBootstrapCI | null;
  candidate?: Candidate;
  /** Wrapped student driver with transferred bundle applied when `accepted === true`. */
  student?: { driver: ModelDriver; identity: ExecutorIdentity };
};

/** Package a verified local capability into a content-addressed, cross-application typed skill bundle. */
export function packageSkillBundle(input: {
  id: string;
  name: string;
  contract: SkillBundleContract;
  contrastInputs?: readonly unknown[];
  payload: SkillBundlePayload;
  sourceEvidence: SkillBundle['sourceEvidence'];
}): SkillBundle {
  const core = {
    schema: SKILL_BUNDLE_SCHEMA,
    id: input.id,
    name: input.name,
    contract: {
      inputShape: input.contract.inputShape.trim(),
      outputShape: input.contract.outputShape.trim(),
      tags: [...new Set(input.contract.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))].sort(),
      componentKinds: [...new Set(input.contract.componentKinds)].sort(),
    },
    contrastInputs: cloneData(input.contrastInputs ?? []),
    payload: cloneData(input.payload),
    sourceEvidence: cloneData(input.sourceEvidence),
  };
  return {
    ...core,
    createdAt: new Date().toISOString(),
    digest: fingerprint(core),
  };
}

/** Verify a loaded bundle's content digest before any transfer attempt. */
export function verifySkillBundle(bundle: SkillBundle): boolean {
  if (bundle?.schema !== SKILL_BUNDLE_SCHEMA) return false;
  const { digest, createdAt: _created, ...core } = bundle;
  return fingerprint(core) === digest;
}

/** Persist a skill bundle into a shared cross-application bundle index directory. */
export function saveSkillBundle(indexDir: string, bundle: SkillBundle): string {
  if (!verifySkillBundle(bundle)) {
    throw new Error(`Refusing to save corrupted skill bundle ${bundle?.id ?? '<unknown>'}.`);
  }
  mkdirSync(indexDir, { recursive: true });
  const safeId = bundle.id.replace(/[^a-zA-Z0-9._-]+/g, '_');
  const filePath = join(indexDir, `${safeId}.bundle.json`);
  writeFileSync(filePath, JSON.stringify(bundle, null, 2) + '\n', 'utf8');
  return filePath;
}

/** Load and verify all intact skill bundles from an index directory. */
export function listSkillBundles(indexDir: string): SkillBundle[] {
  if (!existsSync(indexDir)) return [];
  const out: SkillBundle[] = [];
  for (const name of readdirSync(indexDir).sort()) {
    if (!name.endsWith('.bundle.json')) continue;
    try {
      const parsed = JSON.parse(readFileSync(join(indexDir, name), 'utf8')) as SkillBundle;
      if (verifySkillBundle(parsed)) out.push(parsed);
    } catch {
      // Ignore malformed files in shared index
    }
  }
  return out;
}

/**
 * Contract- and failure-signature-aware matching of previously learned cross-application skill bundles.
 */
export function matchSkillBundles(
  bundles: readonly SkillBundle[],
  query: {
    inputShape?: string;
    outputShape?: string;
    tags?: readonly string[];
    limit?: number;
  },
): SkillBundleMatch[] {
  const qTags = new Set((query.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean));
  const qIn = query.inputShape?.trim().toLowerCase();
  const qOut = query.outputShape?.trim().toLowerCase();
  const scored: SkillBundleMatch[] = [];
  for (const bundle of bundles) {
    const matchedTags = bundle.contract.tags.filter((t) => qTags.has(t));
    const inMatch = Boolean(qIn && bundle.contract.inputShape.toLowerCase() === qIn);
    const outMatch = Boolean(qOut && bundle.contract.outputShape.toLowerCase() === qOut);
    if ((qIn && !inMatch) || (qOut && !outMatch)) continue;
    const contractMatched = inMatch || outMatch;
    if (!matchedTags.length && !contractMatched) continue;
    const tagScore = qTags.size ? matchedTags.length / qTags.size : 0;
    const contractBonus = (inMatch ? 0.35 : 0) + (outMatch ? 0.35 : 0);
    const liftBonus = Math.max(0, Math.min(0.3, bundle.sourceEvidence.verifiedLift));
    const score = Number((tagScore + contractBonus + liftBonus).toFixed(4));
    scored.push({ bundle, score, matchedTags, contractMatched });
  }
  scored.sort((a, b) => b.score - a.score || a.bundle.id.localeCompare(b.bundle.id));
  return scored.slice(0, query.limit ?? 5);
}

/**
 * Fast, falsifiable local transfer screen (default 8 training cases).
 * Injects the candidate bundle's guidance/demonstrations into the local student and retains the
 * bundle ONLY when paired quality strictly improves with zero regressions on the local slice.
 */
export async function screenSkillTransfer(
  prepared: PreparedSuite,
  bundle: SkillBundle,
  options: {
    student: ModelDriver;
    studentIdentity: ExecutorIdentity;
    candidate?: Candidate;
    baselineBatch?: EvaluationBatch;
    maxCases?: number;
    seed?: number;
    signal?: AbortSignal;
    judge?: ModelDriver;
    decisionModel?: NatlangRuntimeOptions['decisionModel'];
    gateway?: UsageGateway;
  },
): Promise<SkillTransferScreenResult> {
  if (!verifySkillBundle(bundle)) {
    throw new Error(`Skill bundle ${bundle.id} failed integrity verification.`);
  }
  const instruction = bundle.payload.instruction;
  let transferredCandidate: Candidate | undefined;
  if (instruction) {
    const selected = prepared.program.components.filter((d) => prepared.components.includes(d.key));
    const matches = selected.filter(
      (d) => d.kind === 'lambda.instructions' && d.contractHash === instruction.contractHash,
    );
    if (matches.length !== 1) throw Error('Select exactly one function matching the transferred instruction contract.');
    transferredCandidate = {
      ...(options.candidate ?? Object.fromEntries(selected.map((d) => [d.key, d.baseline]))),
      [matches[0]!.key]: instruction.value,
    };
    exportAdaptationPatch(
      candidateArtifact(prepared, transferredCandidate),
      prepared.program,
      prepared.suite.executorIdentity,
      prepared.programRoot,
    );
  } else if (!bundle.payload.instructionGuidance?.trim() && !bundle.payload.demonstrations?.length) {
    throw Error('Supply a compiled instruction, guidance or demonstrations to screen a transfer.');
  }
  const trainCases = prepared.cases.filter((c) => c.split === 'train');
  const limit = Math.max(1, options.maxCases ?? 8);
  const sliceIds = trainCases.slice(0, limit).map((c) => c.id);
  const common = {
    seed: options.seed ?? 0,
    signal: options.signal,
    judge: options.judge,
    decisionModel: options.decisionModel,
    gateway: options.gateway,
    calls: false as const,
  };

  const baselineBatch =
    options.baselineBatch && sliceIds.every((id) => options.baselineBatch!.results.some((r) => r.caseId === id))
      ? {
          ...options.baselineBatch,
          results: options.baselineBatch.results.filter((r) => sliceIds.includes(r.caseId)),
        }
      : await evaluate(prepared, {
          ...common,
          driver: options.student,
          candidate: options.candidate,
          caseIds: sliceIds,
        });

  const parts: string[] = [];
  if (bundle.payload.instructionGuidance?.trim()) {
    parts.push(`[TRANSFERRED SKILL GUIDANCE: ${bundle.name}]\n${bundle.payload.instructionGuidance.trim()}`);
  }
  if (bundle.payload.demonstrations?.length) {
    parts.push(formatStageADemonstrations(bundle.payload.demonstrations, 3000));
  }
  const addendum = parts.join('\n\n');

  const transferredDriver = wrapDriver(options.student, {
    turn: async (request, signal) => {
      if (!addendum) return options.student(request, signal);
      return options.student(
        { ...request, messages: [{ role: 'system', content: addendum }, ...request.messages] },
        signal,
      );
    },
  });
  const transferredIdentity: ExecutorIdentity = {
    id: `${options.studentIdentity.id}+skill:${bundle.id}:${bundle.digest.slice(0, 10)}`,
    configuration: {
      ...options.studentIdentity.configuration,
      transferredSkillId: bundle.id,
      transferredSkillDigest: bundle.digest,
    },
  };

  const transferredSuite: PreparedSuite = {
    ...prepared,
    suite: { ...prepared.suite, executorIdentity: transferredIdentity },
    suiteHash: fingerprint({ suite: prepared.suiteHash, executor: transferredIdentity }),
  };
  const transferredBatch = await evaluate(transferredCandidate ? prepared : transferredSuite, {
    ...common,
    driver: transferredCandidate ? options.student : transferredDriver,
    candidate: transferredCandidate ?? options.candidate,
    caseIds: sliceIds,
  });

  const baseQ =
    baselineBatch.results.reduce((s, r) => s + (r.quality ?? 0), 0) / Math.max(1, baselineBatch.results.length);
  const nextQ =
    transferredBatch.results.reduce((s, r) => s + (r.quality ?? 0), 0) / Math.max(1, transferredBatch.results.length);
  const changes = pairedChanges(baselineBatch, transferredBatch);
  const regressions = changes.filter((c) => c.delta !== null && c.delta < 0).length;
  const improvements = changes.filter((c) => c.delta !== null && c.delta > 0).length;
  const pairedDelta = Number((nextQ - baseQ).toFixed(4));
  const pairedCI95 = pairedBootstrapCI(baselineBatch, transferredBatch, prepared.cases);

  const accepted = transferredBatch.gatesPassed && regressions === 0 && pairedDelta > 0;
  const reason = accepted
    ? `positive transfer (+${(pairedDelta * 100).toFixed(1)}%, ${improvements} improved, 0 regressions)`
    : !transferredBatch.gatesPassed
      ? 'rejected: transfer failed required gates'
      : regressions > 0
        ? `rejected: ${regressions} paired regression(s) on local transfer slice`
        : `rejected: no quality lift (${(pairedDelta * 100).toFixed(1)}%)`;

  return {
    bundleId: bundle.id,
    bundleDigest: bundle.digest,
    accepted,
    reason,
    screenCases: sliceIds.length,
    baselineQuality: Number(baseQ.toFixed(4)),
    transferredQuality: Number(nextQ.toFixed(4)),
    pairedDelta,
    regressions,
    improvements,
    pairedCI95,
    ...(accepted && transferredCandidate
      ? { candidate: transferredCandidate }
      : accepted
        ? { student: { driver: transferredDriver, identity: transferredIdentity } }
        : {}),
  };
}
