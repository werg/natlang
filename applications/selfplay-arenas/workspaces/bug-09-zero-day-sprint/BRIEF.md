# Zero-Day Sprint (bug-09-zero-day-sprint)

- **Engine Family**: Bug Bounty Duel (`bug-bounty-duel` · Differential Fuzzing, Fault Localization & Invariant Hardening)
- **Your Faction**: **Zero-Day Lab** (`zero_day_lab`) — *Relentless coverage-guided fuzzers minimizing branch distance to mint first-blood PoCs.*
- **Rivals**: Formal Patch Guild (fuzz_auditor_pro: Precision root-cause debuggers shipping minimal invariant guards with zero benign regressions.); Canary SecOps (balanced: Balanced AppSec engineers blending differential tracing with rapid bug hardening.)
- **Objective**: Be first to discover PoCs and ship clean invariant guards before the disclosure timer expires.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: fuzzer, debugger, patch_auditor

## World Lore
Fast 22-tick disclosure window awards steep first-finder bonuses to whoever converts fuzz traces into verified PoCs first.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bug-09-zero-day-sprint --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bug-09-zero-day-sprint --inspect-obs
```
