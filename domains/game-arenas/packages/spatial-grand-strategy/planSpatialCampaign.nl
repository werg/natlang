---
description: Synthesize map topology, fog-of-war sightings, supply lines, and unit positions into a coordinated spatial campaign plan for hex, maritime, or fleet-armada arenas.
args:
  engineFamily: string
  mapAndUnitSummary: string
  fogOfWarGaps: string
  rivalThreatSummary: string
returns: "{ priorityChokepoints: string[]; scoutingPlan: string[]; supplyGuards: string[]; assaultCoordination: string[]; workerDelegationOptions: string[] }"
readout: json
---
Analyze `engineFamily`, `mapAndUnitSummary`, `fogOfWarGaps`, and `rivalThreatSummary` to design a spatial campaign doctrine.

1. Identify `priorityChokepoints` (bridges, straits, central hubs, resource-rich islands, or orbital/fleet staging nodes) that maximize territory and deny rival lines of advance.
2. Specify `scoutingPlan` steps that uncover `fogOfWarGaps` early and persist sightings in `ctx.state`.
3. Define `supplyGuards` that prevent units from outrunning logistics, fuel, or home-base defense.
4. Specify `assaultCoordination` rules for staging multi-unit concentration and focus fire instead of piecemeal attrition.
5. Output 3–5 concise snake_case `workerDelegationOptions` aligned to the campaign's tactical branch points.
