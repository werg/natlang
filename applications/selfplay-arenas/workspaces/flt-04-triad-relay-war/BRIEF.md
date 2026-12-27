# Triad Relay War (flt-04-triad-relay-war)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Kestrel Directorate** (`kestrel`) — *Opportunistic diplomats seeking coalition intel pacts against the strongest rival.*
- **Rivals**: Orion Vanguard (carrier_doctrine: Heavy capital fleet anchored by a fleet carrier and armored cruiser escorts.); Zephyr Marauders (ew_ambush: Mobile electronic-warfare raiders jamming central relays and ambushing isolated ships.)
- **Objective**: Leverage coalition intelligence sharing, contest the three central Sensor Relays, and outscore both rival factions.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Three orbital powers converge on a triangular ring of deep-space sensor relays guarding the Triad Gravity Singularity. Coalition pacts grant shared radar coverage—until someone turns their guns on an ally.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-04-triad-relay-war --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-04-triad-relay-war --inspect-obs
```
