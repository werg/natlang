# Routines

Shared game engine harness for NatLang games whose agents run, decide, and rewrite their own code.

- `sandbox.mjs`: `createActor` runs an agent-written TypeScript body as a long-lived actor in its own
  QuickJS context with event listeners (`me.on`), sync/async host methods, deferred disposal, stray-context
  cleanup, deterministic seeded `Math.random`, and runaway-loop protection. Also exports `compile`, `run`,
  and `rehearse` for one-shot routine checks. Errors teach the fix in one sentence.
- `typecheck.mjs`: a real TypeScript check of a body against a game's global contract, with line numbers
  in the body. Library files are parsed once per process.
- `harness.mjs`: `createCodebaseStore` (versioned per-agent codebases with diffs and rollback),
  `verifyBehavior` (typecheck + invariant & order-specific behavioral rehearsal), `diffLines`, and
  `createTelemetryBus`.
- `tinker.mjs`: unified Tinker API backend across all games (auto-connects to the local Tinker proxies with
  `/v1/natlang/score` decision scoring, or falls back to the direct Tinker OpenAI endpoint using
  `TINKER_API_KEY` or `~/tinker`), with live latency & decision telemetry.
- `scheduler.mjs`: one queue for every model request, by tier, priority and age. Idle work never takes a
  tier's last free slot. Request kinds come from the game.
- `tiers.mjs`: shared `localTier`, `frontierTier`, `tinkerFastTier`, `tinkerArchitectTier`, `probeTinkerHealth`,
  and scored `decided()` helper — defaulting to Tinker API across the board.

Emberdeep, Greyvale, Cloudlift (`tiny-machines`), Circuit Arena, Starwright, and Noir Ledger share these modules.
