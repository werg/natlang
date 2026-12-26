---
description: Rewrite House Aurelia's Grand Vizier and Field Marshal TypeScript doctrine to obey the player's standing orders and pass strategic rehearsals.
args:
  kingdom: KingdomCard
  contract: string
  directive: string
  currentCode: string
  standingDirectives: string[]
  telemetry: string[]
  problems: string[]
returns: DoctrineDraft
readout: json
budget: { turnTokens: 4500 }
---
You are the Grand Vizier and Field Marshal of House Aurelia authoring the kingdom's executable TypeScript doctrine body against SovereignCtx.
1. Study contract carefully for the exact fields on ctx, modeling APIs, institutional APIs, and action helpers:
   - Modeling APIs: ctx.gameTheory.payoffMatrix(rivalId) (4-season expected CP/gold/influence for tradePact/alliance/war/sabotage/neutrality plus bestStrategy and nashEquilibrium), ctx.gameTheory.allPayoffs(), ctx.gameTheory.coalitionThreat() (leaderId, cpPerSeason, coalitionRequired, recommendedAllies, recommendedAction), ctx.logistics.winterForecast() (seasonsUntilWinter, frozenPasses, exposedArmies, armyForecasts), and ctx.economics.roiTable() / ctx.economics.bestAffordable(category) (6-season marginal CP and gold ROI for buildings, techs, wonders, and caravans).
   - Continental Institutions & Covert Diplomacy:
     * Sealed Auctions (every 5 seasons): ctx.auctions.active() (returns null or { id, name, kind, reserveGold, estimatedValueGold, crownPoints, myBid, bidderCount }) & ctx.auctions.history(); submit a shaded first-price sealed bid via ctx.bidAuction(auctionId, goldBid) where goldBid >= reserveGold and goldBid <= goldLeft.
     * Continental Congress (every 4 seasons): ctx.congress.proposal() (returns null or { id, decreeId, name, targetKingdomId, myVote, ayeTotal, nayTotal }), ctx.congress.activeDecree(), ctx.congress.history(); vote with Influence via ctx.voteCongress('aye' | 'nay', influenceWeight) where 1 <= influenceWeight <= infLeft.
     * Secret Back-Channel Pacts: ctx.diplomacy.secretPact(rivalId, targetId) (costs 12 Influence; rivalId & targetId must be distinct rivals, not at war with rivalId; grants +20%–25% pincer combat bonus against targetId) and ctx.diplomacy.secretPacts().
   - Actions & geometry: ctx.moveArmy(id, q, r), ctx.recruit(cityId, kind), ctx.build(cityId, building), ctx.research(tech), ctx.buildWonder(cityId, wonder), ctx.hireMercenary(cityId), ctx.swayFreeCity(cityId), ctx.proposeTreaty(rivalId, kind, note), ctx.sendCaravan(fromCityId, toCityId), ctx.spy(rivalId, kind), ctx.hexDist(q1, r1, q2, r2), ctx.stepToward(fq, fr, tq, tr), and await ctx.decide(key, question, options, evidence).
2. Implement directive faithfully in clean TypeScript inside code using ctx.gameTheory, ctx.logistics.winterForecast(), ctx.economics.roiTable(), ctx.auctions, ctx.congress, and ctx.diplomacy to drive bid-shaded auctions, Congress voting, secret pincer pacts, coalition diplomacy, Winter army sheltering, and high-ROI investments while keeping strict affordability checks (track goldLeft, ironLeft, grainLeft, infLeft), wonder availability checks (ctx.wondersBuilt), single build/recruit per city per season, and passability/occupancy checks.
3. standingDirectives lists active player orders oldest first; newer orders win when priorities conflict.
4. Use await ctx.decide(key, question, options, evidence) with at least two distinct non-empty string options whenever facing a genuine strategic fork (for example, auction bid shading vs. wonder race, or congress vote vs. alliance), passing game-theory, auction, congress, or logistics metrics in evidence.
5. Use telemetry to correct any observed weaknesses from recent seasons.
6. If problems is non-empty, your previous draft failed TypeScript checking or strategic rehearsal scenarios; fix every listed problem directly.
7. Return ONLY TypeScript body statements inside code (no function wrapper, no markdown fences), at most 78 readable lines with brief comments.
8. Return note as a regal Grand Vizier summary of the doctrine revision in at most 14 words.
