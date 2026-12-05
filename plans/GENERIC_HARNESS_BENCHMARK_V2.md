# Generic harness comparison: corrected support protocol and author-once pilot

This is a new experiment series after the immutable first live support run at
`54b80892e88249b3d4cd33e0b4530d6c1f4b19bb`. Its support results and resource use remain
recorded in [the diagnostic](../docs/CONTRACTNLI_SUPPORT_DIAGNOSTIC.md); they are not
relabelled as results of this corrected protocol.

## Questions and fixed comparisons

The first question is whether a typed semantic workflow helps a fixed model complete
repeated document judgments. Each model receives the same full document, six
hypotheses and deterministic policy. Compare actual official smolagents and RLM,
a direct generation control, a flat real-scoring control, NatLang instant readout,
and NatLang with one reasoning draw followed by real conditional scoring. The
NatLang arms share the same authored program and differ only in declared readout.
The finite workflow comparison measures the combined typed workflow and prompt
envelope; it does not isolate a benefit from recursion.

The second question is whether one support-only authoring call improves repeated
execution. Base Inkling and the retained trained Inkling each write one reusable
instruction using the same single support example and author prompt. Freeze both
artifacts before examining the development results. No retry, best-of selection,
development feedback or case-specific lookup is allowed. A failed author attempt
remains a failed pipeline, with its cost retained.

Execute each successful instruction on the same frozen stock LFM3 worker, using
both NatLang instant and the flat scored control with identical instruction bytes.
Each deployment uses one author artifact across eight predeclared development
documents. Report total author-plus-executor cost and author cost divided by eight
for amortized deployment cost; do not amortize across the two comparison arms as
if they were one deployment. Keep authored and hand-written instruction results
separate. A later reasoned author-execution experiment would require its own
declared comparison.

## V2 changes fixed before further model calls

- Generation requests allow at most 4,096 tokens per call and 16,384 per case.
  Per-case limits remain 32 physical native requests, 500,000 reserved tokens and
  600 seconds. All arms on a model share these limits.
- Sample reservations atomically clamp output to remaining output, token and
  context capacity. Requested and effective limits are recorded separately.
  Forced-score forwards remain indivisible. Concurrent requests cannot overdraw
  a case's remaining allowance.
- SGLang chat accounting uses the authenticated upstream canonical CPU tokenizer.
  It therefore follows the server's own final-assistant normalization. The score
  path still sends exact canonical input IDs. Post-response accounting equality
  remains required.
- The LFM template receives `enable_thinking=false`, which requests an empty
  thinking prefix. It does not guarantee that the model never generates reasoning.
- Tinker completion status uses the SDK's actual stop reason, including a response
  cut off by a clamped allowance. An older response type without that field uses
  the existing compatibility fallback.
- Framework exceptions preserve available partial official traces and the original
  failure. Unknown partial usage remains unknown; physical backend receipts are
  authoritative. A partial trace is not a successful final answer.
- The NatLang runner records the selected decision mode, actual reasoning token
  use, frozen instruction hash and all real score calls. It uses the existing
  production reasoned readout; no generated label substitutes for scoring.

## Custody and run order

Freeze a new Git checkout and rebuild its runtime. Create distinct v2 backend
ready/usage/capture files; preserve every v1 file. Verify canonical token accounting,
native stop reasons and full model identities before quality work.

The main v2 service envelope is 1,800 physical requests and 30 million reserved
tokens per model, enough to avoid an ordering-dependent service stop within the
declared support and development cells. Per-case limits remain as above. The
author-execution LFM bridge is a separate, serialized series capped at 800 physical
requests and 12 million reserved tokens, with its own immutable identity and usage.
Both series reuse the same already-running frozen GPU service within its declared
lifetime. No paid-ID fallback, new cloud machine, training client or weight update
belongs to this experiment.

First run all 18 support cells. If accounting or custody fails, retain that failed
series and repair it before development. Do not retry failed quality cells as though
the original attempt never happened. Then run three separate model batches on the
same first eight development source groups, keeping the original case order and
paired arms interleaved within each case. Complete LFM before its server expires.
The confirmation split stays locked.

The one-shot author script is `scripts/benchmark_author.py`. It accepts a frozen
backend identity, a support projection, an output directory and explicit limits.
It writes the author manifest, exact prompt, response, instruction and usage.
The comparison coordinator accepts `instruction_file` for finite workflow arms,
hashes it, copies it into the run, and checks its custody before execution.
The NatLang arm accepts `decision_samples: 0` or `1`. External generated-code
workers retain the network-none container and private route-restricted relay.

## Verification and publication

Before freezing the series, focused backend/author tests passed 37 cases, including
the real coordinator and Node runtime in both readout modes. The shared Tinker
scoring/stop-reason checks passed 12 cases. Real official-harness fixture runs
retained partial traces after one successful step followed by an HTTP 503; those
fixtures made no real model calls.

A live CPU-only tokenizer fixture reproduced the official RLM final-assistant
request form: the former local renderer counted 77 tokens and the canonical
server counted 65; normalized local IDs matched the canonical IDs exactly.
The original failing v1 final request was not fully persisted, so this is not
claimed as a byte-for-byte replay of that request.

All failures remain in quality denominators. Publish document exactness, clause
accuracy, disposition accuracy, native requests, generated/reserved tokens and
observed latency with explicit denominators and split. Eight development documents
are diagnostic evidence, not a held performance headline. Preserve author failures
and costs. Do not add a README lift chart unless a separately frozen confirmation
supports the claim, with paired uncertainty and the full cost boundary.


## Separately frozen confirmation gate

The [104-group confirmation preregistration](GENERIC_HARNESS_CONFIRMATION_20261205.md)
was prepared and frozen before any v2 development cell was dispatched or graded.
It keeps the execution pin and both author instructions unchanged. After the
declared pilots, a deterministic timing-only rule selects all four author-workflow
arms, the already-declared primary trained-author pair, or explicit deferral.
Every admitted branch retains all 104 original groups. The separate registration,
its commit and root's recorded operational release are required before unlocking
confirmation; pilot results alone do not release it.
