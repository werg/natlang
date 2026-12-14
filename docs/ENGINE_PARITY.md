# Engine parity

natlang serves models through four engines. A serving improvement (a request field, a cache, scoring, sampling,
capture) lands on every engine it applies to in the same push. Where it cannot, it gets a row here with the reason and
the next action, and the row leaves when the gap closes.

| Engine | Code | Who runs it | How it stays current |
|---|---|---|---|
| Managed llama-server (the fork) | werg/llama.cpp-neuralese, pinned in `ts-host/src/llama/runtime-release.ts` and `llama-fork-source.ts` | `natlang` CLI, library hosts | `node scripts/update_llama_runtime.mjs --fork natlang-bNNNN` |
| In-page engine (wllama) | werg/wllama (pinned in the fork's `.github/natlang-wllama.json`) compiled with the fork's tree, vendored in `ts-host/vendor/wllama{,-compat}` | browser runtime, website | the same command, from the same release (its `llama-natlang-wllama.tar.gz`); `ts-host/test/llama-runtime.test.mjs` fails when the vendored build's fork commit differs from the runtime pin |
| Python native engine | `training/neuralese/natlang_neuralese/serve/` | training, exact reference, gradients | one repository with the client |
| SGLang actor | `serve/sglang_actor.py` in front of werg/sglang-natlang | RL collection, held eval | one repository with the client; experiments adopt it at their next pin |

SGLang hosts each keep their own fork checkout (an editable install: `training/neuralese/sglang-fork.json` names the
commit, the actor attests the one it imports as `serving_engine.fork`). Pop's stayed at dbc51ddb72 (no tool grammar, no
FP8 weights: its actors sampled tool calls unconstrained) until 2026-11-24, when it moved to 17e3458c2e for its standing
collection actor; that actor's `/v1/neuralese/info` then matched the DGX collection actor's capabilities, routes and
prompt rendering identity, differing only in `max_running`. Check `serving_engine.fork.commit` on every host when the
pin moves.

Mechanical guards:

- The client builds score items and reads score results in one place (`ts-host/src/model/decision-scoring.ts`), for the
  managed server and the page alike.
- `tests/neuralese/test_engine_parity.py` fails when the client sends a score-item field the Python servers have not
  declared in `native_learning.SCORE_ITEM_FIELDS`.
- The fork's release workflow builds the in-page engine in the same run as the native archives, so a fork change that
  breaks the WebAssembly build fails the release.
- `scripts/update_llama_runtime.mjs --fork` refuses to move the pin past a fork-own commit (one without an upstream
  `(#NNNN)` suffix) whose short SHA is not in this file: each fork change is reviewed against the other engines, as a
  gap row or in the list below. It also vendors the page build from the same release, and
  `ts-host/test/llama-runtime.test.mjs` fails when the vendored build and the runtime pin come from different releases.
