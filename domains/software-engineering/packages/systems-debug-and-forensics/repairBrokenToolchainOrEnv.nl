---
description: Diagnose and repair broken Python, Node, C/C++, or system toolchains, missing shared libraries, virtualenv shadowing, and PATH/env misconfigurations.
args:
  failingCommandAndStderr: string
  environmentDiagnostics: string
returns: { rootCause: string; repairSteps: string[]; isolationGuards: string[]; verificationCommand: string }
---
Diagnose the toolchain or runtime environment failure in `failingCommandAndStderr` using `environmentDiagnostics`:

1. **Root cause (`rootCause`):** Isolate shadowed executables (`which -a`), wrong interpreter/virtualenv, missing `LD_LIBRARY_PATH`/shared libs (`ldd`), incompatible ABI/wheel/compiler flags, missing system headers, or corrupted config/cache state.
2. **Clean repair (`repairSteps`, `isolationGuards`):** Propose minimal, reproducible repairs that work inside offline/sandbox constraints without breaking system packages.
3. **Verification (`verificationCommand`):** Verify the exact target command succeeds from a clean subshell with exit code 0.
