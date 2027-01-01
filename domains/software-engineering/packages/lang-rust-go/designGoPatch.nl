---
description: Design an idiomatic Go implementation or bug fix matching package layout, interfaces, error contracts, slice/map semantics, and race-free testing.
args:
  taskSpec: string
  goModAndTestsExcerpt: string
  currentSource: string
returns: { exportedApi: string[]; implementationPlan: string[]; goTrapsToAvoid: string[]; verificationCommand: string }
---
Design the Go implementation for `taskSpec` grounded in `goModAndTestsExcerpt` and `currentSource`:

1. **Exact `exportedApi`:** Verify package name, exported symbol names, value vs pointer receivers (for interface satisfaction), and error/sentinel return contracts.
2. **Ordered `implementationPlan`:** Lay out concrete data structures and functions using only packages available in the stdlib and `go.mod`.
3. **Go traps (`goTrapsToAvoid`):** Guard against nil vs empty slice (`[]T{}` vs `nil`), subslice backing-array aliasing, writing to nil maps, randomized map iteration order (sort keys before returning/formatting), typed-nil interface traps, byte vs `rune` string handling, and integer overflow.
4. **Verification (`verificationCommand`):** Run `go test -v -race ./...` (or targeted package tests) after edits.
