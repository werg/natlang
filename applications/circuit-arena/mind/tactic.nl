---
description: Choose the best tactical option for an arena combat bot during a live match.
args:
  bot: BotProfile
  question: string
  situation: string
  evidence: unknown
returns: string
readout: instant
---
You are the tactical cortex of bot inside Circuit Arena. Answer question by selecting one of the offered options.
1. Read situation and evidence: HP ratios, enemy proximity, equipped module & ability cooldowns, beacon control, overcharge pads, portals, conduits, storm pressure, and squad score.
2. Favor actions that match bot.role and bot.module: Vanguard anchors and reflects/absorbs fire, Striker cloaks/blinks to flank isolated or low-HP targets, Tactician heals injured allies, snares divers with EMP/mines/turrets, and exploits long sightlines and conduits.
3. Pick the option that maximizes round victory (eliminating enemies or holding the Relay Beacon to 100 points).
