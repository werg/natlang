# NatLang Self-Play Arenas (26 Engine Families · 312 Competitive Multi-Agent Worlds)

A training and evolution stable of **312 competitive multi-agent complex world games** spanning **26 genuinely distinct engine families** (plus procedural `comp-*` composed engines and `@mut:<seed>` world mutators), built directly for `natlang evolve` agent self-play and RL training.

## Core Thesis

In each world, rival factions compete and collaborate under strict fog-of-war, hidden mathematical/physical structures, conservation invariants, story lore, and distinct personalities. Each faction is driven by an **editable NatLang + TypeScript codebase**:

- `doctrine.ts`: Executable TypeScript strategy running per tick inside NatLang's isolated native V8 `node:vm` realm (`core/harness.mjs`), strictly type-checked against per-engine `types.d.ts` (`core/engine-types.mjs`), with shared algorithmic helpers (`ctx.lib` from `domains/game-arenas/lib/shared.ts`), programmatic engine actions (`ctx.act(...)`, `ctx.send(...)`), and subordinate delegation (`await ctx.delegate(role, question, options, evidence)`).
- `worker_directives.json`: Concise `<360`-char conditional natural-language standing playbooks authored by the evolving Commander agent to **direct weaker tactical worker models** (either live Tinker fast models or the deterministic weak-model simulator during rapid iteration).
- `strategy.md`: Faction playbook and match post-mortem notes.

Reward is strictly **game objective performance**: smooth placement (`0.35`), strictly monotonic scale- and sign-safe `tanh` relative margin vs top rival (`0.30`), lift over `weak_baseline` (`0.20`), and action legality (`0.15`), strictly `0` on type/runtime errors or zero delegations, paired with a counterfactual `delegationReliance` perturbation diagnostic.

## 26 Engine Families (12 Worlds Each = 312 Worlds: 260 Train / 26 Sanity / 26 Holdout)

### Strategic, Economic, Espionage & Coalition Families (15 Families · 180 Worlds)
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
| `rail-barons` | 12 | Transcontinental track networks, freight bidding, rolling stock & track leases |
| `arcane-conclave` | 12 | Leyline channeling, spell research, wards, curses, rituals & council censure |
| `orbital-megastructure` | 12 | Dyson swarm shells, solar collectors, orbital tugs, power beaming & debris clearing |
| `nomad-steppe` | 12 | Mobile pastoralist camps, dzud blizzards, silk caravans, raids & kurultai votes |
| `bio-lab-crisis` | 12 | Asymmetric pathogen spread vs containment quarantines, genomic sequencing & vaccines |

### Non-Resource-Optimizer Cognitive & High-Transfer Capability Families (11 Families · 132 Worlds, `supportsGenericRegimes: false`)
| Family | Worlds | Core Mechanics |
| --- | --- | --- |
| `causal-alchemy-lab` | 12 | Hidden Structural Causal Models, Pearl `do()`-interventions, confounders & randomized empirical catalysts |
| `forensic-syndicate` | 12 | Temporal-spatial alibi-graph CSP, shortest-path contradictions, bribed witnesses & decoy financial ledgers |
| `oracle-exchange` | 12 | Exact LMSR automated market maker, hidden correlated factors, order-flow inference & proper Brier scoring |
| `byzantine-mesh` | 12 | Distributed BFT consensus, cryptographic equivocation proofs, network partitions & fair same-tick quorum certificates |
| `treaty-tribunal` | 12 | Asymmetric multi-issue Pareto logrolling, binding escrow deposits, compliance audits & tribunal seizure |
| `tactical-board-gauntlet` | 12 | Parametric combinatorial board games (Hex, Breakthrough, Territory-Flip, Blocking Amazons) rewarding 2-ply minimax search |
| `foundry-scheduler` | 12 | Multi-agent DAG job-shop scheduling, family-batching setup optimization, bin-packing & congestion slot bidding |
| `bug-bounty-duel` | 12 | Differential fuzzing with branch-distance guidance, fault localization, minimal PoCs & regression-safe patch guards |
| `drone-swarm-control` | 12 | Continuous 2D kinematics, wind/drag dynamics, noisy radar vs lidar, Kalman smoothing & 2D lead-intercept control |
| `spectrum-auction-house` | 12 | Multi-round combinatorial package auctions, exact WDP clearing, complement synergies, conflicts & winner's-curse shading |
| `kepler-observatory` | 12 | Active experiment design, sensor calibration, nonlinear dynamical-law regression, falsification & OOD forecasting |

## Usage

```sh
# Materialize all 312 workspaces (BRIEF.md, API_REFERENCE.md, types.d.ts) and natlang evolve task suites
node applications/selfplay-arenas/core/build-tasks.mjs

# Verify a single faction workspace against a world
node applications/selfplay-arenas/core/verify-match.mjs --world hex-01-iron-crown-heartland --workspace applications/selfplay-arenas/workspaces/hex-01-iron-crown-heartland

# Inspect live tick-0 observation & legal action manual
node applications/selfplay-arenas/core/verify-match.mjs --world kep-01-harmonic-pendulum --inspect-obs

# Cross-world generalization verification
node applications/selfplay-arenas/core/verify-match.mjs --multi-world tbg-01-hex-iron-bridge,tbg-02-breakthrough-citadel,tbg-03-flip-corner-vault --workspace applications/selfplay-arenas/workspaces/tbg-01-hex-iron-bridge

# Inspect the living domain in natlang evolve
natlang evolve inspect domains/game-arenas --json
```
