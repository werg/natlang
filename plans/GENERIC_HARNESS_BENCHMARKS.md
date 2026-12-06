# Generic harness improvement and benchmark work

Active work started **2026-12-05**. The owner asked for practical generic-model setup, a typed-RLM presentation,
mandatory real decision models, portable instructions, actual harness comparisons, and continued incremental
improvement with tested pushes to main. This plan is the continuation record; historical training recipes do not
override that product scope.

## Completed measurements and next decisive work

Status at the end of the December 5–6 session: the fixed three-model/six-arm development matrix completed all 144
cells; the support-authored four-arm confirmation completed all 416 cells on all 104 source groups. The registered
primary result was 2/104 exact successes for trained-author NatLang and 2/104 for its matched flat control:
difference 0 percentage points, paired interval −2.88 to +2.88 points, exact McNemar p = 1.0. No exact-task lift or
general model-readiness claim follows. Failures remain in the denominator. The main matrix's sole exact success was
trained Inkling with official smolagents, 1/8; no NatLang main-matrix arm had an exact success.

The input-rendering defect was fixed on a separate code revision. Its fixed eight-case development smoke completed
8/8 valid outputs instead of 7/8, with 0/8 exact, 26/48 clauses and 2/8 dispositions. That is a reliability correction,
not confirmation or a new paired superiority result. See the [complete development report](../docs/CONTRACTNLI_V2_RESULTS.md),
[registered confirmation result](../docs/CONTRACTNLI_CONFIRMATION_RESULTS.md) and
[public evidence bundle](../docs/benchmarks/contractnli-v2/README.md).

The 104 confirmation groups have now been consumed and their aggregate/per-case outcomes published. They are no
longer fresh held evidence for tuning a prompt, scoring model or runtime. Preserve every old run and its failures.
Do not resample the old series, extend its servers, replace failed cells or present a later corrected runtime as
the original measurement. All further model work is stopped at this session boundary; future execution needs a
fresh declared protocol, source/model pin, data boundary and admitted resource envelope.

### December 6 CPU development checkpoint

The [CPU System One qualification](../docs/benchmarks/systemone-cpu-dev-20261206/README.md) completed 48/48
cells on 12 newly authored, balanced synthetic short decisions. Both matched flat and typed workflows
classified 12/12 correctly (4/4 each class); two flat order/encoding variants also did. All 48 quality
requests were real, zero-output-token forwards, totaling 12,472 reported prompt tokens. One separate health
call succeeded. The pinned Q4_K_M service loaded in 2.07 seconds after download/checksum, used 2.20 GiB
peak RSS (2.47 GiB observed whole-unit peak), and stopped normally. The typed envelope used 6,481 versus
2,017 prompt tokens and median 3.385 versus 0.923 seconds for matched flat scoring. No exact-task lift,
independent accuracy or calibration claim follows from these easy cases. No prior data or services were
reused. The source and raw synthetic receipts are published; 20 focused scorer/runtime tests passed.

The next CPU-specific work is to test a complete but smaller finite-only prompt envelope on newly frozen
harder development cases, including incorrect high-score decisions, while retaining the current generic
envelope as a matched control. Preserve the full inputs, real scorer contract and old results. Qualify
external data separately before setting any calibration threshold.

### December 6 compact finite-only development diagnostic

The [new CPU framing comparison](../docs/benchmarks/systemone-compact-dev-20261206/README.md) completed
45/45 cells (15 newly authored balanced synthetic cases, three arms, rotating order). The real typed-current
and flat arms each classified 14/15; the narrowly scoped compact prototype classified 13/15. All had 15
actual requests, no generated tokens and complete input captures. Compact reduced typed prompt tokens from
8,508 to 5,043 (40.7%) and median score latency from 3.418 to 1.963 s (42.6%), but introduced a missing-evidence
error. The −6.67-point paired difference versus current (descriptive interval −20 to 0 points, exact p=1)
does not establish general inferiority or superiority. There were no wrong choices above the 0.9 diagnostic
threshold and no contradiction-class errors; calibration remains unqualified. Fresh build, source, hashes,
service bounds and raw synthetic receipts are published. The separate CPU service stopped normally.

