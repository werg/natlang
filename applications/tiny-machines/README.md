# Republic of Tiny Machines

Little machines on a watchmaker's bench carry water across a wooden ruler to a pea seedling. The ruler has room for
one. Teach them something, in words and by pointing, and watch them rewrite their own code to follow it. Then watch
a stranger arrive who was never taught.

The game's specification is [plans/REPUBLIC_OF_TINY_MACHINES_SPEC.md](../../plans/REPUBLIC_OF_TINY_MACHINES_SPEC.md);
this is its Gate A: one crossing, two minds, one minute. The design, part by part, is in
[DECOMPOSITION.md](DECOMPOSITION.md).

## Play

```
node server.mjs            # http://127.0.0.1:4175
```

`TINY_PUBLIC=dir` serves the page from another directory, for working on a copy while someone plays.

The chapter opens on a title card and a stopped clock. The objective is on the paper tag at the top left: get 12
drops to the seedling. The seedling's posture and the hygrometer in its pot are its health; it grows with each drop.
If its soil stays dry for a minute the chapter is lost. The founders' starting code alone delivers nothing: they
meet on the ruler and back up forever.

- Click a machine to talk to it. A paper slip opens above it; while you type, click things to point at them (a
  thread runs from your Hand to each). Its replies appear as speech bubbles.
- Double-click a machine (or the loupe on the slip, or I) to open its notebook: what it is doing and what it
  decided, with the model's odds; its own code, every version, with the changes marked; what it learned and from
  whom; the Listening Glass for the signals it sent and heard; its diary.
- Click the bench, or drag your Hand, to move it (← → work too). Actions appear beside the Hand when they apply:
  take, put down, tie onto a machine, build a passing notch (the wood scraps, on the ruler) or a wick (the thread).
  Click the Hand to tap a signal (or hold Space).
- The brass plaque at the top right starts and stops the clock, sets the speed, and holds the settings (high
  contrast, reduced motion, keys, bench number, restart). Press ? for all keys.

Each machine's mind thinks on the local model (natlang's shared server, on the GPU when the machine has one). A
machine writes new controller code on the frontier tier (`TINY_AUTHOR=local` keeps it local). `TINY_MODEL=off` runs
the mechanical lane: controllers run, but nobody can think. On a shared machine, start the server through the memory
ledger with `NATLANG_SHARED_SERVER=attach`, so it uses the machine's standing model server instead of starting one
inside its own unit.

## Develop

`node --test test.mjs` checks the mechanics without a model: water conservation, the single-lane ruler, sound delay
and masking, light direction, verification of controller drafts, rollback of a failing edition, and the minds'
handling of answers. `natlang check --json` checks the natlang pages in `mind/`. Controller bodies live in
`controllers/*.tsbody` and are checked against `body.d.ts` by the routines type check.
