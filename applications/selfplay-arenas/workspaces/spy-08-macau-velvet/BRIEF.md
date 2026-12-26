# Macau Velvet (spy-08-macau-velvet)

- **Engine Family**: Syndicate Espionage (`syndicate-espionage` · Covert Networks & Information Warfare)
- **Your Faction**: **Ghost Brokers** (`ghost_brokers`) — *Stateless deniable cutouts mastering dead-drop smuggling, forged disinformation, and vanishing before crackdowns.*
- **Rivals**: Velvet Ring (balanced: Aristocratic salon network excelling at turning informants, blackmail, and recruiting double agents.); Iron Bureau (counterspy: Ruthless counter-espionage directorate built to hunt rival agents, burn covers, and hijack enemy dead-drops.); Shadow Directorate (ghost: Cold, methodical state intelligence apparatus specializing in dossier extraction and disciplined surveillance.)
- **Objective**: Leverage deep covert funds, plant devastating disinformation traps, and control harbor dead-drop pipelines.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: handler, field_agent, counterintel

## World Lore
Neon casinos, triad banks, and harbor launches blur the line between intelligence agencies and crime syndicates. Forged ledgers and framing ops ruin reckless rivals.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-08-macau-velvet --workspace .
```
