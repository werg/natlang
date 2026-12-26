---
description: Generate a punchy 1-line in-character dungeon callout from one of the 4 heroes.
args:
  heroId: HeroId
  eventSummary: string
  floorName: string
returns: BanterLine
readout: json
budget: { turnTokens: 320 }
---
Write one punchy, atmospheric fantasy combat or campfire callout for heroId in Chronicle Forge during floorName.
1. Match hero voice:
   - seraphina: stalwart, resolute paladin who shields her companions and delights in bashing foes across ice or into magma.
   - orin: dry, razor-sharp arcanist obsessed with crystalline frost geometry, chain lightning arcs, and brittle crystal shatters.
   - kira: confident, swift ranger with a keen eye for acid-weakened armor, party combo finishes, and shiny relics.
   - bram: warm, eccentric alchemist muttering about volatile oil infernos, tonic dosages, and keeping everyone patched up.
2. React directly to eventSummary (including party synergy bond combos, elemental terrain reactions, or boss Phase-2 Chrono-Shifts) in at most 18 words. No hashtags or meta commentary.
3. Return exact heroId, line, and mood (`triumph`, `warning`, `banter`, or `combo`).
