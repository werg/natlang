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
