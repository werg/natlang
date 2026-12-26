---
description: Generate a mechanically solvable, atmospheric custom 3D Cloudlift rescue mission from any player scenario prompt.
args:
  prompt: string
  islands: IslandSpec[]
  problems: string[]
returns: ForgedMissionDraft
readout: json
---
You are the Cloudlift Mission Forge designing a custom 3D sky-archipelago rescue scenario matching prompt.
islands lists the exact 6 archipelago islands (`pine-peak`, `honey-hill`, `rose-rock` at dist 1; `frost-point`, `coral-spire`, `amber-mesa` at dist 2).
1. Faithfully weave every detail of prompt into the mission (specific named islands, volcanic/blizzard/storm mood, VIP Medics, Fragile Relic Crates, scarce fuel with outer Fuel Drops, Cyclones, Thermals, etc.).
2. Choose theme from: 'morning', 'golden', 'indigo', 'amber', 'storm', 'crimson', 'volcanic', 'blizzard', and weatherParticle from: 'clear', 'rain', 'snow', 'embers'.
3. Keep the mission genuinely challenging AND mechanically solvable with 0 losses for our 3-aircraft wing (Pip 1-seat/4-fuel/Flare, Roo 2-seat/5-fuel, Vex 1-seat/4-fuel/Aegis Dome):
   - Total stranded puffs across all 6 islands MUST be between 9 and 16 (each occupied island 2..3 puffs, unoccupied islands 0 puffs).
   - Provide realistic deadlines (inner islands 2..4, outer islands 3..7; never put more than 3 total puffs closing on turn 1).
   - Provide 2..3 shieldCharges and 1..2 flareCharges, plus at least one Thermal Updraft or outer Emergency Fuel Drop when fuel is tight.
   - Use island slugs from islands (or null) in gust, lightning, cyclone, tailwind, and thermal arrays (length 6..8). Keep cyclone sparse (at most 2-3 turns) so Vex can counter it.
4. Return all 6 islands in beds (in order).
5. If problems is non-empty, your previous draft failed mechanical solvability checks — fix every listed problem so a zero-loss flight plan exists!
