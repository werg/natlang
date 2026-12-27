# Tangier Quays (spy-02-tangier-quays)

- **Engine Family**: Syndicate Espionage (`syndicate-espionage` · Covert Networks & Information Warfare)
- **Your Faction**: **Ghost Brokers** (`ghost_brokers`) — *Stateless deniable cutouts mastering dead-drop smuggling, forged disinformation, and vanishing before crackdowns.*
- **Rivals**: Velvet Ring (balanced: Aristocratic salon network excelling at turning informants, blackmail, and recruiting double agents.); Iron Bureau (counterspy: Ruthless counter-espionage directorate built to hunt rival agents, burn covers, and hijack enemy dead-drops.)
- **Objective**: Dominate dead-drop smuggling routes and genuine dossier extraction while turning waterfront informants and dodging forged decoys.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: handler, field_agent, counterintel

## World Lore
An international free-port of salt-stained docks, smugglers, and forged passports. Security is lax until a syndicate gets greedy—and half the dossiers on the waterfront are fakes.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-02-tangier-quays --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-02-tangier-quays --inspect-obs
```
