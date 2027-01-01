---
description: Diagnose Node.js ESM/CJS resolution errors, unhandled promise rejections, open-handle test hangs, and async race bugs.
args:
  errorAndTestOutput: string
  relevantSourceAndConfig: string
returns: { faultCategory: string; rootCause: string; fixSteps: string[]; verificationCommand: string }
---
Diagnose the Node.js runtime or async failure in `errorAndTestOutput` using `relevantSourceAndConfig`:

1. **Classify fault (`faultCategory`, `rootCause`):** Distinguish ESM/CJS interop mismatch, missing `.js` extension under `NodeNext`, unhandled promise rejection, floating timer/open socket keeping the test process alive, or concurrent state race.
2. **Clean fix (`fixSteps`):** Provide minimal fixes ensuring deterministic promise settlement, `try/finally` resource cleanup (`clearTimeout`, `server.close`), and clean module exports.
3. **Verify (`verificationCommand`):** Provide the exact command proving tests pass and exit cleanly without hanging.
