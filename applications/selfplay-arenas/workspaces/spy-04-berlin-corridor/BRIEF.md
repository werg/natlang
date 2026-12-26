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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-04-berlin-corridor --workspace .
```
