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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-07-zero-day-exchange --workspace .
```
