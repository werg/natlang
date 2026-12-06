# Harness benchmarks for repeatable semantic work

Research snapshot: **2026-12-05**. This document proposes and tracks comparisons; it does not claim that NatLang has outperformed another harness. Record actual runs and their immutable manifests separately. The [first live support diagnostic](CONTRACTNLI_SUPPORT_DIAGNOSTIC.md) completed 15 cells and identified output-allowance and backend-accounting corrections. The [corrected v2 support series](CONTRACTNLI_V2_RESULTS.md) completed all 18 cells with 11 valid results, no exact document successes, and no unsettled native work; it exposed context growth, code-protocol failures, and semantic errors before development evaluation.

## First comparison

Start with the existing ContractNLI corpus and exact host grader, using a new **ContractNLI text workflow projection**. Compare NatLang with the actual, pinned **smolagents CodeAgent** implementation on the same executor model, document sections, task instructions, output schema, and budgets. Add the official RLM implementation as an architectural baseline once transport is working. This is the lowest setup burden because the source data, source-group split, sectioning, and grading logic already exist in the repository.

This custom projection selects six ContractNLI hypotheses and adds a deterministic NDA intake disposition. It is **not the official ContractNLI 17-hypothesis/evidence task or score**. It tests repeated document reasoning and policy application; it does not establish reliability on app mutations, computer use, or arbitrary automation.

The current `contract_nli_audit` program is unsuitable as an unchanged generic-model runner: even its `structured` mode passes `Neuralese<SectionAssessment>`. Reuse its data and oracle helpers, not its native-state program. See [the adapter](../scripts/rl_tasks/sources/contract_nli.py) and [the December 3 review](../plans/neuralese/PROJECT_REVIEW_ROUND_2_20261203.md).

## Benchmark selection

The following ordering reflects fit and setup burden for this project, not a ranking of benchmark quality. Versions and interfaces must be pinned in each experiment manifest.

