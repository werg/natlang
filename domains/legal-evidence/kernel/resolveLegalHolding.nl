---
description: Resolve a case-law holding selection or legal-precedent alignment question by matching legal rule, procedural posture, jurisdictional scope, and court reasoning strictly to the excerpt.
args:
  caseContext: string
  candidateHoldings: string[]
returns: { selectedIndex: number; selectedHolding: string; legalRuleMatch: string; rejectedDistractorReasons: string[] }
---
Analyze `caseContext` and evaluate every candidate in `candidateHoldings` to select the exact holding that fits the `<HOLDING>` parenthetical or precedent question:

1. **Analyze the citation signal & context:** Check the introductory signal (`See`, `See, e.g.`, `Cf.`, `But see`, `Contra`, `Accord`, `Id.`) and the legal proposition immediately preceding or following the citation. `See` / `Accord` supports the stated proposition; `Cf.` supports an analogous proposition; `But see` / `Contra` directly opposes it.
2. **Match legal domain, statute, and procedural posture:** Match the exact statute/constitutional provision, standard of review, jurisdictional vs claim-processing rule, or factual predicate mentioned in `caseContext`.
3. **Eliminate distractors (`rejectedDistractorReasons`):** Reject candidates that share surface keywords (e.g. "venue", "privacy", "30-day limit") but state the opposite legal rule, cite a different statute/jurisdiction, or address a different procedural question.
4. Return the 0-based `selectedIndex`, exact `selectedHolding`, concise `legalRuleMatch`, and brief rejection reasons for the other candidates.
