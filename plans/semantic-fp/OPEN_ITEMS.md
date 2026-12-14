# Open items register

This register lists every known open item, each with an owner or a deliberate deferral. It is kept by the coordinator and reviewed at every 4-hourly review.

An item leaves the register when its fix lands on main. A finding reported by an agent enters here the same day, unless that agent is fixing it itself.

## In flight

| Item | Owner |
|---|---|
| Neuralese states written in their producing context (DECISIONS 2026-11-25): (1) aei1 picks up the rebuilt subagent data (`sa2nl-20261125/*-ctx`, flags in that entry) and drops the context-free `neuralese-graph` aux until it is rebuilt with `sft_sources neuralese-graph` (in-context rewrite, default) at the next driver restart; (2) the collection/held fronts move to a pin with the in-context write; (3) flip the read default to splice (`NATLANG_NEURALESE_SPAN_IN_CONTEXT`) once `neuralese_readback_probe.py` passes spliced on a trained policy; (4) in-page wllama text writer (ENGINE_PARITY gap row); (5) whole-graph replay of a producing prompt that imported a spliced state | coordinator (1-3); unassigned (4, 5) |
| Paid Vertex teachers paused (owner 2026-11-24 10:00: credits almost empty). When refilled: qualify Gemini 3.8 Flash (thought summaries now captured), Gemini 4 Hydrogen, GLM-5.2 and DeepSeek V4.1 Flash / gpt-oss-120b (Model Garden, raw reasoning) on `ops/ei/teacher-qual-20261124` (plan and estimates: DECISIONS 2026-11-24 "free teacher providers"), then re-add the best to `ops/ei/teachers.json` (`expert_iteration.VERTEX_TEACHERS`) | owner (credits), then the teacher-providers agent |
| Free teacher candidates: `natlang-teacher-free-models.timer` (every 6 h) lists the free LLM APIs, probes, qualifies and admits qualifying models into `ops/ei/teachers.json` itself (DECISIONS 2026-11-25 16:30); the dashboard lists only qualified models whose quota group is full (a swap decision); owner signups that would add providers: `scripts/teacher_free_models.py signups` | teacher-providers (coordinator assigns); signups: owner |
| Pin move to the fork release carrying `reasoning_ids` (89026ef24, run 45324416069), with its ENGINE_PARITY row; then split and reasoning_ids parity across four engines on real readouts (DECISIONS 2026-11-24 05:30) | B10 agent |
| Tool-call grammar on the collection actors: move the DGX and Colab SGLang checkouts to fork 17e3458c2e (`NATLANG_GRAMMAR_PREFIX`; `training/neuralese/sglang-fork.json`) at the next boundary with no live actor; the Python engine and the learner already apply it (DECISIONS 2026-11-23 "constrained decoding with an exact learner law"). Watch `law_masked_fraction` in `train.jsonl` and `natlang_tool_grammar_refused_openings_total` | coordinator, at the next actor boundary |
| Managed llama-server and page drop the tool grammar under `x_natlang_rl_capture` (ENGINE_PARITY gap row): exact replay needs the fork to compile the same xgrammar structural tag (server and wasm build) and record it | unassigned (needs a fork release; no training source reads fork captures today) |
| Benchmark arm D on sft-v9 (specialize, tune, escalate); then regenerate `examples/triage/bench/results/2026-11-23.json` with D | armed driver `semantic-fp-bench/triage-20261123b/driver.sh` (waits for the policy server's 18.9 GB ledger claim); the coordinator commits its `results-ABCD.json` |
| Memetic layout fix (c64d250b2) on a real actor | queued unit `memverify-dgx3`, then the round 1 health report |
| held-v4 sft-v6 reference measurement | Pop unit `popheld-hv4-sft-v6`; the coordinator appends the result to DECISIONS |
| Remove the legacy `expert_iteration.py cycle` mode once aei1's round 1 has a held verdict (AGENTS.md: async-drive replaces cycle) | coordinator, after the r0001 verdict |
| Typed-contracts before/after measurement (30 tasks x 2 samples, prose vs typed): not completed (Colab front taken by aei1's SFT, DGX actor saturated); partial 6/9 vs 3/6 in `ops/typed-contracts-20261123/measure-colab-partial/`. Rerun with `ops/typed-contracts-20261123/driver/supervise2.sh` (set `SHA=` to the current policy) when an actor has room, then append to DECISIONS "typed output contracts" | coordinator (deferred: no free actor 2026-11-23) |
| aei1 round 1 build, SFT and held verdict | aei1 driver; the coordinator reads its health report |

## Corpus migration (M2 follow-ups, DECISIONS 2026-11-23 18:30)

Unowned until the coordinator assigns them:
- The 6 rejected design-brief gates (012, 013, 017, 021, 026, 028): retry through `nextAttempt.nl` with the comparison's problems.
- Driver pilots 036, 040 and 057 (Luna-written, type-checked): measure the judged workflow cases, then settle.
- 061: rejected because the signature list changed.
- LFM3 fails `rewriteDriver` on all 4 drivers: this is a training target.
- The rest of the design-brief corpus (100 programs, 1,390 `.nl` files; 15 gate leaves are migrated) and all 11 Astra/Sol apps (their world baselines never completed).
- 65 P2 candidate attempts ran on the Colab front (BF16) against DGX (FP8) originals: re-measure them on one engine.
- Admitting `semantic-fp-migrated-tasks-m2-20261123` (42 rows) and the 14 pairs into expert iteration.

## Language and runtime gaps

Closed 2026-11-23 by the language-gaps agent (DECISIONS "Semantic-FP language gaps and applications closed"):
`natlang improve DIR` proposes from the program's runs; `escalate`'s nl policy reads its history from the call store;
`.d.nl.ts` `import type` for `uses:`; `nl.with<T>` in callable-folder factories typed from `import type`; `natlang check
--idiom`. Found while closing them, not changed:
- **`Untrusted<T>` in the migration loop:** codemod file texts stay fenced (the fence is keyed by text), but a site
  excerpt or an edited revision of an untrusted file is new text and is not marked. Owner: the untrusted-contract
  follow-up.
- **Type-only imports in callable-folder TypeScript:** closed 2026-11-24 (semantic-FP review fixes): inline `type`
  imports, `export type ... from`, package exports and `.d.ts` targets are followed through the AST; a missing file or
  package is an error and an unknown member of a loaded type file is TS2305/2614/2724 at load. Still untyped on purpose: a
  type file outside the loaded root (a sub-function loaded on its own whose `types.ts` lives in the program root), since
  the loader never reads past its root.
- **`Untrusted<string>` in a saved eval helper's annotation fails `invalid-binding`** (authored-program calibration
  builder cal2, 2026-11-25): closed 2026-11-25 (authored wave-1 gaps): natlang's ambient types (`Untrusted`, `Is`, the
  iteration types) count as known in a saved helper's annotation.
