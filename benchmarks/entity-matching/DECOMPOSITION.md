# Entity Matching Benchmark (`benchmarks/entity-matching/`): Decomposition

Implements **Tier 2 §6 ("Record matching and data cleaning: WDC Products and the classic entity-matching sets")** of
`plans/BENCHMARK_SPEC.md` following NatLang-native product rules: typed natural-language decisions (`readout: decision`)
for pairwise product equivalence, paired with crisp TypeScript/Python mechanism for exact blocking, dataset I/O,
zero-leakage verification, retrieval-based runtime adaptation memory, and exact F1 / calibration / escalation scoring.

## Datasets (Cached Outside Git)

Official benchmark archives are cached under `/mnt/external/benchmarks/entity-matching/` with SHA-256 provenance and
exact split counts recorded in `/mnt/external/benchmarks/entity-matching/manifest.json`:

| Dataset | Source | Tables | Train | Valid | Test |
| --- | --- | --- | --- | --- | --- |
| `abt-buy` | DeepMatcher Textual (`abt_buy_exp_data.zip`) | 1,081 × 1,092 | 5,743 (616 pos) | 1,916 (206 pos) | 1,916 (206 pos) |
| `amazon-google` | DeepMatcher Structured (`amazon_google_exp_data.zip`) | 1,363 × 3,226 | 6,874 (699 pos) | 2,293 (234 pos) | 2,293 (234 pos) |
| `wdc-hard` | WDC Products 2022 80% corner cases (`80pair.zip`) | Pairwise corpus | `train_small`: 2,500 (500 pos) | `valid_small`: 2,500 (500 pos) | `100un_gs` (default, 100% unseen): 4,500 (500 pos); `050un_gs`: 4,500 (500 pos) |

## Policy vs. Mechanism Inventory

Every component is classified explicitly as a typed `.nl` function, a crisp helper/service, or an exact verifier/scorer:

| Component | File | Kind | Responsibility & Rationale |
| --- | --- | --- | --- |
| `same_entity.nl` | `same_entity.nl` | **Typed `.nl` function (`readout: decision`, `returns: boolean`)** | Semantic policy: judges whether two `ProductRecord` values refer to the same real-world product, given optional retrieved `ReferencePair[]` corrections and `domainNotes?: string[]`. Uses `readout: decision` so the runtime scores the finite `{true, false}` domain and exposes calibrated `P(match = true)`. |
| `types.ts` | `types.ts` | **Typed contract (TS)** | Shared data schemas (`ProductRecord`, `CandidatePair`, `ReferencePair`, `PairPrediction`, `BenchmarkReceipt`, `EscalationPoint`) consumed by both `same_entity.nl` and the crisp harness. |
| `blocking.ts` | `blocking.ts` | **Crisp mechanism (TS)** | Exact pre-filter blocker (`productPairBlock`) and full-table inverted-index blocker (`blockTables`) over normalized distinctive tokens, alphanumeric model/SKU codes, brand tokens, and character 3-grams. Eliminates obvious non-matches with zero model calls while preserving high blocking recall. |
| `datasets.ts` | `datasets.ts` | **Crisp service / I/O + verifier (TS)** | Loads DeepMatcher CSVs (`abt-buy`, `amazon-google`) and WDC Products gzipped JSONL (`wdc-hard`) from `/mnt/external/benchmarks/entity-matching/`, reads `manifest.json` hashes, and enforces `assertZeroLeakage` between adaptation train pairs and evaluation test pairs. |
| `adaptation.ts` | `adaptation.ts` | **Crisp mechanism (TS)** | Deterministic runtime adaptation memory (`CorrectionMemory`): ingests labeled corrections strictly from the official `train` split (at budgets `0, 20, 50, 100, 200`), indexes them by distinctive tokens and SKU codes, retrieves balanced top-k similar positive/negative examples (`ReferencePair[]`), extracts concise discrepancy notes (`domainNotes`), and optionally binds a `@natlang/node/adaptation` artifact. |
| `scorer.ts` & `scorer.py` | `scorer.ts`, `scorer.py` | **Crisp exact verifier / scorer (TS + Python)** | Exact F1 / Precision / Recall / TP / FP / FN / TN with canonical pair key handling (deduplication, direction-insensitive option, empty-set conventions), calibration metrics (ECE, Brier score, AUROC), blocking recall, and confidence-threshold escalation curve. Both implementations share identical mathematical definitions and are cross-checked in unit tests. |
| `run_benchmark.ts` | `run_benchmark.ts` | **Crisp CLI harness (TS)** | Orchestrates `--dataset`, `--adapt-dataset` (cross-domain transfer), `--arm frozen|adapting`, `--corrections 0,20,50,100,200`, `--endpoint` / `--model` / `--profile`, `--max-pairs`, blocking vs `--no-blocking`, concurrency, trace token/latency capture, and provenance receipt JSON emission. |

