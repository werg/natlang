# Unified Training Recipe (2026-12-04): Frozen-Backbone KB-Only SFT, Narrow Per-Program Delta Compilation, Targeted Backbone RL & Vision Bridge

This recipe integrates four complementary tracks so each method handles what it does best without causing cross-domain interference or mangling the RL-honed reasoning policy.

## Core Architectural Split

| Track | What Changes | What Stays Frozen | Primary Purpose | Gate / Invariant |
|---|---|---|---|---|
| **1. Broad Growing-KB SFT** | Position-addressed KB keys/values (`SparseTrainableKB`) + hindsight writer (`pplx-embed-v2-late-0.6b` + heads) + `PositionReader` | Active LFM3-1.7B Natlang backbone | Absorb domain knowledge, codebase conventions, API quirks, and teacher/student trajectories **without** overwriting the backbone's RL reasoning & stopping habits | Held-out real memory must beat **both** empty memory AND task-swapped memory **after** full index rebuild, with sparse negative hit rate (`neg_hit` low) |
| **2. Narrow Per-Program / Per-Function KB-Only SFT → Compiler Delta Reproduction** | (a) Program-scoped micro-KB slice (`scope = program_id` / `function_id`); (b) Compiler/writer head reproducing those optimized KB deltas from program source/spec | Active LFM3-1.7B Natlang backbone + global KB | Fast local specialization for a specific Natlang program or function, compiled down into a tiny per-program delta bank (or distilled adapter) with zero global interference | Compiled program deltas beat empty and cross-program swapped controls on held invocations of that program with zero drift on other programs |
| **3. Periodic Targeted Backbone RL** | LFM3-1.7B policy weights (GRPO on-policy, pinned checkout) | Global KB / Vision Bridge (re-aligned after promotion) | Improve **global** execution habits KB-only SFT cannot teach alone: budget discipline (no loops/exhaustion), strict compressed-state (Neuralese) producer→consumer bottlenecks, multi-file codebase tracing, structured extraction/triage | Strict paired `held-v3` (4 samples, DGX series) beats current promoted policy (`ops/current-policy.json`) with no unexplained regression in budget exhaustion or loop rate |
| **4. Multimodal Vision Bridge** | 25M projector + visual-presence-gated LoRA (`--visual-lora-rank 32`, ~110 MB `vision-bridge.pt`) | Promoted LFM3-1.7B Natlang backbone | Sharp document/invoice/screenshot reading in native serving | Bit-exact text invariance (`max_text_logit_diff == 0.0`), strong `real_vs_blank_ce_delta > 2.0 nats`, strong held visual CE & exact match |

---

## Track 1: Broad Growing-KB SFT (Frozen Backbone)

### Phase 1A — Deep Leak-Free Inverse-Causal Local Warmup
- Train `PositionReader` + writer heads (with low backbone LR `--writer-lr 2e-5`) on strictly future-only suffixes (`pos + 2..end`) paired with cropped prefixes (`[:pos + 1]`) over verified passing multi-turn Natlang trajectories (teacher `<think>` never supervised).
- Mandatory anti-shortcut controls:
  - Cross-document detached negative key bank (`--neg-bank-size 256`) in InfoNCE + squared-hinge margin push-down below `threshold - neg_margin`.
  - Per-anchor local wrong-value control (`--swapped-control-prob 0.25`) anchoring mismatched hidden states to the frozen empty decoder.
- **Hard Stage-1 Gate (`phase="local-warmup"`):** Evaluate on held trajectories before entering Stage 2; require `local_real_ce < local_empty_ce`, `local_real_ce < local_swapped_ce`, and clean positive-vs-negative cosine separation (`pos_cos >> threshold > neg_cos`).

### Phase 1B — Targeted Cross-Task Warmup on Linked Teacher Clusters
- Place all clusters inside a shared `natlang_teacher` scope (identical Natlang chat & tool schema format across positives and distractors so global style shifts buy zero advantage over swapped memory).
- Link every `consumer` trajectory via `knowledge_sources` strictly to same-cluster teacher sources (same program domain, codebase family, or multi-hop workflow) against different-cluster same-format distractors; keep `held` completely unlinked and task-disjoint.
- Mandatory anti-shortcut controls: `--control-every 2` (50% swapped-value control), `--empty-call-prob 0.15`, `--threshold 0.45+`, distractor key margin push-down.

### Phase 1C — Growing KB-Only SFT Seesaw Cycles (Frozen Reader & Backbone)
- Freeze both the backbone AND `PositionReader`.
- **Wake (KB-only SFT):** Optimize only the retrieved stored keys and values (`SparseTrainableKB`) against decoder cross-entropy loss across incoming verified teacher & student trajectories (4,552 Tinker chains, 302 privileged-info `bgkit` chains, plus future expert-iteration passes) with random-negative collision push-down.
- **Sleep (Writer distillation & rebuild):** Distill modified records back into the hindsight writer, rebuild the SQLite/IVF index on local NVMe, and verify held-out real memory beats **both** empty AND task-swapped memory after rebuild.
- **Scaling path:** As the KB grows past ~25K–50K records, switch from exact scan to GPU-resident clustered/IVF retrieval so per-token lookup latency stays flat.

