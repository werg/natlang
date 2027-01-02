# Verdant Crown: Living Diplomacy & Hex Kingdoms

A 4X hex-grid grand strategy and living diplomacy showcase where **every rival sovereign** and **your own Grand Vizier & Field Marshal** execute live, versioned TypeScript + NatLang doctrines inside isolated Native V8 sandboxes—powered end-to-end by the **Tinker API**.

## Features

- **14×10 Painted Hex Continent**: Six biomes (`plains`, `forest`, `hills`, `mountain`, `water`, `ruins`), True 4-Season World Cycle (Spring floods/grain, Summer +1 movement, Autumn +45% caravans, Winter frozen mountain passes & unsupplied attrition), drifting cloud shadows, seasonal weather particles, coastal foam shimmer, illuminated biome & realm frontier borders, elevated citadel shadows, eased unit march interpolation, and heraldic faction Coat-of-Arms badges.
- **Deep 4X & Grand-Strategy Mechanics**: Terrain-weighted combat (`scout`, `warden`, `knight`, Free Company `mercenary`), city upgrades (`granary`, `foundry`, `citadel`, `embassy`), 6 Royal Technologies, 3 Race-to-Build World Wonders, Independent Free Cities (conquer or peacefully sway), Trade Caravans, Diplomatic Treaties, Sovereign Grudge Memory, Unsolicited Royal Emissary Decrees, Espionage, Sealed Continental Auctions, Continental Congress Resolutions, Secret Back-Channel Pacts, and a 20-Season race to **120 Crown Points**.
- **Grand Vizier Code Forge (`mind/vizier_forge.nl`)**: Issue standing orders in plain English—or 1-click quick-start presets (*"Build Anti-Leader Coalition & Bid Auctions"*, *"Winter Logistics Fortress"*, *"Maritime Trade Hegemony"*). Tinker Architect synthesizes House Aurelia's TypeScript doctrine, runs `semanticRepair` + `verifyBehavior` across **5 core strategic rehearsals + your directive rehearsal**, and presents a TypeScript syntax-highlighted diff & editor before enactment (with one-click rollback).
- **Live Coding Observatory & Autonomous Sovereign Mode**: Toggle **▶ Watch Live Coding** to enable Vizier Auto-Command + Crown Lens and watch continuous live sovereign code synthesis (`GET /api/coding-stream` SSE), the 4-House Crown Points trajectory chart, 4-season Nash-equilibrium Payoff Matrix (`ctx.gameTheory`), Winter Logistics Forecast (`ctx.logistics`), and 6-season Macro-Economic ROI (`ctx.economics`).
- **Live Diplomatic Envoys & Rival Adaptation (`mind/diplomacy.nl`, `mind/emissary.nl`, `mind/rival_adapt.nl`)**: Negotiate custom treaties, answer unsolicited rival decrees (`Accept` / `Counter` / `Defy`), seal hidden pincer pacts (`ctx.diplomacy.secretPact`), and deploy spies to uncover rivals' live adapting TypeScript codebases.
- **Crown Lens & Scored Decisions (`mind/judgment.nl`)**: Visualize illuminated realm frontiers, glowing violet Secret Pact pincer arcs, Winter freeze warnings, trade routes, and live Tinker logprob decision confidences for every `await ctx.decide(...)` call.

## Quick Start

```bash
DEV_NODE=$(ls -d "$HOME"/.local/share/natlang-dev/node-v24*/bin 2>/dev/null | sort -V | tail -n 1)
cd applications/verdant-crown
"$DEV_NODE/node" server.mjs
# Open http://localhost:4179
```

## Testing

```bash
# Deterministic offline test suite (17 end-to-end & simulation tests)
VERDANT_MODEL=off "$DEV_NODE/node" --test test.mjs
```
