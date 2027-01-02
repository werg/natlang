# Cloudlift: Skyward Rescue

A flagship 3D tactical air-rescue game showcasing **live NatLang-authored TypeScript Flight Doctrines** executing inside Native V8 for an autonomous 3-aircraft rescue wing, powered end-to-end by the **Tinker API**.

## The Rescue Wing
- **Pip (Agile Scout Gyro)** — 1 seat, 4 fuel, gust-immune, carries **Rescue Flares** (`+1` turn deadline), clears **Volcanic Ash Clouds** (`+60` recon), rides **Jet-Stream Corridors**, and performs **Mid-Air Tanker Relays** (`ctx.transferFuel`).
- **Roo (Heavy Twin-Rotor)** — 2 seats, 5 fuel (cut to 1 seat in unshielded gusts), excels at 2-seat hauls, **Fragile Relic** lifts under Vex escort, and outer **Emergency Fuel Drop** runs.
- **Vex (Aegis Sky-Drone)** — 1 seat, 4 fuel, deploys an **Aegis Weather Dome** neutralizing gusts, lightning, ash clouds, and intensifying **Cyclone Cells** while extending the island's deadline `+1` turn.

## Sky Ecology, Vector Aerodynamics & Live Coding Observatory
- **7 Handcrafted Missions + Seeded Endless Archipelago + Generative Mission Forge**:
  - Campaign progresses from *Sunny Strait* through *Cyclone Gauntlet*, *Eye of the Maelstrom*, and *Jet-Stream Relay* (Mission 07), plus seeded infinite waves and **Mission Forge** (`mind/mission_forge.nl`) with mechanical zero-loss solvability verification.
- **Dynamic Sky Mechanics**:
  - **Jet-Stream Corridors**: glowing sky ribbons granting **0-fuel free slingshots** (`+75` score) along the corridor and severe perpendicular crosswind shear across it.
  - **Mid-Air Fuel Tanker Relays (`ctx.transferFuel`)**: Pip or Vex siphon `+1–2` fuel mid-air to Roo along shared corridors (`+150` Wingman Synergy).
  - **Golden Thermal Updrafts** (`+1` fuel & `+1` speed next turn), **Cyclone Cell Intensification**, **Volcanic Ash-Cloud Masks**, and **Mayday Distress Drift** shifting stranded rafts between islands.
  - **Varied Cargo**: Regular Puffs, **VIP Medics** (`+250` score & `+1` Vex shield), **Fragile Relic Crates** (`+300` intact), and outer **Emergency Fuel Drops** (`+2` fuel).
- **Live Flight Computer & Auto-Fly Showcase**:
  - **TypeScript Avionics API (`pilot.d.ts`)**: `ctx.aero.vector()`, `ctx.aero.fuelIntegral()`, `ctx.aero.stormForecast()`, `ctx.aero.jetStream()`, `ctx.radio.broadcast()` / `inbox()`, `ctx.assistPartner()`, and `ctx.transferFuel()`.
  - **Syntax-Highlighted Code Observatory**: inspect and edit every pilot's live TypeScript doctrine with line numbers, dry-run Native V8 behavioral rehearsals, syntax-highlighted `+`/`-` diffs, cross-chapter Wing Playbook, 1-click rollback, autonomous self-upgrade proposals, and live SSE coding stream (`/api/coding-stream`).
  - **1-Click Auto-Fly Showcase & Quick Radio Presets**: click **▶ Auto-Fly Showcase** to watch Pip, Roo, and Vex negotiate over radio, ride Jet-Streams, and hot-swap live code, or fire 1-click cockpit radio directives.
  - **3D Visuals & Controls**: sunlit 6-biome archipelago, gliding Cloud-Whales, windmills, waterfalls, 3D Wind Field Aero Vectors (`A`), eased `Overview` / `Follow Launch` camera presets (`C`), `S/A/B/C` Efficiency Ratings, and keyboard shortcuts (`Space` launch, `1/2/3` Pip/Roo/Vex, `A` aero, `F` Flight Computer).

## Running & Testing
```bash
# Start server on http://127.0.0.1:4175
node server.mjs

# Run automated test suite (Node 24+, 26 tests)
TINY_MODEL=off node --test test.mjs

# Validate NatLang modules (0 diagnostics)
natlang check
```

Set `TINY_PORT` to override port `4175`, or `TINY_MODEL=off` to run in offline deterministic mode without Tinker inference.
