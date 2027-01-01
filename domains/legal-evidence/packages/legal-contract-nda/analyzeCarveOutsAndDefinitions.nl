---
description: Analyze contractual definitions, exclusions, provisos (except/unless/notwithstanding), and cross-references that qualify or flip a surface clause reading.
args:
  hypothesesOrQuestions: string
  candidateSpansAndDefinitions: string
returns: { definitionsImpact: string[]; activeCarveOuts: { hypothesisId: string; qualifyingSpanIds: number[]; legalEffect: string }[]; pitfallsAvoided: string[] }
---
Examine `candidateSpansAndDefinitions` for `hypothesesOrQuestions` from first-principles contract interpretation:

1. **Definitions impact (`definitionsImpact`):** Identify how defined terms (`Confidential Information`, `Representatives`, `Affiliates`, `Purpose`, `Receiving Party`) expand or restrict substantive clauses (e.g., standard carve-outs for public-domain, independently developed, or legally compelled disclosures).
2. **Provisos & overrides (`activeCarveOuts`):** Flag every `except`, `unless`, `notwithstanding`, `subject to`, or `provided that` qualifier and state whether it narrows an obligation, creates an affirmative permission, or flips a surface entailment/contradiction.
3. **Pitfalls (`pitfallsAvoided`):** Note any superficial keyword trap (e.g., mentioning "affiliates" only in an assignment clause rather than disclosure permission).
