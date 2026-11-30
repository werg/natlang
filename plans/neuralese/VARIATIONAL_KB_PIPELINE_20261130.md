# Variational Knowledge-Base & Frozen-Decoder KB-Only Training Pipeline (2026-11-30)

Owner-approved architectural shift (`2026-11-30`): stop trying to cram every coding API, repo convention, and
debugging recipe into LFM3-1.7B's limited weights. Keep the 1.7B decoder focused on **general Natlang execution,
idiomatic tool use, Decision Head routing, and Neuralese communication**, and push domain/coding know-how into a
**variational, disk-backed Knowledge Base (Hindsight KB)** trained with the decoder **frozen**.

---

## 1. Architecture: Variational KB Bottleneck (`variational_kb.py`)

Every KB memory slot is a diagonal Gaussian posterior `q(z | entry) = N(mu, sigma^2 I)` instead of a deterministic
point vector:

- **Writer (`live_kb_writer.py`):** Both `PplxWarmstartWriter` (production `pplx-embed-v2-late-0.6b` warm-started from
  `000000002`) and `LiveExperienceWriter` (CPU tests) expose `encode_experience_distribution` /
  `encode_experience_blocks_distribution` returning `(mu, log_sigma, key)` via a zero-weight FP32 `log_sigma_head`
  (bias `init_log_sigma = -2.0`, included in `fresh_parameters()` so warm-started `writer_H.pt` / `query_Q.pt` load
  strictly unchanged).
- **Training & RL exploration:** `reparameterize(mu, log_sigma, sample=True)` samples `z = mu + sigma * eps` with exact
  diagonal Gaussian `log q(z)`, plus optional `sample_stochastic_retrieval` (without-replacement Plackett-Luce top-k
  sampling with exact differentiable `log p(retrieval)`).
- **Information bottleneck (`kl_divergence`):** Exact analytical KL against either `N(0, prior_sigma^2 I)` (VIB during
  cross-peer SFT with `free_bits = 0.5` nats per slot) or the writer's prior `N(mu_0, sigma_0^2 I)` (variational EM and
  KB-only RL). Prevents adversarial out-of-distribution memory vectors and forces entries to store compact, reusable
  knowledge rather than teacher phrasing quirks.
- **Serving & Bayesian precision gating (`compiled_site.py`, `hkb_bridge.py`, `per_call_hkb.py`):** At eval/serving
  time, slots use the deterministic mean `mu` (zero sampling noise), while `precision_confidence(log_sigma) =
  1 / (1 + mean(sigma^2) / prior_sigma^2)` smoothly attenuates uncertain entries toward the learned `null_slot` before
  the `null_mass` evidence gate.
- **4-Engine Parity (`docs/ENGINE_PARITY.md`):** `PerCallNeuralHKBCompiler` compiles `[z_site, z_kb]` (with deterministic
  `mu` and precision-gated `log_sigma`) into the standard Mode-P `.nzs` header state + `xs`/GGUF release, so all four
  engines (Python native, SGLang, managed `llama-server`, in-page `wllama`) inherit precision-gated variational KB
  releases automatically.
- **Defaults & Opt-Outs:** Enabled by default on all fresh `run_t2 train` runs (`--variational-kb`, `--precision-gate`,
  `--kb-kl-beta 1e-3`, `--kb-free-bits 0.5`). Opt-outs: `--no-variational-kb`, `--no-precision-gate`. Legacy
  deterministic checkpoints (`variational_kb=False` in saved config) resume cleanly unchanged.

---

## 2. Two-Stage Frozen-Decoder Variational KB-Only Training Recipe

