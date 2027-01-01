---
description: Diagnose Rust borrow-checker, lifetime, trait-bound, and module-visibility compiler errors from first principles without ugly hacks.
args:
  compilerDiagnostics: string
  relevantRustCode: string
returns: { primaryError: string; rootOwnershipCause: string; cleanRefactorPlan: string[]; traitOrLifetimeFixes: string[] }
---
Analyze `compilerDiagnostics` and `relevantRustCode` starting from the **first** rustc error:

1. **Identify `primaryError` and `rootOwnershipCause`:** Distinguish move-after-use, overlapping mutable/immutable borrows, escaping local references, missing `'static`/named lifetime bounds on closures/trait objects, or conflicting trait impls.
2. **Design `cleanRefactorPlan`:** Prefer structural fixes (splitting borrows across disjoint struct fields, returning owned values, using integer slot indices for graphs/observers, scoping `RefCell::borrow_mut()` guards tightly before callbacks) over shotgun `.clone()` or `unsafe`.
3. **Specify `traitOrLifetimeFixes`:** Give exact generic/lifetime signatures (`where` clauses, `+ 'a`, `PhantomData`, `pub use` re-exports) that satisfy both compiler and callers cleanly.
