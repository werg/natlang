# Repository instructions

These instructions govern work on this repository. When writing or running your own natlang program, work in your
own directory (`natlang init my-program`) and follow the generated `AGENTS.md` and the natlang authoring/integration
skills (`natlang skills install`). The language and CLI are documented in `README.md`, `docs/RUNNING_PROGRAMS.md`
and `spec/SPEC.md`.

## Scope and local configuration

This checkout contains the language/runtime, automation and evaluation with generic models, and optional
model-training research. Product work must not acquire an unconditional dependency on Neuralese models or artifacts.
A product fix or documentation task does not authorize changing an unrelated training run.

For model-training experiments, research-data preparation, or supervision of research services, read
`docs/RESEARCH_OPERATIONS.md` before acting. That document holds the training policies, measured hardware recipes,
research direction and dated operating details formerly kept here. Research recipes are not generic runtime defaults.

Discover the checkout with `git rev-parse --show-toplevel`. Use repository-relative source paths and the existing
logical-root resolver (`natlang_neuralese.common.paths`) for deployment data. Machine roots, hardware policy, SSH
aliases, service endpoints and credentials belong in local configuration, not agent instructions or source defaults.
See `docs/LOCAL_CONFIGURATION.md` and `DEV_SETUP.md`.

## How we work (owner directives)

- **Talk to the owner in plain English (owner 2026-12-03).** Explain what each piece actually is and what is happening
  in ordinary words. Do not strew replies with internal identifiers, run codenames, task/job IDs, commit hashes, CLI
  flags, sentinel names, or internal function/class names (say "the current RL run on the main GPU", "the main held-out
  test set", etc.). Include exact identifiers or paths only when the owner asks for them or needs them to act (such as
  clickable file links in a code review). Keep detailed IDs in logs and `DECISIONS.md`.
- **Agents decide and keep the work moving.** Technical course changes, restarts, plan updates and cleanups are agents'
  decisions. Decide, record why where appropriate, and keep going; raise with the owner only what is truly theirs.
  Waiting for an OK on a technical course change is a defect.
- **Engineering, not science; move fast (owner 2026-11-17, 2026-12-05).** Bundle improvements likely to move the needle
  rather than waiting for unconfounded single-variable measurements. **Don't measure what first principles already
  settle (owner 2026-11-18):** when a change is clearly helpful on first principles, build it and ship it as the default
  with an opt-out and targeted tests rather than spending compute measuring whether it pays.
- **A finding is not done until it is acted on; fix what an investigation turns up, cause or not (owner 2026-11-17).**
  Anything wrong on first principles (lost precision, nondeterminism, stale values, reference mismatches, untested
  paths) is fixed immediately as the default with targeted tests, while the main investigation continues alongside.
- **Fix the mechanism everywhere it lives.** Before editing a shared mechanism (format, protocol, allocator pattern,
  loss term, serving feature), inventory every consumer (`git grep`, `docs/ENGINE_PARITY.md`) and scope the fix across
  all of them, citing code for any component deliberately excluded.
- **Orphaned work.** Work whose author shows no activity in 24 h is orphaned: review it and integrate or deliberately
  discard it.

## Evidence and provenance

- Judge claimed improvements on task outcomes with held-out inputs. Keep training, authoring/development and final
  confirmation data separate, including source-group siblings. Training reward and lower loss are not independent
  evidence of end-to-end automation quality.
- Compare the same benchmark version, split, model roles, engine, sampling law, resource allowance and scoring
  implementation; report denominators, failures and uncertainty. Re-measure a baseline when its scoring series changes.
- Record code revision and dirty state, model/tokenizer identity, configuration and artifact hashes. Keep immutable
  manifests and historical receipts exact. A resume restores the run's actual checkpoint, optimizer and RNG state.
- Dated plans and handovers are historical evidence, not setup instructions. Use `plans/README.md` for navigation and
  the active run's launch record and registry for current state. Preserve old Git objects or a verified archive when
  changing publication history: pins, registry snapshots and checkpoint provenance refer to them.

## Local and shared-machine operation

- **Discover the deployment.** Read local machine configuration, the active run's launch record, the registry and
  the installed service inventory before choosing paths or compute. A coordinator may own durable data and
  publication; optional remote workers may collect, train or evaluate. Choose by measured hardware and memory,
  not hostname. For cloud workers, preserve checkpoint synchronization, detached execution, transport multiplexing
  and hardware admission in the existing worker lifecycle. Never assume a cloud session or SSH alias exists.
