# Enterprise Release Gate (bug-10-enterprise-release)

- **Engine Family**: Bug Bounty Duel (`bug-bounty-duel` · Differential Fuzzing, Fault Localization & Invariant Hardening)
- **Your Faction**: **Zero-Day Lab** (`zero_day_lab`) — *Relentless coverage-guided fuzzers minimizing branch distance to mint first-blood PoCs.*
- **Rivals**: Formal Patch Guild (fuzz_auditor_pro: Precision root-cause debuggers shipping minimal invariant guards with zero benign regressions.); Red Auditors (balanced: Adversarial verifiers hunting rival patch bypasses and over-broad regression flaws.); Canary SecOps (fuzz_auditor_pro: Balanced AppSec engineers blending differential tracing with rapid bug hardening.)
- **Objective**: Achieve complete PoC, localization, and regression-safe guard coverage across all 6 modules.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: fuzzer, debugger, patch_auditor

## World Lore
Six mission-critical modules spanning all four fault families undergo final pre-release red/blue hardening.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bug-10-enterprise-release --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bug-10-enterprise-release --inspect-obs
```
