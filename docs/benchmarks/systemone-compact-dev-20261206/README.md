# Compact finite-only framing diagnostic (December 6, 2026)

A new, separately bounded CPU development comparison tested a smaller task-specific representation of a typed
finite decision. It reduced reported input tokens and score latency, but made one additional semantic mistake.
**It is not a shipped runtime rendering mode or a demonstrated quality improvement.** The previous CPU
qualification and all ContractNLI results remain unchanged.

## Frozen comparison

Fifteen newly authored synthetic text/hypothesis pairs (five each entailed, contradicted and not mentioned) test
conditional rules, exceptions, disjunction, superseded information, timing and missing evidence. These are
development diagnostics, not an external benchmark or held confirmation; the labels are the author's
interpretation of the short texts and have not been independently adjudicated. In particular, the first case
contains a defeasible default ("normally"). Neither an incorrect model output nor a possible label ambiguity is
a reason to retrospectively revise the frozen dataset.

All arms share the same substantive instruction, three complete quoted JSON options, real d1-2B System One
scorer, engine and inputs. There is no generated reasoning, model authoring, generated code, fallback, or retry.
The arms are:

- **Flat:** a system instruction and complete JSON object containing the two strings.
- **Typed current:** the actual NatLang runtime, typed function, usual sealed-input envelope and real scorer.
- **Typed compact prototype:** the same runtime and finite-choice settlement, but a deliberately narrow
  benchmark-only scorer wrapper replaces the five-message opening with the original system prompt, the exact
  typed signature/instruction and complete two-string JSON argument object, and the original final choice
  question. It checks the original five-message shape and verifies both complete inputs before sending.
  It is not safe to apply this wrapper to arbitrary functions, captures, guidance, native state, tool effects,
  staged values or other types. It changes no product prompt or scorer behavior.

The three arm orders rotate by case. Every case/arm was selected before dispatch. The trusted local runner loads
the gold-bearing fixture but constructs its scorer inputs using only the two source strings and task instruction;
the offline grader evaluates gold after execution. No external agent or generated program has filesystem access.
The recorded input strings and allowed options match the source on all 45 cells, with no truncation reported.
The prototype preserves the original message captures as well as the transmitted messages.

## Results

| Arm | Valid / selected | Correct / selected | Reported prompt tokens | Median score latency | Mean multiclass Brier |
| --- | ---: | ---: | ---: | ---: | ---: |
| Flat | 15/15 | 14/15 | 2,928 | 1.083 s | 0.0939 |
| Typed current | 15/15 | 14/15 | 8,508 | 3.418 s | 0.1010 |
| Typed compact prototype | 15/15 | 13/15 | 5,043 | 1.963 s | 0.1012 |

All 45 quality requests completed, with zero generated tokens, 16,479 reported prompt tokens, and no unknown
usage attempts. A separate 38-token health forward returned the correct choice and a complete probability vector.
The prototype reduced reported prompt tokens by 40.7% and median score latency by 42.6% relative to the existing
typed envelope; it still consumed 1.72 times the flat prompt tokens. Latency is local to this run and cache/load
conditions; the reported prompt lengths are not physical uncached token work.

All arms incorrectly contradicted d01 (the holiday payment rule). Only the compact prototype additionally
contradicted d03 (a late-fee waiver does not establish a separate damage-fee waiver). The current typed and flat
arms had 14 both-correct pairs and one both-incorrect pair, with no discordance. Compact versus current had
13 both correct, one current-only correct, zero compact-only correct and one neither correct. The paired
difference was −6.67 percentage points, two-sided exact McNemar p = 1, with a descriptive 2,000-resample paired
interval [−20, 0] percentage points. Neither this small exploratory interval nor the flat/current degenerate
interval establishes equivalence, inferiority or superiority on a wider population.

Mean selected option probabilities were 0.879, 0.847 and 0.872 respectively. No wrong choice in this run
reached 0.9; none of the arms made a contradiction-class error. These small, authored examples still do not
provide errors in every class or enough high-confidence errors to validate a calibration threshold. Mean Brier
is the unscaled sum over three classes; the normalized option scores are not certified truth probabilities.

## Service and evidence custody

Execution used clean source `915380924265377f24ea556b9bc79f43d0df0c50`, Node 22.22.0, a freshly built Node
package and a pre-dispatch compiled-tree hash. The full dist-tree hash includes other existing build outputs;
it is an observed tree identity, not proof of bit-reproducible builds. The manifest also hashes the package
lock, runner, cases and launch orchestration. The exact d1-2B Q4_K_M weights and llama.cpp b11960 archive were
reverified against the previous recorded hashes; the executable hash also matched. Extracted shared libraries
were not independently rehashed. The old server was not restarted: this is a new bounded instance on a new
loopback port, using the same read-only verified model and engine files, four CPU threads, 8192 context/batch/
microbatch, parallelism one, no GPU layers, six GiB ledger admission, and a 600-second evaluation deadline
after the build. No hosted calls or training changes occurred.

Model readiness took 2.53 s after process start with existing local weights; separate health latency was 0.305 s.
Peak RSS was 2.21 GiB, observed unit peak 2.61 GiB, with about 435.9 CPU-seconds including build and evaluation.
The server exited normally, all 46 forwards completed with no reported truncation, and the unit exited 0.
The experiment used no generated-code container because all code was trusted local benchmark plumbing.

- [Manifest](manifest.json), [cases](cases.json), [exact runner](pilot.mjs)
- [All 45 terminal cells and scorer captures](cells.jsonl), [summary](summary.json), [offline grader](grade.py)
- [Health](health.json), [model readiness](ready.json), [resource receipt](resource-receipt.json),
  [shutdown](shutdown.json)

Recompute the aggregate, class errors and paired diagnostics without inference:

```sh
python3 docs/benchmarks/systemone-compact-dev-20261206/grade.py docs/benchmarks/systemone-compact-dev-20261206
```

For a new execution, build the Node package at the frozen source, verify the pinned engine/model files from
the manifest, and start a fresh service with the above bounds (see the [CPU setup guide](../../GETTING_STARTED.md#a-cpu-decision-service)).
Copy only `cases.json` into a **new empty output directory** and run the historical `pilot.mjs` as in the
[earlier qualification](../systemone-cpu-dev-20261206/README.md#evidence-and-reproduction). It takes checkout,
output directory and service root URL as its three arguments. Never append to the frozen bundle. The exact historical
launcher is preserved in the private run receipts and hashed in the manifest; the public instructions above
are the reproduction path, not standing resource authorization.

## Next step

Do not make the prototype a default: implement a real sealed finite-only renderer from the runtime's typed
values, not by stripping arbitrary messages. Preserve every instruction, data value, trust fence, type and
guidance channel, and define cache/source/rendering identity before using it. Keep native/learned prompt
distribution and other scorers explicit. Compare the candidate and flat baseline on fresh harder external
development cases. In parallel, prioritize actual context-seeded CodeAgent and DSPy RLM quality runs and
independent state-based automation grading rather than accumulating easy synthetic examples.
