# Grand Alchemists' Bazaar (mkt-04-alchemists-bazaar)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **Azoth Syndicate** (`azoth_order`) — *Monopolist*
- **Rivals**: Saffron Silk House (arbitrage: Silk Syndicate); Nightmarket Barons (smuggler: Smuggler Baron); Prism Exchange (balanced: Charter Banker); Verdigris Factors (balanced: Arbitrageur)
- **Objective**: Master rumor-driven volatility across all 8 commodities against four rival houses to top net worth and market influence.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Five cutthroat merchant houses crowd eleven free cities of the Alchemical League. Whispered rumors of transmutation and plague send elixir and relic prices swinging wildly.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-04-alchemists-bazaar --workspace .
```
