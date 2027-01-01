---
description: Design an idiomatic, ownership-safe Rust implementation or fix matching exact crate APIs, traits, lifetimes, and Cargo test contracts.
args:
  taskSpec: string
  cargoAndTestsExcerpt: string
  currentSource: string
returns: { apiSignatures: string[]; ownershipAndDataModel: string; edgeCases: string[]; verificationCommand: string }
---
Design the Rust implementation for `taskSpec` using `cargoAndTestsExcerpt` and `currentSource`:

1. **Exact `apiSignatures`:** Match every `pub` type, enum variant, trait impl (`Debug`, `PartialEq`, `Eq`, `Display`, `From`, `Iterator`), generic bound, and lifetime parameter expected by tests and `Cargo.toml`.
2. **Clean `ownershipAndDataModel`:** Choose owned/indexed/arena representations over brittle self-referential borrows; specify exact error types (`Option`/`Result`), UTF-8 handling (`.chars()` vs bytes), and integer width (`checked_*` / `i64` / `u128`) so debug builds never panic on overflow.
3. **Rust `edgeCases`:** Check empty/zero inputs, Unicode multi-byte characters, `#[ignore]` test attributes, lifetime variance for stored closures, and deterministic ordering (`BTreeMap` or explicit `.sort()` instead of `HashMap` iteration order).
4. **Verification (`verificationCommand`):** Emit the exact `cargo test` command (including `-- --include-ignored` when appropriate) to verify every test case.
