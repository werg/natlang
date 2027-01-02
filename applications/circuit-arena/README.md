# Circuit Arena: Code-Bot Colosseum

A real-time 3v3 **Co-Evolutionary Tactical Mech & Drone Arena** built on **NatLang + Tinker API**. Both **Blue Squad** and **Crimson Rival** execute real TypeScript combat codebases inside Native V8 against an exact 20 Hz physics engine — complete with **ballistic & ricochet geometry (`ctx.geom.*`)**, **squad crossfire coordination (`ctx.squad.*`)**, **live opponent-behavior intel (`ctx.intel.*`)**, **autonomous mid-match live coding (`createLiveCodingLoop`)**, **cross-round Tactical Playbook (`createKnowledgeLedger`)**, **4 programmatic mech modules**, **5 dynamic arena maps + Generative Custom Arena Forge**, and a 60fps neon esports broadcast renderer.

## Quick Start

```bash
# Start on port 4176 (uses Tinker fast/architect proxies automatically)
node server.mjs

# Deterministic offline mode (no model calls)
CIRCUIT_MODEL=off node server.mjs

# Run full test suite (19 tests)
CIRCUIT_MODEL=off node --test test.mjs
```

Open `http://127.0.0.1:4176` in your browser. Click **⚡ AI vs AI Live Co-Evolution** in the broadcast header to watch both squads continuously rewrite, spar-rehearse, and counter-evolve their ballistic/ricochet scripts live with zero setup.

## Features

- **Real-Time Ballistic, Ricochet, Crossfire & Intel Primitives (`bot.d.ts`)**:
  - `ctx.geom.raycast`, `ctx.geom.leadPoint`, `ctx.geom.incomingThreats`, `ctx.geom.coverSpot`, and `ctx.geom.bankShot` (analytical wall & crystal-pillar ricochets dealing **+25% Bank-Shot damage** around cover) + `ctx.fireAtPoint`.
  - `ctx.squad.crossfireAngle` (**>75° Crossfire Break** dealing **+20% damage** and piercing Vanguard shields) & deterministic `ctx.squad.focusTarget`.
  - `ctx.intel.enemyPattern` real-time rolling kinematic classifier (`rusher`, `sniper`, `flanker`, `anchor`, `brawler`, `balanced`) surfaced live inside the Bot Code Forge Inspector.
- **Autonomous Live Coding Observatory (`⟨/⟩ Live Code`) & Syntax-Highlighted Code Forge**:
  - Both squads run continuous `createLiveCodingLoop` agents that detect missed shots, heavy incoming damage, portal ambushes, and overtime storm shifts, then synthesize, spar-test against 5 scenarios, and hot-swap verified TypeScript mid-match.
  - Full **TypeScript syntax highlighting** (keywords, `ctx.geom.*`/`ctx.squad.*`/`ctx.intel.*` calls, strings, comments) in both the live Bot Code Forge editor and `+`/`-` diff viewers across the Inspector, Live Coding Stream, and Between-Round Co-Evolution Modal.
  - Click-to-inspect directly from live coding stream cards, cortex feed items, squad deck cards, or the arena canvas.
- **4 Programmatic Mech Modules** (equippable in **⚙ Loadout Bay**):
  - **Phase Cloak** (`ctx.cloak()`): 2.5s invisibility + 60% Ambush Crit on first shot.
  - **Plasma Mine** (`ctx.dropMine(x, y)`): Proximity floor trap that blasts & snares enemies.
  - **Auto-Turret** (`ctx.deployTurret()`): Stationary rapid-fire mini-turret for 8 seconds.
  - **Phase Reflector** (`ctx.reflect()`): 1.5s energy mirror bouncing incoming projectiles back at 1.2× damage.
- **5 Dynamic Arena Maps + Generative Arena Forge** (`mind/arena_forge.nl`):
  - Built-in maps: *Classic Colosseum*, *Warp Nexus*, *Laser Crucible*, *Volt Foundry*, *Sniper Citadel*.
  - Paired **Warp Portals**, shootable **Energy Conduits** (chain-lightning AoE), **Sweeping Plasma Beams**, and a **Shrinking Overtime Storm**.
- **NatLang + Tinker Policy Architecture** (`mind/`):
  - `mind/tactic.nl` (`readout: instant`): Fast scored mid-match `await ctx.decide(...)` tactical judgments.
  - `mind/coach.nl` (`readout: json`): Routes natural-language coaching orders into per-bot rewrite directives.
  - `mind/forge.nl` (`readout: json` + `semanticRepair`): Rewrites & verifies bot TypeScript scripts before hot-swap.
  - `mind/rival.nl` (`readout: json` + `semanticRepair`): Co-Evolutionary Rival Captain emitting strategy-aware taunts and verified counter-scripts.
  - `mind/arena_forge.nl` (`readout: json` + `semanticRepair`): Synthesizes geometrically validated custom arenas from natural language.
  - `mind/commentator.nl` (`readout: json`): Live 1-line cyber-colosseum esports commentary.
- **60fps Esports Broadcast Renderer & Keyboard Controls**:
  - Velocity-assisted 60fps mech & projectile interpolation, additive bloom glow on plasma/rail/ricochet trails, fixed-pool particle culling (zero GC spikes across multi-round matches), sleek Round-Start / KO broadcast banners, tactical HUD overlay, live kill heatmap, and **0.35× Slow-Motion Dramatic Zoom** on match-ending final kills.
  - Shortcuts: `Space` Pause/Resume · `T` Tactical HUD · `H` Kill Heatmap · `C` Live Coding Stream · `1`–`6` Inspect Bot · `Esc` Close.

## Architecture

See [DECOMPOSITION.md](./DECOMPOSITION.md) for the boundary between natural-language policy functions and crisp engine mechanisms.
