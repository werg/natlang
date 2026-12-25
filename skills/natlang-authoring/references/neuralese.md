# Neuralese soft state and self-improvement (`natlang improve`)

When a program passes large documents, histories, or accumulated state between semantic calls, or improves from its own
recorded runs, natlang exposes both capabilities through the same typed functions and `@natlang/node/std` combinators
you already use.

## `Neuralese<T>` soft values

`Neuralese<T>` is a typed, opaque compressed state that carries meaning between model calls without re-serializing large
text payloads on every hop:

- **Where views come from:** with `carry: 'neuralese'` the combinators write each view with the runtime's builtin
  view operator, the same one that compacts a long argument in a call's opening (faithful without instructions; with
  `viewInstructions`, it keeps what their purpose needs). It needs a runtime with a Neuralese server; elsewhere
  `carry: 'neuralese'` is refused (`neuralese-unsupported-backend`), so leave `carry` out or pass your own `view`.
- **Carrying soft state through combinators:** `semanticReduce`, `semanticMap`, and `fixedPoint` accept
  `{ carry: 'neuralese' }`:
  ```ts
  import { semanticReduce } from '@natlang/node/std';

  const summary = await semanticReduce(sections, initialState, mergeSection, {
    mode: 'tree',
    carry: 'neuralese',
  });
  ```
  When `carry` is omitted (`'text'`, the default), values stay ordinary typed JS values. With `carry: 'neuralese'`,
  intermediate states travel as compressed soft views and are read once at the boundary.
- **Opacity:** never interpolate or inspect a `Neuralese<T>` value directly in code—pass it as a typed argument to the
  consuming `.nl` or `nl` function, or read it explicitly at the end.
- **Built-in context helpers (`askBatch` and `compressOutput`):** both are exported from `@natlang/node` / `@natlang/browser`
  and bound directly in every `.nl` function's `eval` scope (alongside `iterateOn`, `decide`, and `read`):
  - `await askBatch(prompts, { concurrency?, instruction?, representation?, onCall? })` runs bounded-concurrency
    parallel sub-queries (default concurrency `4`) in isolated child contexts, preserving exact input order and
    forwarding live `Neuralese<string>` prompts/instructions untouched. `representation` defaults to `'auto'` (returning
    `Neuralese<string>` states on native runtimes and plain strings on text-only runtimes); pass `{ representation: 'text' }`
    for plain strings or `{ representation: 'neuralese' }` to require soft states.
  - `await compressOutput(input, query?, { mode?, representation?, tool?, resolveHandle?, chunkChars?, concurrency?, onCall? })`
    accepts raw text, a live `Neuralese<string>`, or an offloaded handle/record (`{ handleId, text }`) paired with
    `resolveHandle`. Whenever the active runtime supports native compaction (`supportsNeuralese(driver)` with
    `neuralese.capture`, `port`, or `view`), it runs the native learned `compact-value` operator directly (hierarchically
    chunking and reducing native states if the input exceeds a finite `contextTokens` window—never middle-slicing),
    returning a live `Neuralese<string>` state (or unpacked text when `{ representation: 'text' }`). When native
    compaction is unavailable or `{ mode: 'nl' }` is selected, it falls back to a lossless chunked `.nl` map-reduce pass
    (default `24_000` chars/chunk) so nothing is dropped from the middle.
  - **Errors & recovery:** passing `{ mode: 'native' }` or `{ representation: 'neuralese' }` on a text-only runtime
    throws `NeuraleseUnsupportedError`—omit the option or use `'auto'` / `'text'` unless a Neuralese backend is
    configured. Invalid `concurrency` (< 1) or `chunkChars` (< 256) throws `RangeError`; calling `askBatch` / `compressOutput`
    as a tool instead of inside `eval` is rejected with a one-sentence reminder to call `await askBatch(...)` / `await compressOutput(...)` in `eval`.

## Neuralese in Bash pipelines (`natlang ask`, `natlang call`, `natlang read`)

Inside a folder shell (`bash` tool / `runFolderBash`), `natlang` carries soft values across Unix pipelines using
session-scoped, shell-safe opaque handle tokens (`@nlref:<n>`):

- **Produce soft values:** pass `--neuralese` to `natlang ask` (default `Neuralese<string>`, or combine with
  `--returns "T"` for `Neuralese<T>`, or pass `--returns "Neuralese<T>"` directly). Returned `NeuraleseRef` values—at
  the top level or nested inside JSON objects/arrays—are registered in the session handle table and emitted as
  `@nlref:<n>` tokens.
- **Pipe into downstream semantic stages:** `natlang ask` and `natlang call` automatically rehydrate handle tokens back
  into live `NeuraleseRef`s (preserving type and provenance metadata):
  - Single handle on stdin -> `Neuralese<T>` input.
  - Multiple handle lines (e.g. `natlang ask --files ... --neuralese | cut -f2`) -> `Neuralese<T>[]` fan-in input.
  - `--lines` / `--jsonl` -> each handle line or handle-valued JSON field is rehydrated into a live `NeuraleseRef`.
