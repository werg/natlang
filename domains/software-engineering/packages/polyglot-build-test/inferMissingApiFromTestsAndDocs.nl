---
description: Infer exact required classes, functions, namespaces, method signatures, error types, and gated test cases directly from test suites, starter stubs, and specifications.
args:
  instructionsText: string
  starterFilesExcerpt: string
  testFilesExcerpt: string
returns: { exactSymbols: string[]; signatureAndTypeDetails: string[]; gatedTestNotes: string[]; ambiguitiesToVerify: string[] }
---
Extract the complete ground-truth API contract from `instructionsText`, `starterFilesExcerpt`, and `testFilesExcerpt`:

1. **Exact symbols (`exactSymbols`, `signatureAndTypeDetails`):** List every namespace, module, class, method, free function, constructor, operator, property, parameter order, return type, and expected exception class referenced by tests or instructions. Never guess a name when tests or headers specify it.
2. **Test runner flags (`gatedTestNotes`):** Note whether tests gate later assertions behind `EXERCISM_RUN_ALL_TESTS`, `#[ignore]`, `xtest`, `skip`, or `@Disabled`, and specify how to run the full test suite without leaving test files dirty.
3. **Ambiguities (`ambiguitiesToVerify`):** Highlight any subtle contract point (mutability, tie-breaking, case sensitivity, precision, error handling) to double-check against docs and tests before returning.
