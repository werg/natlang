# Appalachian Coal & Steel Belt (rail-02-appalachian-coal-belt)

- **Engine Family**: Rail Barons (`rail-barons` · Transcontinental Rail Networks, Auctions & Freight Logistics)
- **Your Faction**: **Allegheny Coal & Steel Line** (`allegheny_steel`) — *Heavy-haul industrial cartel dominating coal mines, steel mills, and bulk freight futures.*
- **Rivals**: Iron Pacific Syndicate (transcontinental: Relentless transcontinental builders racing through alpine tunnels to drive the Golden Spike first.); Frontier Union Railroad (balanced: Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.); Canyon Barons Trust (freight_cartel: Ruthless gorge-monopolists wielding sealed-bid raids, rate wars, and hostile branch-line buyouts.)
- **Objective**: Dominate coal-to-steel freight futures, keep union locals at work, and expand heavy-haul corridors across the Appalachian ridges.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: dispatcher, surveyor, negotiator, union_liaison

## World Lore
Deep anthracite seams and roaring Bessemer steel mills sit locked behind steep river gorges and militant miners’ locals. Whoever commands the ore trunks controls the continent’s steel.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-02-appalachian-coal-belt --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-02-appalachian-coal-belt --inspect-obs
```
