# C / C++ Build & Systems Playbook

1. Start in `eval` with `await polyglotBuildTest.runPolyglotBuildTest(sh, await ls())` to detect CMake/Make/`g++ -std=c++17` automatically, build out-of-tree under `/tmp`, and get structured `firstErrors` + bounded logs. For large compiler/test logs, run `await compressOutput(output, 'compiler or linker root cause', { representation: 'text' })`.
2. Reproduce with full compiler diagnostics (`-Wall -Wextra`) and check exact toolchain versions (`gcc --version`, `cmake --version`, `pkg-config --list-all`) when configuring custom builds.
3. Keep linker library flags (`-lm`, `-lpthread`, `-lz`, etc.) AFTER the object/source files that reference them when invoking `gcc`/`g++`.
4. For memory/UB bugs (segfaults, buffer overflows, uninitialized reads), compile a fast debug repro with `-g -O1 -fsanitize=address,undefined` when supported to pinpoint the exact source line immediately.
5. Inspect ELF/shared-library dependencies with `ldd` / `nm -D` / `objdump` when diagnosing undefined symbols or missing runtime libraries.
6. When a project provides starter headers/sources without a test suite, write and run a quick scratch test driver in `/tmp` verifying every required namespace, header signature, `const` qualifier, return type, and edge case — keeping workspace directories free of scratch `.cpp` or `main()` files.
