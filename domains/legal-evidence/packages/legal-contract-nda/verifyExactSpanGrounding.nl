---
description: Verify that every cited span index or verbatim excerpt directly supports its assigned legal verdict without missing decisive spans or padding irrelevant ones.
args:
  verdictsJson: string
  indexedSpansOrContract: string
returns: { grounded: boolean; spanCorrections: string[]; missingDecisiveSpans: string[]; superfluousSpansToDrop: string[] }
---
Audit `verdictsJson` strictly against `indexedSpansOrContract`:

1. **Existence & verbatim fidelity (`spanCorrections`):** Confirm every span ID is an exact integer key present in `spans.json` and every verbatim excerpt matches `contract.txt` character-for-character.
2. **Sufficiency & minimality (`missingDecisiveSpans`, `superfluousSpansToDrop`):** Ensure `entailed`/`contradicted` verdicts cite the decisive operative span(s) (including key carve-out spans when needed), `not_mentioned`/`absent` verdicts have empty evidence `[]`, and irrelevant preamble spans are dropped.
3. **Overall decision (`grounded`):** Return `true` only when every single entry passes exact grounding and minimality checks.
