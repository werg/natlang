---
description: Determine whether a promise is active.
args:
  terms: string
  history: string[]
returns: '"open" | "conditional" | "settled" | "declined" | "unknown"'
readout: decision
---
Read terms and history in order. Identify assent, conditions and later fulfilment by the obligated party. When assent is missing, choose unknown unless a refusal is established.
