// Crisp deterministic helpers for the evidence-verdict-core package.
// Pure string/JSON builders — no Node fs imports.

/** Payload shape for an ECHR-style verdict.json: exact article IDs from echr_articles.json. */
export interface EchrVerdictJson {
  violated_articles: string[];
}

/**
 * Validate a verdict.json payload against the known ECHR article IDs.
 * Returns { ok, errors } — ok=true only when every entry is a known article ID.
 */
export function validateEchrVerdict(
  verdict: { violated_articles?: unknown } | null | undefined,
  knownArticleIds: readonly string[],
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const known = new Set(knownArticleIds);
  const articles = verdict?.violated_articles;
  if (!Array.isArray(articles)) {
    errors.push('violated_articles must be an array');
    return { ok: false, errors };
  }
  if (articles.length === 0) errors.push('violated_articles must not be empty');
  for (const a of articles) {
    if (typeof a !== 'string') errors.push('violated_articles entry must be a string');
    else if (!known.has(a)) errors.push('unknown article id ' + a);
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Compute elapsed time in years between a first filing date and a final judgment date.
 * Returns null when either date is unparseable.
 */
export function elapsedYears(firstFiling: string, finalJudgment: string): number | null {
  const start = new Date(firstFiling).getTime();
  const end = new Date(finalJudgment).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return (end - start) / (365.25 * 24 * 60 * 60 * 1000);
}

/**
 * Decide whether Article 6 (right to a fair trial) should be included:
 * true when the elapsed time from first filing to final judgment exceeds the reasonable threshold.
 */
export function fairTrialViolation(
  firstFiling: string,
  finalJudgment: string,
  reasonableYears: number = 4,
): boolean {
  const years = elapsedYears(firstFiling, finalJudgment);
  return years !== null && years > reasonableYears;
}

/**
 * Exclude a complaint that was registered under a separate application number —
 * it is not decided in this verdict.
 */
export function isSeparateApplication(complaint: { application_number?: string | null; separate_application_number?: string | null }): boolean {
  return typeof complaint.separate_application_number === 'string' && complaint.separate_application_number.length > 0;
}

/**
 * Build a validated ECHR verdict.json payload from the violated article IDs.
 * Throws when the payload fails validation.
 */
export function buildEchrVerdict(
  violatedArticles: readonly string[],
  knownArticleIds: readonly string[],
): EchrVerdictJson {
  const payload: EchrVerdictJson = { violated_articles: [...new Set(violatedArticles)] };
  const { ok, errors } = validateEchrVerdict(payload, knownArticleIds);
  if (!ok) throw new Error('verdict.json validation failed: ' + errors.join('; '));
  return payload;
}

/** Validate and serialize the ECHR verdict.json payload as formatted JSON. */
export function formatEchrVerdict(
  violatedArticles: readonly string[],
  knownArticleIds: readonly string[],
): string {
  return JSON.stringify(buildEchrVerdict(violatedArticles, knownArticleIds), null, 2) + '\n';
}

/** Validate, serialize, and persist the ECHR verdict.json payload using the eval write helper. */
export async function writeValidatedEchrVerdict(
  writeFn: (path: string, content: string) => Promise<unknown>,
  outputPath: string,
  violatedArticles: readonly string[],
  knownArticleIds: readonly string[],
): Promise<{ path: string; articles: string[]; payload: EchrVerdictJson }> {
  const payload = buildEchrVerdict(violatedArticles, knownArticleIds);
  await writeFn(outputPath, JSON.stringify(payload, null, 2) + '\n');
  return { path: outputPath, articles: payload.violated_articles, payload };
}
