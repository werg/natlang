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

The hold opens paused on a title card. A few first-time hints walk through digging, building and speaking.

- **Speak** (Enter, or Talk on a dwarf's card) to one dwarf or the whole hold. "Dig a room east of the great
  hall", "build a kitchen by the stockpile", "Ylva, always keep three meals in stock", "Kesh, what are you
  doing?" The reply and any rewritten habits appear in the panel.
- **Tools.** Drag with **Dig** (G) to mark rock; shift-drag unmarks. Mason (M), Forge (F), Kitchen (K) and
  Bed (B) show their cost and a placement preview; shift-click places several. In **Select** (Q), click a
  dwarf, or a tile to mark a spot that words can call "the marked spot".
- **Read a dwarf.** Click a dwarf or their portrait (Tab for the next) to follow them and open their card.
  The **Notebook** (N) shows their habits, the choices their code asked for (with the model's
  probabilities), and every rewrite with its reason.
- **Plan** (O) shows the day's priorities and standing orders; **Chronicle** (L) the hold's log; **?** the
  controls.
- **Camera.** Left-drag pans, right-drag turns, the wheel zooms, and WASD or the arrow keys pan. Space
  pauses, and 1/2/3 set the speed. The hold pauses itself when nobody is watching.

The clan needs 400 wealth by the end of day 12, and only worked goods and built workshops count: raw stone, ore and gems are worth nothing until a dwarf works them. Ore becomes ingots at a forge. Gems become jewels and stone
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
