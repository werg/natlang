# Supervising and Adapting a NatLang Program

Once a NatLang program compiles and runs, use one unified supervision loop to diagnose failures, teach domain conventions, and compile hot paths down to lower cost—all backed by your project's `examples.json` (or an optional custom TypeScript evaluation suite) and automatically loaded by ordinary `natlang run`, `natlang call`, and `natlang test`.

## The decision tree (what to run next)

```text
1. Build & static check
   natlang check --json                  # types, callable folders, termination (0 model calls)
   natlang test --json                   # run examples.json on the real model
   natlang traces show CALL_ID           # inspect a failing or surprising call
   natlang traces fix CALL_ID --expected JSON   # lock in a regression example

2. Profile & pinpoint the bottleneck
   natlang profile .                     # latency, tokens, failures, silent failures, compiled artifacts, next step
   natlang diagnose .                    # zero-teacher local consistency probe
   natlang diagnose . --teacher PROFILE  # bidirectional teacher/student causal attribution

3. Adapt (Solve -> Absorb -> Compress)
   natlang kb add "LESSON" --scope fn:SITE   # test a scoped contrastive lesson (with `natlang kb rollback`)
   natlang kb graduate ID --function f.nl --name slug  # graduate a proven lesson into a readable SKILL.md
   natlang improve . --model MODEL           # rewrite instructions from recorded failures & escalations
   natlang supervise . [--supervisor PROFILE] # run the compact 5-verb Supervisor Workbench (or `--campaign`)

4. Compile down the cost ladder (auto-loaded by normal runs; `--no-compiled` opts out)
   natlang compile status .              # view calibrated decisions, crisp fast paths, KB, specializations, weights
   natlang compile decisions .           # calibrate single-pass scored decisions (.natlang/compiled/decisions/)
   natlang compile crisp . --site S --file fast.ts   # verify (0 FP on dev_fit + dev_canary) & persist fast path
   natlang specialize --program .        # mine repeated call-store approaches into verified crisp cases
   natlang tune .                        # hierarchical LoRA + soft states on native local models
```

## Symptom-to-action guide

| What you observe | What to run first | Why |
| --- | --- | --- |
| Type, scope, or loop errors | `natlang check --json` | Fixes structural bugs before spending any model calls |
| Wrong answer with valid output type (silent failure) | `natlang diagnose . --teacher PROFILE` | Separates program/oracle bugs from local-model weaknesses and ranks exact culprit functions |
| Unstable outputs across repeated local runs | `natlang diagnose .` | Zero-teacher local replicate probing surfaces boundary ambiguity |
| High failure rate or postcondition repairs | `natlang improve . --model MODEL` or `natlang supervise .` | Diagnoses recorded failures and updates instructions or structure under dev/confirmation gates |
| Missing domain convention on one call site | `natlang kb add "..." --scope fn:SITE` | Tests a site-scoped lesson without touching code; roll back with `natlang kb rollback` or graduate to `SKILL.md` |
| Finite-choice function using multi-turn tool calls | Add `readout: decision` (or `readout: instant`) | Scores options directly with calibrated confidence |
| Uncalibrated decision confidence / frequent escalations | `natlang compile decisions .` | Fits temperature calibration in seconds; persists to `.natlang/compiled/decisions/` |
| Predictable high-frequency calls burning tokens | `natlang compile crisp . --site S --file f.ts` or `natlang specialize` | Compiles deterministic slices to 0-token TypeScript gated by 0 false positives, with automatic neural fallback |
| Residual local-student gap with labeled examples | `natlang tune .` (or `--incremental`, `--rounds`) | Trains scoped weight adapters and composable soft states on native local models |

## Auto-loaded project artifacts and rollback

Ordinary `natlang run`, `natlang call`, `natlang test`, and `natlangRuntime({ programRoot })` automatically discover, validate, and apply project-local artifacts:

- **Calibrated decisions** (`.natlang/compiled/decisions/*.json`): applied per call site when scoring finite choices.
- **Verified crisp fast paths** (`.natlang/compiled/crisp/*.json` + `*.ts`): verified against their recorded source digest and constrained-source policy before loading, executed before the model call, and automatically falling back to the model on `{ hit: false }`, any runtime error, type mismatch, refinement failure, or `ensures:` failure.
- **Project Experience KB** (`.natlang/kb/store.json`): injects only site-matched lessons (`natlang:global`, `group:*`, `repo:*`, or matching `fn:<site>`) into the active call's context without cross-function prompt bloat.
- **Tuned weight releases** (`.natlang/tune/active.json`): served automatically when running on the matching local base model.

Pass `--no-compiled` (or set `NATLANG_COMPILED=off`) to bypass project-local compiled decisions, crisp fast paths, and KB lessons on a single run, `--no-weights` to bypass tuned weights, and `--no-adaptation` to bypass adaptation overlays.

## What works on any model vs. native local acceleration vs. research

| Capability | Any hosted or local model | Native local model stack | Research / training stack |
| --- | --- | --- | --- |
| Source compiler, `check`, `test`, `traces`, `profile`, `dashboard` | Yes | Yes | — |
| `examples.json` auto-bridged into `eval`, `optimize`, `teach`, `diagnose`, `supervise` | Yes | Yes | — |
| Project Experience KB (`natlang kb`) + graduation to `SKILL.md` | Yes (Layer-1 text store) | Yes (+ Layer-2 variational slots via HTTP bridge) | — |
| Calibrated single-pass decisions (`natlang compile decisions`) | Yes (with scoring backend or CPU decision model) | Yes | — |
| 0-FP verified crisp fast paths (`natlang compile crisp`) & `natlang specialize` | Yes | Yes | — |
| `natlang improve`, `natlang optimize`, `natlang teach`, `natlang supervise` | Yes | Yes | — |
| Hierarchical LoRA & composable soft states (`natlang tune`, `--incremental`, `--rounds`) | — | Yes | — |
| Call-graph fusion (`natlang check --fusion`) | — | Yes | — |
| Live one-pass neural site compiler & Tier-1.5 4K-param latent TTT (`--latent-ttt`) | — | Experimental / configured server | Active training |
| Memetic guidance & privileged self-distillation | — | Consumes exported states | Active training |

## Further reading

- [Authoring and design walkthrough](DESIGNING_WITH_NATLANG.md)
- [Running programs and model setup](RUNNING_PROGRAMS.md)
- [Evaluation suites and instruction adaptation](ADAPTATION.md)
- [Program improvement and directory reducers](PROGRAM_IMPROVEMENT.md)
- [Hierarchical weight and soft-state tuning](TUNING.md)
