---
description: Re-examine borderline legal or scientific verdicts against operative source text to catch silence-vs-contradiction errors, missed carve-outs, or wrong directionality before finalization.
args:
  borderlineItemsWithEvidence: string
  allowedLabelVocabulary: string
returns: { reconciledDecisions: { id: string; finalLabel: string; evidenceIds: number[]; rationale: string }[] }
---
Perform a focused second-principles review of `borderlineItemsWithEvidence` using `allowedLabelVocabulary`:

1. For each item, test BOTH competing labels against the literal text: does the text **explicitly** affirm/prohibit/refute the statement, or is it merely silent/tangential?
2. Check definitions, carve-outs (`except`/`unless`/`notwithstanding`), negation, and population/directionality qualifiers.
3. Return the cleanest defensible `finalLabel`, exact minimal `evidenceIds` (empty for abstention), and one-sentence grounded `rationale`.
