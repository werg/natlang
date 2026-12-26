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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-07-lisbon-exiles --workspace .
```
