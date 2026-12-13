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

On these tasks the strongest published systems already look like NatLang programs: code enumerates, tallies and
enforces, and a model makes one small typed call per item. A single large model reading everything does poorly.
NatLang makes that structure the ordinary way to write the program, so a small local model can make each call and
the program gets better as it runs.

We do not expect an advantage on open-ended coding (SWE-bench, Terminal-Bench), open-web browsing or single hard
reasoning problems. Frontier coding agents already lead there and NatLang adds little. Leave those out of the
headline set.

## Common protocol

Every benchmark below uses the same experimental setup so results can be compared and reproduced.

### Comparison arms

| Arm | Who writes the program | Who runs each semantic call |
| --- | --- | --- |
| **Frontier alone** | No program. The benchmark's standard prompting setup, usually full context. | Frontier model |
| **Best published system** | The published method (recursive harness, LOTUS pipeline, CaMeL, ACE, …), rerun where feasible, otherwise cited with its setup | As published |
| **Frontier + NatLang** | A frontier coding agent authors a NatLang program from the development split | Frontier model |
| **NatLang, small local** | Same frozen program | Generic small local model, with `escalate` to the frontier model when unsure |
| **NatLang, adapting** | Same frozen program, plus runtime adaptation over the evaluation stream (only where the benchmark allows feedback) | Small local model + knowledge base and adaptation |
| **NatLang, own model** | Same frozen program | Our trained small model, **only on splits it never saw** (see contamination) |

When a frontier agent later improves the program, report that as a separate revision with its own development
evidence. Never fold it into the frozen arm.

### Authoring rules

- The author sees only the development split, the public task description and the public API or schema. Test
  items, test feedback and test-set statistics never reach authoring.
- One authoring attempt plus at most one repair against type checks and development checks. Freeze the program
  before any test item runs, and record its source hash.
- Count authoring cost (tokens, wall time) and report it amortized over the test set as well as separately.
- A failed author is a failed arm. Report it with its cost. Do not quietly retry.
- These rules follow the frozen-program design of the earlier AppWorld comparison (see
  [MODEL_FACING_CHANGES.md](MODEL_FACING_CHANGES.md), 2026-12-06 entry).

### What we report

- The benchmark's own official score, computed with its official scorer, with denominators and 95% intervals.
- **Cost per item:** measured input and output tokens at list price for hosted calls; GPU-seconds and the machine
  for local calls. Report the two separately as well as combined.
- **Latency:** p50 and p95 per item.
- **Model calls per item,** and the share escalated to the frontier model.
- Failures by category (type-check rejection, verifier rejection, crash, timeout), never dropped.
- Code revision and dirty state, model and tokenizer identities, sampling settings, configuration and artifact
  hashes, as [AGENTS.md](../AGENTS.md) requires.

