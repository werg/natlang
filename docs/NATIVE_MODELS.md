# Experimental checkpoint deployment

This research guide describes loading and exporting native checkpoints. A successful export or model load does not
establish task quality or release readiness; the experimental trained models are not presented as supported automation
releases. For ordinary use with existing models, start with [Running programs](RUNNING_PROGRAMS.md) and configure a real
decision model for finite decisions.

The commands below use the ordinary CLI, with checkpoint sources supplied by the local research environment.

## One-time setup

```sh
natlang setup --native lfm-latest --gguf q8_0      # pin the newest checkpoint; also export it for llama.cpp
natlang serve --profile lfm-latest                 # optional: keep the model loaded between commands
natlang run applications/evidence --profile lfm-latest
natlang call triage/classify.nl --profile lfm-latest-gguf --inputs ticket.json
```

`SOURCE` for `--native` is a checkpoint file, a JSON pointer to one, or a name from `nativeSources` in
the local model-profile configuration (`~/.config/natlang/config.json` on Linux;
see [local configuration](LOCAL_CONFIGURATION.md)):

```json
{ "nativeSources": {
    "lfm-latest": "/path/to/lfm/current-recovery.json",
    "mellum-latest": "/path/to/mellum/current-recovery.json" } }
```

A pointer names its file as `local_full_state`, `checkpoint` or `path` (with `sha256`, `bytes`, `global_step`), the
format the training supervisors already maintain. Setup:

1. verifies the source against its pointer's SHA-256 and pins an exact copy (the trainers' verified copy,
   `train/checkpoint_offload.py`) as `<data dir>/native-models/<sha256>.pt` (`NATLANG_NATIVE_MODELS` moves it), so a
   learner rewriting its own file never changes what runs, and the pin keeps the training checkpoint's identity, which
   tuned releases and RL receipts bind;
2. prepares the pin's compact actor view once (`python -m natlang_neuralese.model.native_bundle actor-view`: the exact
   actor tensors without optimizer, RNG and exposure state, verified by a safe reread) under
   `native-models/actor-views/<sha256>/`; the server loads it under the complete checkpoint's identity (measured on
   the LFM tuning base: 13 s and 2.4 GiB host peak instead of about 2 minutes and 8 GiB). The complete pin stays the
   source for tuning and optimizer endpoints; a missing view falls back to it;
3. writes the profile (named after the source, or `--profile NAME`): `native.checkpoint`, `sha256`, `actorView`, the
   source's training checkpoint hash and step, and the checkout's `.venv-neuralese` interpreter;
4. with `--gguf q8_0|bf16|f32` (or when a `NAME-gguf` profile already exists, in its format), exports the same
   weights for llama.cpp (below) as profile `NAME-gguf`;
5. removes the superseded pin (with its view and GGUF export) once no profile names it. `--default` makes the profile (the GGUF one with `--gguf`)
   the default.

Rerun the same command to move to a newer checkpoint. Every run says when the source has a newer one:
`natlang: lfm-latest has a newer checkpoint (step 40500; profile lfm-latest pins 40128); run natlang setup --native lfm-latest to use it`.

## The default model of a fresh install

Without a configured profile, natlang runs the stock instruction model `LiquidAI/LFM3-1.7B` (Q8_0) on managed
llama.cpp. Repository-trained checkpoints remain an explicit research choice. The stock GGUFs are listed in `ts-host/src/llama/model-catalog.ts`, pinned to
one repository revision and checked by size and SHA-256 (Q4_K_M, Q5_K_M, Q6_K, Q8_0, BF16); a profile picks another
with `"local": { "stock": "lfm3-1.7b-q4_k_m" }`, and `natlang setup` downloads the selected one. Their chat template is
the GGUF's own, extracted verbatim to `models/templates/LFM3-1.7B.jinja`, and they are served greedily with reasoning
kept in the history (the settings of the base evaluation). Use the runtime pinned by this checkout or an explicitly
configured compatible binary (`NATLANG_LLAMA_SERVER`, `local.server`). `natlang runtime status --json` reports
runtime discovery and compatibility.

