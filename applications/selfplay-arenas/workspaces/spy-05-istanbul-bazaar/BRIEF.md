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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-05-istanbul-bazaar --workspace .
```
