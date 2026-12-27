# Gulf Washout Corridor (rail-09-gulf-monsoon-freight)

- **Engine Family**: Rail Barons (`rail-barons` · Transcontinental Rail Networks, Auctions & Freight Logistics)
- **Your Faction**: **Frontier Union Railroad** (`frontier_union`) — *Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.*
- **Rivals**: Continental Express Co. (express_monopoly: Precision high-speed passenger and electric-signal monopolists linking capitals and coast ports.); Allegheny Coal & Steel Line (freight_cartel: Heavy-haul industrial cartel dominating coal mines, steel mills, and bulk freight futures.); Canyon Barons Trust (freight_cartel: Ruthless gorge-monopolists wielding sealed-bid raids, rate wars, and hostile branch-line buyouts.)
- **Objective**: Engineer resilient signaled corridors across washout-prone bayous, repair storm breaks rapidly, and capture export port tariffs.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: dispatcher, surveyor, negotiator, union_liaison

## World Lore
Subtropical ports and bayou trestles carry cotton, coal, and overseas mail—but summer cloudbursts wash out low-grade timber bridges overnight.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-09-gulf-monsoon-freight --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-09-gulf-monsoon-freight --inspect-obs
```
