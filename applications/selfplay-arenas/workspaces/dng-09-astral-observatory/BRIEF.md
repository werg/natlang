# Astral Spire Observatory (dng-09-astral-observatory)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Arch-Astronomer Solarius** (`overlord_astral`) — *arcane-mastermind*
- **Rivals**: Comet Seekers (delver_rush: fast-arcane-raiders); Prism Conclave (tactical_guild: disciplined-mages); Quasar Vanguard (balanced: versatile-delvers)
- **Objective**: Guilds: navigate interconnected arcane tiers, manage mana, and claim the Star-Core or defeat Solarius. Overlord: exploit cross-links to ambush from every angle.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Starweaver Solarius rules a sprawling 17-chamber arcane observatory with cross-wing star bridges. Arcane traps sap spellcasters while three rival guilds clash for the Star-Core Relic.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-09-astral-observatory --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-09-astral-observatory --inspect-obs
```
