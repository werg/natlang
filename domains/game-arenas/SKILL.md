# Game Arenas Commander & Architect Playbook (26 Engine Families · 312 Worlds)

You are evolving a faction codebase for a competitive multi-agent world game where a deterministic TypeScript `doctrine.ts` runs each tick in NatLang's native V8 `node:vm` runtime under strict fog of war and directs weaker tactical worker models through `ctx.delegate(...)` and `worker_directives.json`.

## 1. Inspect the Workspace First — Zero Blind API Guessing

Read every starter file in the workspace before making edits:
1. `BRIEF.md`: World lore, engine family, faction identity, rival styles, exact victory objective, `maxTicks`, specialist worker role names, and the exact match verifier command.
2. `types.d.ts`: The strict per-engine TypeScript contract (`EngineResources`, `EngineNode`, `EngineUnit`, `EngineExtra`, `WorkerRole`, `ActionType` union, `ActionProposal`, and `SharedDoctrineLib` on `ctx.lib`). Misspelled action types, role names, or observation fields are caught at compile time.
3. `API_REFERENCE.md`: Live tick-0 observation schema (`ctx.resources`, `ctx.nodes[0]`, `ctx.units[0]`, `ctx.extra`), complete list of legal `ctx.act(...)` action names with real parameter examples, conditional directive syntax, and `ctx.lib` helper signatures.
4. `doctrine.ts`: Current starter `planTurn` body (or ES module `export default async function`) executed in NatLang's native V8 TypeScript runtime against `FactionCtx`.
5. `worker_directives.json`: Role-keyed standing playbooks given to weaker tactical worker specialists.
6. `strategy.md`: Current high-level faction plan and adaptation notes.

You can also inspect live tick-0 state and legal actions anytime in JSON format:
```sh
node .../verify-match.mjs --world <worldId> --inspect-obs
```

## 2. Run the Verifier Early & Read Replay Forensics

Run the exact verifier command from `BRIEF.md` (single-world `--world <id>`, cross-world `--multi-world w1,w2,w3`, or meta-gauntlet `--opponent-pool <dir>`) before editing for a ground-truth baseline, and re-run after every edit until `ok: true`.

Inspect every diagnostic section in the verifier JSON:
- `reward`: Smooth, strictly monotonic composite score in `[0, 1]` (strictly `0` on type/JSON errors, runtime errors, or zero delegations) combining placement (`0.35`), scale- and sign-safe `tanh` `relativeMargin` vs top rival (`0.30`), `baselineLift` (`0.20`), and `legalityRate` (`0.15`).
- `delegationReliance`: Fast counterfactual perturbation probe checking whether altering `ctx.delegate(...)` outputs actually changes your action mix or score (detecting dummy unused delegation calls).
- `rejectionSummary`: Exact `totalRejected` and `topReasons` (backed by structured engine `appliedIndices` / `rejections[]`) explaining why actions failed so you can fix legality immediately.
- `rivalAutopsy`: Compares the winning rival's vs your early/mid/late `actionCountsByPhase`, `topActions`, `actionMixGap`, delegations, and actionable `lessons`.
- `regimeDiagnostics`: Active on classic strategic/economic/espionage/coalition worlds (`supportsGenericRegimes !== false`); disabled by default (`supportsGenericRegimes: false`) on proper-scoring, formal-deduction, combinatorial-search, scheduling, scientific-discovery, and auction engines so exact mathematical objectives are never corrupted by action-streak penalties.
- `directiveDiagnostics`: Per-role character counts, `bloated` flags (`>360` chars), directive quality scores, delegation counts, and `conditionalRulesMatched`.

## 3. Diagnose Match Losses Systematically

Classify the root cause before rewriting code:
- **Type or runtime failures**: Fix every strict TypeScript error against `types.d.ts` first, guard optional array/field lookups (`ctx.nodes || []`, `ctx.units || []`, `ctx.visibleEnemies || []`), cap emitted actions (`<= 12`), and never exceed `maxDelegationsPerTick` (2 delegations/tick).
- **Legality losses (`rejectionSummary.totalRejected > 0`)**: Read `rejectionSummary.topReasons` and `API_REFERENCE.md`. Validate target existence, ownership, range, DAG precedence, budget/fuel, and affordability before emitting actions, and wrap action pushes with `ctx.lib.safeAct(ctx, acts, proposal)`.
- **Fog-of-war & hidden-state losses**: Persist sightings with `ctx.lib.trackFog(...)`, smooth noisy sensors in `ctx.state`, run controlled `do()`-interventions / active probes / cross-checks rather than trusting raw correlations or rumors.
- **Delegation losses**: Never delegating fails verification (`reward = 0`); dummy unused `ctx.delegate(...)` calls are flagged by `delegationReliance` and earn zero specialist credit. Keep every directive `<360` chars with sharp conditional rules.

