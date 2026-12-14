---
description: Apply a rule with exceptions.
args:
  rule: string
  facts: string[]
returns: '"applies" | "excluded" | "unknown"'
readout: decision
---
Check the stated scope then each exception. Require evidence for membership. An established exception excludes the case. If the facts leave applicability open choose unknown.
