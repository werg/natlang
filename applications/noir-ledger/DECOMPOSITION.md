# Noir Ledger: The Clockwork Syndicate — Decomposition

This document records the NatLang-native design of **Noir Ledger: The Clockwork Syndicate** across all 5 iterations: natural-language policies (`mind/*.nl`), live agent-authored TypeScript (`ada.d.ts`, `suspect.d.ts`), and crisp hotel/CSP/evidence simulation (`hotel.mjs`, `agents.mjs`, `server.mjs`, `public/`).

## Core Principle: Policy is Natural Language; Mechanism is Crisp

Every decision that requires weighing motive, nervousness, alibi plausibility, or synthesizing/adapting TypeScript routines is a typed NatLang function in `mind/` executed via the Tinker API (`tinkerFastTier` for fast scored choices and interrogation; `tinkerArchitectTier` for code authoring, custom case forging, and verdicts). Hotel topology, walking/passage reachability, temporal CSP alibi proofs, Bayesian evidence posteriors, cryptanalysis, listening bugs, counter-stings, confrontation checks, temporal replay frames, and Native V8 sandbox execution are exact crisp mechanisms with strict zero-peeking separation between public investigation state and hidden syndicate truth.

## Component Inventory

| Component | File | Kind | Why |
|---|---|---|---|
| Hotel Graph, Secret Passages, Gala Events & Covert Ops | `hotel.mjs` | Crisp mechanism | Exact 8-room topology, 2 hidden secret passages (`Library ↔ Wine Cellar` revolving bookcase, `Penthouse Suite ↔ Kitchen` dumbwaiter), 24 ten-minute beats (`00:00`–`04:00`), timed events (`00:50` Champagne Toast, `01:40`–`02:00` 3-beat Storm Power Blackout, `02:30` Express Wire), covert Listening Bugs (max 2, whisper/passage interception & bug sweeps), Counter-Sting traps (UV bait & false wire leak), Forensic Lab, and per-beat Temporal Replay frame snapshots. |
| Temporal CSP Alibi Solver, Cryptanalysis & Deception Math | `agents.mjs`, `ada.d.ts`, `suspect.d.ts` | Crisp sandboxed API | Zero-peeking `ctx.csp.checkAlibi` (`FEASIBLE` / `PASSAGE-REQUIRED` / `IMPOSSIBLE`), `ctx.csp.rankSuspects` Bayesian posteriors, `ctx.crypto.crackCipher`, `ctx.plantBug` for Ada, and adversarial `ctx.deception.exposureRisk` / `fabricateAlibiWindow` / `sweepBugs` for suspects inside Native V8 (`../routines/sandbox.mjs`). |
| Continuous Autonomous Code-Writing Loop | `agents.mjs` | Live sandboxed TS + NatLang | Triggered on contradictions, secret passages, blackout, bug sweeps, or cornered suspect nervousness: Inspector Ada and suspects autonomously rewrite, rehearse, and hot-swap their TypeScript codebases in the background; `/api/coding-stream` streams Ada live while redacting suspect identities until Accusation. |
| Tactical & Nerve Decisions | `mind/decision.nl` (`readout: instant`) | NatLang function (Tinker Fast) | Single-pass scored choice with real logprob distributions backing every `ctx.decide()` call for Inspector Ada and all 5 suspects. |
| Suspect Interrogation & High-Drama Confrontations | `mind/interrogate.nl` (`readout: json`), `agents.mjs` | NatLang + crisp proof gate | Grounded in each suspect's private memory log, nervousness, and presented clues; `/api/confront` validates CSP `IMPOSSIBLE`/`PASSAGE-REQUIRED` proofs or Dual-Alibi clashes to trigger breakdowns or accomplice betrayals. |
| Inspector Ada Code Forge & Suspect Scheme Adaptation | `mind/ada_forge.nl`, `mind/scheme_adapt.nl` (`readout: json`) | NatLang function (Tinker Architect) | Translates player directives (including 1-click Ada Quick Directives) and autonomous triggers into verified TypeScript routines via `semanticRepair` + `verifyBehavior` (6 Ada rehearsals / 3 suspect rehearsals) with instant rollback and `+`/`-` diffs. |
| Generative Custom Mystery Architect & Verdict | `mind/case_forge.nl`, `mind/verdict.nl` (`readout: json`) | NatLang function (Tinker Architect) | Synthesizes custom premises into complete mysteries gated by mechanical solvability checks (`validateAndNormalizeCaseSpec`) and produces hard-boiled closing newspaper verdicts. |
| HTTP API & Simulation Host | `server.mjs` | Crisp service | Serves the zero-CDN frontend on port 4178, drives the live/pausable hotel clock, and exposes `/api/health`, `/api/state`, `/api/coding-stream`, `/api/move`, `/api/inspect`, `/api/forensics`, `/api/bug`, `/api/sting`, `/api/interrogate`, `/api/confront`, `/api/ada/*`, `/api/case/commission`, `/api/accuse`, and `/api/reveal`. |
| Art-Deco Blueprint, Observatory & Replay UI | `public/index.html`, `public/style.css`, `public/blueprint.js`, `public/app.js` | Crisp interface | Illuminated Art-Deco Canvas 2D blueprint (mahogany-and-brass vignette, rain-on-glass shimmer, eased directional footsteps, Blackout flashlight beams, Ada radar cone, slotted badges), 10-second onboarding loop & keyboard shortcuts, Red-String Polaroid Corkboard, Polygraph Interrogation Studio, TypeScript syntax-highlighted Ada Workshop & Behind-the-Curtain Reveal, Temporal Replay Scrubber, and procedural Web Audio. |

