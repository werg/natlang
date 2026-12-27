# Asymmetric Coalition & Politics Playbook (Civic Chronicle, Dungeon Lords, Arcane Conclave, Bio-Lab Crisis)

Use this playbook for arenas where multi-agent diplomacy, coalition shifts, civic/global stability floors, ritual/vaccine races, or asymmetric defender-vs-challenger mechanics govern victory.

## 1. Check `types.d.ts` & `API_REFERENCE.md` Before Coding
- Read `types.d.ts` and `API_REFERENCE.md` (or run `verify-match.mjs --world <id> --inspect-obs`) to verify exact resource keys, stability/collapse fields in `ctx.extra`, legal `ActionType` names, and valid `WorkerRole` keys for your faction's side/role.
- Guard all action emissions with `ctx.lib.safeAct(ctx, acts, proposal)` and verify `rejectionSummary.topReasons` stays empty.

## 2. Hard Stability, Collapse & Survival Floors
- Always enforce non-negotiable deterministic floors in `doctrine.ts` before chasing prestige or expansion: keep civic stability, global containment, treasury solvency, public trust, or dungeon-core/party HP safely above collapse thresholds.
- Never trade away core stability or core defense for speculative diplomatic promises that a rival can break on the next tick.

## 3. Rival Profiling, Trust Ledger & Leader Containment
- Use `ctx.lib.profileRivals(ctx.state, ctx.events, ctx.mailbox, ctx.factionId)` every tick alongside a per-faction trust ledger in `ctx.state` (comparing promised cooperation in `ctx.mailbox` against observed actions in `ctx.events`).
- Coordinate temporary coalitions via `ctx.send(allyId, text, 'coalition')` against the current #1 score leader to prevent runaway snowballing while avoiding becoming an isolated early target.
- Inspect `rivalAutopsy` from `verify-match.mjs` to spot when top rivals shift from coalition-building to endgame scoring edicts, rituals, or containment surges.

## 4. Betrayal Timing, Asymmetric Roles & Hidden Regimes
- Time any coalition break or decisive endgame swing with `ctx.lib.phase(ctx.tick, ctx.maxTicks) === 'late'` when reserve strength can survive retaliation and capture `latePivotHits` in `regimeDiagnostics`.
- Avoid repeating a single political/defensive action every tick (`ctx.lib.chooseDiverseAction(...)`) to prevent `spamPenalties` and unlock multi-action synergy bonuses.
- **Asymmetric roles (`dungeon-lords`, `bio-lab-crisis`)**: Defenders/agencies must layer attrition, surveillance, and containment early before crisis compounding; challengers/raiders/pathogens must scout traps/labs, focus vulnerable chokepoints, and time decisive late bursts.

## 5. Conditional `<360`-Char Playbooks & Specialist Intel
- Keep stability floors, trust ledgers, and exact affordability deterministic in `doctrine.ts`.
- Delegate coalition posture and asymmetric encounter focus via `ctx.delegate(role, question, options, ctx.lib.compactEvidence(...))` with conditional `<360`-char directives referencing specialist cues (`hazard_imminent`, `pivot_soon`, `leader_gap`, `rival_posture`, `spam_risk`), e.g.:
  `"when hazard_imminent prioritize stabilize_floor; if leader_gap >= 15 prioritize contain_leader; when pivot_soon prioritize endgame_betray; avoid reckless_aggro."`
