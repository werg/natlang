# NatLang Self-Play Arenas (120 Competitive Multi-Agent Worlds)

A training and evolution stable of **120 non-showcase, competitive multi-agent complex world games** spanning **10 distinct engine families**, built directly for `natlang evolve` agent self-play and Tinker RL training.

## Core Thesis

In each world, rival factions compete and collaborate under strict fog-of-war, conservation invariants, story lore, and distinct personalities. Each faction is driven by an **editable NatLang + TypeScript codebase**:

- `doctrine.ts`: Executable TypeScript strategy running per tick inside the deterministic QuickJS sandbox (`applications/routines/sandbox.mjs`), with programmatic engine actions (`ctx.act(...)`, `ctx.send(...)`) and subordinate delegation (`await ctx.delegate(role, question, options, evidence)`).
- `worker_directives.json`: Concise natural-language standing instructions authored by the evolving Commander agent to **direct weaker tactical worker models** (either live Tinker fast models or the deterministic weak-model simulator during rapid iteration).
- `strategy.md`: Faction playbook and match post-mortem notes.

Reward is strictly **game objective performance** (win rate, objective margin vs rivals, beating the starting baseline, zero runtime/type errors, and active delegation to weaker specialists).

## 10 Complex Engine Families (12 Worlds Each = 120 Worlds)

| Family | Worlds | Core Mechanics |
| --- | --- | --- |
| `grand-strategy-hex` | 12 | Continental hex territories, supply lines, fortifications, treaties & betrayal |
| `guild-markets` | 12 | Multi-city dynamic order books, caravans, futures, tariffs, smuggling & embargoes |
| `fleet-armada` | 12 | Orbital sectors, radar pings, nebula stealth, electronic jamming, escort convoys |
| `colony-frontier` | 12 | Hostile frontier mining, power grids, storm shields, wildlife swarms & rival raids |
| `syndicate-espionage` | 12 | Urban covert ops, heat/crackdown limits, dead-drops, forged intel & double agents |
| `dungeon-lords` | 12 | Asymmetric Dungeon Overlord (traps/mana/boss) vs competing 4-hero Adventuring Guilds |
| `ecological-dominion` | 12 | Multi-species food webs, pheromone trails, trait mutations, climate shifts & symbiosis |
| `maritime-archipelago` | 12 | Shifting trade winds, monsoons, naval blockades, privateer letters of marque & charts |
| `cyber-grid-wars` | 12 | Asymmetric Blue SOC defenders vs Red APT/ransomware swarms, honeypots & zero-days |
| `civic-chronicle` | 12 | City-state council politics, ward unrest, epidemics, guild strikes & coalition votes |

## Usage

```sh
# Materialize all 120 workspaces and natlang evolve task suites (train / sanity / holdout)
node applications/selfplay-arenas/core/build-tasks.mjs

# Verify a single faction workspace against a world
node applications/selfplay-arenas/core/verify-match.mjs --world hex-01-iron-isthmus --workspace applications/selfplay-arenas/workspaces/hex-01-iron-isthmus

# Inspect the living domain in natlang evolve
natlang evolve inspect domains/game-arenas --json

# Run swarm self-play evolution on Tinker API
python3 scripts/neuralese_data/tinker_game_selfplay.py swarm-step --worlds 4 --generations 2
```
