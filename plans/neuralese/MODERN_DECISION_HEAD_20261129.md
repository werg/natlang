# Modern System-1 Decision Head for Natlang (4-Engine Parity & Maximum Speed)

Date: 2026-11-29  
Owner mandate: Add a modern System-1 decision head to our LFM3-1.7B backbone (informed by TypeSafe **Jev / OpenJev**, Liquid **LFM2-D1 / LFM3-D1**, IBM **Granite-Switch**, **KEV**, **RL with Confidence Margin**, and **Conformal Risk Control**), targeting **maximum speed**, **calibrated confidence/margin routing**, and **full parity across all 4 Natlang inference engines** (`Python native`, `SGLang actor`, `managed llama-server`, `in-page wllama`).

---

## 1. Why Upgrade Natlang's Decision Path?

Today, a Natlang `readout: decision` / `readout: instant` call over $K$ finite options (`boolean`, string/number union, or finite JSON record) has four bottlenecks:

1. **Multi-pass scoring ($K$ to $2K$ forwards per decision):** Each option is scored as a separate multi-token JSON continuation (e.g., `{"route":"billing","urgent":true}`). With `split_tokenization` enabled, SGLang issues up to $2K$ separate requests and `llama-server`/`wllama` checkpoints the prompt and decodes $K$–$2K$ slots.
2. **Tokenization & framing artifacts:** Multi-token JSON options suffer from BPE boundary splits (`"sp`,`am"` vs `"`,`spam`,`"`) and require `autoFramedScores` (`2 + 2K` items) on stock models.
3. **Uncalibrated plain cross-entropy training:** `common/decision_objective.py` and `exp0_sft.py::decision_backward` optimize plain `logLoss` with no margin separation against hard distractors, no calibration penalty against confident mistakes, and no option-order shuffling.
4. **Raw top-1 fast-path gating:** `ts-host`'s `compiledDecision` fast path currently gates only on `maxProb >= fastThreshold` (raw probability, no margin `p1 - p2`, no conformal error-bound calibration, and still runs multi-pass continuation scoring).

---

## 2. Design: Dual-Mode Causal System-1 Decision Head

We keep a **single dual-mode LFM3-1.7B model (`["text", "decisions"]`)** with causal attention intact (preserving full KV/conv prefix caching across calls and full tool-calling/reasoning capability, unlike non-causal encoder-only models such as `LFM3-D1` / `Laya` / `Clef`).

