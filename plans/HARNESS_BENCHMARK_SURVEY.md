# External Benchmark Survey for Repeatable Semantic Workflows

Status: reference survey (distilled from 2026-12-05/06 notes).

## Primary benchmark candidates

| Suite | What it measures and how it grades | Fit & practical notes |
| --- | --- | --- |
| **AppWorld** | Stateful world with 9 apps, 457 APIs, and 750 tasks; programmatic tests verify completion and unintended state changes. | Strong match for repeatable operational work. Keep train/dev separate from test_normal/test_challenge. [Repo](https://github.com/StonyBrookNLP/appworld/blob/main/README.md) · [Site](https://appworld.dev/) |
| **SkillsBench** | Tasks supply skill assets and verify deliverables with task-specific tests (v1.1: 87 tasks; with vs. without skills). | Direct test of reusable instructions; add an author/freeze/execute study to test workflow authoring. [Repo](https://github.com/benchflow-ai/skillsbench/blob/main/README.md) |
| **WorkflowArena** | 145 tasks across 8 domains; hidden acceptance checks judge integrated deliverables. | Strong fit for executable workflows; start with a CPU-compatible subset. [Repo](https://github.com/Einsia/WorkflowArena/blob/main/README.md) |
| **τ-bench / τ²-bench** | Stateful customer-service tools, policies, and a simulated user; grades DB state and communication. | Good for repeated service workflows; account for user-simulator cost and variance. [Repo](https://github.com/sierra-research/tau2-bench/blob/main/README.md) |
| **ToolSandbox** | Stateful tools, implicit dependencies, and an on-policy user simulator with milestone DAGs. | Useful for separating planning failures from tool-protocol errors. [Repo](https://github.com/apple-aiml-research/ToolSandbox) |
| **BFCL (v4)** | Single-turn, multi-turn, agentic, and format-sensitivity function-calling checks. | Good prerequisite for tool compatibility; less direct as a repeat-workflow measure. [Leaderboard](https://gorilla.cs.berkeley.edu/leaderboard) |
| **Terminal-Bench** | Containerized operations/coding tasks with executable verifiers (v4.1.0: 66 tasks; 63-task CPU track). | Strong stretch target for CLI/coding automation. [Releases](https://github.com/harbor-framework/terminal-bench/releases) |

## Secondary candidates

- **CRMArena-Pro:** 19 customer-service/sales/CPQ categories (requires hosted Salesforce access). [Repo](https://github.com/SalesforceAIResearch/CRMArena/blob/main/README.md)
- **TheAgentCompany:** 175 workplace tasks in Docker with persistent office services. [Repo](https://github.com/TheAgentCompany/TheAgentCompany)
- **AssistantBench:** 214 realistic web research/extraction tasks. [Project](https://assistantbench.github.io/)
- **CORE-Bench:** 270 scientific reproduction tasks (via maintained HAL harness). [HAL](https://github.com/princeton-pli/hal-harness)
- **BIRD-Interact:** 600 BI/CRUD database tasks with executable tests. [Repo](https://github.com/bird-bench/BIRD-Interact/blob/main/README.md)
- **Spider 2.0 (DBT):** Local DuckDB/DBT data-transformation projects. [Repo](https://github.com/xlang-ai/Spider2/blob/main/README.md)
- **AgentDojo:** Tool-using tasks with adversarial prompt-injection defenses. [Project](https://agentdojo.spylab.ai/)

## Related frameworks & baselines

- **Official RLM** ([paper](https://arxiv.org/abs/2512.24601), [code](https://github.com/alexzhang13/rlm)): Python REPL with programmatic LM/RLM subcalls.
- **DSPy** ([RLM](https://dspy.ai/current/diving-deeper/rlm/), [Flex](https://dspy.ai/current/diving-deeper/flex/), [DecisionTypes](https://dspy.ai/current/api/experimental/DecisionTypes/)): Typed Python modules, RLM, program-structure optimization, and experimental System One decision types.
- **JAZ** ([paper](https://arxiv.org/abs/2609.26891v3), [code](https://github.com/jaz-lang/jaz)): Language primitive (`invoke`) executing model-written Python with inputs and history as variables.
- **smolagents CodeAgent** ([repo](https://github.com/huggingface/smolagents)): Conventional Python code-agent baseline.
