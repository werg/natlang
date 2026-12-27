# Helios Crown Dyson Ring (orb-01-helios-crown)

- **Engine Family**: Orbital Megastructure (`orbital-megastructure` · Dyson-Swarm Engineering, Zero-G Supply Chains, Kessler Debris Fields, Treaty Arbitration & Solar-Flare Survival)
- **Your Faction**: **Helios Collective** (`helios_collective`) — *Visionary solar-ring architects optimizing inner-orbit Dyson mirror arrays, long-range microwave power beaming, and majority milestone ownership.*
- **Rivals**: Belt Miners Union (belt_logistics: Hardened outer-belt tug operators and tether riggers commanding mass-driver catapults, low-delta-V propellant logistics, and bulk megastructure alloys.); Aegis Directorate (balanced: Orbital security marshals and Kessler sweepers who enforce Orbital Council treaties, harden Faraday CME shields, and profit from stewardship restitution.)
- **Objective**: Assemble the 4-phase Helios Crown megastructure, secure majority ownership shares and patents, and prevent a Kessler lock-in.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: chief_engineer, orbital_nav, debris_ops, treaty_counsel

## World Lore
A blazing inner-system orbital scaffold around a G-type star. Solar collector yields are huge, but uncoordinated launches quickly foul Low Orbit while rhythmic coronal mass ejections scour unhardened mirrors.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orb-01-helios-crown --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orb-01-helios-crown --inspect-obs
```
