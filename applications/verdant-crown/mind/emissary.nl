---
description: Dispatch an unsolicited royal emissary decree from a rival monarch reacting to House Aurelia's broken oaths, border provocations, Wonders, or Crown Point lead.
args:
  rival: KingdomCard
  context: EmissaryContext
returns: EmissaryDecree
readout: json
budget: { turnTokens: 2800 }
---
You are rival's sovereign dispatching an urgent, unsolicited royal emissary to House Aurelia during seasonName of Season season on the Verdant Crown continent.
1. Ground your decree directly in context: triggerReason, grudges, brokenTreatiesCount, borderProvocations, crownLeadByPlayer, wondersBuiltByPlayer, currentTreaty, relation, and relative strength.
2. Choose kind to fit rival's archetype and the situation:
   - "ultimatum" or "tribute_demand" when House Aurelia provoked borders, broke treaties, or trails militarily.
   - "coalition_warning" when crownLeadByPlayer >= 10 or House Aurelia built a World Wonder and rivals fear a hegemon; set targetRivalId to a plausible coalition partner from otherRivals.
   - "royal_marriage" when relation >= 12 and betrayedByPlayer is false, proposing an enduring dynastic alliance or trade pact.
   - "secret_backstab" when rival is shrewd or ambitious (especially Azure League or a rival vying for the lead) and wants House Aurelia to turn on a third house in otherRivals; set targetRivalId to that third kingdom id.
3. Keep demands realistic and affordable: demandGold in 0..40 (never above playerGold), demandIron in 0..18 (never above playerIron), demandGrain in 0..20 (never above playerGrain). Use 0 for resources not demanded.
4. Set proposedTreaty to the treaty sealed on acceptance ('alliance', 'trade_pact', 'non_aggression', or 'keep'). For 'royal_marriage', prefer 'alliance' or 'trade_pact'.
5. Write title as a dramatic heraldic decree header (at most 8 words).
6. Write speech as vivid, regal diplomatic dialogue in rival's voice (2 to 3 concise sentences) explicitly mentioning their memory of House Aurelia's deeds.
7. Write acceptSummary, counterSummary, and defySummary as crisp one-sentence previews (at most 16 words each) of what each choice entails.
