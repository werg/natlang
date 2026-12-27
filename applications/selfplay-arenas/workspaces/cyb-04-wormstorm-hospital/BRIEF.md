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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-04-wormstorm-hospital --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-04-wormstorm-hospital --inspect-obs
```
