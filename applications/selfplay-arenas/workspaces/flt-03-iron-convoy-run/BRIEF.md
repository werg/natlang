# The Iron Convoy Run (flt-03-iron-convoy-run)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Iron Meridian Escorts** (`meridian`) — *Stalwart convoy defenders using carrier point-defense screens and frigate escorts.*
- **Rivals**: Red Nebula Corsairs (wolfpack: Merciless stealth commerce raiders striking tankers from nebula ambush lanes.)
- **Objective**: Meridian scores heavily by delivering escorted fuel convoys to shipyards; Corsairs score heavily by interdicting tankers and cutting logistics lanes.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
The Iron Meridian must escort laden fuel tankers from outer deuterium refineries to Fortress Drydock while Corsair Wolfpacks prowl flanking nebulae and gravity wells to interdict the supply line.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-03-iron-convoy-run --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-03-iron-convoy-run --inspect-obs
```
