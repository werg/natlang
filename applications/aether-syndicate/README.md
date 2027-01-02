# Aether Syndicate: Living Clockwork Metropolis

A vibrant steampunk/arcane living metropolis economy & guild intrigue game where **4 rival Guild Houses** inhabit **6 interconnected sky-rail districts**, executing live **TypeScript + NatLang doctrines** inside Native V8 sandboxes powered by the **Tinker API**.

## Quick Start

```bash
DEV_NODE=$(ls -d "$HOME"/.local/share/natlang-dev/node-v24*/bin 2>/dev/null | sort -V | tail -n 1)
"$DEV_NODE/node" server.mjs
```

Then open **http://localhost:4181** in your browser.

To run offline / deterministic mode without calling the Tinker API:

```bash
AETHER_MODEL=off "$DEV_NODE/node" server.mjs
```

To run the automated test suite:

```bash
AETHER_MODEL=off "$DEV_NODE/node" --test test.mjs
```

## Architecture

- **`city.mjs`**: Exact deterministic urban economy across 6 sky-rail districts (`Aether Foundry`, `Clockwork Exchange`, `Sky-Dockyards`, `Gilded Spire`, `Underworks`, `Alchemist Row`), 5 resources (`aether`, `brass`, `clockwork`, `elixirs`, `influence`) + `crowns`, 5 workshop blueprints, courier airships, sky-rail freight trams, district unrest & strikes, Watchman patrols, Council Decrees, and 1,000 Civic Standing / Day 16 victory adjudication.
- **`guild.d.ts` & `agents.mjs`**: Native V8 sandbox harness for House Meridian + 3 Rival Guilds (**The Ironwrights**, **The Velvet Ledger**, **The Soot Syndicate**), `verifyBehavior` across 5 core urban crisis scenarios + dynamic standing-order scenarios, `createCodebaseStore` versioning/diffs/rollback, autonomous 3-day rival adaptation, and Tinker Fast/Architect orchestration.
- **`mind/`**: NatLang `.nl` functions (`decision.nl`, `doctrine_forge.nl`, `guildmaster.nl`, `gazette.nl`) and shared `types.ts`.
- **`server.mjs`**: REST API on `PORT || 4181` (`/api/health`, `/api/state`, `/api/pause`, `/api/speed`, `/api/step`, `/api/order`, `/api/parley`, `/api/code`, `/api/rollback`, `/api/new`).
- **`public/`**: Zero-CDN animated Clockwork Metropolis Canvas with pulsing sky-rail conduits, gliding dirigibles, spinning brass gears, smoke plumes, prosperity halos, floating profit tickers, City Gazette ticker, Guildmaster Parley modal, Syndicate Code Forge drawer, and procedural steampunk Web Audio.
