# Rust & Go Engineering Playbook

Compose the mounted `.nl` procedures (`designRustPatch.nl`, `diagnoseBorrowAndTraitErrors.nl`, `designGoPatch.nl`, `debugGoConcurrencyAndSlices.nl`) with deterministic `cargo test` / `go test` verification.

## First-Principles Rust Craft

1. **Inspect `Cargo.toml`, `src/lib.rs`, and `tests/*.rs` First:**
   - Check crate edition (`2021`/`2024`), feature flags, workspace members, external dependencies (never invent crates not in `Cargo.toml` when offline), and exact public visibility (`pub`, `pub struct`, `pub enum`, `pub fn`, trait impls, lifetime parameters).
   - Run `cargo test -- --include-ignored` when exercises gate later tests behind `#[ignore]` (inspect test attributes first so you know whether `#[ignore]` is intentional or must be enabled during verification).
2. **Ownership, Borrowing & Lifetimes Without Fighting the Compiler:**
   - Model ownership cleanly: prefer owned values or explicit indices/handles for graph/reactive structures instead of self-referential borrows; use `Rc`/`RefCell` or arena/slot-map indices when multiple parents/callbacks reference shared mutable nodes.
   - Distinguish `&str` vs `String`, `&[T]` vs `Vec<T>`, `Copy` vs `Clone`, and `Option`/`Result` ergonomics (`?`, `ok_or`, `map_err`).
   - Check integer overflow in debug mode (`checked_add`, `saturating_sub`, `u64`/`i64`/`u128` widening) and UTF-8 char vs byte indexing (`.chars()` / `.char_indices()` instead of raw byte slicing `&s[i..j]`).
3. **Traits, Generics & Lifetimes:**
   - Match exact trait bounds (`Eq + Hash`, `Ord`, `Clone`, `Debug`, `Display`, `From`/`TryFrom`, `Iterator<Item = ...>`).
   - For closures stored in structs (`Box<dyn Fn(...) + 'a>`), thread the lifetime `'a` consistently across struct definitions, `impl<'a>` blocks, and return types.

## First-Principles Go Craft

1. **Inspect `go.mod`, Package Names, and `*_test.go` First:**
   - Match exact package name, exported capitalized identifiers, receiver types (value vs pointer receiver — interface satisfaction depends on it!), error return conventions, and Go version features in `go.mod`.
2. **Classic Go Traps to Guard Explicitly:**
   - **Slice aliasing & capacity mutation:** `append` on a subslice mutates the backing array unless full-slice expression `s[:n:n]` or explicit `copy` is used; `var s []T` (`nil`) vs `[]T{}` (empty non-nil) matters for `reflect.DeepEqual` and JSON marshaling (`null` vs `[]`).
   - **Nil-interface vs typed-nil:** Returning a typed nil pointer as an `error` or `interface{}` produces a **non-nil** interface! Always return explicit `nil` on success.
   - **Maps & Determinism:** Map iteration order in Go is intentionally randomized; sort keys whenever output order is tested or serialized. Never write to a `nil` map.
   - **Strings & Runes:** Indexing `s[i]` yields a `byte`, whereas `for _, r := range s` iterates Unicode `rune`s (`utf8.RuneCountInString`).
   - **Concurrency & Races:** Always run `go test -race ./...` for concurrent code. Prevent goroutine leaks with `context.Context` cancellation, close channels only from the sender side, and guard shared state with `sync.Mutex` or channels.
3. **Verification:** Run `cargo test` (and `cargo clippy` if available) for Rust, or `go test -v -race ./...` for Go after the final edit.
