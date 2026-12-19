# Routines

Shared machinery for games whose agents run or write their own code.

- `sandbox.mjs`: `createActor` runs an agent-written TypeScript body as a long-lived actor in its own
  QuickJS context with event listeners (`me.on`), sync/async host methods, deferred disposal, stray-context
  cleanup, deterministic seeded `Math.random`, and runaway-loop protection. Also exports `compile`, `run`,
  and `rehearse` for one-shot routine checks. Errors teach the fix in one sentence.
- `typecheck.mjs`: a real TypeScript check of a body against a game's global contract, with line numbers
  in the body. Library files are parsed once per process.
- `scheduler.mjs`: one queue for every model request, by tier, priority and age. Idle work never takes a
  tier's last free slot. Request kinds come from the game.
- `tiers.mjs`: shared local and frontier model tier setup and scored `decided()` helper.

Emberdeep, Greyvale, and Cloudlift (`tiny-machines`) share these modules.
