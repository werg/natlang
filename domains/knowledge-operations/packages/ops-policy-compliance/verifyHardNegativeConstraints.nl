---
description: Audit a drafted response against every explicit positive and negative constraint (forbidden words/characters, exact counts, formatting, structure, and policy rules) before emission.
args:
  constraintsChecklist: string
  draftResponse: string
  programmaticCheckResults: string
returns: { allConstraintsSatisfied: boolean; violatedConstraints: string[]; minimalTargetedEdits: string[] }
---
Audit `draftResponse` and `programmaticCheckResults` against `constraintsChecklist`:

1. Check EVERY hard negative constraint (forbidden words/substrings/characters, banned markdown/preamble, banned symbols) and EVERY exact structural/count constraint (word/sentence/paragraph/bullet counts, required exact phrases, valid JSON/schema).
2. If any constraint fails, specify the exact minimal surgical edits (`minimalTargetedEdits`) that fix the violation without breaking any other already-passing constraint.
