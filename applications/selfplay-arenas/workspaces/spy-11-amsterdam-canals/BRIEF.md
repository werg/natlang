# Amsterdam Canals (spy-11-amsterdam-canals)

- **Engine Family**: Syndicate Espionage (`syndicate-espionage` · Covert Networks & Information Warfare)
- **Your Faction**: **Shadow Directorate** (`shadow_directorate`) — *Cold, methodical state intelligence apparatus specializing in dossier extraction and disciplined surveillance.*
- **Rivals**: Iron Bureau (counterspy: Ruthless counter-espionage directorate built to hunt rival agents, burn covers, and hijack enemy dead-drops.); Ghost Brokers (disinfo: Stateless deniable cutouts mastering dead-drop smuggling, forged disinformation, and vanishing before crackdowns.)
- **Objective**: Outscore rival networks cleanly across a compact 10-district canal city.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: handler, field_agent, counterintel

## World Lore
Compact canal rings link merchant banks, harbor warehouses, and diplomatic townhouses. Designed for crisp, fast validation of surveillance, dead-drops, and heat discipline.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-11-amsterdam-canals --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-11-amsterdam-canals --inspect-obs
```
