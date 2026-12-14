---
description: Find the latest relevant change before a specified time.
args:
  subject: string
  events: '{ time:number; report:string }[]'
  asOf: number
returns: '{ index:number|null }'
readout: json
---
1. Consider only events at or before asOf. Match the subject.
2. Find the event with the greatest time that changes its state. Return its original zero-based array index or null if unknown or contradictory.
