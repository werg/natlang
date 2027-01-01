# C & C++ Native Build, API Contract & Safety Playbook

Compose the mounted `.nl` procedures (`diagnoseNativeBuild.nl`, `designCppHeaderAndApiContract.nl`, `debugMemoryAndUndefinedBehavior.nl`) with `polyglotBuildTest`.

## First-Principles C/C++ Engineering

1. **Read `CMakeLists.txt` / `Makefile`, Headers, and `*_test.cpp` Before Writing Any Code:**
   - Extract the exact C++ standard (`-std=c++17`/`c++20`), target names, namespace (`namespace foo { ... }`), header guards (`#pragma once` or `#ifndef`), exact class/method/free-function signatures, `const` qualifiers, exception types (`std::domain_error`, `std::invalid_argument`, `std::out_of_range`), and `EXERCISM_RUN_ALL_TESTS` CMake flag (`cmake -B build -DEXERCISM_RUN_ALL_TESTS=1` when present in `CMakeLists.txt`!).
   - Never assume transitive standard headers: explicitly `#include <string>`, `<vector>`, `<cstdint>`, `<algorithm>`, `<stdexcept>`, `<optional>`, `<numeric>`, `<cmath>`, `<map>`, `<unordered_map>`, `<memory>` in every header/source that uses them.

2. **Header / Implementation Separation & Linker Hygiene (`designCppHeaderAndApiContract.nl`):**
   - Put declarations (and `template` / `inline` / `constexpr` definitions) in `.h`/`.hpp` and non-template non-inline definitions in `.cpp` to avoid One Definition Rule (ODR) duplicate-symbol linker errors.
   - Check `const`-correctness carefully: if tests call a method on a `const T&`, that method MUST be marked `const`.
   - Match exact parameter passing (`const std::string&`, `std::string_view`, `std::span`) and return types (`std::optional<T>`, `std::pair`, `std::vector<T>`).

3. **Memory Safety & Undefined Behavior (`debugMemoryAndUndefinedBehavior.nl`):**
   - Prefer RAII (`std::vector`, `std::string`, `std::unique_ptr`) over raw `new`/`delete`.
   - Guard against out-of-bounds indexing, iterator invalidation during container modification, dangling references to temporaries/locals, signed integer overflow (widen to `int64_t`/`uint64_t` or check before arithmetic), negative shift counts, and uninitialized primitive fields (always default-initialize member variables!).
   - Check `size_t` unsigned underflow (e.g., `for (size_t i = n - 1; ...)` when `n == 0` wraps around to `SIZE_MAX`!).

4. **Verification:** Always compile cleanly AND execute the compiled test binary (`cmake --build build && ctest --test-dir build --output-on-failure` or direct test binary). On crashes or tricky memory bugs, rebuild with `-fsanitize=address,undefined -g` to pinpoint the exact line immediately.
