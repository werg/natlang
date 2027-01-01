# C / C++ Build & Systems Playbook

Compose `diagnoseNativeBuild.nl` with `polyglotBuildTest.runPolyglotBuildTest`:

1. **Detect and chain build + test in one turn:** Start with `polyglotBuildTest.runPolyglotBuildTest(sh, await ls())` to detect CMake/CTest, Makefile, or direct `g++ -std=c++17` automatically and compress compiler error cascades.
2. **Fix the first error by stage:** Separate CMake configure, compiler header/standard errors, linker library-order/ODR errors, and runtime UB/segfaults using `diagnoseNativeBuild.nl`.
3. **Guard memory and UB:** Check buffer bounds, null pointers, uninitialized members, signed/unsigned comparisons, and clean resource ownership. Rebuild and re-run the binary/test suite after every edit.