The prototype is benchmark plumbing, not a general runtime change. Do not rewrite arbitrary scorer messages
or adopt this as a default; use a genuine complete finite-only renderer with explicit trust, guidance,
rendering and cache identities, and fresh external development data. Prioritize actual official harness
comparisons and independent state-based automation grading next. Keep both CPU diagnostics and all consumed
ContractNLI series immutable.

### December 6 AppWorld integration controls

The [independent state-grading qualification](../docs/benchmarks/appworld-dev-20261206/README.md)
installed the pinned official AppWorld release and data on CPU. On three distinct official development
generator groups, premature completion passed 0/3 tasks while the trusted official solutions passed 3/3.
All six states were saved and graded in separate processes. A separate route-guard regression control
rejected three of six API attempts and correctly failed the task. This is environment/grader evidence,
not a model comparison. No model or author ran. The development-only bridge has explicit attempt custody,
request bounds, public-route validation, and no solver-provided Python execution. Its next requirement
is an isolated actor and bounded channel relay with gold absent from solver mounts; test that boundary
before admitting any generated code. Then compare actual harnesses with matched tools and resources,
and freeze author artifacts before fresh confirmation.

### December 6 AppWorld isolated transport qualification

The [live relay control](../docs/benchmarks/appworld-relay-dev-20261206/README.md)
connects separate non-root, network-none actor and trusted-world containers over
bounded parent-owned pipes. The first fixture failed before any API request due
to a root-home PermissionError; the independent actor-only diagnosis and new
corrected control are retained separately. The corrected control rejected seven
forbidden requests, dispatched three legitimate calls, saved state and exited
cleanly. The independent official grade was 1/2 checks, task failed as intended.
No author/model calls occurred. The relay has absolute time/frame/request limits,
exclusive attempt records, terminal count/exit reconciliation and separate grading.
Forty-three focused tests, the dependency/data inventory checks and the quick gate passed.
The portable fixture was independently replayed without another world execution.
This qualifies the tested world-channel boundary,
not the future model channel or a general sandbox-security guarantee. Next connect
actual NatLang and official smolagents/DSPy executors and the guarded model relay;
freeze matched tools/budgets and fresh development cases before model work.

The next decisive work follows the owner's December 6 request to improve the harness beyond decision scoring.
The [execution and reusable-workflow review](HARNESS_BEYOND_DECISIONS_20261206.md) records the source evidence,
correctness fixes, proposed mechanisms and evaluation criteria.

1. **Finish and retain the deterministic correctness repairs.** Enforce failed verifier results at application
   success/commit boundaries and preserve access to large unnamed eval results. The review's validation record
   distinguishes reproduced defects and landed fixes from unmeasured quality hypotheses.
2. **Run an independent stateful automation comparison.** AppWorld has a qualified official state grader and tested
   isolated world relay. Connect actual NatLang and official smolagents/DSPy executors and the guarded model channel,
   then run matched development arms. Use equivalent public APIs, proper context-variable access and graph-wide
   resource admission; preserve all failures and keep hidden state/grading outside the solver.
3. **Qualify executor interfaces and context handling.** Compare a minimal capability-specific prompt with the current
   broad protocol, and supported model-native typed actions with code execution. Test complete result retrieval,
   terminal submission, recovery and context compaction before making small-model automation claims. Retain the
   actual configured decision model for finite semantics.
4. **Exercise authored reusable programs.** Use existing compileRule, structural improvement and specialization to
   author, verify and freeze executable workflows. Compare with author-once external programs and per-instance
   agents on fresh task groups. Count authoring and steady-state work separately; test schema/unit drift and connect
   promotion to task outcomes rather than execution completion alone.
5. **Add reliable effect recovery to one application workflow.** Extend the existing operation journal and effect
   records with durable identities and reconciliation, beginning with deterministic crash-boundary tests. Keep
   broader progress-state and child-contract work tied to measured failures.

The CPU decision-model route now has [real loading/scoring evidence](../docs/benchmarks/systemone-cpu-dev-20261206/README.md)
and a [separate compact-framing diagnostic](../docs/benchmarks/systemone-compact-dev-20261206/README.md).
Those closed development pilots are not a general calibration or held-quality result. Keep any further decision
qualification separate from the broader execution work above; do not restart the old closed contract-review series.

