# Mississippi Bridge Wars (rail-05-mississippi-bridge-wars)

- **Engine Family**: Rail Barons (`rail-barons` · Transcontinental Rail Networks, Auctions & Freight Logistics)
- **Your Faction**: **Canyon Barons Trust** (`canyon_barons`) — *Ruthless gorge-monopolists wielding sealed-bid raids, rate wars, and hostile branch-line buyouts.*
- **Rivals**: Iron Pacific Syndicate (transcontinental: Relentless transcontinental builders racing through alpine tunnels to drive the Golden Spike first.); Allegheny Coal & Steel Line (freight_cartel: Heavy-haul industrial cartel dominating coal mines, steel mills, and bulk freight futures.); Continental Express Co. (express_monopoly: Precision high-speed passenger and electric-signal monopolists linking capitals and coast ports.); Frontier Union Railroad (balanced: Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.)
- **Objective**: Capture strategic river-gorge crossings through auctions, leases, or buyouts while defending your network against rate wars.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: dispatcher, surveyor, negotiator, union_liaison

## World Lore
Five rival railroads converge on a handful of river-gorge crossings. Trackage-rights leases, sealed bridge auctions, and hostile branch-line buyouts decide who crosses the Big River.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-05-mississippi-bridge-wars --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-05-mississippi-bridge-wars --inspect-obs
```
