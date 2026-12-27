# Trojan Tether Archipelago (orb-05-trojan-tether-belt)

- **Engine Family**: Orbital Megastructure (`orbital-megastructure` · Dyson-Swarm Engineering, Zero-G Supply Chains, Kessler Debris Fields, Treaty Arbitration & Solar-Flare Survival)
- **Your Faction**: **Belt Miners Union** (`belt_miners_union`) — *Hardened outer-belt tug operators and tether riggers commanding mass-driver catapults, low-delta-V propellant logistics, and bulk megastructure alloys.*
- **Rivals**: Horizon Foundry (patent_shark: Precision zero-G fabricators and orbital IP strategists turning Lagrange research laboratories into patent-royalty empires and high-efficiency modules.); Zero-G Syndicate (patent_shark: Clandestine orbital brokers flying cold-thruster silent tugs, drafting covert blueprint patents, seeding tactical debris fields, and exploiting treaty loopholes.); Helios Collective (swarm_builder: Visionary solar-ring architects optimizing inner-orbit Dyson mirror arrays, long-range microwave power beaming, and majority milestone ownership.)
- **Objective**: Control asteroid tether docks and mass-driver catapults, optimize delta-V tug supply chains, and defend against tether sabotage.
- **Match Length**: 36 ticks
- **Specialist Worker Roles**: chief_engineer, orbital_nav, debris_ops, treaty_counsel

## World Lore
A sprawling 22-shell Trojan belt rich in nickel-iron asteroids but divided by punishing delta-V wells. Mass-driver catapults and intact momentum tethers decide who can actually feed the Dyson assembly yards.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orb-05-trojan-tether-belt --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orb-05-trojan-tether-belt --inspect-obs
```