- **Authored wave 1 language gaps (2026-11-25, MODEL_FACING_CHANGES "eval locals keep JavaScript identity").** Fixed:
  eval-local identity across evals, saved helpers passed as arguments, recursive eval-local types, `interface` in
  `types.ts`, reserved-word argument names, the recursion error's graph hint. Decided, not changed:
  - **Recursion over a growing visited path stays refused.** A path that grows toward a finite set terminates only if the
    set is finite, which the runtime cannot see (an id can be generated); the sound and equally short form recurses on
    the nodes not yet visited (a shorter array), and the error now names it. No `measure:` for eval helpers: a `.nl`
    function has one, an eval helper can switch to the shrinking argument.
  - **Cycles in data** (claims that support each other) have no construct of their own: a counted loop of passes (at most
    one per node) or `fixedPoint` settles them, and the nodes left unsettled are the cycle (authoring skill,
    verification.md). Mutual recursion between eval helpers already works under the per-function re-entry rule (each
    re-entry of a helper must get a smaller argument; tested).
- **Mutual recursion between `.nl` functions** (annotated-game-claim-checker wanted `tryMove`/`mateIn`): a `uses:` chain
  back to the function is a load error ("merge functions that call each other into one"). Sound under the kernel's
  per-definition re-entry guard (any infinite chain re-enters some function infinitely often, each time smaller), but
  enabling it needs named, cyclic codebase declarations (`.d.nl.ts` nests each `uses:` item's type structurally, and the
  loader binds a `uses:` item with its own companion folder), and `recursive:`/`measure:` on every function of the
  cycle. Too large for the wave-1 fix pass; the merge advice works. Owner: the next language-gaps pass, when a wave
  report shows it again.
