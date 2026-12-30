/**
 * CUAD-style clause audit: present/absent verdicts with verbatim evidence excerpts.
 *
 * A clause is "present" when the contract contains a verbatim excerpt that evidences it;
 * "absent" when no such excerpt exists. Excerpts must appear verbatim in the contract
 * (normalized substring match). This is the deterministic validation/serialization step
 * for CUAD-style clause-audit tasks.
 */

export interface CuadVerdict {
  present: boolean;
  evidence_excerpts: string[];
}

export interface CuadAuditPayload {
  verdicts: Record<string, CuadVerdict>;
}

/** Normalize text for substring comparison: lowercase, collapse all whitespace. */
export function normalizeForMatch(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** True when excerpt appears verbatim in contract (after normalization). */
export function excerptInContract(excerpt: string, contractText: string): boolean {
  const norm = normalizeForMatch(contractText);
  const needle = normalizeForMatch(excerpt);
  if (needle.length === 0) return false;
  return norm.includes(needle);
}

/**
 * Validate a verdict map against the expected clause IDs and the contract text.
 * - every clause_id must be present
 * - present:true requires >=1 excerpt, each verbatim in contract
 * - present:false requires zero excerpts
 */
export function validateCuadAudit(
  verdicts: Record<string, CuadVerdict>,
  clauseIds: readonly string[],
  contractText: string,
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  for (const cid of clauseIds) {
    const v = verdicts[cid];
    if (!v) { errors.push("missing verdict for " + cid); continue; }
    if (v.present) {
      if (!Array.isArray(v.evidence_excerpts) || v.evidence_excerpts.length === 0) {
        errors.push(cid + ": present=true but no evidence_excerpts");
        continue;
      }
      for (const ex of v.evidence_excerpts) {
        if (!excerptInContract(ex, contractText)) {
          errors.push(cid + ": excerpt not verbatim in contract: " + JSON.stringify(ex.slice(0, 80)));
        }
      }
    } else {
      if (Array.isArray(v.evidence_excerpts) && v.evidence_excerpts.length > 0) {
        errors.push(cid + ": present=false but has evidence_excerpts");
      }
    }
  }
  for (const cid of Object.keys(verdicts)) {
    if (!clauseIds.includes(cid)) errors.push("unexpected clause_id: " + cid);
  }
  return { ok: errors.length === 0, errors };
}

/** Validate and build the CUAD audit payload ({ verdicts: { clause_id: { present, evidence_excerpts } } }). */
export function buildCuadAuditJson(
  verdicts: Record<string, CuadVerdict>,
  clauseIds: readonly string[],
  contractText: string,
): CuadAuditPayload {
  const { ok, errors } = validateCuadAudit(verdicts, clauseIds, contractText);
  if (!ok) throw new Error('CUAD audit validation failed: ' + errors.join('; '));
  const out: Record<string, CuadVerdict> = {};
  for (const cid of clauseIds) {
    const v = verdicts[cid]!;
    out[cid] = {
      present: v.present,
      evidence_excerpts: v.present ? [...new Set(v.evidence_excerpts)] : [],
    };
  }
  return { verdicts: out };
}

/** Validate and serialize the CUAD audit payload as formatted JSON. */
export function formatCuadAuditJson(
  verdicts: Record<string, CuadVerdict>,
  clauseIds: readonly string[],
  contractText: string,
): string {
  return JSON.stringify(buildCuadAuditJson(verdicts, clauseIds, contractText), null, 2) + '\n';
}

/** Validate, serialize, and persist the CUAD audit payload via the eval write helper. */
export async function writeCuadAuditJson(
  writeFn: (path: string, content: string) => Promise<unknown>,
  outputPath: string,
  verdicts: Record<string, CuadVerdict>,
  clauseIds: readonly string[],
  contractText: string,
): Promise<{ path: string; clauseCount: number; payload: CuadAuditPayload }> {
  const payload = buildCuadAuditJson(verdicts, clauseIds, contractText);
  await writeFn(outputPath, JSON.stringify(payload, null, 2) + '\n');
  return { path: outputPath, clauseCount: clauseIds.length, payload };
}
