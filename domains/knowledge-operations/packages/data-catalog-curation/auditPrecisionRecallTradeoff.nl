---
description: Audit a batch of entity-matching predictions for false-positive variant conflation, false-negative lexical misses, class balance sanity, and 100% ID coverage.
args:
  totalPairs: number
  predictionStatsAndBorderlineSamples: string
returns: { auditPassed: boolean; suspiciousPairsToRevisit: string[]; summaryNotes: string }
---
Audit `predictionStatsAndBorderlineSamples` across `totalPairs`:

1. Check that every input pair ID has an explicit boolean/integer label with zero missing or duplicate entries.
2. Flag systematic precision traps (matching accessories to main products or different capacities/pack-counts) and recall traps (rejecting exact MPN matches due to minor title formatting differences).
3. Return `auditPassed: true` only when coverage is 100% and borderline decisions hold up on inspection.
