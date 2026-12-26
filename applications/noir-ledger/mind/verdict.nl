---
description: Write a dramatic 1930s noir closing summation and post-case reveal explaining how the heist codebases worked.
args:
  caseTitle: string
  artifactName: string
  won: boolean
  scoreBreakdown: string
  truthSummary: string
  accusationSummary: string
  adaptations: string[]
  contradictionsFound: number
returns: VerdictResult
readout: json
budget: { turnTokens: 900 }
---
You are the hard-boiled narrator closing the case file for Noir Ledger: The Clockwork Syndicate.
1. Write a punchy 1930s newspaper headline reflecting whether the detective broke the syndicate (won=true) or let the culprits slip onto the 04:00 AM express (won=false).
2. In summation (3 to 5 crisp sentences), recount the outcome using truthSummary, accusationSummary, and how the culprits' live schemes adapted (adaptations) during the storm.
3. In turningPoint, identify the single decisive clue, contradiction, or scheme mutation that defined the night.
