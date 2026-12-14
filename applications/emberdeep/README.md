# Emberdeep

A dwarf hold under a mountain, drawn in three.js. Each dwarf lives by TypeScript that a small local model
wrote for them: a few **habits** that run before the founders' routine. When a day goes badly, or the
overseer gives an order, the model rewrites that dwarf's habits. The new code runs only after it
type-checks and survives rehearsal in invented holds. The dwarves talk little: a short line when their
habits change, an answer when asked, a word now and then that their own code chose to say.

The design, part by part, is in [DECOMPOSITION.md](DECOMPOSITION.md).

## Play

```
npm install
node server.mjs            # http://127.0.0.1:4174
```

`EMBERDEEP_MODEL=off` runs with no model: routines keep their code and questions take their first option.
`EMBERDEEP_PROFILE` names another natlang profile, and `EMBERDEEP_CODER=frontier` sends only the code
writing to the frontier transport. On a shared machine, start it through the memory ledger.

- **Speak** in the bar at the bottom. "Dig a room east of the great hall", "build a kitchen by the stockpile",
  "Ylva, always keep three meals in stock", "Kesh, what are you doing?"
- **Tools.** Drag with **Dig** (G) to mark rock. Shift-drag unmarks. Click to place bed, kitchen, forge or
  mason sites. In **Look** (Q), click a tile to mark a spot that words can call "the marked spot".
- **Read a dwarf.** Click a dwarf or their card to see their habits, the judgments their code asked for
  (with the model's probabilities), their standing orders and every revision with its note.
- **Camera.** Left-drag pans, right-drag turns, the wheel zooms, and WASD or the arrow keys pan.
  Space pauses, and 1×/2×/4× set the speed.

The clan needs 500 wealth by the end of day 12. Ore becomes ingots at a forge. Gems become jewels and stone
becomes blocks at a mason's bench. Food comes from the moss: mushrooms, or meals from a kitchen with wood.
Crawlers come out of the crack in the north at night, once a tunnel reaches it.

## Files

| File | What it is |
| --- | --- |
| `world.mjs` | the exact hold: map, items, stations, jobs, needs, crawlers, the tick |
| `dwarf.d.ts` | the contract every routine is written and type-checked against |
| `routine.mjs` | the sandbox helpers, the founders' routine, the manual and the exact check |
| `hold/*.nl` | the Natlang functions: judgment, hear, whom, mark, charter, review, steward, answer |
| `hold.mjs` | the scheduler's request kinds, the morning, applying answers between ticks, the overseer's words |
| `server.mjs` | the tick loop and HTTP |
| `public/` | the three.js scene and the interface |
| `../routines/` | the sandbox, type check, rehearsal and scheduler shared with other games |

`node --test test.mjs` covers the mechanics, the checks and the wiring with a scripted model.
