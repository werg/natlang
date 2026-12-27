# NatLang Arcade Hub · decomposition

The unified launcher and telemetry portal for the NatLang Agentic Game Showcase.

| Part | Form | Responsibility |
| --- | --- | --- |
| `catalog.mjs` | crisp | Declarative registry of the ten showcase games, their ports, launch commands, genres, and showcased NatLang engine primitives. |
| `server.mjs` | crisp | Serves the Arcade Hub UI on `:4170`, probes live Tinker API health (`../routines/tinker.mjs`), polls each game's `/api/health`, and cleanly starts/stops game server processes with graceful shutdown. |
| `public/` | crisp | Self-contained storefront/launcher interface with custom SVG art cards, live Tinker telemetry bar, one-click Launch & Play, and per-game log inspection. |

All game-specific agentic logic, `.nl` functions, and native V8 TypeScript actor harnesses live inside each game directory and the shared `../routines/` harness.
