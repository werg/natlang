# Plans and historical records

This directory contains proposals, design decisions, experiment notes, incident investigations and handovers from
several stages of Natlang. A document's date and status matter: a plan can preserve useful evidence without being
the current setup or operating instruction. Literal machine labels, paths, commit hashes and measured results in
old records describe their original runs and must not be rewritten as if those runs occurred elsewhere.

## Start with the current task

| Task | Starting point |
| --- | --- |
| Install or develop Natlang | [Development setup](../DEV_SETUP.md) and [local configuration](../docs/LOCAL_CONFIGURATION.md) |
| Work on the language or runtime | [Repository instructions](../AGENTS.md), [language specification](../spec/SPEC.md), and the relevant source/tests |
| Operate training or research services | [Research operations](../docs/RESEARCH_OPERATIONS.md), the actual launch record, and the data registry |
| Design training for decisions that depend on evidence | [Cognitive training proposal and Greyvale diagnostics](neuralese/COGNITIVE_TRAINING_SPEC.md) |
| Acquire real workflows and repeat execution feeds | [AI-as-function co-evolution plan](AI_AS_FUNCTION_COEVOLUTION_PLAN.md), [data acquisition & reward rubrics](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md), and [use-case & catalog sourcing](AI_AS_FUNCTION_USE_CASE_MINING.md) |
| Build living domain-expert superagent codebases & general agentic RL | [Living professional NatLang agents plan](LIVING_DOMAIN_AGENTS_PLAN.md) and [task sources grab-bag](LIVING_DOMAIN_AGENTS_SOURCES.md) |
| Prototype revisable-actor games (separate from training feeds) | [Games and simulations with revisable actors](AI_AS_FUNCTION_GAMES_AND_SIMULATIONS.md) |
| Understand research decisions | Latest dated entries in [Neuralese decisions](neuralese/DECISIONS.md), followed by their cited evidence |
| Understand earlier Neuralese scope | [Original Neuralese programme proposal](neuralese/README.md), read as a dated proposal |
| Find previous defects and measurements | [Engineering findings](neuralese/ENGINEERING_FINDINGS.md) and the associated run receipts |
| Build a game about teaching machines to invent | [Republic of Tiny Machines](REPUBLIC_OF_TINY_MACHINES_SPEC.md) |
| Plan showcases or external benchmarks | [Showcase portfolio](SHOWCASE_PORTFOLIO_SPEC.md) and [benchmark spec](BENCHMARK_SPEC.md) |

## Maintain the distinction

State whether a new plan is proposed, active, completed or superseded and link to its replacement when that changes.
Do not infer that an old handover names a currently running job. Confirm live state from the configured deployment
before operating anything. Keep run manifests, checkpoint provenance and measurement records intact; update current
setup and navigation documents instead of mass-editing historical evidence.
