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

- ← → drive the First Hand along the bench. E takes what is in reach, Q puts it down, T ties it to the selected machine.
- Click a machine to talk to it. While you type, click things to point at them.
- Tap a signal with the "." and "-" buttons. The Listening Glass shows what each listener actually heard.
- Build a notch (needs the three wood scraps) or a wick (needs the spool of thread).
- Open a machine's pattern book to read the controller it runs: the TypeScript it wrote itself.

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
