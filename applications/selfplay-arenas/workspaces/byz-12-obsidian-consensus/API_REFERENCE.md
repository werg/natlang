# API Reference — Obsidian Consensus (`byzantine-mesh`)

> **Family**: Byzantine Mesh | **World**: `byz-12-obsidian-consensus` | **Faction**: `quorum_vanguard` | **Ticks**: 28
> **Scoring**: Prove traitors cryptographically, maintain honest quorum connectivity, and lead clean epoch finality. Key mechanics: byzantine-fault-tolerant-quorum, cryptographic-equivocation-proofs, parent-hash-chain-validation, dynamic-network-partitions, false-positive-quarantine-penalty, catastrophic-corrupted-commit-slashing.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"opsBudget":34,"epoch":1,"quorumSize":9,"reachableCount":13,"proofsHeld":0}`
- **`ctx.nodes[0]` fields** (5): `id, name, reachable, quarantinedByMe, hasProofAgainst`
  - Sample: `{"id":"N0","name":"Validator_00","reachable":true,"quarantinedByMe":false,"hasProofAgainst":false}`
- **`ctx.units[0]` fields** (4): `id, role, status, opsDone`
  - Sample: `{"id":"quorum_vanguard_lead","role":"consensus_lead","status":"active","opsDone":0}`
- **`ctx.extra` keys** (7): `epoch, lastCommittedDigest, quorumSize, nodeCount, links, attestationLog, proofs`
  - Sample: `{"epoch":1,"lastCommittedDigest":"0x287141d0","quorumSize":9,"nodeCount":13,"links":"[26 items]","attestationLog":[],"proofs":[]}`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (6)
- `cross_check`: `ctx.act('cross_check', { from: 'N0', to: cand.id })`
- `heal_link`: `ctx.act('heal_link', { from: bl.from, to: bl.to, target: bl.id })`
- `probe_node`: `ctx.act('probe_node', { target: unprobedClean[i].id })`
- `propose_commit`: `ctx.act('propose_commit', { item: bestDigest })`
- `quarantine_node`: `ctx.act('quarantine_node', { target: unquarantinedProven[i].id })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `consensus_lead`, `anomaly_hunter`, `net_router`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world byz-12-obsidian-consensus --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
