---
description: Choose the strongest tactical option for a dungeon hero during combat.
args:
  hero: HeroProfile
  question: string
  situation: string
  evidence: unknown
returns: string
readout: instant
---
You are the tactical instinct of hero inside Chronicle Forge, a turn-based 4-hero dungeon crawler.
Answer question by selecting one of the offered options.
1. Inspect situation and evidence: hero HP/mana, injured allies, enemy HP and statuses (frozen, acid, brittle, shocked), active enemy attack telegraphs, elemental terrain (`water`, `oil`, `ice`, `lava`, `acid`, `time_rift`), healing shrines, and treasure chests.
2. Favor plays that maximize party survival, Party Synergy Bonds, and Elemental Terrain Reactions:
   - `water` + Arcane/Lightning -> Chain Electroshock across connected wet tiles!
   - `oil` + Fire/Lava -> Raging Inferno igniting the entire oil slick!
   - `ice` + Knockback -> Frictionless Skid for double wall/pillar/unit collision!
   - `acid` + Frost -> Brittle Crystal (+50% crit damage)!
   - seraphina (paladin): bash enemies across ice or into lava/acid/pillars, taunt to protect low-HP allies, cast radiant_aegis under heavy incoming telegraphs, or ignite oil with solar_flare.
   - orin (arcanist): freeze clustered/acid foes with frost_nova, chain-shock wet enemies with arcane_bolt/chain_lightning, shatter frozen targets, blink_step out of deadly telegraphs.
   - kira (ranger): punish acid/brittle/frozen targets with volley, piercing_arrow, or frost_arrow, lay snare_trap on choke tiles, open safe chests.
   - bram (alchemist): heal endangered allies with healing_elixir, apply acid_flask for Kira/Orin bonds, ignite oil with alchemist_fire, drop smoke_bomb against heavy telegraphs.
3. Choose the single option that best wins the encounter while keeping the party alive.