- **Memory ledger.** On a machine shared with training or model serving, every build, test and probe runs through
  `scripts/memory_ledger.py run --unit <family>-<id> --budget-gb N -- ...`. This includes CPU-only work and automatic
  source-wrapper builds. Units are asynchronous: wait for completion and read their logs. Priority is
  `--priority high` for training/GPU runs, `low` for data generation and repository checks, and the default
  `medium` for model smokes and evals. Keep the configured reserve; never lower it merely to admit a check.
  Never report tests as passed when the ledgered run did not happen. `memory_ledger.py adopt` changes accounting,
  not a unit's `MemoryMax`. Restart a stopped transient service under a fresh unit name. Ledger units do not inherit
  the caller's shell environment: pass the required environment and checkout explicitly. Containers get
  `--name <ledger unit>` and are declared with `memory_ledger.py run --container <name>`.
- **Unified memory.** GPU memory shares system RAM on GB10-class hosts. The ledger observes both host and CUDA
  use; a cgroup memory limit alone is insufficient protection. The local `[memory] unified_memory = true` policy
  preserves the 15 GiB default reserve even if GPU discovery is unavailable. Actual GB10 hardware also selects that
  reserve. Keep the deployment's compaction service running when installed; `common/cuda_context.py` and the actor
  launcher already retry after a compaction nudge. Prefault or pin host buffers before large checkpoint copies.
- **SGLang actors.** Use one engine per GPU unless a measured execution profile explicitly says otherwise, and size
  its slots, KV cache and host allocation from actual available resources. GB10 measurements and launch recipes are in
  `plans/neuralese/ACTOR_THROUGHPUT_20261112.md`; their numerical settings are not defaults for other hardware.
- **Environments.** Use the checkout's compatible Python environment, selected explicitly with `NATLANG_PYTHON`
  where needed. `scripts/check-main.sh` discovers `.venv-neuralese`, then `.venv`, including the primary worktree's
  environments. Bind `NATLANG_REPO` and `PYTHONPATH` to the checkout under test. Repository checks require an official
  Node build with TypeScript stripping; `DEV_SETUP.md` documents discovery. Host process guards need an interpreter
  that supplies `os.pidfd_open`. Standalone tests use a disposable `NATLANG_HASH_CACHE` and
  `OMP_NUM_THREADS=1 MKL_NUM_THREADS=1` (`check-main.sh` sets them).
- **Processes.** Any agent may stop, kill, restart, relaunch or remove any process, unit, ledger job or container
  without asking; record why and preserve its recovery state. Stop by systemd unit name or explicit PID, never by a
  pattern. Repository cleanup or a build is not permission to stop unrelated work.
- **Bound filesystem searches.** Never crawl the whole filesystem or an entire data/archive volume. Such scans
  can saturate storage used by live collections. Search known paths, the registry, `rg --files` or tracked files.
- Do not add or remove hardlinks to source, manifest or index files while live readers stream them: ctime changes
  invalidate strict reader checks.

## Shared checkout, code and data

- **Work lands on main** in the configured shared checkout. Discover its path through Git and local configuration.
  Commit small steps promptly and push often to `origin/main` with
  ordinary git (pull, merge, rebase). Stage only your own paths and commit them in the same command
  (`git commit -- PATHS`), because a bare `git commit` takes what others staged. Never amend, reset or rebase shared main
  while another strand can commit. Reconcile divergent history with a normal merge, never a force-push. Never stash or
  discard changes you didn't make, never push mid-rebase or mid-merge, and never stage `node_modules` symlinks. When
  resolving a conflict, keep both sides unless one was removed on purpose. Worktrees are short-lived: merge their
  commits promptly and remove them. Don't copy source trees between machines.
- **Push gate.** Run `scripts/check-main.sh --quick` before pushing. The full `check-main.sh` runs under the ledger
  nightly and its failures are fixed promptly; it does not gate pushes. Main stays green.
- **Lean codebase, economical tests.** Remove legacy infrastructure outside the current direction (code, tests, docs,
  recipes, registry entries, compatibility shims and fallbacks; there are no deployed users to stay compatible with).
  Git history is the archive. Keep source/training data, protected held data and live recovery dependencies. Run the
  targeted tests for a change. Fix every failure you see whatever its origin; don't rerun suites on a base commit to
  assign blame.
