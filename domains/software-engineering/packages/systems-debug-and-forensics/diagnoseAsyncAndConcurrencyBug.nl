---
description: Diagnose async cancellation, event-loop blocking, subprocess pipe deadlocks, lock-ordering deadlocks, and race conditions from first principles.
args:
  symptomAndLogs: string
  relevantCode: string
  runtimeEnvironment: string
returns: { concurrencyBugClass: string; rootCause: string; cleanFixSteps: string[]; stressVerificationCommand: string }
---
Diagnose the concurrency or async failure in `symptomAndLogs` and `relevantCode` under `runtimeEnvironment`:

1. **Classify fault (`concurrencyBugClass`, `rootCause`):** Distinguish swallowed/unawaited cancellation (`CancelledError`), uncancelled orphaned tasks, blocking I/O on an async event loop, subprocess `PIPE` buffer deadlock, AB-BA lock inversion, missing memory synchronization, or non-atomic file writes.
2. **Design fix (`cleanFixSteps`):** Specify exact task-lifecycle, cancellation-propagation, timeout, lock-ordering, or atomic-rename (`tmp` + `rename`) fixes with guaranteed cleanup in `finally`/`defer`.
3. **Stress-test (`stressVerificationCommand`):** Provide a bounded, repeatable command (e.g., running 5–10 iterations with timeouts or `-race`) proving zero hangs, zero leaked tasks/processes, and deterministic pass.
