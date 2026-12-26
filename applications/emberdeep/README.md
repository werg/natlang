# Emberdeep: Forges of the Deep

A subterranean dwarf hold rendered in three.js where every dwarf lives by **live TypeScript habits** authored and
evolved by the Thinking Machines **Tinker API** (`local` Fast logprob scoring + `frontier` Architect code writing).
When bottlenecks, claim collisions, roof stress, wounds, or player orders arise, dwarves synthesize new TypeScript
habits using distributed concurrency and logistics APIs (`ctx.locks`, `ctx.logistics`, `ctx.flow`, `ctx.board`).
Every rewrite must type-check against `dwarf.d.ts` and pass five invariant rehearsal holds (plus dynamic
order-verified behavioral rehearsal) before hot-swapping live.

The full architectural decomposition is in [DECOMPOSITION.md](DECOMPOSITION.md).

## Play

```
npm install
node server.mjs            # http://127.0.0.1:4174
```

- `EMBERDEEP_MODEL=off` runs deterministically with no model (the autonomous showcase, tools, Code Forge, and
  offline barter/dilemma fallbacks still work cleanly).
- `EMBERDEEP_PROFILE` selects another natlang profile; on a shared machine, start under the memory ledger.

The hold opens paused on a title screen with a 1-click **Watch Autonomous Hold (Live Coding ON)** showcase preset
(also available from the Pause bar) that immediately lights up workshops, vein digging, mutex claims, blackboard
pipelines, Tavern Mentorship bonds, and the Live Coding Observatory.

- **Logistics & Live Coding Observatory (`C`)**: Real-time wealth & bottleneck sparklines, supply-chain starvation
  diagnostics, Guild Code Lineages, active `ctx.locks` mutexes, `ctx.board` blackboard traffic, and a clickable Live
  Coding Stream. Click any live coding event to focus the 3D camera on that dwarf and jump straight to their
  syntax-highlighted `+`/`-` Code Diff!
- **Dwarf Code Forge (`N`)**: Syntax-highlighted TypeScript habits (highlighting `ctx.locks`, `ctx.logistics`,
  `ctx.flow`, `ctx.board` calls, keywords, strings, and comments), inline `+`/`-` diffs, 5+1 rehearsal verification
  badges, Tinker logprob probability bars, direct edit/dry-run rehearsal, 1-click **Evolve via Tinker**, and version
  rollback.
- **Cinematic Camera Presets**: Smooth eased transitions to **Great Hall** (`Shift+1`), **Deep Breach** (`Shift+2`),
  and **Follow Active Coder** (`Shift+3`), plus clickable tactical minimap, drag/WASD pan, right-drag orbit, and
  scroll zoom.
- **Speak (`Enter`)**: Give plain-English orders or ask questions to one dwarf or the whole hold; visiting
  **Caravans** barter in plain English and emergent **Underground Dilemmas** pause the hold for narrative choices.
- **Tools**: **Select** (`Q`), **Dig** (`G`, shift-drag unmarks), **Mason** (`M`), **Forge** (`F`), **Kitchen**
  (`K`), **Tavern** (`P` — brews Mushroom Ale & hosts Master-Apprentice Mentorship), **Rune Enchanter** (`E` —
  crafts +55 wealth Runic Gear), **Support Pillar** (`U` — stabilizes cavern roof stress & drains aquifer floods),
  **Bed** (`B`), **Brazier** (`R`), and **Runic Ballista** (`T`).
- **HUD & Drawers**: **Plan** (`O`), **Chronicle** (`L`), **Tinker Brain** (`I`), **Audio** (`V`), **Help** (`?`),
  **Pause** (`Space`), and **Speed** (`1`/`2`/`3`).

The clan needs **400 worked wealth by the end of day 12**. Only worked goods (meals, ale, blocks, ingots, jewels,
runic gear), hauled **Ancient Relics** (+60), and built stations count toward wealth.

## Files

| File | What it is |
| --- | --- |
| `world.mjs` | exact simulation: 56×40 cavern, items, stations, roof stress & aquifer floods, locks, logistics DAG, flow-field BFS, blackboard, bonds, caravan & dilemmas |
| `dwarf.d.ts` | TypeScript contract every routine is written and type-checked against |
| `routine.mjs` | sandbox helpers, founders' routine, manual, 5 invariant holds & dynamic order-verified behavioral rehearsal |
| `hold/*.nl` | Natlang functions: `judgment`, `hear`, `whom`, `mark`, `charter`, `review`, `steward`, `answer`, `merchant`, `dilemma`, `mentor` |
| `hold.mjs` | Tinker dual-tier scheduler, autonomous live-coding loop, Tavern Mentorship lineages, barter/dilemma wiring & showcase setup |
| `server.mjs` | tick loop, HTTP/SSE `/api/coding-stream`, `/api/showcase`, Code Forge & gameplay endpoints |
| `public/` | three.js atmospheric cutaway scene, procedural Web Audio, Live Coding Observatory, Code Forge & responsive HUD |
| `../routines/` | shared sandbox, type-check, rehearsal, live-coding harness, Tinker tiers & scheduler |

`EMBERDEEP_MODEL=off node --test test.mjs` runs all 41 tests covering simulation mechanics, concurrency/logistics APIs,
subterranean hazards, mentorship lineages, showcase setup, and model wiring.