## Current checkpoints

- `98b0567209b1370ad322bc0c72cf0b97b743bdb2`: explicit decision roles, fail-closed real scoring, System One adapter,
  evaluation integration and initial portability/documentation cleanup.
- `75d31e49ed3c242834073bc262d12289671872f5`: typed-RLM README with verified plain-JS/compiled-TS examples,
  explicit durable decision identities, shared record/error schemas and accurate source import parsing.
- Subsequent checkpoints completed the host/lower-layer separation, model-context handling, practical setup guide,
  isolated official-harness runners, real score accounting and per-case admission. The frozen quality execution is
  `d6906d2fffab5e2ed6bf94fc1989f91c6481c405`; its historical fixtures remain API/operational evidence.
- `7f6e59b035b7efd5ac9ed491ae84b3993c9a399d` contains the complete-input runtime correction used by the separate smoke.
- `e9781efef76b8b5637e06d05ebcab48cb0e32de2` publishes the reviewed exporter, pure aggregation refactor, closed-batch
  report and exact generic author texts. Its relevant coordinator/author/framework fixtures passed 33 cases, followed
  by the required quick gate. Final artifacts and terminal reports carry their own hashes; fixture success is not
  model task success.
- No history reset has been performed. Existing objects are needed for pinned experiments and checkpoint provenance.

The README examples were executed through the built package and CLI against HTTP fixtures. That is setup/API evidence,
not a measured model-quality claim. The first checkpoint passed 182 focused Node cases, 150 Python cases, browser
type checking and the required quick gate. The second passed 68 focused Node cases, the exact README examples,
browser type checking and the quick gate. Later gates and experiments must record their own revisions and results.

## Product rules to retain

1. A finite semantic decision uses an actual configured scoring model, including an executor with a supported
   scorer. Missing or unsupported scoring is an error. Generated labels never become invented confidence.
2. General automation must work without the repository's experimental native-state checkpoint. Keep that research
   out of the introductory product story until readiness evidence exists.
3. Keep the public story practical: typed natural-language lambdas, functional composition, code and sub-agent
   calls, JS/TS embedding, explicit host capabilities, model configuration, evaluation and diagnostics.
4. Keep machine roots, aliases, endpoints and credentials in local configuration. Preserve dated immutable receipts
   and their hashes; historical provenance is different from a setup default.
5. Repair shared mechanisms across consumers. Do not weaken guards, inflate a layering baseline, or call a fixture
   response a successful model experiment.

## Benchmark decomposition

The first workload is the explicitly named **ContractNLI text workflow projection**, not the official ContractNLI
score. The data comes from real NDAs, using the existing source-group split and exact six-clause/disposition oracle.
[The benchmark survey](../docs/HARNESS_BENCHMARKS.md) explains independent follow-on suites and their restrictions.

| Part | Implementation | Reason |
| --- | --- | --- |
| Corpus projection and split custody | Existing source/section/oracle helpers plus exact Python file handling | Preserve source identity and keep gold out of solver inputs |
| Clause interpretation | Typed natural-language function over the supplied document and hypothesis | This is semantic judgment |
| Finite settlement | Configured real decision scorer | Required decision-model contract |
| Repetition over the six hypotheses | Ordinary host iteration over the supplied case schema | Exact orchestration over a fixed family |
| Intake policy | The public deterministic policy helper, available to every arm | The policy is explicitly specified in the benchmark |
| External baseline | Actual pinned smolagents CodeAgent and official RLM | Avoid measuring an imitation labeled as another harness |
| Grading and aggregation | Exact host oracle and paired statistics outside solver isolation | Expected answers must never be available to agents |
| Reusable authoring | Author writes a NatLang artifact or baseline instruction/skill from support data | Measure authoring plus fresh execution, then freeze before confirmation |

A first arm uses the full supplied text for each of six typed finite judgments. It isolates reusable semantic
functions and does not by itself exercise recursive sub-agents. Section-findings and authored recursive programs are
separate candidates; select them on development data and record them as changed protocols.

## Execution sequence

1. Verify base and retained trained Inkling under **both existing Tinker accounts**. Resolve account identity,
   exact sampler/full-state paths and local export lineage without displaying credentials. A missing path in one
   account is not proof the checkpoint is gone. Never substitute base weights into a trained-model arm.
