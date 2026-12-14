---
description: Identify the parties in an exchange.
args:
  report: string
  people: string[]
returns: '{ giver:string|null; receiver:string|null; bearer:string|null }'
readout: json
---
1. Use only what the report establishes. Distinguish the originator of a transfer, its intended recipient and any intermediary.
2. Copy each person's name exactly from people. Use null for an unknown or ambiguous role.
