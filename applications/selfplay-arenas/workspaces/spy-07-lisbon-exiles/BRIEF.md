# Lisbon Exiles (spy-07-lisbon-exiles)

- **Engine Family**: Syndicate Espionage (`syndicate-espionage` · Covert Networks & Information Warfare)
- **Your Faction**: **Iron Bureau** (`iron_bureau`) — *Ruthless counter-espionage directorate built to hunt rival agents, burn covers, and hijack enemy dead-drops.*
- **Rivals**: Shadow Directorate (balanced: Cold, methodical state intelligence apparatus specializing in dossier extraction and disciplined surveillance.); Ghost Brokers (ghost: Stateless deniable cutouts mastering dead-drop smuggling, forged disinformation, and vanishing before crackdowns.)
- **Objective**: Survive close-quarters counter-espionage, burn rival cells before they burn yours, and extract coastal intelligence cleanly.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: handler, field_agent, counterintel

## World Lore
A tight coastal listening post crowded with refugees, attachés, and assassins. With only ten districts, rival operatives constantly cross paths and covers burn fast.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-07-lisbon-exiles --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-07-lisbon-exiles --inspect-obs
```