2. Verify frozen stock LFM3 on available local capacity. The current training actor changes weights and is not a
   valid fixed baseline. Record the model revision, tokenizer/template hashes, engine code, dtype/quantization,
   context, decoding settings and actual scoring implementation.
3. Pin the code and dependencies. Materialize one support case and the first eight development groups in existing
   immutable order. Keep confirmation locked. Each solver sees only its case; gold stays in the host grader.
4. Run actual NatLang, official smolagents and direct-prompt controls on each available model. Add official RLM once
   its adapter is verified. Keep common input access, policy and optional real scoring capabilities explicit.
5. Count failures, retries, timeouts, authoring, generation, forced scoring and recursive calls. Preserve per-case
   requests and raw results. Interleave arms when load could affect latency. Report accuracy and resource use together.
6. Diagnose failures on development cases. Fix correctness bugs immediately, and use traces to choose useful harness
   improvements. Every changed prompt, renderer, tool surface, model or scoring implementation starts a new series.
7. For repeat-workflow claims, give authors equivalent support and budgets, freeze artifacts, then run fresh
   confirmation inputs without feedback-driven revisions. Independently validate AppWorld or another suitable suite.
8. Add README charts only for an explicitly described measured result. Show denominators, uncertainty, costs and
   limitations. A development pilot, training reward, unavailable checkpoint or guessed probability is not a readiness
   or general harness-lift claim.

## Bounded continuation

Future iterations resume this plan and the actual local run records. Check the interactive-session lease and active
benchmark units before acting; a live owner or running batch takes precedence. Do not launch overlapping copies.

Use the memory ledger on shared hosts, preserve the configured reserve, and use named isolated containers for generated
baseline code. Mount only solver input, the worker and pinned dependencies, and a per-job output directory; do not
mount gold, credentials, the host home or the repository. No new cloud machines or unrelated training runs are part of
this task.

The historical first support diagnostic used 32 native calls, 500,000 reserved tokens and 4,096 generated tokens per
case; its services had a 1,200-call/20-million-reservation envelope. The closed v2 protocol increased generation to
4,096 per call and 16,384 per case, and its main services to 1,800 calls/30 million reservations. Confirmation had its
own declared bridge. These are historical experiment bounds, not future defaults or language termination rules.
A new experiment records its own limits before launch and counts failed/dispatched work.

Use the explicitly selected free-tier Inkling base/profile and existing checkpoint state; never switch automatically
to a paid ID. Recheck service pricing/availability when continuing at a later date. A further paid allocation or a new
training campaign must have its own concrete scope. Checkpoint storage is distinct from inference pricing.

At each useful checkpoint, run targeted verification and `scripts/check-main.sh --quick`, stage owned paths only,
commit and push normally to `main`. Reconcile concurrent changes without rewriting shared history. Report material
findings, actual published changes and genuine blockers; avoid recurring messages when nothing changed.

## Verified model state

The existing hosted accounts were inventoried read-only with complete pagination. The retained NatLang RL candidate
and full training state were located, and the sampler passed real generation and continuation-scoring health checks.
The local adapter export also exists. Resolve the correct configured account before interpreting a checkpoint's
not-found response; saved run records and active sessions are different evidence.

Keep account routing, checkpoint URIs, inventory totals, concurrent-job status and private health receipts outside Git
under the locally configured benchmark artifact root. The benchmark uses sampler-only services and must preserve
unrelated training. Hosted availability does not establish a portable release or automation quality.

## Evidence still needed

- Useful exact task outcomes beyond the current low-accuracy ContractNLI results; completed comparisons and
  author-once/freeze/confirmation costs are now available, with no demonstrated primary lift.
- A tested portable local loading path and parity for the exported Inkling adapter; hosted sampler availability
  and the current mixed small-slice results are not a portable release or general readiness guarantee.
- Actual quality measurements of the improved official CodeAgent/DSPy interfaces and a recursive authored workflow.
- Independent exact-state automation evaluation, beginning with AppWorld rather than reusing the consumed 104 groups.
- Dedicated CPU decision-service latency, memory, accuracy and calibration measurements on a newly frozen data boundary.
