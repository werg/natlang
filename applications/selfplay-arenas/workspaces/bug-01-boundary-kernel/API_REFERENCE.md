# API Reference — Boundary Kernel Audit (`bug-bounty-duel`)

> **Family**: Bug Bounty Duel | **World**: `bug-01-boundary-kernel` | **Faction**: `zero_day_lab` | **Ticks**: 24
> **Scoring**: Discover crashing PoCs via branch-distance guidance, localize each fault class, and deploy regression-safe guards. Key mechanics: branch-distance-guided-fuzzing, differential-oracle-tracing, fault-localization-hypotheses, minimal-counterexample-pocs, regression-safe-patch-guards, overbroad-patch-regression-penalties.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"budget":44,"pocsVerified":0,"cleanGuards":0,"localizationsCorrect":0,"moduleCount":4}`
- **`ctx.nodes[0]` fields** (10): `id, name, xMin, xMax, yMin, yMax, pocFoundByMe, localizedByMe, guardedByMe, firstPocClaimed`
  - Sample: `{"id":"MOD_0","name":"Service_0","xMin":0,"xMax":40,"yMin":0,"yMax":20,"pocFoundByMe":false,"localizedByMe":false,"guardedByMe":false,"firstPocClaimed":false}`
- **`ctx.units[0]` fields** (4): `id, role, status, done`
  - Sample: `{"id":"zero_day_lab_fuz","role":"fuzzer","status":"active","done":0}`
- **`ctx.extra` keys** (7): `faultClasses, lineBands, probeModes, guardSpecs, probeLog, diffLog, publicGuards`
  - Sample: `{"faultClasses":"[4 items]","lineBands":"[3 items]","probeModes":"[3 items]","guardSpecs":"[5 items]","probeLog":[],"diffLog":[],"publicGuards":[]}`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (7)
- `challenge_guard`: `ctx.act('challenge_guard', { target: String(badRivalGuard.id), x: 1, y: 1, item: 'std' })`
- `deploy_guard`: `ctx.act('deploy_guard', { target: mid, item: g })`
- `diff_trace`: `ctx.act('diff_trace', { target: mid, x: best.x, y: best.y, item: best.mode })`
- `fuzz_probe`: `ctx.act('fuzz_probe', { target: mid, x: 20, y: 10, item: 'std' })`
- `localize_fault`: `ctx.act('localize_fault', { target: mid, item: String(dInfo.invariantHint), meta: { lineBand: String(dInfo.lineBandHint) } })`
- `submit_poc`: `ctx.act('submit_poc', { target: mid, x: best.x, y: best.y, item: best.mode })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `fuzzer`, `debugger`, `patch_auditor`
- Keep **every role directive strictly under 360 chars** and use `await ctx.delegate(role, question, options, evidence)` (max 2 delegations/tick; zero delegations fails verification).
- **Conditional playbook syntax** (evaluated against numeric/boolean keys in `evidence` + specialist-only intel cues like `hazard_imminent`, `pivot_soon`, `leader_gap`, `rival_posture`, `spam_risk`, `regime_hint`):
  - `if <key> >= <num> prioritize <option>` (supports `>=`, `<=`, `==`, `!=`, `>`, `<`, `=`)
  - `when <signal> avoid <option>` / `when <signal> prioritize <option>` / `when !signal ...`
  - Always pair `prioritize`/`prefer` anchors with `avoid`/`never` guards matching exact option tokens.
  - Example directive: `"if tick >= 18 prioritize endgame_push; when hazard_imminent prioritize defend; when spam_risk avoid repeat; prefer scout_frontier."`

## 4. Shared Tactical Library (`ctx.lib`)
- `ctx.lib.phase(ctx.tick, ctx.maxTicks)` — returns `"early" | "mid" | "late"` progress phase for timing builds vs endgame pivots.
- `ctx.lib.trackFog(ctx.state, ctx.nodes, ctx.visibleEnemies, ctx.tick)` — persists `seenNodes`, `lastSeenEnemies`, and `unexploredAdj` across fog-of-war ticks.
- `ctx.lib.rankTargets(items, scorer, limit?)` — deterministic top-K target ranking with stable tie-breaking.
- `ctx.lib.profileRivals(ctx.state, ctx.events, ctx.mailbox, ctx.factionId)` — tracks rival `{ actions, aggression, economy, lastTick }` profiles.
- `ctx.lib.safeAct(ctx, acts, proposal, maxActions?)` — guarded action push with cap, affordability (`meta.cost`), and same-tick deduplication.
- `ctx.lib.compactEvidence(obj, maxKeys?)` — trims delegation `evidence` to small high-signal numeric/boolean keys for weak workers.
- `ctx.lib.chooseDiverseAction(ctx.state, candidates, maxStreak?)` — penalizes single-action streaks to avoid hidden-regime spam decay.

## 5. Typed Runtime & Live Forensics
- `doctrine.ts` executes in NatLang's native TypeScript runtime and is strictly type-checked against **`types.d.ts`** (exact `Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, and `ctx.lib`).
- Return `ActionProposal[]` (max **12 actions/tick**); max **2 `ctx.delegate(...)` calls/tick**; guard array lookups to keep `runtimeErrors === 0`.
```sh
# Print live tick-0 observation & legal action manual JSON:
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bug-01-boundary-kernel --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
