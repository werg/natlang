# Venice Masquerade (spy-12-venice-masquerade)

- **Engine Family**: Syndicate Espionage (`syndicate-espionage` · Covert Networks & Information Warfare)
- **Your Faction**: **Shadow Directorate** (`shadow_directorate`) — *Cold, methodical state intelligence apparatus specializing in dossier extraction and disciplined surveillance.*
- **Rivals**: Velvet Ring (ghost: Aristocratic salon network excelling at turning informants, blackmail, and recruiting double agents.); Iron Bureau (counterspy: Ruthless counter-espionage directorate built to hunt rival agents, burn covers, and hijack enemy dead-drops.); Ghost Brokers (disinfo: Stateless deniable cutouts mastering dead-drop smuggling, forged disinformation, and vanishing before crackdowns.)
- **Objective**: Master fog-of-war intelligence warfare in an unseen 15-district conclave—combining verified dossier extraction, dead-drop hijacks, informant networks, and counter-disinformation.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: handler, field_agent, counterintel

## World Lore
A masked diplomatic conclave across fifteen lagoon-linked districts. Narrow bridges funnel patrols, double agents hide behind gilded masks, and forged dossiers flood every palazzo.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-12-venice-masquerade --workspace .
```
