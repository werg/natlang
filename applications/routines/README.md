# Routines

Shared game engine harness for NatLang games whose agents run, decide, and rewrite their own typed code.

- `sandbox.mjs`: runs agent-written TypeScript bodies directly on native V8 via Node's built-in `node:vm`
  (no external QuickJS/Wasm runtime). `createActor` runs a long-lived actor with event listeners (`me.on`),
  sync/async host methods, deferred disposal, deterministic seeded `Math.random`, and AST loop-budget
  protection. Also exports `compile`, `run`, and `rehearse` for one-shot routine checks. Errors teach the fix
  in one sentence.
- `typecheck.mjs`: real strict TypeScript check (`noImplicitAny`, `strictFunctionTypes`, `strictBindCallApply`,
  `noImplicitThis`) of a body against a game's global `.d.ts` contract, with line numbers in the body, plus
  `summarizeContractApi(contractDts)` for AST-driven API introspection and zero-`any` auditing.
- `harness.mjs`: `createCodebaseStore` (versioned per-agent codebases with diffs and rollback),
  `verifyBehavior` (typecheck + invariant & order-specific behavioral rehearsal), `diffLines`,
  `createTelemetryBus`, `createKnowledgeLedger` (deduplicated cross-round tactical & pitfall playbook), and
  `createLiveCodingLoop` (automatically records accepted/rejected evolution lessons into the knowledge ledger
  and feeds the playbook digest into subsequent rewrites).
- `tinker.mjs`: unified Tinker API backend across all games (auto-connects to the local Tinker proxies with
  `/v1/natlang/score` decision scoring, or falls back to the direct Tinker OpenAI endpoint using
  `TINKER_API_KEY` or `~/tinker`), with live latency & decision telemetry.
- `scheduler.mjs`: one queue for every model request, by tier, priority and age. Idle work never takes a
  tier's last free slot. Request kinds come from the game.
- `tiers.mjs`: shared `localTier`, `frontierTier`, `tinkerFastTier`, `tinkerArchitectTier`, `probeTinkerHealth`,
  and scored `decided()` helper — defaulting to Tinker API across the board.

All 10 NatLang Arcade showcase games share these modules.
