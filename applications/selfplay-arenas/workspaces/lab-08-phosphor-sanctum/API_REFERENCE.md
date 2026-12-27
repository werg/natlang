# API Reference — Phosphor Sanctum (`causal-alchemy-lab`)

> **Family**: Causal Alchemy Lab | **World**: `lab-08-phosphor-sanctum` | **Faction**: `aether_collegium` | **Ticks**: 28
> **Scoring**: Isolate both confounders, avoid false-patent retractions, and synthesize high-purity phosphor compounds. Key mechanics: hidden-structural-causal-model, pearl-do-interventions, unobserved-confounders, nonlinear-catalytic-interactions, falsifiable-law-patents, forward-scm-target-synthesis.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"labBudget":52,"probesRun":0,"obsSamplesTaken":0,"shieldTokens":0,"trueLawClaims":0,"falseLawClaims":0}`
- **`ctx.nodes[0]` fields** (5): `id, name, index, isSynthesisTarget, publicPatentsTouching`
  - Sample: `{"id":"R0","name":"Aetheris","index":0,"isSynthesisTarget":false,"publicPatentsTouching":0}`
- **`ctx.units[0]` fields** (5): `id, role, status, probesRun, shieldTokens`
  - Sample: `{"id":"aether_collegium_exp","role":"experimentalist","status":"active","probesRun":0,"shieldTokens":0}`
- **`ctx.extra` keys** (7): `reagentCount, noiseStdHint, targets, labLog, myPatents, publicPatents, isolatedConfounders`
  - Sample: `{"reagentCount":9,"noiseStdHint":0.15,"targets":"[2 items]","labLog":[],"myPatents":[],"publicPatents":[],"isolatedConfounders":[]}`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (7)
- `audit_patent`: `ctx.act('audit_patent', { target: pat.id })`
- `isolate_confounder`: `ctx.act('isolate_confounder', { from: u, to: v })`
- `observe_system`: `ctx.act('observe_system', {})`
- `run_probe`: `ctx.act('run_probe', { target: a, amount: 1.6, meta: { secondTarget: b, secondAmount: 1.6 } })`
- `submit_law_claim`: `ctx.act('submit_law_claim', { from: u, to: v, item: sign, meta: { strengthBand } })`
- `synthesize_target`: `ctx.act('synthesize_target', { target: tSpec.id, meta: { interventions: doVec } })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `experimentalist`, `theorist`, `synthesizer`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world lab-08-phosphor-sanctum --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