### Stage 1 — Cross-Peer Variational Teacher-Action SFT (Frozen Decoder, Dense Gradients)
- **Command:** `run_t2.py train --kb-only --variational-kb --kb-kl-beta 1e-3 --kb-free-bits 0.5 --em-every 16 ...`
- **Mechanism:**
  - Freezes the 1.7B decoder, `HeaderEncoder`, `AdapterReader`, and `LearnedBankBasis` (`adapter=False`, skipping
    `site_var_loss`, MAML, compositional cores, and adapter distillation). Only the KB writer (`PplxWarmstartWriter`)
    and the KB-to-decoder readout bridge (`CompiledSiteHead.kb_only_parameters()`) train.
  - Feeds cross-peer experience lessons / docs / verified teacher solutions from Task A into variational slots
    `z_kb ~ N(mu, sigma^2)` to predict **verified action/code/answer tokens** on distinct Task B (`mask_context=True`
    keeps teacher `<think>` traces as zero-weight context — zero surface-style absorption).
  - Runs alternating **variational Mode-2 EM** every `--em-every` steps: E-step optimizes `(mu, log_sigma)` per entry on
    disjoint support tasks anchored by analytical KL to the writer prior and gated by held-out query CE; M-step
    distills accepted entries back into the writer via exact forward KL `KL(q_entry || q_writer)`.

### Stage 2 — Frozen-Decoder Variational KB-Only RL (Execution Polish)
Two complementary RL primitives in `hkb_em.py` + `scripts/neuralese_data/train_kb_only_rl.py`:
1. **Pure Forward-Only Variational GRPO (`kb_forward_only_grpo_step`, `train_kb_only_rl.py`):**
   - **Zero backprop through the 1.7B decoder.** Sample `K` `(z_kb, retrieved_indices)` draws per task during fast
     serving rollouts (recording exact `old_log_q` and optional `old_ret_log_p`), score real test pass/fail (or
     `bounded-graded` reward), and update entry `(mu, log_sigma)` (and retriever keys/queries) via clipped GRPO +
     analytical KL anchor to the writer prior.
   - Accepted entry improvements are written to `ScopedExperienceKB` (`experience_variational` table, marked drifted)
     and distilled back into the writer via variational M-step `reproduction_loss`.
2. **Per-Token Action-Only On-Policy Distillation (`kb_action_distill_step`):**
   - For hard coding tasks still at `0/K` pass rate, runs on-policy student rollouts and applies dense per-token
     teacher log-ratio shaping **strictly on code/tool/answer tokens (`action_mask == 1`)** — explicitly refusing to
     score `<think>` tokens so the student keeps its own reasoning distribution.

---

## 3. Pre-Embedded `000000002` Spatial KB Reuse, Upgraded Wake-Sleep & Natlang Librarian

- **Direct Reuse of the `7.57 GB`, `1,020,503`-Record `000000002` Spatial KB:**
  - Extracted and SHA-256 verified to `/mnt/external/hindsight-kb-000000002/knowledge.sqlite` (`1,020,503` pre-embedded
    `key_dim=128` / `value_dim=256` records across `87,888` sources in scope `agentic`, with pre-built `256`-cell IVF
    index and consolidation `support` counts, `record_tasks=[]` -> zero Natlang `held-v3/v2` leakage).
  - `SeedKnowledgeBase` (`hkb_bridge.py`) reads this pre-embedded DB read-only via its IVF index and derives empirical
    Bayesian uncertainty `sigma(support) = prior_sigma / sqrt(1 + support / support_scale)` directly from consolidation
    counts.
  - `run_t2.py train --kb-only --freeze-writer --seed-kb /mnt/external/hindsight-kb-000000002/knowledge.sqlite` locks
    `000000002`'s decoder-agnostic 256-d value space and aligns LFM3's reader bridge (`CompiledSiteHead.kb_only_parameters()`)
    directly to all `1,020,503` existing spatial vectors — zero re-encoding, zero cold start.
- **Native LFM3 Writer & Query Projectors (`native_query.py`):**
  - `NativeQueryProjector` (`nqp-v12`, already distilled from `000000002` `query_Q.pt`) + mirror
    `NativeExperienceProjector` (distilled from frozen `000000002` `writer_H.pt` into `(mu, log_sigma, key)`) retire the
    separate 0.6B `pplx` encoder once distilled, keeping everything inside LFM3-1.7B's own taps.
