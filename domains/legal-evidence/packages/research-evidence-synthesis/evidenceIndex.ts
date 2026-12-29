export type EvidenceLabel = 'SUPPORT' | 'CONTRADICT' | 'NOT_ENOUGH_INFO';

export interface CorpusDocument {
  doc_id: number;
  title: string;
  abstract: string[];
}

export interface CitedDocumentEvidence {
  doc_id: number;
  sentences: number[];
}

export interface ClaimVerdictEntry {
  claim_id: string | number;
  label: EvidenceLabel;
  evidence: CitedDocumentEvidence[];
}

const VALID_EVIDENCE_LABELS = new Set<string>(['SUPPORT', 'CONTRADICT', 'NOT_ENOUGH_INFO']);

function tokenize(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  return new Set(words);
}

/** Rank corpus documents by lexical overlap with a claim to prioritize deep inspection. */
export function rankCandidateDocuments(
  claim: string,
  documents: readonly CorpusDocument[],
  topK: number = 5,
): Array<{ doc_id: number; score: number; title: string }> {
  const qTokens = tokenize(claim);
  const scored = documents.map((doc) => {
    const docTokens = tokenize(`${doc.title} ${doc.abstract.join(' ')}`);
    let overlap = 0;
    for (const tok of qTokens) {
      if (docTokens.has(tok)) overlap += 1;
    }
    const score = qTokens.size > 0 ? overlap / qTokens.size : 0;
    return { doc_id: doc.doc_id, score, title: doc.title };
  });
  return scored
    .sort((a, b) => b.score - a.score || a.doc_id - b.doc_id)
    .slice(0, Math.max(1, topK));
}

/** Render a document's sentences with explicit 0-based indices for citation grounding. */
export function formatNumberedSentences(doc: CorpusDocument): string {
  const lines = [`[doc_id=${doc.doc_id}] ${doc.title}`];
  doc.abstract.forEach((sent, idx) => {
    lines.push(`  [${idx}] ${sent}`);
  });
  return lines.join('\n');
}

export interface ClaimInputRecord {
  claim_id?: string | number;
  id?: string | number;
  claim?: string;
  text?: string;
}

export interface ClaimEvidencePacket {
  claimCount: number;
  documentCount: number;
  candidatesByClaim: Record<string, Array<{ doc_id: number; score: number; title: string }>>;
  summaryText: string;
}

/**
 * Build a compact, 0-based numbered evidence packet ranking top-K candidate documents per claim
 * in ONE in-memory call inside `eval` so large corpus JSON files never bloat bash stdout.
 */
export function buildClaimEvidencePacket(
  claims: readonly ClaimInputRecord[],
  documents: readonly CorpusDocument[],
  options: { topK?: number; maxChars?: number } = {},
): ClaimEvidencePacket {
  const topK = Math.max(1, Math.min(8, Math.floor(options.topK ?? 3)));
  const maxChars = Math.max(1_000, Math.floor(options.maxChars ?? 7_500));
  const docById = new Map<number, CorpusDocument>(documents.map((d) => [d.doc_id, d]));
  const candidatesByClaim: Record<string, Array<{ doc_id: number; score: number; title: string }>> = {};
  const lines: string[] = [`Evidence packet (${claims.length} claims, ${documents.length} documents):`];

  for (const raw of claims) {
    const cid = String(raw.claim_id ?? raw.id ?? '').trim();
    const claimText = String(raw.claim ?? raw.text ?? '').trim();
    if (!cid) continue;
    const ranked = rankCandidateDocuments(claimText, documents, topK);
    candidatesByClaim[cid] = ranked;
    lines.push(`\n[claim_id=${cid}] ${claimText}`);
    for (const hit of ranked) {
      const doc = docById.get(hit.doc_id);
      if (!doc) continue;
      lines.push(`  (score=${hit.score.toFixed(2)}) ${formatNumberedSentences(doc).replace(/\n/g, '\n  ')}`);
    }
  }
  const full = lines.join('\n');
  const summaryText = full.length > maxChars ? `${full.slice(0, Math.max(0, maxChars - 32))}\n... [truncated]` : full;
  return {
    claimCount: claims.length,
    documentCount: documents.length,
    candidatesByClaim,
    summaryText,
  };
}

/** Validate claim verdicts and verify every cited (doc_id, sentence_index) is in-bounds. */
export function validateClaimVerdicts(
  verdicts: readonly ClaimVerdictEntry[],
  expectedClaimIds: readonly (string | number)[],
  documents: readonly CorpusDocument[],
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const docById = new Map<number, CorpusDocument>(documents.map((d) => [d.doc_id, d]));
  const byClaim = new Map<string, ClaimVerdictEntry>();
  for (const v of verdicts) {
    byClaim.set(String(v.claim_id), v);
  }
  for (const cid of expectedClaimIds) {
    const entry = byClaim.get(String(cid));
    if (!entry) {
      errors.push(`Missing verdict for claim_id=${String(cid)}.`);
      continue;
    }
    if (!VALID_EVIDENCE_LABELS.has(entry.label)) {
      errors.push(`Invalid label "${String(entry.label)}" for claim_id=${String(cid)}.`);
      continue;
    }
    if (!Array.isArray(entry.evidence)) {
      errors.push(`evidence must be an array for claim_id=${String(cid)}.`);
      continue;
    }
    if (entry.label === 'NOT_ENOUGH_INFO' && entry.evidence.length > 0) {
      errors.push(`claim_id=${String(cid)} is NOT_ENOUGH_INFO so evidence must be empty.`);
    }
    if (entry.label !== 'NOT_ENOUGH_INFO' && entry.evidence.length === 0) {
      errors.push(`claim_id=${String(cid)} is ${entry.label} and requires cited document sentences.`);
    }
    for (const ev of entry.evidence) {
      const doc = docById.get(ev.doc_id);
      if (!doc) {
        errors.push(`claim_id=${String(cid)} cites unknown doc_id=${String(ev.doc_id)}.`);
        continue;
      }
      if (!Array.isArray(ev.sentences) || ev.sentences.length === 0) {
        errors.push(`claim_id=${String(cid)} cites doc_id=${ev.doc_id} with empty sentences.`);
        continue;
      }
      for (const sIdx of ev.sentences) {
        if (!Number.isInteger(sIdx) || sIdx < 0 || sIdx >= doc.abstract.length) {
          errors.push(`claim_id=${String(cid)} cites out-of-bounds sentence ${String(sIdx)} in doc_id=${ev.doc_id}.`);
        }
      }
    }
  }
  return { ok: errors.length === 0, errors };
}
