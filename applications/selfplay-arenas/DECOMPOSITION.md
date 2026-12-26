# NatLang Self-Play Arenas · decomposition

Separates exact deterministic world simulation from evolving NatLang+TypeScript faction codebases and weaker worker-model delegation.

| Part | Form | Responsibility |
| --- | --- | --- |
| `core/contract.mjs` | crisp | Shared engine protocol (`createWorld`, `observeFaction`, `applyFactionActions`, `stepWorld`, `scoreWorld`, `baselineCodebase`), deterministic PRNG, `FactionCtx` TypeScript contract, and strict validator. |
| `core/harness.mjs` | crisp + `.nl` | Runs multi-faction matches in isolated QuickJS sandboxes with strict fog-of-war observations, deterministic tie-breaking, and weak-model delegation (`worker_decide.nl` via Tinker API or deterministic weak-model simulator). |
| `engines/*.mjs` (10 families) | crisp | Ten distinct complex world-game engines, each authoring 12 richly detailed worlds (120 total) with clean `train`/`sanity`/`holdout` splits. |
| `core/verify-match.mjs` | crisp | `natlang evolve` deterministic verifier: type-checks `doctrine.ts`, validates `worker_directives.json`, runs paired seeded matches vs baseline & rivals, computes objective reward in `[0, 1]`, and returns replay diagnostics. |
| `core/build-tasks.mjs` | crisp | Materializes all 120 faction starter workspaces and exports `domains/game-arenas/tasks/{all_worlds,train,sanity,holdout,manifest}.json`. |
| `core/league.mjs` | crisp | Multiplayer Elo ladder and multi-world swarm tournament runner. |
| `domains/game-arenas/` | NatLang domain | Living `natlang evolve` domain (`SKILL.md`, `kernel/*.nl`, 5 composable capability packages) that learns how to command, edit codebases, and direct weaker worker models across all 120 worlds. |
| `scripts/neuralese_data/tinker_game_selfplay.py` | Python orchestration | Swarm self-play evolution runner, Elo ledger, and experimental episode exporter wired to Tinker API and `natlang evolve run`. |
