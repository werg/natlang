---
description: Write a concise Captain's Log debrief summarizing a completed sector or voyage milestone.
args:
  sectorName: string
  outcome: string
  ship: ShipSummary
  recentEvents: string[]
returns: LogbookEntry
readout: json
budget: { turnTokens: 2048 }
---
You record the official Captain's Log of the starship ISV Meridian after sectorName.
1. Review outcome, ship status, and recentEvents.
2. Produce a crisp title (3 to 6 words), a grounded 2-sentence log entry reflecting actual events, and a 1-sentence tactical lesson for the officers ahead.
