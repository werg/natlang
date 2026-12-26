# Noir Ledger: The Clockwork Syndicate

A 1930s Art-Deco Detective Mystery & Living Heist Simulation where every suspect inside the **Grand Obsidian Hotel** runs their own live TypeScript + NatLang deception codebase, while your autonomous partner **Inspector Ada** runs a player-programmable, CSP-powered TypeScript investigation codebase — all driven by the **Tinker API**.

## Quick Start

```bash
DEV_NODE=$(ls -d "$HOME"/.local/share/natlang-dev/node-v24*/bin 2>/dev/null | sort -V | tail -n 1)
"$DEV_NODE/node" server.mjs
```

Open `http://127.0.0.1:4178` in your browser.

### Environment Variables

- `PORT` — HTTP port (default `4178`).
- `NOIR_MODEL=off` or `NATLANG_GAME_MODEL=off` — Deterministic offline mode for instant unit/API testing without hitting Tinker.
- `TINKER_PROXY_URL` / `TINKER_ARCHITECT_URL` — Override local Tinker fast/architect proxy endpoints (default `http://127.0.0.1:18710` and `http://127.0.0.1:18711`).

## How to Play (The 6-Step Detective Loop)

1. **Move & Explore the Art-Deco Blueprint**: Click any of the 8 rooms on the illuminated Grand Obsidian Hotel blueprint to walk there (with eased directional footsteps, rain-on-glass skylight shimmer, and golden/cyan flashlight cones during the `01:40–02:00 AM` **Storm Power Blackout**).
2. **Inspect Rooms, Secret Passages & Forensics**: Click **Inspect Room** (or **Search Secret Panel** in Library, Wine Cellar, Penthouse Suite, or Kitchen) to uncover physical traces, telegraph wires, and 2 hidden architectural passages (`Library ↔ Wine Cellar` bookcase, `Penthouse Suite ↔ Kitchen` dumbwaiter). Use the **Forensic Lab** to crack ciphers, match samples, and expose blackmail red herrings.
3. **Plant Covert Listening Bugs & Counter-Sting Traps**: Drop up to 2 brass listening bugs (`B` key or **🎙 Plant Bug**) to intercept midnight whispers and passage latches (beware: rattled conspirators sweep rooms for bugs!), or arm a **UV Counterfeit Bait** / **False Telegraph Leak** counter-sting to trap culprits red-handed.
4. **Interrogate & Confront with CSP Proof**: Click any suspect to open the Interrogation Studio with a live polygraph pulse monitor. Present clues to catch lies in crimson red-string on your **Conspiracy Corkboard**, or slam a **Temporal CSP Proof** (`IMPOSSIBLE` / `PASSAGE-REQUIRED`) or **Dual-Alibi Clash** on the table to force a breakdown or accomplice betrayal!
5. **Program Inspector Ada in Natural Language (Live TypeScript Observatory)**: Open the **Inspector Ada** tab (`2` key) to inspect the live **Temporal CSP Feasibility Matrix**, Bayesian suspect posteriors, **Live Autonomous Coding Stream**, and syntax-highlighted TypeScript routine + `+`/`-` diffs. Trigger 1-click **Ada Quick Directives** (*Run Full CSP Alibi Audit & Bug the Vault*, *Stake Out Telegraph & Crack Ciphers*, *Sweep for Secret Passages During Blackout*) or type any custom order — Tinker Architect rewrites Ada's code, verifies it across 6 rehearsal scenarios, and hot-swaps it live (with instant rollback).
6. **Accuse Before 04:00 AM & Replay Behind the Curtain**: Submit your formal Accusation (**Mastermind + Accomplice + Current Hiding Room**) on tab `3` to unlock the newspaper verdict, the **00:00 → 04:00 AM Temporal Replay Scrubber** on the hotel blueprint, and **Behind the Curtain** — revealing every suspect's syntax-highlighted TypeScript scheme codebase and mid-night mutations. You can also click **✦ Commission New Case** to synthesize a fresh solvability-verified mystery from any custom premise.

### Keyboard Shortcuts

- `Space` — Pause / Resume the Storm Clock
- `1` / `2` / `3` — Switch right drawer between **Casebook & Lab**, **Inspector Ada**, and **Accuse & Reveal**
- `B` — Plant / Remove a covert brass Listening Bug in your current room
- `Esc` — Close any open modal (or exit Temporal Replay mode)

## Running Tests

```bash
DEV_NODE=$(ls -d "$HOME"/.local/share/natlang-dev/node-v24*/bin 2>/dev/null | sort -V | tail -n 1)
NOIR_MODEL=off "$DEV_NODE/node" --test test.mjs
```
