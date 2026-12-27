# API Reference — Continental Blackstart Convergence (`cyber-grid-wars`)

> **Family**: Cyber Grid Wars | **World**: `cyb-12-continental-blackstart-holdout` | **Faction**: `blue_soc` | **Ticks**: 24
> **Scoring**: Blue Coalition: Prevent cascading continental blackout and data theft under tri-actor assault. Attackers: Dominate control, disruption, and exfiltration. Key mechanics: Strict Asymmetric Fog-of-War (Topology Discovery & Stealth Implants), Deceptive Honeypots & Counter-Intelligence Exposure, Autonomous Worm Propagation & Vulnerability Drift, Forensic Telemetry with False Positives & DDoS Noise, Credential Escalation via Auth Vaults & Service Uptime Economy, Coalition Threat-Intel Sharing & Weak-Worker Tactical Delegation.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"compute":14,"maxCompute":24,"honeyKits":3,"intel":10}`
- **`ctx.nodes[0]` fields** (19): `id, name, type, tier, criticality, neighbors, patchLevel, vulnSurface, integrity, uptime, isolated, ddosLoad, dataRemaining, isHoneypot, honeypotTrips, lastScannedTick, alertLevel, alertCount, detectedImplants`
  - Sample: `{"id":"n01_edge","name":"Edge Gateway-01","type":"edge_gateway","tier":0,"criticality":2,"neighbors":"[5 items]","patchLevel":1,"vulnSurface":67,"integrity":100,"uptime":100,"isolated":false,"ddosLoad":0,"_moreKeys":7}`
- **`ctx.units[0]` fields** (4): `id, role, name, status`
  - Sample: `{"id":"blue_soc_hunt","role":"threat_hunter","name":"SIEM Threat Hunter","status":"ready"}`
- **`ctx.extra` keys** (16): `side, role, gridUptime, alerts, totalExfiltrated, honeypotCount, activeRulesCount, worldEvent, reputation, cohesionBand, secretAgenda, synergiesTriggered, recentSynergies, telemetryStream, attackGraph, api`
  - Sample: `{"side":"blue","role":"soc_analyst","gridUptime":100,"alerts":[],"totalExfiltrated":0,"honeypotCount":3,"activeRulesCount":0,"worldEvent":null,"reputation":55,"cohesionBand":"steady","secretAgenda":{"id":"zero_trust_shield","title":"Zero...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (15)
- `cover_tracks`: `ctx.act('cover_tracks', { target: exposed.id })`
- `ddos`: `ctx.act('ddos', { target: ddosTarget.id })`
- `deploy_honeypot`: `ctx.act('deploy_honeypot', { target: anchor.id })`
- `deploy_rule`: `ctx.act('deploy_rule', { target: rc.id, meta: { maxEntropy: adaptiveMaxEntropy, blockPort, alertThreshold: 2 }, })`
- `exfiltrate`: `ctx.act('exfiltrate', { target: n.id, meta: usePoly ? { obfuscate: true, targetPort: mimicPort } : undefined, })`
- `exploit`: `ctx.act('exploit', { target: entry.id, meta: payloadMetaFor(entry, false), })`
- `isolate_node`: `ctx.act('isolate_node', { target: wormNode.id })`
- `lateral_move`: `ctx.act('lateral_move', { from: pivot.id, target: tgt.id, meta: payloadMetaFor(tgt, false), })`
- `patch_node`: `ctx.act('patch_node', { target: n.id })`
- `plant_backdoor`: `ctx.act('plant_backdoor', { target: needBd.id, meta: { worm: false } })`
- `purge_implant`: `ctx.act('purge_implant', { target: n.id })`
- `recon`: `ctx.act('recon', { target: frontier[0].id })`
- `restore_service`: `ctx.act('restore_service', { target: n.id })`
- `scan_node`: `ctx.act('scan_node', { target: n.id })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `soc_lead`, `exploit_dev`, `netops`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-12-continental-blackstart-holdout --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
