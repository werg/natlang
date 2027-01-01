---
description: Evaluate scientific/biomedical claim directionality, negation, perturbation polarity (knockout vs overexpression), numeric quantifiers, and study scope against candidate sentences.
args:
  claimsAndCandidateSentences: string
returns: { evaluations: { claimId: string; directionalityMatch: 'aligned' | 'inverted' | 'null_result' | 'unaddressed'; keyQualifiers: string[]; provisionalLabel: string }[] }
---
Evaluate every claim in `claimsAndCandidateSentences` from first principles:

1. **Directionality & perturbation polarity (`directionalityMatch`):** Check subject->object direction, activation vs inhibition, overexpression vs knockout/deletion, and whether the study found a positive effect, opposite effect, or null/no-difference result.
2. **Quantifiers & scope (`keyQualifiers`):** Audit exact numbers, thresholds, exclusives (`only`, `exclusively`, `required`), species/cell-line vs human population, and background hypothesis vs actual experimental result.
3. **Provisional verdict (`provisionalLabel`):** Map aligned experimental evidence -> `SUPPORT`, inverted/null/contradicted numeric findings -> `CONTRADICT`, and unaddressed/background-only text -> `NOT_ENOUGH_INFO`.