- **Runtime function synthesis is NL literals (owner 2026-11-25: "It's just built in our ability to make these nl
  literals").** Works under replay today: a literal built in eval from derived values, and a `.nl` function with a
  function result whose call finishes with `return nl`...``. Not checked yet: a synthesized function stored as data
  across calls (a literal with live captures cannot be saved, SPEC "Captures"), and `.partial`/`.in` on a returned
  literal. Owner: the authored-program campaign's wave reports (statistics `nl_literals`) show whether builders hit
  either.
- **`natlang improve DIR` memetic guidance:** `guidance.json` (program-wide and per-function text guidance) is now a
  transformation the improver proposes, gates on dev/confirmation and adopts with rollback (2026-11-24).

## Applications

codemod-studio (now `applications/migration/codemod`, on the migration loop), sem-grep-sql (now `applications/nldb/grep`,
on nldb's SQLite engine) and ci-doctor (natural-language bisection stop, root-cause clustering) are closed. Open:
- Flagship CLI targets (`main.ts` in every flagship), split-labeled fixture packs (restored for nldb/grep,
  migration/codemod, diligence) and bench packs for pr-shepherd, sem-sheet and semantic-etl landed 2026-11-24. Open: bench
  packs for the other flagships, fixture packs at the WS6 §3 scale, and running Arms A-D / `natlang improve DIR` on any
  flagship. Owner: unassigned.
- WS1 L5 (general generics beyond the representation generic) and L8 (`natlang check` Neuralese `view` hint) are not
  built. Owner: unassigned.
- Code-writing JSON readouts on the local LFM GGUF (Emberdeep `hold/charter.nl`, 2026-12-14): at temperature 0 the model
  repeats a comment-and-rule pair until its token limit (2,000-2,500 tokens observed, holding a shared-server slot for
  minutes; one draft copied one rule three times inside a 1,200-token budget). Emberdeep bounds those functions with
  `budget: { turnTokens }`. Investigate upstream: whether greedy JSON readouts of code need a repetition control on the
  managed server (DRY or a repetition penalty, on every engine), and whether this belongs in training (code-in-string
  readouts). Owner: unassigned.
- Temperature-0 replies are not reproducible on the managed fork server (2026-12-14, fork b12101's predecessor,
  4 slots): the same Emberdeep charter request gave different replies run alone twice (1,033 vs 444 characters) and run
  concurrently; 2 of 4 prompts differed across 4 runs. Find whether batching, the prompt cache or slot restore changes
  the numerics, and fix or record it in `docs/ENGINE_PARITY.md`. Owner: unassigned.
- `npm run check:layering` fails on main: 7 directory cycles from `std/` (and `improvement -> calls`,
  `runtime -> evaluation`) that predate the review fixes and are not in `layering-baseline.json`. Owner: unassigned.

## Typed output contracts

Landed 2026-11-23 (DECISIONS "typed output contracts"): `writes:` on directory reducers, alias doc comments shown, the
authoring rule (a prose `Output contract:` paragraph is an error), the migrated pool (`*-typed` sources), a root's
`ensures:` checked in collection. Open:
- **File text is typed `string` plus a doc comment.** The runtime checks which files a call writes and literal-typed
  contents, not line formats: a line template (`<id> | <change>`, one decimal place) is still prose, in the field's
  doc comment. A crisp line grammar (TypeScript template literal types per line, or a record per line with a declared
  rendering) would make it a checked type on every engine's result schema too. Owner: typed-contracts follow-up, after
  the next held measurement shows whether the migrated rows change pass rates.
- **`Is<string, P>` file types are a load error** (the check runs at return and would need a judge on every written
  file). Owner: same follow-up, with the crisp-checker registry.
- **Declarations derived from instructions can miss a conditionally written input file** that its step names only as
  read (`ledger.csv` in `verified-folder-edits` w437-p4a: the reference installs nothing, so the declaration reveals
  it). verify.mjs dropped that row through its keyword baseline; rows without a baseline are not caught. The migrated
  rows stay; no authoring round follows (task authoring removed 2026-11-24, DECISIONS "No invented task worlds"). Owner:
  typed-contracts follow-up.
- **32 rows that already failed qualification in their original form** (17 reference replays: `selected-drafts` w438
  wrong_return, `settings-merges` w432 unanswered child `intentOf`; 15 with negative controls that error on the missing
  Neuralese writer of the replay) were left out of the typed sources with the others. They are in the old datasets and
  in no current role. No author batch will fix them (task authoring removed 2026-11-24); they stay out.

## Held and data

- **held-v4:** no `branch_and_select` task; B1's 104 rows keep `invented:` groups; the 100 rubric workflows and 2 reserved apps are outside the set. Owner: next held-v4 extension; due before the first held-v4 cadence measurement after round 3.
- **Flagship held splits** are 2–5 fixtures per app, too few for p < 0.05. Task-author batches no longer exist (DECISIONS 2026-11-24 "No invented task worlds"); larger splits need dataset-derived fixtures. Owner: unassigned.
- **Procedural rows already in `grpo-pool` (2026-11-24, DECISIONS "No invented task worlds").** Generation is removed; the
  admitted rows still train. Whether to exclude authored-world rows (4,984 of 37,826 pool rows) and template/procedural
  rows is the owner's call; the shares are in that DECISIONS entry. The nb24 batch (w460-w480, qualified and partly
  blind-solved, never admitted) stays unadmitted. Owner: owner decision, relayed by the coordinator.
- **`compatible.nl`** judges additive edits incompatible. This is a training target through the sfp3 rows, which are in the pool; watch its family in the health report.

## Held failure taxonomy (2026-11-23, `plans/neuralese/HELD_FAILURES_20261123.md`)

- **Neuralese read-back: fixed (d16437be8, f109bedfd; DECISIONS 2026-11-23 21:30).** A text-written state was encoded with no
  context and could not be read. Engines now read it as its tokens, inline in the reader's context with no markers
  (`in-context-text`, opt-out `NATLANG_NEURALESE_TEXT_IN_CONTEXT=0`). Native probe: 11/12 after, against 0/12 before
  on the live SGLang front. Follow-ups:
  - **Re-enable Neuralese variants in aei1's collection and SFT mix** at the next pin with d16437be8. Measure the
    collection's read-back rate with the failure-taxonomy `readback.py`. Owner: coordinator.
  - **Marker rows: done (0462075ea; DECISIONS 2026-11-23 23:00).** Text-initialised, with their own AdamW group at
    10x LR and an FP32 master copy in merged checkpoints. `exp0_sft.write_checkpoint` is removed. `produce_close` is
    explained: producer documents end at the payload, and no loss reads the close. Consume markers are banned in every
    draw on every engine (cd6d9c3dc). These enter aei1 at the next round boundary on a learner pin with 0462075ea.
    Owner: coordinator. Open: spontaneous marker emission at temperature 1, and the rows' held effect.
  - **Produce spans read in context: done (d6b3218e7, cd6d9c3dc).** On the native probe the span arm went from 0/8
    to 4/8. Reader rows from recorded writes were not added; the reason is in DECISIONS. Open: measure the
    collection's read-back rate on the new pin, and reconsider trained readers if it stays well below the inline arm.
    Owner: coordinator.
  - **Cross-engine moves: done.** `producer_kind` is in the state header and every engine applies one rule: Python
    native, SGLang, and fork natlang-b12092 for llama-server and the page (f9bee8f6c). Remaining: the consume-marker
    ban reaches llama-server and the page only with the next GGUF export (ENGINE_PARITY gap row). Owner: whoever
    exports next.
- **Harness messages found, not changed** (`HELD_FAILURES` 3.8). Owner: runtime-messages agent, next session:
  - the "cut off" footer after a `console.log` that printed the whole value;
  - a rejected service write that reads as a partial write;
  - `finish:true` accepts record fields outside the declared type;
  - `return_result` refuses a JSON string of the declared record, with an unrelated `nl.with<T>` hint;
  - `moveTo`/`folder.file` silently take `[object Object]` paths or nest a file under itself;
  - the sandbox `mv` will not overwrite and says "cannot safely determine whether … are the same file";
  - `read_code("refine")` answers no-such-function;
  - "Binding is immutable" never names `const`;
  - `const intent = await intent(x)` gives a raw TDZ ReferenceError;
  - leaked `</think><tool_call>` text in eval code.
- **Held-v3 errata review:** six tasks with a suspect gold or oracle (`HELD_FAILURES` 3.9: rows 130, 095, 235, 249,
  204 and the QA span oracle). Owner: next held errata pass.
- **Decision-readout tie-break:** three 2–2 ties of the four samples all went to needs-review, wrong each time
  (held-v4 design-brief gates). Check the tie rule. Owner: B10 agent.

### Task-authoring briefs A–E: first batch admitted (DECISIONS 2026-11-23 23:45 "Held-failure task batch")

343 verifier-judged tasks (w440–w459) are qualified and blind-solved. `natlang-rl-task-supply-20261123hfb` holds 242
train rows in `grpo-pool`; the held rows are in `natlang-rl-authored-{dev,confirmation}-20261123hfb`.

| Brief | Admitted | Train rows |
|---|---|---|
| A | 67 | 42 |
| B | 49 | 39 |
| C | 60 | 50 |
| D | 66 | 44 |
| E | 101 | 67 |

Brief E covered only the Neuralese-free capabilities. Open:
- **The current policy's pass rate on the 242 rows.** The Colab front was lost after 13 episodes (3 scored, 0 passed).
  Measure on the next actor: `runs/hfb/make_measure_manifest.py <supply cases> <dir>`, then `held_eval measure
  --allow-other-engine` from a pin. Owner: coordinator, with round 2's collection health report (families
  `auth_depot_folder_dispatch` … `auth_multi_round_state_games`).
