# Bucharest Blackout (spy-09-bucharest-blackout)

- **Engine Family**: Syndicate Espionage (`syndicate-espionage` · Covert Networks & Information Warfare)
- **Your Faction**: **Ghost Brokers** (`ghost_brokers`) — *Stateless deniable cutouts mastering dead-drop smuggling, forged disinformation, and vanishing before crackdowns.*
- **Rivals**: Shadow Directorate (balanced: Cold, methodical state intelligence apparatus specializing in dossier extraction and disciplined surveillance.); Iron Bureau (counterspy: Ruthless counter-espionage directorate built to hunt rival agents, burn covers, and hijack enemy dead-drops.); Velvet Ring (disinfo: Aristocratic salon network excelling at turning informants, blackmail, and recruiting double agents.)
- **Objective**: Operate with surgical stealth under extreme police-state crackdowns while framing rivals to trigger state sweeps against them.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: handler, field_agent, counterintel

## World Lore
Curfew sirens echo through darkened boulevards under martial law. The crackdown threshold is razor thin—any agency that leaves sloppy trails gets swept off the board.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-09-bucharest-blackout --workspace .
```
