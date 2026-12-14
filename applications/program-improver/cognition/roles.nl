---
description: Identify the parties in an exchange.
args:
  report: string
  people: string[]
returns: '{ giver:number|null; receiver:number|null; bearer:number|null }'
readout: json
---
1. Use only what the report establishes. Distinguish the originator of a transfer, its intended recipient and any intermediary.
2. Return each person's zero-based position in people. Use null for an unknown or ambiguous role.
