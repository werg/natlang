# Berlin Corridor (spy-04-berlin-corridor)

- **Engine Family**: Syndicate Espionage (`syndicate-espionage` · Covert Networks & Information Warfare)
- **Your Faction**: **Iron Bureau** (`iron_bureau`) — *Ruthless counter-espionage directorate built to hunt rival agents, burn covers, and hijack enemy dead-drops.*
- **Rivals**: Shadow Directorate (balanced: Cold, methodical state intelligence apparatus specializing in dossier extraction and disciplined surveillance.); Ghost Brokers (ghost: Stateless deniable cutouts mastering dead-drop smuggling, forged disinformation, and vanishing before crackdowns.); Velvet Ring (disinfo: Aristocratic salon network excelling at turning informants, blackmail, and recruiting double agents.)
- **Objective**: Outmaneuver relentless patrol sweeps, recruit double agents, burn rival covers, and smuggle transit dossiers safely across sectors.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: handler, field_agent, counterintel

## World Lore
A divided city laced with checkpoint rail yards, roving counter-intel patrols, and turned border guards. Double agents thrive in the fog between sectors.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-04-berlin-corridor --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-04-berlin-corridor --inspect-obs
```