Plot results as cost versus accuracy, the way the [Holistic Agent Leaderboard](https://hal.cs.princeton.edu/) does.
The claim is a better Pareto point, not just a higher score.

### Contamination: what our own models have already seen

Several candidate datasets have already gone into training. For any arm that uses our trained model, the following
material is off limits or must carry a clear label:

| Material | Status | Consequence |
| --- | --- | --- |
| OOLONG synthetic split | Used for RL tasks ([oolong_rl.py](../scripts/rl_tasks/sources/oolong_rl.py)) | Own-model arm uses only OOLONG-real |
| BrowseComp-Plus, LongBench-v2 | Used for RL tasks ([browsecomp_rl.py](../scripts/rl_tasks/sources/browsecomp_rl.py)) | Excluded from own-model claims |
| BIRD train and dev databases, Spider | Used for SQL tasks ([sql.py](../scripts/rl_tasks/sources/sql.py)) | TAG-Bench is built on BIRD. Own-model TAG results carry a contamination label. Frontier and generic-model arms are unaffected. |
| WorkflowEvals (invoice, customer service, security, traces) | Released into training ([WORKFLOWEVALS_IMPORT.md](WORKFLOWEVALS_IMPORT.md)) | The showcase invoice study needs freshly authored cases |
| AgentDojo | Listed as a candidate source in [SYNTHETIC_DATA.md](../docs/research/SYNTHETIC_DATA.md) | Check the training manifests before the first run |

Arms using generic models are unaffected by our training, but they may have seen public benchmarks in
pretraining. Prefer splits with held-out or recently released items and say which we used.

## Tier 1: run first

### 1. OOLONG: exact answers over very long inputs

**What it is.** Questions that need exact counts, distributions, comparisons or timelines over thousands of records:
"How many…", "Which user most often…", "Which label was more common before X?" OOLONG-synth uses synthetic
records. OOLONG-real uses transcripts of live-play tabletop role-playing sessions. OOLONG-Pairs, from the
Recursive Language Models paper, asks about pairs of records, so the work grows with the square of the input.

**Why NatLang fits.** This is the recursive language-model pattern NatLang is built around. Code reads and slices
the input, a typed decision function labels each item from a finite label set, and code computes the exact
answer. Nothing has to hold the whole input in one context window.

**The bar (published).**
- The OOLONG paper reports Gemini 3 Pro averaging about 58% on OOLONG-real across 8K–175K inputs. Many other
  models score far lower.
- A 2026 recursive-harness paper reports, on a 199-item OOLONG-synth subset: GPT-5 full context 59%, a Codex-style
  coding agent 72%, and its recursive harness with Sonnet 4.5 about 90%.
- The RLM paper reports base GPT-5 near zero on OOLONG-Pairs.

**Program shape (to be written up in DECOMPOSITION.md before building).**

| Part | Kind | Why |
| --- | --- | --- |
| Parse records and slice the input into chunks | Crisp helper | Exact format handling |
| Label one record | NL function, `readout: decision` over the dataset's label set | One small judgment per item |
| Judge a pair (Pairs variant) | NL function, `readout: decision` | Pairwise judgment, with code enumerating candidates and exact blocking first |
| Count, rank or compare | Crisp | Exact arithmetic |
| Interpret the question into a query plan | NL function returning a typed plan | Questions vary in form. The plan is checked against the record schema. |

**Arms.** All six. The own-model arm runs on OOLONG-real only.

**First milestone.** OOLONG-real, all context lengths, Frontier alone versus Frontier + NatLang versus NatLang
small local, with a cost-versus-accuracy plot. Then add OOLONG-Pairs. Before relying on it, check whether the RLM
authors released the Pairs construction or whether we must rebuild it from their description.

**Headline if it works.** A short NatLang program on a small local model matches or beats a frontier model
reading the whole input, at a fraction of the cost.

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

**First milestone.** The text-only SemBench scenarios through its harness as a new engine adapter. Then TAG-Bench.
Image and audio scenarios wait until the multimodal runtime path is in place.

**Headline if it works.** Equal or better result quality than dedicated semantic query engines at lower cost,
from a general-purpose language rather than a special engine.

### 3. Prompt injection without losing usefulness: AgentDojo, then AgentDyn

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

These benchmarks test what the showcase portfolio calls improvement from examples and improvement by a coding
agent. Each runs as a stream: items arrive in order, feedback arrives after each one, and accuracy, cost and
escalation rate are plotted over the stream.

### 4. Learning over a stream: StreamBench, Evo-Memory, and ACE on AppWorld

**What they are.**
- **StreamBench:** a sequence of tasks with feedback after each, measuring whether an agent improves over the
  sequence.
- **Evo-Memory** (late 2025): ten datasets turned into task streams for test-time learning with evolving memory,
  with several memory baselines.
- **ACE** (ICLR 2026): an evolving playbook of instructions, edited in small additions and updates rather than
  rewritten wholesale. It reports matching the top production agent on AppWorld with an open model
  (DeepSeek-V3.1 against IBM's GPT-4.1 agent) and surpassing it on the harder test split. Read exact per-split
  numbers from the paper's tables. Secondary summaries mix settings.

**Why NatLang fits.** NatLang has two improvement loops that map onto these benchmarks. The runtime learns from
escalations and feedback through its knowledge base and per-function adaptation
([ADAPTATION.md](../docs/ADAPTATION.md)). A frontier coding agent can also restructure the program itself, for
example by splitting a function or adding an exact check. ACE edits a playbook. NatLang can edit both a knowledge
base and typed source.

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

**First milestone.** One Evo-Memory single-turn stream on the small local model, frozen versus adapting. Then
AppWorld against ACE.

### 5. Record matching and data cleaning: WDC Products and the classic entity-matching sets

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

## Tier 3: stretch

### 6. DABstep: business rules plus data

About 450 payment-analytics questions from a real financial platform. Each combines written business rules
(fee schedules, merchant categories) with tabular data. At launch the best agent scored about 15% on the hard
split, which makes up 84% of tasks. Check the live leaderboard before planning, since newer agents may score
higher. NatLang's split between "interpret this rule" (typed NL function returning a structured rule) and exact
computation (crisp) is a natural fit. Answers are exact, but the tasks are long and varied, so this is high
upside and high risk. Attempt it after Tier 1 shows the authoring workflow is solid.

### 7. Publishing on the cost-versus-accuracy frontier

HAL runs nine agent benchmarks and plots accuracy against dollar cost. Its central point is that agents can cost
100 times more for 1% better. A follow-up found most frontier steps statistically unresolved and reported costs
off by up to 11.7 times, so publish token counts and prices alongside dollar figures. Once a Tier 1 or Tier 2
result holds up, submit or report in HAL's format for the benchmarks it covers.

## Order of work

1. **OOLONG-real.** Write DECOMPOSITION.md, register the benchmark under
   [ts-host/src/benchmarks](../ts-host/src/benchmarks/registry.ts), run the frontier-alone baseline, author and
   freeze the program, then run the NatLang arms. Publish the cost-versus-accuracy plot with receipts under
   `docs/benchmarks/oolong-real-<date>/`.
2. **SemBench text scenarios** through its harness, then **TAG-Bench.**
3. **AgentDojo,** then **AgentDyn,** after the training-manifest check and a written statement of what the runtime
   enforces.
4. **Streams:** Evo-Memory first, then AppWorld against ACE using the recovered harness.
5. **Entity matching,** run alongside the above whenever local GPU time is free. It needs no frontier calls beyond
   the baseline.
6. **DABstep** once authoring has held up on two Tier 1 benchmarks.

Each benchmark ships independently. A negative result is published too, with what we learned about the program or
runtime, and fixed where the fault is ours.

## Sources

- Recursive Language Models: [arXiv 2512.24601](https://arxiv.org/html/2512.24601v2) ·
  [code](https://github.com/alexzhang13/rlm) · [reproduction study](https://arxiv.org/html/2603.02615v1) ·
  [VentureBeat summary](https://venturebeat.com/ai/mits-new-recursive-framework-lets-llms-process-10-million-tokens-without)
- OOLONG: [arXiv 2511.02817](https://arxiv.org/pdf/2511.02817) ·
  [OOLONG-real dataset](https://huggingface.co/datasets/oolongbench/oolong-real) ·
  [Recursive Agent Harnesses, arXiv 2606.13643](https://arxiv.org/pdf/2606.13643)
- SemBench: [arXiv 2511.01716](https://arxiv.org/abs/2511.01716v2) · [harness](https://github.com/skddj/sembench) ·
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
