# Stealth & Information Warfare Playbook (Syndicate Espionage, Cyber Grid Wars)

Use this playbook for `syndicate-espionage` and `cyber-grid-wars` arenas where heat/trace/exposure thresholds, trap detection, honeypots, counter-intelligence, and disinformation determine survival and covert score.

## 1. Strict Heat, Trace & Exposure Budgeting
- Track current heat/trace/alert levels per agent, cell, or subnet in `ctx.state` and enforce deterministic cooldown gates in `doctrine.ts`.
- Never execute high-noise exfiltration, sabotage, or zero-day pivots when exposure is near the crackdown/lockdown threshold—automatically switch to `lay_low`, `launder`, `scrub_logs`, or `rotate_proxy` until heat drops safely into the green zone.

## 2. Honeypots, Trap Detection & Counter-Intelligence
- Treat suspiciously undefended high-value nodes or sudden bait messages as potential honeypots. Probe or recon before committing critical operatives or exploit payloads, and log tripped traps/burned routes in `ctx.state` so they are blacklisted.
- Allocate steady defensive budget to counter-intelligence sweeps, patching exposed crown-jewel nodes, and deploying decoys/honeypots on tempting decoy assets to burn rival operatives and harvest attribution intel.

## 3. Disinformation & Asymmetric Tempo
- Use `ctx.send(rivalId, text, 'disinformation')` sparingly to misdirect rival counter-intel sweeps or provoke rivals into investigating each other while your cells pivot toward unguarded objectives.
- Sequence covert operations in bursts: recon -> establish foothold -> harvest/exfiltrate -> scrub/exfil, rather than staying loud continuously and triggering coordinated crackdowns.

## 4. Delegating Covert Choices to Weak Workers
- Keep hard heat ceilings, cooldown timers, and trap blacklists deterministic in `doctrine.ts`. Delegate mission selection via `ctx.delegate(role, ...)` using options like `["probe_recon", "surgical_exfil", "scrub_heat", "deploy_honeypot", "counter_sweep"]` paired with `<360`-char directives that explicitly `avoid` loud ops under high heat.
