# Kessler Gauntlet Graveyard (orb-02-kessler-gauntlet)

- **Engine Family**: Orbital Megastructure (`orbital-megastructure` · Dyson-Swarm Engineering, Zero-G Supply Chains, Kessler Debris Fields, Treaty Arbitration & Solar-Flare Survival)
- **Your Faction**: **Aegis Directorate** (`aegis_directorate`) — *Orbital security marshals and Kessler sweepers who enforce Orbital Council treaties, harden Faraday CME shields, and profit from stewardship restitution.*
- **Rivals**: Helios Collective (swarm_builder: Visionary solar-ring architects optimizing inner-orbit Dyson mirror arrays, long-range microwave power beaming, and majority milestone ownership.); Belt Miners Union (belt_logistics: Hardened outer-belt tug operators and tether riggers commanding mass-driver catapults, low-delta-V propellant logistics, and bulk megastructure alloys.); Zero-G Syndicate (patent_shark: Clandestine orbital brokers flying cold-thruster silent tugs, drafting covert blueprint patents, seeding tactical debris fields, and exploiting treaty loopholes.)
- **Objective**: Contain cascading Kessler debris fields, levy pollution sanctions, and deliver megastructure modules through cleared transfer corridors.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: chief_engineer, orbital_nav, debris_ops, treaty_counsel

## World Lore
A century of abandoned launch stages left Low Orbit and L1–L5 choked with hypervelocity shrapnel teetering at cascade density. Consortia must clear orbital lanes or watch everyone’s Dyson mirrors shredded together.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orb-02-kessler-gauntlet --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orb-02-kessler-gauntlet --inspect-obs
```
