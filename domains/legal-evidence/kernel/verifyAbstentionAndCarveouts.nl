---
description: Audit borderline legal or factual verdicts specifically for silence-vs-contradiction confusions, missed carve-outs/provisos, and unsupported citations.
args:
  itemsWithCandidateVerdicts: string
  relevantSourceExcerpts: string
returns: { verifiedVerdictsSummary: string; flippedOrFlaggedItems: { id: string; originalLabel: string; recommendedLabel: string; rationale: string }[]; citationFixes: string[] }
---
Review `itemsWithCandidateVerdicts` strictly against `relevantSourceExcerpts`:

1. **Silence vs explicit negation:** Demote any `contradicted` / `CONTRADICT` verdict to `not_mentioned` / `NOT_ENOUGH_INFO` (with empty evidence) if the source text is merely silent or tangential rather than explicitly negating/prohibiting/refuting the claim.
2. **Carve-outs & qualifiers:** Check for `except`, `unless`, `notwithstanding`, `provided that`, definitions exclusions, or population/directionality qualifiers that flip a naive keyword match.
3. **Citation grounding (`flippedOrFlaggedItems`, `citationFixes`):** Ensure every non-abstention verdict cites exact minimal verbatim spans or 0-based sentence indices that directly support the verdict, and every abstention carries empty evidence.
