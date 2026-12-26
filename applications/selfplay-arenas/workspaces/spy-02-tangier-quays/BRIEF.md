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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-02-tangier-quays --workspace .
```
