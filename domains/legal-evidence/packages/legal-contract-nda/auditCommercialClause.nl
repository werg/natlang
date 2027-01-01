---
description: Adjudicate whether a commercial contract contains a target clause category (CUAD-style) and extract minimal verbatim evidence excerpts directly from the contract text.
args:
  clauseId: string
  clauseCategory: string
  categoryDefinition: string
  candidateExcerptsText: string
returns: { clause_id: string; present: boolean; evidence_excerpts: string[]; rationale: string }
---
Evaluate whether `clauseCategory` (`clauseId`) is present in the contract based strictly on `categoryDefinition` and `candidateExcerptsText`:

1. **Apply the exact category definition:** Distinguish genuine contractual obligations/rights matching `categoryDefinition` from generic boilerplate, definitions, or unrelated clauses that merely mention similar words (e.g. distinguishing a true non-compete from a confidentiality restriction, or an uncapped liability carve-out from a general indemnity).
2. **Extract verbatim substrings only:** When `present: true`, copy 1–3 concise, exact verbatim substrings directly from `candidateExcerptsText` without paraphrasing, inserting ellipses, or altering punctuation/words so `cuadAudit.excerptInContract` passes deterministically.
3. **Abstain cleanly when absent:** When no clause in the contract establishes the defined obligation/right, set `present: false` and `evidence_excerpts: []`. Never fabricate excerpts.
4. Summarize the legal basis concisely in `rationale`.
