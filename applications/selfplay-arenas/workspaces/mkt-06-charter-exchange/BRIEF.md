# Imperial Charter Exchange (mkt-06-charter-exchange)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **Imperial Charter Bank** (`charter_crown`) — *Charter Banker*
- **Rivals**: East Loom Syndicate (monopolist: Silk Syndicate); Old Mint Arbitrage (arbitrage: Arbitrageur); Spiceport Smugglers (smuggler: Smuggler Baron)
- **Objective**: Dominate futures contract fulfillment (1.7x weight) while running tight, escorted supply loops with zero defaults.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
The Imperial Commissariat pays princely bonuses for guaranteed futures deliveries of iron, grain, silk, and glass across nine provincial capitals. Defaults destroy guild standing.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-06-charter-exchange --workspace .
```
