# Routines

Shared machinery for games whose agents write their own code.

- `sandbox.mjs`: runs a TypeScript method body over a plain observation in a fresh QuickJS context. Seeded
  `Math.random` and a game clock for `Date.now()` keep runs deterministic. `ctx.decide(key, question, options)`
  suspends the run with a question, and the host replays the body with the answer. Errors teach the fix in one
  sentence. `rehearse` runs a body over invented scenes and returns problems in the shape the standard
  library's `semanticRepair` check expects.
- `typecheck.mjs`: a real TypeScript check of a body against a game's global contract, with line numbers
  in the body. Library files are parsed once per process.
- `scheduler.mjs`: one queue for every model request, by tier, priority and age. Idle work never takes a
  tier's last free slot. Request kinds come from the game.

Emberdeep uses all three. Greyvale's charter sandbox and scheduler are the same design and can move here.
