# Shadowveil Catacombs (dng-05-shadowveil-catacombs)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Watcher Sovereign Nyx** (`overlord_shadow`) — *paranoid-spymaster*
- **Rivals**: Eclipse Knives (tactical_guild: stealth-saboteurs); Lantern Bearers (balanced: steady-delvers); Dusk Striders (delver_rush: bold-relic-hunters)
- **Objective**: Guilds: disable Overlord sensors, steal through shadows, and claim the Umbral Diadem. Overlord: maintain surveillance and punish exposed delvers.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Arcane watcher-eyes blanket the Shadowveil Catacombs. Rogues who blind the Overlord sensor network can slip past ambushes and backstab rival guilds in darkness.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-05-shadowveil-catacombs --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-05-shadowveil-catacombs --inspect-obs
```
