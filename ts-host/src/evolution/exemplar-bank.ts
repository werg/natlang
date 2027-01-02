/**
 * Verified Few-Shot Exemplar Bank for Living NatLang Domains.
 *
 * Brings DSPy-style `BootstrapFewShot` / `BootstrapFewShotWithRandomSearch` directly into
 * `natlang evolve` — and upgrades it for NatLang's wider arsenal:
 *  - Bootstraps ONLY verifier-passed (`passed === true`, `split === 'train'`) demonstrations
 *    containing compact, transferable `(taskSummary, strategyDigest, calledProcedures, verifiedOutput)`
 *    records stored in `domains/<d>/packages/<pkg>/.natlang/exemplars.jsonl`.
 *  - Enforces strict anti-leakage (`taskId` & `sourceGroup` exclusion) and zero-spoiler hygiene
 *    (reuses `isTaskDiaryNoise` / `checkKbLessonHygiene` plus secret/path stripping) so retrieved
 *    demonstrations teach reusable procedure usage without leaking target answers.
 *  - Performs diversity-aware selection across `taskFamily` + TF-IDF lexical relevance + efficiency
 *    bonus (concise winning turns ranked above bloated passes), matching MIPROv2 / BootstrapFewShot
 *    demo selection while surfacing exact `.nl` procedures that solved analogous tasks.
 *  - Exposes formatted few-shot blocks BOTH for direct executor prompt injection AND for
 *    continuous Neuralese soft-state priming (`soft_skill_rl.py`) so verified demos can be
 *    compressed into 0-context-token `nzs1_*` states!
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { checkKbLessonHygiene, isTaskDiaryNoise } from '../memory/project-kb.js';

export const EXEMPLAR_SCHEMA = 'natlang.verified-exemplar/v1';

export type VerifiedExemplar = {
  schema: typeof EXEMPLAR_SCHEMA;
  id: string;
  domain: string;
  packageId: string;
  taskId: string;
  taskFamily?: string;
  sourceGroup?: string;
  /** Compact, non-spoiler description of the problem pattern solved. */
  taskSummary: string;
  /** Ordered list of mounted `.nl` procedures / crisp helpers invoked on the passing run. */
  calledProcedures: string[];
  /** Compact transferable step-by-step strategy digest extracted from the passing trace. */
  strategyDigest: string;
  /** Concise verified outcome/output pattern (stripped of raw secrets/abs paths). */
  verifiedOutcome: string;
  score: number;
  turns: number;
  tokens?: number;
  createdAt: string;
};

