---
description: Diagnose Go data races, deadlocks, goroutine leaks, channel lifecycle bugs, and slice/map aliasing defects.
args:
  failureOutput: string
  goSource: string
returns: { faultCategory: string; rootCause: string; synchronizationFix: string[]; verificationChecks: string[] }
---
Inspect `failureOutput` (`-race` reports, deadlock stack dumps, timeout traces, or nondeterministic test failures) alongside `goSource`:

1. **Classify `faultCategory` and `rootCause`:** Pinpoint unsynchronized shared memory writes, unbuffered channel send/receive deadlocks, closing a channel from a receiver or closing twice, missing `WaitGroup.Done()`/`defer`, leaking goroutines lacking `context.Context` cancellation, or shared slice backing-array mutation across goroutines.
2. **Design `synchronizationFix`:** Specify minimal lock/channel/atomic/context changes with clear lock ordering (preventing AB-BA deadlocks) and ownership of every channel close.
3. **Verification (`verificationChecks`):** Require `go test -race -count=5 ./...` to verify both race-freedom and deterministic completion without leaks.