## 4. Use `ctx.lib` Shared Tactical & Algorithmic Helpers

`doctrine.ts` runs in NatLang's native V8 `node:vm` runtime with `ctx.lib` pre-loaded from `domains/game-arenas/lib/shared.ts` (configurable via `--lib-dir`):
- **Tactical & Replay Helpers**:
  - `ctx.lib.phase(ctx.tick, ctx.maxTicks)` — returns `'early' | 'mid' | 'late'`.
  - `ctx.lib.trackFog(ctx.state, ctx.nodes, ctx.visibleEnemies, ctx.tick)` — returns `{ seenNodes, lastSeenEnemies, unexploredAdj }`.
  - `ctx.lib.rankTargets(items, scorer, limit?)` — deterministic top-K ranking with stable tie-breaking.
  - `ctx.lib.profileRivals(ctx.state, ctx.events, ctx.mailbox, ctx.factionId)` — rolling `{ actions, aggression, economy, lastTick }` rival profiles.
  - `ctx.lib.safeAct(ctx, acts, proposal, maxActions?)` — enforces action cap, `meta.cost` affordability, and same-tick deduplication.
  - `ctx.lib.compactEvidence(obj, maxKeys?)` — builds compact, rounded numeric/boolean evidence for weak workers.
  - `ctx.lib.chooseDiverseAction(ctx.state, candidates, maxStreak?)` — balances value against spam-streak decay.
- **Algorithmic & Quantitative Helpers**:
  - `ctx.lib.shortestPath(graph, start, goal?)` — exact BFS / Dijkstra shortest path returning `{ distance, path, distMap }`.
  - `ctx.lib.bayesianUpdate(prior, likelihoods)` — exact normalized discrete Bayesian posterior update.
  - `ctx.lib.solveKnapsack(items, capacity)` — exact 0-1 integer DP knapsack solver (with greedy fallback for huge budgets).
  - `ctx.lib.solveIntercept2D(pos, targetPos, targetVel, maxSpeed, maxTime?)` — closed-form quadratic 2D lead-intercept solver.
  - `ctx.lib.minimaxSelect(moves, applyMove, evalState, oppMoves?)` — bounded 2-ply alpha-beta minimax move selector.

When you discover a general helper that transfers across worlds or families, promote it (pure deterministic TypeScript, zero Node/host APIs) into `domains/game-arenas/lib/shared.ts` so all 26 families inherit it on `ctx.lib`.

## 5. Domain Capability Packages (9 Composable Packages)

Mount the packages routed by `kernel/routeArenaPackages.nl`:
- `spatial-grand-strategy` (`grand-strategy-hex`, `maritime-archipelago`, `fleet-armada`, `orbital-megastructure`, `nomad-steppe`)
- `market-and-colony-economy` (`guild-markets`, `colony-frontier`, `ecological-dominion`, `rail-barons`)
- `stealth-and-info-warfare` (`syndicate-espionage`, `cyber-grid-wars`)
- `asymmetric-coalition-politics` (`civic-chronicle`, `dungeon-lords`, `arcane-conclave`, `bio-lab-crisis`)
- `scientific-causal-discovery` (`causal-alchemy-lab`, `kepler-observatory`)
- `formal-deduction-and-consensus` (`forensic-syndicate`, `byzantine-mesh`, `bug-bounty-duel`)
- `algorithmic-search-and-optimization` (`tactical-board-gauntlet`, `foundry-scheduler`, `drone-swarm-control`, `bug-bounty-duel`, `spectrum-auction-house`)
- `mechanism-design-and-negotiation` (`spectrum-auction-house`, `oracle-exchange`, `treaty-tribunal`)
- `swarm-delegation` (always mounted for `<360`-char conditional playbooks & weak-worker orchestration)

## 6. Generalize Across Worlds & Re-Verify

Avoid hardcoding single-world map/node/reagent IDs; compute targets dynamically from `ctx.nodes`, `ctx.units`, `ctx.extra`, and `ctx.lib` so your doctrine transfers cleanly across `--multi-world` evaluations and `--opponent-pool` Hall-of-Fame matches. Update `strategy.md` and confirm `ok: true` with zero runtime errors, high legality, active counterfactual-verified delegation, and positive baseline lift.
