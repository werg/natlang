# Carrington Furnace Flare-Star (orb-04-carrington-furnace)

- **Engine Family**: Orbital Megastructure (`orbital-megastructure` · Dyson-Swarm Engineering, Zero-G Supply Chains, Kessler Debris Fields, Treaty Arbitration & Solar-Flare Survival)
- **Your Faction**: **Helios Collective** (`helios_collective`) — *Visionary solar-ring architects optimizing inner-orbit Dyson mirror arrays, long-range microwave power beaming, and majority milestone ownership.*
- **Rivals**: Aegis Directorate (balanced: Orbital security marshals and Kessler sweepers who enforce Orbital Council treaties, harden Faraday CME shields, and profit from stewardship restitution.); Horizon Foundry (patent_shark: Precision zero-G fabricators and orbital IP strategists turning Lagrange research laboratories into patent-royalty empires and high-efficiency modules.)
- **Objective**: Shield inner collectors against relentless CME flares, shelter critical tugs in radiation vaults, and finish the Dyson crown.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: chief_engineer, orbital_nav, debris_ops, treaty_counsel

## World Lore
Orbiting a violent red-dwarf flare star, every six cycles bring blistering Carrington-class CMEs. Only consortia that master Faraday hardening, radiation vaults, and precision beamed power survive intact.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orb-04-carrington-furnace --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orb-04-carrington-furnace --inspect-obs
```