---

## Track 2: Narrow Per-Program / Per-Function KB-Only SFT → Compiler Delta Reproduction

A fast, zero-interference local optimization loop for individual Natlang programs and functions:

1. **Scope-isolated narrow KB-only SFT:**
   - Given a target program/function and a small set of verified passing traces (e.g., 5–50 runs or teacher traces), seed a dedicated `scope = program:<id>` micro-KB from those traces on top of the frozen backbone and warmed `PositionReader`.
   - Optimize only those program-local keys and values (`SparseTrainableKB`) directly against decoder loss on dev invocations of that program (keeping backbone weights and the global KB untouched).
   - Verify on held confirmation invocations of the same program that optimized micro-KB beats both empty and cross-program swapped memory.
2. **Compiler delta reproduction:**
   - Because narrow KB-only SFT produces an explicit, compact set of optimal local `(key, value)` records (and exact target `(delta_K, delta_V, delta_h)` edits / teacher logits on the frozen backbone), the compiler can reproduce those deltas directly from the program's source, spec, and execution notes in two compatible forms:
     - **Direct compiled micro-KB:** The compiler / hindsight writer emits a tiny static key/value bank (32–256 records, ~50 KB per program) trained via key/value regression + decoder logit KL against the narrow KB-only SFT optimum. Runtime serving uses the exact same `PositionReader` with `< 0.1 ms` lookup and zero global index scan.
     - **Distilled per-program adapter (optional fast-path):** For hot programs served without `PositionReader`, self-distill `frozen_backbone + optimized_micro_KB` (exact on-distribution teacher on the same weights) into a tiny per-program LoRA/prefix-KV adapter.

---

## Track 3: Periodic Targeted Backbone RL (Global Capabilities)

Run bounded pinned GRPO rounds whenever we have material new global task supply or reward-shaping improvements:
- **Reward shaping defaults (shipped in `bccc48173`):** `--reward bounded-graded`, `--concise-pass-bonus 0.05` (50% `model_calls` + 50% `total_tokens` in mixed pass+fail groups), `--budget-exhaustion-penalty 0.10` (zeros graded credit and penalizes exhaustion/repetition in mixed groups).
- **New verified real-data task pools (shipped in `927ebe9ee`, qualified 100% with `verify.mjs`):**
  - `structured_extraction` (`cord_v2`, `sroie`): 360 verified tasks (120 extraction, 120 triage, 120 strict blind-parent Neuralese batch), 0 held overlap.
  - `real_repo_tracing` (MIT/Apache-2.0/BSD Python repos): 999 verified tasks (262 cross-file callers, 236 transitive leaf deps, 214 state mutation sites, 287 strict blind-parent Neuralese fan-in), 0 held overlap.
  - `contract_nli` (`strict_handle`): blind-parent strict handle audit tasks.
- **Promotion gate:** Strict paired `held-v3` on DGX (4 samples) against `ops/current-policy.json`.

---

## Track 4: Multimodal Vision Bridge (Zero Text Regression)

- Whenever Track 3 promotes a new LFM3-1.7B policy checkpoint, run a 20-minute visual-gated LoRA alignment (`align_projector.py --visual-lora-rank 32`, CE + online `LFM3-VL-2B` KL distillation over doc-disjoint `cord_v2`/`sroie`/`docvqa`).
- Current verified artifact on `grpo-v12-2` Step 15: `/mnt/external/vision-bridge-align-v2-lora/vision-bridge.best.pt` (`110 MB`, `held_ce = 0.488`, `receipt_total_qa = 83.3%`, synthetic invoice `+2.67` nats real-vs-blank lift, `max_text_logit_diff == 0.0` bit-exact).

---

## Execution Order (Immediate Queue)
1. **In flight on DGX:** `hindsight-posmem-v2` (Track 1A+1B+1C proof on 10 linked real Natlang teacher clusters, NVMe).
2. **Next after `hindsight-posmem-v2`:**
   - If `hindsight-posmem-v2` clears both `local-warmup` and post-rebuild cross-task `real > empty & swapped` gates → build Track 1C full-scale KB-only SFT over all 4,552 Tinker + 302 `bgkit` verified chains AND build Track 2 narrow per-program KB-only SFT → compiler micro-KB reproduction prototype in `/home/werg/hindsight-kb`.
   - In parallel / next DGX slot: Launch Track 3 budget-efficient GRPO round on our 1,359 newly verified extraction + repo-tracing + strict Neuralese bottleneck tasks to push `held-v3` past `57.8%` while cutting `budget_exhaustion`.
