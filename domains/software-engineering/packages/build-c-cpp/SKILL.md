# C / C++ Build & Systems Playbook

1. Reproduce with full compiler diagnostics (`-Wall -Wextra`) and check exact toolchain versions (`gcc --version`, `cmake --version`, `pkg-config --list-all`) first.
2. Keep linker library flags (`-lm`, `-lpthread`, `-lz`, etc.) AFTER the object/source files that reference them when invoking `gcc`/`g++`.
3. For memory/UB bugs (segfaults, buffer overflows, uninitialized reads), compile a fast debug repro with `-g -O1 -fsanitize=address,undefined` when supported to pinpoint the exact source line immediately.
4. Inspect ELF/shared-library dependencies with `ldd` / `nm -D` / `objdump` when diagnosing undefined symbols or missing runtime libraries.
5. When a project provides starter headers/sources without a test suite, write and run a quick scratch test driver in `/tmp` verifying every required namespace, header signature, `const` qualifier, return type, and edge case — and never leave scratch `.cpp` or `main()` files inside the project directory (where wildcard or CMake builds would fail with duplicate symbols).
