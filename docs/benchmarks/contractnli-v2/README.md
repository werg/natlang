# ContractNLI text workflow: public evidence bundle

This bundle publishes a custom six-hypothesis ContractNLI workflow with a deterministic intake policy. It is not the official ContractNLI score. The [main report](../../CONTRACTNLI_V2_RESULTS.md) explains the development matrix, failed attempts, score behavior and later smoke. The [confirmation report](../../CONTRACTNLI_CONFIRMATION_RESULTS.md) gives the registered author-to-LFM comparison: two exact successes out of 104 for each primary arm, with no demonstrated positive contrast.

## Contents

| File | Scope |
| --- | --- |
| [main-v2-results.json](main-v2-results.json) | All 144 development cells: three models, six arms, eight source groups each; metrics, paired diagnostics, physical work and identities |
| [main-v2-metrics.csv](main-v2-metrics.csv) | The same 18 aggregate rows in tabular form |
| [main-v2-diagnostic.png](main-v2-diagnostic.png) and [SVG](main-v2-diagnostic.svg) | Exact document success and valid output shown separately, with eight-document denominators |
| [plot-receipt.json](plot-receipt.json) | Data, plotter and generated-image SHA256 values |
| [finite-score-diagnostic.json](finite-score-diagnostic.json) | 396 successful-cell clause judgments: allowed labels, raw likelihoods, normalized scores, token counts, correctness and receipt hashes |
| [author-confirmation-results.json](author-confirmation-results.json) | All 416 terminal confirmation cells, primary/secondary paired results, author/executor costs, failures, class confusion and provenance |
| [author-confirmation-metrics.csv](author-confirmation-metrics.csv) | Four confirmation aggregate rows |
| [Base author instruction](author-instructions/inkling-base.txt) and [trained author instruction](author-instructions/inkling-trained.txt) | Exact generic texts produced once on support and frozen before development |
| [harness-requirements.txt](harness-requirements.txt) | Frozen official Python harness dependencies, including the RLM source commit |
| [plotting-requirements.txt](plotting-requirements.txt) | Versions used to render the chart |

No raw NDA documents, generated transcripts, private endpoint/account routes, credentials or trained Inkling checkpoint URI are included. Case identifiers, labels, grades, derived statistics and cryptographic identities remain available for auditing. Complete private run receipts and hosted-model access are separate requirements for repeating the model execution itself.

The main quality series and confirmation ran at `d6906d2fffab5e2ed6bf94fc1989f91c6481c405`. The later complete-input smoke ran at `7f6e59b035b7efd5ac9ed491ae84b3993c9a399d` and is reported separately. It did not replace any v2 failure. Reporting code is later than the execution pin; its hashes are included in the exported evidence.

## Regenerate the development chart

From a repository checkout containing this bundle, create a separate Python environment. On a shared research machine, perform dependency setup and plotting through the memory-ledger workflow in the [benchmark guide](../../HARNESS_BENCHMARKS.md). No model service or private run directory is needed for plotting.

```bash
python3 -m venv .venv-results
.venv-results/bin/python -m pip install \
  -r docs/benchmarks/contractnli-v2/plotting-requirements.txt

.venv-results/bin/python scripts/benchmark_report.py plot \
  --artifact docs/benchmarks/contractnli-v2/main-v2-results.json \
  --output-dir /tmp/natlang-result-plot
```

The measured render used Matplotlib 3.10.8. The PNG and SVG show the same data. The nominal 95% Wilson intervals use eight documents per model/arm, not 48 independent clause judgments. This fixed development slice is exploratory; valid output is not task correctness.

The export command in the same script is for a holder of the complete immutable local receipts. It validates actor/gold/manifest hashes, receipt attribution and all aggregate/paired calculations, rejects incomplete matrices, and then omits private fields. It is not an API for reconstructing unavailable private artifacts.

## Recompute the registered primary statistic from public data

This standard-library calculation uses all 104 published paired groups, including failed cells. It reproduces the registered difference, exact two-sided McNemar p-value, and 2,000-resample paired interval without model calls.

```python
import json
import math
from pathlib import Path
import random
import statistics

path = Path("docs/benchmarks/contractnli-v2/author-confirmation-results.json")
data = json.loads(path.read_text())
lookup = {(row["arm"], row["id"]): int(row["grade"]["exact"])
          for row in data["cases"]}
ids = [row["id"] for row in data["source_groups"]]
pairs = [(lookup["trained-author-natlang0", key],
          lookup["trained-author-flat", key]) for key in ids]
b = sum(n == 1 and f == 0 for n, f in pairs)
c = sum(n == 0 and f == 1 for n, f in pairs)
p = (min(1.0, 2 * sum(math.comb(b + c, k)
                     for k in range(min(b, c) + 1)) / 2**(b + c))
     if b + c else 1.0)
deltas = [n - f for n, f in pairs]
rng = random.Random(20261205)
boot = sorted(statistics.mean(rng.choices(deltas, k=len(deltas)))
              for _ in range(2000))
print({
    "groups": len(pairs),
    "natlang_only": b,
    "flat_only": c,
    "difference": statistics.mean(deltas),
    "mcnemar_exact_two_sided_p": p,
    "paired_bootstrap_95": [boot[49], boot[1949]],
})
```

Expected result: 104 groups, one discordant pair in each direction, difference 0, p = 1, and interval approximately [−0.028846, +0.028846]. The primary positive-contrast criterion was not met. Secondary clause outcomes and post hoc constant-label diagnostics do not replace that primary result.

The confidence file supports recalculating mean selected scores and correctness directly from its `judgments` list. Failed-cell judgments are counted separately as missing confidence observations while remaining failures in task accuracy. The 0.9 cutoff is a descriptive after-the-run diagnostic, not a validated deployment threshold. Normalized continuation scores are not calibrated truth probabilities; token lengths alone do not identify their error cause.

## Repeat the task execution

Use the exact data hashes, source-group construction, selection order, fixed prompts, model roles, budget limits and package versions in the [development reproduction section](../../CONTRACTNLI_V2_RESULTS.md#reproduction-boundary-and-input-identity) and the [registered confirmation plan](../../../plans/GENERIC_HARNESS_CONFIRMATION_20261205.md).

The source data is the official [Stanford ContractNLI release](https://github.com/stanfordnlp/contract-nli), licensed CC-BY-4.0. Preserve its attribution. The original source build applied a local held-registry exclusion check; some registry inputs are not published. Do not silently skip that check and claim the original exclusion audit.

Stock LFM3 used snapshot `40ebe0aa6662c9d40389c2f5d565b6a2c6aebacd` in BF16 GPU serving, not CPU/GGUF. Base Inkling access was provider-managed; the trained step-300 sampler is private. Published author text permits a new fixed-instruction executor comparison without regenerating either author, but that is a new execution with its own model/backend identity and receipts.

Source-group separation is preserved within this benchmark. Prior local ContractNLI training exposure is known, and complete pretraining contamination is unknown. A single frozen instruction per author also limits conclusions about author variability. These are explicit boundaries of the evidence.