## Stage-by-Stage Algorithm

### Stage 1: Exact Blocking (Crisp, Zero Model Calls)

1. **Token normalization:** Lowercase text, extract alphanumeric tokens of length ≥ 2, strip generic catalog stop words
   (`the`, `and`, `for`, `with`, `new`, `black`, `white`, `silver`, `digital`, `pro`, `plus`, `edition`, `pack`, `set`,
   `kit`, `software`, `mac`, `win`, `dvd`, `rom`, `cd`, `gb`, `mb`, etc.).
2. **SKU / model-code extraction:** Extract alphanumeric tokens of length ≥ 3 containing both letters and digits (e.g.,
   `pslx350h`, `ezxs88w`, `hx432c16fb3`), which are high-precision product identifiers.
3. **Table-level blocking (`blockTables`, for full-table evaluation on `abt-buy` and `amazon-google`):**
   - Build inverted indexes over `tableB` name/title tokens (dropping high-document-frequency tokens above
     `maxDfFraction`, default `0.05`) and SKU codes.
   - For each `tableA` record, score candidate `tableB` records by `+5.0` per shared SKU code plus `1 / (1 + df)` per
     shared distinctive token, retaining the top `topK` (default `40`) candidates per left record.
   - Report `cartesian_pairs`, `candidate_pairs`, `reduction_ratio`, and `table_blocking_recall`.
4. **Pair-level pre-filter (`productPairBlock`, applied on benchmark splits unless `--no-blocking`):**
   - Pass immediately if left and right share any alphanumeric SKU/model code across title + description.
   - Pass if normalized title + brand/manufacturer tokens have non-empty intersection.
   - Pass if normalized descriptions share at least 2 distinctive tokens.
   - Pass if character 3-gram Jaccard similarity of normalized titles is at least `0.15`.
   - Otherwise reject with `predicted = false`, `p_true = 0.0`, `blocked = true`, and zero model calls.

### Stage 2: Typed Semantic Judgment (`same_entity.nl`, `readout: decision`)

1. Input arguments are passed as structured typed values (`left: ProductRecord`, `right: ProductRecord`, optional
   `examples?: ReferencePair[]`, optional `domainNotes?: string[]`), never interpolated into raw prompt strings.
2. Instructions spell out concrete numbered comparison rules for small models:
   - Step 1: Compare brand/manufacturer and product line.
   - Step 2: Compare model numbers, SKU codes, capacity/size/pack counts, and edition/platform variants; conflicting
     model numbers, storage capacities, bundle counts, or incompatible platforms indicate different products even when
     titles are otherwise nearly identical.
   - Step 3: Treat missing descriptions, reordered words, abbreviations, retailer phrasing, or modest price differences
     across stores as compatible when product identity matches.
   - Step 4: When labeled `examples` or `domainNotes` are provided, apply those domain-specific distinctions consistently.
   - Step 5: Return `true` if both records describe the exact same real-world product, `false` otherwise.
3. Execution calls `runtime.decide(same_entity, ...)` so the runtime scores `{true, false}` via decision readout and
   returns `p_true = P(true)`. If the configured endpoint declines decision scoring (e.g., an OpenAI-compatible proxy
   without `prompt_logprobs`), the harness falls back transparently to `same_entity(...)` (`decisionGeneration: 'json'`),
   marks `scored = false` on the prediction, and records `scored_pairs` in the receipt so unscored runs are never
   mistaken for calibrated decision-head probabilities.

### Stage 3: Frozen vs. Runtime-Adapting Stream Loop & Cross-Domain Transfer

1. **Zero train/test leakage invariant (`assertZeroLeakage`):**
   - Before any adaptation or evaluation begins, compute canonical pair keys (ordered `A:left#B:right` for bipartite
     two-table datasets, unordered `min(l, r)#max(l, r)` for single-namespace symmetric corpora like WDC) and
     normalized title-pair signatures for all selected training corrections and all evaluation test pairs.
   - Fail loudly with an invariant error if any overlap is detected.
   - Adaptation NEVER reads `valid` or `test` labels (test labels remain exclusively with the crisp scorer).
