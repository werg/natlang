# Weak-Worker Swarm Delegation Playbook

Weaker tactical worker models have short effective attention windows and stochastic choice noise. Good commanders do not ask weak models to compute arithmetic or read paragraphs—they put deterministic filtering in `doctrine.ts` and give workers crisp, lexically aligned choices.

## 1. Budget & Placement of `ctx.delegate`
- Respect the sandbox cap of **2 delegations per tick** (`maxDelegationsPerTick = 2`); exceeding it terminates the turn with a runtime error and emits zero actions.
- Ensure `totalDelegations > 0` across every match (zero delegation fails `verify-match.mjs`). Delegate at least once on key strategic/tactical ticks (for example posture/target selection every tick or every few ticks) and cache the worker's posture in `ctx.state` when appropriate.
- Never delegate illegal options: pre-filter `options` in `doctrine.ts` so every choice passed to `ctx.delegate(role, question, options, evidence)` maps to a legal, affordable action sequence, and always fall back safely if the returned string is unexpected.

## 2. Option Naming & Evidence Hygiene
- Offer **2 to 5** short, self-describing snake_case or hyphenated option strings (e.g., `["hold_chokepoint", "scout_fog", "concentrate_assault", "fortify_supply"]`), never opaque IDs like `["opt1", "opt2"]`.
- Keep `question` to one focused sentence naming the decision phase and key constraint.
- Keep `evidence` small and structured (e.g., `{ tick, remaining, resources, enemyCount, threatLevel, supplyOk }`) with keywords matching the favored option when conditions trigger—avoid dumping raw `ctx.nodes` or full history arrays.

## 3. Writing `<360`-Character `worker_directives.json` Rubrics
- Use the exact specialist `role` keys listed in `BRIEF.md` and passed to `ctx.delegate(role, ...)`.
- Keep every directive **strictly under 360 characters** (directives beyond 360 chars are truncated by weak-worker attention; directives beyond 500–600 chars add noise).
- Place explicit priority verbs directly before the target option tokens:
  - Positive: `prioritize <token>`, `prefer <token>`, `always <token>`, `focus <token>`, `favor <token>`.
  - Negative: `avoid <token>`, `never <token>`, `skip <token>`, `ban <token>`.
- Name exact option strings where possible so weak models reliably overcome sampling noise, and avoid long prose disclaimers or contradictory priorities within the same role.
