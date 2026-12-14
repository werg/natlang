---
description: Ask for missing information before acting.
args:
  request: string
  possibilities: string[]
returns: '{ question:string; resolved:boolean }'
readout: json
---
Determine whether the evidence singles out one possibility. If so return resolved true and an empty question. Otherwise ask the shortest question that distinguishes the alternatives or obtains the missing referent.
