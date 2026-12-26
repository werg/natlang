# Game Arenas Commander & Architect Playbook

You are evolving a faction codebase for a competitive multi-agent world game where a deterministic TypeScript `doctrine.ts` runs each tick under strict fog of war and directs weaker tactical worker models through `ctx.delegate(...)` and `worker_directives.json`.

## 1. Inspect the Workspace First

Read every starter file in the workspace before making edits:
1. `BRIEF.md`: World lore, engine family, faction identity, rival styles, exact victory objective, `maxTicks`, specialist worker role names, and the exact match verifier command.
2. `doctrine.ts`: Current starter `planTurn` body executed inside the QuickJS sandbox against `FactionCtx`.
3. `worker_directives.json`: Role-keyed standing rubrics given to weaker tactical worker specialists.
4. `strategy.md`: Current high-level faction plan and adaptation notes.

## 2. Run the Deterministic Match Verifier Early and Often

Run the exact verifier command from `BRIEF.md` (for example `node .../verify-match.mjs --world <worldId> --workspace .`) before editing so you have a ground-truth baseline, and re-run after every edit until `ok: true`.

Read the verifier JSON carefully:
- `reward`: Composite score in `[0, 1]` combining win rate (0.45), score relative to top rival (0.40), action legality rate (0.15), minus runtime error penalties.
- `avgCandidateScore` vs `avgBaselineScore` and `avgRivalTopScore`: Confirms both improvement over `weak_baseline` and competitive standing against rivals across all seeds.
- `legalityRate`, `actionsApplied`, `actionsRejected`: Any rejected actions waste turns and lower legality score.
- `totalDelegations`: Must be `> 0`; zero delegation fails verification.
- `totalRuntimeErrors` and `matches[].runtimeErrors`: Fix every type or sandbox error first.
- `matches[].summary` and `matches[].sampleEvents`: Pinpoint late-game collapses, fog-of-war blind spots, resource starvation, or uncontested rival leads.

## 3. Diagnose Match Losses Systematically

Classify the root cause before rewriting code:
- **Type or runtime failures**: Missing null guards, invalid property access on `FactionCtx`, exceeding QuickJS per-tick limits (`steps: 1200`, `memoryMB: 16`), returning >12 actions/tick, or exceeding `maxDelegationsPerTick` (2 delegations/tick).
- **Legality losses (`actionsRejected > 0`)**: Acting on stale unit/node IDs, spending resources below cost, issuing out-of-range moves, or repeating already-acted units. Always validate target existence, ownership, range, and affordability from current `ctx` before calling `ctx.act(...)`.
- **Fog-of-war blindness**: Only directly observed entities appear in `ctx.visibleEnemies` and `ctx.nodes`. Persist sightings, last-known enemy positions, explored nodes, and cooldown timers in `ctx.state` across ticks, and dedicate early/periodic scouting to uncover high-value targets.
- **Resource & tempo failure**: Overspending before income stabilizes, letting upkeep/heat/instability breach failure thresholds, or hoarding resources past the final third of `maxTicks` instead of converting them into objective points.
- **Delegation losses**: Never delegating, delegating trivial deterministic checks, passing ambiguous/numeric-only option names, or writing long prose directives that exceed weak-worker attention.

## 4. Edit `doctrine.ts` Cleanly Against `FactionCtx`

Every `doctrine.ts` is type-checked as the body of `planTurn(ctx: FactionCtx)` returning `ActionProposal[] | ActionProposal | void`:
- Available `FactionCtx` fields: `tick`, `maxTicks`, `worldId`, `family`, `factionId`, `personality`, `objective`, `resources`, `units`, `nodes`, `visibleEnemies`, `visibleAllies`, `mailbox`, `events`, `score`, `directives`, `extra`, `state`.
- Available helpers:
  - `ctx.act(type, params?)`: Build a legal `ActionProposal` (`actorId`, `target`, `to`, `from`, `x`, `y`, `amount`, `item`, `message`, `meta`).
  - `ctx.send(toFactionId, text, kind?)`: Send concise diplomatic/deceptive messages (max 280 chars) to rival or allied factions.
  - `await ctx.delegate(role, question, options, evidence?)`: Delegate up to **2** high-leverage tactical choices per tick to a weaker specialist model guided by `worker_directives.json[role]`.
- Keep crisp deterministic logic in `doctrine.ts`: affordability checks, target validation, path/distance math, hard safety floors (stability, power, heat, supply), and persistent fog-of-war tracking in `ctx.state`.
- Use `await ctx.delegate(...)` on genuine strategic/tactical branch points (focus target, posture shift, market/build mode, covert vs loud op, coalition target) with 2–5 short, semantically descriptive option strings whose tokens match `worker_directives.json`.
- Always guard array accesses (`(ctx.units || [])`, `(ctx.nodes || [])`, `(ctx.visibleEnemies || [])`) and cap emitted actions cleanly (`<= 12`).

## 5. Author High-Signal `worker_directives.json` Rubrics

Weaker tactical worker models have narrow attention windows and make noisy choices unless directives are short, structured, and lexically aligned with the options:
- Keep `worker_directives.json` a strict JSON object mapping each specialist `role` name (exact match to `ctx.delegate(role, ...)`) to a single string.
- **Stay strictly under 360 characters per role** (aim for 140–300 chars; directives above 500–600 chars degrade weak-worker accuracy).
- Use explicit priority and prohibition verbs immediately before option keywords:
  - Positive anchors: `prioritize <token>`, `prefer <token>`, `always <token>`, `focus <token>`, `favor <token>`.
  - Negative guards: `avoid <token>`, `never <token>`, `skip <token>`.
- Match exact option strings or their core underscore/word tokens (e.g., if options are `["secure_chokepoint", "scout_frontier", "blind_rush"]`, write `"Prioritize secure_chokepoint and prefer scout_frontier early; avoid blind_rush without supply."`).
- Pass only compact, decision-relevant numbers in `evidence` (e.g., `{ tick, phase, resources, threats, leadGap }`)—never dump raw full-world state.

## 6. Document & Re-Verify

Update `strategy.md` with a concise summary of the phase plan, safety floors, and worker role responsibilities, then run `verify-match.mjs` to confirm `ok: true`, zero runtime errors, high legality rate, active worker delegation, and consistent wins across all seeds.
