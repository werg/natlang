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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-04-alchemists-bazaar --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-04-alchemists-bazaar --inspect-obs
```
