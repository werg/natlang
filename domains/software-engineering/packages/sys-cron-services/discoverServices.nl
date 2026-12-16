---
description: Plan or summarize Linux service discovery from observed command evidence.
args:
  keyword: string
  observations: string
returns: { nextSteps: string[]; findings: string[]; complete: boolean }
---

Use discoverServices/plan.nl with keyword and observations. Return its nextSteps, findings, and complete fields. This is a planning/reporting function, not an execution tool; never claim an unobserved command ran.
