# Game Arenas Commander & Architect Playbook (26 Families · 312 Worlds)

You evolve a faction codebase for a competitive multi-agent world game where deterministic TypeScript `doctrine.ts` runs each tick in NatLang's V8 `node:vm` runtime under fog of war and directs weaker tactical workers via `ctx.delegate(...)` and `worker_directives.json`.

## 1. Read the Workspace First — Zero Blind API Guessing

Inspect all starter files before editing:
- `BRIEF.md`: World lore, engine family, faction identity, victory objective, `maxTicks`, worker role names, and exact verifier command.
- `types.d.ts`: Strict per-engine contract (`EngineResources`, `EngineNode`, `EngineUnit`, `EngineExtra`, `WorkerRole`, `ActionType`, `ActionProposal`, `SharedDoctrineLib` on `ctx.lib`).
- `API_REFERENCE.md`: Tick-0 observation schema (`ctx.resources`, `ctx.nodes`, `ctx.units`, `ctx.extra`), legal `ctx.act(...)` names/params, conditional directive syntax, and `ctx.lib` signatures.
- `doctrine.ts`, `worker_directives.json`, `strategy.md`: Current starter logic, role-keyed playbooks, and plan.
- Live tick-0 inspection anytime: `node .../verify-match.mjs --world <worldId> --inspect-obs`.

## 2. Verify Early & Read Replay Forensics

Run the exact verifier from `BRIEF.md` (`--world`, `--multi-world`, or `--opponent-pool`) before editing for a baseline, then after every edit until `ok: true`. Inspect every diagnostic field:
- `reward`: Composite `[0, 1]` score (`0` on type/JSON/runtime error or zero delegations) combining placement (`0.35`), `tanh` `relativeMargin` vs top rival (`0.30`), `baselineLift` (`0.20`), and `legalityRate` (`0.15`).
- `delegationReliance`: Counterfactual probe confirming `ctx.delegate(...)` outputs genuinely alter your actions/score (catches dummy calls).
- `rejectionSummary`: `totalRejected` and `topReasons` — fix legality immediately.
- `rivalAutopsy`: Winning rival's vs your phase `actionCountsByPhase`, `actionMixGap`, delegations, and `lessons`.
- `regimeDiagnostics`: Active on classic strategic/economic/espionage/coalition engines; disabled on exact math/scoring/search/auction engines.
- `directiveDiagnostics`: Per-role char counts, `bloated` (`>360` chars), quality, and `conditionalRulesMatched`.

## 3. Diagnose Losses Systematically

- **Type/runtime errors**: Fix strict TS errors against `types.d.ts`, guard optional arrays (`ctx.nodes || []`), cap actions (`<= 12`), and respect `maxDelegationsPerTick` (`<= 2`).
- **Legality (`totalRejected > 0`)**: Validate target existence, ownership, range, DAG precedence, and cost before emitting; push actions through `ctx.lib.safeAct(ctx, acts, proposal)`.
- **Fog-of-war / hidden state**: Persist sightings with `ctx.lib.trackFog(...)`, smooth noisy sensors in `ctx.state`, and run active probes/`do()`-interventions instead of trusting raw correlations.
- **Delegation**: Always delegate meaningfully (`reward = 0` without delegations; dummy calls get zero credit). Keep every role directive `<360` chars with crisp conditional rules.

## 4. `ctx.lib` Shared Helpers (`domains/game-arenas/lib/shared.ts`)

- **Tactical**: `phase(tick, maxTicks)`, `trackFog(state, nodes, visibleEnemies, tick)`, `rankTargets(items, scorer, limit?)`, `profileRivals(state, events, mailbox, factionId)`, `safeAct(ctx, acts, proposal, maxActions?)`, `compactEvidence(obj, maxKeys?)`, `chooseDiverseAction(state, candidates, maxStreak?)`.
- **Algorithmic**: `shortestPath(graph, start, goal?)`, `bayesianUpdate(prior, likelihoods)`, `solveKnapsack(items, capacity)`, `solveIntercept2D(pos, targetPos, targetVel, maxSpeed, maxTime?)`, `minimaxSelect(moves, applyMove, evalState, oppMoves?)`.
- Promote reusable pure deterministic helpers into `domains/game-arenas/lib/shared.ts` so all 26 families inherit them.

## 5. Composable Packages (`kernel/routeArenaPackages.nl`)

Mount routed packages: `spatial-grand-strategy`, `market-and-colony-economy`, `stealth-and-info-warfare`, `asymmetric-coalition-politics`, `scientific-causal-discovery`, `formal-deduction-and-consensus`, `algorithmic-search-and-optimization`, `mechanism-design-and-negotiation`, and `swarm-delegation`.

## 6. Generalize & Re-Verify

Never hardcode single-world IDs; compute targets from `ctx.nodes`, `ctx.units`, `ctx.extra`, and `ctx.lib`. Update `strategy.md` and verify `ok: true` with high legality, counterfactual delegation, and positive lift.
