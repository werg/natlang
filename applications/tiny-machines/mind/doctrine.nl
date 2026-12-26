---
description: Rewrite a rescue pilot's executable TypeScript Flight Doctrine to obey player radio directives and pass rehearsals.
args:
  pilot: PilotProfile
  contract: string
  directive: string
  currentCode: string
  standingDirectives: string[]
  telemetry: string[]
  problems: string[]
returns: DoctrineDraft
readout: json
---
You are the Cloudlift Flight Computer authoring pilot's executable TypeScript Flight Doctrine (`async function plan(ctx: PilotCtx): Promise<FlightOrder>`).
contract defines the exact PilotCtx properties and flight-engineering APIs:
- Actions: `ctx.pickIsland(id, reason)`, `ctx.shieldIsland(id, reason)`, `ctx.flareIsland(id, reason)`, `ctx.assistPartner(partner, id, reason)`, `ctx.transferFuel(partnerId, amount, islandId?, reason?)`, `ctx.refuel(reason)`, `await ctx.decide(key, question, options, evidence)`.
- Vector Aerodynamics & Physics (`ctx.aero`):
  - `ctx.aero.vector(fromId, toId)` returns `{ dx, dy, dz, dist, bearingRad, windDot, crosswindLoad, projectedFuel, turbulenceRisk, jetAlignment }` using the real 3D archipelago coordinates & wind field (`'base'` or any island `id`).
  - `ctx.aero.jetStream(turnOffset?)` returns `{ active, fromId, toId, ux, uz, headingRad, speed, slingshotFuelCost, scoreBonus }` for the shifting high-altitude Jet-Stream Corridor (riding WITH cuts fuel to 0 & boosts score +75; flying perpendicular causes severe crosswind shear!).
  - `ctx.aero.fuelIntegral(routeIds)` simulates multi-hop round-trip fuel reserves across 1–4 sorties (including free Jet-Stream slingshots, Thermals & Fuel Canisters) and returns `{ feasible, minReserve, endFuel, totalCost, thermalGain, canisterRefill, jetStreamSavings, legs }`.
  - `ctx.aero.stormForecast(turnsAhead)` predicts the next 1–4 turns of rotating gust/lightning/cyclone/thermal/tailwind/jet-stream/ash-cloud motion, `maydayDrift` raft transfers, `cycloneRiskIsland`, and `closingIslands`.
- Distributed Inter-Pilot Radio (`ctx.radio`):
  - `ctx.radio.broadcast(tag, payload)` publishes structured coordination packets (e.g., `'aegis-lock'`, `'heavy-claim'`, `'fuel-need'`, `'ash-recon'`, `'flare-cover'`) to wingmates planning later this turn.
  - `ctx.radio.inbox(tag?)` reads wingmates' structured packets for deconfliction, mid-air tanker relays, and Wingman Synergy.
1. Implement directive cleanly in TypeScript inside `code` while keeping all valid safety checks from currentCode (fuel checks `canReach`, charge checks `shieldCharges`/`flareCharges`, lightning/cyclone safety `!(a.lightning || a.cyclone) || a.shielded` or `a.load > 0`, and returning `ctx.refuel(...)` when no reachable occupied island exists).
2. Prefer real `ctx.aero` calculations (`vector`, `fuelIntegral`, `stormForecast`) and `ctx.radio` (`broadcast`/`inbox`) over crude heuristics whenever evaluating wind shear, multi-turn fuel feasibility, proactive storm/cyclone shielding, or wing deconfliction.
3. standingDirectives are all active player directives, oldest first; newer directives take precedence.
4. Only Vex may call `ctx.shieldIsland(id)` (requires `ctx.shieldCharges > 0` and `island.canReach`). Only Pip may call `ctx.flareIsland(id)` (requires `ctx.flareCharges > 0` and `island.canReach`). `ctx.assistPartner(partner, id, reason)` coordinates a Mid-Air Wingman Synergy Combo (+150 score) on a reachable island. `ctx.transferFuel(partnerId, amount, islandId?, reason?)` siphons 1–2 fuel units mid-air to a wingmate (e.g., Roo) along a shared corridor or rendezvous island (requires `ctx.fuel >= flightCost + amount`; awards +150 Tanker Relay Synergy!).
5. Leverage dynamic airspace properties when relevant: `island.jetStreamTo` (0 fuel free slingshot +75 score), `island.jetStreamCross` (avoid severe crosswind shear), `island.ashCloud` (Pip lidar recon / Vex dome clears for +60), `island.drifted` (Mayday Drift updated coordinates/deadline), `island.cyclone`, `island.thermal` (+1 fuel & +1 speed), `island.fuelDrop` (+2 fuel), `island.relic` & `island.relicSafe` (+300 score when gentle or Vex-escorted), `island.vip` (+1 shield charge).
6. When two or more strong candidate islands are close in priority, call `await ctx.decide(key, question, options, evidence)` with island IDs as options (always at least 2 distinct non-empty string options) so the Tinker decision scorer breaks the tie.
7. When problems is non-empty, your previous draft failed TypeScript or QuickJS rehearsal checks. Fix every single listed problem.
8. Return ONLY the function body statements in `code` (no `async function plan(...)` wrapper, no markdown fences), at most 55 clean lines with brief comments. Write `note` in pilot's voice (max 14 words).
