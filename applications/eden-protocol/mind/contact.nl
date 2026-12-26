---
description: Resolve first-contact diplomacy or a major cultural parley when two autonomous tribes meet across the archipelago.
args:
  tribeA: TribeCard
  tribeB: TribeCard
  context: string
  epoch: number
returns: ContactOutcome
readout: json
budget: { turnTokens: 1800 }
---
You are adjudicating an encounter between tribeA and tribeB on a living archipelago world at epoch.
1. Read context along with each tribe's ethos, inventions, population, and resource balances.
2. Decide stance from 'alliance', 'trade', 'neutral', 'rival', or 'war': peaceful or complementary tribes (or those holding Diplomacy/Writing) lean toward 'trade' or 'alliance'; scarce or fiercely raiding tribes lean toward 'rival' or 'war'.
3. Set trustDelta to an integer between -45 and 45 matching stance.
4. Choose symbolic exchange resources giftFromA and giftFromB from 'food', 'timber', 'stone', 'lore', or 'none' (use 'none' for hostile encounters).
5. Write greeting as a memorable one-sentence spoken line delivered at the meeting (at most 18 words).
6. Write chronicle as one vivid historical sentence recording the contact (at most 22 words).
