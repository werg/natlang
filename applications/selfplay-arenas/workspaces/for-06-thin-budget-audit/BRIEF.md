# Austerity Audit (for-06-thin-budget-audit)

- **Engine Family**: Forensic Syndicate (`forensic-syndicate` · Forensic Deduction & Alibi Constraint Satisfaction)
- **Your Faction**: **Verdict Bureau** (`verdict_bureau`) — *Disciplined forensic investigators verifying every physical badge anchor before accusing.*
- **Rivals**: Cipher Auditors (cryptanalyst_lead: Financial cryptanalysts following encrypted ledger trails to expose culprit-accomplice pairs.); Panopticon Desk (counter_fixer_pro: Systematic contradiction-graph solvers triangulating witnesses against transit physics.)
- **Objective**: Solve the contradiction graph with surgical budget efficiency.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: investigator, cryptanalyst, counter_fixer

## World Lore
Investigative budgets are slashed in half. Every wasted witness interview delays physical alibi verification while rivals close in.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world for-06-thin-budget-audit --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world for-06-thin-budget-audit --inspect-obs
```