- **Declare the hfb folder tasks' files in `writes:`** (A, and the folder programs of B, D and E). They are verifier
  tasks, which rule 6 exempts, and their file formats sit in the numbered steps. Do it once collection pins read
  `writes:`; the migration must declare conditional files too. Owner: typed-contract agent.
- **Brief E with Neuralese:** dropped (2026-11-24): task authoring was removed (DECISIONS "No invented task worlds").
- **`register_authored_held.py`, `build_supply.py` and the static verifier controls:** closed 2026-11-24, the scripts were
  removed with task authoring (DECISIONS "No invented task worlds").

## Operations

- **Fresh on-policy data is the bottleneck (coordinator, 2026-11-24 16:45).**
  - **What a round trains on:** about 4,300 episodes. Only 43 come from the newest collection (v0005) and about 130 from v0004. Of the 3,471 teacher episodes kept, 2,986 were trained in an earlier round.
  - **DGX collection rate:** about 200–270 episodes per hour.
  - **Engine:** at its cap of 160 running requests, with 5–10 queued and 61% of the KV cache in use.
  - **Idle time:** the round-prep steps (data 12 GB, build 32 GB) preempt the 74 GB collection for about an hour of each 2 h round.
  - **In progress:** an agent is keeping the collection running during prep and raising concurrency to 192 slots / 224 running (commit to come; it rolls in at a round restart).
