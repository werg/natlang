# API Reference — Strain Zero: Continental Rail Breakout (`bio-lab-crisis`)

> **Family**: Bio-Lab Crisis | **World**: `bio-04-strain-zero-awakening` | **Faction**: `strain_zero` | **Ticks**: 22
> **Scoring**: Strain Zero: Evolve stealth and resistance, seed unguarded rail borders, and trigger hospital overflow collapse. Agencies: Lock down borders, sequence, and eradicate the breakout. Key mechanics: Exact Compartmental SIR + Asymptomatic Latent Epidemic Dynamics, Tri-Modal Air, Sea & Rail Corridor Transmission & Quarantine Chokepoints, Hospital Capacity Overflow, Supply Shortages & Public Panic/Compliance Loops, Asymmetric Co-op Collapse Survival vs Competitive Patents, Lives Saved, Trust & Medals, Autonomous Mutating Pathogen Swarm (Airborne, Waterborne, Asymptomatic Stealth, Drug Resistance), Strict Asymmetric Fog-of-War & Weak-Worker Tactical Delegation.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"mutagen":12,"maxMutagen":34,"biomass":14,"maxBiomass":42}`
- **`ctx.nodes[0]` fields** (20): `id, name, type, region, population, hostDensity, neighbors, corridors, susceptible, latent, infected, recovered, deceased, hospitalCapacity, hospitalLoad, panic, compliance, quarantineTicks, unguarded, surveillanceDetected`
  - Sample: `{"id":"h01_air","name":"Dakar Intl Airport","type":"airport","region":"WestSteppe","population":717,"hostDensity":1.2,"neighbors":"[8 items]","corridors":"[8 items]","susceptible":717,"latent":0,"infected":0,"recovered":0,"_moreKeys":8}`
- **`ctx.units[0]` fields** (3): `id, role, status`
  - Sample: `{"id":"strain_zero_arch","role":"strain_architect","status":"evolving"}`
- **`ctx.extra` keys** (14): `side, vectors, virulence, suppressionTicks, genomeSignature, antigenicDrift, globalCollapse, collapseThreshold, globalCollapsed, infectedShare, unguardedHubCount, colonizedHubCount, metrics, epiModel`
  - Sample: `{"side":"pathogen","vectors":{"airborne":1,"waterborne":0,"asymptomatic_stealth":2,"drug_resistance":1},"virulence":2,"suppressionTicks":0,"genomeSignature":1,"antigenicDrift":0,"globalCollapse":0,"collapseThreshold":92,"globalCollapsed"...`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bio-04-strain-zero-awakening --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
