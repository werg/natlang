# C / C++ Build & Systems Playbook

1. Reproduce with full compiler diagnostics (`-Wall -Wextra`) and check exact toolchain versions (`gcc --version`, `cmake --version`, `pkg-config --list-all`) first.
2. Keep linker library flags (`-lm`, `-lpthread`, `-lz`, etc.) AFTER the object/source files that reference them when invoking `gcc`/`g++`.
3. For memory/UB bugs (segfaults, buffer overflows, uninitialized reads), compile a fast debug repro with `-g -O1 -fsanitize=address,undefined` when supported to pinpoint the exact source line immediately.
4. Inspect ELF/shared-library dependencies with `ldd` / `nm -D` / `objdump` when diagnosing undefined symbols or missing runtime libraries.
