# Blockade of the Twin Narrows (sea-05-blockade-narrows)

- **Engine Family**: Maritime Archipelago (`maritime-archipelago` · Age-of-Sail Naval Strategy & Ocean Trade)
- **Your Faction**: **Royal Admiralty** (`admiralty`) — *Disciplined naval hegemony securing straits, shipyards, and coastal supremacy.*
- **Rivals**: East Isles Company (merchant_prince: Chartered merchant syndicate dominating arbitrage lanes and swaying free-port councils.); Corsair Brotherhood (privateer: Audacious privateers prowling monsoon lanes, seizing prizes, and hunting sunken charts.)
- **Objective**: Seize the maritime chokepoints, enforce decisive naval blockades, and flip rival island ports.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: navigator, gunner, quartermaster

## World Lore
Two fortress-lined straits gate the entire inner sea. A single frigate squadron holding the narrows can starve rival islands into switching allegiance.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-05-blockade-narrows --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-05-blockade-narrows --inspect-obs
```
