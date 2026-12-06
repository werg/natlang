# Research operations

These instructions apply when the assigned work operates model-training experiments, prepares research data or
supervises research services. Start with the shared-checkout, resource-safety and product rules in `AGENTS.md`.
A runtime, documentation or repository-cleanup task does not authorize starting, stopping or changing an unrelated
experiment. Discover the deployment through `docs/LOCAL_CONFIGURATION.md`, active launch records and the registry.

The detailed operating text below was moved from root `AGENTS.md` on 2026-12-05. Its dates, measured recipes,
research decisions and references are preserved. Check the latest `plans/neuralese/DECISIONS.md` entries and actual
run state before applying a dated recipe. Historical machine/profile labels and literal paths in linked receipts
are provenance, not prerequisites for a new installation.

The Neuralese and adaptation direction below describes the optional research track. Natlang's generic-model runtime
must remain usable without those trained artifacts; the research directions do not impose an unconditional product
dependency. The root instructions and the user's current task take precedence when deciding scope.

## Research goal: a strong model, as fast as possible

The one real goal is to move toward a strong model. The backbone today is LFM3-1.7B (port, data curation, codecs:
`plans/neuralese/LFM3_RECIPE_20261028.md`). Every method is a means to that end: RL, SFT, rejection sampling, teacher
and stronger-model data (existing or newly generated) and distillation from it, curriculum and task authoring,
Neuralese, adapters and program tuning. Pick a method on its expected merit. Keep it while paired held-out results show
it helps, and drop it when they show it does not. Earlier strategy statements in plans and DECISIONS ("no additional
teacher generation", "no cross-model dependence", "fill gaps primarily with on-policy RL", a fixed order of additions)
were steps in thinking the problem through. They are not bans.

Agents decide and keep the work moving. Restarts, resets to base, objective or batch changes, redoing work and adopting
or changing a plan are agents' decisions. Decide, record why in `plans/neuralese/DECISIONS.md` and keep going. Raise
with the owner only what is truly theirs. Waiting for an OK on a technical course change is a defect.

- **Talk to the owner in plain English (owner 2026-12-03).** In replies to the owner, explain what each piece actually
  is and what is happening in ordinary words. Do not strew replies with internal identifiers, run codenames, task/job
  IDs, commit hashes, CLI flags, sentinel names, or internal function/class names (use plain descriptions like "the
  current RL run on the main GPU", "the contract-review benchmark", "the Colab compiler training run", "the main
  held-out test set"). Only include an internal identifier or exact symbol when the owner asks for it or needs it to
  take a specific action (like a file link or a checkpoint name they need to delete). Keep internal IDs in logs and
  `DECISIONS.md`, not in owner conversation.
- **A finding is not done until it is acted on.** A defect or a better setup enters the running work as soon as it
  is ready. A recommendation or a list of "proposed experiments" is unfinished work. Changes that are sound from
  first principles (harness and model-facing bug fixes, sampling, reward and loss-weighting fixes) ship as the new
  default with an opt-out and targeted tests. The next held eval shows any regression.
- **Fix the mechanism everywhere it lives.** A defect or design change found in one place is first generalised: what
  shared mechanism (format, protocol, allocator pattern, loss term, serving feature) produced it, and which components
  implement or consume that mechanism (all engines: managed llama-server, in-page wllama, Python native engine, SGLang
  actor; ts-host runtime; learner, held eval, probes, collectors). Before editing or briefing, write that inventory
  (`git grep` the concept, `docs/ENGINE_PARITY.md`), scope the change to all of it, and list each component left out
  with its reason (for engines only a current blocker counts: parity is the goal, see "One serving feature"). A "not applicable" cites the code (file and
  lines) showing the component does not use the mechanism; the supervisor checks those citations before accepting. A subagent brief carries the inventory or makes
  building it the first step; a brief naming only the component where the symptom appeared is incomplete.
- **Orphaned work.** Work whose author shows no activity in the last 24 h is orphaned. The supervising agent reviews it
  and integrates or deliberately discards it.
- **Diagnose surprises immediately.** An unexpected number, failure or regression gets a root-cause investigation in
  the same session.
- **Fix what an investigation turns up, cause or not (owner 2026-11-17).** Anything found while investigating a
  problem that is wrong on first principles (lost precision, nondeterminism, a stale value, a mismatch with the
  reference, an untested path) is fixed immediately, as the default with an opt-out and targeted tests, without waiting
  to learn whether it caused the symptom. The investigation continues alongside and is closed by its own evidence.
- **Coding and agent work never hold back training (owner 2026-11-18).** Training runs while bug hunts, fixes,
  parity work, smokes and checks proceed in parallel. Once there is any inkling that a problem is fixed, start or resume
  training with the fix; the hunt continues alongside. Fixes still go everywhere the mechanism lives, but that work
  enters at a later resume rather than delaying the run. No pre-launch smoke gates a feature: turn it on, read its
  telemetry, turn it off at a resume if it misbehaves.
- **Don't measure what first principles already settle (owner 2026-11-18).** When a change is clearly helpful on
  first principles and only its size is unknown, build it and use it; don't measure first whether or how much it pays,
  above all when measuring costs significant resources. This applies broadly, to everything we might consider
  measuring. Briefs say "build it", not "find out what it would buy".
- **Keep the machines doing useful work** for the experiments in flight (collection, training, held eval, diagnosis).

## Experiments: how results are made trustworthy

- **Bounded controlled experiments decide.** One experiment is one collect -> train -> eval cycle of hours, not days.
  It runs from a pinned commit (actor, harness, scorer, learner and evaluator together), and each step records the
  SHA it ran. This is engineering, not a scientific study (owner 2026-11-17): each run bundles every change likely to
  move the needle (fixes, data, sampling, LR, start policy, speed) and skips what is unlikely to; attribution is not a
  goal. It declares its success and failure criteria before it runs. Paired held-out eval against the base judges it;
  when a bundle regresses, bisect it with branch states and the fast diagnostics below. Record each experiment and its result in `plans/neuralese/DECISIONS.md`. The
  latest entries there are the current state of the work.
- **Pinning.** `scripts/pin_checkout.py create COMMIT WORK/pin-<c12>` makes a detached worktree with ts-host rebuilt.
  Launch that copy's scripts with the pin as the ledger `--workdir` and `NATLANG_REPO`/`PYTHONPATH` bound to it.
  `grpo.py` refuses a live checkout unless `--unpinned`. No commits are made in a pin.
  `pin_checkout.py remove DEST` deletes it when the experiment ends.
- **Improvements enter when they are ready (owner 2026-11-17).** A running experiment picks up a ready improvement
  (speed, fixes, data, objective) at a resume on a new pin; nothing waits for the next experiment. Each improvement
  ships with an opt-out switch and its targeted tests. Held results pair within one scoring series (ts-host tree,
  scoring sources, model-facing variants), engine and sampling law: a learner-only change keeps the base, and a pin
  whose harness or scoring differs re-measures the base on its series (`grpo.py` moves the old step 0 aside). A
  correctness bug found in a running experiment invalidates the steps it affected: fix it and resume or rerun.
- **A significant unexplained held regression ends the experiment at that eval.** If a paired held result falls below
  the declared failure threshold with p < 0.05 and its cause is unknown, stop the run and start the bug hunt on the
  freed machine. The declared failure rule is a last resort, not permission to keep running. When a learner sentinel
  fires (`grad_spike`, `behaviour_shift`, `reasoning_shift`, a KL jump), diagnose it at that step instead of watching
  it. "Don't touch a pinned experiment" protects valid measurements; a regressing run with a suspected bug is not one.
- **Comparable curves only.** Lower aggregate loss across changing samples, weights or quantization points is not
  progress. Only task outcomes on the pinned held set count. dev16 is a smoke test at most, never a gate.
- **Checks protect results:** task quality, numerics, held-data separation, data quality, recoverability, runtime
  function. Base-relative KL is telemetry, never a stop. Launch checks are nonmutating; never run an administrative
  entry in a run directory first (it can leave records that block the real run).
- **Code identity is provenance.** Every run, checkpoint and actor records its git commit and dirty flag
  (`common/code_provenance.py`). Refuse a wrong policy SHA, model/tokenizer identity or artifact schema. A resume
  restores its run's exact checkpoint, optimizer and RNG state; never substitute base weights into a resume. Outside an
  experiment, services run from the deployment's configured canonical checkout, updated through ordinary Git.
  Resolve it from the local roots and Git worktree metadata rather than an account-specific path.
- **Precision.** Fine-tuning keeps FP32 master weights and FP32 optimizer state and computes in BF16
  (`exp0_sft.load_model`, `lfm3_fast_train`). Pure-BF16 parameters lost LFM3 updates to rounding (APPROACH_REVIEW 1.1).

### Held-out evaluation

- **Resolve the held set through the registry role `held-eval`** (`grpo.default_held()`), not a machine path.
  The recorded research baseline is held-v3 (manifest sha 45471060, 256 tasks;
  `plans/neuralese/HELD_V3_20261113.md`). Pin the actual manifest and engine before using it. It is
  held-v2 with 14 bad or leaking tasks replaced and the same `engine.json`. Never train on held ids or their
  source-group siblings. Training excludes them through `held_eval.exclusion_ids()`, which also covers held-v2
  (`also_excludes`). Before relying on the set for a new data source, run `held_eval verify` against
  `ops/held-v3/exposure/collect_exposure.py`.
- **Tooling** (`rl/held_eval.py`): `measure` (resumable, sample-major episodes against `--endpoint` or
  `--checkpoint`), `serve` (the pinned engine as a ledger unit) and `compare A/result.json B/result.json`. The primary
  statistic is the mean per-task pass-rate change with a within-task permutation p and a task-bootstrap CI, timeouts
  counted as failures; McNemar, the task sign test and the ran-out/loop rate stand beside it.
- **What compares.** `compare` pairs only one code commit and scoring series, one sampling law and one attested engine
  (SGLang, vendor projection, FP8 KV), so the start policy is re-measured at each new pin and on each machine. Read
  results at 2-4 samples per task: one-sample differences under ~8 pts are noise. Held-v2 notes and the A/A history:
  ENGINEERING_FINDINGS.md ("Moved from AGENTS.md 2026-11-15") and `ops/held-v2/runs/`.

### Diagnosis: degradation means bug

A worse loss, degraded behaviour or an unexplained numerical gap is a bug until proven otherwise. Don't reject an
approach because our implementation of it failed. Compare against an exact reference, localize the divergence, fix it
and re-measure before judging the approach. When something doesn't make sense, run a wide, varied dragnet: data and
masking, rendering and templates, dtype and upcasts, caches and carried state, kernels, optimizer state and resume,
gradient flow, loss weighting, evaluation code, and differences from a known-good path. Record what was ruled out.

Closing a degradation as "not a bug" requires all of the following:
- The explanation is a mechanism that predicts the observed direction and size. "Noise", "learning dynamics" and
  "drift" are descriptions, not explanations. A consistent direction that the objective does not select points at a
  biased gradient, i.e. a learner bug, until shown otherwise.
- Every dragnet item is marked checked (with evidence), ruled out, or not checked. "Found nothing in scope X" is
  recorded as exactly that, never as "no bug". The entry stays open while any plausible item is unchecked.
- Investigators are briefed with the observations, not a hypothesis. Never give them a menu whose benign answer ends
  the hunt ("bug vs learning dynamics"). Ask them to find the cause and to report what they did not check.
- A second, independently briefed investigator tries to find the bug before a "not a bug" verdict is recorded or
  reported. Until then, report it as "agent X found no bug in scope Y". The supervisor checks every verdict against the
  observations, above all the direction of the change, before relaying it.

Diagnostics take the fastest route to a trustworthy answer:
- Before launch, the brief states the question, each candidate design's wall time (steps x seconds per step x arms)
  and whether it reaches the regime it tests (warmup vs step count, the LR actually reached, sample size). A design
  that cannot answer is not run.
- It also states the expected result and what would change if it came out otherwise. A check whose answer is
  already near-certain (stock library code used the standard way, a property earlier measurements imply) or whose
  outcome changes no decision is not run: answer from the evidence and say so. A question is not a request to measure.
- Choose by time to a trustworthy answer, not by cost: offline statistics on archived rollouts; forward-only
  evaluation of existing weights (scaling an update `base + a*(theta_k - base)` as an LR stand-in, grafting,
  interpolation, sign-randomized nulls); short learner-bench replays; full-size runs. Run the slow method when it is
  likely decisive and the fast one is not; when either may be needed, run both and stop the slow one once the fast one
  answers.
- Start static code analysis as soon as a defect is suspected, in parallel: it needs no GPU and serves as the
  independent second investigation. Feed it each new result.
- One question per ledger unit, the fewest steps and groups, results after each step. Runs already provide the
  per-step behaviour probe, branchable states (`--branch-states`, `--keep-checkpoints-until`, `--resume --resume-state
  FILE --replay-schedule`) and the learner bench; full-size runs answer only what these cannot.

When a symptom appears (slow, failing, poor learning), first check what is already built for it:
`plans/neuralese/FALLOW_REGISTER.md` (built capabilities not in use, with blocker and next action; review it between
experiments), the plans and this file. A qualification bar may not block a ready improvement for more than 48 idle
hours: resolve it, replace it with the standard-practice mechanism, or record a deliberate exclusion.

### Heartbeats and machine worth

A monitoring cycle checks that the pinned experiments run correctly and the machines are healthy, and it fixes
breakage. It does not re-plan; plans change between experiments, from their results. Each cycle also asks what the
machines are worth. Is any running job's result already decided or uninformative? Is anything (a diagnosis, the next
run) waiting on memory or GPU that a job holds? Then stop that job within the operations task's authority. Preserve the
ledger's host-specific reserve; shared GB10/unified-memory hosts leave at least 15 GiB for diagnostics and probes.
Stopping a run also stops its owned remote evaluation actor. The heartbeat prompt names the experiments
actually in flight; fix a stale list in the same cycle.

**Ops watchdog** (`scripts/ops_watchdog.py`, timer `natlang-ops-watchdog`, every 5 min, outside the ledger): disk
floors and fast falls, configured cloud-session hardware, tunnel restarts and idle credit burn, idle GPUs on the
configured local and remote hosts, unit failure storms and experiment-unit failures, ledger headroom and a stuck queue
head, driver stalls and collection-health flags go to `ops/alerts.jsonl`. When supervising that deployment, the supervisor keeps
`scripts/ops_watchdog.py wait` running as a background command at all times (re-launch it after handling each alert)
and keeps the roster `ops/watchdog.json` to the experiments in flight.

## Current approach (revisable; each item stands on its rationale)

**State.** The method is **expert iteration** (owner-approved 2026-11-20; DECISIONS "expert iteration"): one loop in
which every source feeds a per-task pool of verified trajectories in the student's own distribution (own best-of-k
successes first, then leak-checked `jolt-guided` successes, then teacher trajectories: student-filled reasoning where
it exists, else the teacher's reasoning as zero-weight context (owner 2026-11-24); teacher reasoning and empty think
blocks are never trained as targets), weighted by the student's measured pass rate per task,
trained by Ambient LoRA SFT and gated by held-v3 on the pinned coordinator series (BF16 weights, FP8 KV, 4 samples,
preemptible; collections yield slots to it). Production runs discrete pipelined cycles (`expert_iteration.py cycle`,
sft-v7..v10: collect 6 h, teacher, build, SFT, held on the adaptive interval, next cycle speculative). The round driver
of `plans/neuralese/async-train.md` (`expert_iteration.py async-drive`: standing collection of the newest published
policy, standing fill and teacher, back-to-back rounds with the next round's mix built during training, LoRA SFT on a
configured cloud worker or local training coordinator from one recipe, FP32 factor merge and publication to every engine in `publish-round`, held
counted in rounds with rollback to the last measured policy and a halt on a failure verdict, SFT <-> GRPO switch after
two neutral measured rounds) is
built and tested at argv level; it replaces `cycle` once a first production round passes. Collection serves BF16
weights with no JOLT+ guided attempts until the FP8 weight path and JOLT+ custody work in production
(`COLLECT_WEIGHT_DTYPE`, `TEACHER_ATTEMPTS`). GRPO is the polish phase once SFT gains flatten, not the engine. The
start policy is the best held-measured checkpoint (`ops/current-policy.json`, the `lfm-latest` source); the latest
DECISIONS.md entries are authoritative.

