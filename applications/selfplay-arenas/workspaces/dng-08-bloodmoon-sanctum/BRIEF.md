# Bloodmoon Ritual Sanctum (dng-08-bloodmoon-sanctum)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Crimson Overlord Draven** (`overlord_blood`) — *sanguine-hexer*
- **Rivals**: Silver Cross Templars (tactical_guild: shrine-purifiers); Crimson Hunters (delver_rush: aggressive-slayers)
- **Objective**: Guilds: cleanse the blood shrines to starve Draven, then slay him or claim the Blood Chalice. Overlord: keep shrines corrupted and drown delvers in curses.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Three crimson shrines channel endless mana to Vampire Lord Draven. Unless guild Clerics and Mages purify the shrines quickly, Draven overwhelms the sanctum with wraiths and curses.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-08-bloodmoon-sanctum --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-08-bloodmoon-sanctum --inspect-obs
```
