/**
 * CUAD-style clause audit: present/absent verdicts with verbatim evidence excerpts.
 *
 * A clause is "present" when the contract contains a verbatim excerpt that evidences it;
 * "absent" when no such excerpt exists. Excerpts must appear verbatim in the contract
 * (normalized substring match). This is the deterministic validation/serialization step
 * for CUAD-style clause-audit tasks.
 */

import { verdictsFromSearch } from "./findExcerpts.js";
import { IndexedSpan, ClauseVerdictEntry, ClauseLabel } from "./spanCitations.js";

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

/** CUAD category -> search terms mapping for evidence discovery. */
export const CUAD_CATEGORY_TERMS: Record<string, readonly string[]> = {
  "Price Restrictions": [
    "price restriction", "price increase", "price decrease", "pricing", "fee schedule",
    "rate increase", "rate decrease", "price adjustment", "maximum price", "minimum price",
    "price cap", "price floor", "fee cap", "fee floor", "cost plus", "markup"
  ],
  "Covenant Not To Sue": [
    "covenant not to sue", "not sue", "waive.*claim", "release.*claim", "not contest",
    "not challenge", "non-assertion", "non assertion", "covenant.*not.*sue"
  ],
  "Insurance": [
    "insurance", "insure", "policy", "coverage", "indemnif", "liability insurance",
    "commercial general liability", "professional liability", "errors and omissions",
    "workers.compensation", "maintain.*insurance", "carry.*insurance"
  ],
  "Rofr/Rofo/Rofn": [
    "right of first refusal", "right of first offer", "right of first negotiation",
    "rofr", "rofo", "rofn", "first refusal", "first offer", "first negotiation",
    "preemptive right", "matching right"
  ],
  "Effective Date": [
    "effective date", "commencement date", "start date", "begin date", "effective as of",
    "commence", "term.*begin", "agreement.*date", "dated"
  ],
  "Ip Ownership Assignment": [
    "intellectual property", "ip ownership", "assignment", "invention", "work product",
    "proprietary rights", "own.*intellectual", "assign.*intellectual", "created.*property",
    "developed.*property", "employment.*invention", "invention.*assignment"
  ],
};

/**
 * Split contract text into sentence-like spans for span-based citation.
 * Returns IndexedSpan[] with sequential span_id, start/end offsets, and text.
 */
export function splitContractIntoSpans(contractText: string): IndexedSpan[] {
  const units = contractText.split(/(?<=[.!?])\s+|\n+/);
  const spans: IndexedSpan[] = [];
  let offset = 0;
  for (let i = 0; i < units.length; i++) {
    const text = units[i].trim();
    if (text.length === 0) continue;
    const start = contractText.indexOf(text, offset);
    if (start === -1) continue; // fallback: shouldn't happen
    const end = start + text.length;
    spans.push({ span_id: spans.length, start, end, text });
    offset = end;
  }
  return spans;
}

/**
 * Find span_ids that contain a given excerpt (normalized substring match).
 * Returns sorted unique span_ids.
 */
export function findSpansForExcerpt(excerpt: string, spans: readonly IndexedSpan[]): number[] {
  const needle = normalizeForMatch(excerpt);
  if (needle.length === 0) return [];
  const hits: number[] = [];
  for (const span of spans) {
    if (normalizeForMatch(span.text).includes(needle)) {
      hits.push(span.span_id);
    }
  }
  return [...new Set(hits)].sort((a, b) => a - b);
}

/**
 * Convert CUAD verdicts (present/evidence_excerpts) to span-based verdicts
 * (label/evidence_spans) for the Docker verifier.
 *
 * @param cuadVerdicts - CUAD verdicts from runCuadAudit/verdictsFromSearch
 * @param spans - Contract spans from splitContractIntoSpans(contractText)
 * @param clauseIds - Expected clause IDs in order
 * @returns Span-based verdict map ready for auditJson.buildAuditJson
 */
export function convertCuadToSpanVerdicts(
  cuadVerdicts: Record<string, CuadVerdict>,
  spans: readonly IndexedSpan[],
  clauseIds: readonly string[],
): Record<string, ClauseVerdictEntry> {
  const validSpanIds = new Set(spans.map(s => s.span_id));
  const out: Record<string, ClauseVerdictEntry> = {};
  for (const cid of clauseIds) {
    const v = cuadVerdicts[cid];
    if (!v) {
      out[cid] = { label: 'not_mentioned', evidence_spans: [] };
      continue;
    }
    if (v.present) {
      const allSpanIds: number[] = [];
      for (const excerpt of v.evidence_excerpts) {
        const spanIds = findSpansForExcerpt(excerpt, spans);
        allSpanIds.push(...spanIds);
      }
      const uniqueSpans = [...new Set(allSpanIds)].sort((a, b) => a - b);
      if (uniqueSpans.length === 0) {
        // Excerpts didn't map to spans (shouldn't happen if spans cover contract)
        out[cid] = { label: 'not_mentioned', evidence_spans: [] };
      } else {
        out[cid] = { label: 'entailed', evidence_spans: uniqueSpans };
      }
    } else {
      out[cid] = { label: 'not_mentioned', evidence_spans: [] };
    }
  }
  return out;
}

/**
 * Complete CUAD audit workflow: read inputs, search for evidence, write audit.json.
 *
 * @param readFn - async function to read a file by relative path
 * @param writeFn - async function to write a file by relative path
 * @param inputDir - directory containing README.md, clauses.json, contract.txt (default: ".")
 * @param outputPath - path to write audit.json (default: "audit.json")
 * @returns summary of the audit result
 */
export async function runCuadAudit(
  readFn: (relPath: string) => Promise<string>,
  writeFn: (path: string, content: string) => Promise<unknown>,
  inputDir: string = ".",
  outputPath: string = "audit.json",
): Promise<{ clauseCount: number; presentCount: number; absentCount: number; outputPath: string }> {
  // 1. Read input files
  const readme = await readFn(inputDir + "/README.md");
  const clausesRaw = await readFn(inputDir + "/clauses.json");
  const contractText = await readFn(inputDir + "/contract.txt");

  // 2. Parse clauses and extract clause IDs + categories
  const clauses = JSON.parse(clausesRaw) as Array<{ clause_id: string; category: string; question: string }>;
  const clauseIds = clauses.map(c => c.clause_id);

  // 3. Build search terms per clause from category
  const clauseTerms: Record<string, readonly string[]> = {};
  for (const clause of clauses) {
    const terms = CUAD_CATEGORY_TERMS[clause.category] ?? [clause.category.toLowerCase()];
    clauseTerms[clause.clause_id] = terms;
  }

  // 4. Search for evidence and build verdicts
  const verdicts = verdictsFromSearch(contractText, clauseTerms, 3);

  // 5. Validate and write audit.json
  const result = await writeCuadAuditJson(writeFn, outputPath, verdicts, clauseIds, contractText);

  const presentCount = Object.values(result.payload.verdicts).filter(v => v.present).length;
  const absentCount = clauseIds.length - presentCount;

  return {
    clauseCount: result.clauseCount,
    presentCount,
    absentCount,
    outputPath: result.path,
  };
}
