# Syndicate IP Gold-Rush Ring (orb-06-patent-syndicate-ring)

- **Engine Family**: Orbital Megastructure (`orbital-megastructure` · Dyson-Swarm Engineering, Zero-G Supply Chains, Kessler Debris Fields, Treaty Arbitration & Solar-Flare Survival)
- **Your Faction**: **Helios Collective** (`helios_collective`) — *Visionary solar-ring architects optimizing inner-orbit Dyson mirror arrays, long-range microwave power beaming, and majority milestone ownership.*
- **Rivals**: Belt Miners Union (belt_logistics: Hardened outer-belt tug operators and tether riggers commanding mass-driver catapults, low-delta-V propellant logistics, and bulk megastructure alloys.); Horizon Foundry (patent_shark: Precision zero-G fabricators and orbital IP strategists turning Lagrange research laboratories into patent-royalty empires and high-efficiency modules.); Aegis Directorate (balanced: Orbital security marshals and Kessler sweepers who enforce Orbital Council treaties, harden Faraday CME shields, and profit from stewardship restitution.); Zero-G Syndicate (patent_shark: Clandestine orbital brokers flying cold-thruster silent tugs, drafting covert blueprint patents, seeding tactical debris fields, and exploiting treaty loopholes.)
- **Objective**: Out-track rival silent tugs with optical radar, claim lucrative engineering patents, and out-deliver four competing consortia.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: chief_engineer, orbital_nav, debris_ops, treaty_counsel

## World Lore
All five Orbital Consortia converge on a hyper-competitive orbital shipyard. Silent cold-thruster tugs prowl blind spots while hidden blueprint drafts race to exclusive patent publication.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orb-06-patent-syndicate-ring --workspace .
```
