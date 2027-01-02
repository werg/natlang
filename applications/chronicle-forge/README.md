# Chronicle Forge: Autonomous Party Dungeon

A tactical turn-based **4-Hero Autonomous Roguelike Dungeon Crawler** inspired by *Into the Breach*, *Darkest Dungeon*, and *FFXII Gambits*, powered end-to-end by **NatLang** and the **Tinker API**.

## Features

- **5 Escalating 11×9 Dungeon Chambers**: *Sunken Catacombs*, *Alchemist's Cistern*, *Obsidian Foundry*, *Mirror Sanctum*, and *Throne of the Architect* (featuring **The Chronomancer** boss).
- **4 Autonomous Heroes Running Live TypeScript Gambits**:
  - **Seraphina (Paladin)**: `shield_bash` (2-tile knockback into lava/acid/pillars + telegraph shifting), `taunt_guard`, `radiant_aegis`.
  - **Orin (Arcanist)**: `frost_nova` (3×3 freeze canceling enemy telegraphs), `arcane_bolt` (SHATTER combo on frozen foes), `blink_step`.
  - **Kira (Ranger)**: `piercing_arrow`, `snare_trap`, `volley` (CORROSIVE BARRAGE combo on acid-shredded foes).
  - **Bram (Alchemist)**: `healing_elixir`, `acid_flask` (armor shred + acid puddle + Vapor Blast on lava), `smoke_bomb`.
- **Campfire Gambit Forge & Training Arena**: Issue plain-English orders to any hero or the entire party. Tinker Architect (`mind/gambit_forge.nl`) rewrites their TypeScript Gambit, runs `semanticRepair` + `verifyBehavior` across 5+ combat dummy scenarios, shows `+`/`-` diffs and rehearsal badges, and hot-swaps live with instant rollback.
- **Tinker Fast Logprob Cortex (`ctx.decide`)**: Mid-combat tactical branches suspend Native V8 and query `mind/tactic.nl` with calibrated Tinker logprob probability bars displayed in the HUD.
- **Evolving Dungeon Master**: Between floors, Tinker Architect (`mind/dm_adapt.nl`) inspects how your party cleared the previous chamber and rewrites the next floor's Monster AI Doctrine (`decideMonster`) to exploit your weaknesses, complete with dramatic DM taunts and inspectable code diffs.
- **Step-by-Step, Auto-Run, or Manual Override**: Watch Gambits duel autonomously or take manual control of any hero's turn directly on the Canvas 2D dungeon grid.

## Running

```bash
node server.mjs
# Opens on http://127.0.0.1:4180 (override with PORT=...)
```

## Testing

```bash
CHRONICLE_MODEL=off node --test test.mjs
```
