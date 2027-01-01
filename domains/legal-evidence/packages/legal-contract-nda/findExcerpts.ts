/**
 * CUAD clause-audit search helper: find verbatim evidence excerpts in a contract.
 *
 * Deterministic, domain-general: given a contract text and a list of search terms,
 * returns the distinct verbatim excerpts (sentences/lines) that contain any term.
 * Excerpts are returned exactly as they appear in the contract so they pass the
 * verbatim-substring check in validateCuadAudit.
 */

export interface ExcerptMatch {
  term: string;
  excerpt: string;
  line: number;
}

/** Split text into sentence-like units (on . ! ? and newlines), keeping punctuation. */
function splitUnits(text: string): string[] {
  const raw = text.split(/(?<=[.!?])\s+|\n+/);
  return raw.map((s) => s.trim()).filter((s) => s.length > 0);
}

/**
 * Find verbatim excerpts containing any of the given terms.
 * @param contractText full contract text
 * @param terms search terms (case-insensitive substring match)
 * @param maxPerTerm cap of excerpts returned per term (default 3)
 * @returns distinct excerpts (deduped by normalized text), each tagged with its term and line
 */
export function findExcerpts(
  contractText: string,
  terms: readonly string[],
  maxPerTerm: number = 3,
): ExcerptMatch[] {
  const lines = contractText.split(/\r?\n/);
  const out: ExcerptMatch[] = [];
  const seen = new Set<string>();
  for (const term of terms) {
    const needle = term.toLowerCase().trim();
    if (!needle) continue;
    let count = 0;
    for (let i = 0; i < lines.length && count < maxPerTerm; i++) {
      const line = lines[i];
      if (line.toLowerCase().includes(needle)) {
        const units = splitUnits(line);
        const hit = units.find((u) => u.toLowerCase().includes(needle)) ?? line.trim();
        const key = hit.toLowerCase().replace(/\s+/g, ' ');
        if (!seen.has(key)) {
          seen.add(key);
          out.push({ term, excerpt: hit, line: i + 1 });
          count++;
        }
      }
    }
  }
  return out;
}

/**
 * Convenience: build a verdict map from a contract + per-clause search terms.
 * A clause is "present" when at least one excerpt is found; otherwise "absent".
 * Returns the verdicts map ready for buildCuadAuditJson.
 */
export function verdictsFromSearch(
  contractText: string,
  clauseTerms: Record<string, readonly string[]>,
  maxPerTerm: number = 3,
): Record<string, { present: boolean; evidence_excerpts: string[] }> {
  const verdicts: Record<string, { present: boolean; evidence_excerpts: string[] }> = {};
  for (const [cid, terms] of Object.entries(clauseTerms)) {
    const matches = findExcerpts(contractText, terms, maxPerTerm);
    const excerpts = [...new Set(matches.map((m) => m.excerpt))];
    verdicts[cid] = { present: excerpts.length > 0, evidence_excerpts: excerpts };
  }
  return verdicts;
}
