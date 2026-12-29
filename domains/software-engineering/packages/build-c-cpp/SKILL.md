# C / C++ Build & Systems Playbook

1. Start in `eval` with `await polyglotBuildTest.runPolyglotBuildTest(sh, await ls())` to detect CMake/Make/`g++ -std=c++17` automatically, chain build+test in one command, and get structured `firstErrors` + bounded logs. Use `polyglotBuildTest.summarizeDiagnostics(res.boundedOutput)` or `await compressOutput(output, 'compiler or linker root cause', { representation: 'text' })` to avoid context rot on large logs.
2. Reproduce with full compiler diagnostics (`-Wall -Wextra`) and check exact toolchain versions (`gcc --version`, `cmake --version`, `pkg-config --list-all`) when configuring custom builds.
3. Keep linker library flags (`-lm`, `-lpthread`, `-lz`, etc.) AFTER the object/source files that reference them when invoking `gcc`/`g++`.
4. For memory/UB bugs (segfaults, `std::bad_alloc`, buffer overflows, uninitialized reads), compile a fast debug repro with `-g -O1 -fsanitize=address,undefined` when supported to pinpoint the exact source line immediately.
5. Inspect ELF/shared-library dependencies with `ldd` / `nm -D` / `objdump` when diagnosing undefined symbols or missing runtime libraries.
6. When a project provides starter headers/sources without a test suite, run `polyglotBuildTest.compileAndRunCppSmoke(sh, sources, { driverCode })` in ONE call (verifying namespace, header signatures, `const` qualifiers, return types, and edge cases while cleaning up `.scratch/` automatically) — never write multi-turn scratch drivers to `/tmp`, which may not persist across container commands.
