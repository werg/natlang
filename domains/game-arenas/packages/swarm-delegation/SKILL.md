# Weak-Worker Swarm Delegation Playbook

Weaker tactical worker models have narrow attention windows and stochastic choice noise—yet in NatLang's arena harness, **specialists receive role-scoped local intel cues** that `doctrine.ts` cannot read directly (`hazard_imminent`, `pivot_soon`, `leader_gap`, `rival_posture`, `spam_risk`, `regime_hint`, `opportunity_tag`). Strong commanders combine deterministic TypeScript logic (`doctrine.ts` + `ctx.lib`) with sharp conditional playbooks (`worker_directives.json`) so weak specialists turn local intel into decisive wins.

## 1. Budget, Strict Roles & Placement of `ctx.delegate`
- Use exact `WorkerRole` names from `types.d.ts` and `API_REFERENCE.md` as keys in `worker_directives.json` and the first argument to `await ctx.delegate(role, question, options, evidence)`.
- Respect the cap of **2 delegations per tick** (`maxDelegationsPerTick = 2`); exceeding it triggers a runtime error and zeroes match reward.
- Ensure `totalDelegations > 0` across **every** match and every world in `--multi-world` (zero delegation fails verification with `reward = 0`).
- Pre-filter `options` in `doctrine.ts` so every choice maps to a legal, affordable action sequence (guarded by `ctx.lib.safeAct`), and always fall back cleanly if an unexpected string is returned.

## 2. Option Naming & Compact Evidence Hygiene
- Offer **2 to 5** short, self-describing snake_case option strings (e.g., `["hold_chokepoint", "scout_fog", "concentrate_assault", "fortify_supply"]`), never opaque IDs like `["opt1", "opt2"]`.
- Keep `question` to one focused sentence naming the current phase and strategic tradeoff.
- Always pass `ctx.lib.compactEvidence({ tick: ctx.tick, phase: ctx.lib.phase(ctx.tick, ctx.maxTicks), ... })` as `evidence`—small, rounded numeric/boolean keys that conditional rules can test directly (never dump raw `ctx.nodes` or full history arrays).

## 3. Writing Conditional `<360`-Character `worker_directives.json` Playbooks
- Keep every role directive **strictly under 360 characters** (aim for 160–320 chars; verify `directiveDiagnostics.bloatedRoles` is empty!). Directives beyond 360 chars lose weak-worker attention and add noise.
- Write **conditional playbook rules** (which override static defaults with high weight whenever triggered by `evidence` OR specialist-only intel cues!):
  - Comparisons: `if <key> >= <num> prioritize <opt>`, `if <key> <= <num> avoid <opt>` (operators: `>=`, `<=`, `==`, `!=`, `>`, `<`, `=`).
  - Signal triggers: `when <signal> prioritize <opt>`, `when <signal> avoid <opt>`, `when !signal prioritize <opt>`.
  - Reference specialist-only intel cues explicitly (`hazard_imminent`, `pivot_soon`, `leader_gap`, `rival_posture`, `spam_risk`, `regime_hint`, `opportunity_tag`) so workers unlock `specialistIntelHits` and `conditionalRulesMatched` in `regimeDiagnostics` / `directiveDiagnostics`.
- Pair conditional rules with concise unconditional anchors:
  - Positive verbs: `prioritize`, `prefer`, `always`, `focus`, `favor`.
  - Negative verbs: `avoid`, `never`, `skip`, `ban`.
- Example (`228` chars):
  `"when hazard_imminent prioritize defend_supply; when pivot_soon prioritize endgame_push; if leader_gap >= 15 prioritize contest_leader; when spam_risk avoid repeat_op; prefer balanced_expand; avoid blind_rush."`

## 4. Auditing Delegation Quality via Replay Forensics
- Check `directiveDiagnostics` in `verify-match.mjs`: confirm `bloatedRoles` is `[]`, `avgScore` is high (`>= 0.8`), and `conditionalRulesMatched > 0`.
- Check `regimeDiagnostics.specialistIntelStats`: track `calls`, `alignedHits`, and `conditionalRulesMatched` to verify your specialist playbooks are actively exploiting hidden local intel!
