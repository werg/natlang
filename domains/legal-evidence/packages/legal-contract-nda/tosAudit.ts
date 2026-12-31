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