- **Upgraded Wake-Sleep M-Step (`hkb_bridge.py`, `hkb_em.py`):**
  - Rolling `experience_views` ring buffer (up to 8 positive-lift distinct-task views per entry), changing-view &
    span-crop sampling, multi-doc `superposition_reproduction_loss`, `70/30` replay mix of converged entries, precision-
    weighted importance, convergence threshold gating, and `eval_encoder_zero_shot_generalization` on held-out drifted
    entries.
- **Natlang Librarian Composed with the Mode-P Compiler (`compiler/librarian.py`):**
  - Couples cleanly with `PerCallNeuralHKBCompiler` via the shared `000000002` variational space `Z = [z_site, z_kb, null]`:
    1. Fast index retrieves top-5 nearest neighbors; Decision Head v2 chooses `SKIP | ADD_NEW | MERGE:<i> | REPLACE:<i>`
       (bootstrapped via `build_counterfactual_librarian_example` from real held-out sibling lift).
    2. `MERGE` applies exact closed-form Bayesian product-of-Gaussians fusion (`bayesian_merge_gaussians`), automatically
       tightening `sigma` and raising precision-gate confidence as consistent evidence accumulates.
    3. Runtime chooses either pure local-context KB updates (`adapter=False`, Mode-P `.nzs` state residual only, works
       across all 4 engines) or full compiled-site + KB specialization (`adapter=True`, `.nzs` + `B·C·A` core).

---

## 4. Revised 4-Pillar Execution Sequence (DGX + Pop, `\$0.00` Cloud)

1. **Finish `t2-v12-13x-run1` diagnostic baseline (running on DGX now):** Reach Step 600–800 (or early-stop), capture
   deterministic baseline numbers & `best-compiler-state.pt`.
2. **Pillar 1 — General Natlang Backbone (`grpo-v12-2` resume, DGX + Pop `held-v3`):** Already proven `+2.15 pts` on
   full `held-v3` (`56.64% -> 58.79%`) in 5 steps. Resume from `state-step-00006` (`--slots 64`, peak RAM `< 85 GB`)
   to Steps 10–15 and evaluate on Pop `held-v3` to lock in a strong Natlang-idiom decoder (`>= 60%`).
3. **Pillar 2 — Switchable Neuralese Extraction/Compaction LoRA (`~64 MB` rank-32):** Train on
   `natlang-operator-rows-20261117-v1` with whole-graph consumer gradients targeting multi-doc `extract` (where `v12`
   lags inline text by `-0.35` to `-0.43` nats) and MCQ `compact-params`, targeting `20/20` sources beating inline.
4. **Pillar 3 — Frozen-Decoder Variational KB-Only Coding Pipeline (Direct `000000002` 1M-Record Reuse + Librarian):**
   - **Stage 1A (Reader Alignment on 1M-Record Spatial KB):** `run_t2.py train --kb-only --variational-kb --freeze-writer
     --seed-kb /mnt/external/hindsight-kb-000000002/knowledge.sqlite` on the frozen Step-10/15 backbone — aligning
     LFM3's local-context reader directly to all `1,020,503` pre-embedded spatial vectors + distilling
     `NativeExperienceProjector` from frozen `000000002` `writer_H`.
   - **Stage 1B (Counterfactual Librarian Warm-Start):** Label real `(top-5 neighbors, trajectory -> SKIP/ADD/MERGE/REPLACE)`
     edits by sibling CE lift and warm-start Decision Head v2 + `NatlangLibrarian`.
   - **Stage 2 (Wake-Sleep Variational KB-Only RL):** Run forward-only variational GRPO (`train_kb_only_rl.py`) +
     Bayesian Librarian merges during Wake, and changing-view + superposition + replay catchup during Sleep, measuring
     paired `held-v3` lift with the 1.7B decoder 100% frozen.
5. **Pillar 4 — Switchable Decision Head + 4-Engine Serving Parity:** Already proven (`v2` beats `LiquidAI/d1-2B` in 1
   pass, auto-discovered across all 4 engines); re-calibrate/distill onto the final Step-15 backbone when promoted.
