---
description: Diagnose C/C++ compiler, preprocessor, CMake/Make, linker, or sanitizer failures and plan the minimal native fix.
args:
  buildSystem: string
  compilerOutput: string
  sourceContext: string
returns: { stage: "configure" | "compile" | "link" | "runtime"; firstRootError: string; fixPlan: string[]; buildAndTestCommand: string }
---
Inspect `compilerOutput` from `buildSystem` alongside `sourceContext`:

1. **Identify build `stage`:** Separate `configure` (missing CMake package/flag/compiler), `compile` (missing `#include`, C++ standard version `-std=c++17`/`c++20`, type/const/template mismatch), `link` (undefined reference, library link order, missing `extern "C"`, duplicate symbol/ODR violation), and `runtime` (segfault, UB, memory leak, assertion failure).
2. **Extract `firstRootError`:** Focus strictly on the first reported error before template/macro cascades.
3. **Provide `fixPlan` and `buildAndTestCommand`:** Specify exact header/source/build-file edits and a single clean command that rebuilds and runs `ctest` or the compiled test binary.
