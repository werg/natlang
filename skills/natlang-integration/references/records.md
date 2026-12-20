# Call records and compilations

Every natlang runtime records each call in the machine's call store and can serve a call from a compilation of
recorded behavior. Repository design: `plans/TRACE_SPECIALIZATION.md`; code: `ts-host/src/calls/`.

## What is recorded

One `natlang.calls/1` record per call: the definition and its revision key, the parent call and which of its evals
started this one, exact inputs, captures read and written, the output, every service call with its exact arguments and
result, folder changes, the eval programs the agent ran, model requests, tokens and time, and the full trace events.
Values are content-addressed blobs; a value above `maxValueBytes` (1 MiB) is kept as its hash, type and a preview.

- Store: `$NATLANG_CALL_STORE`, default `~/.local/share/natlang/calls` (SQLite in WAL mode plus `blobs/`). One per
  machine; concurrent processes write to it. `NATLANG_CALL_STORE=off`, or `createNatlangRuntime({ calls: false })`,
  records nothing. Tests that must not touch the machine store pass `calls: false` or their own `CallStore.open(dir)`.
- Browser: one store per origin, the same SQLite schema in the origin private file system (sqlite-wasm's OPFS SAH-pool
  VFS, in a worker; no cross-origin isolation headers needed). It is on by default where module workers and OPFS
  exist; the page's runtimes share it. `runtime.callStore()` is a `BrowserCallStore`: `await store.query('calls',
  { definition: 'support' })`, `query('call', id)`, `query('value', ref)`, `query('compilation', id)`, `query('hot')`.
  `new BrowserCallStore({ name })` opens a separate store; pass it as `calls`. Only one tab can hold a store; another
  tab runs its calls without recording (it warns once). Values, events and compilation files are rows in the same
  database; bounds use `navigator.storage.estimate()` for the free space.
- Bounds: the store evicts when what it takes on disk (blob files as allocated plus the database files) passes
  `maxStoreBytes` (50 GiB) or its filesystem has less than `minFreeBytes` (20 GiB) free: first the event streams of the
  oldest calls, then whole calls. Every write checks the bound, whichever process writes. `natlang traces evict` does it
  at once and returns freed database pages to the disk (an older database is converted once to incremental vacuum). Calls cited by a compilation, annotated,
  queued for an audit, or pinned (`natlang traces pin CALL`) are kept.
- Opt-out per program in `natlang.json`: `"recording": { "exclude": ["auth/*.nl", "login.password"] }` (a definition
  source glob, or `functionName.argument`). Excluded values are recorded by type only; `return` names the result.
  `createNatlangRuntime({ recording: { exclude } })` does the same for an embedding.
- Give `createNatlangRuntime` the program's directory as `programRoot`, so offline work can reload its definitions.
  `natlang run` does this for packages.

## Reading records

```sh
natlang traces status                 # store, size, settings, pending jobs
natlang traces hot                    # definition revisions by calls, tokens or time
natlang traces list --definition support --executor crisp-agent
natlang traces show CALL              # inputs, output, effects, evals, cases, children
natlang traces export --definition support > calls.jsonl
natlang traces annotate CALL feedback '"the customer wanted a partial refund"'
```

From code: `CallStore.open(machineStoreRoot()!)` gives `calls(filter)`, `call(id)`, `events(id)`, `hot()`, `children(id)`,
`annotate(id, kind, value)` and `value(ref)`. Annotations are independent evidence for judging compiled cases.

## Compilations

A compilation is a stored `cases.ts` for one definition revision: guarded crisp cases (`when(args)`, `run(args)`)
written by the specializer from recorded calls. The program's source is never changed. When a call starts, the runtime
loads the current compilation for the definition's revision and context interface; the first active case whose guard
admits the call's arguments serves it, with the function's own context items and services. Otherwise the agent runs.

- A case that throws, returns a value of the wrong type, or throws `Deopt` after doing something hands the call to the
  agent, whose opening then says what the case already did (service calls, files, finished calls). `Deopt` before any
  effect simply lets the agent run.
- New cases start in shadow: the agent serves, and the call is replayed against the case offline. A case is promoted
  after `promotionComparisons` (10) comparisons with at most `acceptanceBound` of them worse, of which at least
  `promotionLiveComparisons` (3) are on calls made after the compilation; an active case is demoted when audits or
  hand-offs exceed that bound. `auditRate` of crisp-served calls are re-run through the agent offline. Cases and
  the tiered engine's tiers (below) are judged by the same rule and settings; `promotionPolicy=crisp|nl|shadow`
  (default `crisp`) chooses who decides: the fixed rule as evidence arrives, the natural-language policy
  (`applications/specializer/promote.nl`) from the specializer loop, or both with the crisp one applied.
  Active tiered serving shadows 10% of calls by default (`TierSettings.shadowRate` defaults to `0.1`; pass `shadowRate: 0` or `NATLANG_FAST_SHADOW_RATE=0` to opt out).
- A case that uses a service the calling task does not provide is not considered for that call.
- Settings: `natlang traces config specialization=off|shadow|on auditRate=0.05 ...`, `NATLANG_SPECIALIZATION`, a
  program's `"specialization"` in `natlang.json`, and `createNatlangRuntime({ specialization })`; the lowest wins.

```sh
natlang specialize --loop                 # compile hot definitions, run shadow replays and audits, repeat
natlang compilations list
natlang compilations show support         # cases, tiers, numbers, cases.ts, the verification report
natlang compilations why CALL             # which case served a call, or why none did
natlang compilations export support DIR   # the compilation and its evidence as files
natlang compilations disable CASE
natlang compilations savings              # tokens and time saved by serving, against what specializing spent
natlang traces tiers                      # the same evidence per function and tier (compiled cases are tier 3); plans/TIERED_ENGINE.md
natlang compilations findings             # what compiling found about programs and their executor; acknowledge ID
natlang compilations export-corpus --out DIR   # cases with their evidence, declines and findings as JSONL
```

Findings are worth reading as an author: identical inputs that led to different service calls, a service argument
passed as a number in some calls and a string in others, groups of calls whose results disagree, and calls where a
compiled case did better than the agent. Each points at instructions that leave a decision open, or at an executor
that needs clearer instructions.

Effects of a crisp case are as real as the agent's: design services so the same operation is safe either way, and
use `ONCE_EFFECTS` for effects that must not repeat.