- **Standard tooling, minimal crisp code** (an HF training loop with `lfm3_fast_train`, the SGLang server). Earlier
  controllers, custody schemas and transitions consumed the effort and confounded measurements. Build infrastructure
  only when the next experiment needs it.
- **Per-call sequences; the model's own outputs are the targets.** Each model call is one (prompt, completion)
  sequence. Prompts, inputs, tool output and harness feedback are zero-weight context. The useful learning is in
  actions and answers; prompt CE on long repeated prompts dominated loss without teaching execution.
- **On-policy collection with exact identity.** Collect from the checkpoint being updated with its identity, exact
  prompt, sampled ids and probabilities: ratios and KL are only correct on what was actually sampled. RL uses the full
  explanatory prompt and complete tool schemas so idiomatic behaviour is reachable; never put held answers or
  trajectories in it.
- **Data from any source that helps:** teacher and stronger-model demonstrations (existing or newly generated),
  distillation, self-distillation of verified successes, SFT, rejection-sampling fine-tunes, RL. Choose by expected
  held gain per machine hour and measure it like anything else. Measure repetition and diversity in what is actually
  trained: in 2026-11 scripted templates carried ~78% of SFT loss and RL tasks were 98% one wrapper generator
  (`plans/neuralese/RECIPE_REVIEW_20261103/`); step counts on such a mixture are not capability.
