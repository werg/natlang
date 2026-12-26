# Sanity Trial: Proving Grounds of Kaelen (dng-11-citadel-trial)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Trial Architect Kaelen** (`overlord_trial`) — *methodical-examiner*
- **Rivals**: Vanguard Exemplars (tactical_guild: elite-tactical-squad); Novice Scouts (weak_baseline: uncoordinated-rookies)
- **Objective**: Guilds: cleanly clear traps, seize the Trial Relic or defeat Warden Kaelen. Overlord: hold the compact dungeon against rival delves.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
A crisp 12-chamber proving dungeon with symmetric twin approaches to the Vault and Boss Lair. Ideal for verifying tactical coordination, trapplay, fog-of-war, and Overlord defense.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-11-citadel-trial --workspace .
```