- **Program tuning starved (coordinator, 2026-11-24 16:45; orphaned 16 h, taken over by an agent).**
  - **L4:** the `ext_decisions_verdict` fit has waited 8.7 h at VRAM admission behind the base-arm measurement actor (18 of the L4's 22.5 GiB).
  - **A100:** fits there are evicted by round SFT after up to 2.3 h.
  - **Result so far:** no adapter-vs-base comparison yet.

- **Data inclusion schedule (coordinator, 2026-11-24; owner: be circumspect about time, have the next round ready promptly):**
  - **T1, about 01:50 (round 1 publish).** Restart the driver on the newest pin, carrying the Vibestudio session's added arguments (`--data-repo`, `--fill-repo`, `--minimum-data-reader-commit`). It takes:
    - the read-back, marker-row, produce-span and duplicate-learner fixes;
    - the new collection v0001 of the round 1 policy, which draws the typed-contract pool and the 242 new tasks from grpo-pool.
  - **Round 2's mix:** if the round-budget and teacher-as-context changes are pushed by 01:30, remove `r0002/stages/build.done` and `prepared.done` before the restart, so round 2's build reruns under them (about 20 min). Otherwise round 2 trains as prepared (6.2M target tokens).
  - **Also at T1:** the teacher specs and Pop collector arguments that are ready by then.
  - **T2, about 02:30–03:00 (during round 2's SFT, before round 3's build finishes).** Restart again only if changes arrived after T1: teacher specs, Pop, the fallow-22 graphs, the budget work. Round 3's build then uses them, with collection v0001 at about 1.5 h of episodes.
  - **Continuous:** verified teacher episodes accrue in the teacher pool, and each build takes what exists. Program tuning uses A100 gaps and never delays a round SFT.
- **aei1 remote collector runs old code:** `aei1-collect-v0000-remote0` was started at 19:15 on 2026-11-23 from pin 108cd84. Its ts-host lacks 98651c669, so against an actor serving the read-back fix it throws `neuralese-native-grad-invalid` on in-context reads. Replace it with a collector at the driver pin at the round boundary, or when the A100 actor is served again after round 1's SFT. Owner: coordinator.
- **aei1 driver controller owned by the Vibestudio session since 22:41 on 2026-11-23:** `resume-semantic-reader-owner.py` replaced the coordinator's driver with the same argv (pin bdf4c8721, variants on), with controller code from 97e82bcd5 on origin/main and `--data-repo`/`--fill-repo` at its reader pin. The coordinator accepted this: the code contains the hand-back. Its unit is `aei1-drive-reader-v14-final-20261123`. Coordinate before restarting it.
- **aei1 round 1 -> 2 boundary checklist (coordinator, about 06:00 on 2026-11-24):**
  1. Move the driver to a pin at or after 78fb05054: read-back fix, decision-budget fix, memetic leak fix, Colab-via-Drive.
  2. Re-enable Neuralese variants once the L4 actor runs the read-back fix (rollout agent, 2026-11-23 21:45).
  3. Take the Neuralese marker rows and produce spans: these landed on main (head dda393bc7). Learner and collection must move together, because learners score the consume-marker bans that collection records: 0462075ea plus cd6d9c3dc for the learner, d6b3218e7 plus cd6d9c3dc for the SGLang fronts. The Colab VM actor needs the same commit.
  4. Admit the new task batch from briefs A-D (authoring agent): done, `natlang-rl-task-supply-20261123hfb` is in grpo-pool (242 rows; briefs A–E).
  5. The typed-contract pool replaces prose `Output contract:` tasks (typed-contract agent).
  6. Rerun bench arm D and the GRPO gradient bench.
  7. The held reference (sft-v9) is re-measured on the new scoring series.
- **GRPO decision-reasoning gradient bench:** `gdr-bench-9` (20 GB, low priority) was cancelled at 20:20 on 2026-11-23 because it held the DGX ledger head for 2 h behind round 1's SFT. Rerun `/home/werg/data/lfm3-rl-dgx-20261029/ops/gdr-bench/bench.sh` after the r0001 SFT finishes; its pin `pin-91b26036f` is kept until then. Owner: coordinator.
- **Neuralese variants are off in aei1's collection** (`--no-neuralese-variants`, driver restarted 19:15 on 2026-11-23). Read-back of Neuralese values is broken: the reader gets the producer's content in about 1% of read-backs (HELD_FAILURES_20261123 finding 1), so variant groups were teaching the policy to skip program functions. Two investigators are on it: a live hunt and an independent static analysis (`NEURALESE_READBACK_STATIC_20261123.md`). Turn variants back on at the round boundary after their fix lands and read-back accuracy is re-measured. Owner: coordinator.
- **Benchmark arm D (specialize, tune, escalate on sft-v9):** its 24 GB tune job (`bench-tune-b2`) was cancelled at 18:40. It sat at the head of the DGX ledger during round 1's SFT and froze 18 jobs behind it. Rerun arm D (`/home/werg/data/semantic-fp-bench/triage-20261123b/driver.sh`) after the r0001 SFT finishes. Owner: coordinator.
- **Constrained-decoding rollout (9ab63c622, SGLang fork 17e3458c2e):**
  - The DGX checkout `/home/werg/sglang-natlang` moved to 17e3458c2e on 2026-11-23 17:10 (xgrammar 0.2.7 in its venv).
  - Read round 2's collection throughput, and set `NATLANG_TOOL_GRAMMAR=0` if it drops.
  - Move the Colab VM's checkout at the next actor rebind.
  - Install xgrammar in Pop's serving env between held measurements.
  - Owner: coordinator.
- **NVMe stays near its floor:** the cold NVMe data is many-small-file trees, which the per-file archiver (files of at
  least 1 GB) never moves:
  - `ops/ei/sft-v7/collect/groups` 26 GB and `sft-v8/collect/groups` 16 GB;
  - `ops/grpo-v4/run2/groups` 23 GB.

  Pack each closed run's group directories into one zst per group, which `rl_rollout_files` already reads as
  `g*.rollouts.jsonl.zst`, or move the trees to the HDD/Drive after checking their readers. Owner: coordinator.
- **`bgkit-data` (591 GB) drains to Drive (owner approved 2026-11-24).** The hourly tier takes it after the round
  inflow; `multi_news_v1`, `arxiv_v1` and `pubmed_v1` (about 90 GB, view-sources-v3 inputs) stay. A clean pass
  drains 12 GB per hourly slot (about 290 GB/day), roughly the round inflow, so `bgkit-data` drains only from the
  surplus. Its ETA depends on shrinking the inflow (deleting rather than moving reproducible collection bulk). Watch: `~/data/drive-tier/manifest.jsonl`. Closes when
  `bgkit-data` minus the kept inputs is on Drive. `bgkit-checkpoints` and hindsight still await the owner.
  Owner: coordinator.
- **`vibe-native-v9-reader-pin*` units failed at 08:15 on 2026-11-23:** `.venv-decider-systempython conflicts with the intended shared root link` in `archive-code-00ab72d28dbc`. The Vibestudio session later reached v9 through other units (`vibe-student-fill-keeper-v9`, `vsingest-semantic-poll-v9`), so this is superseded; the owner is the Vibestudio session.
- **The Colab keeper's real replacement and upgrade path is untested live.** It is watched by the ops watchdog (`colab` checks).

## Deferred on purpose

- **A preempted cycle collection gets a fresh `--hours` window:** affects only the legacy cycle path, not async rounds.