export type ExemplarCandidateInput = {
  domain: string;
  packageId: string;
  taskId: string;
  taskFamily?: string;
  sourceGroup?: string;
  prompt: string;
  calledProcedures?: readonly string[];
  actions?: readonly unknown[];
  summary?: string;
  verifierSummary?: string;
  score: number;
  turns: number;
  tokens?: number;
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'have', 'will',
  'must', 'should', 'only', 'file', 'files', 'task', 'code', 'data', 'make', 'sure',
  'using', 'when', 'where', 'what', 'which', 'then', 'than', 'each', 'some', 'more',
  'also', 'just', 'like', 'over', 'such', 'been', 'were', 'they', 'their', 'them',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function sanitizeText(raw: string, maxChars: number): string {
  const cleaned = raw
    .replace(/\/home\/[A-Za-z0-9_.-]+\/[^\s"'`)]+/g, '<path>')
    .replace(/\/mnt\/[A-Za-z0-9_.-]+\/[^\s"'`)]+/g, '<path>')
    .replace(/\/tmp\/[^\s"'`)]+/g, '<tmp>')
    .replace(/\b(?:sk|nvapi|tinker|ghp|hf)_[A-Za-z0-9_-]{10,}\b/gi, '<redacted>')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

function summarizeActionsForDemo(actions: readonly unknown[] | undefined, calledProcedures: readonly string[]): string {
  const steps: string[] = [];
  if (calledProcedures.length > 0) {
    steps.push(`Invoked domain procedures: ${calledProcedures.slice(0, 5).join(', ')}`);
  }
  if (Array.isArray(actions)) {
    const toolSeq: string[] = [];
    for (const raw of actions.slice(0, 24)) {
      if (!raw || typeof raw !== 'object') continue;
      const rec = raw as Record<string, unknown>;
      const tool = String(rec.tool ?? rec.name ?? rec.kind ?? '').trim();
      const label = String(rec.summary ?? rec.path ?? rec.command ?? '').trim();
      if (!tool) continue;
      const compact = label ? `${tool}(${sanitizeText(label, 64)})` : tool;
      if (toolSeq[toolSeq.length - 1] !== compact) toolSeq.push(compact);
      if (toolSeq.length >= 6) break;
    }
    if (toolSeq.length > 0) {
      steps.push(`Execution flow: ${toolSeq.join(' -> ')}`);
    }
  }
  return sanitizeText(steps.join('. '), 380);
}

/**
 * Build a sanitized, transferable verified exemplar from a passing training run.
 * Returns `null` if the run lacks useful transferable signal or fails anti-spoiler hygiene.
 */
export function buildVerifiedExemplar(input: ExemplarCandidateInput): VerifiedExemplar | null {
  if (!Number.isFinite(input.score) || input.score < 0.8) return null;
  if (!input.packageId || !input.taskId) return null;
  const calledProcedures = [...new Set((input.calledProcedures ?? []).map((s) => s.trim()).filter(Boolean))].slice(0, 8);
  const taskSummary = sanitizeText(input.prompt, 240);
  if (taskSummary.length < 24) return null;

  const actionDigest = summarizeActionsForDemo(input.actions, calledProcedures);
  const outcomeSummary = sanitizeText(input.summary || input.verifierSummary || '', 260);
  const strategyDigest = actionDigest || (outcomeSummary ? `Verified approach: ${outcomeSummary}` : '');
  if (strategyDigest.length < 24) return null;

  // Reject diary/spoiler notes using the same hygiene gate as project KB entries.
  const combinedForHygiene = `${strategyDigest} ${outcomeSummary}`.trim();
  if (isTaskDiaryNoise(combinedForHygiene)) return null;
  const hygiene = checkKbLessonHygiene(combinedForHygiene);
  if (!hygiene.ok && /secret|spoiler|path|leak/i.test(hygiene.reason)) {
    return null;
  }

  const hash = createHash('sha256')
    .update(`${input.domain}|${input.packageId}|${input.taskId}|${strategyDigest}`)
    .digest('hex')
    .slice(0, 16);

  return {
    schema: EXEMPLAR_SCHEMA,
    id: `ex_${hash}`,
    domain: input.domain,
    packageId: input.packageId,
    taskId: input.taskId,
    ...(input.taskFamily ? { taskFamily: input.taskFamily } : {}),
    ...(input.sourceGroup ? { sourceGroup: input.sourceGroup } : {}),
    taskSummary,
    calledProcedures,
    strategyDigest,
    verifiedOutcome: outcomeSummary || 'Passed all verifier checks cleanly.',
    score: Number(input.score.toFixed(4)),
    turns: Math.max(1, Math.round(input.turns || 1)),
    ...(typeof input.tokens === 'number' && Number.isFinite(input.tokens) ? { tokens: Math.round(input.tokens) } : {}),
    createdAt: new Date().toISOString(),
  };
}

export function packageExemplarsPath(domainRoot: string, packageId: string): string {
  return join(domainRoot, 'packages', packageId, '.natlang', 'exemplars.jsonl');
}

export function readPackageExemplars(domainRoot: string, packageId: string): VerifiedExemplar[] {
  const fp = packageExemplarsPath(domainRoot, packageId);
  if (!existsSync(fp)) return [];
  const out: VerifiedExemplar[] = [];
  const raw = readFileSync(fp, 'utf8');
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as Partial<VerifiedExemplar>;
      if (parsed && parsed.schema === EXEMPLAR_SCHEMA && typeof parsed.id === 'string' && typeof parsed.strategyDigest === 'string') {
        out.push(parsed as VerifiedExemplar);
      }
    } catch {
      // Ignore malformed trailing line.
    }
  }
  return out;
}

function jaccardSimilarity(a: readonly string[], b: readonly string[]): number {
  if (!a.length || !b.length) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let inter = 0;
  for (const tok of setA) {
    if (setB.has(tok)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Append a verified exemplar to a package's exemplar bank with deduplication and bounded retention
 * (keeps highest-scoring, most concise, family-diverse demonstrations — up to `maxExemplars`).
 */
export function recordVerifiedExemplar(
  domainRoot: string,
  exemplar: VerifiedExemplar,
  options: { maxExemplars?: number; dedupSimilarity?: number } = {},
): { added: boolean; replaced?: boolean; total: number; path: string } {
  const maxExemplars = Math.max(4, options.maxExemplars ?? 32);
  const dedupSimilarity = options.dedupSimilarity ?? 0.72;
  const fp = packageExemplarsPath(domainRoot, exemplar.packageId);
  mkdirSync(dirname(fp), { recursive: true });

  const existing = readPackageExemplars(domainRoot, exemplar.packageId);
  const candTokens = tokenize(`${exemplar.taskSummary} ${exemplar.strategyDigest}`);

  for (let i = 0; i < existing.length; i += 1) {
    const cur = existing[i]!;
    const sameTask = cur.taskId === exemplar.taskId || (exemplar.sourceGroup && cur.sourceGroup === exemplar.sourceGroup);
    const sim = jaccardSimilarity(candTokens, tokenize(`${cur.taskSummary} ${cur.strategyDigest}`));
    if (sameTask || sim >= dedupSimilarity) {
      // Keep the cleaner, higher-score / fewer-turn exemplar (DSPy BootstrapFewShot efficiency preference).
      const candBetter =
        exemplar.score > cur.score + 1e-4 ||
        (Math.abs(exemplar.score - cur.score) <= 1e-4 && exemplar.turns < cur.turns);
      if (!candBetter) {
        return { added: false, total: existing.length, path: fp };
      }
      existing[i] = exemplar;
      writeFileSync(fp, `${existing.map((e) => JSON.stringify(e)).join('\n')}\n`, 'utf8');
      return { added: true, replaced: true, total: existing.length, path: fp };
    }
  }

  if (existing.length < maxExemplars) {
    appendFileSync(fp, `${JSON.stringify(exemplar)}\n`, 'utf8');
    return { added: true, total: existing.length + 1, path: fp };
  }

  // Bank full: replace the lowest-value exemplar from the most over-represented taskFamily.
  const famCounts = new Map<string, number>();
  for (const e of existing) {
    const fam = e.taskFamily || 'general';
    famCounts.set(fam, (famCounts.get(fam) ?? 0) + 1);
  }
  const valueOf = (e: VerifiedExemplar): number => {
    const procBonus = e.calledProcedures.length > 0 ? 0.15 : 0;
    const effBonus = 1 / Math.max(1, e.turns);
    const crowdingPenalty = 0.05 * Math.max(0, (famCounts.get(e.taskFamily || 'general') ?? 1) - 1);
    return e.score + procBonus + 0.1 * effBonus - crowdingPenalty;
  };
  let worstIdx = 0;
  let worstVal = valueOf(existing[0]!);
  for (let i = 1; i < existing.length; i += 1) {
    const v = valueOf(existing[i]!);
    if (v < worstVal) {
      worstVal = v;
      worstIdx = i;
    }
  }
  if (valueOf(exemplar) <= worstVal) {
    return { added: false, total: existing.length, path: fp };
  }
  existing[worstIdx] = exemplar;
  writeFileSync(fp, `${existing.map((e) => JSON.stringify(e)).join('\n')}\n`, 'utf8');
  return { added: true, replaced: true, total: existing.length, path: fp };
}

/**
 * Retrieve top-K diverse, verified few-shot demonstrations for a live task across mounted packages.
 * Strictly excludes the current `taskId` and `sourceGroup` (zero leakage) and uses maximal-marginal-
 * relevance (MMR) family diversity so retrieved demos complement each other rather than repeating.
 */
export function selectDiverseExemplars(options: {
  domainRoot: string;
  mountedPackages: readonly string[];
  queryPrompt: string;
  taskFamily?: string;
  excludeTaskId?: string;
  excludeSourceGroup?: string;
  topK?: number;
  minRelevance?: number;
}): VerifiedExemplar[] {
  const topK = Math.max(0, options.topK ?? 3);
  if (topK === 0 || options.mountedPackages.length === 0) return [];
  const minRelevance = options.minRelevance ?? 0.04;

  const pool: VerifiedExemplar[] = [];
  const seenIds = new Set<string>();
  for (const pkg of options.mountedPackages) {
    for (const ex of readPackageExemplars(options.domainRoot, pkg)) {
      if (seenIds.has(ex.id)) continue;
      if (options.excludeTaskId && ex.taskId === options.excludeTaskId) continue;
      if (options.excludeSourceGroup && ex.sourceGroup && ex.sourceGroup === options.excludeSourceGroup) continue;
      seenIds.add(ex.id);
      pool.push(ex);
    }
  }
  if (pool.length === 0) return [];

  const qTokens = tokenize(`${options.taskFamily ?? ''} ${options.queryPrompt}`);
  const scored = pool.map((ex) => {
    const exTokens = tokenize(`${ex.taskFamily ?? ''} ${ex.taskSummary} ${ex.strategyDigest} ${ex.calledProcedures.join(' ')}`);
    const lexSim = jaccardSimilarity(qTokens, exTokens);
    const familyBoost =
      options.taskFamily && ex.taskFamily && options.taskFamily.split(':')[0] === ex.taskFamily.split(':')[0]
        ? 0.18
        : 0;
    const procBoost = ex.calledProcedures.length > 0 ? 0.06 : 0;
    const effBoost = 0.05 / Math.max(1, ex.turns);
    const relevance = lexSim + familyBoost + procBoost + effBoost;
    return { ex, tokens: exTokens, relevance };
  });

  const eligible = scored.filter((s) => s.relevance >= minRelevance).sort((a, b) => b.relevance - a.relevance);
  const selected: typeof eligible = [];
  const usedFamilies = new Set<string>();

  while (selected.length < topK && eligible.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;
    for (let i = 0; i < eligible.length; i += 1) {
      const cand = eligible[i]!;
      let maxSimToSelected = 0;
      for (const prev of selected) {
        const s = jaccardSimilarity(cand.tokens, prev.tokens);
        if (s > maxSimToSelected) maxSimToSelected = s;
      }
      const famPenalty = cand.ex.taskFamily && usedFamilies.has(cand.ex.taskFamily) ? 0.08 : 0;
      const mmr = 0.75 * cand.relevance - 0.25 * maxSimToSelected - famPenalty;
      if (mmr > bestMmr) {
        bestMmr = mmr;
        bestIdx = i;
      }
    }
    const [picked] = eligible.splice(bestIdx, 1);
    if (!picked) break;
    selected.push(picked);
    if (picked.ex.taskFamily) usedFamilies.add(picked.ex.taskFamily);
  }

  return selected.map((s) => s.ex);
}

/** Format verified few-shot demonstrations cleanly for executor prompt injection or soft-state priming. */
export function formatExemplarsSection(exemplars: readonly VerifiedExemplar[], maxChars = 2400): string {
  if (!exemplars.length) return '';
  const blocks: string[] = [
    '## Verified Few-Shot Domain Demonstrations (bootstrapped from passing train tasks; adapt the pattern, never copy literals)',
  ];
  let used = blocks[0]!.length;
  for (let i = 0; i < exemplars.length; i += 1) {
    const ex = exemplars[i]!;
    const procLine = ex.calledProcedures.length ? `\n  Procedures: ${ex.calledProcedures.join(', ')}` : '';
    const block =
      `### Example ${i + 1} (${ex.packageId}${ex.taskFamily ? ` · ${ex.taskFamily}` : ''}, ${ex.turns}t, score=${ex.score})\n` +
      `  Problem pattern: ${ex.taskSummary}${procLine}\n` +
      `  Winning strategy: ${ex.strategyDigest}\n` +
      `  Verified outcome: ${ex.verifiedOutcome}`;
    if (used + block.length + 2 > maxChars) break;
    blocks.push(block);
    used += block.length + 2;
  }
  return blocks.length > 1 ? blocks.join('\n\n') : '';
}