- **Data and recovery.** Keep protected held-out data, immutable manifests, checkpoint lineage and active recovery
  dependencies intact. Record actual data and model provenance. A repository cleanup does not authorize changing an
  unrelated run or its data. Read `docs/RESEARCH_OPERATIONS.md` before operating research data or storage cleanup.
- Engineering findings and incident history: `plans/neuralese/ENGINEERING_FINDINGS.md`. Read the relevant section before
  changing that code.

## Natlang-native work (product rules)

These rules apply to every agent on every machine for the product: the natlang language, runtime, compiler, tools and
apps. Paste the short form into any subagent brief. The training and RL stack is the exception: it uses standard
tooling and minimal crisp code.

**The main rule: think in natlang-native terms.** Before building anything in the product (an app, a runtime
component, a compiler pass, a tool, a policy, a review step), first ask how it would be a natlang program: typed
natural-language functions, callable folders, services for the outside world, and crisp code only where exactness or
the outside world requires it. Start from that design and justify every piece of crisp code. Do not start from
conventional code and add natlang afterwards. The rules below follow from this one.

- **Policy is natural language; mechanism is crisp.** Any product component that decides something (which tier serves,
  what to fuse, what to promote, which task runs, how to recover) is a natlang program, including natlang's own runtime
  and compiler. Crisp code is for the outside world (services), the CLI, exact durability (atomic commit), exact
  verifiers of what the stages produce, and plumbing. When a policy is hot, give it one interface with a crisp and a
  natural-language implementation selected by a setting (`ts-host/src/runtime/pluggable.ts`); crisp may be the default.
- **Port end to end, unit by unit.** A system "in natlang" has its whole logic as natural-language stages decomposed
  like the real system. For every part, record whether it becomes its own function, one instruction, implicit (rare) or
  a crisp helper, and why. Spell algorithms out as numbered steps over named data for small models. Write
  DECOMPOSITION.md first, then implement and merge; owner review happens afterwards (queue: `plans/OWNER_REVIEW.md`).
- **Decide model-facing changes on first principles.** Fix bugs and structural problems in what the model sees directly,
  never gated on an A/B: lost or erased actions, history that differs from what was sampled, needless prompt rewrites,
  limits below the model's capacity. Record each in `plans/MODEL_FACING_CHANGES.md`; held-out evaluation of the next
  checkpoint shows any regression.
- **Teach in errors, not prompts.** Never spell out a wrong form in a prompt; it primes the model to produce it. Handle
  wrong forms in the runtime and teach the fix in a one-sentence error. Prefer making standard JS idioms work over new
  names, and be very circumspect with new model-facing names. Every user-facing semantic change updates the covering
  reference of `skills/natlang-authoring` or `skills/natlang-integration` in the same push, with recovery advice for
  each new error. Native-training and training-application notes go to `docs/NATIVE_RUNTIME_NOTES.md` and
  `docs/SEMANTIC_APPLICATION_NOTES.md`, not the skills (`skills/README.md`).
- **One serving feature, every engine.** The managed llama-server, the in-page wllama build, the Python native engine
  and the SGLang actor serve one protocol, and parity is the goal. A serving change (request field, cache, scoring,
  sampling, capture, state handoff) lands on every engine in the same work stream, fork changes and releases included.
  A wider parity gap found along the way is closed too, not labelled "not applicable". A row in
  `docs/ENGINE_PARITY.md` records only a gap blocked right now, with the blocker named; it is never a deferral. Fork pins
  move only through `scripts/update_llama_runtime.mjs --fork`, which vendors the in-page build from the same release;
  never hand-build or hand-edit `ts-host/vendor/wllama`.
- **No premature limits.** Termination is structural (no while loops; recursion on a smaller argument; `iterateOn`
  with a measure or a natural-language predicate), not budgets or default timeouts. Add a resource limit when a problem
  shows up.
- **Apps:** decide on a snapshot (model calls), then apply a pure bounded commit. Effects are data, timers are state,
  and derived values form a DAG. Stay close to JS semantics.
- **One implementation per concept.** Before adding a mechanism, look for the existing one (specializer, call store,
  pluggable, refinement shadow, shared hashing in `natlang_neuralese/common`) and extend it.
