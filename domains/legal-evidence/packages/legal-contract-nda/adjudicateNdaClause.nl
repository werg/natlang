---
description: Adjudicate a single NDA hypothesis against candidate contract spans and return a grounded verdict with exact span IDs.
args:
  clauseId: string
  hypothesis: string
  candidateSpansJson: string
returns: "{ clause_id: string; label: \"entailed\" | \"contradicted\" | \"not_mentioned\"; evidence_spans: number[]; rationale: string }"
---
Evaluate `hypothesis` for `clauseId` strictly against the text in `candidateSpansJson` (array of `{ span_id, text }`):

1. Check for both affirmative obligations, conditional permissions, and carve-outs/exceptions ("except", "unless", "notwithstanding", "shall not", "may disclose to", "solely for", "require its employees/agents to sign").
2. Choose `"entailed"` when one or more spans establish the hypothesis directly or by necessary legal presupposition (for example, a clause requiring the Receiving Party's employees, agents, or representatives to sign confidentiality agreements or observe confidentiality obligations entails that the Receiving Party may share Confidential Information with those recipients under that condition). Choose `"contradicted"` when one or more spans negate or conflict with the hypothesis (for example, defining Confidential Information to include unmarked or reasonably confidential information contradicts "All Confidential Information shall be expressly identified"). Otherwise choose `"not_mentioned"`.
3. Populate `evidence_spans` with all operative integer `span_id` values from `candidateSpansJson` supporting your verdict (including any lead-in obligation or definition span), or `[]` when `label` is `"not_mentioned"`.
4. Provide a one-sentence factual `rationale` quoting the operative wording.
