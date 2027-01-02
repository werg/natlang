# Eden Protocol: Living Biosphere & Civilization Sandbox

A generative god-game archipelago and autonomous civilization evolution sandbox powered by **NatLang** and the **Tinker API**.

## Features

- **Living 28×18 Procedural Archipelago (`planet.mjs`)**: Seven biomes (`deep_ocean`, `shallows`, `sand`, `meadow`, `forest`, `mountain`, `volcano`), animated ocean currents, dynamic flora regrowth, migrating herbivore & predator herds, shifting seasons and moving storm clouds, volcanic eruption cycles, and discoverable **Ancient Monoliths**.
- **4 Autonomous Tribes with Live TypeScript Codebases (`tribe.d.ts`, `tribes.mjs`)**: **Solari**, **Tideborn**, **Mosskin**, and **Ashwalkers** each execute their own versioned TypeScript civilization routine inside an isolated Native V8 sandbox (`ctx.forage`, `ctx.farm`, `ctx.buildSettlement`, `ctx.craftBoat`, `ctx.explore`, `ctx.tradeWith`, `ctx.raid`, `ctx.buildMonument`, `ctx.invent`, `await ctx.decide(...)`).
- **Tinker API NatLang Mind (`mind/`)**:
  - `mind/instinct.nl` (`readout: instant`) — logprob-scored tribal instinct decisions surfaced in the Culture Lens.
  - `mind/evolve_tribe.nl` (`readout: json` + `semanticRepair` + `verifyBehavior`) — rewrites a tribe's TypeScript codebase when you **Whisper Inspiration**, or when a tribe discovers a Monolith or survives a drought/eruption.
  - `mind/contact.nl` (`readout: json`) — first-contact diplomacy when tribes meet across the archipelago.
  - `mind/myth.nl` (`readout: json`) — living tribal mythology and world-age chronicle entries.
- **God-Player Interactive Powers & Painterly Canvas UI (`public/`)**: Sculpt islands, summon Rain & Bloom, strike Skyfire Lightning / awaken volcanoes, drop Ancient Monoliths, Whisper Inspiration into any tribe's mind, toggle the **Biosphere / Culture Lens**, inspect live `+`/`-` codebase diffs & rehearsal badges with 1-click Rollback, and listen to serene procedural ambient Web Audio.

## Running

```bash
DEV_NODE=$(ls -d "$HOME"/.local/share/natlang-dev/node-v24*/bin 2>/dev/null | sort -V | tail -n 1)
"$DEV_NODE/node" server.mjs
# Open http://localhost:4182
```

Set `PORT=4182` (default) to customize the HTTP port, or `EDEN_MODEL=off` / `NATLANG_GAME_MODEL=off` for deterministic offline simulation without model calls.

## Testing

```bash
DEV_NODE=$(ls -d "$HOME"/.local/share/natlang-dev/node-v24*/bin 2>/dev/null | sort -V | tail -n 1)
EDEN_MODEL=off "$DEV_NODE/node" --test test.mjs
```
