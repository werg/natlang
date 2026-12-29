import { validateVerdictMap, type ClauseVerdictEntry } from './spanCitations.js';

export interface AuditVerdict {
  label: 'entailed' | 'contradicted' | 'not_mentioned';
  evidence_spans: number[];
}

/** Flat top-level `audit.json` payload mapping each `clause_id` directly to `{ label, evidence_spans }`. */
export type AuditJson = Record<string, AuditVerdict>;

/**
 * Validate verdicts against expected clause IDs and valid span IDs, then build the flat
 * top-level `audit.json` map (`{ [clause_id]: { label, evidence_spans } }`, never nested under `verdicts`).
 */
export function buildAuditJson(
  verdicts: Record<string, ClauseVerdictEntry>,
  clauseIds: readonly string[],
  validSpanIds: ReadonlySet<number>,
): AuditJson {
  const { ok, errors } = validateVerdictMap(verdicts, clauseIds, validSpanIds);
  if (!ok) throw new Error('audit.json validation failed: ' + errors.join('; '));
  const out: AuditJson = {};
  for (const cid of clauseIds) {
    const v = verdicts[cid]!;
    out[cid] = {
      label: v.label,
      evidence_spans: v.label === 'not_mentioned' ? [] : [...new Set(v.evidence_spans)].sort((a, b) => a - b),
    };
  }
  return out;
}

/** Validate and serialize the flat top-level `audit.json` map as formatted JSON. */
export function formatAuditJson(
  verdicts: Record<string, ClauseVerdictEntry>,
  clauseIds: readonly string[],
  validSpanIds: ReadonlySet<number>,
): string {
  return JSON.stringify(buildAuditJson(verdicts, clauseIds, validSpanIds), null, 2) + '\n';
}

/** Validate, serialize, and persist the flat top-level `audit.json` map using the eval `write` helper. */
export async function writeValidatedAuditJson(
  writeFn: (path: string, content: string) => Promise<unknown>,
  outputPath: string,
  verdicts: Record<string, ClauseVerdictEntry>,
  clauseIds: readonly string[],
  validSpanIds: ReadonlySet<number>,
): Promise<{ path: string; clauseCount: number; payload: AuditJson }> {
  const payload = buildAuditJson(verdicts, clauseIds, validSpanIds);
  await writeFn(outputPath, JSON.stringify(payload, null, 2) + '\n');
  return { path: outputPath, clauseCount: clauseIds.length, payload };
}