2. **Frozen arm (`--arm frozen`):**
   - Runs `same_entity(left, right)` with zero corrections (`examples = undefined`, `domainNotes = undefined`) on the
     evaluation split.
3. **Adapting arm (`--arm adapting --corrections 0,20,50,100,200`):**
   - Draws a deterministic seeded prefix of `k` labeled pairs from the official `train` split of `--adapt-dataset`
     (defaulting to `--dataset`, or another dataset such as `abt-buy` -> `amazon-google` for the cross-domain transfer
     check).
   - At `k = 0`, matches the frozen baseline exactly.
   - For each `k > 0`, indexes the `k` labeled training corrections into `CorrectionMemory` (crisp token + SKU index) and
     derives compact `domainNotes` summarizing observed hard-negative distinctions (e.g., same brand with differing SKU
     codes, same base title with differing version/capacity/pack-count tokens).
   - Evaluates the frozen evaluation test split by retrieving up to `topKExamples` (default 4, balanced up to 2 matches +
     2 non-matches) lexically closest training corrections per candidate pair and passing them to `same_entity.nl`.
   - Reports a complete learning curve across all requested correction counts `k` in one provenance receipt.
4. **Cross-domain transfer (`--adapt-dataset abt-buy --dataset amazon-google`):**
   - Populates `CorrectionMemory` exclusively from `--adapt-dataset`'s official `train` split and evaluates on
     `--dataset`'s official `test` split, directly measuring cross-domain transfer vs. in-domain adaptation.

### Stage 4: Exact Scoring, Calibration & Escalation Curve (Crisp)

1. **Classification metrics (at threshold `0.5`, plus optional optimal-F1 diagnostic):**
   - `TP`, `FP`, `FN`, `TN`, `precision`, `recall`, `f1`, `accuracy`.
   - Explicit edge-case rules:
     - Duplicate predicted pairs are deduplicated (keeping the last or highest-confidence entry as configured, default
       deterministic canonical pair deduplication with explicit duplicate count reported).
     - Swapped pair IDs `(r, l)` vs `(l, r)` are handled explicitly according to ordered vs. unordered pair policy
       (ordered `(left_id, right_id)` for bipartite `tableA × tableB` splits; unordered `{id_left, id_right}` option for
       symmetric corpora like WDC).
     - Empty predictions: `precision = 0`, `recall = 0`, `f1 = 0` when gold has positives; `precision = 1`, `recall = 1`,
       `f1 = 1` when both gold and predictions are empty.
2. **Decision calibration metrics:**
   - **ECE** (10 uniform bins over `[0, 1]`): $\sum_{b=1}^{10} \frac{n_b}{N} |\text{acc}(b) - \text{conf}(b)|$, using
     predicted probability `p_true` against binary label `y ∈ {0, 1}` (standard binary calibration) or confidence
     `max(p_true, 1 - p_true)` against correctness `1[pred == y]` — we report `ece` (positive-class reliability ECE on
     `p_true`) and `confidence_ece` (top-class confidence ECE), plus **Brier score** $\frac{1}{N}\sum (p_i - y_i)^2$ and
     exact **AUROC** (Mann-Whitney rank statistic with exact tie handling).
3. **Confidence-threshold escalation curve:**
   - For thresholds $\tau \in \{0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90, 0.95\}$:
     - Pairs with confidence $\max(p_i, 1 - p_i) \ge \tau$ (plus blocked pairs at confidence `1.0`) are handled locally.
     - Pairs in the uncertain band $(1 - \tau, \tau)$ are escalated.
     - Reports `coverage`, `escalation_rate`, `local_f1`, `local_accuracy`, and `oracle_hybrid_f1` (F1 if escalated pairs
       are resolved accurately by a frontier model or human reviewer).
4. **Provenance receipt JSON:**
   - Records `schema`, `timestamp_utc`, `git_commit`, `git_dirty`, `program_sha256`, `dataset`, `adapt_dataset`,
     `dataset_manifest_sha256`, `split`, `arm`, `model`, `endpoint`, `decision_scoring_used`, `blocking_enabled`,
     `blocking_stats`, per-correction-count metrics (`f1`, `precision`, `recall`, `tp`, `fp`, `fn`, `tn`, `ece`,
     `brier`, `auroc`, `escalation_curve`, `calls`, `blocked_pairs`, `input_tokens`, `output_tokens`, `cost_per_1k_pairs`,
     `p50_latency_ms`, `p95_latency_ms`, `failures_by_category`), and per-pair audit records (optional `--save-predictions`).
