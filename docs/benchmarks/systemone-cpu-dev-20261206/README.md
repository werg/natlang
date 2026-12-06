# CPU System One qualification: December 6, 2026

**The documented CPU decision path worked against real d1-2B weights.** Both the typed NatLang instant function
and the flat control returned the correct label on all 12 short, balanced synthetic development cases.
This is a compatibility and diagnostic measurement, not an independent benchmark, evidence of superiority,
or a calibration guarantee. The typed path was substantially slower and used more prompt tokens on these
small decisions.

## Measured setup

- NatLang execution revision: `09a38735360def85d1ddf3069176dc4610db8431` (clean tracked checkout, previously built Node
  package; no separate compiled-artifact hash was captured before execution). Node 22.22.0.
- [LiquidAI/d1-2B-GGUF](https://huggingface.co/LiquidAI/d1-2B-GGUF/tree/4a181094d1b6addfaa3a0956f78e7ab2aa406a0c),
  Q4_K_M, 1,099,629,888 bytes; the exact file hash was checked against the model repository.
- [Upstream llama.cpp b11960](https://github.com/ggml-org/llama.cpp/releases/tag/b11960), ARM64 CPU release,
  archive hash verified; context, batch and microbatch each 8192; parallelism 1, four inference and batch
  threads, no GPU layers, no multimodal projector. This is not the NatLang-managed fork.
- One local, loopback-only process under a 6 GiB memory-ledger admission, without reducing the shared-host
  reserve or touching unrelated training. No container or hosted model calls were used.
- Model loading to successful model-list response took 2.07 s, after download and checksum verification
  (not cold disk). The first separate two-choice health request took 0.308 s and returned the correct
  green option with a complete probability vector, 38 input tokens and zero output tokens.
- Observed peak process RSS 2.20 GiB; observed peak entire unit memory 2.47 GiB. Systemd reported about
  2.4 GiB peak, zero swap and 304.267 CPU-seconds including the download and all evaluation work.
  The service exited 0 normally. Shared-host load and cache state affect timing.

The 12 synthetic text/hypothesis pairs were authored and hashed before model dispatch. Four were entailed,
four contradicted and four not mentioned. No existing ContractNLI data, consumed confirmation group,
generated code, or author model was used. The trusted local runner read the gold-bearing fixture but passed
only the text, hypothesis, instruction and allowed options to the scoring call; the post-run grader was
separate. No agent-generated code had file access. This is not an official NLI benchmark.

All four arms use the **same genuine System One scorer**. The first is a flat system/user message pair
with complete JSON string options; the second is a typed instant function with the same substantive
instruction and options, using NatLang's normal call envelope. The other arms change only the flat
control's option order or quoting, respectively. All four run in that fixed order on every case.
No reasoning generation, retries or generative fallback are allowed. The declared ceiling was 48 quality
requests plus one health request and a 600-second unit deadline; all 49 dispatched requests completed.
All source and hypothesis strings were present in captured messages; all 49 server forwards reported
no truncation. No failures or missing cases were omitted.

## Outcomes

| Arm | Valid / selected | Correct / selected | Prompt tokens | Median score round-trip | Mean selected probability | Mean multiclass Brier |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Flat, quoted | 12/12 | 12/12 | 2,017 | 0.923 s | 0.977 | 0.0037 |
| NatLang instant | 12/12 | 12/12 | 6,481 | 3.385 s | 0.925 | 0.0213 |
| Flat, reversed | 12/12 | 12/12 | 2,017 | 0.898 s | 0.979 | 0.0028 |
| Flat, unquoted | 12/12 | 12/12 | 1,957 | 0.891 s | 0.973 | 0.0033 |

Each arm correctly classified 4/4 of each label. Each used 12 native requests and zero generated tokens.
Total quality work was 48 requests, 12,472 reported prompt tokens and zero generated tokens, excluding the
health call. Prompt counts are the service's reported input lengths, not a count of physical uncached tokens.
The minimum selected probability was 0.726 for NatLang and 0.853 for the quoted flat control.
Brier is the mean sum of squared deviations over the three classes (unscaled). Full score vectors, negative
log likelihood, confusion matrices and timing ranges are in the bundle.

The paired exact-label contrast is 0/12 additional correct decisions, with zero discordant pairs (two-sided
exact McNemar p = 1). The ordinary paired resample interval degenerates to zero on these identical outcomes
and is not evidence of equivalence or of population accuracy. The tiny, deliberately easy authored
sample does not measure error calibration: there are no incorrect predictions from which to estimate
high-confidence error rates. No calibration threshold should be set from it.

Reversing the option order changed no predictions but shifted the correct-label probability by up to
1.92 percentage points; removing JSON quotes changed no predictions but shifted it by up to 1.68 points.
NatLang's framing changed no predictions but reduced mean correct-label probability by 5.20 points
and shifted an individual case by up to 15.43 points. This is diagnostic evidence that prompt framing
affects reported scores, not a reason to reinterpret them as truth probabilities.

NatLang's ordinary typed envelope consumed **3.21 times** the reported prompt tokens of the quoted flat
control and had **3.67 times** its median score latency. The arms had equal native request counts. The
fixed order, shared machine, and different prompt lengths prevent a hardware-independent performance
claim. The captured typed context includes a host-generated tool exchange and general function/eval
instructions even though no generation is used. A focused next development experiment should compare a
minimal, complete, explicitly sealed finite-decision representation with the current generic envelope.
Do not shorten or omit user evidence, relax finite-value validation, or silently change the original
series. Evaluate on a separate, more difficult data boundary with errors in every class before using
probabilities for escalation or claiming a workflow benefit.

## Evidence and reproduction

- [Frozen experiment manifest](manifest.json), [synthetic cases](cases.json), [exact historical runner](pilot.mjs).
- [All 48 terminal cells with captured scorer requests and scores](cells.jsonl), [summary](summary.json),
  [separate health call](health.json).

The runner is a historical artifact with a fixed 48-request ceiling, not a generic production benchmark.
For a fresh reproduction, build the Node package at the frozen revision, obtain the pinned CPU engine and
GGUF and verify their manifest SHA256 values. Start the server with the parameters above and the
`cpu-decisions` alias on an unused loopback port (see the [CPU setup guide](../../GETTING_STARTED.md#a-cpu-decision-service)).
Copy the cases into a **new empty output directory**, then invoke:

```sh
NATLANG_CALL_STORE=off node /path/to/pilot.mjs /path/to/pinned/checkout /path/to/new/output http://127.0.0.1:PORT
```

The runner writes `cells.jsonl` in that directory. Never point it at the frozen output directory: it
appends cell receipts. The published gold labels are only for trusted local grading, not generated-code
worker mounts. Use the memory ledger on shared hosts and stop the benchmark service after the bounded run.
Future production comparisons require a separately frozen external task set, separately mounted gold,
resource admission, matched author/executor models and the actual external harnesses.