The browser library's built-in fallback (`ts-host/src/model-default.ts`, `BROWSER_MODEL_RELEASE`) is the pinned
stock LFM3 Q4_K_M model, matching the public Pages build. An explicitly published local catalog retains precedence.
Use `node scripts/publish_browser_model.mjs --stock-default lfm3-1.7b-q4_k_m` to regenerate the stock fallback from
its verified catalog metadata without downloading weights or uploading a release. See
[browser setup](../ts-host/playground/README.md). Neither publication nor successful loading establishes model quality.
To publish a reviewed browser export, replace the example export directory and release name with the actual local
artifact and intended release identity:

```sh
node scripts/publish_browser_model.mjs \
  --native-gguf "/path/to/native-models/gguf-SHA12" \
  --release "natlang-lfm-step-STEP"
```

This verifies the file against its export manifest, uploads it, and regenerates `model-default.ts`; the generated
file and template belong in the same reviewed change. On a shared machine, run the publication command through the
memory ledger with its required environment and credentials explicitly passed. Tuned programs still run on the
checkpoint they were tuned on.

## From a TypeScript host

`natlangRuntime()` from `@natlang/node` gives a host the runtime `natlang run` configures, from the same profiles:

```ts
import { natlangRuntime } from '@natlang/node';
import { route } from './triage/route.nl';

const natlang = await natlangRuntime({ programRoot: import.meta.dirname });   // profile: NATLANG_PROFILE or the default
const lane = await natlang.runtime.run(() => route(ticket));
await natlang.close();                                                          // stops the servers it started
```

It runs a tuned program's release on the checkpoint it was tuned on (pinning it when needed), uploads the release to
the native server, starts and stops natlang-owned servers, wires the profile's `escalate` teacher and its examples,
and prints the same one-line notices as the CLI on `log`. Options: `profile`, `provider`/`model`, `weights: false`
(untuned), `escalate: PROFILE | false`, `environment`, `log`, and `runtime` for further runtime options (services,
trace, refinements). `prepare()` starts the model server ahead of the first call. `createNatlangRuntime` remains for
hosts that wire the model themselves.

## The two backends

| Profile | Backend | Use |
| --- | --- | --- |
| `NAME` | native reference server (`natlang_neuralese.serve`), started on demand | Exact native execution: Neuralese production and import, tuned adapters and soft states, RL sampling receipts. |
| `NAME-gguf` | managed llama.cpp with the exported GGUF | Faster ordinary-token execution: no Neuralese production. |

