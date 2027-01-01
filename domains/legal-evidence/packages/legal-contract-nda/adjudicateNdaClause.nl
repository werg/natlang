---
description: Adjudicate whether an NDA or contract text entails, contradicts, or does not mention a specific legal hypothesis, grounded in exact numbered span IDs.
args:
  hypothesisId: string
  hypothesisText: string
  numberedCandidateSpans: string
returns: { hypothesis_id: string; label: "entailed" | "contradicted" | "not_mentioned"; spans: number[]; rationale: string }
---
Adjudicate `hypothesisText` (`hypothesisId`) strictly against `numberedCandidateSpans`:

1. **Inspect exact legal scope:** Check obligations, permissions, prohibitions, explicit carve-outs ("except", "unless", "notwithstanding", "shall not apply to"), party direction (disclosing vs receiving party; mutual vs unilateral), and survival/duration terms.
2. **Apply strict three-way criteria:**
   - `"entailed"` ONLY when one or more spans explicitly establish the hypothesis (not merely implied by general confidentiality boilerplate).
   - `"contradicted"` ONLY when one or more spans explicitly negate, prohibit, or state a rule incompatible with the hypothesis.
   - `"not_mentioned"` when the contract is silent on the specific right, restriction, or carve-out — do not infer prohibitions or permissions from silence.
3. **Exact span citations:** For `"entailed"` or `"contradicted"`, list ONLY minimal exact integer `span_id` values from `numberedCandidateSpans` (sorted ascending). For `"not_mentioned"`, return `spans: []`.
4. State the exact clause reasoning concisely in `rationale`.
