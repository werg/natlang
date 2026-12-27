# Istanbul Bazaar (spy-05-istanbul-bazaar)

- **Engine Family**: Syndicate Espionage (`syndicate-espionage` · Covert Networks & Information Warfare)
- **Your Faction**: **Velvet Ring** (`velvet_ring`) — *Aristocratic salon network excelling at turning informants, blackmail, and recruiting double agents.*
- **Rivals**: Shadow Directorate (ghost: Cold, methodical state intelligence apparatus specializing in dossier extraction and disciplined surveillance.); Ghost Brokers (disinfo: Stateless deniable cutouts mastering dead-drop smuggling, forged disinformation, and vanishing before crackdowns.)
- **Objective**: Build a dominant informant web and cipher network while protecting operatives from double-agent subversion.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: handler, field_agent, counterintel

## World Lore
Every tea house along the Bosphorus trades whispers for gold. Informants flip overnight, cipher clerks sell copies twice, and dead-drops vanish before dawn.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-05-istanbul-bazaar --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-05-istanbul-bazaar --inspect-obs
```
