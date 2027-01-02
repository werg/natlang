# NatLang Self-Play Arenas · decomposition

Separates exact deterministic world simulation from evolving NatLang+TypeScript faction codebases and weaker worker-model delegation across **26 engine families (312 worlds)**.

| Part | Form | Responsibility |
| --- | --- | --- |
| `core/contract.mjs` | crisp | Shared engine protocol (`createWorld`, `observeFaction`, `applyFactionActions`, `stepWorld`, `scoreWorld`, `baselineCodebase`), deterministic PRNG, `FactionCtx` TypeScript contract, and strict validator. |
| `core/engine-types.mjs` | crisp | Per-engine runtime + source introspection generating strict zero-`any` `.d.ts` contracts (`types.d.ts`) and fast cached `tsc` doctrine verification (`checkTypedDoctrine`). |
| `core/harness.mjs` | crisp + `.nl` | Runs multi-faction matches in isolated native V8 `node:vm` realms with shared `ctx.lib` helpers, structured `appliedIndices`/`rejections[]` attribution, strict fog-of-war observations, deterministic tie-breaking, opt-in latent regimes, and weak-model delegation (`worker_decide.nl` via Tinker API or deterministic weak-model simulator with counterfactual perturbation support). |
| `core/world-regimes.mjs` | crisp | Action-category classifier across all 26 families + `comp-*` composed engines, specialist-only intel briefings, and opt-in bounded ±15% latent world regimes (`supportsGenericRegimes !== false`). |
| `engines/*.mjs` (26 families) | crisp | 15 strategic/economic/espionage/coalition engines + 11 non-resource-optimizer cognitive & capability engines (312 total worlds: 260 train / 26 sanity / 26 holdout) with clean weak < balanced < strong baselines. |
| `core/verify-match.mjs` | crisp | `natlang evolve` deterministic verifier: type-checks `doctrine.ts`, validates `worker_directives.json`, runs paired seeded matches vs baseline & rivals (plus `--multi-world` and `--opponent-pool`), computes strictly monotonic `tanh`-margin composite reward in `[0, 1]`, runs counterfactual `delegationReliance` probing, and emits replay forensics. |
| `core/build-tasks.mjs` | crisp | Materializes all 312 faction starter workspaces (`BRIEF.md`, `API_REFERENCE.md`, `types.d.ts`, starter codebase) and exports `domains/game-arenas/tasks/{all_worlds,train,sanity,holdout,generalization_train,generalization_holdout,manifest}.json`. |
| `core/league.mjs` | crisp | Multiplayer Elo ladder and multi-world swarm tournament runner. |
| `domains/game-arenas/` | NatLang domain | Living `natlang evolve` domain (`SKILL.md`, `lib/shared.ts` reusable algorithmic helpers, `kernel/*.nl`, and 9 composable capability packages) covering all 26 families and `comp-*` arenas. |