| Suite or baseline | What it measures and how it grades | Fit, split, and implementation implications |
| --- | --- | --- |
| **ContractNLI text workflow projection — first pilot** | Six three-way clause judgments and an intake disposition over real NDAs. Exact JSON/result grading comes from the existing repository oracle. The upstream dataset has 607 documents and 17 hypotheses, with evidence annotations. | Cheap, repeatable semantic workload. Preserve the existing deduplicated source groups: 25 support, 50 development, 104 confirmation documents in the December 3 build. Actual materialized counts and hashes are authoritative. Existing local training used ContractNLI, so these results cannot be called contamination-free. [Upstream](https://stanfordnlp.github.io/contract-nli/) · [dataset/license](https://github.com/stanfordnlp/contract-nli) |
| **AppWorld — first independent automation target** | A stateful world with 9 apps, 457 APIs, and 750 tasks. Programmatic tests assess task completion and unintended state changes. Python execution, APIs, HTTP environment service, and MCP are supported. | Strong match for repeatable operational work. Train/dev are for development; test_normal/test_challenge are aggregate-only testing. The official rules prohibit developers from hardcoding app API calls into agent logic. A fixed authored NatLang workflow that violates this is a custom study, not a compliant leaderboard result. Start with the official smolagents or simplified agent integration and the same environment service for NatLang. Requires environment/data installation and isolation. [Official README and restrictions](https://github.com/StonyBrookNLP/appworld/blob/main/README.md) · [site](https://appworld.dev/) |
| **SkillsBench — reusable instructions and skills** | Tasks supply skill assets and verify resulting artifacts with task-specific tests. The public v1.1 roster has 87 tasks; its principal comparison is with skills versus without skills. | Direct evidence about reusable instructions, but supplied-skill evaluation alone does not measure authoring a new workflow. Add a separately labeled author/freeze/execute study if needed. Current source uses BenchFlow `task.md` packages; do not assume older Harbor instructions apply. Some extra tasks require credentials and are outside the default set. The published aggregation excludes reviewed timeouts; our operational primary metric should count timeouts as failures and report any official aggregation separately. [Repository](https://github.com/benchflow-ai/skillsbench/blob/main/README.md) · [v1.1 dataset and scoring](https://huggingface.co/datasets/benchflow/skillsbench/blob/main/README.md) |
| **WorkflowArena — later workflow transfer study** | 145 tasks across 8 domains and 17 forms; hidden acceptance checks judge integrated deliverables. Each task gives agents a shared 14,400-second budget. Content and 3D include LLM judges without a reported human-agreement study. | Very relevant to executable workflows, but large for an initial small-model pilot. Select a declared OPS or other CPU-compatible development subset first. Freeze publisher inputs, images, verifiers, and judge settings. Current main includes the Workflow runtime (`harness/`) and task runner (`orchestrator/`), alongside tasks/evaluators/aggregates; per-task experiment records and participant submissions are not included. Pin this current implementation rather than relying on earlier release-scope descriptions. Published model-harness combinations still do not isolate harness lift. [Repository](https://github.com/Einsia/WorkflowArena/blob/main/README.md) · [dataset](https://github.com/Einsia/WorkflowArena/blob/main/docs/dataset.md) · [protocol/limitations](https://lab.einsia.ai/workflowarena/) |
| **τ-bench / τ²-bench — conversational operations** | Stateful customer-service tools, policies, and a simulated user. Reward components are selected by each task's reward basis; database correctness and communication requirements are distinct. Reference actions can define a target state without requiring the same action sequence. | Good for repeated service workflows, but user simulation adds model cost and variance. Pin the simulator, policies, seeds, and reward components. Current main includes newer text/voice domains; do not mix these with the original τ² benchmark. Communication grading must be documented separately from exact state checks. [Repository](https://github.com/sierra-research/tau2-bench/blob/main/README.md) · [evaluation](https://github.com/sierra-research/tau2-bench/blob/main/docs/evaluation.md) |
| **ToolSandbox — state/dependency diagnostic** | Stateful tools, implicit dependencies, and an on-policy user simulator. Milestone DAGs and minefields grade intermediate/final trajectories; matching can use exact comparisons or text similarity such as ROUGE-L. | Useful for distinguishing planning failures from tool protocol errors. It is not uniformly a binary exact-state benchmark, and simulator calls belong in the cost record. Retain the official milestone configuration and distinguish full success from partial similarity. [Official repository](https://github.com/apple-aiml-research/ToolSandbox) · [Apple paper page](https://machinelearning.apple.com/research/toolsandbox-stateful-conversational-llm-benchmark) |
| **BFCL — tool-interface diagnostic** | Current V4 covers single-turn/live function calling, multi-turn behavior, agentic tasks, and relevance/format sensitivity. Different categories use different checking mechanisms. | Useful as a prerequisite for tool compatibility, less direct as a headline repeat-workflow result. Preserve category definitions, function schemas, and official model-handler semantics. A custom NatLang projection is not automatically a BFCL score. The current leaderboard gives its reproducible package/commit; record that exact version rather than floating main. [Official leaderboard](https://gorilla.cs.berkeley.edu/leaderboard) · [official code](https://github.com/ShishirPatil/gorilla/tree/main/berkeley-function-call-leaderboard) |
| **Terminal-Bench — terminal/artifact stretch target** | Containerized tasks with executable verifiers. Current release **4.1.0**, dated 2026-11-03, has 66 tasks; the official dataset selector is `terminal-bench/terminal-bench@4.1.0`. | Valuable for operations/coding. Prefer its official **63-task CPU track**, `terminal-bench/terminal-bench-cpu@4.1.0`, when GPU task environments are unsuitable; label the CPU track explicitly. The full track includes specialized runtime/GPU tasks. Match the benchmark and harness versions when comparing published model-card numbers; older Inkling results are not directly comparable to a new release. [Official releases](https://github.com/harbor-framework/terminal-bench/releases) · [official dataset](https://huggingface.co/datasets/harborframework/terminal-bench) |

### Further candidates and why they follow the first targets

The survey also covers the following task families. AppWorld remains the next independent stateful automation target, followed by SkillsBench for reusable instructions. Domain-specific suites should answer a concrete question left open by those comparisons.

| Candidate | Relevant capability and grading | Practical decision |
| --- | --- | --- |
| **CRMArena-Pro** | Nineteen categories across customer service, sales, and configure-price-quote work, including B2B/B2C, multi-turn interaction, and confidentiality. | A close fit for repeated business operations, but the current repository requires hosted Salesforce organization/API access. Public GUI access is no longer generally available and must be requested; research/noncommercial conditions also apply. Inspect each task's evaluator and simulator before describing the score as exact state verification. Prefer AppWorld's local environment first. [Official repository](https://github.com/SalesforceAIResearch/CRMArena/blob/main/README.md) · [authors' overview](https://www.salesforce.com/blog/crmarena-pro/) · [dataset](https://huggingface.co/datasets/Salesforce/CRMArenaPro) |
| **TheAgentCompany** | The v1.0.0 release has 175 workplace tasks, persistent office services, NPC coworkers, and per-task Docker environments. Its official baseline uses OpenHands. | Valuable broader office-work transfer, with substantially more setup than a semantic-function workload. Many coworkers and graders use an environment LLM: freeze and account for that model separately, and identify which outcomes are judged. Its baseline automation can skip tasks on errors; our primary denominator must retain every scheduled task. [Repository](https://github.com/TheAgentCompany/TheAgentCompany) · [evaluation guide](https://github.com/TheAgentCompany/TheAgentCompany/blob/main/docs/EVALUATION.md) · [baseline automation](https://github.com/TheAgentCompany/TheAgentCompany/blob/main/evaluation/README.md) |
| **AssistantBench** | The paper describes 214 realistic web tasks, including 33 development tasks. Answer grading includes string F1, approximate numeric matching, and structured-answer scoring. | Useful for research, extraction, and answerability. Live website changes and retrieval behavior add variation, and producing an answer does not measure completion of an app operation. Consider a later retrieval task family rather than the next workflow claim. [Project](https://assistantbench.github.io/) · [code](https://github.com/oriyor/assistantbench) · [paper](https://aclanthology.org/2024.emnlp-main.505.pdf) |
| **CORE-Bench** | Reproduce results from 90 scientific papers through 270 tasks involving Python/R code and result questions. | A real-source analytic-workflow target, with dependency, runtime, and sometimes GPU burdens. The original repository now marks its harness unmaintained and directs users to HAL; choose and pin the maintained implementation before integration. Reserve it for a data-science study with declared hardware and numerical grading semantics. [Original repository/status](https://github.com/siegelz/core-bench/blob/main/README.md) · [HAL](https://github.com/princeton-pli/hal-harness) · [project](https://corebench.cs.princeton.edu/) |
| **BIRD-Interact** | Six hundred BI/CRUD tasks with executable tests, database services, documentation, and a user simulator. Its official modular ADK implementation was released in March 2026. | A strong later database-automation target, beyond static text-to-SQL. Pin the interaction mode, simulator, task database, and interaction currency as well as native model costs. Check database initialization before scoring. [Repository](https://github.com/bird-bench/BIRD-Interact/blob/main/README.md) · [ADK implementation](https://github.com/bird-bench/BIRD-Interact/blob/main/BIRD-Interact-ADK/README.md) |
| **Spider 2.0, especially DBT** | The local DuckDB/DBT setting asks code agents to complete data-transformation projects; Snow and Lite add different database/cloud settings. | DBT is a practical later local workflow comparison; hosted settings add credentials and query costs. Current official pages disagree on DBT's count (main table: 68; dedicated README: 69), so count and hash the actual pinned task manifest. Keep oracle-table variants separate and obey the release's gold-data usage rules. [Settings and rules](https://github.com/xlang-ai/Spider2/blob/main/README.md) · [DBT setup](https://github.com/xlang-ai/Spider2/blob/main/spider2-dbt/README.md) |
| **AgentDojo** | Tool-using tasks with adversarial prompt injections and defenses. | A complementary robustness study: report clean utility, utility under attack, and attack success separately. Pin the changing API, task suite, and attacks. Use it after benign task integration; it does not replace the ordinary automation quality metric. [Official project](https://agentdojo.spylab.ai/) · [code](https://github.com/ethz-spylab/agentdojo) |

### Actual external harnesses

**smolagents CodeAgent** is the conventional first baseline. Use the official package, pinned to **1.26.0** for the initial experiment, and retain its default code-agent prompting except for the common task/tool definitions and explicit budget settings. Do not write a custom loop and label it smolagents. Its OpenAI-compatible client accepts the existing Inkling proxy or an already-running local service. Record the package version and dependency lock. [Release](https://github.com/huggingface/smolagents/releases/tag/v1.26.0) · [pinned agent source](https://github.com/huggingface/smolagents/blob/v1.26.0/src/smolagents/agents.py) · [pinned client](https://github.com/huggingface/smolagents/blob/v1.26.0/src/smolagents/models.py).

**Official RLM** is an additional architecture baseline, not a benchmark suite. The paper's central mechanism keeps context outside the model in a programmatic environment and allows model-written code to inspect it and make recursive model calls. NatLang instead provides typed natural-language callables, host-controlled composition, and explicit scored finite decisions; a recursive NatLang program is not automatically the paper's implementation. Use the actual `rlms` package/repository, pinned to a resolved release or commit, with the same backend and task context. Log root and recursive calls. RLM's long-context results do not establish automation performance here. [Paper](https://arxiv.org/abs/2512.24601) · [official implementation](https://github.com/alexzhang13/rlm) · [OpenAI-compatible client](https://github.com/alexzhang13/rlm/blob/main/rlm/clients/openai.py).

The initial official RLM pin is commit `e11f1a8f8ee4490686e16dd6463233abe08a07eb`, package 0.1.3. Its current completion protocol uses a REPL `answer` dictionary; use the actual pinned implementation rather than recreating an older paper prompt.

**DSPy is the closest additional framework comparison for typed semantic programs and author-once optimization.** Release **3.5.0** graduates its RLM, Flex, and GEPA interfaces. `dspy.RLM` combines a typed signature with code exploration and model calls; `Flex` makes module source code itself optimizable, including decomposition and control flow, and supports freezing/saving the resulting program. A pinned DSPy RLM baseline tests the execution architecture, while Predict/ChainOfThought and Flex/GEPA comparisons address ordinary typed calls and learned reusable programs. Give the author the same support examples, feedback, and optimization budget, then execute frozen artifacts on the same held groups. [Release](https://github.com/stanfordnlp/dspy/releases/tag/3.5.0) · [RLM](https://dspy.ai/current/diving-deeper/rlm/) · [Flex](https://dspy.ai/current/diving-deeper/flex/).

DSPy's experimental DecisionTypes also exposes typed choices and System One/Jev distributions. Its documented System One example uses `typesafe:jev-latest`; this does not establish compatibility with a locally served d1 endpoint. Ordinary generative LMs can instead emit evidence JSON, which is a different measurement from native option scores. The current docs explicitly leave rich decision outputs unsupported in RLM: `SUBMIT` bypasses the shared evidence decoder. Use `Predict` for that comparison, and ordinary RLM outputs plus the common real scoring tool for the architecture baseline. Jev also rejects generative wrappers/optimizers and unsupported output types instead of falling back. Compare actual scoring paths explicitly: NatLang requires an existing real decision model for finite readouts, and a baseline should receive equivalent model resources. Typed composition alone is therefore not a sufficient claim of differentiation; measure execution behavior, correctness, authoring cost, and JS/TS integration on a concrete task. [Decision types and System One models](https://dspy.ai/current/api/experimental/DecisionTypes/).

**JAZ is related work for the language-primitive view of agent calls.** Its `invoke` runs model-generated Python, supports recursive invocations and return-type hooks, and exposes both inputs and interaction history as program variables. That is directly relevant to natural-language functions and avoiding repeated text copying. The current paper is v3, revised 2026-11-26; its evaluation repository explicitly reproduces v1/v2 and uses benchmark forks and cross-task learned context. Those adaptive experiments differ from an author-once, frozen-confirmation protocol. Pin the paper, implementation, benchmark fork, and feedback access together before comparing any reported score. JAZ was researched but not installed or run in the current series. [Paper v3](https://arxiv.org/abs/2609.26891v3) · [framework](https://github.com/jaz-lang/jaz) · [evaluation scope](https://github.com/jaz-lang/jaz-evals).

A direct structured-output prompt is a useful cheap control. It does not replace a competent external agent harness. The plain host scored-choice control separately tests whether forcing six classifications explains any observed advantage; it shares NatLang's substantive instruction but records its distinct prompt envelope. The repository's older `scripts/harness_bench_matrix.py` compares the separate Pi application and a native companion; it is not the generic NatLang runtime baseline described here.

## Minimal text projection

Materialize solver inputs and gold results separately. The solver receives:

- A stable case ID, NDA ID, source-group ID, and public source provenance.
- The six hypothesis texts, in a fixed order.
- The same span-preserving sections used by the existing adapter.
- The public intake policy and the required result schema.

The solver must not receive gold clause labels, evidence-span annotations, expected disposition, evaluator files, or native smoke fixtures that encode answers. Keep gold in the parent grading process, outside generated-code filesystem access.

Use the same read-only interface for both harnesses: `list_sections()` and `read_section(section_id)`. A first transport pilot may supply all sections directly to both arms; record that interface as a distinct protocol instead of mixing it with tool-access results. Do not silently truncate the source.

In the executable v2 **inline** protocol, the agent tools are `apply_intake_policy` and the optional real `score_choices`; `list_sections` and `read_section` are exposed only in the distinct **tools** protocol. The frozen smolagents arm receives the solver JSON as task text and does not seed it as a Python variable. Some observed code copies document text into literals, expanding history. Its official `additional_args` API can supply a named context object directly to the code executor.

The separately named `smolagents-context` adapter uses only the same solver data and displays it once: the library already appends the arguments' representation to its prompt, so keeping a second inline document would duplicate the input. It seeds a deep-copied `case` through official `additional_args` and initially accepts only the inline protocol. Eight focused checks passed, including actual CodeAgent 1.26.0 in the network-isolated worker: seeded context, one document presentation, the mock HTTP scoring contract, official step-limit finalization, partial traces on failure, and preservation of the old task boundary. This adapter has not had a real-model quality run and is not part of the frozen v2 series. [Official API](https://huggingface.co/docs/smolagents/en/reference/agents) · [pinned implementation](https://github.com/huggingface/smolagents/blob/v1.26.0/src/smolagents/agents.py).

A minimal NatLang program can inspect ordinary section text, create ordinary textual findings, and make six finite clause decisions through its configured real decision model. A deterministic host function may apply the published disposition policy, provided the same helper is available to the baseline. Alternatively require both arms to execute the policy themselves. These are different ablations and must not be mixed.

The useful decomposition to freeze is:

1. Inspect a section against the six hypotheses, retaining explicit supporting/contradicting text.
2. Combine all section findings for each hypothesis.
3. Return exactly one of `entailed`, `contradicted`, or `not_mentioned` for each clause.
4. Apply the public policy and return `{nda_id, verdicts, disposition}`.

The default comparison should allow the baseline to choose its own sequence of tool calls. Forcing it through NatLang's authored graph would remove part of the treatment being measured. Conversely, requiring only the baseline to discover hidden domain rules would make the comparison unfair.

## Bounded execution plan

### Stage 0: make transport and grading executable

Pin a frozen base-model identity and an already-existing trained Inkling sampler as separate model configurations. Use the same frozen LFM3 weights/quantization for all LFM3 arms. A trained-vs-base comparison is a model comparison; compare harnesses within each model first.

Run one support case through each actual harness, with low explicit generation and turn limits. Confirm that:

- Every model call reaches the intended backend and is counted, including decision scoring and recursive calls.
- Outputs remain untrusted until parsed and graded by the host.
- A malformed output, unavailable scorer, context overflow, timeout, or model error is a failure with a recorded cause.
- No fake scoring response or generated fallback is used for NatLang finite decisions.

Mocked transport tests validate wiring, not model quality. A successful one-case real smoke is still a smoke, not a readiness claim.

### Stage 1: a paired development pilot

Predeclare a small deterministic slice, initially **8 development source groups**, before looking at model outputs. Run each model/harness arm on exactly these cases. Record the fixed case order and seed; interleave arm execution if backend load changes materially. Do not choose only short or apparently easy documents without declaring that selection.

The first useful arms are:

| Arm | Purpose |
| --- | --- |
| Direct prompt | Detect whether orchestration is needed at all. |
| Official smolagents CodeAgent | Conventional reusable code/tool agent baseline. |
| Plain host scored choices | Six authored per-hypothesis contexts, the same real scorer, and the same crisp policy; no generated agent loop. |
| NatLang instant workflow | Typed authored decomposition with real finite scoring and no generated reasoning. |
| NatLang reasoned workflow | The same typed six-clause graph with one reasoning draw per clause before real conditional scoring. |
| Official RLM, when transport is verified | Recursive model/code baseline. |

Use an explicit per-case request/token budget and wall timeout. Equal turn counts alone are insufficient: one NatLang turn may call several helpers, while one code-agent turn may batch work. Report actual resource use and quality together. The direct arm makes one call, so its output allowance is the per-call limit; looping agents and the six reasoned NatLang calls can use more of the shared per-case allowance. Treat that direct arm as a cheap one-shot control, not an equal-total-compute comparator. Start with a low output-token cap, then change it only as a new, declared protocol if traces show truncation.

If NatLang uses an additional decision model, give the baseline access to the same decision service as an optional documented tool in an ablation, or describe the primary result as a complete-system comparison with different model resources. A win from an extra model is not isolated harness evidence. Never silently substitute a different scorer for one model arm.

### Stage 2: author once, freeze, execute

This stage measures the user's proposed end-to-end loop. The author receives the task family, API/schema documentation, and support examples. It writes either a NatLang program or an equally reusable baseline prompt/skill. Give each arm a declared authoring budget and equivalent support feedback. Both may be improved on development data.

Freeze the final artifact, executor/scorer identities, prompts, tool interface, and limits before confirmation. Run held source groups through the frozen artifact with no per-case human prompt editing. Report authoring cost separately and amortized over a stated number of executions.

The existing 25/50/104 split is appropriate for this distinction, but it does not erase previous model exposure. The December 3 review audited only one historical episode lineage. Cross-check all known training source manifests for each evaluated sampler and report remaining unknown exposure honestly.

### Stage 3: independent automation and transfer

Use AppWorld's official development split to integrate both harnesses with the same environment and grader. The [December 6 official state-grading controls](benchmarks/appworld-dev-20261206/README.md) qualified the pinned 0.1.3.post1 release and 0.1.0 data on three development groups; these are trusted controls, not model results. The [separate isolated actor/world relay control](benchmarks/appworld-relay-dev-20261206/README.md) qualified the bounded JSON-lines channel with a live adversarial fixture; actual model-backed executors and the guarded model channel are the next prerequisite. Respect its agent-development restrictions for any official test score. Add SkillsBench's provided-skill comparison to test reuse, and a separately named authoring extension if the task family supports held instances.

WorkflowArena, τ²-bench, ToolSandbox, BFCL, and Terminal-Bench answer different questions. Select them to address observed gaps rather than spending on a full suite before the first comparison has diagnostic value.

An additional in-house repeat benchmark should use real-source cases, public operations/policies, source-group splits, and a deterministic oracle where possible. Label it as a new task. Keep task design independent of the model failures used for tuning, or reserve a fresh confirmation set after design.

## Measurement and reporting

Primary outcomes for the custom ContractNLI projection are exact-document success, six-clause accuracy, and disposition accuracy. Add clause-balanced accuracy and per-label confusion matrices; an always-`not_mentioned` predictor can look strong on sparse evidence. Evidence recall is a separate metric only if the task actually requires evidence output.

Count every selected case in the denominator, including errors and timeouts. Report paired per-case differences and confidence intervals clustered by source group. Small pilots are diagnostics; an apparent lead on eight cases is not a robust superiority claim. Repeated trials estimate sampling variability, not new independent documents.

Each run needs a manifest containing:

- Dataset and selected-case hashes, split/source groups, projection revision, policy version, and grader revision.
- Repository revision and dirty-state description; exact baseline package/commit and environment lock.
- Executor/scorer model identity, weight or sampler reference, tokenizer/template, quantization, endpoint implementation, context limit, sampling settings, and explicit budgets.
- Authoring artifact hash and support/development feedback history.
- Per-case prediction, grade, trace reference, input/output tokens by role, request counts, wall time, failures, and known/unknown monetary cost.

Treat stable model IDs as provenance promises; update them when weights or settings change. Do not put credentials in manifests.

Use failure traces to distinguish semantic mistakes, lost/truncated evidence, planning failures, malformed code/output, tool protocol problems, scoring incompatibility, and budget exhaustion. Fix a concrete mechanism, keep improvements available to comparable arms where appropriate, and start a fresh scored series when prompts, grader, model, or harness change.

Publish charts with case counts, denominators, uncertainty, costs, and exact versions. README performance claims require a genuine held result and a defensible comparison. If there is no demonstrated lift, report that plainly and use the observed failures to decide the next change.

## Executable pilot components

- [Data projection and host grader](../scripts/benchmark_contractnli.py): `project --benchmark-dir PATH --output-dir NEW_PATH --split dev --limit 8` verifies the existing manifest, upstream hashes, case order, and source groups. It writes individual actor files, a separate `gold.jsonl`, and a projection manifest. Confirmation requires an explicit `--allow-confirmation` after protocol freeze.
- [Official harness worker](../scripts/benchmark_harnesses.py): `--harness smolagents|smolagents-context|rlm|dspy-rlm|direct|flat-scored --case FILE --output FILE --base-url URL --model-id ID`. The finite control requires `--score-url`; agent baselines can use the same real score service as a tool. `--access inline` is the first protocol; `tools` is a distinct follow-up.
- [Frozen backend adapter](../scripts/benchmark_backends.py): the parent controls native requests and token reservations, including each likelihood continuation. Do not equate one HTTP scoring request with one native model call.

The NatLang instant workflow and flat control make six independent decisions over the complete text, with no generated reasoning. They share the clause instruction and section rendering (`[section_id]\ntext`, separated by blank lines), while their runtime prompt envelopes differ. The reasoned NatLang arm adds one reasoning draw per clause before genuine conditional scoring. These test a typed authored workflow and its reasoning readout, not an already demonstrated benefit from recursive execution.

Run generated-code workers in an admitted container with a native-architecture pinned Python image, a nonroot UID/GID, read-only root, no capabilities, no-new-privileges, bounded memory/PIDs, and `--network none`. Mount only the single solver file, standalone worker/transport scripts, pinned dependencies, that worker's output directory, and its private Unix socket directory. Gold, the source repository, model credentials, and data roots stay outside. A host relay permits only the assigned case's chat, score, and model-list paths on its fixed guarded proxy; a worker loopback adapter keeps official clients unchanged. Raw host ports and external networking are unavailable. Keep pip's install report, the resolved dependency list, and image digest/architecture in the run receipt.

### Coordinator configuration and launch

[The coordinator](../scripts/benchmark_compare.py) freezes the selected cases, source/runtime hashes, package receipts, image, model identities, and process identities. A minimal development configuration is below; replace paths, the image ID, and the code revision with the actual prepared artifacts. Use a separate config for each model so backend lifetime requirements stay independent; keep cases, arms, and per-case budgets identical. The declared development slice contains eight source groups. Run the separate one-case support smoke first; inspect early development blocks without selecting away later cases.

```json
{
  "schema": "natlang.harness-comparison-config/1",
  "name": "contractnli-dev-lfm3-v2",
  "code_revision": "<full current Git commit>",
  "projection_dir": "/path/to/task/contractnli-text/dev",
  "case_indices": [0, 1, 2, 3, 4, 5, 6, 7],
  "dependencies_dir": "/path/to/task/dependencies",
  "python_image_id": "<Id from dependencies/python-image.json>",
  "node": "/path/to/official-node/bin/node",
  "models": [
    {"id": "lfm3-stock", "identity_file": "/path/to/task/lfm3-stock-backend-v2.json"}
  ],
  "arms": [
    "direct", "smolagents", "rlm", "flat-scored",
    {"id": "natlang-instant", "harness": "natlang-finite", "decision_access": true, "decision_samples": 0},
    {"id": "natlang-reasoned", "harness": "natlang-finite", "decision_access": true, "decision_samples": 1}
  ],
  "limits": {
    "max_steps": 20,
    "max_output_tokens": 4096,
    "context_tokens": 16384,
    "timeout_s": 600,
    "request_timeout_s": 120
  }
}
```

The corrected v2 protocol declares 4,096 generated tokens per call and 16,384 per case, with 32 native calls, 500,000 reserved tokens, and a 600-second wall deadline per case. Its service envelopes allow 1,800 native calls and 30 million reserved tokens per model; these shared ceilings must cover the whole declared matrix without favoring early arms. Keep v1 identities and ledgers immutable. The standalone worker's four-step default was used only for fixture transport checks. The real support and development protocols both allow twenty steps while the same graph-wide proxy budget bounds all arms: native requests, reserved tokens, and generated tokens. A worker step may contain several decision options or recursive calls. smolagents makes an official final-answer call after its action-step limit; a valid deliverable returned within the shared graph and wall budgets is graded, with `max_steps_error` retained as a diagnostic. An exhausted shared budget, deadline, model/transport error, or malformed final output remains a failure.

Launch the coordinator through the memory ledger, declaring the same container name in both commands:

```bash
python scripts/memory_ledger.py run \
  --unit natlang-bench-dev-v2 --container natlang-bench-dev-v2 \
  --budget-gb 3 --priority medium --no-resumable --workdir "$PWD" -- \
  /path/to/python scripts/benchmark_compare.py \
  --config /path/to/comparison.json --output-dir /path/to/new-run \
  --container-name natlang-bench-dev-v2
```

Wait for the asynchronous unit and inspect its completed status and logs. The run writes `manifest.json`, solver-only `actors/`, host-only `grader/`, immutable cell receipts, `summary.json`, and `summary.csv`. The summary retains failed cases and reports paired source-group bootstrap intervals; this small development slice is diagnostic, regardless of apparent separation. Native usage receipts remain the authority for physical work.

`--resume` accepts only the exact frozen identity. It skips terminal successes **and failures**, marks interrupted attempts as failures, and fills unstarted cells. A changed model, source, prompt configuration, or dependency series needs a new run directory. Keep source and backend services frozen during the comparison. `NATLANG_CALL_STORE=off` prevents benchmark traces from entering ordinary call collection.

## Operational constraints

Follow [research operations](RESEARCH_OPERATIONS.md) and [local configuration](LOCAL_CONFIGURATION.md). Reads and documentation edits do not authorize overlapping model servers, installs, or experiment units on shared hardware. Admit each experiment through the memory ledger with the default reserve and the correct priority; preserve existing training. Pass the checkout, environment, paths, and credential-loading mechanism explicitly to the admitted unit.

Use existing authenticated endpoints or already-available artifacts first. This document does not authorize an unbounded paid sweep, model download, or GPU takeover. Keep each pilot's case count, request/output limits, deadline, and backend cost cap concrete before launch.


## Stateful automation and authored reusable programs

The matched AppWorld runner now connects the actual NatLang runtime and official
context-seeded smolagents to the same isolated public API boundary and detached official
state grader. The declared pilot uses fixed retained Inkling and stock LFM3 models,
three development families, then six separate confirmation families. Compilation and
transport fixtures qualify this integration; live quality results are reported separately.

The follow-on comparison freezes support-authored executable programs and measures
correctness together with all physical author and execution work. Larger deployment sizes
use `author_cost / uses + mean_execution_cost`, with failures retained. These projections
measure reusable program transfer across families; they are not a full official AppWorld
score or proof of family-specific procedure reuse.

See the [frozen protocol and practical runner entry points](../plans/STATEFUL_REUSABLE_COMPARISON_20261206.md).
All paths and model endpoints come from explicit local configuration. Actors have no
world/gold/host credential access; generic NatLang still requires a real decision model.
