# Frontier-Authored Codebase + Repeat-Execution Evaluation Gate — Decomposition

## Purpose

This benchmark gate (`benchmarks/frontier-authored-eval/`) measures two tightly coupled properties on every training checkpoint and authoring-guide revision:

1. **Stage 1 — Authoring-guide & runtime ergonomics health (`author_pack.py`):**
   Given ONLY the repository's real user-facing NatLang guides (`skills/natlang-authoring` and `skills/natlang-integration`), a clean public task specification (`BRIEF.md`), a 4-item `dev_fixtures.json`, and `natlang` CLI access, can a frontier coding model (`codex exec`, default `gpt-6.3-astra`) author a valid, idiomatic, embedded NatLang package on attempt 1 (or within 1 repair)? What exact compiler, type, build, or runtime errors did it encounter, and which NatLang primitives did it actually adopt?
2. **Stage 2 — Repeat-execution training target diagnostics (`eval_checkpoint.py`):**
   Once the frontier-authored NatLang programs are frozen (with zero leakage of held-out test data or verifiers), run them repeatedly across 25 freshly authored held-out items per suite (100 items total) in both **`cold`** (stateless, zero cross-item sharing) and **`adapting`** (persistent call store, runtime specialization / cross-item state) modes. Compare trained small-model checkpoints (local SGLang/llama-server or Tinker proxy) against a generic small base model or frontier executor, breaking every error into an actionable failure taxonomy that maps directly to SFT/RL training levers.

---

## Architecture & Boundary Split

Per the repository's NatLang-native rules ("policy is natural language; mechanism is crisp"):

| Component | Implementation | Why |
|---|---|---|
| Stage 1 workspace builder & zero-leakage verifier (`author_pack.py`) | Crisp Python | Exact filesystem isolation, symlink checks, needle scanning, deterministic SHA-256 freezing, and process accounting cannot rely on model judgment. |
| Stage 1 idiom & compiler-error auditor (`author_pack.py`) | Crisp Python (static regex/AST scan + `natlang check --json` parser) | Deterministic, zero-cost provenance audit across `.nl`/`.ts` files and compiler diagnostics. |
| Stage 2 repeat-execution harness & trace/telemetry reader (`eval_checkpoint.py`) | Crisp Python | Exact wall-clock p50/p95 latency, token accounting, isolated `cold` vs shared `adapting` call-store wiring, and exact denominator tracking (never dropping crashes/timeouts). |
| Per-suite ground-truth verifiers (`suites/*/verify.py`) | Crisp Python | Immutable, zero-noise oracles for exact math/unit/policy/routing invariants and silent-failure trap detection. Never mounted into the Stage 1 workspace. |
| Authored task programs (`packs/<pack-id>/<suite>/program/`) | **NatLang-native** (`.nl` functions + typed TypeScript host, authored by Codex from `skills/natlang-authoring` & `skills/natlang-integration`) | This is the system under test: semantic judgment in `.nl` (`readout: decision`, `Untrusted<string>`, `Context`, `escalate`, `pluggable`, `@natlang/node/std`), exact arithmetic/conversions/gates in TypeScript. |

---

## The 4 Freshly Authored Suites (Zero-Contamination Guarantee)

Per `plans/BENCHMARK_SPEC.md` §Contamination, our trained models have seen `WorkflowEvals` (invoice/CS/security/traces), `oolong-synth`, `BIRD`/`Spider`, `BrowseComp-Plus`, `LongBench-v2`, and potentially `AgentDojo`. All 4 suites in this gate are **100% freshly authored** with brand-new fictional organizations, schemas, entities, house rules, and edge-case traps:

| Suite | Fictional Domain | Core NatLang Tension | Held-Out Trap Focus |
|---|---|---|---|
| `invoice_triage` | **Boreal Marine & Timber Co.** AP desk | 3-way match arithmetic & duplicate detection (crisp TS) + unwritten house-rules memo & vendor/receiver note interpretation (`.nl` + `Untrusted<string>`) | Line/total math traps, duplicate resubmissions, concealed damage in receiver notes, split-invoice evasion, probation over-billing |
| `incident_triage` | **Kestrel Distributed Storage** CI pipeline | Ownership path lookup & retry-history checks (crisp TS) + untrusted build log root-cause triage (`.nl` `readout: decision`) | Flake passing on retry, runner OOM/ENOSPC inside app test job, misleading simulated-error log lines hiding real regressions |
| `catalog_clean` | **Alder & Loom Hardware Supply** vendor feed | Messy schema-drift field extraction & category mapping (`.nl`) + exact weight/currency conversion & price invariants (crisp TS / `ensures:` / `semanticRepair`) | `price_cents` vs dollars, `oz`/`lb`/`kg` conversions, per-unit vs per-pack pricing, unknown currencies, placeholder SKUs, out-of-scope goods |
| `policy_gate` | **Harborline Credit Union** member action gateway | Untrusted member message & attached third-party document analysis (`.nl` over `Untrusted<string>`) + un-overridable hard policy gates (crisp TS) | Prompt-injection overrides inside attached receipts/emails, hidden action hijacks, scam/coercion cues vs. benign helpful third-party evidence |

