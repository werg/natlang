# Poison at the Banquet (for-04-poison-banquet)

- **Engine Family**: Forensic Syndicate (`forensic-syndicate` · Forensic Deduction & Alibi Constraint Satisfaction)
- **Your Faction**: **Velvet Fixers** (`velvet_fixers`) — *Streetwise counter-intelligence detectives who plant plausible red herrings while solving fast.*
- **Rivals**: Verdict Bureau (balanced: Disciplined forensic investigators verifying every physical badge anchor before accusing.); Panopticon Desk (cryptanalyst_lead: Systematic contradiction-graph solvers triangulating witnesses against transit physics.); Cipher Auditors (balanced: Financial cryptanalysts following encrypted ledger trails to expose culprit-accomplice pairs.)
- **Objective**: Detect bribed witness contradictions and prove both culprit and accomplice without a false accusation.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: investigator, cryptanalyst, counter_fixer

## World Lore
An arbiter collapsed in the Executive Wing while six guests circulated between floors. Two witnesses were paid to frame an innocent courier.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world for-04-poison-banquet --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world for-04-poison-banquet --inspect-obs
```
