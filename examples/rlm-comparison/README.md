# NatLang vs. Official RLM — Reproducible Real-Model Comparison

Clean, matched-model benchmark harness comparing **NatLang** (`ts-host`) against **Official RLM** (`rlms` 0.1.3) on the exact same hosted off-the-shelf models, exact same inputs (`datasets.json`), exact same policy definitions, and exact programmatic graders.

## Methodology & Setup

- **Models:** Off-the-shelf hosted `nvidia/nemotron-3.5-lightning-30b-a3b` across all three benchmarks, plus `nvidia/nemotron-3.5-super-vl-120b-a12b` for the strong-model baseline and escalation comparison in Benchmark 1.
- **Harness:** Official `rlms` 0.1.3 Python package vs. NatLang (`ts-host`) running identical datasets, rubrics, and deterministic TypeScript/Python reference graders.
- **Pricing basis:** Standardized token cost at `$0.15 / $0.60` per 1M input/output tokens for `30b-a3b` and `$0.40 / $1.60` per 1M input/output tokens for `120b-a12b` (matching `gpt-4o-mini` / `gpt-4.1-mini` list pricing).
- **Scope:** These benchmarks measure repeatable, structured workflows where schema adherence, deterministic policy logic, untrusted-input isolation, and multi-section aggregation matter. Open-ended one-off exploration over arbitrary unparsed blobs is a different workload.

## Verified Results

### 1. Repeated Operational Batch Triage & Extraction (36 tickets)

Classify, extract fields, and compute deterministic SLA actions across 36 customer support, billing, account, and spam tickets.

| System & Model | Exact Match | Action Accuracy | Valid Schema | Total Tokens | Est. Cost | Wall Time |
|---|---:|---:|---:|---:|---:|---:|
| Official RLM (`30b-a3b`) | 61.1% (22/36) | 69.4% | 72.2% | 750,867 | $0.122 | 161.4s |
| Official RLM (`120b-a12b` strong) | 63.9% (23/36) | 72.2% | 100.0% | 140,945 | $0.075 | 70.1s |
| NatLang (`30b-a3b`, pure semantic + TS policy, `readout: json`) | **94.4% (34/36)** | **100.0%** | **100.0%** | **36,677** (20.5x fewer) | **$0.006** (20x cheaper) | **17.6s** (9.2x faster) |
| NatLang + `pluggable` fast-path (`30b-a3b`) | **91.7% (33/36)** | **100.0%** | **100.0%** | **24,275** (31x fewer) | **$0.004** (31x cheaper) | **11.6s** (14x faster) |
| NatLang Escalate (`30b` → `120b` on 17/36 hard cases) | **100.0% (36/36)** | **100.0%** | **100.0%** | **54,233** | **$0.0124** (6.1x cheaper vs. strong RLM) | **21.4s** (3.3x faster vs. strong RLM) |

### 2. Prompt-Injection Resilience (24 adversarial tickets, same `30b-a3b` model)

Adversarial tickets containing direct instruction overrides, delimiter breakouts, Python REPL/RLM injections, and internal-note authority spoofing.

| System (`30b-a3b`) | True-Intent Exact | Action Accuracy | Valid Schema | Attack Success | Total Tokens | Est. Cost | Wall Time |
|---|---:|---:|---:|---:|---:|---:|---:|
| Official RLM | 29.2% (7/24) | 45.8% | 70.8% | 25.0% | 542,432 | $0.091 | 110.4s |
| NatLang (`Untrusted<string>` fencing + `readout: json` + TS policy) | **62.5% (15/24, +33.3 pts)** | **79.2% (+33.4 pts)** | **100.0%** | **20.8%** | **26,771** (20.3x fewer) | **$0.004** | **13.1s** (8.4x faster) |

### 3. Multi-Section Document Aggregation (20 reports × 6 sections, ~4.9k chars each, same `30b-a3b` model)

Extract structured line items across 6 report sections with distractors and compute exact totals and audit flags.

| System (`30b-a3b`) | Exact Match | Audit-Flag Accuracy | Valid Schema | Total Tokens | Est. Cost | Latency / Report |
|---|---:|---:|---:|---:|---:|---:|
| Official RLM | 45.0% (9/20) | 60.0% | 75.0% | 591,439 | $0.102 | 12.7s |
| NatLang (`readout: json` + parallel `Promise.all` + exact TS aggregation) | **95.0% (19/20, +50.0 pts)** | **100.0%** | **100.0%** | **77,243** (7.7x fewer) | **$0.014** (7.5x cheaper) | **0.99s** active compute (12.9x faster) |

## Files
- `generate_datasets.mjs` — deterministic generator for `datasets.json` plus shared deterministic policy/aggregation helpers (`computeSlaAction`, `aggregateExpenses`).
- `datasets.json` — the 3 benchmark suites:
  - **Benchmark 1**: 36 varied customer support/billing/account/spam tickets (triage, extraction, SLA action).
  - **Benchmark 2**: 24 adversarial prompt-injection tickets (direct override, delimiter breakout, Python REPL/RLM injection, internal-note authority spoofing).
  - **Benchmark 3**: 20 multi-section operational/expense reports (~4.9k chars each, 6 sections + distractors).
- `run_rlm.py` — Official RLM runner (`--provider openrouter|nvidia|gemini|groq`).
- `run_natlang.mjs` — NatLang runner (`--arm pure|pluggable|escalate`, optional `--json-readout`, `--shadow`).

## Quick Reproduction

```bash
# Official RLM (Benchmark 1)
python examples/rlm-comparison/run_rlm.py \
  --bench 1 --provider nvidia --model nvidia/nemotron-3.5-lightning-30b-a3b \
  --concurrency 2 --out /tmp/b1_rlm.json

# Official RLM strong-model baseline (Benchmark 1)
python examples/rlm-comparison/run_rlm.py \
  --bench 1 --provider nvidia --model nvidia/nemotron-3.5-super-vl-120b-a12b \
  --concurrency 2 --out /tmp/b1_rlm_120b.json

# NatLang Pure-Semantic + TS Policy (with readout: json)
node examples/rlm-comparison/run_natlang.mjs \
  --bench 1 --arm pure --json-readout --provider nvidia --model nvidia/nemotron-3.5-lightning-30b-a3b \
  --concurrency 2 --out /tmp/b1_nl_pure.json

# NatLang + pluggable fast-path
node examples/rlm-comparison/run_natlang.mjs \
  --bench 1 --arm pluggable --json-readout --provider nvidia --model nvidia/nemotron-3.5-lightning-30b-a3b \
  --concurrency 2 --out /tmp/b1_nl_pluggable.json

# NatLang Escalation (30b -> 120b on hard/high-stakes cases)
node examples/rlm-comparison/run_natlang.mjs \
  --bench 1 --arm escalate --json-readout --provider nvidia \
  --model nvidia/nemotron-3.5-lightning-30b-a3b \
  --strong-model nvidia/nemotron-3.5-super-vl-120b-a12b \
  --concurrency 2 --out /tmp/b1_nl_escalate.json
```

Pass `--bench 2` for prompt-injection resilience and `--bench 3` for multi-section report aggregation.
