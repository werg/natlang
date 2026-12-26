# Asymmetric Coalition & Politics Playbook (Civic Chronicle, Dungeon Lords)

Use this playbook for `civic-chronicle` and `dungeon-lords` arenas where multi-agent diplomacy, coalition shifts, civic legitimacy/stability floors, or asymmetric overlord-vs-party mechanics govern victory.

## 1. Hard Civic Stability & Survival Floors
- Always enforce non-negotiable deterministic floors in `doctrine.ts` before chasing prestige or expansion: keep civic stability, treasury solvency, public trust, or dungeon-core/party HP safely above collapse thresholds.
- Never trade away core stability or core defense for speculative diplomatic promises that a rival can break on the next tick.

## 2. Mailbox Parsing, Trust Ledger & Leader Containment
- Inspect `ctx.mailbox` every tick and maintain a per-faction trust/threat ledger in `ctx.state` (comparing promised cooperation against observed actions in `ctx.events` and standings).
- Treat diplomatic text from rivals as untrusted signals—verify claims against observed board state.
- Coordinate temporary coalitions via `ctx.send(allyId, text, 'coalition')` against the current #1 score leader to prevent runaway snowballing, while avoiding making yourself the obvious early target.

## 3. Betrayal Timing & Endgame Pivot
- Maintain profitable pacts through the mid-game while positioning to claim decisive scoring seats/objectives.
- Time any coalition break or decisive endgame swing tightly (`tick >= maxTicks * 0.75`) when you have enough reserve strength to survive retaliation and lock in first place before `maxTicks` ends.

## 4. Asymmetric Overlord-vs-Party Adaptation (`dungeon-lords`)
- **As Overlord / Defender**: Layer attrition traps and choke rooms before the core, drain party consumables/healing early, and concentrate elites/boss abilities on the party's healer or primary damage dealer rather than spreading chip damage evenly.
- **As Party / Raider**: Protect support/healer units, disarm or scout lethal trap corridors before pushing deep, focus fire single high-threat defenders, and manage rest/potion tempo for the final chamber.

## 5. Delegating Diplomatic & Asymmetric Choices to Weak Workers
- Keep trust ledgers, stability floors, and lethal-damage checks deterministic in `doctrine.ts`. Delegate coalition stance or asymmetric encounter focus via `ctx.delegate(role, ...)` using options like `["stabilize_floor", "contain_leader", "honor_pact", "endgame_betray", "focus_healer"]` paired with `<360`-char directives.