- `node scripts/wllama_smoke.mjs --model M --server S` compares the page's decision scores with the native server's
  (ranking and a 1-nat tolerance, for the items and for a repeat after a batch); run it on every pin bump. natlang-b12074:
  same ranking on 3 items, largest gap per item 0.58-0.67 nats from native, a repeat within 0.16 nats. With a natlang GGUF it
  also checks native states both ways, and that both engines render and tokenize every item alike (prompt and reply
  token counts). natlang-b12081 on natlang-lfm3-5ff07638 (Q8_0, CPU, against the release's linux-arm64 server): passes;
  the server's state put into the page is consumed exactly and a decision on it ranks like the server's (largest gap 0.27
  nats); the page's grammar-forced state has the server's text, tokens and identity, reads back as stored, and the
  server accepts it and consumes it exactly. Its default tolerance is 2.5 nats (next section).

The SDK accepts the optional physical scoring `work` receipt through the same score-result decoder for managed
llama-server and browser wllama, and through the native client for Python/SGLang. Pinned engines that omit it retain
unknown physical counts; one batch envelope does not establish a request count or zero sampled tokens. The SGLang
score path can generate unused tokens. Prompt-logprob and System One adapters report the work their protocols expose.
This accounting extension changes no engine request fields, inference policy, native instrumentation or release pins.

## Numerics: a score is reproducible only under a fixed cache layout

**Q8_0 engines differ by up to ~2 nats per decision score, and that is the int8 rounding of the activations.** On the
smoke items (LFM3-1.7B Q8_0, 6-7 reply tokens, scores -50 to -71 nats), six configurations (the page; a local
`-mcpu=native` build; the b12080 release with flash attention auto, off, off with F32 KV, and BF16 KV) deviate from the
same weights dequantized to F32 (`llama-quantize --allow-requantize ... F32`) by 0.36-0.76 nats RMS per score, 0.58
pooled, and pairs differ by 0.51-1.75 nats at most over the 9 scores. With the F32 copy, flash attention and the KV type
move a score by at most 0.03 nats, and thread count changes nothing. The weights are bit-identical between the two
models, so what remains is the Q8_0 matmul quantizing its activations to int8 blocks: any upstream change (kernels, flash
attention, KV type, WebAssembly vs NEON) redraws that rounding error. The scatter predicts the gaps (difference sd 0.82,
expected largest of 9 about 1.7 nats), and it predicts the direction: the rounding noise flattens the distribution, so
improbable replies score higher than in F32 (mean +0.27 to +0.61 nats in five of the six). The page is not an outlier
(RMS 0.53, the third closest to F32). The b12074 smoke's 0.58-0.67 and this one's 1.11 are two draws of the same scatter.
It is not reducible without unquantized activations (an F16/BF16 GGUF); the Python native engine and SGLang serve BF16
weights and do not have it. `wllama_smoke.mjs` therefore allows 2.5 nats, three sd of the difference.

A score is bit-reproducible when the sequence's KV cells sit in the same order every time. The managed server runs one KV
stream per slot (no `--kv-unified`), so a prompt always fills its stream from cell 0 in position order and a repeat is
bit-identical. The page runs wllama's unified KV cache (all slots share one context), so a sequence's cells land wherever
earlier requests left room. The attention sums run in cell order, and the order changes the last bits; the int8 rounding of
the activations in the Q8 matmuls usually absorbs that, but a value that sits on a rounding boundary flips by one int8 step
and the change grows through the later layers. Measured on LFM3 Q8 (fork dc9410950, 2026-11-14): the attention output of a
layer differs by at most 6e-8 between the two layouts, with the same softmax weights; most option tokens score
bit-identically, a few by 0.001-0.14 nats, an option sum by up to 0.5 nats. The idle-slot prompt cache, decision
checkpoints and the scheduler are exact: identical serialized state before every decode. The smoke test therefore compares
page repeats by ranking and tolerance. Bit-exact page repeats would need one stream per slot, which divides the page's
context between its slots.

## Numerics: SGLang scores depend on the batch and the KV dtype

Measured 2026-11-23 (DECISIONS "decision parity: FP8 KV, BF16 head logits, options' shared tokens"; sft-v8, A100,
vendor projection, 44 decision items). One request alone is bit-reproducible; the same ids batched with other
requests move an option's score by up to 1.66 nats with FP8 KV and 0.51 with BF16 KV, a radix hit that splits the
prefill by up to 0.2, and the actor's score schedule (`sglang_score`: one request per option, items concurrent) by
0.74-0.80 (FP8) or 0.26 (BF16). Against the native engine FP8 KV gives TV 0.038 mean / 0.27 max over a decision's
options, BF16 KV 0.012 / 0.051 (the native engine's own A100 vs GB10 gap is of that size). The e4m3 rounding of K/V
is 2.65% RMS per element (mantissa, not range: a calibrated scale does not reduce it). `--enable-deterministic-inference`
makes every schedule bitwise equal but turns the radix cache off with FlashInfer. The actors keep FP8 KV for decode
bandwidth; `--sglang-kv-cache-dtype auto` is the opt-in.

## Fork commits reviewed for parity

| Commit | Change | Other engines |
|---|---|---|
| a0c92ce36, 0da69f720, ff6e734e3, e51ca6d68 | decision scoring from a shared-prefix checkpoint, score batching with generating slots, `cache_messages` | rows above |
| a6401bbd3 | streamed reasoning of a guided reply | every engine: the page from natlang-b12074; Python native and SGLang from 2026-11-14 (`serve/native_guidance.py`: guidance blanks the open reasoning, it streams as `reasoning_content`, the rest is held back until final). Unguided streams on both Python engines send open reasoning as `reasoning_content` too, the closing tag dropped (`serve/http.py`, 2026-11-14), as the managed server streams it |
| 26a65db62 | the release builds the in-page engine; deepseek41 compiles on wasm32 | page only |
| dc9410950 | RL capture under top-p | row above; native and SGLang already did it |
| 6d270f086 | top-p RL capture draws on the host (dc9410950's device default overrode it); omitted top_p is no nucleus | row above |
| cab27bfbe | a context checkpoint that does not load falls back to re-processing the prompt instead of aborting; the in-page build gains slot save/restore (werg/wllama 0095d0f) | page warm openings row; RL capture under top-p (dc9410950, 6d270f086) now released on every engine |
| 69cba25d9 | native-state put after startup is one main-loop task (`SERVER_TASK_TYPE_NATIVE_STATE_REGISTER` with the bytes: verify, store, register) for the HTTP PUT and embedders; `server_context::get_native_state` | page: werg/wllama 5b0dcd3 `putNativeState` / `getNativeState`; section "Native state" |
| 623fd10c8 | the release builds werg/wllama 5b0dcd3 | page only |
| cb03daee7 | a streamed reply's last chunk carries its produced native states (`native_state`, and `x_natlang_message` with each state as a part); before, a stream carried only the placeholder text and lost which state it named | page (it streams; found by the playground native-state smoke) and the managed server's streamed turns; the Python native engine streams parts already; SGLang does not produce in-reply states |
| 401f8ad5e | the RL actor binding (GGUF and executable hashes) is computed on first use, not at load: a natlang GGUF failed to load in the page (`cannot hash actor executable`), and every load read the whole model file to hash it | managed server: `/v1/neuralese/info` and RL captures unchanged (`check_llama_native_state_protocol.py --expect-rl` passes); Python native and SGLang bind their actors separately |
| 922903686 | `open_reply` in `/v1/natlang/score`: each continuation scored as the start of the reply (the final assistant message continued, `continue_final_message: "content"`, no end of message), echoed as `open_reply: true` in the result and the decision capture | every engine: section "Record decisions" |
| 251abbc38 | the release builds werg/wllama 05e08ad: the page's chat-template defaults (`default_template_kwargs`, LFM3 `preserve_thinking`) become the engine's own defaults at load, as the managed server's `--chat-template-kwargs`, so `/v1/natlang/score` renders items with them; before, only chat requests carried them and in-page readouts dropped the history reasoning | page only; the managed server passes `--chat-template-kwargs` from the release (c17f8e7e6), the Python engines render with the checkpoint's template |
| 550cb0313 | `/v1/natlang/score` cuts every continuation from the closed rendering: after its content (`open_reply`) or after its end-of-turn token. Before, a closed continuation also scored the template's newline after `<|im_end|>`, which the Python engines (`decision_items`) do not; and the continued rendering (922903686's first form) wrote the empty think block as `\n\n</think>\n\n` where the closed one writes `</think>` | every engine: the Python engines and SGLang score `</think>` + content (+ `<|im_end|>` when closed); checked on the fork with native_recording captures (closed 13 tokens ending `<|im_end|>`, open the same 12 without it). Closed scores of a decision move by the log-probability of a newline after the end of message (about 0 nats) |
| e528eb5a3 | `split_tokenization` cuts the common prefix and suffix at word boundaries (a word byte is ASCII `[A-Za-z0-9_]` or >= 0x80): `"spam"` vs `"ham"` share `am"` inside the word, which stays with it | every engine: the same rule in the Python engines and the learner |
| b4a202717 | `split_tokenization` in `/v1/natlang/score`: each option's probability sums its canonical tokenization and its split one (the options' common leading and trailing characters tokenized apart: `"spam"` also as `"`,`spam`,`"` where the canonical BPE writes `"sp`,`am"`); a split form equal to the canonical tokens counts once; results echo `tokenizations`, the capture records `continuation_alternatives` | every engine: Python native and SGLang (`decision_items` split_tokenization), learner (logsumexp over an option's sequences); client sends it by default (`NATLANG_DECISION_TOKENIZATIONS=canonical` opts out). prompt_logprobs servers (vLLM) score the canonical tokenization only: the chat route has no way to ask for another split |
| 73cc6a7be | a dispatched release builds what natlang installs (each platform's CPU archive, Metal, the page's wllama) and the quick GPU archives; Windows CUDA and ROCm (1.5-2 h each) run on a tag push or with the `full` input | build only: `update_llama_runtime.mjs --fork` pins CPU/Metal archives and the wllama archive |
| 7f89f2043 | the release workflow pins the prebuilt web UI assets (`HF_UI_VERSION`): a fork build number without its own bucket fell back to upstream's latest UI, which the tree's `ui-assets.cmake` rejects (natlang-b12082 failed) | build only; no engine serves the web UI (`--no-webui`) |
| c9fc1aba8 | the release's Windows CPU build defines `_ALLOW_COMPILER_AND_STL_VERSION_MISMATCH` (the runner's MSVC STL 14.52 refuses its bundled Clang older than 22) | build only |
| af0f93100 | `/v1/natlang/score`: the tokens every reply of an item shares are prompt (they join `n_score_from` and the decision capture's prompt), each reply scores only its own, at least its last token; `NATLANG_DECISION_SHARED_PREFIX=option` keeps them | every engine: the Python engines and SGLang render through `decision_items` (`_shared_into_prompt`, 2026-11-23); checked on the natlang Q8_0 GGUF (CPU): closed and open items score the same own tokens per option as `decision_items`, captures equal |
| 0bee37915 | `/v1/natlang/score` items take `reasoning`: each continuation is the content of an assistant message with that reasoning (`reasoning_content`), so the reasoning is prompt; results echo `reasoning: true`, the decision capture records it | Python native and SGLang the same day (`native_learning.decision_items`); the page from the same release; gap row above until the pin moves |
| b704a8b2f | native-state files: `--native-state` and the page's `native_states` load natlang's store files (a release's `states/<id>.nzs`) through the PUT path (verified once, stored as read); PUT `{"path"}`; non-finite values refused; GGUF state-span format removed | every engine: section "Native state: one format, handed over as files" |
| 1a7f5015f | a text write or produce span is read in the reader's context (`in-context-text`): `producer_kind` ("text"/"span") is validated native-state metadata (refused with another value or with a `derivation`); a state of the server's identity carrying it, with no `adapter_binding` or `derivation`, is consumed as its own token ids inline with no consume markers, receipt `in-context-text`, recorded by the RL capture as tokens; every produced span carries `producer_kind: "span"` (its content id is the Python engines' for the same span); opt-outs `NATLANG_NEURALESE_TEXT_IN_CONTEXT=0`, `NATLANG_NEURALESE_SPAN_IN_CONTEXT=0`; `/v1/neuralese/info` lists the mode; an in-page reply carries its import receipts (`native_state.imports`) as an HTTP reply does | every engine: Python native and SGLang (`engine.py` `reads_in_context`, `_native_consume_text_in_context`; `sglang_actor.py` `_sglang_import`); the page compiles the same fork sources (werg/wllama builds `server-native-state.cpp`, `server-common.cpp`, `server-context.cpp`) |
| 89026ef24 | `/v1/natlang/score` `reasoning_ids`: a reasoned item's sampled reasoning ids replace the reasoning text's re-encoding, kept up to the first token the template writes after the reasoning (LFM3 `</think>`); ids need `reasoning` and must lie in the vocabulary (per-item error otherwise); results echo `reasoning_ids: true`, the capture records `reasoning_ids_kept`; split forms use the same ids | every engine: the Python engines splice the same ids (`serve/native_learning.decision_items`, SGLang through `_score_item`); the client sends them from the reasoning generation's RL capture (`native/agent.ts`), opt-out `NATLANG_DECISION_REASONING_IDS=rendered` |
| b536c7379 | `producer_kind` "capture" (a reply captured in its own context) is valid native-state metadata and splices as stored unless `NATLANG_NEURALESE_CAPTURE_IN_CONTEXT=1`; a chat completion's `x_natlang_producer_kind: "capture"` stamps the spans it produces (any value but "capture"/"span" refused); `/v1/neuralese/info` lists `native.producer-kind.capture` | every engine: Python native and SGLang (`engine.py` `reads_in_context`, `_native_capture_impl`; `sglang_actor.py` `_sglang_native_capture`) the same day; the client (`model/native-operator.ts` `grammarCapture`) sends the field for a reply capture when the server lists the capability; the page compiles the same sources (it has no capture yet, row "In-page wllama" in the text-write table) |
| aa7f41533, e8552cc50 | `LLAMA_POS_MEMORY` (-2): Mode-W memory KV cells (RoPE-free, visible to every query, exempt from the sliding window and SWA eviction, off the position timeline, kept by partial `seq_rm`, copied by `seq_cp` from the start, saved with the sequence; memory-only batches; LFM hybrids leave the convolution state). aa7f41533 is the compiler Stage C agent's patch, inert as written (no memory batch passed validation; the SWA purge deleted memory); e8552cc50 the review fixes and `tests/test-pos-memory.cpp` (generated LFM3 and Gemma3; no-memory decoding byte-identical to b536c7379) | library only: no request of the managed server or the page places memory, and the Python native engine and SGLang have no memory slots; row "Dynamic Stage-C HKB" below |
| fa520b783 | `/v1/natlang/score` 1-slot single-pass 1-token fast path (`NATLANG_LLAMA_SINGLE_PASS_SCORE=0` opt-out) + LFM3 checkpoint off-by-one `GGML_ABORT` fix (`cur.pos_max >= pos_next`): when all continuations of a score item are 1 token and share the prompt prefix, one slot prefills the prompt once and reads all $K$ token log-probs from the final prompt logit vector (stub child tasks keep `llama-server` and `wllama` result registration identical); verified on LFM3-1.7B Q8_0 + trained 64.4 MB `decision_lora.gguf` (`tokens=[1,1,1,1]`, `open_reply: true`, `4.07x` fewer evaluated tokens) | every engine: Python native (`serve/native_learning.py` `_score_rendered`), SGLang (`serve/sglang_actor.py` `_sglang_score_bound`), managed `llama-server` (`fa520b783` on `origin/neuralese`), and `wllama` (inherits automatically at next fork release pin) |
| aead5a18f | `POST /v1/neuralese/native-states/capture` takes `messages`, `reasoning` and `text` without token ids (the server renders them; `select` picks a span); the release pins werg/wllama 5a022ba0d | Python native and SGLang already render `messages` in `native_write_text`/`capture_plan` (rows of the native-state write table); the page compiles the same server sources |
| 20ea0aacb | a slot whose recurrent state cannot be cut where a new request's shared prefix ends (LFM3 without a rollback buffer, no covering checkpoint) clears its memory and processes the prompt again instead of aborting (`common_memory::try_seq_rm`) | engine-internal llama.cpp prompt-cache bookkeeping, no protocol change: SGLang and the Python native engine keep their own prefix caches and never call llama.cpp's sequence removal; the page compiles the same sources |

## Record decisions: joint and field by field

A `readout: decision` over a finite record or a union of records (native/decision.ts `decisionDomain`) is scored by
the one client (`model/decision-scoring.ts`, `native/agent.ts` `decisionReadout`) on every engine. Up to 32 values,
every record is one closed continuation of one score item, as a flat decision is. Above, each step is one score item
whose continuations are open (`open_reply: true`): the reply's start through the next field, cut where the next key's
name starts. An engine must echo `open_reply: true` in each result of such an item; the client refuses one that does
not (`decision-open-unsupported`: the call fails and needs a scorer supporting open replies), so an engine that ignores
the field is never read as having scored open replies.

| Engine | Open replies | How |
|---|---|---|
| Managed llama-server | from natlang-b12088 (fork 922903686, 550cb0313) | the closed rendering cut after the content |
| In-page wllama | from natlang-b12088 (the release's page build) | the same server code |
| Python native engine | yes | `serve/native_learning.decision_items(..., open_reply=True)`: the closed continuation without its end of message |
| SGLang actor | yes | the same items (the front renders, SGLang scores the ids) |
| prompt_logprobs servers (vLLM) | `continue_final_message: true` | not verifiable from the response; vLLM honours it |

## Complete finite-call inputs

The shared TypeScript opening renderer supplies complete finite-call arguments, captures and locals on Node and in
the browser, for instant, reasoned, compiled and field readouts. This applies before the managed llama, in-page,
Python native, SGLang, prompt-logprob and System One transports. A display allowance is not a token-capacity check:
plain input is never shortened to fit a character heuristic. Structural inspection limits, cycles, opaque values and
missing required payloads fail explicitly; provider context errors remain unchanged and never cause a shorter retry.

Explicit native compact-params preserves its existing state-plus-text-supplement grammar only after a real state is
written from a lossless whole-value source. A failed writer or a value JSON would change uses the complete literal
instead. The operator-site training mirror uses the same source eligibility and structural cutoff signals. Untrusted
wrappers, supported image/native payloads and tool-loop paging stay intact; a sealed readout refuses image-summary
fallbacks it cannot inspect. No server, learner, binary pin or frozen runtime is changed. The input-rendering revision
participates in existing durable evaluation and call-judge identities; historical captured prompts remain historical.

## Native state: one format, handed over as files

Every engine and store holds a native state as natlang's block-store file (`serve/store.py`: safetensors with the
`natlang.native_state` header and the content ID), keeps the bytes as received, verifies them once on entry (layout,
finite values, content ID in one pass) and decodes a state only where it computes on it.

| Engine or store | Produces | Imports | Moves without decoding |
|---|---|---|---|
| Managed llama-server (fork cb03daee7, natlang-b12081) | produce spans, encoded once into the store file | PUT body or `{"path": FILE}`, `--native-state FILE` (a release's `states/<id>.nzs`); every put after startup is one main-loop task (verify, store, register); one decode for span registration | GET answers the stored bytes |
| In-page engine (natlang-b12081 wllama build, werg/wllama 5b0dcd3, vendored) | produce spans when an explicitly selected native GGUF supplies a producer adapter and native identity (historically tested with natlang-lfm3-5ff07638; the current stock default does not supply these), through the server's code; `BrowserLocalModel` archives each produced state into the page's store after the turn (`getNativeState`, the bytes as stored) | `native_states` Blobs at load (a release's `states/<id>.nzs`), and after load `putNativeState` (the server's put task): a request naming a state the engine lacks gets it from the page's store (`restoreNativeStates`, as with a server) | the wire moves between the OPFS store and the engine as bytes; only the engine decodes |
| Python native engine | produce spans (`put_native_state`, `write_native_state_file`) | splices `load()`ed blocks (one copy from a file mapping) | HTTP GET `sendfile`s the stored file, PUT streams to a file and adopts it, metadata from the header (`NativeStateFile`) |
| SGLang actor (fork b6b2319c7) | the fork writes the store file; the store adopts it by rename | the fork reads the stored file by path (`layers.*` only) | the front never decodes |
| Python block store / learner `NativeStates` | | `read_native_state_file` + `load()` | adopt by rename, verify from a mapping |
| ts-host stores (memory, file, OPFS) and the collector archive | | | `putNativeStateWire`/`getNativeStateWire` keep the wire as received; decoded tensors are views of it; files re-verified when read from disk; archive and restore move wires between stores |

**Soft instruction and skill states (tuned releases' `softStates`) are native states, so every engine serves them.**
A request carries each as a `{"type": "native_state", "id"}` part where its text stood, and several states in one request
compose by concatenation (CSPD's composition; docs/TUNING.md). Per request in one batch: the managed fork (per-sequence,
`--native-state` files), the Python native engine and the SGLang actor (`natlang_import` per request,
`sglang_actor.py` `_sglang_import`); the page serializes requests. Since 2026-11-20 `natlang tune` trains them on the
managed backend by default (`tune.softStates: false` opts out; `tune/pipeline.ts` `softStatesServed`). No gap.

**A text write or produce span is read in the reader's context (`in-context-text`, 2026-11-23).** `native.text-write`
encodes a value's text from position 0 with nothing before it (no BOS, no call), and a produce span holds the KV of its
producer's call; a reader that splices either cannot use it: 1 of 87 held read-backs returned the producer's text, and on
the probe a spliced span read back 0 of 8 on the native engine and on SGLang where the same text inline read 6 of 8
(DECISIONS 2026-11-23 "Neuralese read-back" and "marker rows, produce spans, producer kind"). The native-state header
therefore records how a state was produced: `producer_kind` 'text' (a legacy context-free text write) or 'span' (a
text write in its producing call since 2026-11-25, or a produce span from
`native.capture`, the grammar capture or generation), optional and part of the content id, absent for every other
state. Every engine applies one rule: a state exact for the engine, with no `adapter_binding` and no `derivation`, whose
header has a producer kind and for which the request declares no state mode, is consumed as its exact token ids inline
in the reader's own context, with no consume markers. The receipt is `{"mode": "in-context-text",
"observed_native_state_id": id}` and the RL capture records the tokens, so learners replay what was computed. Python
native and SGLang: `engine.py` `reads_in_context`, `_native_consume_text_in_context`; `sglang_actor.py` `_sglang_import`
(`test_sglang_actor.py` `test_text_written_state_is_read_as_its_tokens_in_the_readers_context`,
`test_produce_span_is_read_as_its_tokens_in_the_readers_context`); a text write stored before the field existed is still
known from its store's `text-writes/<id>` mark. The managed fork and the page from natlang-b12092 (fork 1a7f5015f:
`native_state_registry::resolve`, every produced span carries `producer_kind: "span"`, the page compiles the same
sources). Opt-outs on the serving engine: `NATLANG_NEURALESE_TEXT_IN_CONTEXT=0` (text writes) and
`NATLANG_NEURALESE_SPAN_IN_CONTEXT=0` (spans) splice as stored. Contextual bodies, optimized, derived and soft states
still splice exactly on every engine. A third kind, 'capture' (2026-11-25, DECISIONS "Learned compaction on by
default"), marks a reply captured in its own context (`native.capture` without a text, the grammar capture of a
compaction operator's reply or a `compact_history` note): its rows carry what the value they attended to gave them,
which the reply's tokens alone lose (the spliced state beats the same tokens read inline by up to 0.6 nats/token on
consumer targets), so every engine splices it as stored (`exact-native-state`) unless
`NATLANG_NEURALESE_CAPTURE_IN_CONTEXT=1` reads it inline like a span. Python native and SGLang store it from
`_native_capture_impl` / `_sglang_native_capture`; the fork (b536c7379, natlang-b12094; the page from the same release) accepts the kind, applies the rule and stamps it on
the spans of a request with `x_natlang_producer_kind: "capture"` (capability `native.producer-kind.capture`), which
`grammarCapture` sends for a reply capture (never for a write) when the server lists the capability; the ts-host stores
accept it. ts-host accepts the receipt for write-source imports, scoped states, implicit
read occurrences and native-gradient bindings (an in-context read binds no native input).
`scripts/neuralese_data/neuralese_readback_probe.py` is the acceptance probe (a text-written state, a captured span,
the same text inline, a shuffled state) against any front.

**A text write is written at the end of its producing call (2026-11-25).** A Neuralese state written from text is the
span written after the call that produced the value: that call's prompt (its rendered messages and preceding turns),
its reply up to its end of turn (an unfinished thought closed with `</think>`), then `produce_open` and the text as the
producing span. The consumer that imports the state receives only the span's rows (KV, conv inputs), never the context
they attended to (owner 2026-11-25: "write it out in such a way that it attends to the text that precedes it, but then
that preceding text … doesn't propagate to wherever the Neuralese embeddings get used"). Before, `native.text-write`
encoded the text from position 0 with nothing before it, a state no reader could use (DECISIONS 2026-11-23). The
runtime passes the producing call (`NeuralesePort.write`'s `context`): for a typed result or a literal, the latest turn
of the call that returned or wrote it; for a typed argument, the caller's latest turn; for writeGuidance, the writer
call's turn (`operator-frames.ts` `callContext`, `noteProducingCall`). A value with no producing call (a program
input, a library value, memetic guidance written by crisp code, a soft-state placeholder) is written as the answer of
the engine's own producer call: the text as the user's message (`engine.py` `text_producer_messages`). The state is a
produce span (`producer_kind: "span"`), so the read rule above applies to it (read in context by default, spliced
with `NATLANG_NEURALESE_SPAN_IN_CONTEXT=0`).

| Engine | How it writes a text in its producing call |
|---|---|
| Python native engine | `native_write_text(text, context=…)` (`write-text` with `prompt_token_ids` or `prompt_segments` and `reply_token_ids`, or `messages`/`tools` rendered by the engine; none: `text_producer_messages`) runs `capture_plan(..., text=)`: the producer's prompt, its reply, `produce_open`, the text's escaped template tokens; `/v1/neuralese/info` lists `native.text-write.context` |
| SGLang actor | the same plan (`Engine.write_context`, `capture_plan`) exported by one fork capture request (`_sglang_write_text` → `_sglang_native_capture`) |
| Managed llama-server | direct `POST /v1/neuralese/native-states/write-text` and `POST /v1/neuralese/native-states/capture` (`da8607a0a`, opt-out `NATLANG_LLAMA_NATIVE_WRITE=0`) when `/v1/neuralese/info` advertises `native.text-write` / `native.capture` (chosen automatically by `nativeStateRuntimeOptions` and `memetic_workspace.guidance_binding`). Older `llama-server` releases without those capabilities fall back transparently to grammar-forced produce spans (`model/native-operator.ts` `grammarWritePort` / `grammarCapture`, and `memetic_workspace._grammar_write_text`, opt-out `NATLANG_MEMETIC_GRAMMAR_FALLBACK=0`) |
| In-page wllama | `BrowserInferenceEngine` (`browser/local-model.ts`) and `werg/wllama` (`ce017b62c`, pinned in fork `80bf0ae6c`) expose `getNeuraleseInfo`, `writeTextNativeState`, and `captureNativeState` (`capabilities.nativeStateWrite` / `capabilities.neuraleseInfo`), and `BrowserLocalModel.neuraleseRuntime()` binds both a real `NeuralesePort` (`port`) and `NativeCapture` (`capture`), archiving produced states directly into `nativeStateStore`. Gracefully omits `port`/`capture` against older vendored WASM builds; the vendored `ts-host/vendor/wllama` binary still needs a release bump via `node scripts/update_llama_runtime.mjs --fork` once compiled |
| Tinker RL proxy (`scripts/neuralese_data/tinker_rl_loop.py`) | `TinkerSamplingProxy` reverse-proxies `/v1/neuralese/*` (`info`, `native-states/*`, `native-states/{write-text,capture,init-body}`, `native-tensor-artifacts/*`, `guidance/check`) plus `/tokenize`, `/detokenize`, `/apply-template` to any configured local native-state backend (`--native-state-endpoint`, `--kb-consumer-endpoint`, `--worker-endpoint`, or auto-launched `--memetic-llama-model` / `--memetic-student-checkpoint`), so `--include-memetic-tasks` works seamlessly across Python native, SGLang, and `llama-server` |
| Learners | the recorded `source_capture` is the producer document (`lower_rollout_turns.write_sources`, the pass-through); the SFT lowering rewrites a legacy context-free typed-result write to the span after its producing turn (`write_sources(in_context=…)`, `sft_sources neuralese-graph`); GRPO keeps the recorded document; both pass-through (`lfm3_fast.passthrough_plan`) and whole-graph replay (`rl/native_replay.py`) replay multi-stage producer chains whose producing prompt imported spliced states. All engines (`write-text`, `capture`, `init-body`, `grammarCapture`) and `native-state-client.ts` agree on logical sequence coordinates for `source_capture.payload_start` / `payload_stop` (counting both own tokens and imported `native_state` `token_count` rows). |

**Replies never sample a consume marker (2026-11-23).** The engine places `<|neuralese_consume|>` and
`<|/neuralese_consume|>` around an imported state; a sampled one is the protocol error
`neuralese-native-state-consume-marker`. With the marker rows initialised from text (their tied head rows no longer
the base's generic reserved row), a reader copying a spliced state's markers sampled one at greedy in 3 of 8 probe
reads. Every draw bans both (`engine.role_bans`): the Python native engine in its law (`_native_bans`) and SGLang by
logit bias (`sglang_banned`), both recording `banned_token_ids` per sample so learners score the same law
(`lower_rollout_turns` bans, `exp0_sft.law_mask`); the GGUF export's `serving.logit_bias` carries them for the managed
llama-server and the page (`native_gguf`). Opt-out `NATLANG_BAN_CONSUME_MARKERS=0`.

**The learned operators' in-context capture** (OPERATORS_RESTORE_20261117.md) uses direct `POST /v1/neuralese/native-states/capture` (`serverCapture`) on every server advertising `native.capture` (Python native, SGLang, and upgraded managed `llama-server`), falling back to `grammarCapture` (`model/native-operator.ts`) only on older `native_state.production` `llama-server` releases without `native.capture`. On the page, `BrowserLocalModel.neuraleseRuntime()` binds `capture` (and `port`) directly to `engine.captureNativeState` / `engine.writeTextNativeState` once the vendored `wllama` build exposes them (gracefully degrading when absent).

**A capture whose prompt imported state** (an operator call under its own soft prompt state, 2026-11-20): the call's RL
capture records the import as a `native_state` prompt segment, and the capture keeps it in place on every engine. The
Python engine and the SGLang actor take `prompt_segments` in `native.capture` (the SGLang front sends the fork one
capture request with the state's rows as `natlang_import`; `test_sglang_actor.py` checks it against the Python engine's
capture tensor by tensor). The fork and the page re-send the call's own messages (the state as a `native_state` part) with
the forced span (`grammarCapture`). Each returns the source capture with the state as a `native_state` segment of
`token_count` rows. The learners read it as fixed stored context inside the producer document
(`lower_rollout_turns.write_sources`, `natlang_neuralese.train.lfm3_fast.passthrough_plan`). No gap.

**Merged BF16 export, in-place rebind and measured route attestation (2026-11-22, lfm3opti.md §6 item 4):** SFT
(`exp0_sft.py`) and GRPO (`grpo.py`) train the shared `lora+rows` core and publish merged BF16 weights
(`bf16(fp32(W0) + s * B A)`), so every engine serves a standard checkpoint: the managed llama-server and the in-page
wllama load its GGUF, the Python native engine its native checkpoint, the SGLang actor its HF export. Only the SGLang
actor takes in-place policy updates (GRPO's `WeightSync`); the other three serve one checkpoint per process. On a
rebind (`POST /v1/neuralese/rebind-policy`) the front reloads its native route from the same export, with every
native parameter matched by name (an unmatched name fails the reload). It drains native calls at a call boundary
first and invalidates the adapter replacement cache and prefix cache. `NATLANG_REBIND_NATIVE_RELOAD=0` opts out, and
the native route then attests the start. `GET /v1/neuralese/info` `routes` reports, measured, what each route serves:
`generation`, `decision` and `capture` give SGLang's own `/model_info` directory and weight version and the front's
SHA-256 of that weights file; `native_fallback` gives the reloaded model's `native_weights_identity`, or while not
resident the pending source and the claimed identity its lazy load verifies; `lineage` gives the start checkpoint's
identity, which exact native-state splicing keys on on every engine. `POST /v1/neuralese/sentinel` scores one token
sequence on SGLang and, when resident, the native engine; GRPO requires both to agree with the learner within
`grpo.SENTINEL_TOLERANCE` (`attest_all_routes` and `WeightSync._sentinel`). A plain engine reports its one
checkpoint on every route. No gap.

Live check, 2026-11-17: natlang-b12081 CPU with the natlang-lfm3-5ff07638 Q8_0 GGUF against the Python engine (BF16, CPU) on 5ff07638, two view sites, 400-token spans.
- The fork's rendered prompt equals its RL capture's prompt ids.
- The two states hold the same token ids and the same 38 tensors.
- Relative L2 difference: median 0.025-0.026 and largest 0.045-0.048 (layer-12 V), the Q8 floor. For comparison, SGLang vs Python forced producing differs by 0.050 (fork-checks).

## Tuned adapters (LoRA) on LFM3

A program fit (`tune.build`: native free-LoRA or subspace factors) serves on every engine. The Python native engine
applies the stack exactly (`native_adapters.run_native`) and is the reference. The SGLang front sums the stack into
resident slot factors per fused fork module (`sglang_actor._sglang_adapter_file`). The managed llama-server and the
page load the GGUF LoRA export (`tune/export.py` `export_peft` -> `export_gguf`, the vendored fork converter) at scale 0
and send per-request scales (`model/lora-scales.ts`); the fork's LFM3 graph applies it through `build_lora_mm` on
q/k/v, `attn_gate`, `attn_output`, conv `in_proj`/`out_proj` and `ffn_gate`/`ffn_up`/`ffn_down` (`src/models/lfm3.cpp`,
`lfm-base.cpp`). The export carries every target the tuner trains: on this release 55 attention, 26 conv and 72 MLP
tensors, the attention gate and `o_proj` included.

Measured 2026-11-24 (T3) on the first real LFM3 program fit, `ext_decisions_route` (free LoRA rank 16 over every LFM3
family, base 5ff07638). The prompts are 6 of the program's rows rendered with the serving template, 4.9-6.9k tokens
each, run greedily for 24 tokens with the adapter off and on. Each engine's tokens are scored by the native model on
that engine's own path (float32 for llama.cpp, BF16 for SGLang). Harnesses:
`scripts/neuralese_data/check_tuned_lora_llama_parity.py RELEASE`, `ts-host/scripts/wllama-lora-smoke.mjs --parity`,
`scripts/neuralese_data/check_sglang_adapter_parity.py --release`.

| Engine | How served | Greedy agreement (positions where the engine's token is the native argmax) | mean / max \|Δ logprob\| of the engine's tokens | Adapter applied |
|---|---|---|---|---|
| Python native engine (reference) | `run_native` on the release's `.nnt` stack, BF16 (the identity the release binds: a float32 engine refuses it as another live checkpoint) | reference | reference | fit targets' mean NLL 1.49 -> 0.32 nats with the adapter |
| Managed llama-server, natlang-b12088 linux-arm64 CPU (`src/` and `ggml/` identical to the pinned b12092) | f32 GGUF of 5ff07638 + the release's GGUF LoRA, `--lora-init-without-apply --lora-per-sequence`, per-request `lora` scale 0 / 1 | 288/288 (6 prompts x 24 tokens, adapter off and on): every continuation equals the native greedy one | 0.004 / 0.21 (the BF16 reference's rounding) | 6/6 continuations change; the adapter moves the native logprob of these tokens by 1.90 nats on average |
| In-page wllama (vendored natlang-b12092, headless Chromium, CPU) | Q8_0 GGUF + the same LoRA blob at scale 0, per-request `lora` | 144/144 (3 prompts x 24 tokens, off and on) | 0.006 / 0.11 | 3/3 change (1.69 nats); text prompts tokenize to the prompt's ids (llama.cpp `/tokenize`); tokens equal the managed server's f32 run |
| SGLang actor slots (fork 7a29eff9ee) | the front sums the stack into resident slot factors (`custom_params.natlang_adapter`), BF16 | before the fixes below (GB10, 2 running): top-1 agreement 0.34 adapted / 0.78 base. On 7a29eff9ee: not yet scored against the native engine (the native reference run was stopped for the aei1 collection, 2026-11-24 21:30) | 2.6 / 0.70 nats adapted / base before the fixes | control (native base vs native adapted on the same tokens) 1.79 nats. The crash is fixed: the adapted decode graph read a freed attention plan (below). On 7a29eff9ee the crashing configuration (GB10, 64 running, FP8 KV, 4096-token prefill chunks, 48 program prompts, adapted and base requests at once) served 192 requests with 0 native fallbacks and no fault; on 17e3458c2e it faulted at its first decode |

The export is exact: the PEFT's dense deltas equal the native stack's low-rank deltas on all 153 targets (max relative
gap 0.0).

Three defects found on the SGLang path, all fixed:

- **Adapted decode graph on a freed attention plan (fork 7a29eff9ee).** With adapter slots the fork captures every decode
  batch size twice, as a "lora" graph (delta path) and a "nolora" graph. FlashInfer created new wrappers for each capture
  and kept only the last, so the "lora" graph had its wrapper buffers baked in from the first capture (int workspace with
  the plan, qo_indptr). A replay planned only the stored "nolora" wrappers, so every adapted decode step read a plan
  that no replay wrote, from wrappers freed after capture. The result was a CUDA illegal memory access: the Colab L4
  adapter arm at 27 running, T3's crash at 4 running, and a GB10 reproduction at 64 running. Where the freed memory
  stayed mapped, attention ran on a stale plan instead. Each batch size's graphs now share its wrappers (FlashInfer
  decode, verify and draft-extend; TRT-LLM MLA decode metadata). `NATLANG_SHARE_GRAPH_WRAPPERS=0` opts out. The
  front serves no slots on a fork without the `NATLANG_SHARED_GRAPH_WRAPPERS` marker
  (`serve_native_checkpoint.adapter_slots_on_fork`): adapted turns then run on the native engine.
  `NATLANG_SGLANG_ADAPTER_SLOTS_ANY_FORK=1` opts out. Base-only batches replay the "nolora" graph, as before. The
  native engine runs adapters eagerly (`native_adapters.run_native`); the llama.cpp and wllama parity runs were CPU
  builds, which capture no device graphs. Whether ggml's CUDA graphs on a GPU llama-server keep per-request LoRA
  scales apart has not been checked.

- **Slot rank.** The front packs q|k|v into one fork module (`qkv_proj`) and w1|w3 into another, so a rank-r fit over
  every LFM3 family needs 3r in a slot. Slots of the default rank 32, and of the fit's own rank (passed by
  `pop_actor_driver` and the Colab measurement actor), were too small, and every adapted turn ran on the native engine
  (the first run had 12 of 24 requests on SGLang, none of them adapted). `serve_native_checkpoint.py` now sizes the slot
  from `--adapter-release` (`release_slot_rank`, `native_hf.packed_slot_rank`: 48 here). Pop's job and the Colab
  measurement actor pass the packed rank, computed on the DGX.
- **Prefix cache across adapters.** SGLang matched cached prefixes (KV and conv/recurrent state) on token ids and
  `extra_key` only, and the slot adapter (`custom_params.natlang_adapter`) was not part of the key. So a prompt state
  computed under one stack, or under none, served requests with another. With an adapted and a base request on each
  program prompt, base turns were 0.70 nats from the native engine (top-1 agreement 0.78) and adapted turns 2.6 nats
  (0.34). `sglang_actor.adapter_cache_key` now names the stack in `extra_key`, as SGLang's own LoRA does with
  `lora_id`; `NATLANG_SGLANG_ADAPTER_CACHE_KEY=0` opts out. The managed server and the page never reuse a prompt
  computed under other adapters (fork `--lora-per-sequence`, the vendored wllama patch). The Python engine's prefix
  cache keys on the execution binding (`engine.py` `prefix.digests({'adapters': execution_binding(self), ...})`).

## Result schemas: tuples

A function's result type reaches every engine as the `value` schema of its `return_result` tool (`native/agent.ts`
`schemaOf`). A tuple `[A, B]` is one JSON Schema 2020-12 `prefixItems` schema with `minItems` = `maxItems` = its
length. An optional tail `[A, B?]` is `anyOf` one such exact tuple per admitted length (`[A]`, `[A, B]`): llama.cpp's
grammar writes every `prefixItems` element and ignores `minItems`/`maxItems` there (`common/json-schema.cpp`
`build_array` returns a fixed `common_chat_schema_tuple`; `json-schema-to-grammar.cpp` `KIND_TUPLE`), so the single
schema `{prefixItems: [A, B], minItems: 1}` forced B. No schema emits `items: false` beside `prefixItems`: the fork reads
`items` before `prefixItems` and refuses a boolean schema. `NATLANG_TUPLE_SCHEMA=prefix-items` keeps the single schema.
Whatever an engine enforces, the runtime checks the returned value against the type (`native/values.ts` `coerce`:
arity, an omitted tail, each element), and a call the client parses from text (`model/native-xml-calls.ts`, program
headers) validates `prefixItems` by position and `items` after it.

| Engine | Tuple result schema | Evidence |
|---|---|---|
| Managed llama-server (fork cb03daee7 / 0bee37915, natlang-b12081 / b12088: same schema code) | enforced: the autoparser's lazy tool grammar (`chat-auto-parser-generator.cpp`, `tool_choice: auto`, trigger `<tool_call>`) constrains the `value` parameter to the schema | `scripts/wllama_smoke.mjs` tuple leg, 2026-11-23, natlang-b12081 linux-arm64 CPU, LFM3-1.7B Q8_0 with its release template, greedy, thinking off: asked for `["red", "green", "blue"]`, `[string, number]` and `[string, number?]` return `["red", 2]`; asked for `["red"]`, `[string, number?]` returns `["red"]`; the unconstrained control (`value: {}`) returns the three strings. With `NATLANG_TUPLE_SCHEMA=prefix-items` the `["red"]` request returns `["red", 1]` (the forced tail) |
| In-page wllama (natlang-b12081 build) | enforced, the same server code | the same smoke, the page leg: the same values, `["red", 1]` under the opt-out too |
| Python native engine | enforced (2026-11-23, `common/tool_grammar.py`; `NATLANG_TOOL_GRAMMAR=0` or a request's `x_natlang_tool_grammar: false` opts out): every reply to a request with tools decodes under one xgrammar structural tag built from the tools its prompt renders (free text unconstrained; a `<tool_call>` names a declared tool and its parameters follow that tool's schema in the backbone's call format, `qwen_xml` for LFM3). `Engine._native_token` masks the logits before guidance bans, temperature and the nucleus; the matcher follows every reply token (`_native_record_input`) and a guidance rewind (`native_guidance.check`); a templated `decode` opening is fed first, and one the grammar refuses leaves that reply unconstrained (`natlang_tool_grammar_refused_openings_total`). The capture declares the law in `sampling_law.tool_grammar` | `scripts/neuralese_data/check_tool_grammar.py decode`, 2026-11-23, sft-v9 (e15b20a8) BF16 on the DGX, greedy, reasoning on (the natlang template): `[string, number]` and `[string, number?]` asked for `["red", "green", "blue"]` return `["red", 2]`; `[string, number?]` asked for `["red"]` returns `["red"]`; the unconstrained control (`value: {}`) returns `["red", "green", "blue"]`; `tests/neuralese/test_tool_grammar.py` |
| SGLang actor | enforced from fork 17e3458c2e (`NATLANG_GRAMMAR_PREFIX`): the front sends the same structural tag (`sampling_params.structural_tag`), the fork builds its xgrammar backend under `--skip-tokenizer-init` from the served tokenizer and applies the mask before sampling and before its natlang records, so the recorded logp is the masked law; a continuation request (a guidance redraw, a forced feed) carries `natlang_grammar_prefix`, the reply tokens its grammar takes first. The front follows the reply with its own matcher and refuses a token outside the grammar; the actor law (`serving_engine.tool_grammar`) records it. A fork without the marker serves unconstrained | the same decode check on the SGLang front over fork 17e3458c2e (a ledgered actor, 2026-11-23): the same four values; both engines declare the same grammar sha256 per tool list; `serving_engine.tool_grammar` true; fork tests `test/natlang/test_grammar_prefix.py` |

**The training law of a constrained reply.** A grammar mask applied before sampling changes the law a token is drawn
from, and both training-collection engines record the masked, renormalized log-probability (the Python engine masks
before `masked_log_distribution`; SGLang masks in `model_runner._preprocess_logits`, before the fork's natlang
records). The capture declares the grammar (`sampling_law.tool_grammar`: the structural tag, its sha256, the xgrammar
version, the tokenizer identity the masks were computed over); a mask is a function of the grammar and the reply's
tokens before it, so the learner recomputes every one exactly (`tool_grammar.replay_masks`, the reply's forced opening
first) and scores each target under it, the policy, the reference and hence rho and the KL alike
(`lower_rollout_turns.sampled_call` keeps the law and guidance bans, `exp0_sft.law_mask`, `lfm3_fast.HeadMask` in the
fused head NLL and nucleus, used by `grpo.py` and `exp0_sft.py`). A law recorded over another tokenizer or compiler
version is refused, not scored unmasked. The whole-graph trainer (`rl/native_replay.py`) refuses a capture whose law
has keys it cannot replay (`native RL sampling processor needs explicit replay support`), this one included.
Measured 2026-11-23 (`check_tool_grammar.py learner`, the captures of the decode check, sft-v9 at its own weights):
Python engine captures: calls 9, 4,406 sampled tokens, 270 constrained (the grammar allows fewer than the 125,037 real tokens free text allows). With the mask, log rho = learner - recorded has mean -0.0003 on the constrained tokens (|max| 0.20, BF16 engine vs learner noise) and -0.0002 on free text; unmasked, its mean on the constrained tokens is -0.979 (min -26.2 nats: tokens the grammar forced that the unmasked policy found unlikely), the bias a learner without the mask would have put on every constrained token; free-text tokens are unchanged by the mask (the padding rows it removes carry no measurable mass). SGLang captures declare the same grammar; their learner leg is not measured yet (DECISIONS).

## Open gaps

| Feature | Fork | Page | Python native | SGLang | Next action |
|---|---|---|---|---|---|
| Decision: reuse the function's opening across inputs (`cache_messages`, fork e51ca6d68) | yes | yes from natlang-b12074 | equivalent: the prefix cache resumes from any stored grid block | yes, to within 255 tokens (2026-11-14, `sglang_actor._sglang_warm_opening`, on by default, `NATLANG_SGLANG_WARM_OPENINGS=0` opts out): with `extra_buffer` the fork (ace8d6868) snapshots conv state once per prefill, at `prefix + floor(extend / 256) * 256` (`ScheduleBatch._mamba_radix_cache_v2_req_prepare_for_extend`; grid lcm(LFM3 `mamba_chunk_size` 256, page size)), and a finished request inserts its tokens only up to that snapshot (`MambaComponent.prepare_for_caching_req`); a request resumes only from a state on its own path, so each input's state lies inside its own input, the second input re-prefills the opening (only it tracks a branching state there, `finalize_match_result_in_tree_core`), and concurrent items of a batch all do. The actor therefore renders the first `cache_messages` messages, checks they are a token prefix of the prompt, and sends one prefill request of exactly those tokens per distinct opening (concurrent items wait for it; re-sent after 60 s or a weight update) before any option is scored: each input then prefills at most 255 opening tokens plus its own. Exact from the next pin, fork 33230160b (`training/neuralese/sglang-fork.json`): the warm request sets `custom_params.natlang_track_input_end`, the fork's scheduler cuts its prefill so the last extend is a whole number of grids and the state lands on the boundary (`PrefillAdder._natlang_input_end_extend`), and every input prefills only its own messages; the front detects the fork's `NATLANG_TRACK_INPUT_END` marker and keeps the grid-aligned warm against older pins. An opening shorter than 256 tokens stores no state on either | at the next pin on the DGX, read `natlang_sglang_cached_prompt_tokens_total` / `natlang_sglang_prompt_tokens_total` (and `natlang_sglang_opening_warms_total`) over decision calls of one function with different inputs (on fork 33230160b, cached tokens should reach the full opening) |
| natlang's GGUF as the public playground's model (native states on the public page) | n/a | the built-in and public defaults use stock LFM3 Q4_K_M; an explicitly selected research export can supply native states. The older local-page check used natlang-lfm3-5ff07638 | n/a | n/a | blocked on a host: the GGUF is a GitHub release asset, and neither `github.com/.../releases/download` nor its redirect target sends `Access-Control-Allow-Origin`, so a page on another origin cannot fetch it (the site smoke's `--network` check failed, 2026-11-16). A CORS-capable host (e.g. a Hugging Face model repo, as the stock model uses) is the owner's call; then point `build-playground-site.mjs` at `BROWSER_MODEL_RELEASE` |
| Training guidance turn (`x_natlang_privileged_context`, `x_natlang_guidance_policy`; capability `training-guidance`) | no: refused by ts-host (`training-guidance-unavailable`, `model/neuralese-server.ts`), never dropped | no: refused (`browser/local-model.ts`) | yes: renders the runtime's guidance message (`natlang.guidance-request/2`, ts-host `guidanceMessage`) with its template after the leading system message and marks its span (`engine.py` `_guidance`, rl/privileged_context `message_span`) | yes (inherits `_guidance`, `sglang_actor.py:619-621`) | The guidance turn has one definition, the runtime's system message (2026-11-18). Blocked on the fork's capture: it marks privileged tokens only from a pre-tokenized `x_natlang_privileged_block {insert_at, token_ids}` (`tools/server/server-rl-capture.cpp:43-54`), cannot place a writer state in it, and returns no guidance receipt. Next: a fork release (`update_llama_runtime.mjs --fork`) that renders the request's guidance message after the leading system message, flags its span and echoes the receipt, as `message_span` does; the page also needs that release. |
| Decision: score items of one batch concurrently | yes | yes (one engine request) | serial (one execution lock) | yes (2026-11-14) | none |
| Decision: one prefill shared by all options | yes (parent slot checkpoint) | yes | yes | yes: the first option warms the radix cache, the rest run in parallel (each option once since 2026-11-14) | none |
| Decision: single-pass 1-token Decision Head scoring (2026-11-29, `plans/neuralese/MODERN_DECISION_HEAD_20261129.md`: label frame `mode: 'label'`, Granite-Switch Decision LoRA scoped to System-1 only, conformal margin + bucketed temperature + order-symmetric routing; all 1-token continuations scored from 1 logit vector) | **yes on `origin/neuralese` (`fa520b783`)**: 1-slot 1-token fast path in `tools/server/server-context.cpp` (`NATLANG_LLAMA_SINGLE_PASS_SCORE=0` opt-out; live-verified on LFM3-1.7B Q8_0 + 64.4 MB `decision_lora.gguf`, `4.07x` fewer evaluated tokens); awaiting next fork release pin (`update_llama_runtime.mjs --fork`) for default binary | **yes on `origin/neuralese` (`fa520b783`)**: compiles the same `server-context.cpp` with zero glue changes; inherits automatically at the next fork release pin | yes (`serve/native_learning.py` `_score_rendered`: 1 vectorized `stable_softmax.selected_log_softmax` over `base_logits[:1]`, 0 `_native_forward` calls; opt-out `NATLANG_NATIVE_SINGLE_PASS_SCORE=0`; unit test `tests/neuralese/test_decision_head.py`) | yes (`serve/sglang_actor.py` `_sglang_score_bound`: 1 `_sglang_generate` call with `max_new_tokens=1, return_logprob=True, token_ids_logprob=unique_tokens` reading `meta_info.output_token_ids_logprobs[0]`, clean multi-request fallback; opt-out `NATLANG_SGLANG_SINGLE_PASS_SCORE=0`; unit test `tests/neuralese/test_decision_head.py`) | Cut next `werg/llama.cpp-neuralese` release from `fa520b783` and bump the runtime pin (`scripts/update_llama_runtime.mjs --fork`) so managed `llama-server` and `wllama` ship the 1-pass fast path by default |
| Decision: options scored after the reply's sampled reasoning (score item field `reasoning`, the reasoned `readout: decision`; DECISIONS 2026-11-23 "reasoned decisions") | fork 0bee37915 on `neuralese` (token ids equal to the Python reference on 3 items, with `open_reply` too); in the first release built from it (release run 45120615947 queued 2026-11-23 behind the open_reply release run 45117905605) | from the same release (the page scores through the fork's endpoint) | yes (`native_learning.decision_items` `reasoning`) | yes (same rendering; `sglang_score` takes the plan) | move the runtime pin to that release (`scripts/update_llama_runtime.mjs --fork`). Until then the managed server and the page answer without the `reasoning: true` echo: the client refuses the scores (`decision-reasoning-unsupported`), traces it and reads that driver's decisions out instantly (`readout: instant` semantics) |
| Decision: tokens every option shares are prompt, each option scores only its own (2026-11-23; `</think>`, the record's opening, a field step's chosen fields; `NATLANG_DECISION_SHARED_PREFIX=option` opts out) | no: blocked on a fork release, fork af0f93100 on werg/llama.cpp-neuralese branch `natlang-shared-prefix`, not yet on `neuralese` (`server-context.cpp`: the replies' common token prefix joins `n_score_from`, at least one own token each) | no: the same release | yes (`native_learning._shared_into_prompt`; sft_sources rows carry them as `prefix`, `exp0_sft.decision_parts`) | yes (renders through `decision_items`) | merge af0f93100 into `neuralese`, release it and move the pin (`update_llama_runtime.mjs --fork`); until then the fork's option scores carry the shared tokens' log-probability (about -16 nats for LFM3's `</think>`), the same in every option of an item, which every readout cancels |
| Decision: the history renders with the release's template switches (LFM3 `preserve_thinking`) | yes (`llama/server.ts` passes the resolved profile's effective `chat_template_kwargs` as `--chat-template-kwargs`: stock defaults apply only to stock files, explicit overrides also govern scoring) | no: blocked, the vendored wllama applies `default_template_kwargs` to chat completions only (`vendor/wllama/esm/index.js` `createChatCompletion`), so `createNatlangScore` renders a readout's opening assistant turn as `<think></think>` | yes (`serve/chat.py` `bind_history_reasoning`) | yes | a fork release whose score endpoint takes the request's `chat_template_kwargs`, or a wllama build that sends `default_template_kwargs_keys/vals` at load |
| Head logits in FP32 (2026-11-23) | yes (llama.cpp's F32 logits) | yes | yes (`shared_state.logits`; the learner's head in `lfm3_fast`; `NATLANG_HEAD_LOGITS=bf16` opts out) | yes (`--enable-fp32-lm-head`, `serve_native_checkpoint --sglang-head-logits`, attested `serving_engine.head_logits`) | none |
| Score turns with generating slots (fork 0da69f720, ff6e734e3) | yes | n/a (one request at a time) | n/a | SGLang's scheduler; unmeasured | measure decision latency under collection load |
| Prefix-cache hit telemetry | upstream counters | n/a | `natlang_prefix_cache_hits/misses` | `natlang_sglang_prompt_tokens_total` and `natlang_sglang_cached_prompt_tokens_total` (2026-11-14) | none |
| Warm openings kept across restarts | yes (`--slot-save-path`), bound to model/build/layout and effective template contents/arguments; warm attachments explicitly declare rendering identity | yes from natlang-b12076 (`browser/warm-openings.ts`, on by default for a model loaded with its `sha256`; werg/wllama 0095d0f, `capabilities.slotState`): the opening is prefilled once, its slot state saved to OPFS and restored after a reload, keyed by model, engine build, context, slots, GPU/CPU, `swa_full`, template and effective template arguments. LFM3 Q8_0 CPU, 678-token opening, 17 MB state: first call after a reload 5.5 s instead of 98 s, decision scores bit-identical to the saving load | no | no | Python native and SGLang: deliberately not built; the actors restart rarely and their in-process caches already reuse the opening |
| Page serves the stock model with the full sliding-window cache (`swa_full`, as the managed server's `--swa-full`) | yes | yes (`local-model.ts`, 2026-11-14) | n/a | n/a | none. Without it the page continued no earlier prompt past a ~170-token checkpoint, and a decision with a prompt beyond the sliding window aborted the engine (`failed to restore context checkpoint`, a `GGML_ABORT` in `server-context.cpp` when a checkpoint does not fit the SWA cache; also in the vendored natlang-b12074 build): from natlang-b12076 a checkpoint that does not load falls back to re-processing the prompt (fork cab27bfbe) |
| Consume-marker ban on the managed llama-server and the page | from the next GGUF export (`native_gguf` `serving.logit_bias`) | same, through the published model's `request.logit_bias` | yes | yes | Blocked on a GGUF export: the historical natlang-lfm3-5ff07638 GGUF and its manifest predate the ban (`logit_bias: {}`); later `native_gguf` exports and `publish_browser_model.mjs` carry it. The current stock browser default does not claim native-state support. |
| Native writes: `native.text-write`, `native.init-body`, `native.capture` (the learned operators' in-context capture, OPERATORS_RESTORE_20261117.md), `view`, `operator/1` | direct `native.text-write` & `native.capture` on upgraded `llama-server` (automatically preferred by `nativeStateRuntimeOptions` and `memetic_workspace.guidance_binding`); older releases without those capabilities fall back transparently to `grammarWritePort` / `grammarCapture` and `memetic_workspace._grammar_write_text` (`NATLANG_MEMETIC_GRAMMAR_FALLBACK=0` opts out); `native.init-body`/`view`/`operator/1` remain absent from the fork | TypeScript & C++ bindings wired (`BrowserInferenceEngine` `getNeuraleseInfo`, `writeTextNativeState`, `captureNativeState`; `BrowserLocalModel.neuraleseRuntime()` binds `port` and `capture` archiving directly into `nativeStateStore`, gracefully degrading when absent); **vendored `ts-host/vendor/wllama` WASM binary still needs a release bump** via `update_llama_runtime.mjs --fork` once compiled | yes (`engine.py` `native_capture`, `_native_write_text_impl`, `native_init_body`, `view`) | yes (`_sglang_native_capture`, `_sglang_write_text` and `_sglang_init_body` through the fork's capture request; an adapted init-body still runs on the Python model, which the front reloads); Tinker RL proxy (`scripts/neuralese_data/tinker_rl_loop.py`) reverse-proxies `/v1/neuralese/*`, `/tokenize`, `/detokenize`, `/apply-template` to any local native-state backend (`--native-state-endpoint`, `--kb-consumer-endpoint`, `--worker-endpoint`, `--memetic-llama-model`, or `--memetic-student-checkpoint`) | Cut the `werg/llama.cpp-neuralese` + `werg/wllama` release carrying `native.text-write` / `native.capture` and bump the vendored binary + runtime pin via `node scripts/update_llama_runtime.mjs --fork`. `native.init-body`, `view`, and `operator/1` remain Python/SGLang-only |

| Gradients (`natlang:learning`: `POST /v1/neuralese/grad` recorded objectives and derivative programs, native-state and adapter optimizer steps) | no: blocked, llama.cpp has no backward pass through the model or the spliced native state | no: blocked, wllama has no backward pass; the page refuses the module (`ModuleUnavailableError`, `browser/index.ts`) and takes trained states and adapters as `.nz` files | yes (`serve/http.py` `/v1/neuralese/grad`, `serve/native_grad.py`, `serve/native_derivative.py`); conformance: `conformance/neuralese/cases/termination-learning-graph.yaml` `grad-*` and `graph-replay-fixed-choices`, run by `ts-host/scripts/native-conformance.mjs` against `tests/neuralese/learning_conformance_server.py` (2026-11-23) | no: blocked, the SGLang actor serves generation only (no gradient replay endpoint; its weights update by `rebind` from the learner) | train on the Python native engine and hand the results to every engine as native states or adapter files; an engine gains the row with a backward pass |
| Tool arguments decoded under their schema, and a captured reply recording the grammar it was drawn under (result types, tuples included; section "Result schemas: tuples") | decoded: yes (autoparser tool grammar); captured: no, `x_natlang_rl_capture` drops the tool grammar (`server-rl-capture.cpp` `rl_sampling_law`), so a captured reply is unconstrained and its recorded law is the unmasked one the learner scores | the same as the fork | yes, captured as `sampling_law.tool_grammar` | yes, the same | blocked on the grammar engine: the learner replays xgrammar's masks exactly (`tool_grammar.replay_masks`), and llama.cpp's grammar is another implementation of the schema (its token masks are not xgrammar's, e.g. whitespace and string rules), so a fork capture constrained by it could not be replayed exactly. Next: the fork compiles the same structural tag with xgrammar's C++ core in the server and the page build (a fork change and release through `update_llama_runtime.mjs --fork`); no training source reads fork or page captures today (RL, SFT and held collection run on the Python engine and SGLang) |
| Structured JSON readout (`response_format` `json_schema` / `json_object`, used by `readout: json`) decoded under its schema and replayed identically in RL | decoded: yes (`llama.cpp` `oaicompat_chat_params_parse` compiles `response_format` `json_schema` to a grammar; `chatCompletionModelTurn` falls back transparently if an endpoint declines `response_format` with HTTP 400/422); captured RL law: same as tool grammar row above | decoded: yes (`BrowserLocalModel` in `ts-host/src/browser/local-model.ts` forwards `response_format` through `wllamaChatTransport` -> `engine.createChatCompletion`, which passes `data_json` straight into the fork's `oaicompat_chat_params_parse`, with cached automatic fallback if an older/custom engine rejects `response_format`); captured RL law: same as managed `llama-server` | yes (`serve/http.py` validates `response_format`; `serve/engine.py` `_tool_grammar_law` / `_tool_grammar_begin` builds `common.tool_grammar.json_schema_law` as an xgrammar `structural_tag` allowing optional `<think>...</think>` + optional whitespace before strict JSON, or continuing an open `<think>` when the prompt already opened reasoning; masks logits before bans/temperature/nucleus and records `sampling_law.tool_grammar`; opt-out `NATLANG_TOOL_GRAMMAR=0` or `x_natlang_tool_grammar: false`; verified in `tests/neuralese/test_json_readout_grammar.py`) | yes (`serve/sglang_actor.py` shares `_tool_grammar_begin` / `_tool_grammar_law`, sends the exact same `json_schema_law` structural tag via `sampling_params.structural_tag` + `NATLANG_GRAMMAR_PREFIX`, verifies every token through `seq.tool_grammar`, and records `sampling_law.tool_grammar` so `lower_rollout_turns` -> `exp0_sft.law_mask` -> `tool_grammar.replay_masks` -> `lfm3_fast.HeadMask` replays bit-identical masks with zero off-policy drift) | same xgrammar-in-fork blocker as the tool-grammar row above if fork/page RL captures ever feed training directly (training runs on Python native and SGLang today) |
| Hybrid SWA KV, FP8 KV, mixed adapters in one batch | partly | partly | n/a | yes | none needed for CPU hosts |
| Tuned adapter (program-fit LoRA) parity on LFM3 | yes (2026-11-24: greedy 288/288 vs native, one slot); adapted and base sequences in shared batches (`-np 4`): not run | yes (144/144) | reference | crash fixed (fork 7a29eff9ee: the adapted decode graph read a freed attention plan; 192 mixed requests at 64 running with no fault); scores and greedy tokens against the native stack and the merged checkpoint not yet measured on 7a29eff9ee | blocked now: GPU memory. The DGX ledger goes to the aei1 collection and Pop serves aei1's held actor. Run `check_sglang_adapter_parity.py --phase reference` (and `--merged`) on the saved captures (`/mnt/external/adapter-slots-20261124/runs/f3-l4like/captures.json`) when Pop is idle or a ~20 GB DGX slot opens; `check_tuned_lora_llama_parity.py --parallel 4` for llama-server (CPU, ~22 GB peak for the f32 export) |
| Compiled sites (compiler Mode P, `compiler/compiled_site.py`): a site's stack is the header's native state (text-initialized in its real call + the compiler's residual, spliced as stored) and an `xs` core (canonical or learned bank basis); a release is the `tune.build` layout (`compile_release`); the state is consumed `same-base-adapter-state` (the runtime declares it for a tuned call's soft states; undeclared, native and SGLang re-encode the header text under the adapter and drop the residual). **KB-distilled compiled sites** (`compiler/kb_distill.py`, `scripts/neuralese_data/distill_kb_to_compiled_site.py`, schema `natlang.kb-distill-teacher/1`, opt-in `run_t2.py --kb-teacher-manifest`) optimize only `CompiledSiteHead` (+ optional `LearnedBankBasis`) on a frozen backbone and emit this exact same `soft:instructions` + `xs` adapter release, so they inherit full 4-engine parity (`native`, `sglang`, `llama-server`, `wllama`) with zero engine changes and bit-exact zero cross-program drift when detached | served by `--native-state` + the tuned-fit GGUF LoRA (FP32, applied factored). real weights (cde55352685b, release `t2-smoke3`, greedy 32 tokens, natlang f0073246a: after 836fc32d5): 32/32 compiled and base, prompt tokens equal natlang's, on b536c7379 x64 (g4b), natlang-b12096 x64 (g4b) and natlang-b12096 linux-arm64 (DGX); the reference's first near-tie (step 6, margin 0.021) is kept | same file formats (`native_states` + LoRA blob); not measured: `check_compiled_site_parity.py --phase page` cannot load the 3.47 GB BF16 natlang GGUF in headless Chromium (the fetch to a Blob fails, `TypeError: Failed to fetch`, also as three gguf-split shards; the vendored build is memory64 with a 4 GiB maximum). The pin-bump smoke on the stock LFM3 Q8_0 passes (`wllama_smoke.mjs`, natlang-b12096: same ranking on 5 items, largest gaps 0.26-0.63 nats, tuple grammar) | reference: training runs `native_graph_gradient` with the compiled tensors as overrides; no-grad serving applies adapter stacks factored in FP32 (`native_adapters.inference_factors`, opt-out `NATLANG_FACTORED_LORA=0`) and the low-rank delta on the batch-invariant FP32 kernel (7936c09b7, opt-out `NATLANG_INVARIANT_LORA=0`): before it, cuBLAS TF32 chose its reduction by row count, so the engine's chunked prefill (state splice, 1-token markers) and 1-token decode differed from the one-pass graph by up to 0.24 nats per step on the compiled arm only. real weights (cde55352685b, release `t2-smoke3`, greedy 32 tokens, natlang f0073246a: after 836fc32d5) before 7936c09b7: 6/32 on g4b (split at the 0.021 tie); after it on the DGX: 32/32 both arms, per-step |dlogp| 0.0 on the compiled arm (was 0.239 there with the opt-out); the g4b rerun is not done. Base-arm decode differed by 0.12-0.22 nats per step under the checkpoint's `source-v1` profile (its FFN projections on HF `nn.Linear`, cuBLAS by row count); since ac348293f `source-v1` FFN runs `_fixed_ffn` (opt-out `NATLANG_INVARIANT_FFN=0`; SGLang's native projection policy follows, fork 8b9418a4e2): DGX base arm per-step |dlogp| 0.165 -> 0.0 at all 16 steps, 32/32 both arms | same release through the front (state as a store file, cores in an adapter slot); real weights (cde55352685b, release `t2-smoke3`, greedy 32 tokens, natlang f0073246a: after 836fc32d5): 32/32 compiled and base, the state spliced (`same-base-adapter-state`) | page: the BF16 model does not load in Chromium (column 2); next: a page path for models above the Blob/memory64 limits, or a tolerance-scored Q8_0 arm. Python native: the g4b rerun on 7936c09b7 (`/content/natlang-work/cmp-modep/chain6.sh`) |
| Live Mode-P T3 site compilation (`POST /v1/natlang/compile-site`, `GET /v1/natlang/compile-site/health`, `ts-host` `createHttpJitConfig` / `--compile-site-url` / `NATLANG_COMPILE_SITE_URL`, opt-out `NATLANG_COMPILE_SITE=0`) and `TensorStore` shared-basis `B C A` slots (`NATLANG_SHARED_BASIS_BCA`, opt-out `NATLANG_SGLANG_SHARED_BASIS_STORE=0`) | no: blocked on a fork primitive — llama.cpp loads static GGUF LoRAs at startup (`--lora-init-without-apply --lora-per-sequence`, `model/lora-scales.ts:11`) and has no live per-call adapter registration or shared-basis `[R, R]` core slot loader; compiled sites serve statically as GGUF LoRA + `--native-state` (row above) | no: same fork/WASM blocker (`vendor/wllama` loads static LoRA + `native_states` Blobs at load); `@natlang/browser` exports the portable `createHttpJitConfig` client (`ts-host/src/runtime/jit.ts`) for browser hosts talking to a remote native/SGLang actor | yes: co-hosted via `serve_native_checkpoint.py --t3-compiler-state` + `serve/http.py` sharing `engine` and `engine.store` with zero duplicate model copy (or standalone `compiler/t3_server.py`); serves compiled `xs` adapters via `native_adapters.inference_factors` and compiled `.nzs` via `same-base-adapter-state`; thread-safe readonly SQLite HKB worker preserves `check_same_thread=True` | yes: co-hosted via `serve_native_checkpoint.py --t3-compiler-state` sharing `engine.store` (default `--t3-device cpu`), auto-exporting FP32 `{module}.U`/`{module}.V` (`serve/shared_basis_bca.py`, block-diagonal packing for fused `qkv_proj`/`gate_up_proj`) to `shared_basis_fp32.safetensors`; `SglangEngine` automatically resolves matching `TensorStore` `xs` adapter IDs (`[{'id': 'nnt1_...', 'scale': s}]`) into `NATLANG_SHARED_BASIS_BCA` per-request `[R, R]` core slots (`mode: 'shared_basis'`, CUDA-graph safe, radix cache isolated via `adapter_cache_key`, `bound_execution` active for RL captures); mismatched bases fall through cleanly | fork/page: add a live shared-basis core loader + HTTP adapter registration endpoint in `werg/llama.cpp-neuralese` (and wllama release via `update_llama_runtime.mjs --fork`) if local CPU/WASM hosts need online per-call compilation without static GGUF export |
| Dynamic Stage-C HKB: Mode-W window-exempt RoPE-free prefix memory slots (`MEMORY_BLOCK_ID = -2`) and blockwise mid-episode `B C A` updates (`plans/NATLANG_COMPILER.md` §4.4, W4.2; hindsight-kb `NativeLFMDecoder`, research only) | library cells only (fork e8552cc50, natlang-b12096): `LLAMA_POS_MEMORY` cells hold exact imported K/V when a registered state span is decoded there (`tests/test-pos-memory.cpp`: bit-equal to the same span at position 0 in the window, mask-checked past it); no server request, native-state file or splice places them, and nothing serves the Mode-W output gate `tanh(gamma)` (`plans/NATLANG_COMPILER.md` §4.4) or per-block `C` swaps | the same library code (from the same release); no API places memory | no (the Python native engine does not run it; only hindsight-kb's decoder does) | no | blocked: no trained Mode-W reader exists yet (Recipe T2 trains Mode P first); no engine accepts Mode-W memory in a request, and none serves the output gate (memory enters attention ungated) or per-block `C` swaps. Next, once a Mode-W reader beats its shuffled control: a request/state form for memory slots and the gate in the native engine, SGLang (`serve/sglang_actor.py`), the fork server (on the existing cells) and the page together, with an end-to-end real-weights parity check of a Mode-W release on each |
| Inline image intangibles (`Image` values: `\uE004nzi1_<id>\uE005` sentinels expanded into OpenAI-compatible `image_url` data-URL parts by `ts-host/src/native/image.ts` + `neuralese.ts` `encodeMessages`; opt-out `NATLANG_INLINE_IMAGES=0`, display opt-out `NATLANG_RAW_IMAGE_DISPLAY=1`) & visual-presence-gated Vision Bridge LoRA (`--visual-lora-rank`, default `32` in `vision/align_projector.py`, opt-out `0`) | no (default text-only GGUF): managed `llama-server` (`model/local-server.ts`) advertises `images: false` because no `--mmproj` vision projector or visual-gated LoRA is bundled/loaded for LFM3; `agent.ts` degrades gracefully to a crisp one-line summary while keeping full `.bytes`/`.width`/`.height` JS access in `eval` | no: `BrowserLocalModel` (`browser/local-model.ts`) advertises `images: false` — vendored `wllama` has no `mtmd`/vision projector WASM build or projector GGUF loaded; `agent.ts` degrades gracefully to a plain-text summary while `eval` keeps full binary `Image` access | **yes (`--vision-bridge PATH`, `--engine native`)**: `Lfm3VisionBridge.encode_image` (`vision/bridge.py`) decodes `image_url` data URLs into `vision_embeddings`, `serve/engine.py` attaches any checkpoint `visual_lora_state` once at init via `VisualGatedLoRALinear`, isolates prefix-cache keys and batched decode rounds (`_native_round`) by `has_vision_embeddings`, and activates visual LoRA strictly across multimodal prefill, decode, and multi-token decision scoring (`serve/native_learning.py` `_score_rendered`) while keeping text-only prompts bit-exact (`max_diff == 0.0`, zero extra arithmetic), `serve/http.py` advertises `"native.images": true` and `vision_bridge.visual_lora_rank` when loaded (501 `native-images-unavailable` when unloaded), and `serve_native_checkpoint.py` loads `vision-bridge.pt` via `--vision-bridge` / `--vl-base` / `--vision-bridge-strict-sha` | no: `serve/sglang_actor.py` has no multimodal vision projector / `inputs_embeds` forwarding or visual-gated LoRA on the LFM3 fork (`werg/sglang-natlang`), `serve_native_checkpoint.py --vision-bridge --engine sglang` fails closed, and `http.py` enforces `501 native-images-unavailable` | SGLang: add multimodal `inputs_embeds` forwarding and per-request visual-LoRA slot gating in `serve/sglang_actor.py` and `werg/sglang-natlang`. Managed `llama-server` & in-page `wllama`: export the trained vision bridge as a `mmproj` GGUF (+ per-request visual LoRA GGUF at scale 0 for text-only), wire `--mmproj` in `llama/server.ts` and `mtmd` WASM support in `werg/wllama`, then flip `images: true` when a projector is loaded |

Finite decision generation (2026-11-17): when no scored readout is available, the shared TypeScript agent sends the
same encoded decision messages through ordinary ModelTurn generation with `tools: []`. Managed llama-server, wllama,
Python native and SGLang use their existing generation route; no new serving field, probability approximation or
engine-specific implementation is introduced. Generated receipts bind generation graph nodes, not scored decisions.

Second reasoning close (2026-11-19): a reply that writes `</think>` again after its reasoning closed is answered by the
shared chat adapter (`ts-host/src/model/chat-completion.ts`, `secondThinkClose` in `native/tool-markup.ts`) with a
one-sentence error, nothing run. No engine changes: each splits the reply at its first close and returns the rest,
second close included, as content. Managed llama-server and the page: the fork's autoparser (`reasoning(until("</think>"))`
then content, `common/chat-auto-parser-generator.cpp` 137-167); Python native and SGLang: `serve/chat.py` `build_message`
(`partition("</think>")`) and the streaming split in `serve/http.py` (`tests/neuralese/test_lfm3_format.py`
`test_a_second_think_close_reaches_the_client_in_the_content`). The page loads its model with thinking off
(`browser/local-model.ts` `reasoning: false`: the prompt already closes an empty think block), so any `</think>` it
generates is a second one. The parser starts from the generation prompt's suffix from `<think>` (`p.prefix(generation_prompt,
reasoning_start)`, line 133), so the prompt's own `<think></think>` is the parsed (empty) reasoning block and a generated
close stays in the content there too (read from the code; not run against a page build).

### Source graph loading and generated module ownership

The project compiler, named-function loader and callable-folder loader use one synchronous source-load session
(`runtime/source-session.ts`). The session shares completed named records and parsed portable type aliases within
that immutable input, then releases its cache. A later load re-reads its source revision; private callable children
retain their lexical owner. `SourceFiles.sourceGraphReuse=false` or `NATLANG_SOURCE_GRAPH_REUSE=0` opts out.

Reachable public NL dependencies receive independent declarations rather than repeated inline copies of their
entire hierarchy. The existing `inlineUses` compiler option / `NATLANG_INLINE_USES_DECLARATIONS=1` retains the
reference declaration mode. Emitted NL wrappers and inline callable contexts import an owner-local generated record
graph; shared aliases are transported once and reconstructed into separate record maps. Only serializable frontend
products can be shared by Host's `NativeCompilerProducts`; runtime services, module instances and model state are
never shared. `inlineRecords:true` / `NATLANG_INLINE_SOURCE_RECORDS=1` retains inline record emission.

These mechanisms are common compiler/runtime code used by Node, Workerd, browser/wllama, Pi and llama CLI SDKs.
Managed llama-server, Python native and SGLang receive model requests from that runtime and do not load source
records or implement compiler emission. The five Vibe SDK vendors must stage the same Core revision. Actual compiled
Node and Workerd tests exercise diamond dependencies, inline contexts, source edits, lexical types, cycle rejection,
record opt-outs and exact native child lineage; an actual Node ESM import covers the separate ESM graph module.

## Eval scope checks (2026-11-25)

Named, inline and module-owned calls use the shared TypeScript host preflight before effects; engine backends only consume the resulting model requests. Unknown runtime value names now reject there, with actual injected/saved helper bindings preserved (`checkEvalBindings:false` opts out of ordinary-name checking). Scope priming shows admitted callables and services without advertising unavailable services' owner names. Node and Workerd plus Luna/Pi translation are checked model-free; no engine-specific authority or sampling change. Inventory and explicit unchecked areas: [eval scope binding repair](../plans/EVAL_SCOPE_BINDINGS_20261125.md).

## Inline image intangibles (`Image` values)

Binary `Image` values (`ts-host/src/native/image.ts`: `NatlangImage`, `imageFromBytes`, `FileHandle.readImage`) behave as ordinary typed binary structures inside JS/TS `eval` (direct `.bytes: Uint8Array`, `.mimeType`, `.width`, `.height`, `.byteLength`, `.id`, `.toDataUrl()`, pure-JS PNG/JPEG/GIF/WebP header sniffer, cross-realm `node:vm` + Browser compatible) while rendering inline in prompts and code-expressed variable listings (`const img: Image = <sentinel>;`, arrays, records, opening arguments, `Stored local`) via a compact private-use sentinel (`\uE004nzi1_<52-base32>\uE005`, zero collision with Neuralese `\uE000..\uE003`) backed by a per-runtime `ImageRegistry`.

- **Preview/cutoff & `eval` hygiene:** `displayLengthWithSentinels` and `literalFits` (`ts-host/src/native/cutoff.ts`, `neuralese.ts`, `pages.ts`, `agent.ts`) charge `IMAGE_SENTINEL_DISPLAY_CHARS = 16` per image sentinel (`NATLANG_RAW_SENTINEL_BUDGET=1` opts out) so arrays/records of images stay inline, and `avoidSentinelSplit` guarantees `cutText` never splits inside `\uE004...\uE005`. Inside `eval` (Node + Browser `realm.ts`), `console.log(img)` and `JSON.stringify(img)` emit a crisp one-line summary instead of dumping raw byte numbers (`NATLANG_RAW_IMAGE_DISPLAY=1` opts out).
- **Wire transport & opt-out:** `encodeMessages` / `textToParts` expand image sentinels into OpenAI-compatible `{ type: "image_url", image_url: { url: "data:<mime>;base64,..." } }` content parts at the exact position when the driver advertises `supportsImages(driver)` (`images: true`) and `NATLANG_INLINE_IMAGES !== "0"`. External OpenAI-compatible vision endpoints (`model/openai-compatible.ts`) and `neuraleseServerModelTurn` carry them cleanly; text-only drivers (`!supportsImages(driver)`) and `NATLANG_INLINE_IMAGES=0` replace sentinels with the crisp plain-text summary so no private-use characters leak and `eval` binary inspection still works.

| Engine | Inline `image_url` status | Blocker | Next action |
|---|---|---|---|
| Managed `llama-server` | not loaded (`model/local-server.ts` sets `images: false`; degrades cleanly to text summary) | No `--mmproj` vision projector GGUF is exported or passed by `llama/server.ts` for LFM3 | Export the trained vision bridge as a `mmproj` GGUF, wire `--mmproj` + projector detection in `llama/server.ts`, and flip `images: true` when a projector is loaded |
| In-page `wllama` | not loaded (`browser/local-model.ts` sets `images: false`; degrades cleanly to text summary) | Vendored `ts-host/vendor/wllama` WASM build does not include `mtmd` multimodal projector support or a browser projector asset | Enable `mtmd` in `werg/wllama` + fork release (`update_llama_runtime.mjs --fork`), load projector Blob in `BrowserLocalModel`, and flip `images: true` when loaded |
| Python native engine | **yes (`--vision-bridge PATH` on `--engine native`, including visual-presence-gated LoRA)**: `serve_native_checkpoint.py` loads `Lfm3VisionBridge` (`vision/bridge.py`), `serve/engine.py` attaches any checkpoint `visual_lora_state` once at init via `VisualGatedLoRALinear`, isolates prefix-cache keys and batched decode rounds by `has_vision_embeddings`, and activates visual LoRA strictly for multimodal prefill, decode, and multi-token decision scoring (`serve/native_learning.py` `_score_rendered`) while keeping text-only prompts bit-exact (`max_diff == 0.0`, zero extra arithmetic); `/v1/neuralese/info` advertises `"native.images": true`, `vision_bridge.visual_lora_rank`, and capability `"native.images"`; returns HTTP `501 native-images-unavailable` when unloaded | none (CPU tests in `tests/neuralese/test_native_image_parts.py` and `test_vision_bridge.py`) | Add real-weights multimodal parity checks once a trained visual-LoRA `vision-bridge.pt` checkpoint is published |
| SGLang actor | not loaded (`serve_native_checkpoint.py --vision-bridge --engine sglang` fails closed; `http.py` enforces `501 native-images-unavailable`) | `werg/sglang-natlang` does not yet support multimodal `inputs_embeds` forwarding for LFM3 | Add multimodal `inputs_embeds` forwarding in `serve/sglang_actor.py` and `werg/sglang-natlang` |

