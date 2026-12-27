# Ironhold Crypt of the Lich-Warden (dng-01-ironhold-crypt)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Crypt Architect Malakor** (`overlord_crypt`) — *calculating-necromancer*
- **Rivals**: Order of the Dawn (tactical_guild: disciplined-paladins); Cinderblade Company (delver_rush: reckless-raiders)
- **Objective**: Guilds: delve deep, extract the Vault Relic or slay Malakor while outscoring rivals. Overlord: protect the Relic and Boss through traps, curses, and attrition.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Beneath the ruined citadel of Ironhold, Lich-Warden Malakor guards the Sunfire Chalice behind twin ossuary wings. Two rival guilds race down separate flanks while the Overlord tightens the noose.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-01-ironhold-crypt --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-01-ironhold-crypt --inspect-obs
```
