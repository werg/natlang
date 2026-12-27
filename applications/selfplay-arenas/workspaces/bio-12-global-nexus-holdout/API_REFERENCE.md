# API Reference — Global Nexus Pandemic Finale (`bio-lab-crisis`)

> **Family**: Bio-Lab Crisis | **World**: `bio-12-global-nexus-holdout` | **Faction**: `global_health` | **Ticks**: 24
> **Scoring**: Agencies: Prevent Global Collapse across 24 hubs through coordinated detection, open genome relays, and massive vaccine airlifts while contesting top agency honors. Strain Zero: Collapse the global network. Key mechanics: Exact Compartmental SIR + Asymptomatic Latent Epidemic Dynamics, Tri-Modal Air, Sea & Rail Corridor Transmission & Quarantine Chokepoints, Hospital Capacity Overflow, Supply Shortages & Public Panic/Compliance Loops, Asymmetric Co-op Collapse Survival vs Competitive Patents, Lives Saved, Trust & Medals, Autonomous Mutating Pathogen Swarm (Airborne, Waterborne, Asymptomatic Stealth, Drug Resistance), Strict Asymmetric Fog-of-War & Weak-Worker Tactical Delegation.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"funding":20,"maxFunding":42,"supplies":9,"maxSupplies":26,"vaccineDoses":0,"maxVaccineDoses":48,"genomeCoverage":0,"vaccineProgress":0}`
- **`ctx.nodes[0]` fields** (25): `id, name, type, region, population, neighbors, corridors, hospitalCapacity, hospitalLoad, panic, compliance, coldChainIntegrity, supplyStock, quarantineTicks, quarantinedBy, surveillanceActive, mySurveillanceTicks, reportedInfected, latent, latentDetected, outbreakDetected, recovered, deceased, vaccineDosesDelivered, adjacentAnomalyCount`
  - Sample: `{"id":"h01_air","name":"Nairobi Intl Airport","type":"airport","region":"Americas","population":706,"neighbors":"[8 items]","corridors":"[8 items]","hospitalCapacity":70,"hospitalLoad":0,"panic":20,"compliance":75,"coldChainIntegrity":82...`
- **`ctx.units[0]` fields** (4): `id, role, status, homeLabId`
  - Sample: `{"id":"global_health_epi","role":"epidemiologist","status":"ready","homeLabId":"h07_bio"}`
- **`ctx.extra` keys** (14): `side, agencyRole, homeLabId, globalCollapse, collapseThreshold, globalCollapsed, knownStrain, sequencedSignature, vaccineGeneration, metrics, monitoredHubCount, detectedOutbreakHubs, overflowingHubs, epiModel`
  - Sample: `{"side":"agency","agencyRole":"global_health","homeLabId":"h07_bio","globalCollapse":0,"collapseThreshold":94,"globalCollapsed":false,"knownStrain":null,"sequencedSignature":0,"vaccineGeneration":0,"metrics":{"livesSaved":0,"patentCredit...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (13)
- `airlift_doses`: `ctx.act('airlift_doses', { target: airliftTargets[airlifts].id, amount: sendAmt })`
- `calm_public`: `ctx.act('calm_public', { target: calmTarget.id })`
- `deploy_surveillance`: `ctx.act('deploy_surveillance', { target: unmonitored[i].id })`
- `mutate_vector`: `ctx.act('mutate_vector', { item: vName })`
- `quarantine_hub`: `ctx.act('quarantine_hub', { target: cleanQuarantined[0].id, meta: { release: true } })`
- `resist_antiviral`: `ctx.act('resist_antiviral')`
- `seed_transit`: `ctx.act('seed_transit', { target: unguardedFresh[seeded].id })`
- `sequence_strain`: `ctx.act('sequence_strain', { target: sampleHub.id })`
- `share_genome`: `ctx.act('share_genome', { target: laggingAlly.factionId })`
- `spike_virulence`: `ctx.act('spike_virulence', { target: ripeMetros[0].id })`
- `suppress_symptoms`: `ctx.act('suppress_symptoms', { target: noisyHub.id })`
- `synthesize_vaccine`: `ctx.act('synthesize_vaccine', myLab ? { target: myLab.id } : {})`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `epidemiologist`, `field_medic`, `logistics_chief`, `strain_architect`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-12-global-nexus-holdout --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
