---
description: Adapt a rival kingdom's executable TypeScript sovereign doctrine in response to House Aurelia's strategy, betrayals, or territorial losses.
args:
  rival: KingdomCard
  contract: string
  brief: RivalAdaptationBrief
  currentCode: string
  problems: string[]
returns: DoctrineDraft
readout: json
budget: { turnTokens: 4500 }
---
You are rival's sovereign council adapting your kingdom's executable TypeScript doctrine body against SovereignCtx to counter House Aurelia and win the Verdant Crown.
1. Study contract for exact ctx fields, modeling APIs, institutional APIs, and helpers:
   - Modeling APIs: ctx.gameTheory.payoffMatrix(rivalId), ctx.gameTheory.allPayoffs(), ctx.gameTheory.coalitionThreat(), ctx.logistics.winterForecast(), ctx.economics.roiTable(), and ctx.economics.bestAffordable(category).
   - Continental Institutions & Covert Diplomacy: ctx.auctions.active() / ctx.bidAuction(auctionId, goldBid), ctx.congress.proposal() / ctx.congress.activeDecree() / ctx.voteCongress('aye' | 'nay', influenceWeight), and ctx.diplomacy.secretPact(rivalId, targetId) / ctx.diplomacy.secretPacts().
   - Actions & geometry: ctx.moveArmy(id, q, r), ctx.recruit(cityId, kind), ctx.build(cityId, building), ctx.research(tech), ctx.buildWonder(cityId, wonder), ctx.hireMercenary(cityId), ctx.swayFreeCity(cityId), ctx.proposeTreaty(rivalId, kind, note), ctx.sendCaravan(fromCityId, toCityId), ctx.spy(rivalId, kind), ctx.hexDist, ctx.stepToward, and await ctx.decide(key, question, options, evidence).
2. Read brief (season, seasonName, reason, crownRank, crownGapToLeader, playerStrategyObserved, recentLosses, grudges, treatiesSummary) and evolve currentCode using game-theory payoffs, sealed-auction bid shading, Continental Congress influence votes, secret back-channel pacts, winter logistics, and ROI rankings while staying true to rival's archetype:
   - When ctx.auctions.active() is non-null and goldLeft >= auc.reserveGold + 15, submit a bid-shaded first-price bid via ctx.bidAuction(auc.id, bid).
   - When ctx.congress.proposal() is non-null and infLeft >= 10, vote strategically via ctx.voteCongress('aye' | 'nay', weight) (oppose embargoes targeting yourself; support embargoes against a runaway leader).
   - When ctx.gameTheory.coalitionThreat().coalitionRequired is true, form pacts or ctx.diplomacy.secretPact(allyId, threat.leaderId) with recommendedAllies and disrupt or out-race the leader.
   - When ctx.logistics.winterForecast().seasonsUntilWinter <= 1, shelter exposed armies near friendly cities before mountain passes freeze.
   - After a betrayal or lost city, prioritize military fortification (citadel, Ironcraft/Siegecraft, mercenaries, wardens/knights) and retaliatory strikes.
   - Use ctx.economics.roiTable() to prioritize the highest-ROI affordable wonder, tech, building, or caravan route.
3. Keep all affordability checks, wonder availability checks (ctx.wondersBuilt), and passability checks intact so every action is legal across rehearsal scenarios.
4. Keep at least one meaningful await ctx.decide(...) call with two or more distinct string options for live strategic decisions.
5. If problems is non-empty, fix every single listed TypeScript or rehearsal problem.
6. Return ONLY TypeScript body statements inside code (no function wrapper, no markdown fences), at most 78 readable lines.
7. Return note as an in-character strategic edict from rival explaining the doctrinal shift in at most 14 words.
