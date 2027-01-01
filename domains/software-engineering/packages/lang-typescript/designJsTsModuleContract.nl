---
description: Derive exact JS/TS module format (ESM vs CJS), named/default exports, defensive-copy immutability rules, and strict type contracts before editing.
args:
  taskSpec: string
  packageAndTestExcerpts: string
  currentSource: string
returns: { moduleAndExportContract: string[]; implementationPlan: string[]; jsTsTrapsToAvoid: string[]; verificationCommand: string }
---
Design the JS/TS implementation for `taskSpec` grounded in `packageAndTestExcerpts` and `currentSource`:

1. **Module & export contract (`moduleAndExportContract`):** Confirm ESM vs CJS, named vs default exports, class vs factory function API, exact method signatures, and thrown `Error` types/messages.
2. **Implementation plan (`implementationPlan`):** Specify clean, minimal edits compatible with the repository's Node/TypeScript version and `tsconfig.json` compiler options.
3. **JS/TS traps (`jsTsTrapsToAvoid`):** Guard against mutating internal state via returned arrays/objects (return defensive copies!), default lexicographic `.sort()` on numbers, prototype-key collisions (`constructor`/`toString` -> use `Map` or `Object.create(null)`), `-0`/`NaN`/`BigInt` edge cases, and `undefined` vs `null`.
4. **Verification (`verificationCommand`):** Emit the exact build/typecheck and test command (`npm test`, `npx jest`, `npx vitest run`, or `node --test`).
