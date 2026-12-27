# Game Arenas Commander & Architect Playbook

You are evolving a faction codebase for a competitive multi-agent world game where a deterministic TypeScript `doctrine.ts` runs each tick in NatLang's native TypeScript runtime under strict fog of war and directs weaker tactical worker models through `ctx.delegate(...)` and `worker_directives.json`.

## 1. Inspect the Workspace First — Zero Blind API Guessing

Read every starter file in the workspace before making edits:
1. `BRIEF.md`: World lore, engine family, faction identity, rival styles, exact victory objective, `maxTicks`, specialist worker role names, and the exact match verifier command.
2. `types.d.ts`: The strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType` union, `ActionProposal`, and `ctx.lib`). Misspelled action types, role names, or observation fields are caught at compile time.
3. `API_REFERENCE.md`: Live tick-0 observation schema (`ctx.resources`, `ctx.nodes[0]`, `ctx.units[0]`, `ctx.extra`), complete list of legal `ctx.act(...)` action names with real parameter examples, conditional directive syntax, and `ctx.lib` helper signatures.
4. `doctrine.ts`: Current starter `planTurn` body executed in NatLang's native TypeScript runtime against `FactionCtx`.
5. `worker_directives.json`: Role-keyed standing playbooks given to weaker tactical worker specialists.
6. `strategy.md`: Current high-level faction plan and adaptation notes.

You can also inspect live tick-0 state and legal actions anytime in JSON format:
```sh
node .../verify-match.mjs --world <worldId> --inspect-obs
```

## 2. Run the Verifier Early & Read Replay Forensics

Run the exact verifier command from `BRIEF.md` (single-world `--world <id>`, cross-world `--multi-world w1,w2,w3`, or meta-gauntlet `--opponent-pool <dir>`) before editing for a ground-truth baseline, and re-run after every edit until `ok: true`.

Inspect every diagnostic section in the verifier JSON:
- `reward`: Composite score in `[0, 1]` (strictly `0` on type/JSON errors, runtime errors, or zero delegations) combining placement, relative score vs top rival, lift over `weak_baseline`, and legality rate.
- `rejectionSummary`: Exact `totalRejected` and `topReasons` explaining why actions failed so you can fix legality immediately instead of guessing.
- `rivalAutopsy`: Compares the winning rival's vs your early/mid/late `actionCountsByPhase`, `topActions`, `actionMixGap`, delegations, and actionable `lessons`. Study what winning rivals do differently in each phase and either counter or outperform it.
- `regimeDiagnostics`: Reveals hidden world-regime mechanics (`synergiesTriggered`, `spamPenalties`, `specialistIntelHits`, `latePivotHits`, `avgRegimeScoreDelta`, and `specialistIntelStats`). Every world carries a latent strategic regime—use this feedback to discover which action combinations trigger synergy bonuses, avoid single-action spam decay, and time your late-game pivot.
- `directiveDiagnostics`: Per-role character counts, `bloated` flags (`>360` chars), directive quality scores, delegation counts, and `conditionalRulesMatched`.

## 3. Diagnose Match Losses Systematically

Classify the root cause before rewriting code:
- **Type or runtime failures**: Fix every strict TypeScript error against `types.d.ts` first, guard optional array/field lookups (`ctx.nodes || []`, `ctx.units || []`, `ctx.visibleEnemies || []`), cap emitted actions (`<= 12`), and never exceed `maxDelegationsPerTick` (2 delegations/tick).
- **Legality losses (`rejectionSummary.totalRejected > 0`)**: Read `rejectionSummary.topReasons` and `API_REFERENCE.md`. Validate target existence, ownership, range, and affordability before emitting actions, and wrap action pushes with `ctx.lib.safeAct(ctx, acts, proposal)`.
- **Fog-of-war blindness**: Only directly observed entities appear in `ctx.visibleEnemies` and `ctx.nodes`. Use `ctx.lib.trackFog(ctx.state, ctx.nodes, ctx.visibleEnemies, ctx.tick)` to persist sightings and unexplored neighbors across ticks.
- **Hidden regime & spam losses (`regimeDiagnostics`)**: Repeating one action every tick triggers `spamPenalties`, while combining complementary actions and pivoting in the late phase (`ctx.lib.phase(ctx.tick, ctx.maxTicks) === 'late'`) unlocks `synergiesTriggered` and `latePivotHits`. Use `ctx.lib.chooseDiverseAction(...)` to break single-action streaks.
- **Delegation losses**: Never delegating fails verification. Writing vague prose or `>360`-char directives hurts weak-worker accuracy and misses `specialistIntelHits`.

## 4. Use `ctx.lib` Shared Helpers & Promote Cross-World Knowledge

`doctrine.ts` runs in NatLang's native TypeScript runtime with `ctx.lib` pre-loaded from `domains/game-arenas/lib/shared.ts` (configurable via `--lib-dir`):
- `ctx.lib.phase(ctx.tick, ctx.maxTicks)` — returns `'early' | 'mid' | 'late'`.
- `ctx.lib.trackFog(ctx.state, ctx.nodes, ctx.visibleEnemies, ctx.tick)` — returns `{ seenNodes, lastSeenEnemies, unexploredAdj }`.
- `ctx.lib.rankTargets(items, scorer, limit?)` — deterministic top-K ranking with stable tie-breaking.
- `ctx.lib.profileRivals(ctx.state, ctx.events, ctx.mailbox, ctx.factionId)` — rolling `{ actions, aggression, economy, lastTick }` rival profiles.
- `ctx.lib.safeAct(ctx, acts, proposal, maxActions?)` — checks action cap, `meta.cost` affordability, and same-tick deduplication.
- `ctx.lib.compactEvidence(obj, maxKeys?)` — builds compact, rounded numeric/boolean evidence for weak workers.
- `ctx.lib.chooseDiverseAction(ctx.state, candidates, maxStreak?)` — balances value against spam-streak decay.

When you discover a general tactical helper that works across multiple worlds or engine families, promote it cleanly (pure deterministic TypeScript, zero Node/host APIs) into `domains/game-arenas/lib/shared.ts` so future doctrines across all 15 families inherit it on `ctx.lib`.

## 5. Author Conditional `<360`-Char `worker_directives.json` Playbooks

Subordinate specialists receive **specialist-only local intel cues** (such as `hazard_imminent`, `pivot_soon`, `leader_gap`, `rival_posture`, `spam_risk`, `regime_hint`, `opportunity_tag`) that `doctrine.ts` does not directly see—making well-directed delegation genuinely valuable:
- Keep `worker_directives.json` a strict JSON object mapping each exact `WorkerRole` from `types.d.ts` / `API_REFERENCE.md` to a single string **strictly under 360 characters** (aim for 160–320 chars).
- Write **conditional rules** that react to both `evidence` metrics and specialist intel cues:
  - Numeric/string comparisons: `if <key> >= <num> prioritize <opt>`, `if <key> <= <num> avoid <opt>` (supports `>=`, `<=`, `==`, `!=`, `>`, `<`, `=`).
  - Boolean/signal triggers: `when <signal> prioritize <opt>`, `when <signal> avoid <opt>`, `when !signal prioritize <opt>`.
  - Fallback anchors: pair `prioritize`/`prefer` tokens with `avoid`/`never` guards matching the exact option strings passed to `ctx.delegate(...)`.
- Example: `"if tick >= 18 prioritize endgame_push; when hazard_imminent prioritize shield_supply; when spam_risk avoid repeat_raid; prefer balanced_expand; avoid reckless_charge."`
- Pass compact `ctx.lib.compactEvidence(...)` objects (never raw `ctx.nodes` arrays).

## 6. Generalize Across Worlds & Re-Verify

Avoid hardcoding single-world map/node IDs; compute targets dynamically from `ctx.nodes`, `ctx.units`, `ctx.extra`, and `ctx.lib` so your doctrine transfers cleanly across `--multi-world` evaluations and `--opponent-pool` Hall-of-Fame matches. Update `strategy.md` with your phase plan, discovered regime mechanics, safety floors, and worker role playbooks, then confirm `ok: true` with zero runtime errors, high legality, active delegation, and positive baseline lift.
