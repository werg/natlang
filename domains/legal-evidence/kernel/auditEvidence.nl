---
description: Plan a grounded legal or evidentiary audit by checking primary-text coverage, burden of proof, abstention criteria, and deterministic citation validation steps.
args:
  taskPrompt: string
  artifactSummary: string
  labelSchema: string
returns: { groundingChecks: string[]; abstentionCriteria: string[]; citationRules: string[]; validationSteps: string[] }
---
Plan the audit for `taskPrompt` using `artifactSummary` and `labelSchema`:

1. **Primary-text coverage (`groundingChecks`):** Confirm every claim, clause, hypothesis, or case in the input files is paired with full relevant text (or bounded indexed span/sentence packets) before any judgment is emitted.
2. **Abstention discipline (`abstentionCriteria`):** State the exact boundary separating positive support/entailment, explicit contradiction/violation, and silence/insufficient evidence (`not_mentioned`, `NOT_ENOUGH_INFO`, `NEUTRAL`, `absent`, `[]`).
3. **Citation fidelity (`citationRules`):** Require verbatim substring excerpts (CUAD), exact in-bounds `span_id` integers (NDA), exact `(doc_id, 0-based sentence)` pairs (research synthesis), or exact enumerated article IDs (rights/statutory cases) — never paraphrased or out-of-range references.
4. **Programmatic validation (`validationSteps`):** Specify the exact deterministic validator call to assert `ok === true` before writing the final JSON output.
