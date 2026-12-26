# Prague Archives (spy-06-prague-archives)

- **Engine Family**: Syndicate Espionage (`syndicate-espionage` · Covert Networks & Information Warfare)
- **Your Faction**: **Shadow Directorate** (`shadow_directorate`) — *Cold, methodical state intelligence apparatus specializing in dossier extraction and disciplined surveillance.*
- **Rivals**: Iron Bureau (counterspy: Ruthless counter-espionage directorate built to hunt rival agents, burn covers, and hijack enemy dead-drops.); Velvet Ring (ghost: Aristocratic salon network excelling at turning informants, blackmail, and recruiting double agents.); Ghost Brokers (disinfo: Stateless deniable cutouts mastering dead-drop smuggling, forged disinformation, and vanishing before crackdowns.)
- **Objective**: Extract high-tier archive dossiers through cipher houses while keeping heat under tight internal-security thresholds.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: handler, field_agent, counterintel

## World Lore
Vaulted state ministries hold decades of explosive cipher files. Agencies race to raid the central archives before internal security locks down the river bridges.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-06-prague-archives --workspace .
```
