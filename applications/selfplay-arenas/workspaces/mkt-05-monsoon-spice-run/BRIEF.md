# The Monsoon Spice Run (mkt-05-monsoon-spice-run)

- **Engine Family**: Guild Markets (`guild-markets` · Economic Trade & Cartel Strategy)
- **Your Faction**: **East Monsoon Company** (`monsoon_co`) — *Arbitrageur*
- **Rivals**: Clove Spice Cartel (monopolist: Monopolist); Mist Cove Barons (smuggler: Smuggler Baron); Lotus Charter House (balanced: Charter Banker)
- **Objective**: Time caravan dispatches around severe monsoon blockades and stage warehouse reserves to capture storm-spike spreads.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: trader, caravan_master, broker

## World Lore
Twelve monsoon ports and river towns pulse with seasonal spice harvests. When cyclones slam the eastern straits, stockpiled inland warehouses command astronomical premiums.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-05-monsoon-spice-run --workspace .
```
