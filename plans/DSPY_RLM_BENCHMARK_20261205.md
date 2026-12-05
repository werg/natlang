# DSPy RLM comparison adapter — 2026-12-05

## Scope and evidence

Add the actual released DSPy 3.5.0 RLM as an unoptimized typed recursive baseline.
No live model calls or optimizer run are authorized by this implementation step.
Existing benchmark pins, dependencies, models, scoring, gold files and measured
results stay unchanged. A future live comparison needs its own declared series.

The task is naturally a typed natural-language function from the supplied NDA and
public policy to six finite verdicts and a disposition. NatLang expresses that
function with its own callables. A comparison must execute DSPy's own typed
Signature, RLM action loop, interpreter, recursive calls and SUBMIT validation.
The Python here is exact adapter/configuration/transport and grading plumbing;
it must not replace either framework's reasoning policy with a handwritten loop.

Primary references, checked against the released source:

- [DSPy RLM design](https://dspy.ai/current/diving-deeper/rlm/).
- [Official LocalInterpreter](https://dspy.ai/current/api/tools/LocalInterpreter/).
- [DSPy 3.5.0 release](https://github.com/stanfordnlp/dspy/releases/tag/3.5.0).
- [PyPI distribution metadata](https://pypi.org/pypi/dspy/3.5.0/json).
- [DecisionTypes](https://dspy.ai/current/api/experimental/DecisionTypes/).

The release tag points at `4e9db7a83e71e4c36315a2402ae7ffd0c6493404`.
Its pyproject still carries the prior version before publishing-time stamping.
Use the actual `dspy-3.5.0-py3-none-any.whl`, SHA-256
`4e7b7eb62058b614f8debcbd907aa4252b539fccd555b077068b050141ab6fdd`,
not an install of that tag archive mislabeled as distribution 3.5.0. Freeze all
resolved transitive dependencies and the existing Python image identity separately.

## Shared mechanism inventory

| Mechanism | Consumers and change |
|---|---|
| Harness dispatch and solver result | `scripts/benchmark_harnesses.py`: add `dspy-rlm`; reuse task_text, make_tools, parse_prediction, deadline, model_transport and HarnessInvocationError. Existing arms and instruction-file behavior remain intact. |
| Comparison admission, manifests and Docker assembly | `scripts/benchmark_compare.py`: add the harness name and an optional per-harness dependency directory; declare and check its receipts and runtime mount identity. Reuse HostRelay, active-case admission, graph budgets and failure counting. |
| Real decision evidence | The existing score_choices helper and backend `/natlang/score` route are unchanged. DSPy gets that same optional tool, not generated probability claims. |
| Framework execution | Official `dspy.RLM`, default XMLAdapter, official `LocalInterpreter`, one configured LM for root and recursive calls. No custom RLM or interpreter implementation. |
| Package isolation | A new dependency directory outside Git, distinct from every active pin and existing dependency set. The container uses the already pinned Python image. |
| Verification | `tests/test_benchmark_dspy.py`: actual released framework in a network-none worker with deterministic mock model responses; no inference. |
| Engine parity | No serving request field, score algebra, tokenizer, cache or engine implementation changes. Managed llama, browser wllama, Python native and SGLang retain their current protocols. The added client consumes existing case-bound chat and optional score routes. |

Read AGENTS, RESEARCH_OPERATIONS, ENGINE_PARITY and the engineering findings on
fixed scoring series, held-data separation and timeout denominators before edits.

## Adapter contract

The signature has one complete public task input and typed nda_id, verdicts and
disposition outputs. DSPy's ordinary RLM loop owns code generation, REPL state,
recursive model calls, typed submission and its extract fallback. The host still
requires the exact six labels and final result shape. The actor never receives gold.

Use the released LM15 engine with `model_type="chat"` because DSPy 3.5 otherwise
selects OpenAI Responses, outside the existing relay contract. Disable response
caching and transport retries and retain the experiment's fixed temperature and
output cap. The default XMLAdapter is part of the baseline identity. All root,
sub-agent and extract requests pass through the same case-bound relay and the
backend's shared physical request/token admission. The sub-call ceiling is explicit;
it is not a replacement for the total graph budget.

LocalInterpreter launches the current Python with `-I`, so it cannot see a
PYTHONPATH-only dependency directory. A prepared runtime receipt records the pinned
image's actual purelib path and Python identity. Mount the separate dependencies at
that purelib path, read-only, and validate the receipt and installed bytes inside
the worker before importing the framework. This leaves the official interpreter
unchanged and makes its generated DSPy sub-agents work offline. The Docker network,
filesystem, process and private Unix relay boundary remains the security boundary.
No credentials, host dataset tree or gold directory are mounted.

The optional real score tool is a common-access ablation. DSPy's experimental
DecisionTypes uses real probability evidence with its System One/Jev backend, but
its generative route asks the LM to emit evidence-shaped values. Do not equate that
route with measured continuation scores or introduce it under this arm's label.
DSPy also explicitly rejects DecisionTypes as RLM outputs because SUBMIT bypasses
their evidence decoder; a future native System One comparison should use Predict.

## Verification and future optimization

The focused fixture must exercise real typed SUBMIT, llm_query and a generated
DSPy predictor from the isolated child, the optional score tool, extract fallback,
partial official trace retention after HTTP failure, invalid output, admission
limits and denial of foreign network/case routes. Dependency verification must
catch wrong version, Python/mount mismatch or changed installed bytes.

This arm is named unoptimized DSPy RLM. An actual compiled comparison is a separate
step: run the official GEPA.compile on disjoint authoring/development source groups,
use the shared host metric, meter reflection and student rollouts, freeze saved
predictor state, then evaluate held-out inputs. GEPA.max_metric_calls counts program
evaluations, not every physical model request. No optimization or live inference is
part of the current preparation.

## Configuration

The existing default dependency directory still serves prior harnesses. A separate
bundle can be selected for DSPy without upgrading those installations:

```json
{
  "harness_dependencies": {"dspy-rlm": "/path/to/frozen-dspy-dependencies"},
  "arms": [
    {"id": "dspy-rlm", "harness": "dspy-rlm", "decision_access": false},
    {"id": "dspy-rlm-scored", "harness": "dspy-rlm", "decision_access": true}
  ]
}
```

This is a fragment of the existing comparison configuration. Each DSPy arm may
set `max_subcalls`; when omitted it is recorded as the shared physical request
allowance. It cannot exceed that allowance. The experiment's max_steps, output,
wall, request and total graph limits retain their existing roles.

The extra bundle contains `install-report.json`, `frozen-requirements.txt`,
`python-image.json`, `site-packages/` and `python-runtime.json`. The runtime schema
`natlang.benchmark-python-runtime/1` records image_id, python_version,
implementation, machine, purelib, package versions and every installed file's
relative path and SHA-256. Prepare it in the pinned image with no inference. The
coordinator records each dependency bundle's hashes and mount, rechecks receipts
before cells, and passes its runtime receipt to the worker. The worker rejects
Python/mount or installed-file mismatches before importing DSPy or requesting a
model. Unprepared DSPy workers fail with recovery guidance to supply that receipt.

## Results

The isolated preparation unit `natlang-dspy-dependencies-20261205` finished with
exit 0 under a 2 GiB low-priority ledger allocation. It installed the exact PyPI
3.5.0 wheel and froze 26 packages, 1,007 files and 24,069,446 installed bytes in a
new read-only directory. The actual existing image reports Python 3.12.16 and
purelib `/usr/local/lib/python3.12/site-packages`. No prior dependency directory or
benchmark pin was changed.

`natlang-dspy-fixture-20261205` finished with exit 0: **11 tests passed in 12.37 s**.
Those include five deterministic actual-framework Docker cases, plus runtime,
installed-byte and per-harness manifest checks. The actual package executed typed
SUBMIT, llm_query and a generated dspy.Predict in the official isolated child;
used the same real-score HTTP tool contract; retained provider-failure traces;
counted failed/incomplete results and extract requests; respected the case request
admission; and could not reach external or foreign-case routes.

`natlang-dspy-legacy-20261205` finished with exit 0: **1 test passed in 1.65 s**
(11 unrelated tests deselected). It executes the prior direct OpenAI worker using
the unchanged default dependency set and `/deps` mount through the new coordinator.
There are **12 distinct passing checks** across the two focused units. Both use a
2 GiB low-priority ledger allocation. The mock backend performed no inference.
`git diff --check` passes. The root agent owns the combined push gate and commit.

No live DSPy quality run, GEPA optimization, timing comparison with real models,
or superiority claim is made. The adapter is ready for a separately declared
comparison using the frozen model roles and held-data protocol.
