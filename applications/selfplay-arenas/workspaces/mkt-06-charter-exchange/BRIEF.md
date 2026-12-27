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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-06-charter-exchange --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-06-charter-exchange --inspect-obs
```
