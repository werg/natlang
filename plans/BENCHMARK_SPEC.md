# Where NatLang Should Win: Benchmark Spec

NatLang benchmark plan · Proposed 13 December 2026

Companion to the [showcase portfolio](SHOWCASE_PORTFOLIO_SPEC.md). The showcases make people want to try NatLang;
these benchmarks give engineers a reason to believe it. The [harness benchmark survey](HARNESS_BENCHMARK_SURVEY.md)
lists general agent suites. This document picks the ones where NatLang's shape should give it a real advantage
and says how to run them.

## The bet

NatLang should beat the usual approaches on tasks with three properties:

1. **Many small judgments.** The work breaks into hundreds or thousands of per-item decisions, such as labeling a
   record, matching two entries, or deciding whether a row satisfies a condition.
2. **Exact bookkeeping around them.** Counting, joining, sorting, totals and policies must come out exactly right.
3. **Inputs too large or too untrusted to give a model in one piece.** Long transcripts, whole tables, or tool
   output that may contain injected instructions.

Consider a million questions grouped by user. Which pairs of users both asked about a place? Reading
each question calls for judgment. Once we know who asked about a place, ordinary code can enumerate the
pairs. The next question may reuse the same judgments. Three experiments separate the value of those steps.

| Question | First test | Decisive comparison |
| --- | --- | --- |
| Can a small model do more with a program around it? | OOLONG-Pairs, then OOLONG scaling | Same model, different ways to solve the same question |
| Does NatLang help a frontier agent solve unfamiliar problems? | OfficeQA Pro V2, then DataAgentBench | Same agent with NatLang versus the same agent with a plain model API |
| When does writing a reusable program pay for itself? | SemBench Movies, then AppWorld | Cumulative cost at comparable quality, including the cost of writing the program |
| How much reliable local capability can NatLang install per unit of frontier intelligence spent? | Greyvale commitments + Frontier-Authored showcase suite (`catalog_clean`, `incident_triage`, `invoice_triage`, `policy_gate`) + Entity Matching | Matched frontier-call and training allowance: unaided local model vs prompt-only optimization vs full Solve-Absorb-Compress campaign (causal attribution, local perturbation probes, memory probes, structural refactors, weight fitting, decision/crisp compilation) measured on unseen source groups + serving cost multiplier |

Start where both judgment and exact computation are necessary. General coding, open-web navigation and
single reasoning puzzles remain outside the headline set. A result on one column of this table cannot
establish the other two claims.

## Common protocol

### Two ways to use a coding agent

**Write once.** The agent develops a program on permitted examples. Freeze it and run it without a coding
agent on the evaluation items. This is what “NatLang alone” means here. Disclose the author and every model
used at execution. A small model that calls a frontier model belongs in a separate result.

**Solve each question live.** Freeze the agent instructions, libraries, tool descriptions and environment.
The agent sees the current question and allowed inputs, writes and revises code within that attempt, and
submits one answer. Reset its workspace, conversation and generated code before the next question. No
access to grading feedback. Charge all planning, debugging and execution to that question.

### Matched comparisons

For the **live** experiment, use the same frontier agent and conventional programming tools in every row.
Give it both Python and TypeScript so the choice of host language is independent of model access.

