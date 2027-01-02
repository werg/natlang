# Starwright: ISV Meridian

**Sci-Fi Starship Bridge & Autonomous AI-Officer Crisis Simulator** powered by NatLang and the **Tinker API**.

Chart a course across a **6-column branching generative Star Chart** to the **Homeward Hypergate** by commanding **4 autonomous NatLang-programmed Ship Officers** whose live TypeScript doctrines run directly inside isolated Native V8 sandboxes and control the ship's systems:

- **Kael (Chief Engineer)** — Reactor power routing (`shields`, `weapons`, `engines`, `lifeSupport`, `drones`), Overcharge, Emergency Coolant.
- **Voss (Tactical Officer)** — Laser & Breacher Missile targeting (`shields`, `weapons`, `engines`, `hull`), Electronic Warfare (`hackEnemy`), hold-fire discipline.
- **Nora (Damage Control AI)** — Autonomous repair drones, blast-door seals, vacuum venting, crew O2 safety, and autonomous Away-Team boarding pods (`launchAwayTeam`) for rare tech.
- **Lyra (Helmsman & Comms)** — Evasive maneuvers, countermeasure chaff flares (`deployDecoy`) drawing enemy missiles off-course, Jump Drive spooling, debris salvage sweeps, and tactical `ctx.decide()` calls.

Officers maintain live **morale, stress, trust, and interpersonal respect**, sparking contextual **Bridge Debates** during crises where the Captain can side with an officer or rewrite their doctrine.

## NatLang + Tinker Architecture

All 6 NatLang functions in `mind/` run on the Tinker API (`tinkerFastTier` & `tinkerArchitectTier` via `../routines/tiers.mjs` and `../routines/scheduler.mjs`):

- `mind/judgment.nl` (`readout: instant`) — Fast Tinker scored logprob decisions for officer `await ctx.decide(...)` calls.
- `mind/order.nl` (`readout: json`) — Parses the Captain's natural-language standing orders into target officers and immediate actions.
- `mind/doctrine.nl` (`readout: json`) — Tinker Architect rewrites an officer's TypeScript doctrine with `semanticRepair`, gated by **Holodeck Rehearsal (`verifyBehavior`)** before hot-swapping.
- `mind/hail.nl` (`readout: json`) — Live interactive alien, pirate, trader, and derelict AI diplomacy over subspace comms.
- `mind/sector_forge.nl` (`readout: json`) — Dynamically generates unique anomaly narratives, derelict logs, trade bargains, and contacts when jumping into unexplored Star Chart nodes.
- `mind/logbook.nl` (`readout: json`) — Concise Captain's Log debrief recorded after each sector jump.

## Running

```bash
DEV_NODE=$(ls -d "$HOME"/.local/share/natlang-dev/node-v24*/bin 2>/dev/null | sort -V | tail -n 1)
"$DEV_NODE/node" server.mjs
```

Open **http://127.0.0.1:4177** in your browser.

For deterministic offline testing without Tinker inference:

```bash
STARWRIGHT_MODEL=off "$DEV_NODE/node" --test test.mjs
```
