---
description: Audit worker_directives.json and ctx.delegate calls for strict <360-char conciseness, exact option-token alignment, specialist intel signal coverage, and compact evidence objects.
args:
  currentDirectivesJson: string
  delegateCallSitesExcerpt: string
  directiveDiagnostics: string
returns: "{ allDirectivesValid: boolean; tokenMismatches: string[]; missingIntelTriggers: string[]; refinedDirectives: Record<string, string> }"
readout: json
---
Audit `currentDirectivesJson`, `delegateCallSitesExcerpt`, and `directiveDiagnostics`:

1. Verify every worker role directive is strictly under 360 characters (target 160–320 chars), uses crisp `if`/`when` conditional rules reacting to both compact `evidence` keys and specialist intel cues (`hazard_imminent`, `pivot_soon`, `leader_gap`, `spam_risk`, `opportunity_tag`), and matches the exact `optionTokens` passed to `ctx.delegate(...)`.
2. Flag any bloated, vague, or mismatched rules (`tokenMismatches`, `missingIntelTriggers`) and emit tightened `refinedDirectives`.