**Native server.** The first model call starts the server for the pinned checkpoint on a port derived from it, or
reuses a server already serving exactly that checkpoint (identity from `/v1/neuralese/info`); the command that
started it stops it. Loading takes about two minutes for LFM, so `natlang serve` keeps it running for later commands
until Ctrl-C. On a shared machine, `native.launcher` and `native.stop` start it through a service manager, e.g. the
DGX memory ledger. Replace the interpreter and checkout placeholders below with absolute paths from your local
configuration; JSON command arrays do not expand shell variables. Choose a measured memory budget for the model
and preserve the deployment's reserve (the value shown is illustrative). Pass required environment explicitly as
described in [shared training hosts](../DEV_SETUP.md#shared-training-hosts).

```json
"launcher": ["/path/to/python", "/path/to/natlang/scripts/memory_ledger.py", "run", "--unit", "{unit}",
             "--budget-gb", "14", "--wait", "900", "--"],
"stop": ["systemctl", "--user", "stop", "{unit}.service"]
```

Other `native` settings: `device`, `dtype`, `memoryGb`, `contextTokens`, `port`, `storeDir`, `args`,
`startTimeoutMs`, and `prefixCacheGb` (below).

**GGUF.** `export/native_gguf.py` merges the learned sparse vocabulary rows (role markers and reasoning boundaries)
into the backbone's embedding and readout, which is exact for ordinary tokens, and exports the tokenizer's own chat
template with the backbone's pinned history-reasoning arguments. The GGUF also carries the low-rank producer adapter
(`natlang_producer_down/up`), the role markers (`natlang.produce_open` …) and the native identity states carry
(`natlang.identity.*`: the float32 identity for an f32 file, the bfloat16 one the native server uses on CUDA
otherwise). The fork applies the adapter inside producing spans and captures their state
(`scripts/neuralese_data/check_llama_producer_parity.py`), and llama-server speaks the native-state protocol: it
declares the identity at `/v1/neuralese/info`, stores states at `/v1/neuralese/native-states/<id>` in the reference
server's exact encoding, consumes `native_state` parts (receipts in `native_state.imports`) and returns produced states
as parts (`scripts/neuralese_data/check_llama_native_state_protocol.py`). Until natlang's llama.cpp driver archives
produced states, the profile still bans the producer's opening marker (`logit_bias`) and stays in ordinary tokens.
`manifest.json` records the checkpoint, the merged rows and each file's identity.
The profile also sets `temperature: 0`: the native server decodes greedily by default, llama-server samples at 0.8.
`local.server` selects the llama-server executable (for example a CUDA build; the managed default may be a CPU
build, which takes about 16 s per 4.5k-token natlang turn on the DGX).

Measured on LFM step 40128, 16 recorded ticket-routing requests (median 5,586 prompt tokens), greedy:

| Backend | Replies identical to native | Median seconds per call |
| --- | --- | --- |
| native, prefix cache on | (reference) | 4.5 |
| native, prefix cache off | 16/16 | 6.8 |
| llama.cpp f32 GGUF | 16/16 | 3.5 |
| llama.cpp bf16 GGUF | 14/16 | 2.7 |
| llama.cpp q8_0 GGUF | 15/16 | 2.0 |

`scripts/native_replay.py TURNS.jsonl --endpoint A --endpoint B` reproduces such a comparison from recorded natlang
requests (tune collection writes `*.turns.jsonl`).

## Prompt-prefix reuse

Calls of one function share long rendered instructions and differ in a short tail. With `--prefix-cache-gb` (the
managed native profile's default is `prefixCacheGb: 2`), the native server prefills fresh prompts on a fixed token
grid and keeps the state after each block, keyed by the exact prefix and the active adapters; a later call resumes
from its longest stored prefix. The resumed computation is bitwise the one a fresh prefill on the same grid performs
(`tests/neuralese/test_serve_prefix_cache.py`). The grid differs from the server's default single-chunk prefill, so
it is opt-in for servers whose numerics are bound elsewhere (training actors, RL rollouts). `/metrics` reports hits
and reused tokens. llama.cpp keeps its own per-slot prompt cache.

## Guided generation

On natlang's own backends (the native server and the managed llama.cpp fork) `natlang run` and `natlangRuntime()`
turn on guided generation: tool-call names are constrained to the offered tools, and eval code is checked line by
line for repetition, redeclaration and TypeScript syntax, with rollback and retry. A profile's
`"runtime": { "guidance": false }` turns it off, and an object (`{ "repeat": 3, "retries": 2 }`) tunes it. Other
backends ignore the field. Runtimes built directly with `createNatlangRuntime` (evaluators, training actors) keep their
own explicit setting.

## When the student fails: escalation

```json
"lfm-latest": { "native": { ... }, "escalate": "teacher" }
```

`teacher` is an existing local model profile; its endpoint, credentials and decision scorer are configured for
that deployment. With `escalate` (or `--escalate PROFILE`; `--escalate none` turns it off), the running model can call `escalate`
with its reason, evidence, attempted work and remaining subproblem. An explicit `blocked` or `failed` result with a reason, a failed model request, or four identical actions
with identical failures also hands off when a fallback is available. The next explicitly configured profile continues the same invocation, scope and transcript;
committed effects are not replayed. A profile may name its own fallback, forming a bounded, cycle-free chain. Each
handoff prints one line and records the actors and report in the call graph:

```
natlang: classify handed off from lfm-latest to teacher
```

A wrong but well-typed answer is not a failure; escalation does not catch it. A handoff does not reset limits:
`limits.maxModelRequests` and `limits.maxModelTokens` reserve logical model calls and generation tokens across a task's
invocation graph, including concurrent children; forced source-text writes count as calls with zero sampled tokens.
A decision scorer can dispatch multiple underlying requests and generate unused tokens while obtaining scores.
Its optional `DecisionScores.work` receipt reports that physical work after execution; these graph limits do not
admit or cap scorer-internal work. The trace and call record keep physical scoring totals separate, with missing
counts shown as unknown. Use a serving gateway that admits each underlying request when a physical hard cap is required.
Native views reserve the remaining shared allowance, limit each chunk or combine write, and return exact usage even
when the allowance ends partway through a view. Servers must advertise `view.budget/1` to run views under these limits;
an older server keeps the ordinary argument preview. Cross-model soft inputs are rendered from their exact stored
source text with provenance; missing source text and model-specific adapters stop the handoff with a diagnostic.
Use only an owner-authorized fallback profile; each turn retains its actual actor identity.

Training keeps completion quality separate from reporting. A terminal `blocked` or
`failed` report can receive at most 0.02 auxiliary credit when its reason quotes an
actual linked tool-error line. Unsupported claims receive none. This does not
prove the task impossible or count as success. Reporting-only differences remain
small and receive bounded auxiliary-only optimizer scaling; they are never
normalized into a full outcome reward. Mixed-actor escalations retain their graph
for diagnosis and verified teacher use, but cannot masquerade as same-policy RL.


When the run ends, the input of each escalated root call of a program function joins that program's
`examples.json`, without an expected result (the teacher's answer is not a verified oracle), in a group
`escalations-<day>-<tester>`; an input already listed is left alone (`NATLANG_ESCALATION_EXAMPLES=off`, or
`escalationExamples: false` in `natlangRuntime`, turns this off). The next `natlang tune` collects and verifies them
like any other root.

## Turning test sessions into training data

`natlang traces good CALL`, `natlang traces bad CALL [--expected JSON]` and `natlang traces fix CALL --expected JSON`
annotate a recorded call and add it as a root example to its program's `examples.json`, grouped per tester
and day so one session's calls stay on one side of every split (docs/TUNING.md "Examples from testing"). Protected
examples are never rewritten. `natlang tune --incremental` then refits on them.

Each example records its `producer`: the model that produced the recorded output (`good`), or `tester` (`fix`). Once
tuning is configured, `good` refuses an output from a model that is neither a tuning teacher (`tune.teacher`,
`tune.teachers`, or the student profile's `escalate`) nor one of our native profiles' models, so an unauthorized
model's answers never become training labels; give the answer yourself with `fix --expected JSON`.

## Tuning without configuration

`natlang tune DIR` needs no `tune` block: without a configured student, the student is the native profile natlang
runs (`NATLANG_PROFILE`, else the default; a `-gguf` export stands for its native profile, else the only native
profile). Its pinned complete checkpoint is trained with the checkout's `.venv-neuralese` interpreter, releases are
served through that profile (native backend), and its `escalate` profile is the teacher. The exact base identity is
what the profile's server reports: `natlang tune` starts the server once and the pin index remembers it. A partial
`tune` block (recipe, rounds, execution limits, an explicit teacher) still applies.

When the release a program runs is older than its profile's checkpoint, the run says so:

```
natlang: ticket-routing runs its tuned release b0a4faf8b5e7 on the checkpoint it was tuned on (fe6740d1cda3, step 39495) instead of lfm-latest; --no-weights runs lfm-latest untuned; lfm-latest is at step 40593: natlang tune DIR retunes on it
```

## Status: natlang doctor

`natlang doctor [--profile P] [--program DIR]` adds to the installation check: the profile's native pin (step, a
newer checkpoint behind its source, actor view, known identity, whether its server is running), the escalation
teacher, the tuning setup (or why it is unavailable), and for a program (`--program`, or the current directory when it
has tuning state) its active release, the base it runs on, examples waiting for `natlang tune` (with expected results,
from escalations) and when to retune.

## Tuned programs run on the model they were tuned on

A program's active tune release (`.natlang/tune/active.json`) binds its adapters and soft states to the exact
checkpoint it was tuned on (the release's `base`). `natlang run` and `natlang call` on such a program serve that
checkpoint, whatever the default profile names:

```
natlang: ticket-routing runs its tuned release b0a4faf8b5e7 on the checkpoint it was tuned on (fe6740d1cda3) instead of teacher; --no-weights runs teacher untuned
```

The checkpoint is found as a pin, through the program's own tune job plans (which record the student checkpoint),
or behind a `nativeSources` pointer, and pinned on first use; `natlang setup --program DIR` pins it ahead of time.
The native server takes its launch settings (interpreter, launcher, device) from the selected native profile, or the
first configured one. A native profile on another checkpoint is rebound the same way. An explicitly selected
non-native backend (`--profile`, `--provider`, `NATLANG_SERVER`) is kept and runs the program untuned with a notice,
and `--no-weights` runs the selected model untuned for comparison. A release whose base is nowhere available runs
untuned, with a notice naming the missing checkpoint.

On llama.cpp: when the native profile has a GGUF sibling (`setup --native --gguf`), tuning also exports every adapter
as a GGUF LoRA converted against that export (its manifest's `hf_config`), and a tuned program run on the GGUF profile
stays on llama.cpp, loading the release's LoRA per request (`--lora-per-sequence`), instead of moving to the native
server. That holds only when every adapter (and soft state, which needs the fork's `--native-state`) was exported for
exactly the profile's GGUF file; otherwise the program moves to its native base as above. Checked on the step-40658
checkpoint with random LoRA factors on an attention, a conv-projection and an MLP target: native execution and
llama.cpp on the f32 export gave the same greedy tokens with and without the adapter (top-token probabilities within
0.011), and the adapter changed the output. The Neuralese producer is not represented in GGUF: programs that produce
native state need the native server.

Tuned turns cost about the same as untuned ones: forward-only adapted execution builds each adapter stack's effective
weights once and reuses them for every token and call (`model/native_adapters.py` `InferenceReplacementCache`,
bitwise the uncached actor). Rebuilding them per token had made LFM decode 35x slower (2.5 s instead of 72 ms per
token with three stacked adapters). The cache holds about 1 GiB per stack for LFM2.5; `NATLANG_ADAPTER_CACHE_GB`
(default 4, 0 off) bounds it.

## Mellum

The same commands work for Mellum (`mellum-latest`); the GGUF export supports HF backbones only, so Mellum runs on
the native server. Its 12B weights need far more memory than LFM; on the DGX, give the launcher a budget measured
from an actual load before testing alongside training.

## LFM3

The `lfm` line is moving from LFM2.5-350M to `LiquidAI/LFM3-1.7B` (plans/neuralese/LFM3_PORT_20261028.md). The commands
above are unchanged: a native checkpoint reports its architecture (`lfm3`), the server's dialect is
`native-state/lfm3`, and a state written by an LFM2.5 checkpoint (`native-state/lfm2`) is a different model identity
that an LFM3 server does not splice. The profile names (`lfm-latest`, `lfm-latest-gguf`) follow whichever lineage the
source file in `setup --native` points at; the identities each lineage records (`lfm2:<inventory sha>` or
`lfm3:<inventory sha>`, tokenizer fingerprints, production directories) are declared in one place,
`natlang_neuralese/common/line_backbones.py`, so LFM2.5 checkpoints and their data keep validating.

- The CLI default is stock LFM3-1.7B. The browser library's pinned LFM3 step-0 export and the public site's stock
  model are separate selections, described above. `scripts/publish_browser_model.mjs` derives the producer-marker
  `logit_bias` from the exported manifest, so an LFM3 release carries its own marker id (125033 for the LFM3 role
  markers) rather than LFM2.5's 64402.
- LFM3 tool calls are XML (`<tool_call><function=NAME><parameter=K>VALUE</parameter></function></tool_call>`), not the
  Pythonic calls of LFM2.5; that format and the history-reasoning policy of LFM3 live with the serving renderer
  (`serve/chat.py`), not here.
- Memory figures in this document (decode speed, adapter cache size, load time) were measured on LFM2.5-350M; they are
  not LFM3 numbers. Measure the 1.7B model before quoting a budget.
