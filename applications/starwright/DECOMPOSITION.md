# Starwright: ISV Meridian — NatLang Decomposition

## Overview

**Starwright: ISV Meridian** is a sci-fi starship bridge and autonomous AI-officer crisis simulator built on the shared NatLang game routines (`../routines/`) and powered across the board by the Tinker API (`tinkerFastTier` for scored tactical judgments, diplomacy, and generative sector forging; `tinkerArchitectTier` for officer doctrine synthesis and Holodeck repair).

The Captain charts a course across a **6-column branching generative Star Chart** culminating at the **Homeward Hypergate**, commanding **4 autonomous ship officers**—**Kael** (Chief Engineer), **Voss** (Tactical Officer), **Nora** (Damage Control AI), and **Lyra** (Helmsman & Comms)—who maintain live morale, stress, trust, and interpersonal respect while executing hot-swappable TypeScript doctrines inside QuickJS sandboxes.

## Component Decomposition

| Component | File(s) | NatLang vs Crisp | Rationale |
| --- | --- | --- | --- |
| **Officer Tactical Judgment** | `mind/judgment.nl` (`readout: instant`) | NatLang function (fast Tinker scored tier) | Ambiguous crisis trade-offs invoked by `await ctx.decide(...)` inside officer doctrines. Scored logprobs stream directly to HUD probability bars. |
| **Captain Bridge Order Parser** | `mind/order.nl` (`readout: json`) | NatLang function (fast Tinker tier) | Interprets free-form Captain commands into target officer(s), normalized standing order, optional immediate tactical action (including decoy, E-War hack, and away-team launch), and bridge acknowledgement. |
| **Officer Doctrine Authoring** | `mind/doctrine.nl` (`readout: json`) | NatLang function (architect Tinker tier + `semanticRepair`) | Rewrites an officer's TypeScript operating doctrine to satisfy Captain standing orders and fix crisis reports. Verified by TypeScript typecheck + 5 Holodeck crisis simulations + custom standing-order scenario via `verifyBehavior` before hot-swap. |
| **Alien / Pirate / Derelict Diplomacy** | `mind/hail.nl` (`readout: json`) | NatLang function (fast Tinker tier) | Interactive live comms with enemy captains, mining guild traders, corsairs, rogue carriers, and derelict ship AIs. Produces in-character replies plus structured treaty, trade, bluff, or combat effects applied cleanly by the engine. |
| **Dynamic Star Chart Sector Forge** | `mind/sector_forge.nl` (`readout: json`) | NatLang function (fast Tinker tier) | Invents unique anomaly narratives, derelict black-box logs, trade bargains, contacts, and rare tech rewards whenever the *Meridian* jumps into an unexplored node on the branching 6-column star chart. |
| **Captain's Logbook & Debrief** | `mind/logbook.nl` (`readout: json`) | NatLang function (fast Tinker tier) | Synthesizes a concise, atmospheric Captain's log entry and lesson learned after each sector jump or voyage end. |
| **Shared Mind Types** | `mind/types.ts` | TypeScript contract | Exact typed schema shared across all `.nl` functions and `bridge.mjs`. |
| **Starship Physics, Star Chart DAG & Crew Dynamics** | `ship.mjs` | Crisp exact simulation | Deterministic 4 ticks/sec physics for 7 ship compartments, reactor power grid, shields, lasers/missiles, countermeasure decoys (`deployDecoy`), electronic warfare hacking (`hackEnemy`), autonomous boarding shuttles (`launchAwayTeam`), rare tech rewards, 6-column DAG star chart + `validateForgedSector`, and living crew morale/stress/respect/bridge debates. |
| **Officer Contracts & Holodeck Harness** | `officer.d.ts`, `officers.mjs` | Crisp contract + verifier | Declares exact `OfficerCtx` contracts (including `deployDecoy`, `hackEnemy`, `launchAwayTeam`, and `crew` telemetry), seed doctrines for Kael/Voss/Nora/Lyra, QuickJS installers, `createCodebaseStore` version/diff/rollback management, and `verifyDoctrine`. |
| **Bridge Orchestrator** | `bridge.mjs` | Crisp plumbing + scheduler | Connects `ship.mjs`, `officers.mjs`, `mind/*.nl`, `createScheduler`, `createTelemetryBus`, and `tinkerFastTier` / `tinkerArchitectTier` (with clean deterministic `STARWRIGHT_MODEL=off` fallback). |
| **HTTP Server & Bridge Console UI** | `server.mjs`, `public/*` | Crisp service + Canvas 2D/SVG/WebAudio UI | Serves REST API on port 4177 and renders the high-DPI cutaway of *ISV Meridian* (layered thruster plumes, scorch marks, E-War hack arcs, orbiting decoy flares, away-team shuttle), interactive Star Chart Navigation Modal, reactive SVG officer portraits, and live Bridge Debate overlay. |
