# Clinical Telemetry Wormstorm (cyb-04-wormstorm-hospital)

- **Engine Family**: Cyber Grid Wars (`cyber-grid-wars` · Asymmetric Network Attack/Defense & Incident Response)
- **Your Faction**: **MedNet Crisis IR** (`blue_ir`) — *Triage-focused responders balancing uptime against aggressive quarantine.*
- **Rivals**: CryptPulse Gang (red_blitz: Relentless worm operators exploiting flat legacy networks.)
- **Objective**: Blue: Isolate outbreak zones fast, purge worms, and patch flat segments. Red: Maximize rapid worm spread and ransom leverage before containment.
- **Match Length**: 18 ticks
- **Specialist Worker Roles**: soc_lead, exploit_dev, netops

## World Lore
A dense legacy hospital network with unpatched flat segments is struck by a virulent worm outbreak threatening diagnostic systems and patient records.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-04-wormstorm-hospital --workspace .
```
