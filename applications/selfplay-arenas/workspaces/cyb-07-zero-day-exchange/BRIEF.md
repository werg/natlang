# Global Cloud Exchange Zero-Day (cyb-07-zero-day-exchange)

- **Engine Family**: Cyber Grid Wars (`cyber-grid-wars` · Asymmetric Network Attack/Defense & Incident Response)
- **Your Faction**: **CloudFabric Shield** (`blue_soc`) — *High-tempo cloud defender fighting multi-actor breaches across spine-leaf tiers.*
- **Rivals**: VelvetNeedle APT (red_stealth: Avoids direct fights while quietly planting deep tenant backdoors.); Obsidian Directorate (red_blitz: Aggressively evicts rival footholds and dominates core infrastructure.)
- **Objective**: Blue: Patch spine routers rapidly and trap intruders with decoys. Attackers: Outmaneuver both Blue and rival threat actors for data dominance.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: soc_lead, exploit_dev, netops

## World Lore
A 26-node spine-leaf cloud exchange reels from a freshly disclosed router vulnerability as a stealth APT and a rival state unit race for the same tenant data lakes.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-07-zero-day-exchange --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-07-zero-day-exchange --inspect-obs
```
