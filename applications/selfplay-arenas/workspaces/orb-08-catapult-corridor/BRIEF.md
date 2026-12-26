# Catapult Corridor Mega-Network (orb-08-catapult-corridor)

- **Engine Family**: Orbital Megastructure (`orbital-megastructure` · Dyson-Swarm Engineering, Zero-G Supply Chains, Kessler Debris Fields, Treaty Arbitration & Solar-Flare Survival)
- **Your Faction**: **Belt Miners Union** (`belt_miners_union`) — *Hardened outer-belt tug operators and tether riggers commanding mass-driver catapults, low-delta-V propellant logistics, and bulk megastructure alloys.*
- **Rivals**: Helios Collective (swarm_builder: Visionary solar-ring architects optimizing inner-orbit Dyson mirror arrays, long-range microwave power beaming, and majority milestone ownership.); Aegis Directorate (balanced: Orbital security marshals and Kessler sweepers who enforce Orbital Council treaties, harden Faraday CME shields, and profit from stewardship restitution.); Horizon Foundry (patent_shark: Precision zero-G fabricators and orbital IP strategists turning Lagrange research laboratories into patent-royalty empires and high-efficiency modules.)
- **Objective**: Master a 24-shell delta-V network, exploit mass-driver catapult lanes, and lead megastructure assembly across all four phases.
- **Match Length**: 36 ticks
- **Specialist Worker Roles**: chief_engineer, orbital_nav, debris_ops, treaty_counsel

## World Lore
A vast 24-shell concentric system spanned by three electromagnetic mass-driver spines. Deep-space logistics, precise delta-V routing, and multi-shell power beaming govern who dominates the swarm.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orb-08-catapult-corridor --workspace .
```
