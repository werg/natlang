---
description: Diagnose C/C++ segfaults, memory leaks, use-after-free, iterator invalidation, unsigned underflow, and undefined behavior from sanitizer or crash output.
args:
  crashOrSanitizerOutput: string
  relevantSource: string
returns: { ubOrMemoryFaultClass: string; rootCause: string; safeFixPlan: string[]; sanitizerVerificationCommand: string }
---
Analyze `crashOrSanitizerOutput` alongside `relevantSource`:

1. **Classify fault (`ubOrMemoryFaultClass`, `rootCause`):** Pinpoint buffer overflow, use-after-free, dangling reference to local/temporary, iterator invalidation during `push_back`/`erase`, null dereference, unsigned `size_t` wraparound, signed overflow, or missing virtual destructor.
2. **Safe refactor (`safeFixPlan`):** Replace brittle manual memory/index logic with RAII containers, bounds-checked access, explicit value copies/moves, or safe loop bounds.
3. **Verify (`sanitizerVerificationCommand`):** Provide an AddressSanitizer/UBSan build+test command (`-fsanitize=address,undefined -fno-omit-frame-pointer -g`) or exact runtime verification command.