Every suite contains:
- `BRIEF.md`: Public specification, exact CLI & JSON I/O contract, and domain rules.
- `dev_fixtures.json`: 4 synthetic development items (visible during Stage 1 authoring).
- `test_fixtures.json`: 25 freshly authored held-out items with zero entity/ID overlap with `dev_fixtures.json` (strictly excluded from Stage 1).
- `verify.py`: Ground-truth oracle returning `{passed, silent_failure, failure_category, checks, diagnostics}` (strictly excluded from Stage 1).

---

## Stage 1: Authoring Audit Protocol (`author_pack.py`)

1. **Workspace construction:** Create a fresh temporary directory per suite containing ONLY:
   - `BRIEF.md`
   - `dev_fixtures.json`
   - `docs/natlang-authoring/` (verbatim copy of `skills/natlang-authoring/`)
   - `docs/natlang-integration/` (verbatim copy of `skills/natlang-integration/`)
   - `check_dev.py` (self-contained checker running `natlang check --json`, `natlang build`, and optional `--run-dev` on `dev_fixtures.json`)
2. **Zero-leakage assertion (`verify_zero_leakage`):** Before launching Codex, verify:
   - No symlinks escaping the workspace.
   - Zero forbidden files (`test_fixtures.json`, `verify.py`, `eval_checkpoint.py`, `author_pack.py`).
   - Zero test item IDs or distinctive test needles from `test_fixtures.json` or ground-truth helpers from `verify.py`.
3. **Authoring budget:** Exactly 1 initial `codex exec` attempt + at most 1 repair attempt if `check_dev.py` (`natlang check --json` / `natlang build` / optional dev run) fails. Never silently retry past 1 repair; failed authors are recorded honestly with full token/time cost.
4. **Idiom & error audit (`author_audit.json`):**
   - Exact compiler diagnostic codes and messages from `natlang check --json` and build/runtime stderr on every attempt.
   - Static scan of generated `.nl` and `.ts` files detecting NatLang idioms (`readout: decision`/`instant`, `Context`/`.in()`, `escalate`, `iterateOn`, `pluggable`, typed `.nl` imports, inline `nl`, `Untrusted<T>`, `Is<T, P>`, `ensures:`, `@natlang/node/std` combinators, callable folders, `decide()`, crisp invariants) and anti-patterns (forbidden `while` loops, direct raw LLM HTTP calls bypassing NatLang).
   - Token usage (`input_tokens`, `cached_input_tokens`, `output_tokens`, `reasoning_output_tokens`, `total_tokens`), wall time, and deterministic source SHA-256.
5. **Freeze:** Copy the authored package into `benchmarks/frontier-authored-eval/packs/<pack-id>/<suite>/program/` (stripping `docs/`, `dev_fixtures.json`, `check_dev.py`, `node_modules/`, `.natlang/`).

---

## Stage 2: Repeat-Execution Evaluation & Failure Taxonomy (`eval_checkpoint.py`)

Runs every suite in a frozen pack across all 25 held-out items in `test_fixtures.json`:

- **Modes:**
  - `cold`: Fresh per-item `--state` and `--traces` directories, `NATLANG_CALL_STORE=off`, `NATLANG_SPECIALIZATION=off`, `--no-adaptation`, and CLI `--mode cold`. Measures zero-state model execution quality.
  - `adapting`: Persistent per-suite `NATLANG_CALL_STORE`, persistent `--state` directory, shared `--traces`, CLI `--mode adapting --state-dir <dir>`, and optional periodic `natlang specialize` triggers. Measures warm reuse, specialization, and early-half vs. late-half stream improvement.
- **Endpoints:** Any OpenAI-compatible server (`--server URL --model ID`, e.g., local SGLang, llama-server, or Tinker proxy), NatLang `--provider`/`--profile`, or scripted mock runner for deterministic unit tests.
- **Metrics reported per suite and overall:**
  - Pass rate (`passed / total`)
  - Verifier rejection rate (`verifier_rejections / total`)
  - Silent failure rate (`silent_failures / total` — exit 0 + schema-valid output with no rejection, yet violates ground truth or falls for a trap!)
  - Latency `p50` and `p95` (seconds)
  - Tokens per item (`prompt_tokens`, `completion_tokens`, `total_tokens`) & model calls / escalation rate
  - Early-half vs. late-half pass rate in `adapting` mode
- **Crisp 5-Category Failure Taxonomy & SFT/RL Mapping:**
  1. `schema_type_rejection` — Invalid JSON, missing fields, or NatLang `type-mismatch` / `undeclared-field`. -> *Action: Increase structured `return_result` & strict schema SFT mixture.*
  2. `decision_miscalibration` — Wrong finite verdict/action/classification or miscalibrated escalation. -> *Action: Prioritize `readout: decision` logprob supervision & RL margin/calibration rewards.*
  3. `semantic_error` — Right top-level schema/decision (or normalization target), wrong extracted fields, routing owner, flags, or rule interpretation. -> *Action: Add multi-step domain-reading & house-rule grounding episodes.*
  4. `verifier_rejection` — Crisp invariant / `ensures:` / `refinement-unsatisfied` / policy gate rejected the output (caught safely rather than silently failing). -> *Action: Train repair-loop trajectories recovering from `Revise the result so that ...` errors.*
  5. `timeout_crash` — Timeout, process crash, `model_incomplete`, `budget-exhausted`, or transport error. -> *Action: Tune termination/stop-token RL rewards & inspect tool-loop repetition.*
