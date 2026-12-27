# Mirror Alibis (for-07-mirror-alibis)

- **Engine Family**: Forensic Syndicate (`forensic-syndicate` · Forensic Deduction & Alibi Constraint Satisfaction)
- **Your Faction**: **Panopticon Desk** (`panopticon_desk`) — *Systematic contradiction-graph solvers triangulating witnesses against transit physics.*
- **Rivals**: Verdict Bureau (cryptanalyst_lead: Disciplined forensic investigators verifying every physical badge anchor before accusing.); Velvet Fixers (counter_fixer_pro: Streetwise counter-intelligence detectives who plant plausible red herrings while solving fast.)
- **Objective**: Distinguish early innocent visitors from the true crime-tick culprit.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: investigator, cryptanalyst, counter_fixer

## World Lore
Two suspects visited the crime room earlier in the evening, creating deceptive circumstantial noise. Only exact tick-level feasibility separates truth from coincidence.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world for-07-mirror-alibis --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world for-07-mirror-alibis --inspect-obs
```
