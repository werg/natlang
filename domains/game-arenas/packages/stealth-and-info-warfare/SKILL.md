# Stealth & Information Warfare Playbook (Syndicate Espionage, Cyber Grid Wars)

Use this playbook for `syndicate-espionage` and `cyber-grid-wars` arenas where heat/trace/exposure thresholds, trap detection, honeypots, counter-intelligence, and disinformation determine survival and covert score.

## 1. Ground Actions & State in `types.d.ts` & `API_REFERENCE.md`
- Read `types.d.ts` and `API_REFERENCE.md` (or run `verify-match.mjs --world <id> --inspect-obs`) before writing covert logic so exact heat/crackdown thresholds, node criticality/security fields, unit roles, and legal `ActionType` names match your side (`blue` vs `red` or syndicate role).
- Always route actions through `ctx.lib.safeAct(ctx, acts, proposal)` and check `rejectionSummary.topReasons` to remove wasted illegal ops.

## 2. Strict Heat, Trace & Exposure Budgeting
- Track current heat/trace/alert levels per agent, cell, or subnet in `ctx.state` and enforce deterministic cooldown gates in `doctrine.ts`.
- Never execute high-noise exfiltration, sabotage, or zero-day pivots when exposure approaches the crackdown/lockdown threshold—automatically pivot to `lay_low`, `cover_tracks`, `patch_node`, or `purge_implant` until heat drops safely into the green zone.

## 3. Fog Memory, Honeypot Detection & Rival Profiling
- Use `ctx.lib.trackFog(ctx.state, ctx.nodes, ctx.visibleEnemies, ctx.tick)` to map monitored districts/subnets and remember discovered traps or burned routes in `ctx.state`.
- Use `ctx.lib.profileRivals(ctx.state, ctx.events, ctx.mailbox, ctx.factionId)` to identify aggressive attackers vs defensive counterspies, and study `rivalAutopsy` from `verify-match.mjs` to copy or counter winning rivals' recon-to-exfil cadence.
- Treat suspiciously undefended high-value nodes or bait messages as potential honeypots; probe/scan before committing critical assets, and deploy honeypots/counter-sweeps on tempting decoy nodes.

## 4. Burst Sequencing & Hidden Regime Synergies
- Sequence operations in diverse bursts (`recon`/`surveil` -> foothold -> `steal_dossier`/`exfiltrate` -> `lay_low`/`cover_tracks`) using `ctx.lib.chooseDiverseAction(...)` to trigger `synergiesTriggered` in `regimeDiagnostics` and avoid `spamPenalties`.
- Use `ctx.lib.phase(ctx.tick, ctx.maxTicks)` to build covert networks early and cash out dossiers/exfiltrations or lock down crown-jewel grids in the `'late'` phase (`latePivotHits`).

## 5. Conditional `<360`-Char Playbooks & Specialist Intel
- Keep hard heat ceilings, cooldown timers, and trap blacklists deterministic in `doctrine.ts`.
- Delegate mission selection via `ctx.delegate(role, question, options, ctx.lib.compactEvidence(...))` with `<360`-char conditional playbooks responding to specialist intel cues (`hazard_imminent`, `pivot_soon`, `spam_risk`, `rival_posture`):
  `"if heat >= 65 prioritize scrub_heat; when hazard_imminent avoid loud_exfil; when pivot_soon prioritize surgical_exfil; prefer probe_recon."`