- **Decode at the boundary:** `natlang read [HANDLE] [--lines|--jsonl|--json]` decodes handles (positional or piped,
  including handles inside `--jsonl`/`--json` objects) via the runtime's typed readout and passes plain non-handle
  values through unchanged.

```sh
# Pipe a single soft state into a downstream judgment
cat doc.txt | natlang ask --neuralese "distill the key claims" | natlang ask "answer: is revenue up?" --returns boolean

# Fan-out over files, fan-in as Neuralese<string>[], and decode at the end
natlang ask --files "notes/*.md" --neuralese "summarize" | cut -f2 | natlang ask --neuralese "merge summaries" | natlang read

# JSONL records carrying soft values through ask, call, and read
cat rows.jsonl | natlang ask --jsonl --neuralese "encode record" | natlang call classify.nl --jsonl | natlang read --jsonl
```

Handles persist across separate `bash` and `python` tool calls in the same session (so saving a handle to a file or
printing it to stdout lets a subsequent `bash` or `python` step consume it).

## Neuralese and inline lambdas in Python (`from natlang import ...`)

Python cells (`python` tool and `python3` inside `bash`) expose first-class inline lambdas, codebase calls, and
lossless `NeuraleseRef` values over the exact same session handle table:

```python
from dataclasses import dataclass
from natlang import nl, Neuralese, NeuraleseRef, read, from_handle, call, wait, iterate_on

# Produce and compose Neuralese values without decoding intermediates
summary = await nl[Neuralese[str]]("distill the key claims")(doc_text)
verdict = await nl[bool]("is revenue up?")(summary)
plain = await read(summary)

# Fan-in a list of Neuralese handles
parts = [await nl[Neuralese[str]]("summarize")(t) for t in chunks]
merged = await nl[Neuralese[str]]("merge summaries")(parts)

# Call a named .nl or helper function in the folder/codebase
scored = await call("score.nl", merged)

# Synchronous usage (e.g. inside pandas apply) via JSPI
df["urgent"] = df["body"].apply(lambda text: wait(nl[bool]("Is this urgent?")(text)))

# Bash <-> Python interop in the same session (str(ref) emits the exact @nlref:<n> token)
import sys
incoming = from_handle(sys.stdin.read())
refined = await nl[Neuralese[str]]("tighten the summary")(incoming)
print(refined)  # pipes directly into `natlang ask` or `natlang read`
```

- `type_text` supports `Neuralese`, `Neuralese[T]`, `list[Neuralese[T]]`, `dict[str, Neuralese[T]]`,
  `Neuralese[MyDataclass]`, and unions (`Neuralese[str] | None`).
- `NeuraleseRef` is immutable and opaque (`ref.handle`, `ref.type`, `str(ref)`). It round-trips losslessly through
  `nl[...]`, `call(...)`, `read(...)`, `iterate_on(...)`, and cell return values.

## Profiling and improving a program from its own runs

1. **Profile where time, tokens, and uncertainty go:**
   ```bash
   natlang profile ./my-program
   ```
   `natlang profile` aggregates the machine's call store per function (calls, p50 latency, average tokens, compiled
   crisp share, decision confidence p10/p50, escalation rate, failure rate) and runs the `nextOptimization` policy to
   recommend the next concrete step (`readout: decision`, `natlang specialize`, `natlang tune`, or `natlang improve`).
2. **Improve the program from its own runs:**
   ```bash
   natlang improve ./my-program --model MODEL            # propose from the runs, check, adopt
   natlang improve ./my-program --model MODEL --dry-run  # propose and check, install nothing
   ```
   A natural-language improver on MODEL reads the program's recorded calls in the call store: calls that failed, decisions
   `escalate` sent to the fallback (with both answers; a disagreement is a labelled hard case), results that broke an
   `ensures:` postcondition, and calls a tester marked with `natlang traces bad|fix`, plus the support examples the
   program answers wrongly. For at most `--max-functions` (3) of the most troubled functions it diagnoses what the
   troubled calls share, decides whether the instructions are at fault, and rewrites only their instructions; the front
   matter (signature, `protect:`, `ensures:`) stays byte-identical. The gate then builds `support`, `dev`, and
   `confirmation` splits from `examples.json` and trustworthy recorded calls (the fallback's answer stands for an
   escalated decision; a fixed call's expected value is the tester's), runs `natlang check` and the dev and
   confirmation cases on a copy with the change, rejects it if either pass rate drops (or if it edits `types.ts` or a
   `protect:`ed source), and installs an accepted change with a byte-identical rollback record
   (`natlang improve rollback <record>`). The improver's own calls are recorded like any other.
   To check a change you wrote instead: `natlang improve ./my-program --proposal change.json --model MODEL`, where
   `change.json` is `{ "files": { "PATH": "new text" or null } }`. `--dry-run` without `--model` prints the splits.
3. **Adopt a single call's transactional fix:**
   When a call repairs a non-protected helper via `edit_code`, review and install it with:
   ```bash
   natlang improve adopt-call <CALL_ID>
   ```
   Protected verifiers (`ensures:`, `protect:`, `types.ts`) are never editable by the model.
