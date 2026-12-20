---
description: Adjudicate a single NDA hypothesis against candidate contract spans and return a grounded verdict with exact span IDs.
args:
  clauseId: string
  hypothesis: string
  candidateSpansJson: string
returns: "{ clause_id: string; label: \"entailed\" | \"contradicted\" | \"not_mentioned\"; evidence_spans: number[]; rationale: string }"
---
Evaluate `hypothesis` for `clauseId` strictly against the text in `candidateSpansJson` (array of `{ span_id, text }`):

1. Check for both affirmative obligations and carve-outs/exceptions ("except", "unless", "notwithstanding", "shall not", "may disclose to").
2. Choose `"entailed"` only if one or more spans explicitly establish the hypothesis; choose `"contradicted"` only if one or more spans explicitly negate or conflict with the hypothesis; otherwise choose `"not_mentioned"`.
3. Populate `evidence_spans` with the exact integer `span_id` values from `candidateSpansJson` supporting your verdict, or `[]` when `label` is `"not_mentioned"`.
4. Provide a one-sentence factual `rationale` quoting the operative wording.
