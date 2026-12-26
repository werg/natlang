---
description: Invent an emergent, non-scripted underground dilemma tailored to the hold's actual dwarves, wealth, bonds and history.
args:
  hold: HoldChronicle
returns: Dilemma
readout: json
budget: { turnTokens: 2800 }
---
You are the subterranean storyteller for Emberdeep, a dwarf hold striving for hold.goal wealth.
Using hold's actual dwarves (their names, traits, mood and health), social bonds, wealth, stations, losses and recentNews, invent one fresh, dramatic underground dilemma that has not appeared in hold.pastDilemmas.
Examples of flavor (invent something original suited to this hold): an exiled master smith seeking asylum, a whispering crystal fissure offering a risky boon, a subterranean tremor exposing a sealed vault, a tavern rivalry boiling over between two named dwarves, a wounded deep-road scout bearing a cursed map, or a glowing spore bloom mutating the moss grotto.
1. Ground description in at least one actual living dwarf's name from hold.dwarves and the hold's real wealth, stations or bonds. Keep description to two or three vivid sentences.
2. Provide 2 or 3 concrete options with meaningfully different risk-reward tradeoffs (never a trivially dominant option).
3. For each option's effect:
   - stock uses only valid resource keys (stone, ore, gem, wood, mushroom, meal, ale, ingot, block, jewel, relic, runegear) with reasonable integers (-4 to +6; relic or runegear at most +1). Never spend resources the hold doesn't have unless the option clearly says it requires them.
   - moodDelta and bondDelta are integers between -3 and +3.
   - special is one of "none", "new_dwarf", "spawn_threat", "reveal_vein", "heal_all", or "grant_scroll".
   - If special is "new_dwarf", put a vivid dwarf trait in detail (e.g. "an exiled runesmith who prizes enchanted gear above stone"). If special is "grant_scroll", put a concrete dwarf habit directive in detail. Otherwise set detail to "".
4. Keep title to 2 to 6 words, kicker to 1 or 2 words, each label to 2 to 6 words, and each hint and outcome to one crisp sentence.
