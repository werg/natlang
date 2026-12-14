# Republic of Tiny Machines

A terrarium on a garden table. Little machines carry water from wells to seedling pots, and each one lives by a
small program it can rewrite for itself. You are the Gardener: lay track, bridge the cracks, plant pots and dig wells.
Flowers give you seeds. Say things if you like; the machines hear you and make of it what they will.

The design, part by part, is in [DECOMPOSITION.md](DECOMPOSITION.md).

## Play

```
node server.mjs            # http://127.0.0.1:4175
```

- Toolbox, bottom left (keys 1 to 5): Look (click a machine to open its mind), Track (drag across squares; over a
  crack it becomes a one-lane bridge), Pot (one seed), Well (two seeds), Remove.
- The line at the bottom speaks: to everyone, or to the machine you are looking at. Enter focuses it.
- A machine's panel shows what it is doing and thinking, what it remembers, its recent thoughts with the model's
  odds, and every version of its program, with the reason it wrote each one.
- Space pauses; the buttons at the top right set the speed.

The garden is saved in `.save/garden.json` every ten seconds; `TINY_FRESH=1` starts a new one. Each machine thinks on
the local model (natlang's shared server). A machine writes its new program on the frontier tier (`TINY_AUTHOR=local`
keeps it local). `TINY_MODEL=off` runs the programs with nobody to think. `TINY_PUBLIC=dir` serves the page from
another directory. On a shared machine, start the server through the memory ledger with
`NATLANG_SHARED_SERVER=attach`, so it uses the standing model server.

## Develop

`node --test test.mjs` checks, with no model: exact water and no overlaps, the founders' jam at the bridge, water
reaching the pot once a machine pulls over, the program check, rewriting and rollback, hearing range, pulling over,
and the actor sandbox. `natlang check --json` checks the pages in `mind/`. Programs are TypeScript against
`actor.d.ts`; the founders' program is `programs/founder.tsbody`.
