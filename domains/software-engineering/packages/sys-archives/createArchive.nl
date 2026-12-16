---
description: Plan tar creation and verification using observed evidence.
args:
  source: string
  output: string
  excluded: string[]
  observations: string
returns: { nextSteps: string[]; findings: string[]; complete: boolean }
---

Call createArchive/plan.nl with all arguments and return its result. This is planning, not execution; do not invent effects.