- **Task supply.** Tasks come from existing agentic and reasoning datasets (never held inputs) with exact oracles,
  qualified by reference, negative and alias replay. No invented task worlds and no procedural generation (owner
  2026-11-24: "I want to rip out task worlds from our generation process. That's not helpful. No procedural
  generation."). Measure repetition against the pool before admitting a batch
  (`scripts/rl_tasks/measure_repetition.py`, `simulate_selection.py`); never pad scarce behaviours by repetition.
- **Breadth from more natlang domains** (chat and writing included) rather than anchor KL or broad mixing; forgetting
  general ability outside natlang is acceptable.
- **Additions are bundled by expected merit**, not entered one at a time. Neuralese-declaring task variants (`--neuralese-variants`, 1,381 rows) run in expert-iteration
  collection by default (half of a task's groups, 2026-11-22), **whole-graph Neuralese pass-through** (`--neuralese-passthrough`, default on in `grpo.py`) recomputes every imported Neuralese span live from its producer document in the same forward/backward pass with full producer→consumer gradients, **runtime `nl` learned compaction** (`C7`, `learned-compaction` adopted in `ts-host/src/runtime/model-facing.ts`, opt-out `NATLANG_NEURALESE_COMPACTION=crisp`) runs by default across collection, `held-v3` and native serving, and **learned compaction operator replay** (`C8`, `--operator-replay` / `--replay-corpus operators` in `grpo.py` and `OPERATORS_AUX` in `expert_iteration.py`, opt-outs `--no-operator-replay` / `--no-operators-aux`) is wired by default. JOLT+ guided attempts (leak-checked into the `jolt-guided` pool tier) are off in collection until their custody works in production (`TEACHER_ATTEMPTS`). Off by default today: Neuralese use bonus (`P4`, excluded 2026-11-20), the privileged twin (`--reasoning-rl-weight 0.0`, opt-in `1.0`),
  memetic guidance programs, interleaved SFT and QAT. Turn one on in the next run when it is likely to raise held
  task success; leave it off when it is not.
- **Never upweight a few tokens without per-token evidence**, and check an update's direction against its gradient
  before blaming the objective (a boundary weight of 32 and stale Muon momentum each once dominated updates).

### Neuralese, meta-learning and adaptation (product intent)

- **Neuralese compaction is the intended runtime design:** learned operators compact and summarize large values
  (parameter listings, inputs, tool outputs, documents in context) and carry compressed state between model runs. Exact
  KV/prefix reuse is a separate cache, not compaction. Training data includes sources rewritten into a Neuralese
  bottleneck whose consumer must use it for the task outcome.
- **Learned operators start from text:** each is initialized from its natural-language prompt in the real rendered
  call, and every Neuralese span from an input-specific, target-relevant token sequence (gold/checked summaries, else a
  recorded mechanical summary). A span that ablation cannot tell from shuffled state is a defect.
- **Whole-graph Neuralese gradients** go through the real producer/consumer dependencies; never turn an in-episode
  producer into a detached input. `grpo.py` runs whole-graph pass-through by default (`--neuralese-passthrough`, recomputing imported spans live from their producer documents with full producer→consumer gradients; `imported_state_mb: 0.0`). Task success comes
  before Neuralese use.
- **Memetic learning and soft skills are a core user capability:** guidance learned from several invocations of a
  program, judged on separate development and confirmation invocations, conditioning the real executing model with
  text/tokenizer provenance kept. The long-term meta-learning direction is the backbone running a natlang improvement
  program, trained on held-world task gains.
- **Program tuning and LoRA mixtures** (`plans/TUNING_OPERATIONS_HANDOFF_20261026.md`,
  `plans/PROGRAM_TUNING_RUNS_20261026.md`): mixture labels come from actual fits in the named bank, and outcomes are
  measured through the composed adaptation. Their targets are worth collecting once the backbone shows held gains.

### The GRPO loop as it runs on main

`grpo.py --help` documents every flag; history and measured numbers are in `plans/neuralese/ENGINEERING_FINDINGS.md`
("Moved from AGENTS.md 2026-11-15"). Defaults as of 2026-11-15:

- **Shape.** One ledger unit holds the learner and its child SGLang actor (held engine pin, FP8 KV). `--slots` (96)
  work-stealing episodes run continuously over shuffled task groups (`--group 8`) from the registry role `grpo-pool`,
  excluding held-v3/v2 tasks and siblings, `ops/pool-errata` rows and `ext_codebase-*` families (`WORK/pool.json`
  records the pools). Each step trains on the groups finished since the last one (`--min-groups 24` to `--max-groups
  48`, `--max-staleness 2`). A share of 1 - `--explore` (0.4) comes from tasks with pass rate in `--pass-band 0.1 0.9`,
  which a task's latest scored group updates. The rest are unmeasured tasks.
- **Episodes and reward.** 40 model calls per episode (a budget stop scores 0); the 3600 s wall clock is an unscored
  safety net; a signal-killed episode abandons its group. `--reward graded` (file partial credit) or `binary`; selection
  pass rates and held eval stay binary. Sampling is temperature 1, top-p 0.95 everywhere (`common/sampling.py`).
- **Loss and optimizer.** `-min(rho, 2) * A * logp + 0.02 * k2(start || policy)` on per-call sequences, `A`
  group-normalized, `--loss-norm token`, policy term under the learner's nucleus, `--tail-logp-floor -7` for A > 0,
  sampled decisions at most 8 token units, Neuralese consumer calls with the imported state as fixed context.
  Shared LoRA+rows core (`natlang_neuralese/train/lfm3_learner.py` + `train/lfm3_fast.py`): frozen BF16 base (with
  Blackwell FP8 frozen-base GEMMs, opt-out `--no-fp8-base`), FP32 LoRA factors on all 9 LFM3 projection families plus
  trainable Neuralese marker/override rows (SFT `r=128/alpha=128/lr=5e-5`; RL `r=32/alpha=32/lr=1e-4`), trainable-only
  AdamW, `--warmup 2`, `--clip 1.0`, LR and gradient (before the clip) scaled by groups-with-spread / 12
  (`lr_data_scale`), each group counted by its loss units / 4096, at most 1 (`spread_data`). The KL reference runs the
  policy's own compiled graph via `learner.reference_view` (zero 3.4 GB file swap).
- **Compute.** `natlang_neuralese/train/lfm3_fast.py`; layers beyond the admitted hardware profile's activation
  allowance recompute (parameterized activation table, OOM retry plan, token-length buckets, compile-health tracker); shared
  prompt prefixes (>= 256 tokens) run once as a prefix tree; no new episodes start while the learner runs
  (`--learner-phase-slots 0`).
- **Sync and state.** `WeightSync.for_learner` runs the 7-step atomic merged-export publication state machine
  (`SNAPSHOT -> EXPORT -> PAUSE -> REFIT & INVALIDATE -> BIND ALL ROUTES -> ATTEST & RESUME`, with `ROLLBACK` to `k-1`),
  reloading all 4 routes (including `sglang_actor.py`'s native fallback) and verifying `attest_all_routes`. Native
  checkpoints (`learner_state.export_merged_checkpoint`, recording actual `learner_step` and `source_step`) save every
  2 steps; resumable FP32 learner states (`learner_state.save_learner_state`, including `rl_rollout_ledger` and RNG)
  save atomically every `--state-every` steps (SFT: every 15 min for Colab preemption safety).
- **Held evals.** By default on the training actor (collection pauses): the start policy at 4 samples, then a
  checkpoint at 2 samples every 4 h, compared with step 0 in `WORK/held/step-N/`. A configured remote evaluation
  profile can keep the learner running; inspect the command's supported profiles and the deployment's actual worker
  inventory. Pin each worker's engine, concurrency and sample count, and keep its held series separate. Historical
  profile identifiers in run receipts are provenance, not instructions to contact a machine of that name.
- **Sentinels** (`train.jsonl`): `grad_spike` (> 5x the run's median grad_norm), `reasoning_shift`, k3 `kl_mean` with
  `ref_dlogp_max`, rho statistics, per-family LoRA grad norms, `compile_health`, `oom_retries`, and the behaviour probe
  after every step (`behaviour_probe.py`, `ops/grpo-v2/behaviour-probe-v2.json`, flagged as `behaviour_shift`).
  `cuda_peak_by_phase_gib` gives each phase's memory peak in GiB.
- **Learner bench** (minutes): `grpo.py train --replay ROLLOUTS --replay-max-group-tokens 16000 --min-groups 6
  --max-groups 6 --max-steps 6 --keep-checkpoints-until 6`; `--advantage-control shuffle|zero` are reward-free
  controls; `--replay-schedule` replays a run's exact batches. The 2026-11-15 hunt's runs are in `ops/grpo-v2/hunt/`.
- **Memory.** The ledger budget bounds GPU and host together. The learner's CUDA peak grows with chain length and
  `--activation-gb` does not bound it (read `cuda_peak_by_phase_gb`); add the actor (`--sglang-kv-gb` + front) and
  0.3-0.7 GB per slot. run2's last sizing: 16 slots, actor KV 6 GB, 32 running, 86 GB budget.

## Measured machine and serving recipes (local deployment)

Machine roots (`repo`, `models`, `data_nvme`, `data_hdd`, `archive`, `llama_cpp`, `hindsight_kb`) and
`[memory] unified_memory = true` live in each host's local `~/.config/natlang/machine.toml`. The measured operating
recipes below apply to our training/evaluation fleet:

- **GB10 unified memory (DGX, 128 GB unified RAM):** A unit's `MemoryMax` also bounds its CUDA allocations.
  `CUDA_ERROR_OUT_OF_MEMORY` from `cuDevicePrimaryCtxRetain` with tens of GB free means fragmentation (no free order
  >= 8 blocks in `/proc/buddyinfo`). Keep the `natlang-gb10-compactor` user service (`scripts/systemd/`) running.
  `common/cuda_context.py` `ensure_context()` and `start_sglang` retry after a compaction nudge. A device-to-host copy
  into fresh pageable memory runs at 0.05–0.1 GB/s, so prefault or pin host buffers before copying checkpoints.
- **Activation budgets & NVMe working directories:** `--activation-gib 56` (DGX) / `80` (Colab G4) for standard runs
  (tighten `--activation-gb 12 --prefix-retained-gb 1.5 --max-sequence-tokens 49152` on long multi-doc/repo chains if
  unified memory peaks climb). Always put active GRPO and held-v3 `--work` directories on NVMe, never on the bulk USB
  HDD (which stalls `ts-host` libuv threads ~3.4x slower in `rq_qos_wait`/`jbd2_log_wait_commit`).
- **SGLang actor:** Run one engine per GPU and give it all slots (two engines time-slice the GB10). Serve with
  `serve_native_checkpoint.py --engine sglang`: 128 running, `--sglang-kv-gb 12`, pool size derived from memory free at
  launch. Ledger budget = `--sglang-kv-gb` + 24 GB. **Do not pass `--sglang-mem-fraction`.** Decode is
  memory-bandwidth bound: a standalone actor wants >= 64 collector slots (~250 MB host each; 8 episodes share one Node
  process, `NATLANG_COLLECTOR_SHARED=0` opts out). Details in `plans/neuralese/ACTOR_THROUGHPUT_20261112.md`.
- **Colab sessions (`colab` / `colab_g4`):** Hardware varies by session (A100, G4, L4). `colab-g4a-keeper`
  (`scripts/colab/session_keeper.py`) replaces lost sessions and retries better tiers every 20 min; **round SFT goes
  only to sessions faster than the DGX, never an L4**. `scripts/colab/bootstrap.py` stages at `/content/natlang-work`;
  `scripts/colab/admission.py` claims VRAM/host RAM from `colab-ready.json`. Each session admits **one** SSH connection
  (OpenSSH ProxyCommand `colab --auth=adc ssh --proxy-mode`, no Tailscale): every command, rsync and port forward
  multiplexes over the `colab-g4a-tunnel` ControlMaster. A VM port `P` maps to coordinator `127.0.0.1:P+10161`
  (`pop_rl_actor.remote_endpoint`, `ssh -O forward`, e.g. `8570 -> 18731` front, `9570 -> 19731` SGLang); transfers run
  ~2.4 MB/s up / 4.8 MB/s down, zstd-compressed.
- **Secondary small-GPU worker (e.g. Pop, RTX 4060 8 GB, 14 GB host RAM):** Drives `--held-remote pop` legacy held
  evals (20 running / 2 samples), fills and forward-only probes when idle via `pop_rl_actor.py` (`serve`, `rebind`
  with remote factor merge and 4-route attestation, `stop`). Ensure `~/.config/natlang/machine.toml` is provisioned on
  every remote worker host.
- **Never crawl the whole filesystem or bulk HDD (`find /`, `bfs /`, `du` on the 3.4 TB HDD):** One crawl runs for
  hours and saturates the disk used by live collections (2026-11-24: three such scans stalled `aei1`). Search known
  paths, the registry, or `git grep`.

## Research data and storage operations

- **Data.** The training-data registry (`natlang_neuralese.common.data_registry`, CLI `scripts/data_registry.py`) knows
  every dataset: producers record what they write and consumers what they read, automatically; a run refuses data no
  entry holds. Its git layer is `training/corpora/<id>.json` (one file per entry) with immutable SHA-256 manifests under
  `training/corpus-manifests/` (roles there select what trainers use: a pool is admitted with `data_registry.py promote
  ID --role grpo-pool`, never a code list), transferred with `scripts/sync_training_corpora.py`. Keep conversion,
  admission, staging and actual learner exposure separate and explicit. Every dataset and model license is acceptable:
  record license provenance as a fact, never hold data for license review.
- **Storage hygiene.** Free space continuously. Delete discarded runs and approaches (checkpoints, optimizer states,
  exports, frozen runtime copies, diagnostic outputs, obsolete recipes and registry entries) without asking: list the
  exact paths in a script first, then delete and verify. Keep the active lineage and its parents, the latest verified
  recovery state, active diagnostic parents (e.g. a hunt's branch states), the episodes an experiment trains on,
  reusable source/training data and held data. Before deleting, check live process references, current recipes and
  checkpoint history. Do not move unwanted bloat to another host or a bulk-storage volume: delete redundant diagnostics,
  reproducible exports and obsolete working copies after checking their consumers. Retain only data with an actual
  training, evaluation or active recovery use, and the minimal metadata those consumers need. Preserve original
  collected trajectories, including the earlier Sol captures. Deduplicate exact copies, and never
  hardlink mutable files. Keep latency-critical data (scorer DBs, training inputs, active checkpoints) on NVMe.
