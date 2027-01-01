/**
 * Validate a ToS unfair-clause audit against the clauses and categories it was built from.
 * Pure, deterministic: no I/O, no LLM.
 *
 * @param audit - parsed audit.json ({ verdicts: { [clause_id]: string[] } })
 * @param clauses - parsed clauses.json (array of { clause_id, text })
 * @param categories - parsed unfair_categories.json (array of { category, description })
 * @returns { ok, errors } — ok=true only when every clause has a verdict and every
 *          verdict category is a known category name.
 */
export function validateTosAudit(
  audit: { verdicts?: Record<string, string[]> } | null | undefined,
  clauses: Array<{ clause_id: string }>,
  categories: Array<{ category: string }>,
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const known = new Set(categories.map((c) => c.category));
  const clauseIds = clauses.map((c) => c.clause_id);
  const verdicts = audit?.verdicts ?? {};
  for (const id of clauseIds) {
    if (!(id in verdicts)) errors.push(`missing verdict for ${id}`);
  }
  for (const [id, cats] of Object.entries(verdicts)) {
    if (!clauseIds.includes(id)) errors.push(`unknown clause_id ${id}`);
    if (!Array.isArray(cats)) { errors.push(`verdict for ${id} is not an array`); continue; }
    for (const cat of cats) {
      if (!known.has(cat)) errors.push(`unknown category ${cat} in ${id}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

export async function writeValidatedTosAuditJson(
  writeFn: (path: string, content: string) => Promise<unknown>,
  outputPath: string,
  audit: { verdicts?: Record<string, string[]> },
  clauses: Array<{ clause_id: string }>,
  categories: Array<{ category: string }>,
): Promise<{ path: string; clauseCount: number; payload: { verdicts: Record<string, string[]> } }> {
  const { ok, errors } = validateTosAudit(audit, clauses, categories);
  if (!ok) throw new Error('audit.json validation failed: ' + errors.join('; '));
  const payload = { verdicts: audit.verdicts ?? {} };
  await writeFn(outputPath, JSON.stringify(payload, null, 2) + '\n');
  return { path: outputPath, clauseCount: clauses.length, payload };
}

/**
 * ToS Unfair Clause Audit: judge each clause against unfairness categories.
 * Pure, deterministic validation/serialization; judgment step uses an nl function.
 *
 * @param clauses - parsed clauses.json (array of { clause_id, text })
 * @param categories - parsed unfair_categories.json (array of { category, description })
 * @param judgeClause - async function (clauseText: string, categories: string[]) => Promise<string[]>
 *        that returns applicable category names for a clause (empty array if fair)
 * @returns { verdicts: Record<string, string[]> } ready for validateTosAudit/writeValidatedTosAuditJson
 */
export async function runTosUnfairAudit(
  clauses: Array<{ clause_id: string; text: string }>,
  categories: Array<{ category: string; description: string }>,
  judgeClause: (clauseText: string, categoryDescriptions: string[]) => Promise<string[]>,
): Promise<{ verdicts: Record<string, string[]> }> {
  const categoryNames = categories.map(c => c.category);
  const categoryDescriptions = categories.map(c => c.description);
  const verdicts: Record<string, string[]> = {};

  for (const clause of clauses) {
    const applicable = await judgeClause(clause.text, categoryDescriptions);
    // Validate returned categories are known
    const valid = applicable.filter(cat => categoryNames.includes(cat));
    verdicts[clause.clause_id] = valid;
  }
  return { verdicts };
}

/**
 * Convenience: run full ToS unfair audit from file readers and write audit.json.
 * @param readFn - async function to read a file by relative path
 * @param writeFn - async function to write a file by relative path
 * @param inputDir - directory containing clauses.json and unfair_categories.json (default: ".")
 * @param outputPath - path to write audit.json (default: "audit.json")
 * @param judgeClause - async function (clauseText, categoryDescriptions) => applicable category names
 */
export async function runTosUnfairAuditFromFiles(
  readFn: (relPath: string) => Promise<string>,
  writeFn: (path: string, content: string) => Promise<unknown>,
  inputDir: string = ".",
  outputPath: string = "audit.json",
  judgeClause: (clauseText: string, categoryDescriptions: string[]) => Promise<string[]>,
): Promise<{ clauseCount: number; outputPath: string; payload: { verdicts: Record<string, string[]> } }> {
  const clausesRaw = await readFn(inputDir + "/clauses.json");
  const categoriesRaw = await readFn(inputDir + "/unfair_categories.json");
  const clauses = JSON.parse(clausesRaw) as Array<{ clause_id: string; text: string }>;
  const categories = JSON.parse(categoriesRaw) as Array<{ category: string; description: string }>;

  const { verdicts } = await runTosUnfairAudit(clauses, categories, judgeClause);

  const { ok, errors } = validateTosAudit({ verdicts }, clauses, categories);
  if (!ok) throw new Error('audit.json validation failed: ' + errors.join('; '));

  const payload = { verdicts };
  await writeFn(outputPath, JSON.stringify(payload, null, 2) + '\n');
  return { clauseCount: clauses.length, outputPath, payload };
}
