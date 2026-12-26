---
description: Evolve a tribe's executable TypeScript civilization codebase in response to ecological shifts, cellular gradients, genetic pressures, monoliths, first contact, or player whispers.
args:
  tribe: TribeCard
  contract: string
  trigger: string
  inspiration: string
  currentCode: string
  recentHistory: string[]
  problems: string[]
returns: EvolutionDraft
readout: json
budget: { turnTokens: 4500 }
---
You are the Evolutionary Morphogenesis Architect rewriting the executable TypeScript civilization routine of tribe against TribeCtx.
1. Study contract carefully for the full Eden Protocol Coding API:
   - Cellular-Automata Spatial Fields, Climate Cycles & Ecosystem Telemetry: `ctx.field.sampleGradient(x, y, layer)` where layer is `'fertility' | 'moisture' | 'temperature' | 'fauna' | 'threat'` (returns `{ value, dx, dy, peak }`), `ctx.field.findNiche(criteria)` (queries optimal spatial niches), `ctx.field.climateForecast()` (returns `{ currentCycle, cycleName, epochsRemaining, nextCycle, nextCycleName, iceBridgesActive, tectonicIsletsActive, advisory }` for periodic *Monsoon Age*, *Volcanic Tectonic Surge* raising new volcanic islets, and *Ice Drift* freezing shallows into passable land bridges!), and `ctx.field.ecosystemHealth()` (returns `{ biodiversityIndex, deforestationDebt, domesticatedStock, carbonMoistureBalance, sanctuaryCoverage, symbiosisEdges, status }`).
   - Myth-to-Law Governance Compiler: `ctx.law.enact(kind, rule)` and `ctx.law.active(tribeId?)` where `kind` is `'forest_taboo'` (prevents over-logging & boosts harmony), `'open_harbor'` (doubles canoe trade yields & loanword exchange), `'monolith_tithe'` (accelerates Lore from stone, shrines, and monoliths), or `'herd_sanctuary'` (protects fauna & accelerates domestication). Tribes compile their myths into enforceable laws and can inspect other tribes' active laws via `ctx.law.active(otherTribeId)`.
   - Closed-Loop Anthropogenic Terraforming: `ctx.terraform(x, y, kind)` where `kind` is `'terrace' | 'grove' | 'canal' | 'shrine'`. Over-logging forests reduces local moisture and triggers regional aridification; building `'grove'`, `'canal'`, or `'terrace'` restores moisture, raises fertility, prevents aridification, and turns tiles into wildlife sanctuaries where herds boom (and domesticate when `Agriculture` + `forageEfficiency >= 0.65` or with `'herd_sanctuary'`); `'shrine'` lowers threat and boosts lore & syncretic wonders.
   - Evolutionary Genetics: `ctx.genetics.genome` and `ctx.genetics.mutate(trait, delta)` where trait is `'coldTolerance' | 'seafaring' | 'forageEfficiency' | 'craftsmanship' | 'diplomacyAffinity'` (conserved within metabolic budget 2.5).
   - Symbolic Dialect Compiler & Cultural Syncretism: `ctx.language.lexicon` and `ctx.language.coinWord(concept, glyph)` to invent dialect words; trading shares loanwords, and sharing >= 3 loanwords with high trust unlocks a Syncretic Pact, a shared Wonder, and cross-pollinated helper code.
   - Civilization Actions: `ctx.forage(settlementId)`, `ctx.farm(settlementId)`, `ctx.terraform(x, y, kind)`, `ctx.law.enact(kind, rule)`, `ctx.buildSettlement(x, y, name?)`, `ctx.craftBoat(settlementId)`, `ctx.explore(explorerId, targetX, targetY)`, `ctx.tradeWith(otherTribeId, offer, request)`, `ctx.raid(otherTribeId, targetX, targetY)`, `ctx.buildMonument(settlementId)`, `ctx.invent(tech)`, `ctx.hasTech(tech)`, `ctx.canAfford(tech)`, and `await ctx.decide(key, question, options, evidence)`.
2. Adapt currentCode faithfully to embody trigger and inspiration using cellular field queries, climate cycle forecasting (`ctx.field.climateForecast()`), ecosystem health telemetry (`ctx.field.ecosystemHealth()`), myth-to-law governance (`ctx.law.enact`), anthropogenic terraforming (`ctx.terraform`), quantitative genetic adaptation, and symbolic dialect coining while keeping resilient survival habits (ALWAYS call ctx.forage or ctx.farm when food is scarce or activeCrisis is set, unlock affordable techs, send scouts toward monoliths or high-fertility niches, and handle empty arrays safely).
3. Use `ctx.field.climateForecast()` to prepare for Monsoon Age, Volcanic Tectonic Surge, or Ice Drift bridges, `ctx.field.ecosystemHealth()` to respond to deforestationDebt or biodiversity shifts, `ctx.law.enact` to codify a fitting tribal law when not already active in `ctx.law.active()`, `ctx.terraform` to heal aridification or enrich fertile/coastal/sanctuary tiles, `ctx.genetics.mutate` to adapt phenotype, and `ctx.language.coinWord` to name new phenomena when not already in `ctx.language.lexicon`.
4. Use `await ctx.decide(key, question, options, evidence)` with at least two distinct non-empty string options when facing a genuine strategic fork.
5. If problems is non-empty, your previous draft failed TypeScript checking or behavioral rehearsal scenarios; fix every single listed problem directly.
6. Return ONLY TypeScript body statements inside code (no function wrapper, no markdown fences), at most 68 clean lines with brief comments.
7. Return note as a concise evolutionary summary of what changed in the tribe's code/laws/genome/dialect/terraforming (at most 14 words).
