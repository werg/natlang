# Geneva Ledgers (spy-03-geneva-ledgers)

- **Engine Family**: Syndicate Espionage (`syndicate-espionage` · Covert Networks & Information Warfare)
- **Your Faction**: **Shadow Directorate** (`shadow_directorate`) — *Cold, methodical state intelligence apparatus specializing in dossier extraction and disciplined surveillance.*
- **Rivals**: Velvet Ring (balanced: Aristocratic salon network excelling at turning informants, blackmail, and recruiting double agents.); Iron Bureau (counterspy: Ruthless counter-espionage directorate built to hunt rival agents, burn covers, and hijack enemy dead-drops.); Ghost Brokers (disinfo: Stateless deniable cutouts mastering dead-drop smuggling, forged disinformation, and vanishing before crackdowns.)
- **Objective**: Extract high-value financial and diplomatic dossiers cleanly while managing tight security heat and high-value informants.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: handler, field_agent, counterintel

## World Lore
Numbered accounts and diplomatic pouches sit behind razor-tight Swiss security. Every bank vault and chancery yields top-tier dossiers, but loud raids trigger swift financial crackdowns.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-03-geneva-ledgers --workspace .
```
