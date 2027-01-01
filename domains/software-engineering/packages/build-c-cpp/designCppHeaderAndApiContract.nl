---
description: Derive exact C/C++ namespaces, header guards, class/function signatures, const-correctness, includes, and CMake flags from headers and tests before implementing.
args:
  taskSpec: string
  cmakeAndHeaderExcerpts: string
  testExcerpts: string
returns: { headerContract: string[]; requiredIncludes: string[]; cppTrapsToAvoid: string[]; buildAndTestCommand: string }
---
Derive the exact C/C++ API contract for `taskSpec` from `cmakeAndHeaderExcerpts` and `testExcerpts`:

1. **Header & API contract (`headerContract`):** Specify exact namespace(s), header filename and guard, class/struct/enum/function declarations, `const` qualifiers, constructor/operator overloads, template definitions (kept in header), and exact `std::` exception types tested.
2. **Explicit includes (`requiredIncludes`):** List every standard and local header needed so compilation never relies on transitive includes across GCC/Clang versions.
3. **C/C++ traps (`cppTrapsToAvoid`):** Guard against ODR duplicate symbols (non-inline definitions in headers), missing `const` on getters, unsigned `size_t` underflow when empty, signed overflow, implicit narrowing conversions, and uninitialized members.
4. **Build & test (`buildAndTestCommand`):** Provide the exact configure + build + execute command (including `-DEXERCISM_RUN_ALL_TESTS=1` when `CMakeLists.txt` uses it).
