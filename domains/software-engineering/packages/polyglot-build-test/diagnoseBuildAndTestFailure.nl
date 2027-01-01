---
description: Diagnose a polyglot build or test failure from structured runner diagnostics, separating root-cause compiler/runtime errors from cascading noise.
args:
  ecosystem: string
  command: string
  diagnosticsSummary: string
  relevantSource: string
returns: { failureCategory: "syntax" | "type" | "dependency" | "assertion" | "runtime" | "environment"; primaryError: string; suspectLocations: string[]; fixStrategy: string }
---
Analyze the build/test failure in `diagnosticsSummary` produced by `command` (`ecosystem`) alongside `relevantSource`:

1. **Find the first causal error:** Ignore cascading downstream errors caused by an earlier missing symbol, syntax error, or import failure. State the single `primaryError` verbatim in concise form.
2. **Classify `failureCategory`:** Distinguish between `syntax`, `type`, `dependency` (missing module/header/package), `assertion` (logic mismatch in tests), `runtime` (exception/segfault/timeout), and `environment` (working directory, PATH, missing binary, permissions).
3. **Pinpoint `suspectLocations`:** List exact `file:line` or module/function locations directly implicated by the stack trace or compiler diagnostic.
4. **Formulate `fixStrategy`:** Give a concise, root-cause fix plan without suggesting workarounds that suppress errors or weaken tests.