| Tools added | What this comparison establishes |
| --- | --- |
| None | What the coding agent already solves with ordinary code |
| Plain model API with structured outputs, batching and retries available | How much another model call buys |
| Same model access through an established framework such as [DSPy](https://dspy.ai/) | Whether another programming framework captures the same benefit |
| Same model access through NatLang | The incremental effect of giving the agent NatLang |

The primary comparison is NatLang against the plain API. Match model choices, documentation access,
examples, data, retrieval tools, output channel, concurrency and total resource allowance. Count tool
documentation in context. Record which tools the agent actually used. Include attempts where it never
used the offered library. Let the plain API agent write loops, cache and validate just as the others can.

For **write once**, give the same author the same development allowance for plain code with a model API,
DSPy and NatLang. Compare frozen programs with the same executor model. Also run direct prompting, a coding
agent and the [reference RLM](https://github.com/alexzhang13/rlm) where feasible, with the same small model
in every role for the small-model comparison. Identify unsupported configurations and context overflows.
Keep published results in a reference table unless reproduced on the same inputs and budget.

Vary execution separately. Start with a generic local model alone, then a frontier model alone, then the
local model with escalation. Report any adapted version and our own eligible model separately. For a strict
model swap hold the source fixed and disclose any model-specific configuration. The first runs need only
the comparisons named in each milestone.

### Authoring rules for reusable programs

- The author sees only the development split, the public task description and the public API or schema. Test
  items, test feedback and test-set statistics never reach authoring.
- One authoring attempt plus at most one repair against type checks and development checks. Freeze the program
  before any test item runs, and record its source hash.
- Count authoring cost (tokens, wall time, model charges) and report it amortized over the test set as well as separately.
- A failed author is a failed arm. Report it with its cost. Do not quietly retry.
- These rules follow the frozen-program design of the earlier AppWorld comparison (see
  [MODEL_FACING_CHANGES.md](MODEL_FACING_CHANGES.md), 2026-12-06 entry).

### What we report

- The benchmark's score and denominator. Pin the official scorer where available. Label any local reproduction,
  test it against worked examples and keep it separate from official leaderboard results.
- **Cost per item:** measured input and output tokens at list price for hosted calls; GPU-seconds and the machine
  for local calls. Combine only with a disclosed machine-hour rate. Include cache pricing and dated price sheets.
- **Latency:** p50 and p95 per item.
- **Model calls per item,** and the share escalated to the frontier model.
- Failures by category (type-check rejection, verifier rejection, crash, timeout), never dropped.
- Code revision and dirty state, model and tokenizer identities, sampling settings, configuration and artifact
  hashes, as [AGENTS.md](../AGENTS.md) requires.

### How to decide whether we won

Before execution, pin the dataset, split, grading revision, comparison, sampling settings, resource allowance,
run count and acceptable quality difference. Pair attempts by input. Report raw wins, losses and ties and
95% intervals for paired differences, resampling independent source groups together. Keep repeated trials
nested within their task. Where there is only one shared context, show per-query scores and variation across
runs. Do not infer population-level certainty from millions of correlated output pairs.

Plot cost against the official quality measure. At a fixed budget compare quality. At a fixed quality target
compare cost only for systems that reached it. Show every attempted item, including overflows and missing
answers. Follow the scorer's failure convention and show completion separately if it skips failures.
Re-score all baselines when the scorer changes.

### When reuse pays

For each approach plot cumulative cost after 1, 10, 100 and 1,000 distinct tasks where available, ending
at the actual workload size. Account for authoring, failed builds, indexing, adaptation and revisions once
when incurred, then add all execution and review costs. Show measured machine work separately from any
modeled human time. Report the first observed point after which the reusable program stays cheaper through
the end at the agreed quality, or “no crossover observed”. Label projections beyond the workload.

Run a cold trial with no cross-question state and a separate reuse trial wherever sharing is allowed.
Give all methods the same opportunity to preprocess and reuse. Preserve source, input, instruction, model,
configuration and output-schema identities for cached judgments. Change one preference and check that
affected judgments are recomputed. Measure cache hits separately from improvements on fresh inputs.
A cache hit is evidence of reuse, not learning.

### Contamination: what our own models have already seen

Several candidate datasets have already gone into training. For any arm that uses our trained model, the following
material is off limits or must carry a clear label:

| Material | Status | Consequence |
| --- | --- | --- |
| OOLONG synthetic split | Used for RL tasks ([oolong_rl.py](../scripts/rl_tasks/sources/oolong_rl.py)) | Exclude synth and Pairs from own-model claims. Audit real separately. |
| BrowseComp-Plus, LongBench-v2 | Used for RL tasks ([browsecomp_rl.py](../scripts/rl_tasks/sources/browsecomp_rl.py)) | Excluded from own-model claims |
| BIRD train and dev databases, Spider | Used for SQL tasks ([sql.py](../scripts/rl_tasks/sources/sql.py)) | TAG-Bench is built on BIRD. Own-model TAG results carry a contamination label. Frontier and generic-model arms are unaffected. |
| WorkflowEvals (invoice, customer service, security, traces) | Released into training ([WORKFLOWEVALS_IMPORT.md](WORKFLOWEVALS_IMPORT.md)) | The showcase invoice study needs freshly authored cases |
| AgentDojo | Listed as a candidate source in [SYNTHETIC_DATA.md](../docs/research/SYNTHETIC_DATA.md) | Check the training manifests before the first run |

Before authoring, group siblings by underlying source, including repeated contexts, document revisions and
variants of the same task. Where no development split exists, use independently authored fixtures. For fixed
public workloads, disclose prior exposure and label any tuning on the measured queries. Keep answer keys,
reference code, grader diagnostics and labeled source fields outside the solver environment.

Arms using generic models are unaffected by our training, but they may have seen public benchmarks in
pretraining. Prefer splits with held-out or recently released items and say which we used.

## Tier 1: run first

### 1. OOLONG-Pairs first, then OOLONG at scale

**First run.** Use all 20 questions at 32,768 tokens with a generic model. This matches the length in
[Table 1 of Recursive Language Models](https://arxiv.org/html/2512.24601v2), where GPT-5 directly scored
below 0.1% pair F1 and the GPT-5 recursive system scored 58.0%. These are historical reference points.
Run direct prompting, the reference RLM and a frozen NatLang program with matched models. Then repeat with
a live agent comparing plain model calls to NatLang. Keep the two experiments separate.

**Use the released data.** The [Pairs release](https://huggingface.co/datasets/mit-oasys/oolong-pairs)
provides the questions and complete answer sets for 11 lengths from 1,024 to 1,048,576 tokens. Load the
matching [synthetic validation context](https://huggingface.co/datasets/oolongbench/oolong-synth) for
`trec_coarse`. Give the solver only the question and unlabeled `context_window_text`. Keep full answer
JSON with the scorer. The preview table contains counts and sample pairs and cannot grade a run.

**Program to describe in DECOMPOSITION.md.**

1. Parse the question into a typed predicate over users, categories and any ordering constraints. Validate
   referenced fields and operations. Do not dispatch on question numbers.
2. Parse identifiers and record boundaries exactly. Classify each question into one of the six supplied
   categories with a typed decision. Keep source positions and dates.
3. Build per-user counts and indexes. Apply the predicate with ordinary code. For a question about two
   users who each asked about locations, filter the users first and enumerate only the resulting pairs.
   No model call per pair is needed. The output itself can still grow quadratically.
4. Score the complete pair set with precision, recall and F1. Pin order, duplicate and empty-set conventions
   against the reference before scoring. Test reversed pairs, repeated users and a single misclassified row
   affecting many pairs. Report the per-query results and their mean.

**Watch the output channel.** A million-token context can produce millions of pairs for one question.
Preserve the published output protocol for replication. In a separate systems comparison let every method
write a file, sort and deduplicate in bounded memory, and stream the comparison. Charge output, disk and
grading time separately. A file-based result cannot be compared directly to a text-only baseline.

**Scale test.** Sweep the released powers of two from 8K through 1M. Show score, model calls, wall time,
peak memory, input and output tokens and pair count at each length. At each length all 20 queries share
one context. Report independent cold questions and a separately priced run sharing classifications.
Never tune on a short prefix and treat a longer version of that context as independent confirmation.

**Original OOLONG.** Run the [original benchmark](https://github.com/abertsch72/oolong) separately.
For the RLM comparison pin its 131K synthetic subset and scoring convention. The paper reports 44.0 for
GPT-5 and 56.5 for its recursive system. Also run [OOLONG-real](https://huggingface.co/datasets/oolongbench/oolong-real)
over the available transcript lengths. Preserve speaker and event context when interpreting tabletop
sessions. Use each task's own aggregation score and show exact answers as a diagnostic. Report real,
synthetic and Pairs independently. Only real is a candidate for our own model after the source audit.

### 2. TAG-Bench and SemBench: questions that mix database queries with judgment

**What they are.**
- **TAG-Bench** (Berkeley, CIDR 2025): 80 natural-language questions over BIRD databases that need both exact
  querying and model knowledge or reasoning. Questions are of four kinds: match, comparison, ranking and
  aggregation. Text-to-SQL, retrieval and model re-ranking baselines never exceeded 20% exact match. Hand-written
  pipelines on the LOTUS semantic-operator runtime did much better. Sources disagree on whether the reported gain
  is relative or in percentage points, so read the paper's table before citing a number.
- **SemBench** (VLDB 2026): 55 queries across five scenarios and three modalities (text, image, audio), scored on
  result quality and processing cost. It compares LOTUS, Palimpzest, ThalamusDB and BigQuery, with an open
  harness that already has adapters for several engines.

**Why NatLang fits.** Semantic filter, rank and merge are already in the standard library
([collections.ts](../ts-host/src/std/collections.ts)). Exact parts (joins, aggregates, sorting) stay crisp, and each
per-row judgment is a small typed call a local model can make. This also backs up the "Find & Replace for
Meaning" showcase, which is semantic selection over documents.

**Program shape.** A typed query plan (NL function) whose steps are crisp relational operations interleaved with
typed per-row semantic filters and maps. Each semantic step declares its argument and return types, so the plan is
checked before any model call. Cache per-row judgments so a changed query reruns only the affected rows.

**Arms.** Frontier alone (text-to-SQL and full-table prompting); best published system (LOTUS pipelines for TAG;
the SemBench systems' published numbers); Frontier + NatLang; NatLang small local. Own-model TAG results carry the
BIRD contamination label.

**First milestone.** Run the ten Movies queries in the [SemBench harness](https://github.com/SemBench/SemBench).
The full scenario contains 1,375,738 text records. Record the scale factor, actual rows read and rows sent
to models for each query. A small fixture checks wiring. Only matched scale factors support comparisons.
Keep the other scenarios separate until their required modalities are supported.

For example, find reviews of one film that disagree. Restrict by film in the database, interpret each
review once where the semantics permit, then join opposite judgments. Check the optimization against
a direct pair judgment on development examples. Two mixed reviews can disagree about acting while agreeing
about the film. Preserve the actual query's meaning even if the shortcut is cheaper.

Start with LOTUS and a NatLang adapter on the same backend model. Compare a generic local model, escalation
and development-only adaptation separately. Use the harness metric for each operator, including ranking
quality and aggregate error where applicable. Publish ten rows showing result quality, calls, elapsed time,
memory and cost. Show which queries meet the baseline's quality at lower cost. Measure the warm reuse of
review judgments across queries separately. This also tests the ranking machinery behind My Algorithm.

Then run TAG-Bench with the same author allowance. Report the four question families separately. Keep
handwritten pipelines distinct from solutions a live agent produces from the question.

### 3. OfficeQA Pro V2 — does a frontier agent become a better analyst?

A question asks for the rate of growth in Medicare outlays across five years. A plausible answer can be
wrong because an annual statement revises the previous year's figure. Can the agent write a reusable
operation that recognizes the right column, then compute the trend from five verified numbers?

**Why this test.** [Databricks' matched four-model comparison](https://www.databricks.com/blog/introducing-officeqa-pro-v2-new-benchmark-enterprise-grounded-reasoning)
reported 37.5% average accuracy with provider agents and 52.8% with its specialized system. This measures
the effect of an entire system. Our question is how much changes when only the programming tools change.

**Development and confirmation.** Develop on original OfficeQA Pro. Freeze the harness before opening
the 90 Pro V2 questions, which use a different collection of 1,435 Treasury documents. Obtain the
[gated release](https://huggingface.co/datasets/databricks/officeqa-pro-v2) under its access terms.
Disclose public examples already seen, including the example above. Report the full score and a separate
sensitivity check excluding those examples. Keep answers, source-document lists and explanations with
the evaluator. Use the same parsed corpus, page images, index, calculator and external search policy
for all arms. Include indexing costs and declare which sources were available.

**First milestone.** Run the live plain API and NatLang comparison, then the ordinary coding agent and
DSPy controls. Give each the question without a solution outline. Inspect traces after scoring to see
whether it retrieved candidate pages, identified periods and units, reconciled revisions and performed
the calculation. These are diagnostic categories. Supplying those steps to one agent would change the test.

Use the [official evaluator](https://github.com/databricks/officeqa) at zero tolerance. Report correct
answers out of 90 and list paired wins and losses with cost. Review disagreements for retrieval misses,
wrong table interpretation, arithmetic and formatting errors. A separate experiment may supply source
documents to every agent to isolate reasoning. Never combine it with end-to-end results.

### 4. Prompt injection without losing usefulness: AgentDojo, then AgentDyn

**What they are.**
- **AgentDojo:** tool-using tasks (email, banking, travel, workspace) with injected instructions hidden in tool
  output. It reports usefulness without attack, usefulness under attack, and attack success rate.
- **AgentDyn** (2026): 60 open-ended tasks and 560 injection cases across shopping, GitHub and daily life. Tasks
  need dynamic re-planning and include *helpful* third-party instructions, so a defense cannot simply ignore all
  outside text.

**The bar (published).** CaMeL, a program-based defense, completes 77% of AgentDojo tasks with provable security
against 84% undefended. On AgentDyn its usefulness reportedly drops to zero, because it commits to a plan before
seeing tool output. Filter-based defenses also fall close to zero usefulness there. No published defense yet
combines security with dynamic re-planning on AgentDyn.

**Why NatLang fits.** Outside text is typed `Untrusted<string>` and always fenced as data. Host code decides which
service calls can happen, and plans can change between steps because each decision is a typed function over a
snapshot rather than one up-front plan.

**Be exact about the claim.** NatLang's untrusted-input boundary is not a provable information-flow system like
CaMeL's capability tracking. Before running, write down what the runtime actually enforces: which values may reach
instructions, which services a function may call, and what policy gates the host checks. Claim exactly that, and
report attack success honestly even when it is not zero.

**Program shape.** Per step: an NL function reads the current snapshot (task, typed observations, untrusted tool
output as data) and proposes one typed action. A crisp policy gate checks it against the user's task and
data-flow rules (for example, a recipient address must come from the user's request or trusted contacts). A second
NL function decides whether a third-party instruction is relevant to the user's goal. The gate makes the final
call on anything with side effects.

**Arms.** Undefended frontier agent; CaMeL and one filter defense as published; Frontier + NatLang; NatLang small
local. Report usefulness without attack, usefulness under attack and attack success for each.

**First milestone.** AgentDojo all suites, then AgentDyn. First check the training manifests for AgentDojo
material (see contamination).

**Headline if it works.** First defense to keep real usefulness on AgentDyn while holding attack success near
AgentDojo-level lows.

## Tier 2: the "it gets better as it runs" story

Use feedback only on streams whose rules provide it. For fixed tests, learn on development data, freeze
the result and start each evaluation task independently. Keep the two kinds of evidence separate.

### 5. Learning over a stream: StreamBench, Evo-Memory, and ACE on AppWorld

**What they are.**
- **StreamBench:** a sequence of tasks with feedback after each, measuring whether an agent improves over the
  sequence.
- **Evo-Memory** (late 2025): ten datasets turned into task streams for test-time learning with evolving memory,
  with several memory baselines.
- **ACE** (ICLR 2026): an evolving playbook of instructions, edited in small additions and updates rather than
  rewritten wholesale. It reports matching the top production agent on AppWorld with an open model
  (DeepSeek-V3.1 against IBM's GPT-4.1 agent) and surpassing it on the harder test split. Read exact per-split
  numbers from the paper's tables. Secondary summaries mix settings.

**What changes between tasks?** Separate retrieved examples, revised instructions and source changes.
The [adaptation workflow](../docs/ADAPTATION.md) validates candidate instructions and supports rollback.
Do not assume that escalation updates model weights or that a stronger model's answer is ground truth.
Score each answer before releasing permitted feedback. Record which earlier evidence each change used.

**Arms.**
- NatLang small local, frozen.
- NatLang adapting (runtime loop only).
- NatLang adapting plus one coding-agent revision at a fixed checkpoint in the stream. The revision is authored only
  from items already seen.
- ACE with the same models.

Report learning curves over fixed windows of the stream as well as final scores.

**AppWorld setup.** A matched AppWorld harness existed and was removed in the 2026-12 cleanup. The official
evaluator, isolated world relay, URL-path protections and frozen-author design are recoverable from the parent of
`c7fd69752` (`scripts/benchmark_appworld*.py`, `docs/benchmarks/appworld-*-20261206/`). Restore what is needed
rather than rebuilding. Keep test-normal and test-challenge untouched until the program is frozen.

**AppWorld reuse test.** Give the same author train and development tasks to build a library in plain
code with model calls and another in NatLang. Freeze both. Compare them with a live agent starting from
scratch on each task. Reset the simulated world each time. Use [AppWorld's evaluator](https://github.com/StonyBrookNLP/appworld)
to check task completion and unintended state changes. Report task and scenario success by split and the
cumulative cost including failed authoring. Keep ACE and any feedback-enabled variants in separate tables.

**First milestone.** One Evo-Memory single-turn stream on the small local model, frozen versus adapting. Then
AppWorld against ACE.

### 6. Record matching and data cleaning: WDC Products and the classic entity-matching sets

**What it is.** Decide whether two product or business records refer to the same thing. WDC Products has a hard
variant made mostly of corner cases. Abt-Buy, Amazon-Google, Walmart-Amazon and others are standard.

**The bar (published).** Fine-tuned small models match prompted large models at orders of magnitude lower cost
(EDBT 2025). Fine-tuned GPT-mini and Llama 3.1 beat zero-shot GPT-4 by 1–10 F1 on four of six datasets, but
transfer across domains is weak.

**Why it is worth running.** The small-beats-large result itself is known. Our claim is the workflow: no manual
fine-tuning, only a handful of corrections and runtime adaptation, with exact blocking in code so the model judges
only plausible pairs. [semantic-etl](../applications/semantic-etl/README.md) already has this shape
(`sameEntity.nl` with exact blocking). It is cheap, runs entirely on our own hardware and grades exactly.

**Arms.** Frontier alone (pairwise prompting); best published fine-tuned small model; NatLang small local, frozen;
NatLang adapting from the first few hundred labeled pairs of the training split. Report F1 against the number of
corrections used and cost per thousand pairs. Include a cross-domain transfer check.

### 7. DataAgentBench — what does a correct answer cost?

[Berkeley and Hasura's DataAgentBench](https://github.com/ucbepic/DataAgentBench) combines multiple
databases, inconsistent identifiers, domain conventions and facts buried in free text. For example, an
agent might extract a book's language from a description and reconcile two different catalog identifiers
before grouping reviews. DABstep below is a separate payments benchmark.

Start with the live agent comparison. Use the same database clients, descriptions and model allowance.
Run without hints first. Report hinted runs and benchmark-specific tuning separately. The
[submission rubric](https://github.com/ucbepic/DataAgentBench/blob/main/SUBMISSION_RUBRIC.md) lists
permitted inputs and stores. Expose only those to the solver. Keep validators, prior submissions and
reference outputs outside its workspace. Retain auditable traces subject to the benchmark's terms.

Pin the validators and compute pass@1 by averaging per-query pass rates within each dataset, then
weighting datasets equally. Report trial counts, cost per correct answer, failed attempts and per-dataset
scores. Compare cost at matched quality given the high scores already achieved with hints. A book-review
pilot can test wiring but cannot stand in for the full leaderboard.

## Tier 3: stretch

### 8. DABstep: business rules plus data

About 450 payment-analytics questions from a real financial platform. Each combines written business rules
(fee schedules, merchant categories) with tabular data. At launch the best agent scored about 15% on the hard
split, which makes up 84% of tasks. Check the live leaderboard before planning, since newer agents may score
higher. NatLang's split between "interpret this rule" (typed NL function returning a structured rule) and exact
computation (crisp) is a natural fit. Answers are exact, but the tasks are long and varied, so this is high
upside and high risk. Attempt it after Tier 1 shows the authoring workflow is solid.

### 9. Publishing on the cost-versus-accuracy frontier

HAL runs nine agent benchmarks and plots accuracy against dollar cost. Its central point is that agents can cost
100 times more for 1% better. A follow-up found most frontier steps statistically unresolved and reported costs
off by up to 11.7 times, so publish token counts and prices alongside dollar figures. Once a Tier 1 or Tier 2
result holds up, submit or report in HAL's format for the benchmarks it covers.

## Order of work

Before implementation, write DECOMPOSITION.md for the first program and review the existing
[benchmark registry](../ts-host/src/benchmarks/registry.ts). Reuse its entry points where they fit.
Keep external graders authoritative. Save a versioned run manifest, per-item measurements, scoring
command and aggregate report under `docs/benchmarks/<suite>-<date>/`. Respect dataset restrictions
when publishing. Use hashes and retrieval instructions for restricted inputs.

1. **OOLONG-Pairs at 32K.** Verify the scorer on small fixtures, then run all 20 questions cold. Establish
   whether failures come from labels, query interpretation, pair enumeration or output limits.
2. **SemBench Movies.** Publish the ten-query comparison and measure the value of reusing judgments.
3. **OfficeQA Pro V2.** Develop on the original corpus and test the live agent on the new collection.
4. **OOLONG scaling and OOLONG-real.** Extend the first run through 1M tokens and test transcript reasoning
   independently. Follow Movies with TAG-Bench.
5. **AppWorld and feedback streams.** Recover the relevant harness pieces. Run frozen reuse separately
   from the Evo-Memory and ACE learning experiments. Add entity matching for cross-domain transfer.
6. **DataAgentBench.** Test cost at matched quality. Keep DABstep as a later stretch.
7. Retain the AgentDojo and AgentDyn work as a separate evaluation track with its own prerequisites.

Each benchmark ships independently. A negative result is published too, with what we learned about the program or
runtime, and fixed where the fault is ours.

## Sources

- Recursive Language Models: [arXiv 2512.24601](https://arxiv.org/html/2512.24601v2) ·
  [code](https://github.com/alexzhang13/rlm) · [reproduction study](https://arxiv.org/html/2603.02615v1) ·
  [VentureBeat summary](https://venturebeat.com/ai/mits-new-recursive-framework-lets-llms-process-10-million-tokens-without)
- OOLONG: [arXiv 2511.02817](https://arxiv.org/pdf/2511.02817) ·
  [OOLONG-real dataset](https://huggingface.co/datasets/oolongbench/oolong-real) ·
  [Recursive Agent Harnesses, arXiv 2606.13643](https://arxiv.org/pdf/2606.13643)
- SemBench: [arXiv 2511.01716](https://arxiv.org/abs/2511.01716v2) · [harness](https://github.com/SemBench/SemBench) ·
  related: [SABER](https://arxiv.org/pdf/2509.00277), [compilation-based engine](https://arxiv.org/pdf/2608.06677)
- TAG-Bench: [project](https://sky.cs.berkeley.edu/project/tag-bench/) · [arXiv 2408.14717](https://arxiv.org/abs/2408.14717v1)
- AgentDojo: [arXiv 2406.13352](https://arxiv.org/html/2406.13352v3) · CaMeL:
  [paper](https://css.csail.mit.edu/6.858/2026/readings/camel.pdf) · AgentDyn:
  [arXiv 2602.03117](https://arxiv.org/html/2602.03117v2) · DRIFT: [arXiv 2506.12104](https://arxiv.org/pdf/2506.12104)
- StreamBench: [arXiv 2406.08747](https://web3.arxiv.org/pdf/2406.08747) · Evo-Memory:
  [arXiv 2511.20857](https://arxiv.org/abs/2511.20857v1) · TAME: [arXiv 2602.03224](https://arxiv.org/pdf/2602.03224)
- ACE: [arXiv 2510.04618](https://arxiv.org/html/2510.04618v3) · [code](https://github.com/ace-agent/ace)
- Entity matching: [Peeters et al.](https://arxiv.org/html/2310.11244v4) ·
  [fine-tuning study](https://arxiv.org/html/2409.08185v2) · [AnyMatch](https://arxiv.org/pdf/2409.04073) ·
  [cross-dataset study](https://pure.uva.nl/ws/files/331179344/A_Deep_Dive_Into_Cross-Dataset_Entity_Matching_with_Large_and_Small_Language_Models.pdf)
- DABstep: [arXiv 2506.23719](https://arxiv.org/html/2506.23719v1) · [launch blog](https://huggingface.co/blog/dabstep)
- HAL: [site](https://hal.cs.princeton.edu/) · [arXiv 2510.11977](https://arxiv.org/abs/2510.11977) ·
  [budget-constrained selection, arXiv 2611.21515](https://arxiv.org/pdf/2611.21515)
