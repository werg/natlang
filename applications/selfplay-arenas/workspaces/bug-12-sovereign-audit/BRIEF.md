# Sovereign Security Audit (bug-12-sovereign-audit)

- **Engine Family**: Bug Bounty Duel (`bug-bounty-duel` · Differential Fuzzing, Fault Localization & Invariant Hardening)
- **Your Faction**: **Zero-Day Lab** (`zero_day_lab`) — *Relentless coverage-guided fuzzers minimizing branch distance to mint first-blood PoCs.*
- **Rivals**: Formal Patch Guild (fuzz_auditor_pro: Precision root-cause debuggers shipping minimal invariant guards with zero benign regressions.); Red Auditors (balanced: Adversarial verifiers hunting rival patch bypasses and over-broad regression flaws.); Canary SecOps (fuzz_auditor_pro: Balanced AppSec engineers blending differential tracing with rapid bug hardening.)
- **Objective**: Generalize branch-distance search, differential localization, and minimal guard synthesis to unseen modules.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: fuzzer, debugger, patch_auditor

## World Lore
An unseen six-module production stack with randomized secret trigger thresholds, modes, and line bands across all four fault classes.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bug-12-sovereign-audit --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world bug-12-sovereign-audit --inspect-obs
```