## Grand Obsidian Hotel Topology (8 Rooms)

```
       [Penthouse Suite]
         /           \
 [Library]         [Telegraph Office]
    |   \            /
[Conservatory] — [Grand Lobby] — [Kitchen]
                    |                |
             [Clockwork Vault] — [Wine Cellar]
```

- **Walking Edges**: Adjacent rooms are 1 clock beat (10 minutes) apart; multi-room moves step along shortest paths.
- **Hidden Secret Passages** (1-beat covert shortcuts once discovered or exploited by culprits):
  - `Library ↔ Wine Cellar` (Revolving Bookcase)
  - `Penthouse Suite ↔ Kitchen` (Service Dumbwaiter)

## Three Replayable Case Seeds (+ Custom Commission)

1. **Case I — The Chronometer Cipher**: Mastermind *Dr. Julian Krell*, Accomplice *Bellhop Tomas*, initial hiding room *Wine Cellar*.
2. **Case II — The Obsidian Ledger**: Mastermind *Victor Orlov*, Accomplice *Lady Beatrice Vance*, initial hiding room *Conservatory*.
3. **Case III — The Imperial Ruby**: Mastermind *Lady Beatrice Vance*, Accomplice *Clara Chen*, initial hiding room *Library*.

## Verification & Safety Invariants

- **Inspector Ada Rehearsal Suite (5 Core + 1 Directive Check)**: Validates fresh clues, telegraph spikes, storm blackout, unchecked alibis, quiet patrol, and player/quick directives (CSP audit + Vault bug, Telegraph stakeout + cipher crack, blackout passage sweep) before any code swap.
- **Suspect Scheme Rehearsal Suite (3 Scenarios)**: Validates calm contraband handling, rattled Ada confrontation, and clue/bug-sweep counter-ops.
- **Strict Zero-Peeking & Spoiler Hygiene**: Ada's `ctx.csp`/`ctx.crypto` APIs only read public inspected evidence, recorded alibis, and discovered passages; `/api/coding-stream` redacts suspect identities while `caseStatus === 'active'`; `/api/reveal` (and `replayFrames`) returns HTTP 403 until case closure.
- **Offline Determinism**: `NOIR_MODEL=off` or `NATLANG_GAME_MODEL=off` runs the full 23-test suite (`node --test test.mjs`) cleanly in ~3 seconds.