### 2.1 Single-Token Label-Head Readout (1 Forward Pass for ALL $K$ Options)
- **Label alphabet:** Single-token codes `A..Z`, then single-token `AA..ZZ` (up to 255 options, matching `llama.cpp`'s `OPENJEV`/`GRANITE_SWITCH`/`PPLX_DECIDER` convention, verified single-token in LFM3's vocabulary).
- **Prompt frame (`decisionReply: 'label'`):** Presents the call state, instructions, and labeled options (`A: "billing"\nB: "refund"\n...`), asking for the single label token.
- **Zero generated tokens, 1 forward pass:** Because every option continuation is **1 token**, ALL 4 engines read all $K$ option log-probabilities from the **single logit vector at the last prompt token**:
  - **Python native (`serve/native_learning.py`):** Prefill prompt once → single vectorized `stable_softmax.token_logprobs` over all unique 1-token option IDs (**0 extra `_native_forward` calls**).
  - **SGLang actor (`serve/sglang_actor.py`):** **1** `_sglang_generate` request with `max_new_tokens=1, return_logprob=True, token_ids_logprob=unique_tokens` (already built into `sglang-natlang`'s `io_struct.py` / `detokenizer_manager.py`!) → read all $K$ logprobs from `meta_info.output_token_ids_logprobs[0]` (**1 request instead of $K$–$2K$**; opt-out `NATLANG_SGLANG_SINGLE_PASS_SCORE=0`).
  - **Managed `llama-server` & In-page `wllama` (`llama.cpp-neuralese/tools/server/server-context.cpp`):** Add a single-pass fast path in `/v1/natlang/score`: when all continuations of an item have length 1 after `n_score_from`, evaluate the shared prompt once in **1 slot** and read all $K$ token log-probabilities directly from `llama_get_logits_ith` (**1 slot, 1 prefill, 0 checkpoints, 0 continuation decodes**). Because `wllama` compiles the exact same `server-context.cpp`, both engines get parity together.
- **Order-bias elimination:**
  - Training randomly permutes option labels on every example.
  - Inference supports optional `orderSymmetric: true` (forward + reversed option order averaged, sharing the entire state KV prefix — identical to `llama.cpp/tools/server/server-decision.cpp`).

### 2.2 Switchable "Granite-Switch" Decision Adapter (Isolated From Chat/Tool Weights)
- Rather than distorting the base LFM3 chat/tool-calling weights with aggressive margin losses, the Decision Head is packaged as a **switchable low-rank Decision LoRA** (rank 16–32) + a lightweight JSON calibration sidecar (`decision_head.json`: bucketed temperatures $T_2, T_{3..5}, T_{6..10}, T_{11+}$, conformal margin threshold, and optional per-label risk floors).
- **4-engine parity out of the box:** Every engine ALREADY serves per-request LoRA adapters with measured parity (`docs/ENGINE_PARITY.md` § "Tuned adapters (LoRA) on LFM3"):
  - Python native (`native_adapters.run_native`),
  - SGLang actor (resident CUDA-graph slots `custom_params.natlang_adapter`, verified 2026-11-28 at 142 tok/s with 0 crashes),
  - Managed `llama-server` (`--lora-per-sequence`),
  - In-page `wllama` (per-request `lora`).
- When a call runs `readout: decision` or `readout: instant`, `ts-host` attaches the Decision Head adapter for the System-1 pass and drops it if the call escalates to System-2 reasoning!

### 2.3 Margin-Calibrated Training Objective (SFT + Dedicated Decision Head Trainer)
In `training/neuralese/natlang_neuralese/common/decision_objective.py`:
$$\mathcal{L}(z, q) = \text{CE}(z, q) + \lambda_{\text{margin}} \cdot \max\!\Big(0,\; m_0 - \big(z_{y^*} - \max_{j \neq y^*} z_j\big)\Big) + \lambda_{\text{brier}} \cdot \sum_{i=1}^{K} \big(\text{softmax}(z)_i - q_i\big)^2$$

- **Cross-Entropy ($\text{CE}$):** Standard proper log-loss over option scores.
- **Hinge Logit Margin ($\lambda_{\text{margin}} = 0.25, m_0 = 2.0$ nats):** Widens the gap between the true choice and the hardest runner-up; applies strong non-saturating gradients to confident wrong answers (inspired by fall-2026 confidence-margin / RLCM work).
- **Brier Calibration Penalty ($\lambda_{\text{brier}} = 0.10$):** Prevents logit blow-up and keeps output probabilities well-calibrated for conformal fast-path routing.
- **Single-pass training speedup in `exp0_sft.py::decision_backward`:** When a decision's options are all 1-token continuations (no reasoning span inside alternatives), evaluate the prompt **once** instead of $K$ duplicate packed documents — giving up to $K\times$ faster decision SFT!
- **Dedicated trainer (`scripts/neuralese_data/train_decision_head.py`):**
  1. Converts verified decision rows into randomly permuted single-token label prompts.
  2. Trains a switchable Decision LoRA on LFM3 with the margin + Brier objective.
  3. Fits bucketed temperatures ($T_K$) by NLL minimization on a held-out calibration split.
  4. Computes the **split-conformal margin threshold** $\hat{\tau}(\alpha)$ (smallest margin $p_{(1)} - p_{(2)}$ guaranteeing empirical fast-path error $\le \alpha$, e.g. $\alpha = 0.02$).
  5. Exports all 4 engine artifacts (`.nnt`, HF/SGLang LoRA, GGUF LoRA, `decision_head.json`).

### 2.4 Conformal System-1 → System-2 Routing (`ts-host`)
Extend `compiledDecision` in `ts-host/src/native/agent.ts` and `ts-host/src/runtime/runtime.ts`:
- New optional fields (100% backwards-compatible):
  - `mode?: 'continuation' | 'label'` (default `'continuation'`; `'label'` activates the 1-pass single-token label frame),
  - `adapter?: string` (optional Granite-Switch Decision LoRA cell ID applied only to the System-1 pass),
  - `marginThreshold?: number` (conformal minimum probability margin $p_{(1)} - p_{(2)}$),
  - `logitMarginThreshold?: number` (optional minimum calibrated logit margin $(z_{(1)} - z_{(2)}) / T$),
  - `temperaturesByOptions?: Readonly<Record<string, number>>` (bucketed temperature lookup: `"2"`, `"3_5"`, `"6_10"`, `"11"`),
  - `orderSymmetric?: boolean` (average forward + reversed option labels).
- Routing rule:
  - Fast-settle (System 1) iff `!riskTripped && maxProb >= fastThreshold && probMargin >= (marginThreshold ?? 0) && logitMargin >= (logitMarginThreshold ?? -Infinity)`.
  - Otherwise escalate seamlessly to System-2 reasoned readout (preserving prompt prefix cache) and trace `fast_path_escalated`, `prob_margin`, `logit_margin`, `confidence`.

---

## 3. Component Inventory & Parity Scope (`AGENTS.md` Checklist)

| Component | Path | Status / Scope |
|---|---|---|
| Python native engine | `training/neuralese/natlang_neuralese/serve/native_learning.py` | **Phase 1 (now):** 1-pass vectorized scoring for all 1-token continuations (`_score_rendered`). |
| SGLang actor | `training/neuralese/natlang_neuralese/serve/sglang_actor.py` | **Phase 1 (now):** 1-request `token_ids_logprob` scoring for all 1-token continuations (`NATLANG_SGLANG_SINGLE_PASS_SCORE=0` opt-out). |
| Shared loss & SFT learner | `common/decision_objective.py`, `scripts/neuralese_data/exp0_sft.py` | **Phase 2 (now):** Margin + Brier loss (opt-out flags), 1-pass packed forward for 1-token decision rows. |
| Decision Head trainer & calibrator | `scripts/neuralese_data/train_decision_head.py` | **Phase 3 (now):** Granite-Switch Decision LoRA + random permutation + bucketed temperature + split-conformal threshold export. |
| TypeScript runtime & framing | `ts-host/src/decision-frame.ts`, `ts-host/src/native/decision.ts`, `ts-host/src/native/agent.ts`, `ts-host/src/runtime/runtime.ts`, `ts-host/src/runtime/kernel.ts` | **Phase 4 (now):** Label-frame readout, Decision LoRA attachment, conformal margin + bucketed temperature + order-symmetry routing. |
| Managed `llama-server` | `/home/werg/llama.cpp-neuralese/tools/server/server-context.cpp` | **Phase 5 (immediate follow-up):** 1-slot single-pass scoring when all continuations after `n_score_from` have length 1. |
| In-page `wllama` | Compiles same `llama.cpp-neuralese` `server-context.cpp` | **Phase 5 (automatic with fork release pin):** Inherits the exact C++ single-pass fast path. |
| Parity docs & guard | `docs/ENGINE_PARITY.md`, `tests/neuralese/test_engine_parity.py` | **Updated in Phase 1–5:** Full parity table + mechanical field verification. |

---

## 4. Verification Plan
- **Unit tests (CPU, `CUDA_VISIBLE_DEVICES=`):**
  - `tests/neuralese/test_decision_head.py`: exact numerical equivalence (to `1e-5`) between 1-pass and multi-pass scoring on Python native and mocked SGLang `token_ids_logprob`; margin + Brier gradient direction & opt-out tests; single-pass vs multi-doc `decision_backward` gradient equality; split-conformal calibration threshold & bucketed temperature fitting.
  - `tests/neuralese/test_engine_parity.py`: passes unchanged/extended.
  - `ts-host/test/decision-head.test.mjs`: label-frame encoding/decoding (2–255 options), conformal margin fast-path vs escalation, risk-floor override, order-symmetric averaging, Decision LoRA scoping (applied to System-1 pass only, not System-2).
- **Live GPU validation (after `grpo-v12-2` or between runs):**
  - Train a first LFM3 Decision Head LoRA on our verified decision trajectories, run latency & accuracy benchmark comparing old multi-pass `/v1/natlang/score` vs new 1-pass Decision Head on SGLang + Python native + `llama-server`.
